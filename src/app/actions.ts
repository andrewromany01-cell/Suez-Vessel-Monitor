"use server";
import { redirect } from "next/navigation";
import { addEvent, addObservation, completeVoyage, createVoyage, reopenVoyage, setStatus, voidEvent } from "../lib/service";
import { db } from "../lib/db";

async function run(form: FormData, back: string, fn: (f: Record<string, string>) => Promise<string | void>) {
  let to = back;
  try { to = (await fn(Object.fromEntries(form) as Record<string, string>)) || back; }
  catch (e) { to = `${back}?error=${encodeURIComponent(e instanceof Error ? e.message : "Save failed")}`; }
  redirect(to);
}
export async function register(form: FormData) { await run(form, "/", async (f) => `/voyages/${(await createVoyage(f)).id}`); }
export async function event(id: number, form: FormData) { await run(form, `/voyages/${id}`, (f) => addEvent(id, f)); }
export async function observe(id: number, form: FormData) { await run(form, `/voyages/${id}`, (f) => addObservation(id, f)); }
export async function status(id: number, eventId: number, form: FormData) { await run(form, `/voyages/${id}`, (f) => setStatus(eventId, f.status, f.reason)); }
export async function anchorage(form: FormData) {
  await run(form, "/", async (f) => { const name = f.name.trim().toUpperCase(); if (name) await db.anchorage.upsert({ where: { name }, create: { name }, update: {} }); });
}
export async function voidIt(id: number, eventId: number, form: FormData) { await run(form, `/voyages/${id}`, (f) => voidEvent(eventId, f.reason)); }
export async function complete(id: number, form: FormData) { await run(form, `/voyages/${id}`, () => completeVoyage(id)); }
export async function reopen(id: number, form: FormData) { await run(form, `/voyages/${id}`, (f) => reopenVoyage(id, f.reason)); }
