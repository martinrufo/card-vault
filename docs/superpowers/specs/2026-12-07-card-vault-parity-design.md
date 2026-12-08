# Card Vault v2: parity with Collectr, TCGplayer, DittoDex, Dragon Shield, Pokellector

Builds on the shipped v1 (`docs/design.md`). Same product: a free, personal, phone-browser app for one person's Pokémon collection, hosted on GitHub Pages at https://martinrufo.github.io/card-vault/.

## Intent and why

The owner wants the app to stand next to the commercial collector apps, in this order of priority, which they set:

1. **Scanning** is always first. Point the phone at card after card and have each one identified, priced and added without fuss: the TCGplayer-style continuous scan, the DittoDex-style picture recognition that handles full-arts and holos, and graded slabs.
2. **Price lookup for any product**: raw singles, **sealed product** (booster boxes, ETBs, collections) and **graded** cards (PSA 9/10 and other grades).
3. **A Spotify level of design care.** Today the app looks generated: a default dark theme, text tabs, form-like screens. It should feel like a deliberately designed media app.
4. The rest of the parity features that fit a free, phone-only app.

Success: scanning a stack of ~100 cards is quick and mostly hands-free; any card, slab or sealed item the owner owns can be priced; the app looks and feels like a product, not a prototype.

## Research summary (Dec 2026)

Table stakes across the five apps: camera scan, raw market prices, lists/folders, variant/condition tracking, total value, sharing. Differentiators worth taking: continuous bulk scan (TCGplayer), picture-based recognition and slab scanning (DittoDex), graded prices across companies (Collectr, DittoDex), sealed tracking (Collectr, DittoDex), portfolio value chart and gain/loss vs. cost (Collectr), set-completion checklists and wishlists (Pokellector, DittoDex). Card Vault's own differentiator to keep: the free centering tool (only DittoDex has one, paid).

## Goals

