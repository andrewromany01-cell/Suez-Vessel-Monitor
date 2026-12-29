import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test, vi } from "vitest";
import { cairoToUtc, completionProblem, effectiveStatus, eventTypes, validImo } from "../src/lib/domain";

process.env.DATABASE_URL = "file:./test.db";
rmSync("test.db", { force: true });
execSync("node scripts/migrate.mjs");
// Controlled clock: 15:00 Cairo (UTC+3) on 15 June 2026.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
const PROOF = { evidenceType: "Master's message or vessel report", evidenceRef: "Master email 10 Jan 0800" };
// Windows cannot delete an open SQLite file, so close the Prisma connection first.
afterAll(async () => {
  const { db } = await import("../src/lib/db");
  await db.$disconnect();
  // maxRetries only applies when recursive is true; it covers a briefly locked file.
  await rm("test.db", { force: true, recursive: true, maxRetries: 10, retryDelay: 100 });
});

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
  const v = await s.createVoyage({ vesselName: "DEMO", imo: "9074729", direction: "Northbound", arrivalSide: "Suez", eta: "2026-12-28T06:00" });
  await expect(s.createVoyage({ vesselName: "DEMO", imo: "9074729", direction: "Northbound", arrivalSide: "Port Said", eta: "2026-12-28T06:00" })).rejects.toThrow(/arrive/);
  await expect(db.voyage.update({ where: { id: v.id }, data: { originalEta: new Date() } })).rejects.toThrow();
  const e = { type: "Berth", time: "2026-01-10T08:00", source: "MarineTraffic", status: "CONFIRMED" };
  await expect(s.addEvent(v.id, e)).rejects.toThrow(/operational evidence/);
  await s.addEvent(v.id, { ...e, status: "ESTIMATED" });
  const saved = await db.event.findFirstOrThrow();
  await s.setStatus(saved.id, "CONFIRMED", "checked", PROOF);
  expect(await db.audit.count()).toBe(3);
  await expect(s.addEvent(v.id, { ...e, source: "Operator", time: "2099-01-01T08:00", ...PROOF })).rejects.toThrow(/future/);
  await expect(s.addEvent(v.id, { ...e, type: "Drop Anchor", area: "Z9", status: "ESTIMATED" })).rejects.toThrow(/anchorage/);
  await expect(s.completeVoyage(v.id)).rejects.toThrow(/Canal Entry/);
  await s.addEvent(v.id, { ...e, ...PROOF, type: "Canal Entry Suez", source: "Operator", time: "2026-01-10T09:00" });
  await s.addEvent(v.id, { ...e, ...PROOF, type: "Exit Canal Port Said", source: "Operator", time: "2026-01-10T20:00" });
  await s.completeVoyage(v.id);
  await expect(s.voidEvent(saved.id, "x")).rejects.toThrow(/completed/);
  await s.reopenVoyage(v.id, "correction");
  await s.voidEvent(saved.id, "duplicate");
  await expect(s.setStatus(saved.id, "PENDING", "x")).rejects.toThrow(/voided/);
});

test("report figures and files", async () => {
  const { buildReport } = await import("../src/lib/report");
  const at = (h: number) => new Date(Date.UTC(2026, 0, 10, h));
  const ev = (type: string, h: number, status = "CONFIRMED") => ({ type, eventTime: at(h), status, ...PROOF, source: "Operator", area: "", notes: "ملاحظة " + "x".repeat(300), voidedAt: null });
  const r = buildReport({ vesselName: "DEMO VESSEL", imo: "9074729", reference: "", notes: "", direction: "Northbound", arrivalSide: "Suez", canalEntryPort: "Suez", originalEta: at(1), completedAt: null, observations: [],
    events: [ev("E.O.S.P.", 3), ev("Drop Anchor", 4), ev("Anchor Aweigh", 10, "ESTIMATED"), ev("Berth", 11), ev("Canal Entry Suez", 12), ev("Exit Canal Port Said", 23)] });
  expect(Object.fromEntries(r.summary)["ETA variance"]).toBe("2h 00m later than original ETA");
  const base = { vesselName: "D", imo: "9074729", reference: "", notes: "", direction: "Southbound", arrivalSide: "Port Said", canalEntryPort: "Port Said", originalEta: at(1), completedAt: null, observations: [] };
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
  const sample = join(tmpdir(), `suez-report-${process.pid}.pdf`);
  try {
    await writeFile(sample, pdf);
  } finally {
    await rm(sample, { force: true });
  }
});

