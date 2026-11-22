import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

let selectedFields: Record<string, unknown> = {};
const fixtureUsers = [
  { id: 1, email: 'locked@example.test', securityLockedAt: new Date(), failedPasswords: 3, createdAt: new Date(0) },
  { id: 2, email: 'open@example.test', securityLockedAt: null, failedPasswords: 0, createdAt: new Date(1) },
];
// Exercise route middleware without credentials, storage, email or network access.
mock.module('@workspace/db', { namedExports: { ...Object.fromEntries(
  ['db', 'adminClients', 'adminServiceRequests', 'adminActivityLog', 'users',
    'cryptoWalletConfigs', 'coinSectionOrders', 'kycSubmissions', 'walletSettlementCredits'].map(name => [name, {}]),
), db: { select: (fields: Record<string, unknown>) => { selectedFields = fields; return { from: () => ({ orderBy: async () => fixtureUsers }) }; } } } });
mock.module('../src/lib/admin-sessions.ts', { namedExports: {
  validateAdminSession: async (token: string) => token === 'test-admin-session',
  createAdminSession: () => {}, deleteAdminSession: () => {},
} });
mock.module('../src/lib/login-throttle.ts', { namedExports: {
  checkLoginThrottle: () => {}, recordLoginFailure: () => {},
  clearLoginFailures: () => {}, getAccountThrottleStatus: () => ({ locked: false, failureCount: 0, retryAfterMs: 0, maxFailures: 3 }),
} });
mock.module('../src/lib/forgot-password-throttle.ts', { namedExports: { getClientIp: () => '127.0.0.1' } });
mock.module('../src/lib/security-lock.ts', { namedExports: { adminUnlock: () => {} } });
mock.module('../src/lib/email.ts', { namedExports: Object.fromEntries(
  ['sendAdminEmail', 'sendUserEmail', 'newClientEmail', 'newServiceRequestEmail',
    'kycApprovedEmail', 'kycRejectedEmail', 'paymentConfirmationDecisionEmail'].map(name => [name, () => {}]),
) });
mock.module('../src/lib/manus/outbound-hooks.ts', { namedExports: { enqueueOutboundStatusSync: () => {} } });
mock.module('../src/lib/objectStorage.ts', { namedExports: { ObjectStorageService: class {} } });
const { default: router } = await import('../src/routes/admin.ts');
for (const path of ['/users/:id/unlock-login', '/users', '/activity', '/users/:id/balance']) {
  test(`${path} rejects anonymous, invalid and ordinary user sessions`, async () => {
    const route = router.stack.find((layer: any) => layer.route?.path === path)!.route;
    for (const token of [undefined, 'invalid', 'test-user-session']) {
      let status = 200, proceeded = false;
      const res: any = { status: (value: number) => { status = value; return res; }, json: () => {} };
      await route.stack[0].handle({ headers: { 'x-admin-token': token } }, res, () => { proceeded = true; });
      assert.equal(status, 401);
      assert.equal(proceeded, false);
    }
  });
  test(`${path} permits a validated administrator session`, async () => {
    const route = router.stack.find((layer: any) => layer.route?.path === path)!.route;
    let proceeded = false;
    await route.stack[0].handle({ headers: { 'x-admin-token': 'test-admin-session' } }, {}, () => { proceeded = true; });
    assert.equal(proceeded, true);
  });
}

for (const [filter, expected] of [[undefined, [1, 2]], ['true', [1]], ['false', [2]]] as const) {
  test(`account lock filter ${filter} returns the expected accounts without selecting secrets`, async () => {
    const route = router.stack.find((layer: any) => layer.route?.path === '/users')!.route;
    let body: any;
    await route.stack.at(-1).handle({ query: { locked: filter } }, { json: (value: any) => { body = value; } });
    assert.deepEqual(body.users.map((user: any) => user.id), expected);
    assert.equal(body.lockedCount, 1);
    for (const secret of ['passwordHash', 'passwordSalt', 'passwordIterations', 'securityOtpHash', 'securityOtpSalt']) {
      assert.equal(Object.hasOwn(selectedFields, secret), false);
    }
  });
}
test('account lock filter rejects malformed values', async () => {
  const route = router.stack.find((layer: any) => layer.route?.path === '/users')!.route;
  let status = 200;
  const res: any = { status: (value: number) => { status = value; return res; }, json: () => {} };
  await route.stack.at(-1).handle({ query: { locked: ['true', 'false'] } }, res);
  assert.equal(status, 400);
});
