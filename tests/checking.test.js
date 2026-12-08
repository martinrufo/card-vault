import { describe, it, expect, beforeEach } from 'vitest';
import { setChecking, getChecking, clearChecking, _reset } from '../src/lib/checking.js';

beforeEach(() => _reset());

describe('just-checking measurements', () => {
  it('keeps a measurement per card and version until cleared', () => {
    setChecking('a', 'holo', { ceiling: 9 });
    expect(getChecking('a', 'holo')).toEqual({ ceiling: 9 });
    expect(getChecking('a', 'normal')).toBeNull();
    clearChecking('a', 'holo');
    expect(getChecking('a', 'holo')).toBeNull();
  });
});
