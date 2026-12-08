# Surface centering after a scan — short design

**Date:** 2026-12-08 · **Size:** small change

## Why

The owner measures centering right after scanning, both for cards they own and for someone else's card they
are thinking of buying. Today centering is the last thing on the card page, missing from the scan sheet, and
a card that isn't in the Vault can only keep a measurement by adding it, so the "Worth grading?" verdict for a
card under consideration stays stuck on "Measure centering first".

## Goals

- One tap from a one-card scan to centering, reusing the scan photo (edges already placed, as today).
- Measure a card **without adding it to the Vault** and still get the grading verdict for it.
- Centering and the verdict sit near the top of the card page, not at the bottom.

## Non-goals / anti-goals

- No automatic centering estimate in the scan sheet: every line is still checked by hand before a number shows.
- A "just checking" measurement is not stored anywhere: it must never create or change a Vault entry.
- No change to continuous or slab mode, to the centering math, or to how owned cards save.

## Approaches (picked: 1)

1. **Centering from the scan sheet + a just-checking result + card page reorder.** Picked: smallest change that
   covers both the owned and the buying case.
2. Centering estimate inside the scan sheet. Rejected: skips the check-every-line gate that keeps the number honest.
3. Reorder the card page only. Rejected: same taps from a scan, and the buying case still can't get a verdict.

## Design

- **Scan sheet (one-card mode):** a "Check centering" button beside "This is it". It opens centering for the
  picked card with the scan photo, exactly as the card page's button does today.
- **Centering, card not in the Vault:** the primary button becomes "Show grading verdict"; it returns to the card
  page with the measurement and adds nothing. "Add to Vault & save" stays as the second button.
  Owned cards keep the single "Save to this card".
- **Card page:** a just-checking measurement (kept in memory for that card and version) feeds the verdict like a
  saved one, labelled "Not saved". It is gone when the app reloads, and adding the card to the Vault from that
  page saves it onto the new entry. A saved measurement on the Vault entry always wins.
- **Card page order:** the "Worth grading?" panel moves up to just under the price and graded-price chips, and its
  centering row becomes a clear "Measure centering" button. The separate "Check centering" button beside
  "Add to Vault" goes away (my call: one way in, at the top, instead of two).

## Left to the builder

Where the in-memory measurement lives, button styling, and test layout, following the existing patterns
(`window.__lastCapture` hand-off between scan and centering, the card page's `local` state for unowned cards).
