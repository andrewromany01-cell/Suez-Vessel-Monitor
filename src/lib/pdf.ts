import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { NOTE, type Report } from "./report";

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/[^\x20-\x7e\xa0-\xff’‘“”–—]/g, "?");

export async function toPdf(r: Report) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const size: [number, number] = [842, 595];
  let page = doc.addPage(size), y = 555;
  const wrap = (text: string, width: number, f = font) => {
    const lines = [""];
    for (const word of clean(text).split(" ")) {
      let rest = word;
      const joined = lines.at(-1) ? `${lines.at(-1)} ${rest}` : rest;
      if (f.widthOfTextAtSize(joined, 9) <= width) { lines[lines.length - 1] = joined; continue; }
      if (lines.at(-1)) lines.push("");
      while (f.widthOfTextAtSize(rest, 9) > width) {
        let n = rest.length - 1;
        while (f.widthOfTextAtSize(rest.slice(0, n), 9) > width) n--;
        lines[lines.length - 1] = rest.slice(0, n); lines.push(""); rest = rest.slice(n);
      }
      lines[lines.length - 1] = rest;
    }
    return lines;
  };
  const row = (cells: string[], widths: number[], head = false) => {
    const f = head ? bold : font;
    const cols = cells.map((c, i) => wrap(c, widths[i] - 8, f));
    const count = Math.max(...cols.map((c) => c.length));
    for (let line = 0; line < count; line++) {
      if (y < 45) { page = doc.addPage(size); y = 555; }
      let x = 40;
      cols.forEach((c, i) => { if (c[line]) page.drawText(c[line], { x, y, size: 9, font: f }); x += widths[i]; });
      y -= 12;
    }
    page.drawLine({ start: { x: 40, y: y + 7 }, end: { x: 802, y: y + 7 }, thickness: 0.4, color: rgb(0.75, 0.8, 0.83) });
    y -= 4;
  };
  const heading = (t: string) => { if (y < 90) { page = doc.addPage(size); y = 555; } y -= 8; page.drawText(clean(t), { x: 40, y, size: 13, font: bold, color: rgb(0.04, 0.43, 0.46) }); y -= 18; };

  heading(r.title);
  row([r.generated], [762]);
  heading("Executive summary");
  r.summary.forEach(([k, v]) => row([k, v], [150, 612]));
  heading("Operational timeline");
  const tw = [185, 120, 60, 80, 90, 227];
  row(["Event", "Time", "Basis", "Elapsed", "Source", "Notes"], tw, true);
  r.timeline.forEach((t) => row([t.event, t.time, t.basis, t.elapsed, t.source, t.notes], tw));
  if (!r.timeline.length) row(["No events recorded."], [762]);
  heading("Durations");
  r.durations.forEach((d) => row([d.name, d.value, d.basis], [220, 140, 100]));
  if (!r.durations.length) row(["Not enough recorded events to calculate durations."], [762]);
  if (r.observations.length) {
    heading("Source observations");
    const ow = [130, 100, 120, 130, 282];
    row(["Observed", "Source", "Position", "Reported ETA", "Notes"], ow, true);
    r.observations.forEach((o) => row([o.time, o.source, o.position, o.eta, o.notes], ow));
  }
  y -= 6;
  row([`${NOTE} Voided events excluded: ${r.voided}.`], [762]);
  return doc.save();
}
