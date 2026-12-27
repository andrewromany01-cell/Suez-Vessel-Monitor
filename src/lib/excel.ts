import ExcelJS from "exceljs";
import { NOTE, type Report } from "./report";

export async function toExcel(r: Report) {
  const book = new ExcelJS.Workbook();
  const sheet = (name: string, widths: number[], rows: (string | number | null)[][], head = true) => {
    const s = book.addWorksheet(name, { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    s.columns = widths.map((width) => ({ width, style: { alignment: { wrapText: true, vertical: "top" } } }));
    s.addRows(rows);
    if (head) { s.getRow(1).font = { bold: true }; s.views = [{ state: "frozen", ySplit: 1 }]; }
    return s;
  };
  sheet("Executive Summary", [24, 80], [[r.title], [r.generated], [], ...r.summary, [], ["Basis", NOTE]]);
  const t = sheet("Timeline", [38, 24, 12, 16, 18, 50], [["Event", "Time", "Basis", "Elapsed", "Source", "Notes"], ...r.timeline.map((x) => [x.event, x.time, x.basis, x.elapsed, x.source, x.notes])]);
  r.timeline.forEach((x, i) => {
    const argb = x.basis === "Actual" ? "FFD9EFE2" : x.basis === "Conflict" ? "FFF8D7D5" : "FFFFF0CC";
    t.getRow(i + 2).getCell(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
  });
  sheet("Durations", [30, 20, 12, 12], [["Period", "Duration", "Hours", "Basis"], ...r.durations.map((d) => [d.name, d.value, d.hours, d.basis])]);
  sheet("Observations", [24, 18, 22, 24, 50], [["Observed", "Source", "Position", "Reported ETA", "Notes"], ...r.observations.map((o) => [o.time, o.source, o.position, o.eta, o.notes])]);
  return new Uint8Array(await book.xlsx.writeBuffer());
}
