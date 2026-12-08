import { describe, it, expect, vi } from 'vitest';
import { saveCenteringMeasurement } from '../src/lib/centersave.js';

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
