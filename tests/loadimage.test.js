import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadImage } from '../src/views/scan.js';

class FakeImage {
  set src(url) {
    this._src = url;
    queueMicrotask(() => (FakeImage.ok ? this.onload?.() : this.onerror?.(new Event('error'))));
  }
}

function stubBrowser(ok) {
  FakeImage.ok = ok;
  vi.stubGlobal('Image', FakeImage);
  const revoke = vi.fn();
  vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:photo', revokeObjectURL: revoke });
  return revoke;
}

afterEach(() => vi.unstubAllGlobals());

describe('loadImage', () => {
  it('rejects an undecodable file and frees its object URL', async () => {
    const revoke = stubBrowser(false);
    await expect(loadImage(new Blob(['not an image']))).rejects.toBeTruthy();
    expect(revoke).toHaveBeenCalledWith('blob:photo');
  });
  it('resolves a good file and frees its object URL', async () => {
    const revoke = stubBrowser(true);
    await expect(loadImage(new Blob(['png']))).resolves.toBeInstanceOf(FakeImage);
    expect(revoke).toHaveBeenCalledWith('blob:photo');
  });
});
