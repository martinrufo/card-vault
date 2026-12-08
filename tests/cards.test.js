import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/lib/tcgdex.js', () => ({ getCard: vi.fn() }));
vi.mock('../src/lib/store.js', () => ({ getCachedCard: vi.fn(), putCachedCard: vi.fn() }));

import { getCard } from '../src/lib/tcgdex.js';
import { getCachedCard, putCachedCard } from '../src/lib/store.js';
import { loadCard } from '../src/lib/cards.js';

const card = { id: 'sv1-1', name: 'Sprigatito' };

beforeEach(() => {
  vi.clearAllMocks();
  putCachedCard.mockResolvedValue();
});

describe('loadCard', () => {
  it('serves a same-day cached card without fetching', async () => {
    getCachedCard.mockResolvedValue(card);
    expect(await loadCard('sv1-1')).toEqual({ card, stale: false });
    expect(getCard).not.toHaveBeenCalled();
    expect(putCachedCard).not.toHaveBeenCalled();
  });

  it('fetches and caches on a cache miss', async () => {
    getCachedCard.mockResolvedValue(null);
    getCard.mockResolvedValue(card);
    expect(await loadCard('sv1-1')).toEqual({ card, stale: false });
    expect(getCachedCard).toHaveBeenCalledWith('sv1-1');
    expect(putCachedCard).toHaveBeenCalledWith(card);
  });

  it('falls back to a stale copy when the fetch fails', async () => {
    getCachedCard.mockResolvedValueOnce(null).mockResolvedValueOnce(card);
    getCard.mockRejectedValue(new Error('offline'));
    expect(await loadCard('sv1-1')).toEqual({ card, stale: true });
    expect(getCachedCard).toHaveBeenLastCalledWith('sv1-1', { allowStale: true });
  });

  it('rethrows when there is no stale copy', async () => {
    const err = new Error('offline');
    getCachedCard.mockResolvedValue(null);
    getCard.mockRejectedValue(err);
    await expect(loadCard('sv1-1')).rejects.toBe(err);
    expect(putCachedCard).not.toHaveBeenCalled();
  });

  it('fresh skips the same-day cache but still uses a stale copy when offline', async () => {
    getCachedCard.mockImplementation(async (_, opts) => (opts?.allowStale ? card : null));
    getCard.mockRejectedValue(new Error('offline'));
    expect(await loadCard('sv1-1', { fresh: true })).toEqual({ card, stale: true });
    expect(getCachedCard).toHaveBeenCalledTimes(1);
    expect(getCachedCard).toHaveBeenCalledWith('sv1-1', { allowStale: true });
  });
});
