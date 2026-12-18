import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { AddressInfo } from 'net';

// Stand-ins for the two external systems, so tests exercise the real HTTP
// client code paths without network access or side effects.

export interface TgCall {
  method: string;
  body: Record<string, unknown>;
}

/** Fake Bot API: records every call; `respond` can override per method. */
export async function startFakeTelegram(
  respond: (call: TgCall) => { ok: boolean; result?: unknown; error_code?: number; description?: string } = () => ({ ok: true, result: true }),
) {
  const calls: TgCall[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const method = (req.url ?? '').split('/').pop() ?? '';
      const call = { method, body: raw ? JSON.parse(raw) : {} };
      calls.push(call);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(respond(call)));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { calls, base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

/** Fake AI bridge on a temp unix socket, same protocol as ai-bridge/. */
export async function startFakeBridge(handler: (req: { prompt: string; system?: string; schema: object; model?: string; webSearch?: boolean }) => Promise<unknown> | unknown) {
  const socketPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hh-bridge-')), 'bridge.sock');
  const requests: Array<{ prompt: string; model?: string }> = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const body = JSON.parse(raw);
      requests.push(body);
      try {
        const data = await handler(body);
        res.end(JSON.stringify({ ok: true, data, costUsd: 0 }));
      } catch (err) {
        res.statusCode = 502;
        res.end(JSON.stringify({ ok: false, error: (err as Error).message }));
      }
    });
  });
  await new Promise<void>((r) => server.listen(socketPath, r));
  return { socketPath, requests, close: () => new Promise((r) => server.close(r)) };
}
