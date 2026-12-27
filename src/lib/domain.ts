export const SOURCES = ["Operator", "Vessel message", "VesselFinder", "MarineTraffic", "FindShip"];
export const AIS_SOURCES = ["VesselFinder", "MarineTraffic", "FindShip"];
export const STATUSES = ["CONFIRMED", "ESTIMATED", "PENDING", "CONFLICT"];

export const canalEntryPort = (direction: string) => (direction === "Northbound" ? "Suez" : "Port Said");

export function eventTypes(arrivalSide: string, entry: string) {
  const exit = entry === "Suez" ? "Port Said" : "Suez";
  const approach = ["E.O.S.P.", ...(arrivalSide === "Suez" ? ["Passed Limit Line (Buoy No. 1)", "Passed Buoy No. 2"] : [])];
  return [...approach, "Drop Anchor", "Anchor Aweigh", "Berth", "Unberth", `Canal Entry ${entry}`, "Entry Bitter Lakes", `Exit Canal ${exit}`];
}

export function validImo(imo: string) {
  if (!/^\d{7}$/.test(imo)) return false;
  const sum = [...imo.slice(0, 6)].reduce((s, d, i) => s + Number(d) * (7 - i), 0);
  return sum % 10 === Number(imo[6]);
}

const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function cairoWall(d: Date) {
  const p = Object.fromEntries(parts.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** Cairo wall-clock time to UTC. Rejects DST gaps and repeated hours. */
export function cairoToUtc(local: string) {
  const naive = Date.parse(local + ":00Z");
  const hits = [2, 3].map((h) => new Date(naive - h * 3600_000)).filter((d) => cairoWall(d) === local);
  if (hits.length !== 1) throw new Error("This Cairo time is invalid or ambiguous (clock change).");
  return hits[0];
}
export const show = (d: Date) => cairoWall(d).replace("T", " ") + " Cairo";

/** Events that happen once per voyage. Anchoring and berthing can repeat. */
export const isSingle = (type: string) => !["Drop Anchor", "Anchor Aweigh", "Berth", "Unberth"].includes(type);
export function freshness(observedAt: Date, now = new Date()) {
  const hours = (now.getTime() - observedAt.getTime()) / 3600_000;
  return hours < 1 ? "Fresh" : hours < 6 ? "Ageing" : "Stale";
}
