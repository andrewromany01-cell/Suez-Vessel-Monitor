import Link from "next/link";
import { db } from "../lib/db";
import { effectiveStatus, freshness, show } from "../lib/domain";
import { ActionForm } from "./ActionForm";
import { anchorage, register, rule, source } from "./actions";
export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ q?: string; view?: string }> }) {
  const { q = "", view } = await searchParams;
  const voyages = await db.voyage.findMany({
    where: { completedAt: view === "archive" ? { not: null } : null, ...(q && { OR: [{ vesselName: { contains: q } }, { imo: { contains: q } }, { reference: { contains: q } }] }) },
    include: { events: { where: { voidedAt: null }, orderBy: { eventTime: "desc" } }, observations: { orderBy: { observedAt: "desc" } } },
    orderBy: { originalEta: "asc" },
  });
  const areas = await db.anchorage.findMany({ where: { retired: false } });
  const links = await db.source.findMany();
  const rules = await db.conflictRule.findMany();
  const flagged = new Set((await db.conflict.findMany({ where: { resolvedAt: null } })).map((c) => c.voyageId));
  return <>
    <section>
      <h2>{view === "archive" ? "Archive" : "Active voyages"}</h2>
      <p><Link href={view === "archive" ? "/" : "/?view=archive"}>{view === "archive" ? "Show active voyages" : "Show archive"}</Link></p>
      <form>{view === "archive" && <input type="hidden" name="view" value="archive" />}<input name="q" defaultValue={q} placeholder="Name, IMO or reference" /><button>Search</button></form>
      {voyages.length === 0 ? <p>No voyages found.</p> :
        <table><thead><tr><th>Vessel</th><th>Direction</th><th>Arrival side</th><th>Canal entry port</th><th>Original ETA</th><th>Latest reported ETA</th><th>Last event</th><th>Last observation</th></tr></thead><tbody>
          {voyages.map((v) => <tr key={v.id}>
            <td><Link href={`/voyages/${v.id}`}>{v.vesselName}</Link><br />IMO {v.imo}</td><td>{v.direction}</td><td>{v.arrivalSide}</td><td>{v.canalEntryPort}</td><td>{show(v.originalEta)}</td>
            <td>{(() => { const eta = v.observations.find((o) => o.reportedEta)?.reportedEta; return eta ? show(eta) : "None"; })()}</td>
            <td>{v.events[0] ? `${v.events[0].type} (${effectiveStatus(v.events[0]).toLowerCase()})` : "None"}{(flagged.has(v.id) || v.events.some((e) => e.status === "CONFLICT")) && <b className="error"> Conflict</b>}</td>
            <td>{v.observations[0] ? `${freshness(v.observations[0].observedAt)}, ${show(v.observations[0].observedAt)}` : "None"}</td>
          </tr>)}
        </tbody></table>}
    </section>
    <section>
      <h2>Register a voyage</h2>
      <ActionForm action={register}>
        <label>Vessel name<input name="vesselName" required /></label>
        <label>IMO number<input name="imo" required pattern="\d{7}" /></label>
        <label>Direction<select name="direction"><option>Northbound</option><option>Southbound</option></select></label>
        <label>Arrival side<select name="arrivalSide"><option>Suez</option><option>Port Said</option></select></label>
        <p>Canal entry port follows direction: Northbound enters at Suez, Southbound at Port Said.</p>
        <label>Vessel’s ETA (Cairo time)<input type="datetime-local" name="eta" required /></label>
        <label>Reference<input name="reference" /></label>
        <label>Notes<input name="notes" /></label>
        <button>Register voyage</button>
      </ActionForm>
    </section>
    <section>
      <h2>Anchorage labels</h2>
      <p>{areas.map((a) => a.name).join(", ")}</p>
      <ActionForm action={anchorage}><label>Label<input name="name" required /></label><label>Action<select name="retire"><option value="no">Add or restore</option><option value="yes">Retire</option></select></label><button>Save label</button></ActionForm>
    </section>
    <section>
      <h2>Source links</h2>
      <p>Use {"{imo}"} where the IMO number belongs.</p>
      {links.map((l) => <ActionForm key={l.name} action={source}><input type="hidden" name="name" value={l.name} /><label className="grow">{l.name === "FindShip" ? "FindShip: external app link, not a live web AIS source" : l.name}<input name="url" defaultValue={l.url} required /></label><button>Save link</button></ActionForm>)}
    </section>
    <section>
      <h2>Conflict tolerances (minutes)</h2>
      <p>Starting values are placeholders. Set them to your operating practice. Saving rechecks all active voyages.</p>
      {rules.map((r) => <ActionForm key={r.type} action={rule.bind(null, r.type)}><b className="w-56">{r.type}</b><label>Confirmed<input name="confirmedMinutes" type="number" min="0" defaultValue={r.confirmedMinutes} /></label><label>AIS or estimate<input name="aisMinutes" type="number" min="0" defaultValue={r.aisMinutes} /></label><label>Duplicate<input name="duplicateMinutes" type="number" min="0" defaultValue={r.duplicateMinutes} /></label><button>Save</button></ActionForm>)}
    </section>
    <section>
      <h2>Backup</h2>
      <p><a href="/backup" download>Download database backup</a>. To restore, stop the app and run <code>npm run restore -- your-backup.db</code>.</p>
    </section>
  </>;
}
