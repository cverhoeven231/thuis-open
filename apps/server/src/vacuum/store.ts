import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { PLAN_ID_PATTERN, type VacuumMapCalibration } from '@thuis/shared';
import { silentLogger, type Logger } from '../logger';
import { SerialQueue, writeJsonAtomic } from '../util/atomicWrite';

/** Where the robot's map lies on the plan, and where its dock stands. */
export interface VacuumMapFile {
  calibration: VacuumMapCalibration | null;
  dock: { x: number; y: number; heading: number } | null;
}

const finite = z.number().finite();

export const calibrationSchema = z.strictObject({
  image: z.tuple([z.int().min(1).max(20_000), z.int().min(1).max(20_000)]),
  pxPerMetre: finite.min(1).max(1000),
  rotation: finite.min(-360).max(720),
  scale: finite.min(0.5).max(2),
  offset: z.tuple([finite.min(-100).max(100), finite.min(-100).max(100)]),
  auto: z.boolean(),
  /** The plan floor it lies on (absent in files from before floor plans: the floor is then worked out). */
  floorId: z.string().regex(PLAN_ID_PATTERN).optional(),
  updatedAt: z.string().max(40),
});

const fileSchema = z.object({
  version: z.literal(1),
  calibration: calibrationSchema.nullable(),
  dock: z.object({ x: finite, y: finite, heading: finite }).nullable(),
});

export function vacuumMapFile(dataDir: string, mode: 'demo' | 'live'): string {
  return path.join(dataDir, mode, 'vacuum-map.json');
}

export class VacuumMapStore {
  private readonly queue = new SerialQueue();

  constructor(
    readonly file: string | null,
    private readonly logger: Logger = silentLogger,
  ) {}

  async load(): Promise<VacuumMapFile> {
    const empty: VacuumMapFile = { calibration: null, dock: null };
    if (!this.file) return empty;
    try {
      const parsed = fileSchema.safeParse(JSON.parse(await readFile(this.file, 'utf8')));
      if (parsed.success) return { calibration: parsed.data.calibration, dock: parsed.data.dock };
      this.logger.warn({ file: this.file }, 'Vacuum map file is invalid; ignoring it');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn({ err: (error as Error).message }, 'Could not read the vacuum map file');
    }
    return empty;
  }

  save(value: VacuumMapFile): Promise<void> {
    const file = this.file;
    if (!file) return Promise.resolve();
    return this.queue.run(async () => {
      if (!value.calibration && !value.dock) await rm(file, { force: true });
      else await writeJsonAtomic(file, { version: 1, ...value });
    });
  }
}
