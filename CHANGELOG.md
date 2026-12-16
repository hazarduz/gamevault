# Changelog

Each version's section becomes its GitHub Release notes. Settings → Updates
shows every section between the version you're running and the latest.

## [2.2.1] - 2026-12-16

- **Fixed SteamGridDB "Game not found" behind HTTPS reverse proxies**:
  SteamGridDB's HTTP `404` ("Game not found") is now handled cleanly as an
  empty result (`200 []`) instead of returning HTTP `502 Bad Gateway` (which
  reverse proxies intercepted and replaced with an HTML error page, causing
  `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`).
- **Improved SteamGridDB cover picker UX**: Added automatic fallback from Steam
  App ID lookup to title search (both in single-game search and bulk "Find
  art"), auto-search on modal open, an always-available title search input even
  for Steam-linked games, defensive JSON parsing, and clear inline "No
  SteamGridDB cover art found" / error notices directly inside the modal.

## [2.2.0] - 2026-12-16

- **Full-width high-resolution & ultrawide layout**: Removed the fixed
  `1680px` centered main wrapper (`AppMain`) and narrow `max-w-*` page caps so
  Collection, Wishlist, Play List, Discover, Indie Gems, Release Calendar,
  Achievements, Settings, and Game Detail pages anchor cleanly next to the
  sidebar and fill 1440p, ultrawide, and 4K displays without dead side margins.
- **Responsive wide-screen grids**:
  - Tuned cover grids (`.gv-grid-large`, `.gv-grid-small`) and added 1920px+ /
    2560px+ horizontal padding breakpoints plus a wider desktop search box.
  - Upgraded **Discover** and **Indie Gems** cards to cleaner proportions
    (`350px` min width) with `Wishlist` and `+ Collection` neatly side-by-side
    on a single row.
  - Reorganized **Settings → Site Admin** into balanced 2-column card rows on
    `xl+` screens and removed the centered `max-w-6xl` wrapper across all
    Settings tabs.
  - Upgraded **Release Calendar**, **Achievements**, and **Game Detail**
    trophy/achievement lists and metadata fields into responsive multi-column
    grids on wide monitors.

## [2.1.1] - 2026-12-16

- **Fixed IGDB `401 Authorization Failure` on Discover, Indie Gems & Release
  Calendar**: Keyed the in-memory Twitch App Access Token cache to the active
  Client ID & Secret, cleared it immediately whenever Twitch credentials are
  saved in Settings, deduplicated concurrent token requests (preventing
  parallel loads from burning through Twitch's 25-token limit), added automatic
  token refresh + retry on `401` (and brief retry on `429`), switched Twitch
  OAuth token exchange to a `no-store` form-encoded POST body, and sanitized
  stray whitespace/quotes from credentials.
- **IGDB connection diagnostic in Settings**: Added a **Test connection** button
  under **Settings → Site Admin → IGDB Metadata** (`POST /api/igdb/test`) that
  tests a fresh Twitch token + live IGDB query and clearly displays whether
  Client ID and Secret are loaded from Settings or `.env`.

## [2.1.0] - 2026-12-16

- **Bulk media type editing on the home page**: Added a one-click `Digital |
  Physical` switcher to the multi-select bar (backed by `POST
  /api/games/bulk-format`) so you can convert selected games between Digital
  and Physical in bulk. Switching to Digital clears physical-only condition and
  market price fields; switching to Physical preserves existing conditions
  (defaulting blank ones to "Complete in box") while keeping PC titles Digital.
- **PSN games default to Digital**: Newly synced PlayStation Network titles
  pulled in automatically by background sync or Sync & Import New now default
  to `Digital` instead of `Physical`, and the manual PSN scan/import table in
  Settings also defaults new titles to `Digital` (still editable per game).

## [2.0.2] - 2026-12-16

- **Full hidden Steam achievement descriptions**: Added Steam's
  `IPlayerService/GetGameAchievements/v1` endpoint alongside `GetSchemaForGame`
  so locked hidden Steam achievements include their real descriptions, icons,
  and unlock rates (which Steam's schema API omits for hidden entries).
- **Automatic backfill on sync & reveal**: Quick Delta Sync now automatically
  refreshes previously synced Steam games that have hidden achievements missing
  descriptions, and clicking to reveal a hidden Steam achievement with a missing
  description on a game page fetches its details automatically in the
  background. Also hardened PSN trophy detail extraction and whitespace
  handling.
- **Hidden trophy & achievement spoiler UX**: Upgraded both PlayStation
  Trophies and Steam Achievements sections with a section-level "Reveal hidden
  (N)" / "Hide spoilers" toggle, spoiler-blurred icons with an eye-off overlay
  until revealed, full untruncated descriptions (removing the 2-line clamp), a
  subtle amber `Hidden` badge with an inline `Hide` button on revealed items,
  and stable reveal state across live sync refreshes.

## [2.0.1] - 2026-12-16

- **Mobile game detail redesign**: Replaced the full-width cover poster and
  stacked management buttons above the fold with a compact side-by-side mobile
  hero (cover art + title, platform, badges, and playtime immediately visible),
  a collapsible "Art & match" panel for cover uploads / SteamGridDB / IGDB
  re-matching, and moved the Remove button cleanly to the bottom on mobile.
  Also improved mobile wrapping for section headers, embedded the `£` prefix
  inside price inputs, switched detail selects to a clean single column on
  phones, and allowed 2-line descriptions on trophy and achievement rows.
- **Collection toolbar & viewport-safe popovers**: Reworked the mobile
  collection toolbar into balanced rows (full-width search, Filters + Sort,
  View switcher + Sync), added dynamic viewport-edge clamping to the Filters
  and Sync popovers so they never clip off the left or right edge of the
  screen, lifted the toolbar stacking context above platform banners and cards,
  and moved active filter chips into their own wrap row.
- **Mobile polish across the app**: Fixed horizontal overflow guards on narrow
  phones, removed dead blank value columns in mobile list view while showing
  inline trophy progress, locked background body scroll when the mobile drawer
  is open, fixed invalid Tailwind v3 blur/shadow utilities, and refined mobile
  layouts for Achievements, Add Game, Discover, Game Picker, and the floating
  sync toast.

## [2.0.0] - 2026-12-15

- **Backend rewrite & background sync engine**: Rebuilt the API layer with Zod
  validation, unified error handling, per-provider rate limiting with `429`
  retry backoff, and a persistent background `SyncJob` queue with live progress
  and cancellation (no more 45-second sync timeouts). Fixed `NULLS FIRST`
  ordering so unsynced games are always synced first.
- **PlayStation Network upgrade (Exophase-style)**: Persistent OAuth2
  `accessToken` / `refreshToken` caching and auto-refresh (stops hammering
  Sony's NPSSO login endpoint), optional shared instance-wide PSN token in
  Site Admin so users only need their public PSN Online ID, real playtime
  tracking via `getUserPlayedGames`, DLC trophy group badges, paginated
  >100-trophy syncing, `trophy`/`trophy2` error fallback, delta syncing, and a
  live "Test connection" diagnostic.
- **Steam upgrade (Steam Hunters-style)**: One-click "Sign in with Steam"
  (OpenID 2.0), live profile & Game Details privacy diagnostics ("Test
  connection"), playtime tracking (`playtime_forever` & `playtime_2weeks`),
  fast delta achievement syncing, official Steam 600×900 portrait cover
  fallback, and hidden achievement spoiler reveals.
- **Fluid UI & Dark/Light themes**: Added Dark Obsidian and Light Alabaster
  themes (plus System mode), a collapsible split-screen sidebar rail and mobile
  slide-over drawer, fluid auto-fill cover grids across every browser window
  size, a collection overview ribbon with playtime & completion progress bars,
  "Most played (hours)" sorting, and a redesigned tabbed Settings workspace
  replacing the legacy CSS column layout.

## [1.2.6] - 2026-12-15

- New: a hidden PSN trophy now has a "Show hidden details" link — PSN
  already sends its real name and description, GameVault just redacted
  them in the UI; this reveals them on request instead of only at earn.

## [1.2.5] - 2026-12-15

- Fixed the search icon submitting (and collapsing itself right back) the
  instant you clicked it to open it: it toggled from a plain button to a
  submit button on that same click, which browsers can treat as a submit
  click too. It's a plain button now; clicking it again while open (or
  pressing Enter in the field) submits explicitly instead.

## [1.2.4] - 2026-12-15

- Fixed "Recently played" not updating from "Refresh this page" or the
  multi-select "Sync achievements/trophies" action: only "Sync now" ever
  refreshed a Steam game's last-played time, since that logic lived only
  in its new-games-pull step. All three now refresh it for any Steam game
  they touch.
- "Refresh this page", "Sync now" and the multi-select sync action all
  sync several games at once now instead of one at a time — a batch of
  48 games used to mean 48 sequential rounds of PSN/Steam/RetroAchievements
  API calls; now up to 6 run in parallel, so a full page refresh finishes
  several times faster.

## [1.2.3] - 2026-12-11

- Fixed auto-update-check really this time: it only ever checked once per
  browser tab, so refreshing after that first check never showed a newer
  version even when one existed. Now checks on every page load, matching
  "Check for updates when I open GameVault" literally.

## [1.2.2] - 2026-12-11

- Home page: search is now an icon next to Sort/View/Sync now that expands
  into an animated text field on click, instead of its own row
- The "X games · worth an estimated £Y" line only shows when filtered to a
  specific platform (e.g. Platforms → PS5) — hidden on the unfiltered
  home page

## [1.2.1] - 2026-12-11

- Fixed "Check for updates when I open GameVault": the toggle saved but
  nothing ever actually checked on its own — it now runs a quiet
  background check once per visit and shows a small dismissible notice
  if a new version is available, from any page.
- Settings: the two-column cards could end up visibly misaligned when
  paired cards had very different heights. Switched to a masonry-style
  layout so each card sits directly under whichever one above it has
  room, instead of being locked to a shared row height.

## [1.2.0] - 2026-12-11

- New: with a selection on the home page, "Search SteamGridDB for art"
  applies the top SteamGridDB match as each selected game's cover in one
  go — exact art for anything linked to a Steam app, the top title match
  otherwise. Only shows once an admin has added a SteamGridDB API key in
  Settings. For picking a specific result by hand, use a game's own page.
- Fixed a Docker build flake: the UI's fonts are now bundled with GameVault
  instead of fetched from Google Fonts' CDN during the build, which failed
  intermittently.

## [1.1.1] - 2026-12-11

- Home page: moved "Sync now" / "Refresh this page" up next to Filters/Sort/View
- Settings page now uses a wider, two-column layout instead of one narrow
  centred column, so it isn't mostly empty space on a normal-width monitor
- Fixed a gap at the end of the collection grid (large and small view): the
  widest column tier now uses a fixed column count instead of one sized off
  the exact browser width, so a page of games always ends on a complete row

## [1.1.0] - 2026-12-11

- New: one-click updates. Settings → Updates checks github.com/hazarduz/gamevault
  for new releases and, with the Docker socket mounted (see docker-compose.yml),
  installs one for you — pulls the new image and recreates the container, keeping
  your settings and volumes. Without the socket mounted, it shows what's new and
  how to update by redeploying.
- GameVault is now also published as a ready-to-run image at
  ghcr.io/hazarduz/gamevault, alongside the existing build-from-source option.
