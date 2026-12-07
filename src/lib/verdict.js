const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

/**
 * Rule-of-thumb answer to "is this worth grading?".
 * @param {{raw: number|null, ceiling: number, psa10Price: number|null, fee: number}} p
 * @returns {{worth: boolean|null, text: string}}
 */
export function gradingVerdict({ raw, ceiling, psa10Price, fee }) {
  if (ceiling < 9) {
    return { worth: false, text: `Centering caps this at PSA ${ceiling}. Probably not worth grading.` };
  }
  if (psa10Price != null) {
    if (ceiling < 10) {
      return { worth: false, text: `Centering caps this at PSA ${ceiling}, so the PSA 10 price doesn't apply.` };
    }
    const gain = psa10Price - (raw ?? 0) - fee;
    return gain > 0
      ? { worth: true, text: `Could gain ~${money(gain)} if it gets a 10.` }
      : { worth: false, text: 'A 10 sells for less than raw + fee.' };
  }
  if (raw !== null && raw !== undefined && raw < fee) {
    return { worth: false, text: `Raw value is below the ${money(fee)} grading fee. Check graded prices first.` };
  }
  return { worth: null, text: 'Check graded prices to decide.' };
}
