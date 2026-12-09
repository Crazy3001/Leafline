// The app's privacy wording (src/lib/communityWording.ts) must name every field the Worker accepts
// in a shared session, and nothing the Worker doesn't take. The Worker refuses unknown fields, so a
// new field in the upload has to be added to BATCH_FIELDS, and then this test asks for its words.
import { describe, expect, it } from 'vitest';

import { SHARED } from '../../../src/lib/communityWording';
import { BATCH_FIELDS, parseBatch } from '../src/reports';

const accepted = [
  ...BATCH_FIELDS.top.filter((f) => f !== 'maps'),
  ...BATCH_FIELDS.map.filter((f) => f !== 'items' && f !== 'rates' && f !== 'heat').map((f) => `maps.${f}`),
  ...BATCH_FIELDS.item.map((f) => `maps.items.${f}`),
  ...BATCH_FIELDS.rates.map((f) => `maps.rates.${f}`),
  ...BATCH_FIELDS.heat.map((f) => `maps.heat.${f}`),
];
const named = SHARED.flatMap((s) => s.fields);

describe('privacy wording', () => {
  it('names every field a shared session can carry', () => {
    expect(accepted.filter((f) => !named.includes(f))).toEqual([]);
  });

  it('names no field the upload lacks', () => {
    expect(named.filter((f) => !accepted.includes(f))).toEqual([]);
  });

  it('the Worker refuses a field it does not know, at every level', () => {
    const base = () => ({
      sessionId: 'abcdefgh12',
      clientVersion: '0.5.0',
      seconds: 900,
      maps: [{ mapId: 1, kills: 10, items: [{ itemId: 2, count: 1 }], rates: [] as unknown[] }],
    });
    const top = { ...base(), characterName: 'x' };
    const map = base();
    (map.maps[0] as Record<string, unknown>).level = 33;
    const item = base();
    (item.maps[0].items[0] as Record<string, unknown>).at = 5;
    expect(() => parseBatch(base())).not.toThrow();
    for (const body of [top, map, item]) expect(() => parseBatch(body)).toThrow(/unknown .* field/);
  });
});
