// What one continuous-scanning run added, for the tray, Review and Undo. In memory only:
// the Vault itself is the record.

const REPEAT_MS = 5000;

export function createSession() {
  const list = [];
  let left = true; // has the last added card been taken away since?
  return {
    /** @param {{key: string, cardId: string, name: string, variant: string, usd: number|null, thumb: string|null}} entry */
    add(entry) {
      list.push(entry);
      left = false;
      return entry;
    },
    /** The camera saw the card go: the next scan of the same card is a new copy. */
    cardLeft() {
      left = true;
    },
    /** Same card as the last add, moments ago, and it never left the frame: a re-scan, not a new copy. */
    isRepeat(cardId, now = Date.now()) {
      const last = list[list.length - 1];
      return !!last && !left && last.cardId === cardId && now - (last.at ?? 0) < REPEAT_MS;
    },
    /** Remove the latest add for this key. */
    undo(key) {
      for (let i = list.length - 1; i >= 0; i--) if (list[i].key === key) return list.splice(i, 1)[0];
      return null;
    },
    entries: () => [...list],
    total: () => list.reduce((cents, e) => cents + (typeof e.usd === 'number' ? Math.round(e.usd * 100) : 0), 0) / 100,
  };
}