test("both directions, conflicts, corrections", async () => {
  const s = await import("../src/lib/service");
  const { db } = await import("../src/lib/db");
  expect(eventTypes("Port Said", "Port Said")[0]).toBe("E.O.S.P.");
  const v = await s.createVoyage({ vesselName: "DEMO SOUTH", imo: "9074729", direction: "Southbound", arrivalSide: "Port Said", eta: "2026-01-10T06:00" });
  const e = { type: "E.O.S.P.", source: "Operator", status: "CONFIRMED", time: "2026-01-10T08:00", ...PROOF };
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
  await s.correctEvent(last.id, "2026-01-10T08:10", "master corrected", PROOF);
  expect(await open()).toEqual([]);
  const actions = (await db.audit.findMany({ where: { voyageId: v.id } })).map((x) => x.action + x.detail).join("|");
  for (const part of ["Conflict raised", "Conflict cleared", "Event time corrected", "master corrected", '"from"', '"to"']) expect(actions).toContain(part);
  await s.saveRule("E.O.S.P.", { confirmedMinutes: "5", aisMinutes: "30", duplicateMinutes: "2" });
  expect(await open()).toEqual(["CONFIRMED_MISMATCH"]);
  const { buildReport } = await import("../src/lib/report");
  const report = buildReport({ ...v, events: await list(), observations: [], conflicts: await db.conflict.findMany({ where: { voyageId: v.id } }) });
  expect(Object.fromEntries(report.summary)["ETA variance"]).toMatch(/conflicting confirmed/);
});

const confirmed = (type: string, time: string, extra = {}) => ({ type, time, source: "Operator", status: "CONFIRMED", ...PROOF, ...extra });
async function setup(direction = "Northbound") {
  const s = await import("../src/lib/service");
  const { db } = await import("../src/lib/db");
  const v = await s.createVoyage({ vesselName: "RULES", imo: "9074729", direction, arrivalSide: direction === "Northbound" ? "Suez" : "Port Said", eta: "2026-06-14T06:00" });
  const last = () => db.event.findFirstOrThrow({ where: { voyageId: v.id }, orderBy: { id: "desc" } });
  return { s, db, v, last };
}

test("AIS-only events cannot be promoted without independent evidence", async () => {
  const { s, db, v, last } = await setup();
  await s.addEvent(v.id, { type: "Canal Entry Suez", time: "2026-06-14T08:00", source: "MarineTraffic", status: "ESTIMATED" });
  const e = await last();
  await expect(s.setStatus(e.id, "CONFIRMED", "looks right")).rejects.toThrow(/operational evidence/);
  await expect(s.setStatus(e.id, "CONFIRMED", "x", { ...PROOF, evidenceRef: "AIS track" })).rejects.toThrow(/cannot confirm/);
  await expect(db.event.update({ where: { id: e.id }, data: { status: "CONFIRMED" } })).rejects.toThrow();
  expect((await last()).status).toBe("ESTIMATED");
  await s.setStatus(e.id, "CONFIRMED", "master reported", PROOF);
  const after = await last();
  expect([after.status, after.source, after.evidenceRef]).toEqual(["CONFIRMED", "MarineTraffic", PROOF.evidenceRef]);
  await expect(s.correctEvent(e.id, "2026-06-14T09:00", "typo")).rejects.toThrow(/operational evidence/);
  const trail = (await db.audit.findMany({ where: { voyageId: v.id } })).map((a) => a.detail).join();
  expect(trail).toContain(PROOF.evidenceRef);
  await s.setStatus(e.id, "ESTIMATED", "evidence withdrawn");
  expect((await last()).evidenceType).toBeNull();
});

test.each([["Northbound", "Suez", "Port Said"], ["Southbound", "Port Said", "Suez"]])("%s canal sequence", async (direction, from, to) => {
  const { s, v, last } = await setup(direction);
  const entry = `Canal Entry ${from}`, exit = `Exit Canal ${to}`;
  await expect(s.addEvent(v.id, confirmed(`Canal Entry ${to}`, "2026-06-14T08:00"))).rejects.toThrow(/does not apply/);
  await s.addEvent(v.id, confirmed(exit, "2026-06-14T07:00"));
  await expect(s.completeVoyage(v.id)).rejects.toThrow(`Confirm "${entry}"`);
  await s.addEvent(v.id, confirmed(entry, "2026-06-14T08:00"));
  await expect(s.completeVoyage(v.id)).rejects.toThrow(/must be earlier/);
  await s.correctEvent((await last()).id, "2026-06-14T05:00", "log", PROOF);
  await s.completeVoyage(v.id);
  await s.reopenVoyage(v.id, "check");
  await s.correctEvent((await last()).id, "2026-06-14T09:00", "log", PROOF);
  await expect(s.completeVoyage(v.id)).rejects.toThrow(/must be earlier/);
});

