import { AIS_SOURCES, isSingle } from "./domain";

export type Rule = { type: string; confirmedMinutes: number; aisMinutes: number; duplicateMinutes: number };
type Ev = { id: number; type: string; eventTime: Date; source: string; status: string; area: string };
export const ruleKey = (type: string) => (type.startsWith("Canal Entry") ? "Canal Entry" : type.startsWith("Exit Canal") ? "Exit Canal" : type);
export const KINDS: Record<string, string> = {
  CONFIRMED_MISMATCH: "Conflicting confirmed times",
  AIS_DISCREPANCY: "AIS discrepancy",
  ESTIMATE_DISCREPANCY: "Estimate discrepancy",
  DUPLICATE: "Possible duplicate record",
};

/** Pure classification. It never changes an event. */
export function findConflicts(events: Ev[], rules: Rule[]) {
  const found: { type: string; kind: string; eventA: number; eventB: number; minutes: number }[] = [];
  const sorted = [...events].sort((a, b) => a.id - b.id);
  sorted.forEach((a, i) => sorted.slice(i + 1).forEach((b) => {
    const rule = rules.find((r) => r.type === ruleKey(a.type));
    if (a.type !== b.type || !rule) return;
    const minutes = Math.round(Math.abs(a.eventTime.getTime() - b.eventTime.getTime()) / 60_000);
    const confirmed = a.status === "CONFIRMED" && b.status === "CONFIRMED";
    let kind = "";
    if (a.area === b.area && minutes <= rule.duplicateMinutes && (a.source === b.source || confirmed)) kind = "DUPLICATE";
    else if (!isSingle(a.type) || a.status === "PENDING" || b.status === "PENDING") return;
    else if (confirmed) { if (minutes > rule.confirmedMinutes) kind = "CONFIRMED_MISMATCH"; }
    else if (minutes > rule.aisMinutes) kind = [a, b].some((e) => e.status !== "CONFIRMED" && AIS_SOURCES.includes(e.source)) ? "AIS_DISCREPANCY" : "ESTIMATE_DISCREPANCY";
    if (kind) found.push({ type: a.type, kind, eventA: a.id, eventB: b.id, minutes });
  }));
  return found;
}
