// What one continuous-scanning run added, for the tray, Review and Undo. In memory only:
// the Vault itself is the record.

export function createSession() {
  const list = [];
  return {
    /** @param {{key: string, cardId: string, name: string, variant: string, usd: number|null, thumb: string|null}} entry */
    add(entry) {
      list.push(entry);
      return entry;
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
