# GameVault

A self-hosted catalogue for your video game collection — physical and digital,
across every platform. Add games, auto-fill artwork and metadata from IGDB, track
what you've played, pull in resale values and completion times, sync your earned
PlayStation platinums, keep a wishlist, browse upcoming releases, and get
recommendations based on what you already own.

It's multi-user: one admin runs the instance and invites other people, and every
account has its own completely separate collection.

## Features

- **Collection grid** with cover art, per-cover badges: an IGDB score circle
  (colour-banded), a play-status dot, a physical/digital media icon, and the
  current value. Filter by platform, sort by name / score / value / date added /
  release date / your rating / play status. Three view modes — large grid,
  small grid, or a list (cover, title, platform, value, trophy/achievement
  count, HowLongToBeat stats) — kept in the URL (`?view=`) so it survives a
  platform filter or a search.
- **Play status** — Unplayed / In Progress / Completed / **Platinum Achieved**
  (with an animated silver trophy). Completed and platinum covers dim. Dot
  colours are yours to set.
- **Media** — Physical or Digital per game. Physical shows a disc or cartridge
  icon depending on the platform; digital shows a cloud. Condition and resale
  value are hidden for digital games.
- **Values** via PriceCharting (loose / CIB / new, scraped and converted to GBP),
  or typed in by hand.
- **Completion times** via HowLongToBeat.
- **PlayStation trophy sync** — point it at your PSN account with an NPSSO token
  and it lists every PSN game, confirmed against your collection. Linking one
  pulls its full trophy list onto the game's page — every bronze/silver/gold/
  platinum, which you've earned and when, unlocked ones first (newest at the
  top) — and earning the platinum marks the
  game **Platinum Achieved**. Re-sync one game, or all linked games at once.
  A wrong auto-match (fuzzy title matching occasionally picks the wrong PSN
  title) is fixed from the game's own page: "Re-match" searches your PSN
  library and re-links to whichever title you pick, or "Unlink" clears it.
  Filtering the collection to **PlayStation 4** or **PlayStation 5** shows a
  banner of your account-wide trophy totals (bronze/silver/gold/platinum and
  trophy level) straight from Sony's trophy-summary endpoint, cached for a
  few hours with a "Refresh".
- **Steam library import** — add your Steam Web API key once (admin), then each
  user pastes their SteamID in Settings and pulls their owned games in, matched
  against IGDB for art and metadata. Games come in as Digital / PC, and a re-scan
  skips anything already imported.
- **Steam achievement sync** — the achievement list for any game, not just Steam
  ones: definitions are public per app, so a PS4/PS5 (or any other-platform)
  game can be cross-linked to its Steam release for a reference achievement
  list, with real progress if this Steam account happens to have played it
  there too. Games already pulled in via Steam library import link automatically.
  Filtering the collection to **PC** shows a banner totalling unlocked
  achievements, "perfect" games (100% unlocked) and how many of your PC games
  have achievement data yet, tallied from those already synced — "Refresh"
  runs a sync across the rest.
- **Steam Store / SteamGridDB fallback metadata** — on a game's page, "Change
  match" also takes a pasted Steam Store URL for when IGDB has no match (or
  the wrong one): pulls the title, description, genres, and critic score
  straight from Steam's own storefront, no API key needed. Separately, "Search
  SteamGridDB for art" (shown once an admin adds a free
  [SteamGridDB API key](https://www.steamgriddb.com/profile/preferences/api) in
  Settings) finds proper portrait cover art for a game whose IGDB cover is
  low-res or missing — searched by title, or pulled directly if the game is
  already linked to a Steam app.
- **Currently Free** — a page of free-to-keep games from the Epic Games Store and
  cross-platform giveaway round-ups (GamerPower). Cached in the database and
  refreshed on the first visit after it goes stale (interval set in Settings,
  default 3h), with a "Refresh now" button. Cards flag anything already in your
  collection or wishlist.
- **Wishlist** — games you want, kept off the main grid. "Move to collection"
  when you buy one.
- **Play List** — a "get round to playing this" list. Unlike the wishlist these
  can be games you already own; each still shows in the collection. Add from a
  game's own page or from the Game Picker.
