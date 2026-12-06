// The abuse rules on hand-made data. All IDs are made up; nothing here comes from the game.

import { describe, expect, it } from 'vitest';
import {
  INSTALL_BASE_WEIGHT,
  MapInputs,
  bandRates,
  checkRates,
  checkSession,
  roughly,
  mapTotals,
  markFitsMap,
  monsterPairReview,
  monsterTotals,
  reporterWeight,
} from '../src/rules';

const MAP = 800001;
const SHELL = 700001;
const CAP = 700002;
const GLOVE = 700003;

describe('checkSession', () => {
  it('accepts ordinary play', () => {
    expect(checkSession(1800, [{ mapId: MAP, kills: 300, items: [{ itemId: SHELL, count: 90 }, { itemId: CAP, count: 4 }] }])).toEqual({
      ok: true,
    });
  });

  it('throws out pickups with no kills', () => {
    const v = checkSession(600, [{ mapId: MAP, kills: 0, items: [{ itemId: SHELL, count: 1 }] }]);
    expect(v).toEqual({ ok: false, reason: 'pickups with no kills' });
  });

  it('throws out more pickups than the kills could drop (3 a kill, plus slack)', () => {
    const v = checkSession(600, [
      { mapId: MAP, kills: 10, items: [{ itemId: SHELL, count: 12 }, { itemId: CAP, count: 12 }, { itemId: GLOVE, count: 10 }] },
    ]);
    expect(v).toEqual({ ok: false, reason: 'more pickups than the kills could drop' });
  });

  it('allows three different items from one kill', () => {
    // An etc, a use and an equip from every kill: 33 = 10 kills x 3 + 3 slack.
    const v = checkSession(600, [
      { mapId: MAP, kills: 10, items: [{ itemId: SHELL, count: 11 }, { itemId: CAP, count: 11 }, { itemId: GLOVE, count: 11 }] },
    ]);
    expect(v.ok).toBe(true);
  });

  it('throws out more of one item than one per kill', () => {
    const v = checkSession(600, [{ mapId: MAP, kills: 10, items: [{ itemId: SHELL, count: 14 }] }]);
    expect(v).toEqual({ ok: false, reason: 'more of one item than the kills could drop' });
  });

  it('allows a little slack for drops left by others', () => {
    expect(checkSession(600, [{ mapId: MAP, kills: 10, items: [{ itemId: SHELL, count: 13 }] }]).ok).toBe(true);
  });

  it('throws out more kills than the time allows', () => {
    const v = checkSession(60, [{ mapId: MAP, kills: 500, items: [] }]);
    expect(v).toEqual({ ok: false, reason: 'more kills than the time allows' });
  });

  it('one bad map throws out the whole session', () => {
    const v = checkSession(1800, [
      { mapId: MAP, kills: 100, items: [{ itemId: SHELL, count: 30 }] },
      { mapId: MAP + 1, kills: 0, items: [{ itemId: SHELL, count: 30 }] },
    ]);
    expect(v.ok).toBe(false);
  });

  it('throws out sessions under 10 minutes of play', () => {
    expect(checkSession(599, [{ mapId: MAP, kills: 10, items: [] }])).toEqual({ ok: false, reason: 'under 10 minutes of play' });
  });

  it('refuses sessions longer than a day', () => {
    expect(checkSession(2 * 86400, []).ok).toBe(false);
  });
});

describe('reporterWeight', () => {
  const now = 100 * 86400;
  it('counts accounts fully', () => {
    expect(reporterWeight({ kind: 'account', okSessions: 1, rejectedSessions: 0, firstSeenAt: now }, now)).toBe(1);
  });
  it('counts a new install less', () => {
    expect(reporterWeight({ kind: 'install', okSessions: 3, rejectedSessions: 0, firstSeenAt: now - 86400 }, now)).toBe(INSTALL_BASE_WEIGHT);
  });
  it('counts a long-clean install fully', () => {
    expect(reporterWeight({ kind: 'install', okSessions: 40, rejectedSessions: 1, firstSeenAt: now - 30 * 86400 }, now)).toBe(1);
  });
  it('an old install with many thrown-out sessions is not long-clean and weighs little', () => {
    const w = reporterWeight({ kind: 'install', okSessions: 10, rejectedSessions: 20, firstSeenAt: now - 60 * 86400 }, now);
    expect(w).toBeCloseTo(INSTALL_BASE_WEIGHT * 0.1);
  });
  it('an account with a poor record weighs less too', () => {
    expect(reporterWeight({ kind: 'account', okSessions: 6, rejectedSessions: 4, firstSeenAt: now }, now)).toBe(0.25);
  });
});

