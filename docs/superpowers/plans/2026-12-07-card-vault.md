# Card Vault Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A free phone-browser app to scan Pokémon cards, see USD prices, check centering and grading worth, and track a portfolio total.

**Architecture:** Static single-page app, no backend. Pure logic modules in `src/lib/` (unit-tested), thin view modules in `src/views/` rendered by a hash router. Card data and prices come from TCGdex at runtime; OCR runs in-browser with Tesseract.js; portfolio lives in IndexedDB.

**Tech Stack:** Vite (vanilla JS, ES modules), Vitest + fake-indexeddb, Tesseract.js 5, idb-keyval, GitHub Pages for HTTPS hosting.

**Spec:** `card-vault/docs/design.md`

## Global Constraints

- Prices: **USD only**, TCGplayer via TCGdex `https://api.tcgdex.net/v2/en`. Price = `marketPrice`, fallback `midPrice`, else unpriced.
- Always show price source ("TCGplayer") and updated date next to any price.
- Unpriced cards are excluded from totals and counted ("3 cards unpriced"), never $0.
- Never add a scanned card without the user confirming the match (match image shown beside captured photo).
- No paid APIs, no accounts, no backend.
- Store measurements + small thumbnail (≤200px wide JPEG) only, never full photos.
- Must work in iOS Safari in a normal tab (camera via `getUserMedia`, `playsinline`, `facingMode: "environment"`); also Android Chrome.
- Backup reminder: after a portfolio change, if last export > 7 days ago (or never, with ≥1 card), show a banner. Safari can evict site data after 7 days of non-use. Call `navigator.storage.persist()` on first add.
- Grading fee setting default **$25**.
- Sized for ~100 cards (up to a few hundred): refresh prices on portfolio open, max 5 concurrent requests, cache per card for the calendar day.
- PSA front centering ceilings (worst axis, larger side %): ≤55→10, ≤60→9, ≤65→8, ≤70→7, ≤80→6, ≤85→5, ≤90→3, else 2. Back: ≤75→10, ≤90→9, else 1 (PSA asks for 90/10 or better on the back at every grade from 2 up). Ceiling = min(front, back if measured).
- Wear lowers ceiling: clean 0, minor −1, visible −2 (floor 1).

## Review Focus

1. **Collector number with letters or no denominator** (`SWSH123`, `SV045`, `TG12/TG30`, `GG05/GG70`, `RC5/RC32`) — should parse and look up, not fall through silently. Test in Task 2.
2. **OCR misreads like `O`→`0`, `l`/`I`→`1`, `S`→`5` in the digits, or extra spaces around `/`** — should still parse. Test in Task 2.
3. **TCGdex down / offline / card with no `pricing`** — card still shows, price shows "No price", portfolio total stays correct with unpriced count, no crash. Tests in Tasks 3 and 4.
4. **Same card added twice** — increments quantity of the existing (cardId+variant) entry instead of duplicating. Test in Task 5.
5. **Importing a bad/old JSON file** — rejected with a message; existing portfolio untouched. Test in Task 5.

---

### Task 1: Scaffold, repo, hash router, deploy pipeline

**Files:**
- Create: `card-vault/package.json`, `vite.config.js`, `index.html`, `src/main.js`, `src/router.js`, `src/styles.css`, `public/manifest.webmanifest`, `public/icon-192.png`, `public/icon-512.png`, `public/sw.js`, `.github/workflows/deploy.yml`, `.gitignore`, `README.md`
- Test: `tests/router.test.js`

**Interfaces:**
- Produces: `route(hash: string) -> {view: 'scan'|'card'|'center'|'portfolio'|'search', params: object}`; routes `#/scan` (default), `#/search?q=`, `#/card/:id?variant=`, `#/center/:id`, `#/portfolio`. `src/main.js` mounts view modules exporting `render(el: HTMLElement, params: object): void|Promise<void>`.

