import Database from "better-sqlite3";
import { readdirSync, readFileSync } from "node:fs";
const db = new Database((process.env.DATABASE_URL ?? "file:./data.db").replace("file:", ""));
db.exec("CREATE TABLE IF NOT EXISTS _migrations(name TEXT PRIMARY KEY)");
for (const name of readdirSync("prisma/migrations").sort()) {
  if (db.prepare("SELECT 1 FROM _migrations WHERE name=?").get(name)) continue;
  db.transaction(() => {
    db.exec(readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8"));
    db.prepare("INSERT INTO _migrations VALUES(?)").run(name);
  })();
  console.log("applied", name);
}
