import './isolated-database.mjs';
import { requireTestApi } from './isolated-database.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '@workspace/db';
import { createAdminSession, validateAdminSession, deleteAdminSession } from '../src/lib/admin-sessions.ts';
import { parseBalance } from '../src/lib/wallet-balance.ts';

const base = requireTestApi();
const ip = () => `10.${Math.ceil(Math.random()*250)}.${Math.ceil(Math.random()*250)}.${Math.ceil(Math.random()*250)}`;
async function request(path: string, token?: string, body?: unknown, method = 'PATCH') {
  return fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip(),
    ...(token ? { 'x-admin-token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
}

test('real sessions, settlement ownership, caps, single-use credits, concurrency and audit rollback', async () => {
  const key = crypto.randomUUID().replaceAll('-', '');
  let a: number | undefined, b: number | undefined, clientId: number | undefined;
  const admin = await createAdminSession({});
  const query = (sql: string, params?: unknown[]) => pool.query(sql, params);
  try {
    assert.equal(await validateAdminSession(admin.token), true);
    const rows = await query("INSERT INTO users(email,name) VALUES ($1,'Wallet test'),($2,'Other test') RETURNING id", [`integrity-${key}@example.test`, `integrity-other-${key}@example.test`]);
    [a,b] = rows.rows.map(r => r.id);
    const path = `/admin/users/${a}/balance`;
    for (const invalid of [undefined, 'ordinary-user-token', 'bad-token'])
      assert.equal((await request(path, invalid, { amountUsd: 270 })).status, 401);
    assert.equal((await request(path, admin.token, { balanceBtc: 1e10 })).status, 400);
    assert.equal((await request(path, admin.token, { amountUsd: 1e9+1 })).status, 400);
    for (const raw of [true, null, '', [], {}, -1, 'Infinity'])
      assert.throws(() => parseBalance({ balanceBtc: raw }));
    assert.throws(() => parseBalance({ amountUsd: 1, balanceBtc: 1 }));
    assert.equal(parseBalance({ amountUsd: 0 }), 0);
    assert.equal(parseBalance({ balanceBtc: 0 }), 0);
    assert.equal((await request(path, admin.token, { amountUsd: 270 })).status, 400);
    const event = async (userId: number, reference: string, verified = true, amount = '270.00') => (await query(
      "INSERT INTO admin_activity_log(event_type,description,metadata) VALUES ('recovery_documented','Test settlement',$1) RETURNING id", [{ userId, recoveryAmountUsd: amount,
        verification: verified ? 'verified' : 'unverified', evidence: { kind: 'settlement', reference, verifiedBy: 'isolated-reconciler', verifiedAt: new Date().toISOString() } }])).rows[0].id;
    const reference = `settlement-${key}`;
    const foreign = await event(b!, `${reference}-foreign`);
    assert.equal((await request(path, admin.token, { amountUsd: 270, recoveryEventId: foreign })).status, 400);
    const unverified = await event(a!, `${reference}-unverified`, false);
    assert.equal((await request(path, admin.token, { amountUsd: 270, recoveryEventId: unverified })).status, 400);
    const valid = await event(a!, reference);
    assert.equal((await request(path, admin.token, { amountUsd: 540, recoveryEventId: valid })).status, 400);
    const concurrent = await Promise.all([request(path, admin.token, { amountUsd: 270, recoveryEventId: valid }), request(path, admin.token, { amountUsd: 540, recoveryEventId: valid })]);
    assert.equal(concurrent.filter(r => r.status === 200).length, 1);
    assert.equal((await query('SELECT count(*)::int AS n FROM wallet_settlement_credits WHERE user_id=$1',[a])).rows[0].n, 1);
    assert.equal((await query('SELECT balance_btc::double precision AS balance_btc FROM users WHERE id=$1',[a])).rows[0].balance_btc, Math.fround(.01));
    // Decreasing the wallet cannot reset the consumed settlement.
    assert.equal((await request(path, admin.token, { amountUsd: 0 })).status, 200);
    assert.equal((await request(path, admin.token, { amountUsd: 270, recoveryEventId: valid })).status, 409);
    const duplicate = await event(a!, reference);
    assert.equal((await request(path, admin.token, { amountUsd: 270, recoveryEventId: duplicate })).status, 409);
    // A trigger fails only this test user's balance/cancellation audits. Real
    // PostgreSQL must roll back the mutation and settlement consumption too.
    await query(`CREATE FUNCTION integrity_fail_${key}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.metadata->>'userId' = '${a}' AND NEW.event_type IN ('user_balance_updated','service_request_cancelled') THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $$`);
    await query(`CREATE TRIGGER integrity_fail_${key} BEFORE INSERT ON admin_activity_log FOR EACH ROW EXECUTE FUNCTION integrity_fail_${key}()`);
    const retryable = await event(a!, `${reference}-rollback`);
    assert.equal((await request(path, admin.token, { amountUsd: 270, recoveryEventId: retryable })).status, 500);
    assert.equal((await query('SELECT balance_btc::double precision AS balance_btc FROM users WHERE id=$1',[a])).rows[0].balance_btc, 0);
    assert.equal((await query('SELECT count(*)::int AS n FROM wallet_settlement_credits WHERE recovery_event_id=$1',[retryable])).rows[0].n, 0);
    clientId = (await query("INSERT INTO admin_clients(name,email) SELECT name,email FROM users WHERE id=$1 RETURNING id",[a])).rows[0].id;
    const txn = `integrity-${key}`;
    const serviceId = (await query("INSERT INTO admin_service_requests(client_id,txn_id,type) VALUES ($1,$2,'withdrawal') RETURNING id",[clientId,txn])).rows[0].id;
    const userToken = `user-${key}`;
    await query("INSERT INTO user_sessions(user_id,token,expires_at) VALUES ($1,$2,now()+interval '1 hour')",[a,userToken]);
    const cancel = () => fetch(`${base}/auth/transactions/${txn}/cancel`,{method:'POST',headers:{authorization:`Bearer ${userToken}`,'x-forwarded-for':ip()}});
    assert.equal((await cancel()).status,500);
    assert.equal((await query('SELECT status FROM admin_service_requests WHERE id=$1',[serviceId])).rows[0].status,'pending');
    await query(`DROP TRIGGER integrity_fail_${key} ON admin_activity_log`);
    assert.equal((await request(path, admin.token, { amountUsd: 270, recoveryEventId: retryable })).status,200);
    const cancellations = await Promise.all([cancel(),cancel()]);
    assert.deepEqual(cancellations.map(r=>r.status).sort(),[200,409]);
    assert.equal((await query("SELECT count(*)::int AS n FROM admin_activity_log WHERE service_request_id=$1 AND event_type='service_request_cancelled'",[serviceId])).rows[0].n,1);
    // Session revocation and expiry are enforced by the real middleware/database.
    await deleteAdminSession(admin.token);
    assert.equal((await request('/admin/users',admin.token,undefined,'GET')).status,401);
    const expired = await createAdminSession({});
    await query("UPDATE admin_sessions SET expires_at=now()-interval '1 second' WHERE token_hash=encode(sha256($1::bytea),'hex')",[Buffer.from(expired.token)]);
    assert.equal((await request('/admin/users',expired.token,undefined,'GET')).status,401);
    await deleteAdminSession(expired.token);
  } finally {
    await query(`DROP TRIGGER IF EXISTS integrity_fail_${key} ON admin_activity_log`);
    await query(`DROP FUNCTION IF EXISTS integrity_fail_${key}()`);
    await query('DELETE FROM wallet_settlement_credits WHERE user_id=ANY($1::int[])',[[a,b].filter(Boolean)]);
    await query("DELETE FROM admin_activity_log WHERE metadata->>'userId'=ANY($1::text[]) OR client_id=$2",[[a,b].filter(Boolean).map(String),clientId??null]);
    if(clientId) { await query('DELETE FROM admin_service_requests WHERE client_id=$1',[clientId]); await query('DELETE FROM admin_clients WHERE id=$1',[clientId]); }
    await query('DELETE FROM users WHERE id=ANY($1::int[])',[[a,b].filter(Boolean)]);
    await deleteAdminSession(admin.token);
    await pool.end();
  }
});
