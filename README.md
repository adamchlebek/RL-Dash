# RL Dash

Stats for our private Rocket League matches. Drop in `.replay` files and you get
leaderboards, records, head-to-head matchups and per-game breakdowns.

## How it works

1. **Upload.** Drag replays (or whole folders) anywhere in the app, or use the
   **Upload** button. Files go up three at a time with live progress. The upload
   tray stays with you across pages. Each file is sent once to `POST /api/replays`,
   which:
    - rejects non-`.replay` files and anything over 50 MB,
    - checks the replay header is a **private match** (toggle in Settings),
    - uploads to Ballchasing (a `409` duplicate counts as success),
    - keeps a backup copy in Vercel Blob (if configured),
    - creates a `Replay` row with status `processing`.
2. **Process.** Background polling (`/api/cron/poll-replays`, interval set in
   Settings) pulls finished replays from Ballchasing into Postgres.
3. **Update.** `RealtimeSync` polls the processing count (every 5s while something is
   processing) and revalidates every SWR view when a replay finishes, so pages
   refresh on their own.

## Pages

| Route          | What's there                                                     |
| -------------- | ---------------------------------------------------------------- |
| `/`            | Dashboard: overview, leaderboard, records, playstyle             |
| `/games`       | Searchable game history; `/games/[id]` has the full breakdown    |
| `/players`     | Player cards; `/players/[id]` has trend, playstyle vs group, splits, teammates & rivals, career highs |
| `/teams`       | Matchup builder: pick two 2v2/3v3 lineups and compare            |
| `/replays`     | Upload zone and replay library with status filters and reprocess |
| `/settings`    | Polling, private-match check                                     |
| `/delete`      | Password-protected game deletion                                 |

## Stack

Next.js 15 (App Router) · React 19 · Tailwind CSS 4 · SWR · Prisma + Postgres
(Neon) · Vercel Blob · Ballchasing API. Hosted on Vercel.

UI primitives live in `src/components/ui`. Colors come from the CSS variables in
`src/app/globals.css` (`bg-surface`, `text-muted`, `text-blue-team`, `text-win`, …),
so every screen works in light and dark mode. Don't hardcode palette colors.

## Development

```bash
npm install          # also runs prisma generate
vercel env pull     # pulls Neon + other env vars into .env.local
npx prisma migrate deploy
npm run dev
```

### Demo data

To see the app populated without touching real data, seed an isolated `demo`
schema (8 made-up players with distinct playstyles, 180 games over 6 months)
and point local dev at it:

```bash
# .env.development.local (only read by `next dev`)
DATABASE_URL="<neon pooled url>&schema=demo"
DATABASE_URL_UNPOOLED="<neon direct url>&schema=demo"

DATABASE_URL="<neon direct url>&schema=demo" npx prisma migrate deploy
DATABASE_URL="<neon direct url>&schema=demo" npm run db:seed-demo
```

The seed script refuses to run against the `public` schema (production data).

Required environment variables:

```
DATABASE_URL, DATABASE_URL_UNPOOLED   # Neon (set automatically by the Vercel integration)
BALLCHASING_API_KEY
BLOB_READ_WRITE_TOKEN                 # optional, Vercel Blob backups of replay files
DELETE_PASSWORD                       # optional, enables /delete
```