/** Three reporters on two days, each with sessions on the map, all seeing SHELL. */
function base(overrides: Partial<MapInputs> = {}): MapInputs {
  return {
    mapId: MAP,
    sessions: [
      { reporter: 'a:1', sessions: 4, kills: 400 },
      { reporter: 'a:2', sessions: 2, kills: 200 },
      { reporter: 'a:3', sessions: 4, kills: 400 },
    ],
    items: [
      { reporter: 'a:1', itemId: SHELL, sessionsWith: 4, quantity: 40, days: ['2026-12-01'] },
      { reporter: 'a:2', itemId: SHELL, sessionsWith: 1, quantity: 20, days: ['2026-12-02'] },
      { reporter: 'a:3', itemId: SHELL, sessionsWith: 4, quantity: 40, days: ['2026-12-02'] },
    ],
    weights: new Map([
      ['a:1', 1],
      ['a:2', 1],
      ['a:3', 1],
    ]),
    known: new Set([SHELL]),
    approved: new Set(),
    ...overrides,
  };
}

describe('mapTotals', () => {
  it('shows an item seen by 3 reporters on 2 days', () => {
    const t = mapTotals(base());
    expect(t.sessions).toBe(10);
    expect(t.reporters).toBe(3);
    expect(t.items).toHaveLength(1);
    const shell = t.items[0];
    expect(shell.status).toBe('confirmed');
    // Each session counts once, apart from how many were picked up.
    expect(shell.seenSessions).toBe(9);
    expect(shell.totalSessions).toBe(10);
    expect(shell.seenPercent).toBe(90);
    expect(shell.quantity).toBe(100);
    // 1000 kills for 100 shells.
    expect(shell.perKills).toBe(10);
  });

  it('hides an item with only 2 reporters', () => {
    const input = base();
    input.items = input.items.slice(0, 2);
    expect(mapTotals(input).items).toHaveLength(0);
  });

  it('hides an item reported only on one day, however many reporters', () => {
    const input = base();
    input.items = input.items.map((i) => ({ ...i, days: ['2026-12-01'] }));
    expect(mapTotals(input).items).toHaveLength(0);
  });

  it('holds an item on no known drop table until a moderator approves it', () => {
    const odd = base({ known: new Set() });
    expect(mapTotals(odd).items).toHaveLength(0);
    const approved = mapTotals({ ...odd, approved: new Set([SHELL]) });
    expect(approved.items).toHaveLength(1);
    // Approved but off the tables, by only 3 reporters on 2 days: reported, not confirmed.
    expect(approved.items[0].status).toBe('reported');
    expect(approved.items[0].inDropTable).toBe(false);
  });

  it('confirms an off-table item once enough weighted reporters over 3 days agree', () => {
    const many = base({ known: new Set(), approved: new Set([SHELL]) });
    const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
    many.sessions = Array.from({ length: 6 }, (_, i) => ({ reporter: `a:${i}`, sessions: 1, kills: 100 }));
    many.items = Array.from({ length: 6 }, (_, i) => ({ reporter: `a:${i}`, itemId: SHELL, sessionsWith: 1, quantity: 5, days: [days[i % 3]] }));
    many.weights = new Map(many.sessions.map((s) => [s.reporter, 1]));
    expect(mapTotals(many).items[0].status).toBe('confirmed');
  });

  it('leaves banned reporters (weight 0) out entirely', () => {
    const input = base();
    input.weights.set('a:3', 0);
    const t = mapTotals(input);
    expect(t.sessions).toBe(6);
    expect(t.items).toHaveLength(0); // only 2 reporters left
  });

  it('weighs a new install less than accounts', () => {
    const input = base();
    input.sessions.push({ reporter: 'i:spam', sessions: 10, kills: 1000 });
    input.items.push({ reporter: 'i:spam', itemId: SHELL, sessionsWith: 10, quantity: 1000, days: ['2026-12-03'] });
    input.weights.set('i:spam', 0.4);
    const t = mapTotals(input);
    // Raw counts include it ...
    expect(t.items[0].seenSessions).toBe(19);
    expect(t.items[0].quantity).toBe(1100);
    // ... but the rate leans on the trusted reporters: (1000 + 400) / (100 + 400) = 2.8 -> 3.
    expect(t.items[0].perKills).toBe(3);
  });

  it('a reporter who never saw the item still counts toward the sessions and kills', () => {
    const input = base();
    input.sessions.push({ reporter: 'a:4', sessions: 10, kills: 1000 });
    input.weights.set('a:4', 1);
    const shell = mapTotals(input).items[0];
    expect(shell.totalSessions).toBe(20);
    expect(shell.seenPercent).toBe(45);
    expect(shell.perKills).toBe(20);
  });
});

