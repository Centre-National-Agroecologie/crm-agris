import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL n'est pas défini");

export const pool = mysql.createPool({ uri: url, connectionLimit: 10, timezone: "Z", dateStrings: false });
export const db = drizzle(pool, { schema, mode: "default" });
export type DB = typeof db;
export { schema };
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Exécuteur de requêtes : la connexion par défaut ou une transaction en cours */
export type Executor = DB | Tx;
