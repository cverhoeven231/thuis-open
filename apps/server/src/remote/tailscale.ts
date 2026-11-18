/**
 * Remote access through Tailscale, which runs inside the Thuis app on the Pi
 * (tailscaled in userspace mode, started by the add-on's run.sh). Only Thuis
 * joins the tailnet, as its own machine; Home Assistant itself doesn't.
 *
 * This keeps it going without anyone at a terminal:
 * - not signed in: starts `tailscale up` so a sign-in link exists, and shows it;
 * - signed in, but HTTPS certificates off for the tailnet: says so;
 * - running: `tailscale serve` forwards https://<name>.<tailnet>.ts.net to
 *   the remote listener on 127.0.0.1, and the address is shown.
 *
 * Everything goes through the `tailscale` CLI, the stable interface.
 */
import { spawn } from 'node:child_process';
import type { RemoteStatus } from '@thuis/shared';
import { silentLogger, type Logger } from '../logger';

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs `tailscale <args>`; resolves when it exits or after timeoutMs (then killed, code null). */
export type TailscaleCli = (args: string[], timeoutMs: number) => Promise<CliResult>;

export function tailscaleCli(socket: string, binary = 'tailscale'): TailscaleCli {
  return (args, timeoutMs) =>
    new Promise((resolve) => {
      const child = spawn(binary, [`--socket=${socket}`, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
      child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        resolve({ code: null, stdout, stderr });
      }, timeoutMs);
      child.on('error', (error) => {
        clearTimeout(timer);
        resolve({ code: -1, stdout, stderr: stderr || error.message });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    });
}

interface TailscaleStatusJson {
  BackendState?: string;
  AuthURL?: string;
  Self?: { DNSName?: string; HostName?: string; KeyExpiry?: string; Online?: boolean };
  CertDomains?: string[] | null;
  Health?: string[] | null;
}

const LOGIN_URL = /https:\/\/login\.tailscale\.com\/a\/[A-Za-z0-9]+/;
const FAST_POLL_MS = 5_000;
const SLOW_POLL_MS = 60_000;

export interface RemoteAccessOptions {
  /** null = remote access isn't set up in this installation. */
  cli: TailscaleCli | null;
  /** The remote listener that `tailscale serve` forwards to. */
  port: number;
  hostname: string;
  logger?: Logger;
  /** Minimum time between two status checks on request (default 2 s). */
  minRefreshMs?: number;
}

export class RemoteAccess {
  private status: RemoteStatus;
  private timer: NodeJS.Timeout | null = null;
  private refreshing: Promise<RemoteStatus> | null = null;
  private lastRefresh = 0;
  private loginRunning = false;
  private servedFor: string | null = null;
  private readonly logger: Logger;

  constructor(private readonly options: RemoteAccessOptions) {
    this.logger = options.logger ?? silentLogger;
    this.status = options.cli ? { state: 'starting' } : { state: 'unavailable' };
  }

  start(): void {
    if (!this.options.cli) return;
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  current(): RemoteStatus {
    return this.status;
  }

  /** Fresh status, at most every two seconds (the settings screen asks while it's open). */
  refresh(): Promise<RemoteStatus> {
    if (!this.options.cli) return Promise.resolve(this.status);
    if (this.refreshing) return this.refreshing;
    if (Date.now() - this.lastRefresh < (this.options.minRefreshMs ?? 2_000)) return Promise.resolve(this.status);
    this.refreshing = this.update().finally(() => {
      this.refreshing = null;
      this.lastRefresh = Date.now();
    });
    return this.refreshing;
  }

  private async tick(): Promise<void> {
    await this.refresh();
    this.timer = setTimeout(() => void this.tick(), this.status.state === 'running' ? SLOW_POLL_MS : FAST_POLL_MS);
    this.timer.unref?.();
  }

  private set(next: RemoteStatus): RemoteStatus {
    const prev = this.status;
    this.status = next;
    if (prev.state !== next.state || prev.url !== next.url || prev.loginUrl !== next.loginUrl) {
      const fields = { state: next.state, url: next.url, loginUrl: next.loginUrl, message: next.message };
      if (next.state === 'error') this.logger.warn(fields, 'Remote access');
      else this.logger.info(fields, 'Remote access');
    }
    return next;
  }

  private async update(): Promise<RemoteStatus> {
    const cli = this.options.cli!;
    const result = await cli(['status', '--json'], 10_000);
    let json: TailscaleStatusJson;
    try {
      json = JSON.parse(result.stdout) as TailscaleStatusJson;
    } catch {
      // tailscaled isn't up yet (it starts with the app) or crashed; run.sh restarts it.
      return this.set({ state: 'starting', message: firstLine(result.stderr) ?? 'Tailscale is still starting' });
    }

    const hostname = this.options.hostname;
    switch (json.BackendState) {
      case 'Running':
        return this.running(json);
      case 'NeedsMachineAuth':
        return this.set({
          state: 'needs_login',
          hostname,
          message: 'Approve the machine ‘thuis’ in the Tailscale admin console (Machines).',
        });
      case 'Starting':
        return this.set({ state: 'starting', hostname });
      default: {
        // NoState, NeedsLogin, Stopped: Thuis has to (re)join the tailnet.
        this.servedFor = null;
        this.startLogin();
        const loginUrl = json.AuthURL || this.capturedLoginUrl || undefined;
        return this.set(loginUrl ? { state: 'needs_login', hostname, loginUrl } : { state: 'starting', hostname });
      }
    }
  }

  private capturedLoginUrl: string | null = null;

  /**
   * `tailscale up` waits until someone signs in through the link it prints;
   * keep it running in the background (once) and remember the link.
   */
  private startLogin(): void {
    if (this.loginRunning) return;
    this.loginRunning = true;
    const args = ['up', '--reset', `--hostname=${this.options.hostname}`, '--accept-dns=false', '--accept-routes=false'];
    void this.options.cli!(args, 30 * 60_000).then((result) => {
      this.loginRunning = false;
      const url = `${result.stdout}\n${result.stderr}`.match(LOGIN_URL)?.[0];
      if (url) this.capturedLoginUrl = url;
      if (result.code !== 0 && result.code !== null) {
        this.logger.warn({ err: firstLine(result.stderr) }, 'tailscale up failed');
      }
    });
  }

  private async running(json: TailscaleStatusJson): Promise<RemoteStatus> {
    this.capturedLoginUrl = null;
    const dnsName = json.Self?.DNSName?.replace(/\.$/, '');
    const hostname = json.Self?.HostName ?? this.options.hostname;
    const keyExpiry = json.Self?.KeyExpiry && !json.Self.KeyExpiry.startsWith('0001-') ? json.Self.KeyExpiry : undefined;
    if (!dnsName) return this.set({ state: 'error', hostname, message: 'Tailscale gives Thuis no name (is MagicDNS on?)' });
    if (!json.CertDomains?.length) {
      this.servedFor = null;
      return this.set({ state: 'needs_https', hostname, keyExpiry, url: `https://${dnsName}/` });
    }
    if (this.servedFor !== dnsName) {
      const serve = await this.options.cli!(['serve', '--bg', '--yes', '--https=443', `http://127.0.0.1:${this.options.port}`], 30_000);
      if (serve.code !== 0) {
        return this.set({ state: 'error', hostname, keyExpiry, message: firstLine(serve.stderr) ?? firstLine(serve.stdout) ?? 'tailscale serve failed' });
      }
      this.servedFor = dnsName;
    }
    return this.set({ state: 'running', hostname, keyExpiry, url: `https://${dnsName}/` });
  }
}

function firstLine(text: string): string | undefined {
  return text.split('\n').map((l) => l.trim()).find(Boolean);
}
