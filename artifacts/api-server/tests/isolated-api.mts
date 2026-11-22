// Test-only launcher. Imports the fail-closed database guard before application
// modules. Never load .env or production integration credentials.
import "./isolated-database.mjs";
import { mock } from "node:test";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import express from "express";
const port = Number(process.env.PORT);
if (!port || process.env.SMTP_USER || process.env.GOOGLE_APPLICATION_CREDENTIALS)
  throw new Error("Use the allowlisted isolated test environment");
const origin = `http://127.0.0.1:${port}`;
const objects = new Map<string, Buffer>();
class ObjectNotFoundError extends Error {}
class ObjectStorageService {
  async getObjectEntityUploadURL() { return `${origin}/objects/${randomUUID()}`; }
  normalizeObjectEntityPath(value: string) {
    const url = new URL(value, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/objects/')) throw new Error('Invalid test object');
    return url.pathname;
  }
  async getObjectEntityFile(path: string) {
    const data = objects.get(path);
    if (!data) throw new ObjectNotFoundError();
    return { download: async () => [data], getMetadata: async () => [{ contentType: 'image/jpeg', size: data.length }],
      createReadStream: () => Readable.from(data) };
  }
}
mock.module('../src/lib/objectStorage.ts', { namedExports: { ObjectStorageService, ObjectNotFoundError } });
const { default: app } = await import('../src/app.ts');
app.put('/objects/:id', express.raw({ type: '*/*', limit: '9mb' }), (req, res) => {
  objects.set(req.path, req.body as Buffer); res.sendStatus(200);
});
const server = app.listen(port, '127.0.0.1', () => console.log(`Isolated API ready at ${origin}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
  server.close(async () => { const { pool } = await import('@workspace/db'); await pool.end(); process.exit(0); });
});
