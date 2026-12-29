import { notFound } from "next/navigation";
import { KINDS } from "../../../lib/conflicts";
import { db } from "../../../lib/db";
import { EVIDENCE, SOURCES, STATUSES, completionProblem, effectiveStatus, eventTypes, freshness, show } from "../../../lib/domain";
import { ActionForm } from "../../ActionForm";
import { complete, correct, event, observe, reopen, status, voidIt } from "../../actions";
export const dynamic = "force-dynamic";

const Select = ({ name, label, options }: { name: string; label: string; options: string[] }) =>
  <label>{label}<select name={name}>{options.map((o) => <option key={o}>{o}</option>)}</select></label>;
const Evidence = () => <><Select name="evidenceType" label="Evidence (confirmed only)" options={["", ...EVIDENCE]} /><label>Evidence reference<input name="evidenceRef" /></label></>;
const Time = ({ name, label, required = true }: { name: string; label: string; required?: boolean }) =>
  <label>{label}<input type="datetime-local" name={name} required={required} /></label>;

export default async function VoyagePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const v = Number.isInteger(id) ? await db.voyage.findUnique({ where: { id }, include: { events: { orderBy: { eventTime: "asc" } }, observations: { orderBy: { observedAt: "desc" } } } }) : null;
  if (!v) notFound();
  const areas = (await db.anchorage.findMany({ where: { retired: false } })).map((a) => a.name);
  const audit = await db.audit.findMany({ where: { voyageId: id }, orderBy: { id: "desc" } });
  const links = await db.source.findMany();
  const conflicts = await db.conflict.findMany({ where: { voyageId: id, resolvedAt: null } });
  const describe = (eventId: number) => { const e = v.events.find((x) => x.id === eventId); return e ? `${show(e.eventTime)} (${e.status.toLowerCase()}, ${e.source})` : ""; };
  const incomplete = v.completedAt ? completionProblem(v.direction, v.events, conflicts) : null;
  return <>
    <h1>{v.vesselName}</h1>
    <p>IMO {v.imo}. {v.direction}. Arrival side: {v.arrivalSide}. Canal entry port: {v.canalEntryPort}. Original ETA <b>{show(v.originalEta)}</b>. {v.reference} {v.notes}</p>
    <p>Voyage report: <a href={`/voyages/${id}/report/pdf`}>Download PDF</a>, <a href={`/voyages/${id}/report/xlsx`}>Download Excel</a></p>
    <p>Check position: {links.map((l) => <a key={l.name} className="mr-3" href={l.url.replace("{imo}", v.imo)} target="_blank" rel="noreferrer">{l.name === "FindShip" ? "FindShip (external app link, not live web AIS)" : l.name}</a>)}</p>
    {conflicts.length > 0 && <section><h2>Open conflicts</h2><ul>{conflicts.map((c) => <li key={c.id} className="error">{c.type}: {KINDS[c.kind]}, {c.minutes} min apart. {describe(c.eventA)} and {describe(c.eventB)}.</li>)}</ul><p>No time has been changed. Correct or void the wrong entry.</p></section>}
    <section>
      <h2>Passage timeline</h2>
      {v.completedAt
        ? <ActionForm action={reopen.bind(null, id)}><b>Completed {show(v.completedAt)}</b><label>Reason<input name="reason" required /></label><button>Reopen voyage</button></ActionForm>
        : <ActionForm action={complete.bind(null, id)}><button>Complete voyage</button></ActionForm>}
      {incomplete && <p className="error">Completed under earlier rules. {incomplete} Reopen to fix.</p>}
      {v.events.length === 0 && <p>No events yet.</p>}
      <ol className="strip">{v.events.map((e) => <li key={e.id} className={e.voidedAt ? "VOID" : effectiveStatus(e)}>
        <b>{e.type}</b> {e.area}<br />{show(e.eventTime)}. {effectiveStatus(e) === "UNVERIFIED" ? "unverified (no evidence on record)" : e.status.toLowerCase()}, from {e.source}. {e.evidenceType && `Evidence: ${e.evidenceType}, ${e.evidenceRef}.`} {e.notes}
        {e.voidedAt && <b> Voided</b>}
        {!e.voidedAt && !v.completedAt && <><ActionForm action={status.bind(null, e.id)}><Select name="status" label="New status" options={STATUSES} /><label>Basis<input name="reason" required /></label><Evidence /><button>Change status</button></ActionForm>
        <ActionForm action={correct.bind(null, e.id)}><Time name="time" label="Corrected time (Cairo)" /><label>Reason<input name="reason" required /></label>{e.status === "CONFIRMED" && <Evidence />}<button>Correct time</button></ActionForm>
        <ActionForm action={voidIt.bind(null, e.id)}><label>Reason<input name="reason" required /></label><button>Void event</button></ActionForm></>}
      </li>)}</ol>
      {!v.completedAt && <><h3>Add event</h3>
      <ActionForm action={event.bind(null, id)}>
        <Select name="type" label="Event" options={eventTypes(v.arrivalSide, v.canalEntryPort)} />
        <Time name="time" label="Time (Cairo)" />
        <Select name="source" label="Source" options={SOURCES} />
        <Select name="status" label="Status" options={["ESTIMATED", "CONFIRMED", "PENDING", "CONFLICT"]} />
        <Select name="area" label="Anchorage (anchor only)" options={["", ...areas]} />
        <Evidence />
        <label>Notes<input name="notes" /></label><button>Add event</button>
      </ActionForm></>}
    </section>
    <section>
      <h2>Source observations</h2>
      <table><tbody>{v.observations.map((o) => <tr key={o.id}><td>{show(o.observedAt)}</td><td>{o.source}</td><td>{o.lat ?? "–"}, {o.lon ?? "–"}</td><td>{o.reportedEta ? `ETA ${show(o.reportedEta)}` : ""}</td><td>{o.sog != null && `SOG ${o.sog} kn`} {o.cog != null && `COG ${o.cog}`}</td><td>{freshness(o.observedAt)}</td><td>{o.notes}</td></tr>)}</tbody></table>
      {!v.completedAt && <ActionForm action={observe.bind(null, id)}>
        <Select name="source" label="Source" options={SOURCES.slice(1)} />
        <Time name="time" label="Observed at (Cairo)" />
        <label>Latitude<input name="lat" type="number" step="any" /></label><label>Longitude<input name="lon" type="number" step="any" /></label>
        <label>SOG (knots)<input name="sog" type="number" step="any" min="0" /></label><label>COG (degrees)<input name="cog" type="number" step="any" min="0" max="360" /></label>
        <Time name="eta" label="Reported ETA" required={false} />
        <label>Notes<input name="notes" /></label><button>Add observation</button>
      </ActionForm>}
    </section>
    <section><h2>Audit history</h2><table><tbody>{audit.map((a) => <tr key={a.id}><td>{show(a.at)}</td><td>{a.action}</td><td>{a.detail}</td></tr>)}</tbody></table></section>
  </>;
}
