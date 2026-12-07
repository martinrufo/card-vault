// Continuous mode: notice when a card is being held still, and don't re-scan it until it leaves.

/** 16×16 luminance thumbnail of a canvas or video frame (browser only). */
export function frameThumb(source) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) out[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  return out;
}

const mad = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
};

/**
 * push(thumb) → 'moving' | 'steady' | 'waiting'. 'steady' once consecutive frames differ by less than
 * stillThreshold for stillFrames pushes. After accept(thumb), 'waiting' until a frame differs from the
 * accepted one by more than leaveThreshold (the card was taken away), or until it is steady again and
 * differs by more than swapThreshold (one card swapped straight for another).
 */
export function createSteadyDetector({ stillThreshold = 6, stillFrames = 3, leaveThreshold = 18, swapThreshold = 10 } = {}) {
  let last = null;
  let still = 0;
  let accepted = null;
  return {
    push(thumb) {
      const prev = last;
      last = thumb;
      still = prev && mad(thumb, prev) < stillThreshold ? still + 1 : 0;
      if (accepted) {
        const away = mad(thumb, accepted);
        if (away > leaveThreshold) {
          accepted = null;
          still = 0;
          return 'moving';
        }
        // Swapping one card straight for another changes the frame less than removing it does:
        // a steady frame that clearly differs from the accepted card is a new card.
        if (still >= stillFrames && away > swapThreshold) {
          accepted = null;
          return 'steady';
        }
        return 'waiting';
      }
      return still >= stillFrames ? 'steady' : 'moving';
    },
    accept(thumb) {
      accepted = thumb;
      still = 0;
    },
  };
}
