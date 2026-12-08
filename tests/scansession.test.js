import { describe, it, expect } from 'vitest';
import { createSession } from '../src/lib/scansession.js';

const e = (key, usd) => ({ key, cardId: key.split('|')[0], name: key, variant: 'normal', usd, thumb: null });

describe('scan session', () => {
  it('adds, totals to the cent and skips unpriced', () => {
    const s = createSession();
    s.add(e('a|normal', 0.1)); s.add(e('b|normal', 0.2)); s.add(e('c|normal', null));
    expect(s.entries()).toHaveLength(3);
    expect(s.total()).toBe(0.3);
  });
  it('undo removes the latest add for that key and returns it', () => {
    const s = createSession();
    s.add(e('a|normal', 1)); s.add(e('a|normal', 1)); s.add(e('b|normal', 2));
    expect(s.undo('a|normal')).toMatchObject({ key: 'a|normal' });
    expect(s.entries().map((x) => x.key)).toEqual(['a|normal', 'b|normal']);
    expect(s.total()).toBe(3);
    expect(s.undo('zzz')).toBeNull();
  });
});

describe('repeat guard', () => {
  it('flags the same card added moments ago', () => {
    const s = createSession();
    s.add({ ...e('a|normal', 1), at: 1000 });
    expect(s.isRepeat('a', 3000)).toBe(true);
    expect(s.isRepeat('b', 3000)).toBe(false);
    expect(s.isRepeat('a', 7000)).toBe(false);
  });
  it('forgets the guard once the card has been taken away', () => {
    const s = createSession();
    s.add({ ...e('a|normal', 1), at: 1000 });
    s.cardLeft();
    expect(s.isRepeat('a', 2000)).toBe(false);
  });
});
