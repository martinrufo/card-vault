import { describe, it, expect } from 'vitest';
import { createSteadyDetector } from '../src/lib/steady.js';

const thumb = (v, noise = 0) => Uint8Array.from({ length: 256 }, (_, i) => Math.min(255, v + ((i * 7) % (noise + 1))));

describe('steady detector', () => {
  it('is steady after 3 still frames, not after 2', () => {
    const d = createSteadyDetector();
    expect(d.push(thumb(100))).toBe('moving');
    expect(d.push(thumb(101))).toBe('moving');
    expect(d.push(thumb(100))).toBe('moving');
    expect(d.push(thumb(102))).toBe('steady');
  });
  it('resets the count when the frame moves', () => {
    const d = createSteadyDetector();
    d.push(thumb(100)); d.push(thumb(100)); d.push(thumb(100));
    expect(d.push(thumb(160))).toBe('moving');
    expect(d.push(thumb(160))).toBe('moving');
    expect(d.push(thumb(160))).toBe('moving');
    expect(d.push(thumb(160))).toBe('steady');
  });
  it('waits after accepting until the card leaves, then can be steady again', () => {
    const d = createSteadyDetector();
    for (let i = 0; i < 4; i++) d.push(thumb(100));
    d.accept(thumb(100));
    for (let i = 0; i < 6; i++) expect(d.push(thumb(100))).toBe('waiting');
    expect(d.push(thumb(190))).toBe('moving');
    expect(d.push(thumb(190))).toBe('moving');
    expect(d.push(thumb(190))).toBe('moving');
    expect(d.push(thumb(190))).toBe('steady');
  });
  it('a small wobble after accepting still counts as the same card', () => {
    const d = createSteadyDetector();
    d.accept(thumb(100));
    expect(d.push(thumb(110))).toBe('waiting');
    for (let i = 0; i < 5; i++) expect(d.push(thumb(108))).toBe('waiting');
  });
  it('scans again when a different card is swapped in directly and held still', () => {
    // A straight swap changes the frame less than taking the card away does.
    const d = createSteadyDetector();
    d.accept(thumb(100));
    expect(d.push(thumb(113))).toBe('waiting');
    expect(d.push(thumb(113))).toBe('waiting');
    expect(d.push(thumb(113))).toBe('waiting');
    expect(d.push(thumb(113))).toBe('steady');
  });
});
