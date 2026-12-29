import type { Prisma } from "../generated/prisma/client";
import { findConflicts } from "./conflicts";
import { db } from "./db";
import { AIS_SOURCES, EVIDENCE, SOURCES, STATUSES, cairoToUtc, canalEntryPort, completionProblem, eventTypes, validImo } from "./domain";

type F = Record<string, string>;
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };
const notFuture = (status: string, at: Date) => need(status !== "CONFIRMED" || at.getTime() <= Date.now(), "A future time cannot be confirmed.");

/** The single gate for every path that creates or changes a CONFIRMED event. */
function evidenceFor(status: string, f: F) {
  if (status !== "CONFIRMED") return { evidenceType: null, evidenceRef: null };
  const evidenceType = f.evidenceType ?? "", evidenceRef = f.evidenceRef?.trim() ?? "";
  need(EVIDENCE.includes(evidenceType), "A confirmed time needs operational evidence. Select the evidence type.");
  need(evidenceRef.length >= 3, "Enter the evidence reference, such as the message date or document number.");
  need(!/vessel\s?finder|marine\s?traffic|find\s?ship|\bais\b/i.test(evidenceRef), "Tracking sites and AIS cannot confirm a time. Reference an operational record.");
  return { evidenceType, evidenceRef };
}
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
  need(f.type !== "Drop Anchor" || f.area, "Select the anchorage area.");
  need(f.type !== "Drop Anchor" || (await db.anchorage.findFirst({ where: { name: f.area, retired: false } })), "Unknown anchorage label.");
  const data = { voyageId, type: f.type, eventTime: cairoToUtc(f.time), source: f.source, status: f.status, area: f.type === "Drop Anchor" ? f.area : "", notes: f.notes ?? "", ...evidenceFor(f.status, f) };
  notFuture(data.status, data.eventTime);
  await db.$transaction(async (tx) => {
    const created = await tx.event.create({ data });
    await tx.audit.create({ data: log(voyageId, "Event added", data) });
    await reevaluate(tx, voyageId, `Event ${created.id} added`);
  });
}

export async function setStatus(eventId: number, status: string, reason: string, proof: F = {}) {
  need(STATUSES.includes(status), "Unknown status.");
  need(reason?.trim(), "Give the basis for this change.");
  const e = await liveEvent(eventId);
  notFuture(status, e.eventTime);
  const evidence = evidenceFor(status, proof);
  await db.$transaction(async (tx) => {
    await tx.event.update({ where: { id: eventId }, data: { status, ...evidence } });
    await tx.audit.create({ data: log(e.voyageId, "Status changed", { eventId, type: e.type, from: e.status, to: status, reason, source: e.source, previousEvidence: { evidenceType: e.evidenceType, evidenceRef: e.evidenceRef }, evidence }) });
    await reevaluate(tx, e.voyageId, "Status changed");
  });
}

export async function addObservation(voyageId: number, f: F) {
  await openVoyage(voyageId);
  need(SOURCES.includes(f.source), "Select a source.");
  const coord = (s: string, max: number) => { if (!s) return null; const n = Number(s); need(Math.abs(n) <= max, "Position is out of range."); return n; };
  const num = (s: string, max: number) => { if (!s) return null; const n = Number(s); need(n >= 0 && n <= max, "Speed or course is out of range."); return n; };
  const data = { voyageId, sog: num(f.sog, 60), cog: num(f.cog, 360), source: f.source, observedAt: cairoToUtc(f.time), lat: coord(f.lat, 90), lon: coord(f.lon, 180), reportedEta: f.eta ? cairoToUtc(f.eta) : null, notes: f.notes ?? "" };
  need(data.observedAt.getTime() <= Date.now(), "Observation time cannot be in the future.");
  await db.$transaction([db.observation.create({ data }), db.audit.create({ data: log(voyageId, "Observation added", data) })]);
}

export async function voidEvent(eventId: number, reason: string) {
  need(reason?.trim(), "Give the reason for voiding.");
  const e = await liveEvent(eventId);
  await db.$transaction(async (tx) => {
    await tx.event.update({ where: { id: eventId }, data: { voidedAt: new Date() } });
    await tx.audit.create({ data: log(e.voyageId, "Event voided", { eventId, type: e.type, reason }) });
    await reevaluate(tx, e.voyageId, "Event voided");
  });
}