test("entry alone and confirmed conflicts block completion", async () => {
  const { s, v } = await setup();
  await s.addEvent(v.id, confirmed("Canal Entry Suez", "2026-06-14T05:00"));
  await expect(s.completeVoyage(v.id)).rejects.toThrow(/Exit Canal Port Said/);
  await s.addEvent(v.id, confirmed("Exit Canal Port Said", "2026-06-14T18:00"));
  await s.addEvent(v.id, confirmed("Exit Canal Port Said", "2026-06-14T20:00"));
  await expect(s.completeVoyage(v.id)).rejects.toThrow(/conflicting confirmed/);
});

test("IMO check digit and format", async () => {
  for (const imo of ["9074729", "1234567"]) expect(validImo(imo)).toBe(true);
  for (const imo of ["9074728", "1234568", "907472", "90747290", "90747A9", "IMO9074729", ""]) expect(validImo(imo)).toBe(false);
  const { s } = await setup();
  await expect(s.createVoyage({ vesselName: "BAD", imo: "9074728", direction: "Northbound", arrivalSide: "Suez", eta: "2026-06-14T06:00" })).rejects.toThrow(/check digit/);
});

test("future timestamps", async () => {
  const { s, v } = await setup();
  const obs = { source: "VesselFinder", time: "2026-06-15T15:00" };
  await s.addObservation(v.id, { ...obs, eta: "2026-06-20T06:00" });
  await expect(s.addObservation(v.id, { ...obs, time: "2026-06-15T15:01" })).rejects.toThrow(/future/);
  await expect(s.addEvent(v.id, confirmed("E.O.S.P.", "2026-06-15T15:01"))).rejects.toThrow(/future/);
  await s.addEvent(v.id, confirmed("E.O.S.P.", "2026-06-15T15:00"));
  for (const status of ["ESTIMATED", "PENDING"]) await s.addEvent(v.id, { type: "Berth", time: "2026-06-20T08:00", source: "Operator", status });
  const { db } = await import("../src/lib/db");
  const future = await db.event.findFirstOrThrow({ where: { voyageId: v.id, type: "Berth" } });
  await expect(s.setStatus(future.id, "CONFIRMED", "early", PROOF)).rejects.toThrow(/future/);
});

test("upgrade keeps legacy records, then backup and restore", async () => {
  const { default: Database } = await import("better-sqlite3");
  const { readdirSync, readFileSync } = await import("node:fs");
  const files = ["legacy.db", "legacy-backup.db", "restored.db"];
  files.forEach((f) => rmSync(f, { force: true }));
  const old = new Database("legacy.db");
  old.exec("CREATE TABLE _migrations(name TEXT PRIMARY KEY)");
  for (const name of readdirSync("prisma/migrations").sort().filter((n) => /^000[1-5]_/.test(n))) {
    old.exec(readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8"));
    old.prepare("INSERT INTO _migrations VALUES(?)").run(name);
  }
  old.exec(`INSERT INTO "Voyage"("id","vesselName","imo","direction","arrivalSide","originalEta") VALUES (1,'LEGACY','9074729','Northbound','Suez','2026-01-01T00:00:00.000+00:00')`);
  old.exec(`INSERT INTO "Event"("voyageId","type","eventTime","source","status","updatedAt") VALUES (1,'E.O.S.P.','2026-01-01T00:00:00.000+00:00','FindShip','CONFIRMED','2026-01-01T00:00:00.000+00:00')`);
  old.close();
  execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: "file:./legacy.db" } });
  const upgraded = new Database("legacy.db");
  await upgraded.backup("legacy-backup.db");
  upgraded.close();
  execSync("node scripts/restore.mjs legacy-backup.db", { env: { ...process.env, DATABASE_URL: "file:./restored.db" } });
  const restored = new Database("restored.db");
  const row = restored.prepare(`SELECT status, source, evidenceType FROM "Event"`).get() as { status: string; source: string; evidenceType: null };
  restored.close();
  expect(row).toEqual({ status: "CONFIRMED", source: "FindShip", evidenceType: null });
  expect(effectiveStatus(row)).toBe("UNVERIFIED");
  const at = new Date("2026-01-01T00:00:00Z");
  expect(completionProblem("Northbound", ["Canal Entry Suez", "Exit Canal Port Said"].map((type, i) => ({ type, eventTime: new Date(at.getTime() + i * 3600_000), status: "CONFIRMED", voidedAt: null })), [])).toMatch(/Canal Entry Suez/);
  files.forEach((f) => rmSync(f, { force: true }));
});
