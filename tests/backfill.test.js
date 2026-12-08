import { test, expect, vi } from 'vitest';
import { backfillLoop } from '../scripts/lib/backfill.mjs';

test('a failing date is skipped and the rest continue', async () => {
  const onDay = vi.fn();
  const r = await backfillLoop(['a', 'b', 'c'], {
    loadDay: async (d) => { if (d === 'b') throw new Error('bsdtar failed'); return [{ d }]; },
    onDay, warn: () => {},
  });
  expect(onDay.mock.calls.map((c) => c[0])).toEqual(['a', 'c']);
  expect(r).toEqual({ done: 2, skipped: 1, stopped: false });
});

test('a missing archive (null) is skipped', async () => {
  const r = await backfillLoop(['a'], { loadDay: async () => null, onDay: () => {}, warn: () => {} });
  expect(r).toEqual({ done: 0, skipped: 1, stopped: false });
});

test('stops before the deadline so progress can be published', async () => {
  let t = 0;
  const r = await backfillLoop(['a', 'b', 'c', 'd'], {
    loadDay: async () => { t += 10; return []; }, onDay: () => {}, warn: () => {},
    deadline: 25, clock: () => t,
  });
  expect(r).toEqual({ done: 3, skipped: 0, stopped: true });
});

test('checkpoints every N days', async () => {
  const checkpoint = vi.fn();
  await backfillLoop(['a', 'b', 'c', 'd', 'e'], { loadDay: async () => [], onDay: () => {}, checkpoint, every: 2, warn: () => {} });
  expect(checkpoint).toHaveBeenCalledTimes(2);
});
