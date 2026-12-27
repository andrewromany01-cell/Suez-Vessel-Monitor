import { db } from "./db";
import { AIS_SOURCES, SOURCES, STATUSES, cairoToUtc, canalEntryPort, eventTypes, validImo } from "./domain";

type F = Record<string, string>;
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };
const notFuture = (status: string, at: Date) => need(status !== "CONFIRMED" || at.getTime() <= Date.now() + 5 * 60_000, "A future time cannot be confirmed.");
async function openVoyage(id: number) {
  const v = await db.voyage.findUniqueOrThrow({ where: { id } });
  need(!v.completedAt, "This voyage is completed. Reopen it to make changes.");
  return v;
}
async function liveEvent(id: number) {
  const e = await db.event.findUniqueOrThrow({ where: { id } });
  need(!e.voidedAt, "This event has been voided.");
  await openVoyage(e.voyageId);
  return e;
}
const log = (voyageId: number, action: string, data: unknown) => ({ voyageId, action, detail: JSON.stringify(data) });

export async function createVoyage(f: F) {
  need(f.vesselName?.trim(), "Vessel name is required.");
  need(validImo(f.imo), "IMO number fails the check digit.");
  need(["Northbound", "Southbound"].includes(f.direction) && ["Suez", "Port Said"].includes(f.arrivalSide), "Select direction and arrival side.");
  need(f.arrivalSide === (f.direction === "Northbound" ? "Suez" : "Port Said"), "Northbound voyages arrive at Suez; Southbound at Port Said.");
  const data = { vesselName: f.vesselName.trim(), imo: f.imo, direction: f.direction, arrivalSide: f.arrivalSide, canalEntryPort: canalEntryPort(f.direction), originalEta: cairoToUtc(f.eta), reference: f.reference ?? "", notes: f.notes ?? "" };
  return db.$transaction(async (tx) => {
    const v = await tx.voyage.create({ data });
    await tx.audit.create({ data: log(v.id, "Voyage registered", data) });
    return v;
  });
}

export async function addEvent(voyageId: number, f: F) {
  const v = await openVoyage(voyageId);
  need(eventTypes(v.arrivalSide, v.canalEntryPort).includes(f.type), "Event does not apply to this voyage.");
  need(SOURCES.includes(f.source) && STATUSES.includes(f.status), "Select source and status.");
  need(!(f.status === "CONFIRMED" && AIS_SOURCES.includes(f.source)), "A tracking-site event cannot be entered as confirmed. Save it as estimated, then confirm it.");
  need(f.type !== "Drop Anchor" || f.area, "Select the anchorage area.");
  need(f.type !== "Drop Anchor" || (await db.anchorage.findUnique({ where: { name: f.area } })), "Unknown anchorage label.");
  const data = { voyageId, type: f.type, eventTime: cairoToUtc(f.time), source: f.source, status: f.status, area: f.type === "Drop Anchor" ? f.area : "", notes: f.notes ?? "" };
  notFuture(data.status, data.eventTime);
  await db.$transaction([db.event.create({ data }), db.audit.create({ data: log(voyageId, "Event added", data) })]);
}

export async function setStatus(eventId: number, status: string, reason: string) {
  need(STATUSES.includes(status), "Unknown status.");
  need(reason?.trim(), "Give the basis for this change.");
  const e = await liveEvent(eventId);
  notFuture(status, e.eventTime);
  await db.$transaction([
    db.event.update({ where: { id: eventId }, data: { status } }),
    db.audit.create({ data: log(e.voyageId, "Status changed", { eventId, type: e.type, from: e.status, to: status, reason }) }),
  ]);
}

export async function addObservation(voyageId: number, f: F) {
  await openVoyage(voyageId);
  need(SOURCES.includes(f.source), "Select a source.");
  const coord = (s: string, max: number) => { if (!s) return null; const n = Number(s); need(Math.abs(n) <= max, "Position is out of range."); return n; };
  const data = { voyageId, source: f.source, observedAt: cairoToUtc(f.time), lat: coord(f.lat, 90), lon: coord(f.lon, 180), reportedEta: f.eta ? cairoToUtc(f.eta) : null, notes: f.notes ?? "" };
  await db.$transaction([db.observation.create({ data }), db.audit.create({ data: log(voyageId, "Observation added", data) })]);
}

export async function voidEvent(eventId: number, reason: string) {
  need(reason?.trim(), "Give the reason for voiding.");
  const e = await liveEvent(eventId);
  await db.$transaction([
    db.event.update({ where: { id: eventId }, data: { voidedAt: new Date() } }),
    db.audit.create({ data: log(e.voyageId, "Event voided", { eventId, type: e.type, reason }) }),
  ]);
}

export async function completeVoyage(id: number) {
  const v = await openVoyage(id);
  const exit = eventTypes(v.arrivalSide, v.canalEntryPort).at(-1)!;
  need(await db.event.findFirst({ where: { voyageId: id, type: exit, status: "CONFIRMED", voidedAt: null } }), `Confirm "${exit}" before completing the voyage.`);
  await db.$transaction([db.voyage.update({ where: { id }, data: { completedAt: new Date() } }), db.audit.create({ data: log(id, "Voyage completed", {}) })]);
}

export async function reopenVoyage(id: number, reason: string) {
  need(reason?.trim(), "Give the reason for reopening.");
  await db.$transaction([db.voyage.update({ where: { id }, data: { completedAt: null } }), db.audit.create({ data: log(id, "Voyage reopened", { reason }) })]);
}
