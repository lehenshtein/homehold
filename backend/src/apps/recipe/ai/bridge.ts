import http from 'http';

// Client for the host-side AI bridge (repo: ai-bridge/). The backend runs
// in Docker and can't execute the VPS's `claude` CLI itself, so the bridge
// runs on the host as a systemd service and listens on a unix socket that
// docker-compose mounts into this container. No TCP port, no network
// exposure: whoever can open the socket file can use it, and only this
// container has it mounted.

export interface BridgeRequest {
  prompt: string;
  system?: string;
  schema: object;
  model?: string;
  timeoutMs?: number;
  /** allow the CLI's built-in WebSearch tool (search results only) */
  webSearch?: boolean;
}

export interface BridgeResponse<T> {
  data: T;
  costUsd?: number;
  durationMs?: number;
}

export class BridgeError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

export function bridgeSocketPath(): string {
  return process.env.AI_BRIDGE_SOCKET || '/run/homehold-ai/bridge.sock';
}

export async function callBridge<T>(req: BridgeRequest): Promise<BridgeResponse<T>> {
  const body = JSON.stringify(req);
  const timeoutMs = (req.timeoutMs ?? 180_000) + 10_000;

  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        socketPath: bridgeSocketPath(),
        path: '/v1/complete',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let parsed: { ok?: boolean; data?: T; error?: string; costUsd?: number; durationMs?: number };
          try {
            parsed = JSON.parse(raw);
          } catch {
            return reject(new BridgeError(`AI bridge returned invalid JSON (HTTP ${res.statusCode})`, res.statusCode));
          }
          if (res.statusCode !== 200 || !parsed.ok || parsed.data === undefined) {
            return reject(new BridgeError(parsed.error || `AI bridge failed (HTTP ${res.statusCode})`, res.statusCode));
          }
          resolve({ data: parsed.data, costUsd: parsed.costUsd, durationMs: parsed.durationMs });
        });
      },
    );
    r.on('timeout', () => r.destroy(new BridgeError('AI bridge timed out')));
    r.on('error', (err) =>
      reject(err instanceof BridgeError ? err : new BridgeError(`AI bridge unavailable: ${(err as NodeJS.ErrnoException).code ?? err.message}`)),
    );
    r.end(body);
  });
}
