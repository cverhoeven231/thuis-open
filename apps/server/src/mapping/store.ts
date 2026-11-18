import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Mapping } from '@thuis/shared';
import { silentLogger, type Logger } from '../logger';
import { SerialQueue, writeJsonAtomic } from '../util/atomicWrite';
import { parseMapping } from './schema';

/** Mapping file per mode: `<dataDir>/<mode>/mapping.json` (demo and live never share one). */
export function mappingFile(dataDir: string, mode: 'demo' | 'live'): string {
  return path.join(dataDir, mode, 'mapping.json');
}

export class MappingStore {
  private readonly queue = new SerialQueue();

  constructor(
    readonly file: string,
    private readonly logger: Logger = silentLogger,
  ) {}

  /**
   * Returns null when there is no (valid) mapping yet. An invalid file is left
   * untouched for inspection; it is replaced on the next save.
   */
  async load(): Promise<Mapping | null> {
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
      this.logger.error({ file: this.file }, 'Mapping file is not valid JSON; ignoring it');
      return null;
    }
    const result = parseMapping(json);
    if (!result.ok) {
      this.logger.error({ file: this.file, errors: result.errors }, 'Mapping file is invalid; ignoring it');
      return null;
    }
    return result.mapping;
  }

  /** Saves atomically and returns the stored mapping (with a fresh updatedAt). */
  save(mapping: Mapping): Promise<Mapping> {
    const stored: Mapping = { ...mapping, updatedAt: new Date().toISOString() };
    return this.queue.run(async () => {
      await writeJsonAtomic(this.file, stored);
      return stored;
    });
  }
}