- **Game Picker** — rolls a random IGDB game you could play (one you don't own,
  or own but haven't started), with its description, rating, trailer,
  screenshots and — fetched automatically — HowLongToBeat times. Optional
  dropdowns filter by platform, genre, score band (against the card's
  IGDB rating), and playtime band (matched against HLTB's main-story
  time). The roll only ever returns games on the seven
  modern platforms the picker offers (PC, PS4/PS5, Xbox One / Series,
  Switch / Switch 2) and to games released in 2018 or later — otherwise
  its IGDB query is deliberately loose (any such game with a cover) so it
  basically always finds something; `GET /api/picker?debug=1` dumps the
  query diagnostics. The
  "Add as" dropdown offers that same platform set. Re-pick until something
  sticks, then add it straight to your collection, your wishlist, or your
  play list.
- **Release Calendar** — upcoming games from IGDB, grouped by date, filtered to
  your platforms. Wishlist straight from it, choosing the platform.
- **Discover** and **Indie Discover** — recommendations aggregated from IGDB's
  "similar games" across your whole collection, ranked by recurrence. Indie
  Discover requires IGDB's Indie genre and drops the big publishers. A **Rotate**
  button cycles fresh batches. The sidebar groups Discover, Indie Discover, Game
  Picker and the Release Calendar under one collapsible "Discover".
- **Users & invites** — the admin creates a username and gets a one-time invite
  link; the new person sets their own password and lands in an empty collection.
- **One-click updates** — Settings → Updates checks GitHub Releases. With the
  Docker socket mounted (the default in `docker-compose.yml`), "Update Now"
  pulls the new image and recreates the container for you, with automatic
  rollback if the new version won't start — your database and settings are
  untouched either way. Without the socket mounted it still shows what's new,
  with the `docker compose pull && docker compose up -d` command to run instead.

## Stack

- **Next.js 14** (App Router, TypeScript) — one app serves the UI and the API.
- **Prisma + PostgreSQL** — schema in `prisma/schema.prisma`, no migration files
  (`db push` on every boot).
- **Tailwind CSS** — tokens in `tailwind.config.ts`.
- **Docker Compose** — app + database together.

## Getting started

1. Copy the env template and set a real `SESSION_SECRET` (signs login cookies) —
   `openssl rand -base64 32`:

   ```bash
   cp .env.example .env
   ```

2. (Optional now, can be done later in Settings) Get free IGDB credentials for
   artwork, metadata, Discover and the calendar:
   - https://dev.twitch.tv/console/apps/create — register any app (OAuth Redirect
     URL `http://localhost`, category "Application Integration")
   - Put the **Client ID** / **Client Secret** in `.env` as `TWITCH_CLIENT_ID` /
     `TWITCH_CLIENT_SECRET`.

3. Start it:

   ```bash
   docker compose up -d
   ```

   This pulls the published image (`ghcr.io/hazarduz/gamevault`) rather than
   building from source — see **Building from source** below if you'd rather
   build locally, e.g. for your own fork. App on http://localhost:3000. On
   first boot it creates the tables from the Prisma schema.

4. The first account you create is the **admin**. After that, new people join
   only via invite links generated from Settings.

### Building from source

In `docker-compose.yml`, comment out the `image:` line under `app:` and
uncomment `build: .`, then `docker compose up --build -d`. One-click updates
(Settings → Updates) only work against the published image, not a local
build — update a source build by pulling and rebuilding instead.

### Publishing your own fork's image

GitHub Actions (`.github/workflows/release.yml`) builds and publishes the
Docker image on every push to `main`, and cuts a GitHub Release (with notes
from `CHANGELOG.md`) whenever `package.json`'s version doesn't have one yet —
that's what GameVault's own in-app updater reads. If you fork this repo and
want the same for your fork:

