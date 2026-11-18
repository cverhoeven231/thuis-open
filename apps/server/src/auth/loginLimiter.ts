/**
 * Brute-force protection for the passcode: at most `maxFailures` wrong
 * attempts per IP within `windowMs`, after which the IP must wait.
 */
export class LoginLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly maxFailures = 5,
    private readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Seconds the IP has to wait before trying again; 0 when allowed. */
  retryAfter(ip: string): number {
    const recent = this.recent(ip);
    if (recent.length < this.maxFailures) return 0;
    return Math.max(1, Math.ceil((recent[0]! + this.windowMs - this.now()) / 1000));
  }

  fail(ip: string): void {
    this.prune();
    this.failures.set(ip, [...this.recent(ip), this.now()]);
  }

  reset(ip: string): void {
    this.failures.delete(ip);
  }

  private recent(ip: string): number[] {
    const cutoff = this.now() - this.windowMs;
    return (this.failures.get(ip) ?? []).filter((t) => t > cutoff);
  }

  /** Keeps memory bounded when many addresses fail once. */
  private prune(): void {
    if (this.failures.size < 1000) return;
    for (const ip of [...this.failures.keys()]) {
      if (this.recent(ip).length === 0) this.failures.delete(ip);
    }
  }
}
