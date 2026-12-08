# Surface Centering After a Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap from a one-card scan to centering, a "just checking" measurement that gives the grading verdict without adding to the Vault, and the grading panel near the top of the card page.

**Architecture:** A tiny in-memory module (`src/lib/checking.js`) holds just-checking measurements keyed by `cardId|variant` until the app reloads. Centering writes to it through `checkCenteringMeasurement` in `src/lib/centersave.js`; the card page reads it as a fallback for the saved `item.centering`. The scan sheet and card page only gain or move buttons.

**Tech Stack:** Vite vanilla JS, `h()` DOM builder, idb-keyval, Vitest + jsdom + fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-08-centering-surface-design.md`

## Global Constraints

- A just-checking measurement never creates or changes a Vault entry, and is not persisted (gone on reload).
- A saved `item.centering` always wins over a just-checking one.
- Every line is still checked by hand before any number shows; no change to centering math, continuous or slab mode, or how owned cards save.
- USD only; the first price shown stays Raw (TCGplayer).
- One commit per task, message style `feat(scope): …`, ending with the Co-Authored-By line.

## Review Focus

1. Scan → centering arrives with no `?variant`: the check must key on `defaultVariant(card)`, which is what the card page opens on. (Task 1 test.)
2. Switching version on the card page: a check for one version must not feed another's verdict. (Task 3 test.)
3. Owned card with saved centering and a stale check for the same version: the saved one shows, no "Not saved". (Task 3 test.)
4. Measured card on the card page needs a way to re-measure once the bottom "Check centering" button is gone. (Task 3 test.)
5. Adding from the card page after a check saves that centering onto the new entry and drops the check. (Task 3 test.)

---

### Task 1: Just-checking store and `checkCenteringMeasurement`

**Files:**
- Create: `src/lib/checking.js`
- Modify: `src/lib/centersave.js`
- Test: `tests/checking.test.js`, `tests/center-save.test.js`

**Interfaces:**
- Produces: `setChecking(cardId: string, variant: string, centering: object): void`, `getChecking(cardId: string, variant: string): object|null`, `clearChecking(cardId: string, variant: string): void`, `_reset(): void` (test-only), all in `src/lib/checking.js`, keyed by `itemKey({cardId, variant})`.
- Produces: `checkCenteringMeasurement({cardId, variant?, centering}, deps = {loadCard, setChecking}) → Promise<{cardId: string, variant: string}>` in `src/lib/centersave.js`. Uses `variant` when given; else loads the card and uses `defaultVariant(card)`. Never touches the store.

- [ ] **Step 1: Write failing tests**
  - `checking.test.js`: `setChecking('a','holo',{ceiling:9})` → `getChecking('a','holo')` is `{ceiling:9}`; `getChecking('a','normal')` is `null`; after `clearChecking('a','holo')` it is `null`.
  - `center-save.test.js`, new `describe('checkCenteringMeasurement')`:
    - `'keeps a check for the default version without touching the Vault'`: variant `undefined`, `loadCard` returns a card whose `defaultVariant` is `holofoil` → result `{cardId, variant:'holofoil'}`, `getChecking(cardId,'holofoil').ceiling === 9`, and `listItems()` is empty.
    - `'uses the version it is given without loading the card'`: variant `'normal'`, `loadCard` is a `vi.fn()` → not called.
- [ ] **Step 2:** Run `npx vitest run tests/checking.test.js tests/center-save.test.js` → FAIL (module/function missing).
- [ ] **Step 3:** Implement both, as specified in Interfaces.
- [ ] **Step 4:** Same command → PASS; then `npx vitest run` → all green.
- [ ] **Step 5:** Commit `feat(center): keep a just-checking measurement without adding to the Vault`.

### Task 2: Centering view buttons

**Files:**
- Modify: `src/views/center.js` (save button area, `renderReadout()` button text, `save()`)

**Interfaces:**
- Consumes: `checkCenteringMeasurement` (Task 1).

- [ ] **Step 1:** When `owned`, unchanged: one button, "Save to this card". When not owned and measured: primary "Show grading verdict" (calls `checkCenteringMeasurement` with the same centering object `save()` builds, toasts "Not saved · just checking", then navigates back to the card page exactly as `save()` does), and a secondary `btn` "Add to Vault & save" (the existing `save()`). Before a measurement exists, the single disabled button keeps "Check all 8 lines on the front to save" and the secondary is hidden.
- [ ] **Step 2:** No unit test: the view needs a real canvas. Verify in the browser in Task 4's manual check.
- [ ] **Step 3:** `npx vitest run` green; commit `feat(center): show the grading verdict without adding to the Vault`.

### Task 3: Card page — grading panel up, check fallback, re-measure

**Files:**
- Modify: `src/views/card.js` (`renderGrade`, the `el.replaceChildren` order, Add to Vault handler)
- Test: `tests/card-graded.test.js`

**Interfaces:**
- Consumes: `getChecking`, `clearChecking` (Task 1).

- [ ] **Step 1: Write failing tests** (use the file's `mount`, `CARD` default variant `holofoil`, `_reset` from checking in `beforeEach`)
  - `'a just-checking measurement gives the verdict, marked Not saved'`: `setChecking(CARD.id,'holofoil', {front:{lr:[55,45],tb:[50,50]}, ceiling:10})` → panel text contains `Not saved` and not `Measure centering first`.
  - `'a check for another version is ignored'`: check on `'normal'` → text contains `Measure centering first`.
  - `'saved centering wins over a check'`: entry with `centering.ceiling 9` plus a check with ceiling 10 → text contains `max PSA 9`, not `Not saved`.
  - `'the grading panel comes before the price chart'`: `gradePanel` (the panel whose `h2` is `Worth grading?`) precedes `.chart-slot` in document order.
  - `'centering row offers measure, then re-measure'`: unmeasured → a link with text `Measure centering` and href `#/center/sv03.5-006?variant=holofoil`; with saved centering → a link `Re-measure` with the same href; no element anywhere with text `Check centering`.
  - `'adding after a check saves it onto the new entry'`: check set, click `Add to Vault` → stored item has `centering.ceiling 10`, `getChecking` now `null`.