describe('monsterTotals', () => {
  const marks = [
    { accountId: 1, itemId: SHELL, day: '2026-12-01' },
    { accountId: 2, itemId: SHELL, day: '2026-12-02' },
    { accountId: 3, itemId: SHELL, day: '2026-12-02' },
    { accountId: 1, itemId: CAP, day: '2026-12-01' },
    { accountId: 2, itemId: CAP, day: '2026-12-01' },
  ];
  it('shows a pair with 3 accounts on 2 days, not one with 2', () => {
    const out = monsterTotals({ monsterId: 900001, marks, known: new Set([SHELL]), held: new Set() });
    expect(out).toEqual([{ itemId: SHELL, status: 'confirmed', reporters: 3, days: 2, inDropTable: true }]);
  });
  it('hides held pairs', () => {
    expect(monsterTotals({ monsterId: 900001, marks, known: new Set(), held: new Set([SHELL]) })).toEqual([]);
  });
  it('calls an off-table pair reported', () => {
    expect(monsterTotals({ monsterId: 900001, marks, known: new Set(), held: new Set() })[0].status).toBe('reported');
  });
});

describe('monster report review', () => {
  it('passes a pair on the drop table', () => {
    expect(monsterPairReview(new Set(), new Set(), true)).toBeNull();
  });
  it('passes a monster that lives on one of the item\'s maps', () => {
    expect(monsterPairReview(new Set([MAP, MAP + 1]), new Set([MAP + 1]), false)).toBeNull();
  });
  it('sends a monster that lives on none of the item\'s maps to review', () => {
    expect(monsterPairReview(new Set([MAP]), new Set([MAP + 5]), false)).toMatch(/none of the item/);
  });
  it('does not count a mark naming a map the monster does not live on', () => {
    expect(markFitsMap(new Set([MAP]), MAP + 1)).toBe(false);
    expect(markFitsMap(new Set([MAP]), MAP)).toBe(true);
    expect(markFitsMap(new Set([MAP]), null)).toBe(true);
  });
});

describe('checkRates', () => {
  const part = (rates: Parameters<typeof checkRates>[0]['rates']) => ({ mapId: MAP, kills: 600, items: [], rates });
  const r = { levelBand: 20, party: false, job: null, activeMinutes: 60, exp: 6000, mesos: 9000, kills: 600 };

  it('accepts ordinary training', () => {
    expect(checkRates(part([r]), 3600, 10)).toEqual({ ok: true });
  });

  it('throws out more kills an hour than possible', () => {
    expect(checkRates({ ...part([{ ...r, kills: 7000 }]), kills: 7000 }, 3600, null).ok).toBe(false);
  });

  it('throws out stretches under 10 minutes and more time than the session', () => {
    expect(checkRates(part([{ ...r, activeMinutes: 9 }]), 3600, null).ok).toBe(false);
    expect(checkRates(part([r, r]), 3600, null).ok).toBe(false);
  });

  it('checks a party stretch against a kill-rate ceiling', () => {
    const party = { ...r, party: true, kills: null };
    expect(checkRates(part([{ ...party, exp: 6000 * 10 * 4 }]), 3600, 10).ok).toBe(true);
    expect(checkRates(part([{ ...party, exp: 6000 * 10 * 4 + 1 }]), 3600, 10).ok).toBe(false);
  });
});

describe('bandRates', () => {
  const w = new Map([['a', 1], ['b', 1], ['c', 0.4], ['z', 0]]);
  const s = (reporter: string, exp: number, extra = {}) => ({ reporter, levelBand: 10, party: false, activeMinutes: 60, exp, mesos: 1000, kills: 100, ...extra });

  it('needs 3 reporters with weight', () => {
    expect(bandRates([s('a', 1), s('b', 2), s('z', 3)], w)).toEqual([]);
    expect(bandRates([s('a', 1000), s('b', 2000), s('c', 3000)], w)).toHaveLength(1);
  });

  it('works out mesos per kill over solo sessions as total over total', () => {
    const [band] = bandRates([s('a', 1, { mesos: 1000, kills: 100 }), s('b', 1, { mesos: 3000, kills: 100 }), s('c', 1, { mesos: 0, kills: 200 })], w);
    expect(band.mesosPerKill?.overall).toBe(10);
  });

  it('rounds so no figure looks exact', () => {
    expect(roughly(123456)).toBe(123000);
    expect(roughly(87.4)).toBe(87.4);
  });
});
