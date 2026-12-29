import { KINDS } from "./conflicts";
import { completionProblem, effectiveStatus, show } from "./domain";

type Ev = { type: string; eventTime: Date; source: string; area: string; status: string; notes: string; voidedAt: Date | null; evidenceType?: string | null; evidenceRef?: string | null };
export type ReportInput = {
  conflicts?: { type: string; kind: string; minutes: number; resolvedAt: Date | null }[];
  vesselName: string; imo: string; reference: string; notes: string; direction: string; arrivalSide: string; canalEntryPort: string;
  originalEta: Date; completedAt: Date | null; events: Ev[];
  observations: { source: string; observedAt: Date; reportedEta: Date | null; lat: number | null; lon: number | null; sog?: number | null; cog?: number | null; notes: string }[];
};

export const span = (ms: number) => { const m = Math.round(Math.abs(ms) / 60000); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const BASIS: Record<string, string> = { CONFIRMED: "Actual", ESTIMATED: "Estimated", PENDING: "Pending", CONFLICT: "Conflict", UNVERIFIED: "Unverified" };
const usable = (e: Ev) => e.status === "CONFIRMED" || e.status === "ESTIMATED" || e.status === "UNVERIFIED";
const both = (a: Ev, b: Ev) => (a.status === "CONFIRMED" && b.status === "CONFIRMED" ? "Actual" : "Estimated");

export function buildReport(v: ReportInput, now = new Date()) {
  const open = (v.conflicts ?? []).filter((c) => !c.resolvedAt);
  const disputed = (match: (type: string) => boolean) => open.some((c) => c.kind === "CONFIRMED_MISMATCH" && match(c.type));
  const events = v.events.filter((e) => !e.voidedAt).map((e) => ({ ...e, status: effectiveStatus(e) })).sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
  let prev: Ev | undefined;
  const timeline = events.map((e) => {
    const elapsed = prev && usable(e) ? `${span(e.eventTime.getTime() - prev.eventTime.getTime())}${both(prev, e) === "Actual" ? "" : " (est.)"}` : "";
    if (usable(e)) prev = e;
    const where = e.type === "E.O.S.P." ? `${v.arrivalSide} approach` : e.area;
    return { event: [e.type, where].filter(Boolean).join(" - "), time: show(e.eventTime), basis: BASIS[e.status] ?? e.status, elapsed, source: e.status === "CONFIRMED" ? `${e.source}; confirmed by ${e.evidenceType}: ${e.evidenceRef}` : e.source, notes: e.notes };
  });

  const durations: { name: string; value: string; hours: number | null; basis: string }[] = [];
  const pair = (name: string, from: (t: string) => boolean, to: (t: string) => boolean) => {
    let start: Ev | undefined, last: { start: Ev; end: Ev; index: number } | undefined;
    const open = () => durations.push({ name, value: "End not recorded", hours: null, basis: "" });
    const close = (s: Ev, e: Ev, index: number) => {
      const ms = e.eventTime.getTime() - s.eventTime.getTime();
      durations[index] = { name: [name, s.area].filter(Boolean).join(" "), value: span(ms), hours: Math.round(ms / 36000) / 100, basis: both(s, e) };
      last = { start: s, end: e, index };
    };
    const better = (a: Ev, b: Ev) => a.status === "CONFIRMED" && b.status !== "CONFIRMED";
    for (const e of events.filter(usable)) {
      if (from(e.type)) {
        if (start && better(start, e)) continue;
        if (start && !better(e, start)) open();
        start = e; last = undefined;
      } else if (to(e.type)) {
        if (start) { close(start, e, durations.length); start = undefined; }
        else if (last && better(e, last.end)) close(last.start, e, last.index);
      }
    }
    if (start) open();
  };
  pair("Anchorage", (t) => t === "Drop Anchor", (t) => t === "Anchor Aweigh");
  pair("Berthing", (t) => t === "Berth", (t) => t === "Unberth");
  pair("Canal transit", (t) => t.startsWith("Canal Entry"), (t) => t.startsWith("Exit Canal"));

  const transit = (t: string) => t.startsWith("Canal Entry") || t.startsWith("Exit Canal");
  if (disputed(transit)) for (const d of durations.filter((d) => d.name.startsWith("Canal transit"))) Object.assign(d, { value: "Not calculated - conflicting confirmed times", hours: null, basis: "Conflict" });
  const eosp = events.filter((e) => e.type === "E.O.S.P.");
  const eospDisputed = disputed((t) => t === "E.O.S.P.");
  const actual = eospDisputed ? undefined : eosp.find((e) => e.status === "CONFIRMED");
  const estimated = eosp.find((e) => e.status === "ESTIMATED");
  const unverified = eosp.find((e) => e.status === "UNVERIFIED");
  const incomplete = v.completedAt ? completionProblem(v.direction, v.events, v.conflicts ?? []) : null;
  const diff = actual ? actual.eventTime.getTime() - v.originalEta.getTime() : 0;
  const summary: [string, string][] = [
    ["Vessel", v.vesselName], ["IMO number", v.imo], ["Voyage reference", v.reference || "Not provided"],
    ["Direction", v.direction], ["Arrival side", v.arrivalSide], ["Canal entry port", v.canalEntryPort],
    ["Original ETA", show(v.originalEta)],
    ["Approach location", `${v.arrivalSide} approach`],
    ["Actual E.O.S.P.", eospDisputed ? "Conflicting confirmed entries" : actual ? show(actual.eventTime) : "Not confirmed"],
    ["Estimated E.O.S.P.", estimated ? `${show(estimated.eventTime)} (estimate only)` : "None"],
    ...(unverified ? [["Unverified E.O.S.P.", `${show(unverified.eventTime)} (marked confirmed, no evidence on record)`] as [string, string]] : []),
    ["ETA variance", actual ? (diff === 0 ? "On ETA" : `${span(diff)} ${diff > 0 ? "later" : "earlier"} than original ETA`) : `Not calculated - ${eospDisputed ? "conflicting confirmed entries" : "no confirmed E.O.S.P."}`],
    ...open.map((c): [string, string] => ["Open conflict", `${c.type}: ${KINDS[c.kind] ?? c.kind}, ${c.minutes} min apart`]),
    ["Voyage status", v.completedAt ? `Completed ${show(v.completedAt)}` : "In progress"],
    ...(incomplete ? [["Completion check", `Completed under earlier rules. ${incomplete}`] as [string, string]] : []),
    ["Remarks", v.notes || "None"],
  ];
  const observations = v.observations.map((o) => ({ time: show(o.observedAt), source: o.source, position: o.lat == null || o.lon == null ? "" : `${o.lat}, ${o.lon}`, eta: o.reportedEta ? show(o.reportedEta) : "", notes: [o.sog == null ? "" : `SOG ${o.sog} kn`, o.cog == null ? "" : `COG ${o.cog}`, o.notes].filter(Boolean).join("; ") }));
  return { title: `Voyage report - ${v.vesselName}`, generated: `Generated ${show(now)}`, summary, timeline, durations, observations, voided: v.events.length - events.length };
}
export type Report = ReturnType<typeof buildReport>;
export const NOTE = "Actual = confirmed with recorded operational evidence. Estimated = not confirmed. Unverified = marked confirmed without evidence. Pending and Conflict times are excluded from calculations.";