- [ ] **Step 1:** `git init` in `card-vault/`; `npm create vite@latest . -- --template vanilla`; add deps `tesseract.js idb-keyval`, dev deps `vitest fake-indexeddb jsdom`. `vite.config.js` sets `base: './'` and Vitest `environment: 'jsdom'`.
- [ ] **Step 2: Failing test** `tests/router.test.js`: `route('')` → `{view:'scan',params:{}}`; `route('#/card/swsh3-136?variant=reverse-holofoil')` → `{view:'card',params:{id:'swsh3-136',variant:'reverse-holofoil'}}`; `route('#/search?q=pikachu%20025')` → `params.q === 'pikachu 025'`; `route('#/nope')` → scan.
- [ ] **Step 3:** Run `npx vitest run tests/router.test.js` → FAIL.
- [ ] **Step 4:** Implement `route` in `src/router.js`; `main.js` listens to `hashchange`, renders a bottom tab bar (Scan · Search · Portfolio) and the current view; register `sw.js` (cache-first app shell only, never cache API responses).
- [ ] **Step 5:** Run tests → PASS. `npm run build` succeeds.
- [ ] **Step 6:** `deploy.yml`: on push to `main`, build and deploy `dist/` with `actions/deploy-pages`.
- [ ] **Step 7:** Commit `chore: scaffold card vault`.

### Task 2: Collector number parsing and candidate ranking

**Files:**
- Create: `src/lib/parse.js`
- Test: `tests/parse.test.js`

**Interfaces:**
- Produces:
  - `parseCollectorNumber(text: string) -> {number: string, total: string|null} | null` — `number` exactly as printed (zeros kept); lookups try every form from `numberVariants`, since TCGdex `localId` zero-padding varies by set.
  - `numberVariants(number: string) -> string[]` — e.g. `"025"` → `["025","25"]`; `"TG12"` → `["TG12"]`.
  - `parseName(text: string) -> string|null` — first line of ≥3 letters, stripping `HP`, digits, `BASIC`, `STAGE 1/2`.
  - `rankCandidates(cands: CardInfo[], hint: {total: string|null, name: string|null}) -> CardInfo[]` — score: +2 if `set.cardCount.official == total`, +1 if name similarity (normalized Levenshtein) ≥ 0.6; stable sort descending.

- [ ] **Step 1: Failing tests:** `parseCollectorNumber('136/189')` → `{number:'136',total:'189'}`; `'l36 / 189'` → same; `'O25/l98'` → `{number:'025',total:'198'}`; `'SWSH123'` → `{number:'SWSH123',total:null}`; `'TG12/TG30'` → `{number:'TG12',total:'TG30'}`; `'GG05/GG70'` → `{number:'GG05',total:'GG70'}`; `'hello'` → `null`; text with other digits (`'HP 110\n...\n136/189'`) picks `136/189`. `numberVariants('025')` → `['025','25']`. `parseName('Furret\nSTAGE 1 HP110')` → `'Furret'`. `rankCandidates` puts the set with official count 189 first.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Digit fix-ups (`O/o→0`, `l/I/|→1`, `S→5`, `B→8`) apply only inside the matched number token for numeric patterns.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: parse collector numbers`.

### Task 3: TCGdex client and pricing

**Files:**
- Create: `src/lib/tcgdex.js`, `src/lib/pricing.js`
- Test: `tests/tcgdex.test.js`, `tests/pricing.test.js`, `tests/fixtures/swsh3-136.json` (save from the live API)

**Interfaces:**
- Produces:
  - `type CardInfo = {id, name, number, rarity, image, set: {id, name, official}, variants: string[], pricing: object|null, fetchedAt: string}` where `image` is `<image>/high.webp`, thumb `<image>/low.webp`.
  - `getCard(id: string) -> Promise<CardInfo>` (GET `/cards/:id`).
  - `findByNumber(number: string) -> Promise<CardInfo[]>` (GET `/cards?localId=<v>` for each of `numberVariants`, then `getCard` for each result, max 10).
  - `searchCards(q: string) -> Promise<CardInfo[]>` — if `q` contains a parseable number use `findByNumber` + rank by remaining words as name; else GET `/cards?name=<q>` (first 30 brief results; full detail fetched lazily).
  - `priceFor(card: CardInfo, variant: string) -> {usd: number, source: 'TCGplayer', updated: string} | null` — from `card.pricing.tcgplayer[variant]`, `marketPrice ?? midPrice`.
  - `priceVariants(card) -> string[]` — keys of `pricing.tcgplayer` excluding `unit`, `updated`; default variant = first of `holofoil, normal, reverse-holofoil` present, else first key.
  - Errors: network/5xx → throw `TcgdexError` with `offline: boolean`.

- [ ] **Step 1: Failing tests:** with fixture, `priceFor(card,'normal').usd === 0.26`, `priceFor(card,'reverse-holofoil').usd === 0.42`, `source === 'TCGplayer'`; card with `pricing: null` → `null`; variant with `marketPrice:null, midPrice:1.5` → `1.5`. With `fetch` mocked: `getCard` maps fixture to `CardInfo` (`set.official === 189`); `fetch` rejecting → `TcgdexError` with `offline:true`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: tcgdex client and usd pricing`.

