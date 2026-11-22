// Imported before application modules by tests that require real storage.
// Never fall back to application credentials or an arbitrary live API.
const value = process.env.TEST_DATABASE_URL;
if (!value) throw new Error("BLOCKED: configure TEST_DATABASE_URL for a disposable local test database");
let target;
try { target = new URL(value); } catch { throw new Error("Invalid test database configuration"); }
if (!["postgres:", "postgresql:"].includes(target.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    !/^\/(?:[a-z0-9_]*_)?test(?:_[a-z0-9_]+)?$/i.test(target.pathname)) {
  throw new Error("BLOCKED: use a disposable local database named test or ending/starting with _test/test_");
}
// lib/db expects DATABASE_URL; only the validated explicit test value is supplied.
process.env.DATABASE_URL = value;
process.env.NODE_ENV = "test";
export function requireTestApi() {
  const value = process.env.TEST_API_BASE_URL;
  let target;
  try { target = new URL(value); } catch { throw new Error("BLOCKED: configure TEST_API_BASE_URL for an API backed exclusively by the disposable test database"); }
  if (target.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) || target.username || target.password) {
    throw new Error("BLOCKED: test API must be local HTTP without URL credentials");
  }
  return value;
}