- [ ] **Step 2:** `npx vitest run tests/card-graded.test.js` → the new tests FAIL.
- [ ] **Step 3:** Implement: `measured = item?.centering?.ceiling ?? check?.ceiling ?? null`, where `check = item?.centering ? null : getChecking(card.id, variant)`; the centering row shows the ratios with ` · Not saved` when from the check, plus `Re-measure` when measured, else `Measure centering` (accent link, the existing href); move `gradePanel` to right after `chipsEl`; delete the `Check centering` button next to `Add to Vault`; in the Add handler, when the new entry has no centering and a check exists, `updateItem(key, {centering: check})` then `clearChecking`.
- [ ] **Step 4:** Same file PASS, then `npx vitest run` green.
- [ ] **Step 5:** Commit `feat(card): grading panel up top, with measure and re-measure`.

### Task 4: Scan sheet button + browser check

**Files:**
- Modify: `src/views/scan.js` (`showMatch` buttons)
- Test: `tests/scan-hint.test.js` (reuse its mocks and `scanPhoto()`)

- [ ] **Step 1: Write failing test** `'the match sheet opens centering for the picked card'`: after `scanPhoto()`, click the button with text `Check centering` → `location.hash === '#/center/swsh3-136'` and `window.__lastCaptureFor === 'swsh3-136'`.
- [ ] **Step 2:** Run `npx vitest run tests/scan-hint.test.js` → FAIL (no button).
- [ ] **Step 3:** In `showMatch`, row 1: `This is it` (primary) + `Check centering` (`btn`, sets `window.__lastCaptureFor = pick.id`, hash `#/center/<id>`). Row 2: `Search instead` and `Scan another`, both `btn ghost`.
- [ ] **Step 4:** PASS, full suite green, `npm run build` passes.
- [ ] **Step 5:** Commit `feat(scan): check centering straight from the match sheet`.
- [ ] **Step 6 (manual, browser pane):** with a seeded scan photo, open centering for an unowned card → two buttons once measured; "Show grading verdict" lands on the card page with "Not saved" and no Vault entry; an owned card shows only "Save to this card".
