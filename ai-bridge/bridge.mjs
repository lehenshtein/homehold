#!/usr/bin/env node
// Homehold AI bridge — runs on the VPS host (NOT in Docker) as a systemd
// service, because the backend container can't run the host's `claude`
// CLI. Listens on a unix socket that docker-compose mounts into
// homehold-backend; there is no TCP port. Zero npm dependencies.
//
// Protocol: POST /v1/complete
//   { prompt, system?, schema, model?, timeoutMs?, webSearch? }
//   -> 200 { ok: true, data, costUsd, durationMs }
//   -> 4xx/5xx { ok: false, error }
//
// Each request is one isolated `claude -p` run in an empty working
// directory with a custom system prompt: no file access, no MCP, no session
// saved. Output is validated by --json-schema. Tool-less, except that
// webSearch: true allows the built-in WebSearch tool (search results only,
// no page fetching, no shell or files) — Ask AI uses it to find real recipe
// pages, which the backend then reads itself.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SOCKET = process.env.AI_BRIDGE_SOCKET || '/run/homehold-ai/bridge.sock';
const CLAUDE = process.env.CLAUDE_BIN || 'claude';
const WORKDIR = process.env.AI_BRIDGE_WORKDIR || '/var/lib/homehold-ai';
const MAX_CONCURRENT = Number(process.env.AI_BRIDGE_CONCURRENCY || 2);
const MAX_BODY = 512 * 1024;
const ALLOWED_MODELS = new Set(['haiku', 'sonnet', 'opus']);

let running = 0;
const queue = [];

function acquire() {
  if (running < MAX_CONCURRENT) {
    running++;
    return Promise.resolve();
  }
  return new Promise((resolve) => queue.push(resolve));
}

function release() {
  const next = queue.shift();
  if (next) next();
  else running--;
}

function runClaude({ prompt, system, schema, model, timeoutMs, webSearch }) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      '--output-format', 'json',
      '--json-schema', JSON.stringify(schema),
      '--model', ALLOWED_MODELS.has(model) ? model : 'sonnet',
      '--tools', webSearch === true ? 'WebSearch' : '',
      ...(webSearch === true ? ['--allowedTools', 'WebSearch'] : []),
      '--no-session-persistence',
      '--strict-mcp-config',
      '--disable-slash-commands',
    ];
    if (system) args.push('--system-prompt', system);

    const child = spawn(CLAUDE, args, { cwd: WORKDIR, env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 3000);
    }, Math.min(Number(timeoutMs) || 180000, 300000));

    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (err += c));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`cannot start claude: ${e.message}`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return reject(new Error(`claude timed out (${signal})`));
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 300)}`));
      }
      if (parsed.is_error || parsed.structured_output === undefined) {
        return reject(new Error(`claude error: ${parsed.terminal_reason || parsed.subtype || 'no structured output'} ${String(parsed.result || '').slice(0, 200)}`));
      }
      resolve({ data: parsed.structured_output, costUsd: parsed.total_cost_usd, durationMs: parsed.duration_ms });
    });
    child.stdin.end(prompt);
  });
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, running, queued: queue.length });
  if (req.method !== 'POST' || req.url !== '/v1/complete') return send(res, 404, { ok: false, error: 'not found' });

  let raw = '';
  req.on('data', (c) => {
    raw += c;
    if (raw.length > MAX_BODY) req.destroy();
  });
  req.on('end', async () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { ok: false, error: 'invalid JSON' });
    }
    if (typeof body.prompt !== 'string' || !body.prompt || typeof body.schema !== 'object') {
      return send(res, 400, { ok: false, error: 'prompt and schema are required' });
    }
    const started = Date.now();
    await acquire();
    try {
      const result = await runClaude(body);
      console.log(`[bridge] ok model=${body.model} ${Date.now() - started}ms $${(result.costUsd ?? 0).toFixed(4)}`);
      send(res, 200, { ok: true, ...result });
    } catch (e) {
      console.error(`[bridge] fail model=${body.model} ${Date.now() - started}ms ${e.message}`);
      send(res, 502, { ok: false, error: e.message });
    } finally {
      release();
    }
  });
});

fs.mkdirSync(path.dirname(SOCKET), { recursive: true });
fs.mkdirSync(WORKDIR, { recursive: true });
try {
  fs.unlinkSync(SOCKET);
} catch {}
server.listen(SOCKET, () => {
  fs.chmodSync(SOCKET, 0o660);
  console.log(`[bridge] listening on ${SOCKET} (concurrency ${MAX_CONCURRENT})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
