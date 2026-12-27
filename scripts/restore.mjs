// Usage (stop the app first): npm run restore -- path/to/backup.db
import Database from "better-sqlite3";
import { copyFileSync, existsSync, rmSync } from "node:fs";
const file = process.argv[2];
const target = (process.env.DATABASE_URL ?? "file:./data.db").replace("file:", "");
if (!file || !existsSync(file)) throw new Error("Give the path to a backup file.");
const check = new Database(file, { readonly: true });
const ok = check.pragma("integrity_check", { simple: true }) === "ok" && check.prepare("SELECT 1 FROM sqlite_master WHERE name='Voyage'").get();
check.close();
if (!ok) throw new Error("This is not a valid Suez Vessel Monitor backup.");
if (existsSync(target)) {
  const keep = `${target}.pre-restore-${Date.now()}`;
  const current = new Database(target);
  await current.backup(keep);
  current.close();
  console.log("Current data saved to", keep);
}
for (const extra of ["-wal", "-shm", "-journal"]) rmSync(target + extra, { force: true });
copyFileSync(file, target);
console.log("Restored. Now run: npm run db:migrate");