- The image it publishes to (GitHub's Container Registry, `ghcr.io`) has its
  own visibility, separate from the repository's. It must be **public** for
  `docker compose pull` to work without logging in — go to the package's
  settings (`github.com/users/<you>/packages/container/gamevault/settings`)
  → **Danger Zone** → **Change visibility** → **Public**. The image contains
  only GameVault's code; your data stays in your own database and volumes.
- Point Settings → Updates → "GitHub repo" at your fork (`<you>/gamevault`)
  so the updater checks your fork's releases instead of the upstream project's.

## Users, login & settings

- **Login** — session cookie signed with `jose` (`SESSION_SECRET`), bcrypt
  password hash. No "forgot password" flow: to reset, delete the row from the
  `User` table (deleting the only user re-triggers first-run setup).
- **Invites** — Settings → *Users* (admin only): enter a username, get a link
  (copied to your clipboard), send it over. The link is single-use and expires in
  7 days; regenerate or delete users from the same list. Deleting a user removes
  all their games.
- **Personal settings** (everyone): score-badge colours & ranges, play-status dot
  colours, "dim completed" toggle, PlayStation Online ID + NPSSO token, and your
  own username/password.
- **Site settings** (admin only): enable/disable IGDB, HowLongToBeat,
  PriceCharting, Steam import and the Currently Free page; the Twitch/IGDB
  credentials; the Steam Web API key; the Currently Free refresh interval; the
  currency conversion API URL. These are instance-wide and stored in the
  database (taking priority over `.env`).

## How the data sources work

None of PriceCharting, HowLongToBeat or PSN offer a free public API, so:

- **`lib/pricecharting.ts`** parses PriceCharting's product pages and converts
  USD → GBP via a keyless FX endpoint (default `open.er-api.com`).
- **`lib/hltb.ts`** calls HowLongToBeat's own search endpoint (it needs a token
  scraped from the site's frontend first).
- **`lib/psn.ts`** uses the `psn-api` package against Sony's real endpoints,
  authenticated with a per-user NPSSO token (lasts ~2 months, then re-paste it).
  Trophy definitions and earned status come from two calls per linked title
  (`getTitleTrophies` / `getUserTrophiesEarnedForTitle`); PS5 titles need
  `npServiceName: "trophy2"` and PS4/PS3/Vita need `"trophy"` — read from the
  title's own record where PSN provides it, guessed from the platform label
  otherwise, with an automatic retry on the other value if a sync comes back
  empty.

Steam is the exception — **`lib/steam.ts`** uses the official Steam Web API
(`GetOwnedGames` / `ResolveVanityURL`). It needs a free key from
https://steamcommunity.com/dev/apikey, set in Settings or as `STEAM_API_KEY`, and
the target profile's "Game details" privacy set to Public.

- **`lib/steam-achievements.ts`** reuses that same key. `GetSchemaForGame`
  (achievement definitions) and `GetGlobalAchievementPercentagesForApp` (rarity)
  are public per app — no ownership needed, which is what makes cross-linking a
  non-Steam game possible. `GetPlayerAchievements` (this account's earned status)
  just comes back empty for an app the account hasn't played. Steam's full app
  list (~190k entries) is cached in `SteamAppCache` and searched locally when
  linking a game that didn't come from Steam import — pulled from
  `IStoreService/GetAppList` (paginated, needs the Web API key), falling back to
  the legacy keyless `ISteamApps/GetAppList/v2` only if no key is set (many Steam
  edge nodes now 404 that one).

- **`lib/free-games.ts`** merges **`lib/gamerpower.ts`** (GamerPower's keyless
  giveaways API) and **`lib/epic-free.ts`** (Epic's own `freeGamesPromotions`
  endpoint), caches the result in the `FreeGamesCache` table, and only refetches
  once it's older than `Settings.freeGamesTtlHours`. `/api/free-games/refresh`
  forces it.

If a site changes shape, that one button starts failing and the rest of the app
keeps working — you can always type the value in. Comments in each file point at
what to check first.

## Scheduled sync (optional)

By default, pulling in newly-played Steam/PSN games only happens when you open
Settings and press the scan buttons. Set `CRON_SECRET` (any random string — `openssl
rand -hex 16` works) in `.env` to turn on an unattended version of that: a cron job
inside the container hits `/api/cron/sync-all` on a schedule, which for every
account adds any Steam game with playtime logged and any PSN title that doesn't
already have an unambiguous match in the collection (one that does gets left for
you to confirm in Settings instead — auto-linking a *fuzzy* guess with nobody
watching risks attaching the wrong game's trophies). Default schedule is every 6
hours; override with `CRON_SCHEDULE` (standard 5-field cron syntax, e.g. `0 */2 * *
*` for every 2 hours). Leave `CRON_SECRET` unset and nothing changes — everything
stays manual, as before.

The job's own output lands in `docker compose logs app` (look for `[cron/sync-all]`
lines). It never touches an existing game — only ever adds new rows — and never
refreshes already-linked trophies/achievements; that's still the manual "sync"
buttons in Settings.

## Local development (without Docker)

```bash
npm install
npm run db:push     # DATABASE_URL must point at a running Postgres
npm run dev
```

## Project structure

```
app/
  page.tsx                   Collection grid (per-user, multi-select + bulk remove)
  free/page.tsx              Currently Free — free-to-keep games, cached feed
  wishlist/page.tsx          Wishlisted games
  playlist/page.tsx          "To play" list — owned or not
  picker/page.tsx            Game Picker — one random game to play
  calendar/page.tsx          Upcoming releases (IGDB)
  discover/ · indie/         Recommendations from IGDB similar_games
  settings/page.tsx          Personal prefs + (admin) site config & users
  login/ · invite/[token]/   Login / first-run / accept-invite
  games/add/ · games/[id]/   Add form / detail / edit / enrich
  icon.svg                   The crest — served as the favicon
  api/games/                 Per-user CRUD (ownership-checked)
  api/igdb/search/           IGDB search + detail
  api/enrich/price · hltb/   PriceCharting / HowLongToBeat
  api/picker/ · api/hltb/     Game Picker — random game / search-only HLTB
  api/psn/scan · apply/      PSN title discovery / link + trophy sync
  api/psn/sync-all/          Re-sync every already-linked PSN game
  api/psn/summary/           Force-refresh the account-wide trophy totals
  api/psn/search-titles/     Search your PSN library, for re-matching
  api/games/[id]/relink-psn/ Re-match or unlink a game's PSN title
  api/games/[id]/sync-trophies/  Re-sync one linked game's trophies
  api/steam/achievements/    Scan / apply / sync-all for Steam achievements
  api/games/[id]/sync-achievements/  Re-sync one linked game's achievements
  api/steam/scan/            Steam owned-games list (matched client-side)
  api/free-games/refresh/    Force-refresh the Currently Free feed
  api/wishlist/ · platforms/ Wishlist add / owned-platform list
  api/prefs/ · settings/     Per-user prefs / instance settings (admin PATCH)
  api/admin/users/           Invite / regenerate / delete users
  api/auth/                  status / register / login / logout / invite / change-password
lib/
  igdb.ts                    IGDB client — search, detail, upcoming, similar
  pricecharting.ts hltb.ts   Value & completion-time lookups
  psn.ts steam.ts            PSN trophies / Steam library
  steam-achievements.ts      Steam achievements — any game, cross-platform
  free-games.ts gamerpower.ts epic-free.ts   Currently Free feed + its sources
  score-badge.ts play-status.ts media.ts   Badge / status / media helpers
  view-mode.ts               Large grid / small grid / list — the ?view= values
  picker-filters.ts          Game Picker platform / genre / length dropdown lists
  platform-stats.ts          PS4/PS5 trophy totals + PC achievement totals banner
  tenant.ts prefs.ts         Multi-user bootstrap + per-user preferences
  session.ts settings.ts     Current user / instance config
  prisma.ts                  Prisma client singleton
components/                   Sidebar, GameCard, CalendarView, DiscoverGrid, Logo, …
middleware.ts                 Auth gate (redirects to /login; /invite/* is public)
prisma/schema.prisma          Database schema — edit and rebuild to add fields
```

## Customising

- **Add a field**: add it to `prisma/schema.prisma`, rebuild (the container runs
  `prisma db push` on start), then surface it in `app/games/[id]/page.tsx` and
  `app/games/add/page.tsx`.
- **Change the look**: colours, fonts and radii are tokens in
  `tailwind.config.ts`.
- **New data source**: add a `lib/` module following `lib/hltb.ts`, then an API
  route that calls it and writes to the database (ownership-check the game
  against the current user).