### Task 4: Centering, grade ceiling, verdict, totals

**Files:**
- Create: `src/lib/centering.js`, `src/lib/verdict.js`, `src/lib/totals.js`
- Test: `tests/centering.test.js`, `tests/verdict.test.js`, `tests/totals.test.js`

**Interfaces:**
- Produces:
  - `type Edges = {left, right, top, bottom}` (px, image coordinates).
  - `centeringRatios(outer: Edges, inner: Edges) -> {lr: [number, number], tb: [number, number]}` — percentages rounded to integer summing to 100, larger-or-left first as `[left%, right%]` / `[top%, bottom%]`.
  - `psaCeiling(front: Ratios, back?: Ratios) -> number` — Global Constraints thresholds on `max` of each pair.
  - `applyWear(grade: number, wear: 'clean'|'minor'|'visible') -> number`.
  - `gradingVerdict({raw: number|null, ceiling: number, psa10Price: number|null, fee: number}) -> {worth: boolean|null, text: string}`:
    - `ceiling < 9` → `{worth:false, text:'Centering caps this at PSA {c}. Probably not worth grading.'}`
    - `psa10Price` set and `ceiling === 10`: gain = psa10Price − (raw ?? 0) − fee; gain > 0 → `{worth:true, text:'Could gain ~${gain} if it gets a 10.'}`, else `{worth:false, text:'A 10 sells for less than raw + fee.'}`
    - `psa10Price` set and `ceiling === 9` → `{worth:false, text:'Centering caps this at PSA 9, so the PSA 10 price doesn't apply.'}`
    - no `psa10Price`: `raw !== null && raw < fee` → `{worth:false, text:'Raw value is below the ${fee} grading fee. Check graded prices first.'}`; else `{worth:null, text:'Check graded prices to decide.'}`
    - Every text is followed in UI by "Rule of thumb, not a guarantee."
  - `portfolioTotals(items: PortfolioItem[], prices: Map<string, number|null>) -> {total: number, unpriced: number, cards: number}` — key `${cardId}|${variant}`, value × qty; `cards` = sum of qty.

