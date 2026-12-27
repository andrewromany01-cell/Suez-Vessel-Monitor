import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { afterAll, expect, test } from "vitest";
import { cairoToUtc, eventTypes, validImo } from "../src/lib/domain";

process.env.DATABASE_URL = "file:./test.db";
rmSync("test.db", { force: true });
execSync("node scripts/migrate.mjs");
afterAll(() => rmSync("test.db", { force: true }));

test("IMO, Cairo time and route rules", () => {
  expect(validImo("9074729")).toBe(true);
  expect(validImo("9074728")).toBe(false);
  expect(cairoToUtc("2026-12-27T12:00").toISOString()).toBe("2026-12-27T10:00:00.000Z");
  expect(cairoToUtc("2026-07-01T12:00").toISOString()).toBe("2026-07-01T09:00:00.000Z");
  expect(eventTypes("Port Said", "Port Said")).toContain("Exit Canal Suez");
});

test("database rules", async () => {
  const s = await import("../src/lib/service");
  const { db } = await import("../src/lib/db");
  const v = await s.createVoyage({ vesselName: "DEMO", imo: "1234567", direction: "Northbound", arrivalSide: "Suez", eta: "2026-12-28T06:00" });
  await expect(s.createVoyage({ vesselName: "DEMO", imo: "1234567", direction: "Northbound", arrivalSide: "Port Said", eta: "2026-12-28T06:00" })).rejects.toThrow(/arrive/);
  await expect(db.voyage.update({ where: { id: v.id }, data: { originalEta: new Date() } })).rejects.toThrow();
  const e = { type: "Berth", time: "2026-01-10T08:00", source: "MarineTraffic", status: "CONFIRMED" };
  await expect(s.addEvent(v.id, e)).rejects.toThrow(/cannot be entered/);
  await s.addEvent(v.id, { ...e, status: "ESTIMATED" });
  const saved = await db.event.findFirstOrThrow();
  await s.setStatus(saved.id, "CONFIRMED", "Master's message");
  expect(await db.audit.count()).toBe(3);
  await expect(s.addEvent(v.id, { ...e, source: "Operator", time: "2099-01-01T08:00" })).rejects.toThrow(/future/);
  await expect(s.addEvent(v.id, { ...e, type: "Drop Anchor", area: "Z9", status: "ESTIMATED" })).rejects.toThrow(/anchorage/);
  await expect(s.completeVoyage(v.id)).rejects.toThrow(/Exit Canal/);
  await s.addEvent(v.id, { ...e, type: "Exit Canal Port Said", source: "Operator" });
  await s.completeVoyage(v.id);
  await expect(s.voidEvent(saved.id, "x")).rejects.toThrow(/completed/);
  await s.reopenVoyage(v.id, "correction");
  await s.voidEvent(saved.id, "duplicate");
  await expect(s.setStatus(saved.id, "PENDING", "x")).rejects.toThrow(/voided/);
});

