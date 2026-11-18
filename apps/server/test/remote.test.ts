import type { Server } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeviceSession, SessionInfo } from '@thuis/shared';
import { buildApp } from '../src/app';
import { closeServer, listenRemote } from '../src/ingress';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { RemoteAccess, type CliResult, type TailscaleCli } from '../src/remote/tailscale';
import { tempDir, testConfig, TestClient, waitFor } from './helpers';

const PASSCODE = '246810';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

describe('remote access (the Tailscale listener)', () => {
  let app: FastifyInstance;
  let remote: Server;
  let cleanup: () => Promise<void>;
  let port: number;
  let remotePort: number;
  let homeCookie: string;

  const home = (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${path}`, init);
  const away = (path: string, init: RequestInit = {}) =>
    fetch(`http://127.0.0.1:${remotePort}${path}`, {
      ...init,
      // What `tailscale serve` adds: the phone's tailnet address and the name it asked for.
      headers: { 'x-forwarded-for': '100.101.102.103', 'x-forwarded-host': 'thuis.tail1234.ts.net', ...(init.headers as Record<string, string>) },
    });
  const loginAway = (passcode = PASSCODE, from = '100.101.102.103') =>
    away('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': IPHONE, 'x-forwarded-for': from },
      body: JSON.stringify({ passcode }),
    });
  const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]!;

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    const provider = new DemoProvider({ tickMs: 0, commandDelayMs: [5, 15] });
    app = await buildApp({ config: testConfig(tmp.dir, { REMOTE_PORT: '18097' }), provider, logger: false, tailscale: null });
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as { port: number }).port;
    remote = await listenRemote(app, 0);
    remotePort = (remote.address() as { port: number }).port;
    const res = await home('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode: PASSCODE }) });
    homeCookie = cookieOf(res);
  });

  afterAll(async () => {
    await app.close();
    await closeServer(remote);
    await cleanup();
  });

  it('tells the app it is used remotely, and pairs a phone with a remote-only, Secure cookie', async () => {
    expect(await (await away('/api/session')).json()).toEqual({ authenticated: false, authRequired: true, mode: 'demo', remote: true });
    const res = await loginAway();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ authenticated: true, deviceName: 'iPhone', remote: true });
    const setCookie = res.headers.get('set-cookie')!;
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Strict');
  });

  it('keeps pairings apart: a home pairing does not work remotely, nor a remote one at home', async () => {
    const awayCookie = cookieOf(await loginAway());
    expect((await away('/api/mapping', { headers: { cookie: homeCookie } })).status).toBe(401);
    expect((await home('/api/mapping', { headers: { cookie: awayCookie } })).status).toBe(401);
    expect((await away('/api/mapping', { headers: { cookie: awayCookie } })).status).toBe(200);
    expect(((await (await away('/api/session', { headers: { cookie: awayCookie } })).json()) as SessionInfo).remote).toBe(true);
  });

  it('allows using the home remotely, but not setting it up or managing devices', async () => {
    const cookie = cookieOf(await loginAway());
    const headers = { cookie };
    for (const [method, path] of [
      ['GET', '/api/discovery'],
      ['PUT', '/api/mapping'],
      ['GET', '/api/sessions'],
      ['DELETE', '/api/sessions/x'],
      ['POST', '/api/ha/reconnect'],
      ['POST', '/api/demo/fault'],
      ['GET', '/api/history/export'],
      ['GET', '/api/remote'],
      ['DELETE', '/api/remote/sessions'],
    ] as const) {
      const res = await away(path, { method, headers: { ...headers, 'content-type': 'application/json' }, ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }) });
      expect([path, res.status]).toEqual([path, 403]);
    }
    expect((await away('/api/mapping', { headers })).status).toBe(200);
    expect((await away('/api/history/status', { headers })).status).toBe(200);
    // At home the same requests work.
    expect((await home('/api/sessions', { headers: { cookie: homeCookie } })).status).toBe(200);
    expect(await (await home('/api/remote', { headers: { cookie: homeCookie } })).json()).toEqual({ state: 'unavailable' });
  });

  it('controls devices over the WebSocket remotely', async () => {
    const cookie = cookieOf(await loginAway());
    const client = await TestClient.connect(`ws://127.0.0.1:${remotePort}/api/ws`, { cookie, origin: 'https://thuis.tail1234.ts.net', 'x-forwarded-host': 'thuis.tail1234.ts.net' });
    await client.next('snapshot');
    client.close();
    // A page on another site may not open it.
    await expect(TestClient.connect(`ws://127.0.0.1:${remotePort}/api/ws`, { cookie, origin: 'https://evil.example', 'x-forwarded-host': 'thuis.tail1234.ts.net' })).rejects.toThrow('HTTP 403');
  });

  it('rate-limits wrong passcodes per phone (its tailnet address), not for all remote devices together', async () => {
    for (let i = 0; i < 5; i++) expect((await loginAway('wrong-code', '100.64.0.9')).status).toBe(401);
    expect((await loginAway('wrong-code', '100.64.0.9')).status).toBe(429);
    expect((await loginAway(PASSCODE, '100.64.0.10')).status).toBe(200);
  });

  it('lists remote devices at home and signs them all out, closing their connections', async () => {
    const cookie = cookieOf(await loginAway());
    const client = await TestClient.connect(`ws://127.0.0.1:${remotePort}/api/ws`, { cookie, origin: 'https://thuis.tail1234.ts.net', 'x-forwarded-host': 'thuis.tail1234.ts.net' });
    await client.next('snapshot');
    const list = (await (await home('/api/sessions', { headers: { cookie: homeCookie } })).json()) as DeviceSession[];
    expect(list.filter((s) => s.remote).length).toBeGreaterThan(0);
    expect(list.find((s) => s.current)).toMatchObject({ remote: false });

    const res = await home('/api/remote/sessions', { method: 'DELETE', headers: { cookie: homeCookie, origin: `http://127.0.0.1:${port}` } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { count: number }).count).toBeGreaterThan(0);
    await waitFor(() => client.closeCode !== null, 3000, 'remote socket closed');
    expect((await away('/api/mapping', { headers: { cookie } })).status).toBe(401);
    // The home pairing stays.
    expect((await home('/api/mapping', { headers: { cookie: homeCookie } })).status).toBe(200);
  });
});