- [ ] **Step 1: Failing tests:** outer `{0,100,0,140}` inner `{5,95,8,132}` → lr `[50,50]`, tb `[50,50]`; inner `{4,94,8,132}` (left gap 4, right gap 6) → lr `[40,60]`. `psaCeiling({lr:[55,45],tb:[50,50]})` → 10; `[56,44]` → 9; `[61,39]` → 8; `[72,28]` → 6; `[91,9]` → 2; back `[80,20]` with front 10 → 9. `applyWear(10,'minor')` → 9; `applyWear(1,'visible')` → 1. Each verdict branch above with its exact text. `portfolioTotals` with one priced (0.42 × 2), one unpriced → `{total:0.84, unpriced:1, cards:3}`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: centering, grade ceiling, verdict, totals`.

### Task 5: Portfolio store (IndexedDB), import/export, backup reminder

**Files:**
- Create: `src/lib/store.js`
- Test: `tests/store.test.js` (uses `fake-indexeddb/auto`)

**Interfaces:**
- Produces:
  - `type PortfolioItem = {cardId, variant, qty, name, setName, number, thumb, addedAt, notes?, centering?: {front: Ratios, back?: Ratios, wear, ceiling, thumb}, psa10Price?: number}`
  - `listItems() -> Promise<PortfolioItem[]>`; `addItem(card: CardInfo, variant: string) -> Promise<PortfolioItem>` (increments qty if `cardId|variant` exists); `updateItem(key, patch)`; `removeItem(key)`.
  - `getSettings() -> {fee: 25, lastExportAt: string|null}`; `setSettings(patch)`.
  - `exportJSON() -> string` — `{app:'card-vault', version:1, exportedAt, items, settings}`; sets `lastExportAt`.
  - `importJSON(text) -> Promise<{imported: number}>` — throws `ImportError` (and changes nothing) if not valid JSON, `app !== 'card-vault'`, or `version !== 1`; replaces items on success.
  - `needsBackupReminder(now = new Date()) -> boolean` — items ≥1 and (`lastExportAt` null or >7 days).
  - Price cache: `getCachedCard(id)`, `putCachedCard(card)` — valid while `fetchedAt` is same local calendar day.

- [ ] **Step 1: Failing tests:** add same card+variant twice → one item qty 2; different variant → two items; export→import round-trip restores items; `importJSON('{"app":"other"}')` throws and existing items unchanged; `importJSON('not json')` throws; `needsBackupReminder` true with 1 item and no export, false right after export, true 15 days later; cached card from yesterday → `getCachedCard` returns null.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with `idb-keyval` (stores: `items`, `settings`, `cards`). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: portfolio store`.

### Task 6: Search and card detail views

**Files:**
- Create: `src/views/search.js`, `src/views/card.js`, `src/ui/price.js`
- Test: manual in mobile preview (390×844)

**Interfaces:**
- Consumes: `searchCards`, `getCard`, `priceFor`, `priceVariants`, `addItem`, `getCachedCard/putCachedCard`, `gradingVerdict`, `psaCeiling`, `applyWear`.
- Produces: `priceLabel(p: ReturnType<priceFor>) -> string` → `"$0.42 · TCGplayer · Dec 7"` or `"No price"`.

- [ ] **Step 1:** Search view: input (autofocus, prefilled from `params.q`), results as image grid (thumb, name, set, number). Tap → `#/card/:id`.
- [ ] **Step 2:** Card view: large image, name, set · number, rarity; variant segmented control from `priceVariants`; `priceLabel`; buttons **Add to portfolio** (toast "Added · qty N"), **Check centering** → `#/center/:id`; "Worth grading?" panel showing ceiling (if measured), wear select, PSA 10 price input, fee from settings, verdict text + "Rule of thumb, not a guarantee."; links: PriceCharting `https://www.pricecharting.com/search-products?q=<name> <number>&type=prices` and eBay sold `https://www.ebay.com/sch/i.html?_nkw=<name> <number> PSA 10&LH_Sold=1&LH_Complete=1`, `target="_blank" rel="noopener"`.
- [ ] **Step 3:** Offline/error: show "Couldn't reach card database. Retry" button; never blank screen.
- [ ] **Step 4:** Verify in preview: search "furret 136", open it, switch variant (price changes 0.26 ↔ 0.42), add twice (qty 2).
- [ ] **Step 5:** Commit `feat: search and card views`.

### Task 7: Scan view (camera + OCR + confirm)

**Files:**
- Create: `src/lib/ocr.js`, `src/views/scan.js`

**Interfaces:**
- Consumes: `parseCollectorNumber`, `parseName`, `rankCandidates`, `findByNumber`.
- Produces: `recognizeCard(canvas: HTMLCanvasElement) -> Promise<{number, total, name, rawText}>` — crops bottom 12% and top 12% of the frame, upscales 2×, grayscale + contrast, runs one lazily-created Tesseract worker (`eng`), number strip with whitelist `0-9A-Za-z/`. Exposed `captureFrame(video) -> HTMLCanvasElement` cropped to the overlay rectangle (aspect 63:88).

