import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { saveCenteringMeasurement, checkCenteringMeasurement, centerVariant } from '../src/lib/centersave.js';
import { getChecking, _reset as _resetChecking } from '../src/lib/checking.js';
import { listItems } from '../src/lib/store.js';

const M = { front: { lr: [50, 50], tb: [50, 50] }, ceiling: 10, wear: 'clean' };
const CARD = { id: 'sv3pt5-6', name: 'Charizard ex', pricing: { tcgplayer: { holofoil: { marketPrice: 8 } } } };

describe('saveCenteringMeasurement', () => {
  it('updates an existing entry without loading the card (works offline)', async () => {
    const loadCard = vi.fn(async () => { throw new Error('offline'); });
    const updateItem = vi.fn(async () => {});
    const r = await saveCenteringMeasurement(
      { cardId: 'sv3pt5-6', variant: 'holofoil', centering: M },
      {
        loadCard,
        getItem: vi.fn(async () => ({ cardId: 'sv3pt5-6', variant: 'holofoil', qty: 1 })),
        addItem: vi.fn(),
        updateItem,
      },
    );
    expect(loadCard).not.toHaveBeenCalled();
    expect(updateItem).toHaveBeenCalledWith('sv3pt5-6|holofoil', { centering: M });
    expect(r).toEqual({ cardId: 'sv3pt5-6', variant: 'holofoil', added: false });
  });

  it('loads the card and adds the entry only when it does not exist', async () => {
    const addItem = vi.fn(async () => {});
    const updateItem = vi.fn(async () => {});
    const r = await saveCenteringMeasurement(
      { cardId: 'sv3pt5-6', variant: null, centering: M },
      {
        loadCard: vi.fn(async () => ({ card: CARD })),
        getItem: vi.fn(async () => null),
        addItem,
        updateItem,
      },
    );
    expect(addItem).toHaveBeenCalledWith(CARD, 'holofoil');
    expect(updateItem).toHaveBeenCalledWith('sv3pt5-6|holofoil', { centering: M });
    expect(r).toEqual({ cardId: 'sv3pt5-6', variant: 'holofoil', added: true });
  });

  it('keeps an explicitly chosen variant when adding', async () => {
    const addItem = vi.fn(async () => {});
    const r = await saveCenteringMeasurement(
      { cardId: 'sv3pt5-6', variant: 'reverse-holofoil', centering: M },
      {
        loadCard: vi.fn(async () => ({ card: CARD })),
        getItem: vi.fn(async () => null),
        addItem,
        updateItem: vi.fn(async () => {}),
      },
    );
    expect(addItem).toHaveBeenCalledWith(CARD, 'reverse-holofoil');
    expect(r.variant).toBe('reverse-holofoil');
  });
});

describe('checkCenteringMeasurement', () => {
  beforeEach(() => _resetChecking());

  it('keeps a check for the default version without touching the Vault', async () => {
    const result = await checkCenteringMeasurement(
      { cardId: CARD.id, centering: M },
      { loadCard: async () => ({ card: CARD }) },
    );
    expect(result).toEqual({ cardId: CARD.id, variant: 'holofoil' });
    expect(getChecking(CARD.id, 'holofoil').ceiling).toBe(10);
    expect(await listItems()).toEqual([]);
  });

  it('uses the version it is given without loading the card', async () => {
    const load = vi.fn();
    const result = await checkCenteringMeasurement({ cardId: CARD.id, variant: 'normal', centering: M }, { loadCard: load });
    expect(load).not.toHaveBeenCalled();
    expect(result.variant).toBe('normal');
    expect(getChecking(CARD.id, 'normal')).toEqual(M);
  });
});

describe('centerVariant', () => {
  const raw = (variant) => ({ cardId: CARD.id, variant, qty: 1 });
  it('keeps the version in the link', () => {
    expect(centerVariant(CARD, 'normal', [raw('reverse-holofoil')])).toBe('normal');
  });
  it('picks the version you own when the link has none', () => {
    expect(centerVariant(CARD, null, [raw('reverse-holofoil'), { cardId: 'other', variant: 'holofoil', qty: 1 }])).toBe('reverse-holofoil');
  });
  it('prefers the default version when you own it too', () => {
    expect(centerVariant(CARD, null, [raw('reverse-holofoil'), raw('holofoil')])).toBe('holofoil');
  });
  it('ignores graded slabs and falls back to the default version', () => {
    expect(centerVariant(CARD, undefined, [{ ...raw('reverse-holofoil'), grade: { company: 'PSA', grade: 10 } }])).toBe('holofoil');
  });
});
