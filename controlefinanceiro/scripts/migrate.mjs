// Aplica as migrações de sql/*.sql no banco (Supabase/Postgres), em ordem,
// uma única vez cada. O que já foi aplicado fica registrado em schema_migrations.
//
// Uso:  DATABASE_URL=postgresql://... node scripts/migrate.mjs
//
// - Arquivos com "-- @manual" na primeira linha são ignorados (migrações que
//   precisam de conferência humana antes de rodar, como a 002).
// - Cada arquivo roda numa transação: se falhar, nada dele é aplicado.
// - Se um arquivo já aplicado for alterado, o script avisa mas não reaplica.
//   Para mudar o banco, crie um arquivo novo (004_..., 005_...).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "sql");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL não definida.");
  process.exit(1);
}

// Diagnóstico sem expor a senha: mostra só o formato do que foi recebido.
try {
  const u = new URL(url.trim());
  console.log(`Conectando em ${u.hostname}:${u.port || "5432"} como ${decodeURIComponent(u.username)} (protocolo ${u.protocol})`);
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname.includes(".")) {
    console.error("DATABASE_URL com formato inesperado: esperado postgresql://usuario:senha@host:porta/postgres");
    process.exit(1);
  }
} catch {
  console.error(`DATABASE_URL não é uma URL válida (começa com "${url.slice(0, 12).replace(/[^\w:/.-]/g, "?")}…"). Esperado: postgresql://usuario:senha@host:porta/postgres`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url.trim(), ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  // Evita duas execuções simultâneas (ex: dois pushes seguidos).
  await client.query("SELECT pg_advisory_lock(727274)");
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  const { rows } = await client.query("SELECT name, checksum FROM schema_migrations");
  const aplicadas = new Map(rows.map((r) => [r.name, r.checksum]));

  const arquivos = fs.readdirSync(dir).filter((f) => /^\d+.*\.sql$/.test(f)).sort();
  let novas = 0;

  for (const nome of arquivos) {
    const sql = fs.readFileSync(path.join(dir, nome), "utf8");
    if (sql.split(/\r?\n/, 1)[0].includes("@manual")) {
      console.log(`- ${nome}: manual, ignorada`);
      continue;
    }
    const checksum = crypto.createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
    if (aplicadas.has(nome)) {
      if (aplicadas.get(nome) !== checksum) {
        console.warn(`! ${nome}: já aplicada, mas o arquivo mudou depois. Crie uma migração nova.`);
      } else {
        console.log(`- ${nome}: já aplicada`);
      }
      continue;
    }
    console.log(`> aplicando ${nome}…`);
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [nome, checksum]);
      await client.query("COMMIT");
      novas++;
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(`x ${nome} falhou: ${err.message}`);
      process.exitCode = 1;
      break;
    }
  }
  if (!process.exitCode) console.log(`Concluído: ${novas} migração(ões) nova(s).`);
} finally {
  await client.end();
}
