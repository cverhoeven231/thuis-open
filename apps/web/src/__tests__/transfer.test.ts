import { describe, expect, it } from 'vitest';
import { readTransfer } from '../features/settings/transfer';

const plan = { version: 1, northBearing: 0, floors: [], updatedAt: '' };
const mapping = { version: 1, entities: [], updatedAt: '' };

describe('loading a floor plan and devices from files', () => {
  it('reads one file with both, or what the API gives in separate files', () => {
    expect(readTransfer([JSON.stringify({ plan, mapping })])).toEqual({ plan, mapping });
    expect(readTransfer([JSON.stringify(mapping), JSON.stringify(plan)])).toEqual({ plan, mapping });
    expect(readTransfer([JSON.stringify(plan)])).toEqual({ plan, mapping: null });
  });

  it('refuses anything else', () => {
    expect(readTransfer(['not json', '[]', '{"plan":3}', 'null'])).toBeNull();
  });
});
