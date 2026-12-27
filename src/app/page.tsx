import Link from "next/link";
import { db } from "../lib/db";
import { show } from "../lib/domain";
import { anchorage, register } from "./actions";
export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ q?: string; view?: string; error?: string }> }) {
  const { q = "", view, error } = await searchParams;
  const voyages = await db.voyage.findMany({
    where: { completedAt: view === "archive" ? { not: null } : null, ...(q && { OR: [{ vesselName: { contains: q } }, { imo: { contains: q } }, { reference: { contains: q } }] }) },
    include: { events: { where: { voidedAt: null }, orderBy: { eventTime: "desc" } }, observations: { where: { reportedEta: { not: null } }, orderBy: { observedAt: "desc" }, take: 1 } },
    orderBy: { originalEta: "asc" },
  });
  const areas = await db.anchorage.findMany();
  return <>
    {error && <p className="error">{error}</p>}
    <section>
      <h2>{view === "archive" ? "Archive" : "Active voyages"}</h2>
      <p><Link href={view === "archive" ? "/" : "/?view=archive"}>{view === "archive" ? "Show active voyages" : "Show archive"}</Link></p>
      <form>{view === "archive" && <input type="hidden" name="view" value="archive" />}<input name="q" defaultValue={q} placeholder="Name, IMO or reference" /><button>Search</button></form>
      {voyages.length === 0 ? <p>No voyages found.</p> :
        <table><thead><tr><th>Vessel</th><th>Direction</th><th>Arrival side</th><th>Canal entry port</th><th>Original ETA</th><th>Latest reported ETA</th><th>Last event</th></tr></thead><tbody>
          {voyages.map((v) => <tr key={v.id}>
            <td><Link href={`/voyages/${v.id}`}>{v.vesselName}</Link><br />IMO {v.imo}</td><td>{v.direction}</td><td>{v.arrivalSide}</td><td>{v.canalEntryPort}</td><td>{show(v.originalEta)}</td>
            <td>{v.observations[0]?.reportedEta ? show(v.observations[0].reportedEta) : "None"}</td>
            <td>{v.events[0] ? `${v.events[0].type} (${v.events[0].status.toLowerCase()})` : "None"}{v.events.some((e) => e.status === "CONFLICT") && <b className="error"> Conflict</b>}</td>
          </tr>)}
        </tbody></table>}
    </section>
    <section>
      <h2>Register a voyage</h2>
      <form action={register}>
        <label>Vessel name<input name="vesselName" required /></label>
        <label>IMO number<input name="imo" required pattern="\d{7}" /></label>
        <label>Direction<select name="direction"><option>Northbound</option><option>Southbound</option></select></label>
        <label>Arrival side<select name="arrivalSide"><option>Suez</option><option>Port Said</option></select></label>
        <p>Canal entry port follows direction: Northbound enters at Suez, Southbound at Port Said.</p>
        <label>Vessel’s ETA (Cairo time)<input type="datetime-local" name="eta" required /></label>
        <label>Reference<input name="reference" /></label>
        <label>Notes<input name="notes" /></label>
        <button>Register voyage</button>
      </form>
    </section>
    <section>
      <h2>Anchorage labels</h2>
      <p>{areas.map((a) => a.name).join(", ")}</p>
      <form action={anchorage}><label>New label<input name="name" required /></label><button>Add label</button></form>
    </section>
  </>;
}
