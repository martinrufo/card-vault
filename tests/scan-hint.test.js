import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const card = {
  id: 'swsh3-136', name: 'Furret', number: '136', localId: '136', thumb: null, image: null,
  set: { id: 'swsh3', name: 'Darkness Ablaze', official: 189 }, pricing: null,
};
const original = {
  id: 'base1-4', name: 'Charizard', number: '4', thumb: null, image: null,
  set: { id: 'base1', name: 'Base Set', official: 102 }, pricing: null,
};
const classic = {
  id: '30th-c-001', name: 'Charizard', number: '4', thumb: null, image: null,
  set: { id: '30th-c', name: '30th Celebration Classic Collection', official: 102 }, pricing: null,
};
const ocr = { read: {} };
const scenario = {
  matches: [{ id: 'swsh3-136', score: 0.97 }, { id: 'swsh4-1', score: 0.5 }],
  byNumber: [card],
  cards: {},
};

vi.mock('../src/lib/ocr.js', () => ({
  captureFrame: vi.fn(), toCanvas: (c) => c, straighten: async () => null,
  recognizeCard: vi.fn(async () => ocr.read), warmUp: vi.fn(), loadOpenCV: async () => true,
  sharpness: () => 0, onOcrProgress: () => () => {}, isOcrReady: () => true,
  cardPixels: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }), cardCrop: (c) => c, readLabel: vi.fn(),
}));
vi.mock('../src/lib/fingerprint.js', () => ({ fingerprint: () => 'fp' }));
vi.mock('../src/lib/matcher.js', async (orig) => ({
  ...(await orig()),
  loadIndex: async () => ({}),
  // A strong picture match: confident without the number.
  topMatches: () => scenario.matches,
}));
vi.mock('../src/lib/tcgdex.js', async (orig) => ({
  ...(await orig()),
  findByNumber: async () => scenario.byNumber,
  getCard: async (id) => scenario.cards[id] || card,
}));

const { render, classicPrompt } = await import('../src/views/scan.js');
const { setChecking, getChecking } = await import('../src/lib/checking.js');

class FakeImage {
  set src(_) { queueMicrotask(() => this.onload?.()); }
}

let el;
let destroy;
beforeEach(() => {
  scenario.matches = [{ id: 'swsh3-136', score: 0.97 }, { id: 'swsh4-1', score: 0.5 }];
  scenario.byNumber = [card];
  scenario.cards = {};
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
  el = document.createElement('div');
  document.body.append(el);
  destroy = render(el);
});
afterEach(() => {
  destroy?.();
  el.remove();
  document.querySelectorAll('.sheet').forEach((s) => s.remove());
  vi.unstubAllGlobals();
});

async function scanPhoto() {
  const input = el.querySelector('input[type=file]');
  Object.defineProperty(input, 'files', { value: [new Blob(['x'])], configurable: true });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(document.body.textContent).toContain('Best match'));
  return document.body.textContent;
}

describe('one-card scan caution', () => {
  it('shows no caution when the number was read and agrees with the picture', async () => {
    ocr.read = { number: '136', total: '189', name: 'Furret' };
    expect(await scanPhoto()).not.toContain('Number not read');
  });
  it('cautions when the picture is strong but the number could not be read', async () => {
    ocr.read = {};
    expect(await scanPhoto()).toContain('Number not read');
  });
});

describe('Classic Collection prompt', () => {
  it('only offers a Classic counterpart that is actually among the candidates', () => {
    expect(classicPrompt([card], card)).toBeNull();
    expect(classicPrompt([original, classic], original)).toEqual({ target: classic, classicSelected: false });
    expect(classicPrompt([original, classic], classic)).toEqual({ target: original, classicSelected: true });
    expect(classicPrompt([classic], classic)).toBeNull();
  });

  it('flags the gold-border printing and switches both ways', async () => {
    scenario.matches = [{ id: 'base1-4', score: 0.97 }];
    scenario.byNumber = [original, classic];
    scenario.cards = { 'base1-4': original, '30th-c-001': classic };
    ocr.read = { number: '4', total: '102', name: 'Charizard' };
    await scanPhoto();

    const flag = document.querySelector('.classic-flag');
    expect(flag.hidden).toBe(false);
    expect(flag.textContent).toContain('Gold border? Also printed in the 30th Classic Collection.');
    expect(document.body.textContent).toContain('Base Set · #4/102');

    flag.click();
    expect(document.body.textContent).toContain('30th Celebration Classic Collection · #4/102');
    expect(flag.textContent).toContain('Showing the gold-border 30th Classic Collection printing.');
    expect([...document.querySelectorAll('.strip button')].map((b) => b.getAttribute('aria-pressed')))
      .toEqual(['false', 'true']);

    flag.click();
    expect(document.body.textContent).toContain('Base Set · #4/102');
    expect(flag.textContent).toContain('Gold border?');
  });

  it('stays hidden on an ordinary scan', async () => {
    ocr.read = { number: '136', total: '189', name: 'Furret' };
    await scanPhoto();
    expect(document.querySelector('.classic-flag').hidden).toBe(true);
  });
});

describe('match sheet', () => {
  it('opens centering for the picked card', async () => {
    ocr.read = { number: '136', total: '189', name: 'Furret' };
    await scanPhoto();
    [...document.querySelectorAll('.sheet button')].find((b) => b.textContent === 'Check centering').click();
    expect(location.hash).toBe('#/center/swsh3-136');
    expect(window.__lastCaptureFor).toBe('swsh3-136');
  });
});

describe('a new scan of the same card', () => {
  for (const button of ['This is it', 'Check centering']) {
    it(`drops an old unsaved check when you tap ${button}`, async () => {
      setChecking('swsh3-136', 'normal', { ceiling: 7 });
      setChecking('swsh4-1', 'normal', { ceiling: 9 });
      ocr.read = { number: '136', total: '189', name: 'Furret' };
      await scanPhoto();
      [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.includes(button)).click();
      expect(getChecking('swsh3-136', 'normal')).toBeNull();
      expect(getChecking('swsh4-1', 'normal')).toEqual({ ceiling: 9 });
    });
  }
});