test("report figures and files", async () => {
  const { buildReport } = await import("../src/lib/report");
  const at = (h: number) => new Date(Date.UTC(2026, 0, 10, h));
  const ev = (type: string, h: number, status = "CONFIRMED") => ({ type, eventTime: at(h), status, source: "Operator", area: "", notes: "ملاحظة " + "x".repeat(300), voidedAt: null });
  const r = buildReport({ vesselName: "DEMO VESSEL", imo: "1234567", reference: "", notes: "", direction: "Northbound", arrivalSide: "Suez", canalEntryPort: "Suez", originalEta: at(1), completedAt: null, observations: [],
    events: [ev("E.O.S.P.", 3), ev("Drop Anchor", 4), ev("Anchor Aweigh", 10, "ESTIMATED"), ev("Berth", 11), ev("Canal Entry Suez", 12), ev("Exit Canal Port Said", 23)] });
  expect(Object.fromEntries(r.summary)["ETA variance"]).toBe("2h 00m later than original ETA");
  const base = { vesselName: "D", imo: "1234567", reference: "", notes: "", direction: "Southbound", arrivalSide: "Port Said", canalEntryPort: "Port Said", originalEta: at(1), completedAt: null, observations: [] };
  for (const state of ["ESTIMATED", "PENDING"]) expect(Object.fromEntries(buildReport({ ...base, events: [ev("E.O.S.P.", 3, state)] }).summary)["ETA variance"]).toMatch(/Not calculated/);
  const south = buildReport({ ...base, events: [ev("E.O.S.P.", 3), ev("Berth", 4), ev("Unberth", 5, "ESTIMATED"), ev("Unberth", 6)] });
  expect(Object.fromEntries(south.summary)["Approach location"]).toBe("Port Said approach");
  expect(south.durations.map((d) => [d.value, d.basis])).toEqual([["2h 00m", "Actual"]]);
  expect(r.durations.map((d) => [d.name, d.value, d.basis])).toEqual([["Anchorage", "6h 00m", "Estimated"], ["Berthing", "End not recorded", ""], ["Canal transit", "11h 00m", "Actual"]]);
  const { toPdf } = await import("../src/lib/pdf");
  const { toExcel } = await import("../src/lib/excel");
  const pdf = await toPdf(r), xlsx = await toExcel(r);
  expect(Buffer.from(pdf.slice(0, 4)).toString()).toBe("%PDF");
  expect(Buffer.from(xlsx.slice(0, 2)).toString()).toBe("PK");
  const { writeFileSync } = await import("node:fs");
  writeFileSync("/tmp/sample.pdf", pdf);
});

test("both directions, conflicts, corrections", async () => {
  const s = await import("../src/lib/service");
  const { db } = await import("../src/lib/db");
  expect(eventTypes("Port Said", "Port Said")[0]).toBe("E.O.S.P.");
  const v = await s.createVoyage({ vesselName: "DEMO SOUTH", imo: "1234567", direction: "Southbound", arrivalSide: "Port Said", eta: "2026-01-10T06:00" });
  const e = { type: "E.O.S.P.", source: "Operator", status: "CONFIRMED", time: "2026-01-10T08:00" };
  const list = () => db.event.findMany({ where: { voyageId: v.id }, orderBy: { id: "asc" } });
  const open = async () => (await db.conflict.findMany({ where: { voyageId: v.id, resolvedAt: null } })).map((c) => c.kind);
  await s.addEvent(v.id, e);
  await s.addEvent(v.id, e);
  expect(await open()).toEqual(["DUPLICATE"]);
  await s.voidEvent((await list())[1].id, "entered twice");
  await s.addEvent(v.id, { ...e, source: "FindShip", status: "ESTIMATED", time: "2026-01-10T09:00" });
  expect(await open()).toEqual(["AIS_DISCREPANCY"]);
  const [first, , ais] = await list();
  expect([first.status, ais.status]).toEqual(["CONFIRMED", "ESTIMATED"]);
  await s.correctEvent(ais.id, "2026-01-10T08:05", "re-read track");
  expect(await open()).toEqual([]);
  await s.addEvent(v.id, { ...e, source: "Vessel message", time: "2026-01-10T10:00" });
  expect(await open()).toContain("CONFIRMED_MISMATCH");
  expect((await list())[0].eventTime).toEqual(first.eventTime);
  const last = (await list()).at(-1)!;
  await s.correctEvent(last.id, "2026-01-10T08:10", "master corrected");
  expect(await open()).toEqual([]);
  const actions = (await db.audit.findMany({ where: { voyageId: v.id } })).map((x) => x.action + x.detail).join("|");
  for (const part of ["Conflict raised", "Conflict cleared", "Event time corrected", "master corrected", '"from"', '"to"']) expect(actions).toContain(part);
  await s.saveRule("E.O.S.P.", { confirmedMinutes: "5", aisMinutes: "30", duplicateMinutes: "2" });
  expect(await open()).toEqual(["CONFIRMED_MISMATCH"]);
  const { buildReport } = await import("../src/lib/report");
  const report = buildReport({ ...v, events: await list(), observations: [], conflicts: await db.conflict.findMany({ where: { voyageId: v.id } }) });
  expect(Object.fromEntries(report.summary)["ETA variance"]).toMatch(/conflicting confirmed/);
});