/** A fake `tailscale` CLI: answers from a script and records what was asked. */
function fakeCli(answer: (args: string[]) => CliResult | Promise<CliResult>) {
  const calls: string[][] = [];
  const cli: TailscaleCli = async (args) => {
    calls.push(args);
    return answer(args);
  };
  return { cli, calls };
}
const ok = (stdout = ''): CliResult => ({ code: 0, stdout, stderr: '' });

describe('remote access state (Tailscale)', () => {
  it('is unavailable when Tailscale is not part of this installation', async () => {
    const remote = new RemoteAccess({ cli: null, port: 8097, hostname: 'thuis' });
    expect(await remote.refresh()).toEqual({ state: 'unavailable' });
  });

  it('waits for tailscaled, then offers the sign-in link', async () => {
    let status: object | null = null;
    const { cli, calls } = fakeCli((args) => {
      if (args[0] === 'status') return status ? ok(JSON.stringify(status)) : { code: 1, stdout: '', stderr: 'failed to connect to local tailscaled' };
      if (args[0] === 'up') return new Promise(() => {}); // waits for the sign-in
      return ok();
    });
    const remote = new RemoteAccess({ cli, port: 8097, hostname: 'thuis', minRefreshMs: 0 });
    expect((await remote.refresh()).state).toBe('starting');

    status = { BackendState: 'NeedsLogin', AuthURL: 'https://login.tailscale.com/a/abc123' };
    expect(await remote.refresh()).toEqual({ state: 'needs_login', hostname: 'thuis', loginUrl: 'https://login.tailscale.com/a/abc123' });
    const up = calls.filter((c) => c[0] === 'up');
    expect(up).toHaveLength(1);
    expect(up[0]).toContain('--hostname=thuis');
  });

  it('asks for HTTPS certificates, then serves Thuis on its tailnet name once', async () => {
    let certs: string[] = [];
    const { cli, calls } = fakeCli((args) =>
      args[0] === 'status'
        ? ok(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'thuis.tail1234.ts.net.', HostName: 'thuis', KeyExpiry: '2027-04-09T10:00:00Z' }, CertDomains: certs }))
        : ok(),
    );
    const remote = new RemoteAccess({ cli, port: 8097, hostname: 'thuis', minRefreshMs: 0 });
    expect(await remote.refresh()).toMatchObject({ state: 'needs_https', url: 'https://thuis.tail1234.ts.net/' });

    certs = ['thuis.tail1234.ts.net'];
    expect(await remote.refresh()).toEqual({
      state: 'running',
      hostname: 'thuis',
      keyExpiry: '2027-04-09T10:00:00Z',
      url: 'https://thuis.tail1234.ts.net/',
    });
    expect(calls.filter((c) => c[0] === 'serve')).toEqual([['serve', '--bg', '--yes', '--https=443', 'http://127.0.0.1:8097']]);
    await remote.refresh();
    expect(calls.filter((c) => c[0] === 'serve')).toHaveLength(1);
  });
});
