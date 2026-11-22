import './isolated-database.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pool } from '@workspace/db';
// Called only with a newly created disposable database. No force/push workflow
// can accidentally drop application data: fail unless the schema is empty.
try {
  const tables = await pool.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'");
  if (tables.rows[0].n !== 0) throw new Error('Refusing to initialize a nonempty database');
  const ddl = execFileSync('pnpm',['exec','drizzle-kit','export','--config','drizzle.config.ts'],{
    cwd: fileURLToPath(new URL('../../../lib/db/',import.meta.url)), encoding:'utf8',
    env:{PATH:process.env.PATH,HOME:'/tmp',DATABASE_URL:process.env.TEST_DATABASE_URL},
  });
  await pool.query(ddl);
} finally { await pool.end(); }
