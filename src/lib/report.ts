import { show } from "./domain";

type Ev = { type: string; eventTime: Date; source: string; area: string; status: string; notes: string; voidedAt: Date | null };
export type ReportInput = {
  vesselName: string; imo: string; reference: string; notes: string; direction: string; arrivalSide: string; canalEntryPort: string;
  originalEta: Date; completedAt: Date | null; events: Ev[];
  observations: { source: string; observedAt: Date; reportedEta: Date | null; lat: number | null; lon: number | null; notes: string }[];
};

export const span = (ms: number) => { const m = Math.round(Math.abs(ms) / 60000); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const BASIS: Record<string, string> = { CONFIRMED: "Actual", ESTIMATED: "Estimated", PENDING: "Pending", CONFLICT: "Conflict" };
const usable = (e: Ev) => e.status === "CONFIRMED" || e.status === "ESTIMATED";
const both = (a: Ev, b: Ev) => (a.status === "CONFIRMED" && b.status === "CONFIRMED" ? "Actual" : "Estimated");

export function buildReport(v: ReportInput, now = new Date()) {
  const events = v.events.filter((e) => !e.voidedAt).sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
  let prev: Ev | undefined;
  const timeline = events.map((e) => {
    const elapsed = prev && usable(e) ? `${span(e.eventTime.getTime() - prev.eventTime.getTime())}${both(prev, e) === "Actual" ? "" : " (est.)"}` : "";
    if (usable(e)) prev = e;
    return { event: [e.type, e.area].filter(Boolean).join(" - "), time: show(e.eventTime), basis: BASIS[e.status] ?? e.status, elapsed, source: e.source, notes: e.notes };
  });

  const durations: { name: string; value: string; hours: number | null; basis: string }[] = [];
  const pair = (name: string, from: (t: string) => boolean, to: (t: string) => boolean) => {
    let start: Ev | undefined;
    const open = () => durations.push({ name, value: "End not recorded", hours: null, basis: "" });
    for (const e of events.filter(usable)) {
      if (from(e.type)) { if (start) open(); start = e; }
      else if (to(e.type) && start) {
        const ms = e.eventTime.getTime() - start.eventTime.getTime();
        durations.push({ name: [name, start.area].filter(Boolean).join(" "), value: span(ms), hours: Math.round(ms / 36000) / 100, basis: both(start, e) });
        start = undefined;
      }
    }
    if (start) open();
  };
  pair("Anchorage", (t) => t === "Drop Anchor", (t) => t === "Anchor Aweigh");
  pair("Berthing", (t) => t === "Berth", (t) => t === "Unberth");
  pair("Canal transit", (t) => t.startsWith("Canal Entry"), (t) => t.startsWith("Exit Canal"));

  const eosp = events.filter((e) => e.type === "E.O.S.P." && usable(e));
  const arrival = eosp.find((e) => e.status === "CONFIRMED") ?? eosp[0];
  const diff = arrival ? arrival.eventTime.getTime() - v.originalEta.getTime() : 0;
  const summary: [string, string][] = [
    ["Vessel", v.vesselName], ["IMO number", v.imo], ["Voyage reference", v.reference || "Not provided"],
    ["Direction", v.direction], ["Arrival side", v.arrivalSide], ["Canal entry port", v.canalEntryPort],
    ["Original ETA", show(v.originalEta)],
    ["Arrival (E.O.S.P.)", arrival ? `${show(arrival.eventTime)} - ${BASIS[arrival.status].toUpperCase()}` : "Not recorded"],
    ["ETA variance", arrival ? `${diff === 0 ? "On ETA" : `${span(diff)} ${diff > 0 ? "later" : "earlier"} than original ETA`}${arrival.status === "CONFIRMED" ? "" : " (estimated)"}` : "Not available"],
    ["Voyage status", v.completedAt ? `Completed ${show(v.completedAt)}` : "In progress"],
    ["Remarks", v.notes || "None"],
  ];
  const observations = v.observations.map((o) => ({ time: show(o.observedAt), source: o.source, position: o.lat == null || o.lon == null ? "" : `${o.lat}, ${o.lon}`, eta: o.reportedEta ? show(o.reportedEta) : "", notes: o.notes }));
  return { title: `Voyage report - ${v.vesselName}`, generated: `Generated ${show(now)}`, summary, timeline, durations, observations, voided: v.events.length - events.length };
}
export type Report = ReturnType<typeof buildReport>;
export const NOTE = "Actual = operator-confirmed. Estimated = not confirmed. Pending and Conflict times are excluded from calculations.";
