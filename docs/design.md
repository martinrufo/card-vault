# Card Vault — design (v1; updated for v2)

> **v2 note:** the app now also matches cards by their picture, offers continuous and slab scanning, and shows PokeInvest graded prices, sealed products and price history charts. The v2 plans are in `docs/superpowers/plans/2026-12-07-v2-scanning.md` and `2026-12-07-v2-prices.md`.

A free, personal, phone-browser web app for Pokémon cards: scan a card to see its price, check its centering to decide whether it's worth grading, and keep a portfolio with a running total value. A free alternative to Collectr for one person's collection.

## Why

The owner wants to:
1. **Quickly check what a card is worth** — point the phone at it, get a price in seconds.
2. **Decide whether a card is worth grading** — measure centering, compare raw value against graded value.
3. **Know how much value they have on hand** — a portfolio with a total.

Success: flipping through a stack, each card is identified and priced in a few seconds, and the portfolio total is something they trust enough to act on.

## Goals
- Scan by camera → identify card → show market price.
- Manual search fallback (name and/or number) always one tap away.
- Centering tool producing left/right and top/bottom ratios on a photo of the card, with a PSA-style grade ceiling from centering.
- "Worth grading?" view: raw price, centering result, PokeInvest graded sold prices (optional free key), plus PriceCharting/eBay links.
- Portfolio: add cards (with quantity, variant, condition note), see per-card and total value, prices refreshed on open.
- Free to run: no paid APIs, no account, no backend.
- Works well on a phone in the browser; installable to home screen.

