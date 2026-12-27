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
  expect(eventTypes("Southbound", "Port Said")).toContain("Exit Canal Suez");
});

test("database rules", async () => {
  const s = await import("../src/lib/service");
  const { db } = await import("../src/lib/db");
  const v = await s.createVoyage({ vesselName: "DEMO", imo: "1234567", direction: "Northbound", arrivalSide: "Suez", eta: "2026-12-28T06:00" });
  await expect(db.voyage.update({ where: { id: v.id }, data: { originalEta: new Date() } })).rejects.toThrow();
  const e = { type: "Berth", time: "2026-12-28T08:00", source: "MarineTraffic", status: "CONFIRMED" };
  await expect(s.addEvent(v.id, e)).rejects.toThrow(/cannot be entered/);
  await s.addEvent(v.id, { ...e, status: "ESTIMATED" });
  const saved = await db.event.findFirstOrThrow();
  await s.setStatus(saved.id, "CONFIRMED", "Master's message");
  expect(await db.audit.count()).toBe(3);
});
