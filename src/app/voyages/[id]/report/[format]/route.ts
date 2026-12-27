import { db } from "../../../../../lib/db";
import { toExcel } from "../../../../../lib/excel";
import { toPdf } from "../../../../../lib/pdf";
import { buildReport } from "../../../../../lib/report";

export async function GET(_: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await params;
  const n = Number(id);
  const v = Number.isInteger(n) && (format === "pdf" || format === "xlsx") ? await db.voyage.findUnique({ where: { id: n }, include: { events: true, observations: { orderBy: { observedAt: "asc" } } } }) : null;
  if (!v) return new Response("Not found", { status: 404 });
  const report = buildReport({ ...v, conflicts: await db.conflict.findMany({ where: { voyageId: v.id } }) });
  const body = format === "pdf" ? await toPdf(report) : await toExcel(report);
  return new Response(new Uint8Array(body), { headers: {
    "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="voyage-${v.imo}-${v.id}.${format}"`,
    "Cache-Control": "no-store",
  } });
}