- [ ] **Step 1:** Scan view: `<video playsinline muted autoplay>` with `facingMode: environment`, card-shaped overlay, big **Scan** button, "Type it instead" link → `#/search`. Permission denied/no camera → message + search link.
- [ ] **Step 2:** On Scan: freeze frame, show spinner "Reading card…", run `recognizeCard`, `findByNumber`, `rankCandidates`. Show captured photo beside top match image, a horizontal strip of other candidates, and buttons **This is it** (→ `#/card/:id`) / **Search instead** (→ `#/search?q=<name> <number>`). Zero candidates → straight to search prefilled.
- [ ] **Step 3:** Keep the captured frame (downscaled to 1200px) in memory (`window.__lastCapture`, not stored) so centering can reuse it.
- [ ] **Step 4:** Verify in desktop preview using a fake camera / an uploaded image path (add hidden `<input type=file accept=image/* capture=environment>` fallback, also useful on iOS); scanning a photo of a modern card resolves the right card.
- [ ] **Step 5:** Commit `feat: camera scan with ocr`.

### Task 8: Centering view

**Files:**
- Create: `src/views/center.js`

**Interfaces:**
- Consumes: `centeringRatios`, `psaCeiling`, `updateItem`, `addItem`, `window.__lastCapture`.

- [ ] **Step 1:** Source: reuse last capture, or "Take photo" (file input with `capture=environment`). Front/back toggle.
- [ ] **Step 2:** Canvas showing photo; 8 draggable lines (outer + inner per side), touch-drag with ≥44px hit areas, pinch-zoom/pan, start positions at 3% (outer) and 8% (inner) insets. Optional: auto-place outer edges via simple gradient-projection edge detection; manual always works.
- [ ] **Step 3:** Live readout: `L/R 55/45 · T/B 52/48 · Max PSA 10`. **Save** stores `centering` (ratios, wear default clean, ceiling, 200px thumb) on the portfolio item, adding the card first if not owned; returns to card view.
- [ ] **Step 4:** Verify in preview: drag lines; readout updates; saved ceiling appears on card view verdict.
- [ ] **Step 5:** Commit `feat: centering tool`.

### Task 9: Portfolio view

**Files:**
- Create: `src/views/portfolio.js`

**Interfaces:**
- Consumes: `listItems`, `getCard`, cache fns, `priceFor`, `portfolioTotals`, `exportJSON`, `importJSON`, `needsBackupReminder`, `updateItem`, `removeItem`, settings.

- [ ] **Step 1:** Header: total in large type, `N cards`, `prices as of <time>`, `"3 cards unpriced"` if any. Rows: thumb, name, set · number · variant, qty stepper, line value, centering badge (`PSA ≤9`). Sort: value (default) / recent / set; filter input.
- [ ] **Step 2:** On open: render from cache immediately, refresh stale cards with max 5 concurrent `getCard`, update rows/total as they land; failures keep last price and show "offline" note.
- [ ] **Step 3:** Settings sheet: grading fee, **Export backup** (downloads `card-vault-YYYY-MM-DD.json`; on iOS uses `navigator.share` with a File if available), **Import** (file input; confirm before replace; show `ImportError` message). Backup banner when `needsBackupReminder()`.
- [ ] **Step 4:** Verify in preview with ~10 added cards: total equals sum, unpriced count shows, export/import round-trip.
- [ ] **Step 5:** Commit `feat: portfolio view`.

### Task 10: Polish, deploy, phone check

- [ ] **Step 1:** Mobile pass at 390×844: thumb-reachable controls, safe-area insets, dark-friendly neutral palette, card images as the visual focus; `apple-mobile-web-app-capable`, icons.
- [ ] **Step 2:** `npx vitest run` all PASS; `npm run build` clean.
- [ ] **Step 3:** Create GitHub repo `card-vault` (owner's account, with their OK), push, enable Pages (Actions source). Confirm the HTTPS URL loads and camera prompt appears.
- [ ] **Step 4:** Commit `chore: polish and deploy`; share URL.
