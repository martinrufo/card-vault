import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { checkBadge } from '../src/ui/crosscheck.js';

const result = (rateDate) => ({
  disagree: false,
  refs: [
    { source: 'TCGplayer', usd: 10, date: '2026-12-07' },
    { source: 'Cardmarket trend', usd: 11, date: '2026-12-07', eur: 10, rate: 1.1, rateDate },
  ],
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
  document.body.replaceChildren();
});
afterEach(() => vi.useRealTimers());

describe('sources sheet FX rate', () => {
  it('shows the rate date when the rate is not today\'s', () => {
    document.body.append(checkBadge(result('2026-12-05')));
    document.querySelector('button').click();
    expect(document.body.textContent).toContain('€10.00 at 1.1');
    expect(document.body.textContent).toContain('rate Dec 5');
  });

  it('does not add a date when the rate is today\'s', () => {
    document.body.append(checkBadge(result('2026-12-08')));
    document.querySelector('button').click();
    expect(document.body.textContent).toContain('€10.00 at 1.1');
    expect(document.body.textContent).not.toContain('rate Dec');
  });
});
