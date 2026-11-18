import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HomePlan } from '@thuis/shared';
import { silentLogger, type Logger } from '../logger';
import { SerialQueue, writeJsonAtomic } from '../util/atomicWrite';
import { parsePlan } from './schema';

/** Plan file per mode: `<dataDir>/<mode>/plan.json` (demo and live never share one). */
export function planFile(dataDir: string, mode: 'demo' | 'live'): string {
  return path.join(dataDir, mode, 'plan.json');
}

/**
 * The floor plan on disk. `file` null keeps it in memory only (tests). An
 * unreadable or invalid file is moved aside, never overwritten silently.
 */
export class PlanStore {
  private readonly queue = new SerialQueue();
  private memory: HomePlan | null = null;

  constructor(
    readonly file: string | null,
    private readonly logger: Logger = silentLogger,
  ) {}

  async load(): Promise<HomePlan | null> {
    if (!this.file) return this.memory;
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      await this.setAside('not valid JSON');
      return null;
    }
    const result = parsePlan(json);
    if (!result.ok) {
      this.logger.error({ file: this.file, errors: result.errors }, 'Plan file is invalid');
      await this.setAside('invalid');
      return null;
    }
    return result.plan;
  }

  /** Saves atomically and returns the stored plan (with a fresh updatedAt). */
  save(plan: HomePlan): Promise<HomePlan> {
    const stored: HomePlan = { ...plan, updatedAt: new Date().toISOString() };
    return this.queue.run(async () => {
      if (this.file) await writeJsonAtomic(this.file, stored);
      else this.memory = stored;
      return stored;
    });
  }

  private async setAside(reason: string): Promise<void> {
    if (!this.file) return;
    const aside = `${this.file}.broken-${Date.now()}`;
    try {
      await writeFile(aside, await readFile(this.file));
      await rm(this.file, { force: true });
      this.logger.error({ file: this.file, aside, reason }, 'Plan file could not be read; kept it aside and started without a plan');
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, 'Could not set the broken plan file aside');
    }
  }
}

const IMAGE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
} as const;
type ImageExt = keyof typeof IMAGE_TYPES;

/** What a file is by its first bytes, not by what the browser claimed. */
export function sniffImage(body: Buffer): ImageExt | null {
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'jpg';
  if (body.length >= 12 && body.subarray(0, 4).toString('latin1') === 'RIFF' && body.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

/**
 * Tracing images for the plan editor (a scan or photo of a floor plan), in
 * `<dataDir>/<mode>/plan-images/<sha256>.<ext>`. Named by their content, so
 * uploading the same image twice keeps one copy.
 */
export class PlanImages {
  constructor(
    private readonly dir: string | null,
    /**
     * Images this new are kept even when no floor uses them yet: the editor
     * uploads an image before it saves the plan that uses it, and another save
     * (another device, a quick edit) may come in between.
     */
    private readonly graceMs = 15 * 60_000,
  ) {}

  static forMode(dataDir: string, mode: 'demo' | 'live'): PlanImages {
    return new PlanImages(path.join(dataDir, mode, 'plan-images'));
  }

  async save(body: Buffer): Promise<{ imageId: string } | null> {
    const ext = sniffImage(body);
    if (!ext || !this.dir) return null;
    const imageId = createHash('sha256').update(body).digest('hex').slice(0, 32);
    await mkdir(this.dir, { recursive: true });
    await writeFile(path.join(this.dir, `${imageId}.${ext}`), body, { mode: 0o600 });
    return { imageId };
  }

  async get(imageId: string): Promise<{ contentType: string; body: Buffer } | null> {
    if (!this.dir || !/^[a-f0-9]{16,64}$/.test(imageId)) return null;
    for (const ext of Object.keys(IMAGE_TYPES) as ImageExt[]) {
      try {
        return { contentType: IMAGE_TYPES[ext], body: await readFile(path.join(this.dir, `${imageId}.${ext}`)) };
      } catch {
        // try the next extension
      }
    }
    return null;
  }

  /** Removes images no floor uses any more (apart from ones just uploaded). */
  async prune(keep: ReadonlySet<string>): Promise<void> {
    const dir = this.dir;
    if (!dir) return;
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      return;
    }
    const cutoff = Date.now() - this.graceMs;
    await Promise.all(
      files
        .filter((f) => !keep.has(f.replace(/\.[a-z]+$/, '')))
        .map(async (f) => {
          const file = path.join(dir, f);
          const { mtimeMs } = await stat(file).catch(() => ({ mtimeMs: 0 }));
          if (mtimeMs <= cutoff) await rm(file, { force: true });
        }),
    );
  }
}
