import { execSync } from 'child_process';
import net from 'net';

// Resets the throwaway test database schema before the run. If the test
// DB isn't up, integration suites skip themselves (see db.ts) and unit
// tests still run — so `npm run test:unit` never needs Docker.
const URL_ =
  process.env.TEST_DATABASE_URL || 'postgresql://homehold:test@localhost:5434/homehold_test?schema=public';

function reachable(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 1000 }, () => {
      s.end();
      resolve(true);
    });
    s.on('error', () => resolve(false));
    s.on('timeout', () => {
      s.destroy();
      resolve(false);
    });
  });
}

export default async function setup() {
  const u = new URL(URL_);
  if (!/test/.test(u.pathname)) throw new Error(`Refusing to reset non-test database ${u.pathname}`);
  const ok = await reachable(u.hostname, Number(u.port || 5432));
  process.env.TEST_DB_AVAILABLE = ok ? '1' : '0';
  if (!ok) {
    console.warn('\n[test] test DB not reachable — integration tests will be skipped. Run `npm run test:db:up` in the repo root.\n');
    return;
  }
  execSync('npx prisma db push --force-reset --skip-generate', {
    env: { ...process.env, DATABASE_URL: URL_ },
    stdio: 'pipe',
  });
}
