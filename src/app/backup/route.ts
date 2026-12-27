import Database from "better-sqlite3";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const dynamic = "force-dynamic";
export async function GET() {
  const dir = await mkdtemp(join(tmpdir(), "svm-"));
  const source = new Database((process.env.DATABASE_URL ?? "file:./data.db").replace("file:", ""), { fileMustExist: true });
  try {
    await source.backup(join(dir, "backup.db"));
    const name = `suez-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.db`;
    return new Response(new Uint8Array(await readFile(join(dir, "backup.db"))), { headers: { "Content-Type": "application/vnd.sqlite3", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  } finally { source.close(); await rm(dir, { recursive: true, force: true }); }
}
