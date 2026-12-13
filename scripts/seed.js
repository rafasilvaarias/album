// Usage: npm run db:seed
import Database from "better-sqlite3";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const dbPath = resolve(process.env.DB_PATH ?? "data/wbmsc.db");
mkdirSync(dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.exec(readFileSync("db/schema.sql", "utf8"));
db.exec(readFileSync("db/seed.sql", "utf8"));

const { n } = db.prepare("SELECT COUNT(*) AS n FROM versions").get();
console.log(`${dbPath}: ${n} versions`);
db.close();
