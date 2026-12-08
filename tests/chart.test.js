import { test, expect } from 'vitest';
import { RANGES, inRange, linePath, changeOver, chart } from '../src/ui/chart.js';

const s = { dates: ['2026-11-01', '2026-12-01', '2026-12-05', '2026-12-07'], cents: [100, null, 120, 150] };

test('ranges in days', () => {
  expect(RANGES).toEqual({ '1W': 7, '1M': 30, '3M': 91, '1Y': 365, All: Infinity });
});

test('inRange filters by days and skips nulls', () => {
  expect(inRange(s, '1W', '2026-12-07')).toEqual([{ date: '2026-12-05', cents: 120 }, { date: '2026-12-07', cents: 150 }]);
  expect(inRange(s, 'All', '2026-12-07')).toHaveLength(3);
});

test('inRange drops future-dated points', () => {
  const future = { dates: ['2026-12-07', '2026-12-09'], cents: [100, 200] };
  expect(inRange(future, '1W', '2026-12-07')).toEqual([{ date: '2026-12-07', cents: 100 }]);
  expect(inRange(future, 'All', '2026-12-07')).toEqual([{ date: '2026-12-07', cents: 100 }]);
});

test('1W covers exactly seven calendar days', () => {
  const week = { dates: ['2026-11-30', '2026-12-01', '2026-12-07'], cents: [90, 100, 110] };
  expect(inRange(week, '1W', '2026-12-07')).toEqual([{ date: '2026-12-01', cents: 100 }, { date: '2026-12-07', cents: 110 }]);
});

test('nulls are skipped and path has no NaN', () => {
  const d = linePath(inRange(s, 'All', '2026-12-07'), 300, 120);
  expect(d).toMatch(/^M/);
  expect(d).not.toContain('NaN');
});

test('flat series draws a flat line', () => {
  const d = linePath([{ date: '2026-12-01', cents: 5 }, { date: '2026-12-02', cents: 5 }], 100, 40, 0);
  expect(d).toBe('M0,20L100,20');
});

test('x follows the date, y the price', () => {
  const d = linePath([{ date: '2026-12-01', cents: 0 }, { date: '2026-12-02', cents: 10 }, { date: '2026-12-05', cents: 5 }], 80, 40, 0);
  expect(d).toBe('M0,40L20,0L80,20');
});

test('changeOver', () => {
  expect(changeOver([{ cents: 100 }, { cents: 150 }])).toEqual({ cents: 50, pct: 50 });
  expect(changeOver([{ cents: 0 }, { cents: 150 }])).toEqual({ cents: 150, pct: null });
  expect(changeOver([{ cents: 100 }])).toBeNull();
});

test('chart shows change and switches range', () => {
  const el = chart(s, { today: '2026-12-07', initial: 'All' });
  expect(el.querySelector('path').getAttribute('d')).toMatch(/^M/);
  expect(el.textContent).toContain('+$0.50 (+50%) · All');
  [...el.querySelectorAll('button')].find((b) => b.textContent === '1W').click();
  expect(el.textContent).toContain('+$0.30 (+25%) · 1W');
  expect(el.querySelector('button[aria-pressed="true"]').textContent).toBe('1W');
});

test('one point shows not-enough', () => {
  const el = chart({ dates: ['2026-12-07'], cents: [100] }, { today: '2026-12-07' });
  expect(el.textContent).toContain('Not enough history yet');
  expect(el.querySelector('path')).toBeNull();
});

test('no productId gives empty series', () => {
  expect(chart({ dates: [], cents: [] }, { today: '2026-12-07' }).textContent).toContain('No price history for this version');
});
