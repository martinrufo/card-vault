import { test, expect } from 'vitest';
import { variantKey, seriesKey, shardOf, emptyHistory, addDay, compact, isSealed, sealedRows, carryFailedSealed } from '../src/lib/history.js';

test('variantKey matches TCGdex keys', () => {
  expect(variantKey('Normal')).toBe('normal');
  expect(variantKey('Reverse Holofoil')).toBe('reverse-holofoil');
  expect(variantKey('1st Edition Holofoil')).toBe('1st-edition-holofoil');
});

test('seriesKey joins product and variant', () => {
  expect(seriesKey(502558, 'holofoil')).toBe('502558:holofoil');
});

test('shardOf is two hex digits', () => {
  expect(shardOf(502558)).toBe('1e');
  expect(shardOf(256)).toBe('00');
});

test('addDay pads new and missing series with null', () => {
  let h = addDay(emptyHistory(), '2026-12-01', [{ productId: 1, subTypeName: 'Normal', marketPrice: 1.5 }]);
  h = addDay(h, '2026-12-02', [{ productId: 2, subTypeName: 'Holofoil', marketPrice: null, midPrice: 3 }]);
  expect(h.dates).toEqual(['2026-12-01', '2026-12-02']);
  expect(h.series['1:normal']).toEqual([150, null]);
  expect(h.series['2:holofoil']).toEqual([null, 300]);
});

test('addDay replaces a date already present', () => {
  let h = addDay(emptyHistory(), '2026-12-01', [{ productId: 1, subTypeName: 'Normal', marketPrice: 1 }]);
  h = addDay(h, '2026-12-01', [{ productId: 1, subTypeName: 'Normal', marketPrice: 2 }]);
  expect(h.dates).toEqual(['2026-12-01']);
  expect(h.series['1:normal']).toEqual([200]);
});

test('addDay keeps dates sorted when backfilling older days', () => {
  let h = addDay(emptyHistory(), '2026-12-07', [{ productId: 1, subTypeName: 'Normal', marketPrice: 2 }]);
  h = addDay(h, '2026-11-30', [{ productId: 1, subTypeName: 'Normal', marketPrice: 1 }]);
  expect(h.dates).toEqual(['2026-11-30', '2026-12-07']);
  expect(h.series['1:normal']).toEqual([100, 200]);
});

test('addDay does not change its input', () => {
  const h0 = addDay(emptyHistory(), '2026-12-01', [{ productId: 1, subTypeName: 'Normal', marketPrice: 1 }]);
  addDay(h0, '2026-12-02', [{ productId: 1, subTypeName: 'Normal', marketPrice: 2 }]);
  expect(h0.dates).toEqual(['2026-12-01']);
  expect(h0.series['1:normal']).toEqual([100]);
});

test('compact keeps 90 daily days and Mondays before', () => {
  // 2026-08-31 is a Monday, 2026-09-01 a Tuesday, both > 90 days before 2026-12-07
  let h = emptyHistory();
  for (const d of ['2026-08-31', '2026-09-01', '2026-12-06']) h = addDay(h, d, [{ productId: 1, subTypeName: 'Normal', marketPrice: 1 }]);
  const c = compact(h, '2026-12-07');
  expect(c.dates).toEqual(['2026-08-31', '2026-12-06']);
  expect(c.series['1:normal']).toEqual([100, 100]);
});

test('compact drops all-null series', () => {
  const h = addDay(emptyHistory(), '2026-12-06', [{ productId: 1, subTypeName: 'Normal', marketPrice: null }]);
  expect(compact(h, '2026-12-07').series).toEqual({});
});

test('sealedRows picks products without a Number', () => {
  const products = [
    { productId: 10, name: '151 Booster Bundle', imageUrl: 'https://x/10_200w.jpg', extendedData: [] },
    { productId: 11, name: 'Charizard ex', extendedData: [{ name: 'Number', value: '006/165' }] },
  ];
  const prices = [
    { productId: 10, subTypeName: 'Normal', marketPrice: 161.09 },
    { productId: 11, subTypeName: 'Holofoil', marketPrice: 8 },
  ];
  expect(isSealed(products[1])).toBe(false);
  expect(isSealed(products[0])).toBe(true);
  expect(sealedRows(products, prices, { name: 'SV: Scarlet & Violet 151' })).toEqual([
    { id: 10, name: '151 Booster Bundle', set: 'SV: Scarlet & Violet 151', image: 'https://x/10_200w.jpg', cents: 16109 },
  ]);
});

test('carryFailedSealed keeps a failed group\'s rows from yesterday', () => {
  const fresh = [{ id: 1, name: 'A ETB', set: 'Set A' }];
  const previous = [
    { id: 1, name: 'A ETB', set: 'Set A' }, // successful group: today's row wins
    { id: 2, name: 'B booster box', set: 'Set B' },
    { id: 3, name: 'B ETB', set: 'Set B' },
    { id: 4, name: 'C box', set: 'Set C' }, // dropped like a wholesale write
  ];
  const merged = carryFailedSealed(previous, fresh, new Set(['Set B']));
  expect(merged.map((r) => r.id)).toEqual([1, 2, 3]);
});
