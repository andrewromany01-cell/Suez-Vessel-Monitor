"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export type Result = { error?: string; to?: string };
/** Submits without React's automatic form reset, so entries survive a validation error. */
export function ActionForm({ action, children }: { action: (f: FormData) => Promise<Result>; children: React.ReactNode }) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const router = useRouter();
  return <form onSubmit={(e) => {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    start(async () => {
      const r = await action(data);
      setError(r.error ?? "");
      if (!r.error) { form.reset(); if (r.to) router.push(r.to); }
    });
  }}>
    <fieldset disabled={busy} className="contents">{children}</fieldset>
    {error && <p role="alert" className="error w-full">{error}</p>}
  </form>;
}
