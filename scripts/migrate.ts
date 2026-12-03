/**
 * Applique les migrations SQL du dossier ./drizzle.
 * Utilisé en dev (`bun run db:migrate`) et par le script de déploiement en production.
 */
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL n'est pas défini");

// MySQL peut mettre quelques secondes à accepter les connexions au démarrage du conteneur
let conn: mysql.Connection | undefined;
for (let attempt = 1; attempt <= 30; attempt++) {
  try {
    conn = await mysql.createConnection({ uri: url, multipleStatements: true });
    break;
  } catch (e) {
    if (attempt === 30) throw e;
    console.log(`Base indisponible, nouvel essai (${attempt}/30)…`);
    await Bun.sleep(2000);
  }
}

await migrate(drizzle(conn!), { migrationsFolder: new URL("../drizzle", import.meta.url).pathname });
console.log("Migrations appliquées.");
await conn!.end();