## Non-goals
- Real grading of surface/corners/edges (a phone photo can't do it reliably). The app shows a centering-based ceiling plus a self-check of condition, clearly labeled as an estimate.
- Multi-device sync, accounts, sharing.
- Japanese / non-English cards (TCGdex has some data; out of scope for v1 scanning).
- Buying/selling and price alerts.

## Anti-goals (failure even if it works)
- Prices presented with false precision or without the source/date — the total must be trustworthy.
- A scan that confidently picks the wrong card without letting the user see and correct it.
- Anything that costs money per use or requires signing up somewhere.
- Losing the portfolio (data must survive reloads; export/import as a safety net).

## Constraints
- Camera (`getUserMedia`) requires HTTPS → must be hosted, not opened as a file.
- Card data and prices: **TCGdex** (`https://api.tcgdex.net/v2/en/...`), free, no key, CORS `*`, prices include TCGplayer (USD, market/low/mid per variant: normal, holofoil, reverse-holofoil) and Cardmarket (EUR, avg/trend/low, avg7/avg30), updated daily. Verified working 2026-12-07. The pokemontcg.io API was returning 502 and is not used.
- Graded (PSA/CGC/BGS) sold prices: **PokeInvest** (`https://www.pokeinvest.io`), using the owner's optional free API key; cached on the phone for 7 days and counted against the monthly cap. The owner's own typed values win. PriceCharting/eBay links remain for checking.
- Data stored on the phone (IndexedDB) only.

## Approaches considered
- **A. Read the card number on-device (chosen).** OCR in the browser reads the collector number ("136/189") and name, then looks the card up on TCGdex. Free, no keys. Weaker with glare, sleeves, old cards with odd layouts. Manual search covers misses.
- B. AI vision recognition (send photo to a vision model). Far more robust but costs per scan and needs an API key — breaks "free".
- C. Search only, camera only for centering. Most reliable but slow for stacks.

The owner picked A.

## How it works

### Scan → identify
1. Live camera view with a card-shaped frame overlay. One-card mode taps to capture; continuous mode scans automatically when a card is held still and waits until it leaves; slab mode reads a graded label. The picture fingerprint is matched against a build-time index, with the number as confirmation.
2. Crop to the frame. OCR the bottom strip for the collector number pattern `NNN/NNN` (also promo-style like `SWSH123`, `SV045`, `TG12/TG30`), and the top strip for the name.
3. Lookup: query TCGdex by `localId` (number); filter candidates whose set's official card count matches the denominator (e.g. `/189`); if a name was read, fuzzy-match it. 
4. Show the best match **with its card image** next to the captured photo, plus other candidates in a strip, so the user confirms or taps the right one. Never silently add.
5. If OCR finds nothing usable: open manual search prefilled with whatever was read.

### Card detail
- Card image, name, set, number, rarity.
- Variant picker (normal / holo / reverse holo — from TCGdex variants) since price differs by variant.
- Price: TCGplayer market price (USD) for the selected variant. Always show source and "updated" date. If TCGplayer has no market price, fall back to TCGplayer mid; if none, the card is **unpriced**.
- Buttons: **Add to Vault**, **Check centering**, and a **Find on PokeInvest** fallback; graded prices appear as Raw / PSA 9 / PSA 10 chips (PokeInvest when a key is set, else the owner's values).
- Price history chart for the selected version (1W / 1M / 3M / 1Y / All) from the daily data files, with a sources cross-check (PokeInvest sold, Cardmarket) when available.

### Centering
- Take or reuse a photo of the card, straight on.
- Four draggable guide pairs: outer card edges and inner art/border edges on each side. Pinch-zoom to place precisely.
- Auto-suggest the outer edges from edge detection if feasible; user adjusts. (Builder's call how far to go with auto-detect; manual must always work.)
- Output: L/R and T/B ratios (e.g. 55/45, 60/40), and the best PSA grade those ratios allow on the front (PSA front thresholds: 10 ≤ 55/45, 9 ≤ 60/40, 8 ≤ 65/35, 7 ≤ 70/30, 6 ≤ 80/20…). Optional back-of-card measurement (PSA 10 back ≤ 75/25).
- Result saved on the card if it's in the portfolio: ratios + a small thumbnail only, not full photos, to keep storage and exports small *(builder's call)*.

### Worth grading?
On the card detail after centering:
- Raw price, centering ceiling, and a short condition self-check (corners, edges, surface: clean / minor / visible wear) that can lower the estimate.
- Graded sold prices for this card: PokeInvest medians and sale counts for each grade, plus PriceCharting and eBay sold-listings links (e.g. "<name> <number> PSA 10"), opened in a new tab.
- Optional field to type in a graded price the owner found (e.g. PSA 10 sold price); stored on the card.
- Condition self-check lowers the centering ceiling: minor wear −1 grade, visible wear −2 *(builder's call, adjustable)*.
- A simple verdict line based on raw price, adjusted ceiling, typed graded price (if any) and the fee — e.g. "Centering allows a 10; raw is $4 — grading likely not worth the fee" — with the grading-fee threshold as a setting (default ~$25). Wording should make clear it's a rule of thumb.

### Portfolio
- List of owned cards: thumbnail, name, set/number, variant, qty, current price, line value, centering badge if measured. Graded slabs count at their graded price; sealed products are priced from the sealed catalog.
- Header: total value, card count, "prices as of" time. Unpriced cards are excluded from the total and called out ("3 cards unpriced"), never counted as $0.
- Sort by value / recently added / set; search within.
- Prices refresh from TCGdex when the portfolio opens (cached for the day); graded entries refresh at most weekly.
- Edit qty/variant/notes, delete.
- Export / import JSON (backup since data lives only on the phone).

### Platform
- Static single-page web app, mobile-first, installable PWA (manifest + service worker for the app shell).
- Hosted free on GitHub Pages (HTTPS, works on phone).
- Currency: **USD only** (TCGplayer), per the owner. No EUR mode.

## Calls made without the owner (check these)
- Owner has **~100 cards** today, scanned one at a time. Sized for up to a few hundred: refresh all prices on open, throttled (~5 concurrent requests), cached for the day; plain list, no virtualization. Revisit if the collection reaches thousands.
- Owner uses an **iPhone** (any browser; all iOS browsers run on Safari's WebKit engine, so test against iOS Safari). Should also work on Android Chrome. Scanning works in a normal browser tab (don't rely on home-screen install for camera). Because iOS can clear site data after 7 days of non-use, show a "back up your portfolio" reminder after changes if no export in 7 days, and request persistent storage where supported.
- Unpriced cards excluded from total with a visible count.

## Left to the builder
- Framework and build tooling (keep it light; plain JS/Vite or similar is fine).
- OCR library (e.g. Tesseract.js) and image preprocessing to improve reads.
- Exact matching heuristics and candidate ranking.
- How much automatic edge detection to attempt for centering.
- Visual design: clean, fast, thumb-friendly; card images do the decorating.
- Caching strategy for TCGdex responses.
