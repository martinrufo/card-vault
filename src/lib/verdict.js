// Cents matter for small grading gains: a 40¢ gain must not read as "~$0".
const money = (n) => (Math.abs(n) < 10
  ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  : `$${Math.round(n).toLocaleString('en-US')}`);

/**
 * Rule-of-thumb answer to "is this worth grading?".
 * A missing raw price stays unknown: it is never counted as $0.
 * @param {{raw: number|null, ceiling: number, psa10Price?: number|null, psa9Price?: number|null, fee: number}} p
 * @returns {{worth: boolean|null, text: string}}
 */
export function gradingVerdict({ raw, ceiling, psa10Price = null, psa9Price = null, fee }) {
  const rawKnown = typeof raw === 'number';
  const gainAt = (price) => price - raw - fee;
  const rawUnknown = (grade, price) => ({
    worth: null,
    text: `A ${grade} sells for ~${money(price)}, but the raw price is unknown. Check what the raw card sells for first.`,
  });

  if (ceiling == null) {
    return { worth: null, text: 'Measure centering first to see whether grading pays.' };
  }

  if (ceiling < 9) {
    return { worth: false, text: `Centering caps this at PSA ${ceiling}. Probably not worth grading.` };
  }

  if (ceiling === 9) {
    if (psa9Price != null) {
      if (!rawKnown) return rawUnknown(9, psa9Price);
      const g = gainAt(psa9Price);
      if (g > 1) return { worth: true, text: `Centering caps this at PSA 9. Could gain ~${money(g)} at a 9.` };
      if (g > 0) return { worth: false, text: `Centering caps this at PSA 9. Only ~${money(g)} over raw + fee.` };
      return { worth: false, text: 'Centering caps this at PSA 9, and a 9 sells for less than raw + fee.' };
    }
    if (psa10Price != null) {
      return { worth: null, text: "Centering caps this at PSA 9, so the PSA 10 price doesn't apply. Add a PSA 9 price." };
    }
  }

  if (ceiling === 10 && psa10Price != null) {
    if (!rawKnown) return rawUnknown(10, psa10Price);
    const g = gainAt(psa10Price);
    if (g <= 0) return { worth: false, text: 'A 10 sells for less than raw + fee.' };
    if (g <= 1) return { worth: false, text: `Only ~${money(g)} over raw + fee if it gets a 10. Probably not worth grading.` };
    const at9 = psa9Price != null ? ` (~${money(gainAt(psa9Price))} at a 9)` : '';
    return { worth: true, text: `Could gain ~${money(g)} if it gets a 10${at9}.` };
  }

  if (!rawKnown) return { worth: null, text: 'No raw price for this card. Check graded and raw prices to decide.' };
  if (raw < fee) {
    return { worth: false, text: `Raw value is below the ${money(fee)} grading fee. Check graded prices first.` };
  }
  return { worth: null, text: 'Check graded prices to decide.' };
}