export async function completeVoyage(id: number) {
  const v = await openVoyage(id);
  const problem = completionProblem(v.direction, await db.event.findMany({ where: { voyageId: id } }), await db.conflict.findMany({ where: { voyageId: id } }));
  need(!problem, problem ?? "");
  await db.$transaction([db.voyage.update({ where: { id }, data: { completedAt: new Date() } }), db.audit.create({ data: log(id, "Voyage completed", {}) })]);
}

export async function reopenVoyage(id: number, reason: string) {
  need(reason?.trim(), "Give the reason for reopening.");
  await db.$transaction([db.voyage.update({ where: { id }, data: { completedAt: null } }), db.audit.create({ data: log(id, "Voyage reopened", { reason }) })]);
}

export async function correctEvent(eventId: number, time: string, reason: string, proof: F = {}) {
  need(reason?.trim(), "Give the reason for the correction.");
  const e = await liveEvent(eventId);
  const eventTime = cairoToUtc(time);
  notFuture(e.status, eventTime);
  // A corrected confirmed time needs evidence for the new value.
  const evidence = evidenceFor(e.status, proof);
  await db.$transaction(async (tx) => {
    await tx.event.update({ where: { id: eventId }, data: { eventTime, ...evidence } });
    await tx.audit.create({ data: log(e.voyageId, "Event time corrected", { eventId, type: e.type, from: e.eventTime, to: eventTime, reason, source: e.source, previousEvidence: { evidenceType: e.evidenceType, evidenceRef: e.evidenceRef }, evidence }) });
    await reevaluate(tx, e.voyageId, `Event ${eventId} time corrected`);
  });
}

export async function saveAnchorage(name: string, retired: boolean) {
  const clean = name?.trim().toUpperCase();
  need(clean, "Enter a label.");
  await db.$transaction([
    db.anchorage.upsert({ where: { name: clean }, create: { name: clean, retired }, update: { retired } }),
    db.audit.create({ data: log(0, retired ? "Anchorage retired" : "Anchorage saved", { name: clean }) }),
  ]);
}

export async function saveSource(name: string, url: string) {
  need(AIS_SOURCES.includes(name), "Unknown source.");
  need(/^https:\/\/\S+$/.test(url), "The link must start with https://");
  await db.$transaction([db.source.update({ where: { name }, data: { url } }), db.audit.create({ data: log(0, "Source link changed", { name, url }) })]);
}

/** Brings the open conflicts of a voyage into line with its events and audits every change. */
async function reevaluate(tx: Prisma.TransactionClient, voyageId: number, cause: string) {
  const events = await tx.event.findMany({ where: { voyageId, voidedAt: null } });
  const wanted = findConflicts(events, await tx.conflictRule.findMany());
  const open = await tx.conflict.findMany({ where: { voyageId, resolvedAt: null } });
  const key = (c: { kind: string; eventA: number; eventB: number }) => `${c.kind}:${c.eventA}:${c.eventB}`;
  for (const c of open.filter((o) => !wanted.some((w) => key(w) === key(o)))) {
    await tx.conflict.update({ where: { id: c.id }, data: { resolvedAt: new Date() } });
    await tx.audit.create({ data: log(voyageId, "Conflict cleared", { cause, kind: c.kind, type: c.type, events: [c.eventA, c.eventB] }) });
  }
  for (const w of wanted.filter((w) => !open.some((o) => key(o) === key(w)))) {
    await tx.conflict.create({ data: { voyageId, ...w } });
    await tx.audit.create({ data: log(voyageId, "Conflict raised", { cause, ...w }) });
  }
}

export async function saveRule(type: string, f: F) {
  const minutes = (s: string) => { const n = Number(s); need(s !== "" && Number.isInteger(n) && n >= 0 && n <= 1440, "Enter whole minutes from 0 to 1440."); return n; };
  const data = { confirmedMinutes: minutes(f.confirmedMinutes), aisMinutes: minutes(f.aisMinutes), duplicateMinutes: minutes(f.duplicateMinutes) };
  await db.$transaction(async (tx) => {
    const before = await tx.conflictRule.findUniqueOrThrow({ where: { type } });
    await tx.conflictRule.update({ where: { type }, data });
    await tx.audit.create({ data: log(0, "Conflict tolerance changed", { type, before, after: data }) });
    for (const v of await tx.voyage.findMany({ where: { completedAt: null } })) await reevaluate(tx, v.id, `Tolerance changed for ${type}`);
  });
}
