"use server";
import { revalidatePath } from "next/cache";
import * as s from "../lib/service";
import type { Result } from "./ActionForm";

type F = Record<string, string>;
async function run(form: FormData, fn: (f: F) => Promise<string | void>): Promise<Result> {
  try {
    const to = await fn(Object.fromEntries(form) as F);
    revalidatePath("/", "layout");
    return { to: to || undefined };
  } catch (e) { return { error: e instanceof Error ? e.message : "Save failed" }; }
}
export async function register(f: FormData) { return run(f, async (d) => `/voyages/${(await s.createVoyage(d)).id}`); }
export async function event(id: number, f: FormData) { return run(f, (d) => s.addEvent(id, d)); }
export async function observe(id: number, f: FormData) { return run(f, (d) => s.addObservation(id, d)); }
export async function status(eventId: number, f: FormData) { return run(f, (d) => s.setStatus(eventId, d.status, d.reason, d)); }
export async function correct(eventId: number, f: FormData) { return run(f, (d) => s.correctEvent(eventId, d.time, d.reason, d)); }
export async function voidIt(eventId: number, f: FormData) { return run(f, (d) => s.voidEvent(eventId, d.reason)); }
export async function complete(id: number, f: FormData) { return run(f, () => s.completeVoyage(id)); }
export async function reopen(id: number, f: FormData) { return run(f, (d) => s.reopenVoyage(id, d.reason)); }
export async function anchorage(f: FormData) { return run(f, (d) => s.saveAnchorage(d.name, d.retire === "yes")); }
export async function source(f: FormData) { return run(f, (d) => s.saveSource(d.name, d.url)); }
export async function rule(type: string, f: FormData) { return run(f, (d) => s.saveRule(type, d)); }