### 1. Scanning
- **Picture matching.** Identify a card by comparing the photo against a precomputed fingerprint of every English card image. The printed number (current OCR) becomes a confirming signal, not the only one. This must fix full-art and textured cards, which v1 cannot read.
- **Continuous mode.** The camera watches; when a card is held steady in the frame and recognized with confidence, it is added with no tap. A tray at the bottom shows what was scanned with a running total and a **Review** button. Each recognition shows briefly with "Not it? Change". Low-confidence results pause and ask instead of adding.
- **Three modes** on the scan screen: **One card** (today's flow: scan, confirm, open card page), **Continuous**, **Slab**.
- **Slab mode.** Read a graded slab's label (grading company, grade, card name/number, and the cert number where readable), match it to the card, and add it as a graded item.
- **Speed.** After the one-time engine download, a recognition should take about 1–2 seconds on a recent iPhone.

### 2. Price lookup
- **Raw singles:** TCGplayer market price per variant (as today), labeled Raw.
- **Sealed product:** search and price booster boxes, ETBs, bundles, collections, tins; add them to the Vault with quantity.
- **Graded:** PSA 9 and PSA 10 shown beside the raw price on the card page and used by "Worth grading?". Filled automatically from **PokeInvest** using the owner's free key (see Constraints); other grades and companies (CGC, BGS…) are available from the same call and shown on the card page. Prices the owner types in still work and win over the automatic ones; links out to eBay sold and PriceCharting stay. An empty graded chip invites entry; it never shows a made-up number.
- **Price cross-check (owner's request: don't rely on one source).** The raw price shown first stays TCGplayer market. Beside it, the card page compares two independent references when available: the **PokeInvest ungraded sold median** (real completed sales, with sale count) and **Cardmarket trend** (European market, from TCGdex, converted EUR→USD with the day's ECB rate). When they disagree with TCGplayer by more than both 30% and $2, the price shows a "Sources disagree" marker that opens the three figures with their dates and sale counts. Totals keep using TCGplayer; the check informs, it doesn't silently swap numbers. Sealed products are checked against PokeInvest where it lists them.
- **Price history:** a chart per card and sealed item (1W, 1M, 3M, 1Y, All), built from daily saved prices.

### 3. Design (direction A, "art-led dark", chosen from mockups)
- Near-black background. On the card page, the top of the screen takes its color from the card art (like album art in Spotify), fading to black; the card image sits over it with a soft shadow.
- Bold, tight display type for names and prices; tabular numbers everywhere a price appears.
- One primary action per screen, as a round accent button (add) or a pill; everything else quiet.
- Raw / PSA 9 / PSA 10 as three chips side by side under the price.
- Icon tab bar: **Scan · Search · Vault**. "Portfolio" is renamed **Vault**.
- Scan screen: full-bleed camera, corner brackets instead of a white box (they turn green on a match), a status pill ("Hold steady…", "Furret · added"), the mode switch, the scan tray.
- Vault: total on top with a value chart and range selector, filter chips **All / Cards / Sealed / Graded**, rows with thumbnail, price and change.
- Motion and feedback: considered transitions between screens, haptic-like visual feedback on a recognition, skeleton loading states instead of "Loading…". Fix v1 rough edges (e.g. the camera-blocked message overlapping the frame).
- The mockups live in `.superpowers/brainstorm/` (`visual-direction.html`, `a-scan-vault-v2.html`) as the reference.

### 4. Other parity features
- **Vault value over time** chart (from daily snapshots of the owner's own holdings, computed on the phone).
- **Cost basis and gain/loss**: optional purchase price per entry; Vault shows gain/loss when entered.
- **Wishlist**: save cards or sealed items you want, with their prices.
- **Set checklists**: per set, owned vs. missing, completion %, with the variant (normal/reverse/holo) counted.
- **Graded items** as first-class Vault entries (company + grade), separate from raw copies of the same card.
- **Condition** per raw entry: Near Mint (default), Lightly Played, Moderately Played, Heavily Played, Damaged. Copies in different conditions are separate entries, like versions. The free price data is TCGplayer's market price, which is for Near Mint, so the price is labeled "NM price" on entries below NM; no made-up condition discount. (Added 2026-12-07 at the owner's request.)
- **Folders**: the owner names folders ("Binder 1", "For trade", "Sealed shelf"); each Vault entry can sit in one folder, and the Vault filters by folder alongside the All / Cards / Sealed / Graded chips. Folders travel in backups. (Added 2026-12-07.)
- **Top movers**: on the Vault, the owner's cards that rose or fell most over the last 7 days (by price and by percent), from the same daily price history as the charts. Needs Plan 2's price history. (Added 2026-12-07.)
- **Browse by set**: open any set (from search or a card page) to see all its cards in number order, with prices, and add from there. Shares its screen with the set checklist, which adds owned/missing marks. (Added 2026-12-07.)
- Keep: centering tool, "Worth grading?", backups, Home Screen install, offline use of what's cached.

## Non-goals
- Accounts, cloud sync, friends/social feed, price alerts by notification, sharing (the owner set it aside 2026-12-07). They need a server; the app stays serverless.
- Buying/selling or trade analyzers.
- Japanese and other non-English cards (TCGdex has some data; revisit later).
- Other games (Magic, etc.).
- Cardmarket (EUR) prices and other currencies; USD only, as before.

## Anti-goals
- Continuous mode silently adding wrong cards. A wrong add must be visible right away and undoable in one tap; unsure matches must ask.
- Prices without source and date, or graded prices presented as more certain than they are (show each graded figure with its source, sale count and date, and whether it is the owner's own entry).
- Anything that costs money. The only sign-up is the free PokeInvest key, which the owner accepted; the app works fully without it.
- A redesign that slows scanning down or hides the price.
- Losing data: everything stays on the phone with backups, as today.

## Constraints
- Hosting: GitHub Pages, static only. Repo `martinrufo/card-vault`, deployed by GitHub Actions on push to `main`.
- Card catalog and raw prices: TCGdex (CORS open, no key). Each TCGdex card's `pricing.tcgplayer[variant].productId` is the TCGplayer product id.
- Sealed and daily TCGplayer prices: **tcgcsv.com** (free daily mirror of TCGplayer's catalog and prices; Pokémon is category 3; endpoints `/tcgplayer/3/groups`, `/tcgplayer/3/{groupId}/products`, `/tcgplayer/3/{groupId}/prices`). It sends **no CORS headers**, so the phone cannot read it directly. Sealed products are the products with no `Number` in `extendedData` (41 of 249 products in SV 151, e.g. "151 Booster Bundle", market $161.09). Product images are on `tcgplayer-cdn.tcgplayer.com`.
- Graded prices: **PokeInvest** (`https://www.pokeinvest.io`; docs at `/llms.txt`, `/openapi.json`). Free key by email, no card, issued instantly (`POST /data-api/free`), **1,000 calls a month** on every endpoint. `GET /api/prices/<card>` returns every grader and grade in one call (PSA, CGC, BGS, TAG, ACE, SGC, half grades), each as the median of completed sales (eBay, TCGplayer, Goldin and others) with low/high, sale count and window; grades with no sales are left out. A card can be looked up by **TCGplayer product id** (which TCGdex gives us) or pokemontcg.io id. Keyless `/api/search?q=` exists (verified: returns ids, ungraded and PSA 10). Browser requests verified: preflight 200, `Access-Control-Allow-Origin: *`, `X-API-Key` header allowed. Terms require showing "Prices by PokeInvest" linking to pokeinvest.io wherever its data appears, and forbid redistributing the data (so it is never copied into the public site's data files). Its stance on caching is not stated; caching on the owner's phone only.
- Cross-check references: Cardmarket prices are already in TCGdex card data (`pricing.cardmarket.trend`, `avg30`, plus `-holo` variants; EUR). EUR→USD rate: **Frankfurter** (`https://api.frankfurter.dev/v1/latest?from=EUR&to=USD`, free, no key, ECB daily rates, `Access-Control-Allow-Origin: *`, verified 2026-12-07: 1.0865). The daily TCGplayer copy (tcgcsv) is the same source as TCGdex's TCGplayer figures, so it is not an independent check.
- The key belongs to the owner, is pasted into Settings, stays on the phone (never in the repo or the public site). Without a key, graded prices fall back to the owner's own entries.
- Phone: iPhone, Safari or Home Screen app; camera needs HTTPS (already true).
- Existing stack: Vite + vanilla JS, hash router, IndexedDB via idb-keyval, Tesseract.js (self-hosted), jscanify + OpenCV.js (self-hosted), Vitest. 100 tests today.

## Approaches (decided with the owner)

**Data pipeline.** Chosen: a **scheduled GitHub Action** that runs daily, reads tcgcsv, and publishes compact static files with the site (same origin, so the phone can read them): the sealed catalog with prices, a daily price snapshot for cards and sealed, and the card fingerprint index. Price history comes from keeping the daily snapshots. Rejected: staying on TCGdex alone (no sealed, no history); a server or proxy (costs money/maintenance).

**Scanning.** Chosen: **A, picture matching plus continuous mode, with slab mode.** Rejected for now: B, an on-device recognition model (30–80 MB download, slow on older iPhones; revisit if A's accuracy falls short); C, OCR-only with continuous mode (full-arts keep failing).

**Graded prices.** Chosen: **PokeInvest with the owner's free key** (owner asked for a free source with a reasonable cap). Compared Dec 2026: Pokemon Price Tracker (100 credits/day, 2 per graded card; its preflight returns 401, so it likely fails from a browser), pokemon-api.com via RapidAPI (100/day, overage billing, CORS works; runner-up), CardTrack (PSA 10 only, no CORS), PokéWallet (no graded data), CardVolume (keyless and unlimited but ~65 cards). Rejected: paid data (PriceCharting, Scrydex), scraping.

**Design.** Chosen: **A, art-led dark (Spotify-like)**. Rejected: B, light finance ledger; C, warm collector showcase.

## Decided details
- Raw price is always the first price shown on a card (owner's rule). The owner's own value only fills in when there is no raw price.
- Scanning work comes before price work, which comes before the redesign of other screens; but new scan and price screens are built in direction A from the start, not restyled later.
- Continuous-mode adds go straight into the Vault (the owner agreed); Review lists the session's adds for checking and undo.
- **When a recognized card has more than one priced version** (normal / reverse holo / holo, etc.), continuous mode **pauses and asks** which one (owner's choice), with the versions and their prices as big tap targets. Cards with a single priced version are added without a tap.
- **Test photos:** the owner will take ~40 photos of their own cards on their iPhone (full-arts, holos, reverse holos, some sleeved, held as they'd scan them). Picture matching is developed against synthetic photos first; the auto-add confidence threshold is set from the owner's photos. Until those exist, continuous mode asks for a one-tap confirmation on every card instead of adding by itself.
- **Keeping the Vault past Safari's 7-day rule:** the Home Screen app (exempt from the rule, with its own storage) plus regular backups to iCloud Drive, as already built. Automatic sync to the owner's own account (e.g. a private GitHub Gist) was offered and is not part of this design.
- USD only.

## Calls made while writing this up (owner can override)
- **Price history is backfilled.** tcgcsv publishes daily archives back to 2024-02-08 (`https://tcgcsv.com/archive/tcgplayer/prices-YYYY-MM-DD.ppmd.7z`, ~2–4 MB each, all games). A one-time job extracts Pokémon prices from them at weekly points for the past, then the daily Action adds one point per day. So 1Y and All ranges are filled from day one. Keep the stored history within GitHub's free limits (e.g. weekly points older than 90 days).
- **Graded lookups stay within 1,000 calls a month:** on demand when a card page opens (cached on the phone for 7 days), and graded Vault entries refreshed at most weekly. ~150 cards a week is ~650 calls a month. The app counts calls used this month and stops automatic refreshes near the cap, keeping on-demand lookups.
- Card-to-PokeInvest matching uses the TCGplayer product id from TCGdex; a miss falls back to keyless search by name and number, confirmed by the owner once and remembered.
- **Graded Vault entries** count in the Vault total at their graded price (the owner's entry if set, else PokeInvest), each with its own "as of" date; with no graded price they show "No price" rather than falling back to the raw price.

## Left to the builder
- The fingerprint method (e.g. perceptual hash of the art area, color layout, or a small embedding), its size, and how it combines with the OCR'd number and the existing image-correlation tie-breaker. Requirement: the index downloads once (target ≤ 5 MB compressed), works offline after, and is measured against a test set of real phone photos that includes full-arts, holos, reverse holos and sleeved cards, with the confidence threshold for auto-add set from that measurement.
- How the daily Action stores history (e.g. a data branch or committed snapshot files) and how much history to keep, within GitHub's free limits.
- Steadiness/frame detection for continuous mode and the confidence thresholds.
- Slab label reading details per grading company (PSA first; CGC/BGS if feasible).
- The palette, type scale and motion specifics within direction A; whether to use a web font (must be free and self-hosted).
- Data model changes for graded, sealed, wishlist and cost basis, with migration of existing Vault entries and backup files (backups from v1 must still import).
