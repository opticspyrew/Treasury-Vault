import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

test('prepared migrations preserve accounts, defaults, constraints and audit index', {
  skip: !process.env.TEST_DATABASE_URL && 'BLOCKED: TEST_DATABASE_URL is required',
}, async () => {
  await import('../../../artifacts/api-server/tests/isolated-database.mjs');
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query('BEGIN');
    const schema = `verification_${crypto.randomUUID().replaceAll('-', '')}`;
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path TO ${schema}`);
    await client.query(`CREATE TABLE users (id serial PRIMARY KEY, email text UNIQUE NOT NULL, balance_btc real NOT NULL DEFAULT 7);
      CREATE TABLE admin_activity_log (id serial PRIMARY KEY, event_type text, metadata jsonb);
      INSERT INTO users(email, balance_btc) VALUES ('existing@example.test', 3.5)`);
    for (const file of ['20261112_reported_loss.sql', '20261112_security_lock.sql']) {
      await client.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
    }
    const old = (await client.query('SELECT * FROM users')).rows[0];
    assert.equal(old.email, 'existing@example.test');
    assert.equal(old.balance_btc, 3.5);
    assert.equal(old.reported_loss_usd, null);
    assert.equal(old.failed_passwords, 0);
    assert.equal(old.security_otp_attempts, 0);
    assert.equal(old.security_locked_at, null);
    const fresh = (await client.query("INSERT INTO users(email) VALUES ('new@example.test') RETURNING *")).rows[0];
    assert.equal(fresh.balance_btc, 0);
    for (const invalid of ['-0.01', '1000000.01']) {
      await client.query('SAVEPOINT invalid_loss');
      await assert.rejects(client.query('UPDATE users SET reported_loss_usd = $1 WHERE id = $2', [invalid, old.id]), { code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT invalid_loss');
    }
    await client.query('UPDATE users SET reported_loss_usd = 1000000 WHERE id = $1', [old.id]);
    assert.equal((await client.query('SELECT balance_btc FROM users WHERE id = $1', [old.id])).rows[0].balance_btc, 3.5);
    const index = await client.query('SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = $2', [schema, 'admin_activity_user_event_id']);
    assert.equal(index.rowCount, 1);
    assert.match(index.rows[0].indexdef, /userId/);
    assert.match(index.rows[0].indexdef, /id DESC/);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
});

test('full Drizzle legacy schema migrates without account, session or case loss', {
  skip: !process.env.TEST_DATABASE_URL && 'BLOCKED: TEST_DATABASE_URL is required',
}, async () => {
  await import('../../../artifacts/api-server/tests/isolated-database.mjs');
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const { getTableConfig } = await import('drizzle-orm/pg-core');
  const { users, adminActivityLog } = await import('../src/schema/index.ts');
  assert.ok(getTableConfig(users).checks.some(c => c.name === 'users_reported_loss_range'));
  assert.ok(getTableConfig(adminActivityLog).indexes.some(i => i.config.name === 'admin_activity_user_event_id'));
  let ddl = execFileSync('pnpm', ['exec', 'drizzle-kit', 'export', '--config', 'drizzle.config.ts'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: '/tmp', DATABASE_URL: process.env.TEST_DATABASE_URL },
  });
  // Reconstruct the full schema immediately before the prepared changes.
  ddl = ddl.replace(/CREATE TABLE "wallet_settlement_credits" \([\s\S]*?\);\n/g, '')
    .replace(/^ALTER TABLE "wallet_settlement_credits"[^\n]*\n/gm, '')
    .replace(/^.*"(?:reported_loss_usd|failed_passwords|security_locked_at|security_otp_hash|security_otp_salt|security_otp_expires_at|security_otp_sent_at|security_otp_attempts)"[^\n]*\n/gm, '')
    .replace(/UNIQUE\("replit_sub"\),/, 'UNIQUE("replit_sub")')
    .replace(/^CREATE INDEX "admin_activity_user_event_id"[^\n]*\n/gm, '')
    .replace('"balance_btc" real DEFAULT 0', '"balance_btc" real DEFAULT 7');
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await client.connect(); await client.query('BEGIN');
    const schema = `full_verification_${crypto.randomUUID().replaceAll('-', '')}`;
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path TO ${schema}`);
    await client.query(ddl.replaceAll('"public".', `"${schema}".`));
    const user = (await client.query("INSERT INTO users(name,email,balance_btc) VALUES ('Legacy','legacy@example.test',3.5) RETURNING id")).rows[0];
    await client.query("INSERT INTO user_sessions(user_id,token,expires_at) VALUES ($1,'legacy-token',now()+interval '1 day')",[user.id]);
    const c = (await client.query("INSERT INTO admin_clients(name,email) VALUES ('Legacy','legacy@example.test') RETURNING id")).rows[0];
    const r = (await client.query("INSERT INTO admin_service_requests(client_id,txn_id) VALUES ($1,'legacy-case') RETURNING id",[c.id])).rows[0];
    await client.query("INSERT INTO admin_activity_log(event_type,description,client_id,service_request_id) VALUES ('legacy','existing audit',$1,$2)",[c.id,r.id]);
    for(const file of ['20261112_reported_loss.sql','20261112_security_lock.sql','20261114_wallet_settlement_credits.sql'])
      await client.query(await readFile(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
    const legacy = (await client.query('SELECT * FROM users WHERE id=$1',[user.id])).rows[0];
    assert.equal(legacy.balance_btc,3.5); assert.equal(legacy.reported_loss_usd,null);
    assert.equal(legacy.failed_passwords,0); assert.equal(legacy.security_otp_attempts,0);
    for(const table of ['user_sessions','admin_clients','admin_service_requests','admin_activity_log'])
      assert.equal((await client.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n,1);
    const fresh = (await client.query("INSERT INTO users(name,email) VALUES ('Fresh','fresh@example.test') RETURNING *")).rows[0];
    assert.equal(fresh.balance_btc,0);
    for(const amount of ['-0.01','1000000.01']) {
      await client.query('SAVEPOINT invalid');
      await assert.rejects(client.query('UPDATE users SET reported_loss_usd=$1 WHERE id=$2',[amount,user.id]),{code:'23514'});
      await client.query('ROLLBACK TO SAVEPOINT invalid');
    }
    const indexes = (await client.query('SELECT indexdef FROM pg_indexes WHERE schemaname=$1',[schema])).rows;
    assert.ok(indexes.some(i=>i.indexdef.includes('admin_activity_user_event_id') && i.indexdef.includes('userId') && i.indexdef.includes('id DESC')));
    assert.ok(indexes.some(i=>i.indexdef.includes('wallet_settlement_event_key')));
    assert.ok(indexes.some(i=>i.indexdef.includes('wallet_settlement_reference_key')));
  } finally { await client.query('ROLLBACK').catch(()=>{}); await client.end(); }
});
