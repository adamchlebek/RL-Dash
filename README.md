# RL Dash

Stats for our private Rocket League matches. Drop `.replay` files on the site and
every game is analyzed frame by frame: leaderboards, career leaders, records, team
lineups, per-game breakdowns with momentum, heatmaps and event timelines.

## How it works

```
browser ──► POST /api/replays ──► parser (Rust → WebAssembly) ──► R2 (raw replay + analysis JSON)
                                                              └─► Postgres on Neon (stats + events)
```

1. **Upload.** Drag replays or whole folders anywhere on the site. The browser
   reads each replay header first and only sends **private matches** played in
   2026 or later. Ranked, casual and duplicates never leave your machine.
   Uploads need the shared upload password.
2. **Analyze.** `POST /api/replays` checks the header again, dedupes on the
   replay's header `Id`, and runs the in-house analyzer (`parser/`,
   [subtr-actor](https://github.com/rlrml/subtr-actor) + boxcars compiled to
   WebAssembly, run from `src/lib/parser/analyze.ts`). Nothing is sent to a
   third-party service.
3. **Store.** The original `.replay` and the full analysis JSON (gzipped) go to
   Cloudflare R2 (`replays/<guid>.replay`, `analysis/v<N>/<guid>.json.gz`).
   Without R2 credentials they go to a local `.storage/` folder instead.
4. **Ingest.** `src/lib/ingest.ts` writes one `Game`, a `GamePlayer` line per
   player (100+ stat columns) and every `GameEvent` (goals, shots, saves,
   touches, passes, 50/50s, demos, mechanics…) to Postgres.
5. **Pictures.** Steam players get their profile picture from Steam after
   upload. Epic, PlayStation and Xbox accounts show initials; those platforms
   have no public avatar lookup.

## Pages

| Route           | What's there                                                         |
| --------------- | -------------------------------------------------------------------- |
| `/`             | Overview: leaderboard, career leaders, teams, game records           |
| `/games`        | Every game; `/games/[id]` is the full breakdown                       |
| `/players`      | Everyone who's played; `/players/[id]` is a career page               |
| `/leaders`      | Leaderboards for every stat                                           |
| `/upload`       | Upload page (dropping files anywhere works too)                       |
| `/settings`     | Password-gated maintenance: Steam pictures, re-analyze, delete games  |

Press <kbd>⌘K</kbd> anywhere to jump to a player or a recent game.

## API

| Route                          | Auth     | Does                                                    |
| ------------------------------ | -------- | ------------------------------------------------------- |
| `POST /api/replays`            | password | Upload one `.replay` (multipart field `file`)           |
| `DELETE /api/games/[id]`       | password | Delete a game and its stored objects                     |
| `GET /api/search`              | public   | Players and recent games for the command palette        |
| `GET /api/admin/status`        | password | Counts, storage backend, parser versions                 |
| `POST /api/admin/avatars`      | password | Fetch Steam pictures (`{ "all": true }` re-checks all)   |
| `POST /api/admin/reanalyze`    | password | Re-analyze stored games in chunks (pass back `cursor`)   |

"Password" means the `x-upload-key` header must equal `UPLOAD_PASSWORD`. The
site keeps it in the browser's localStorage once you enter it.

## Environment

| Variable                | Required | What                                                                 |
| ----------------------- | -------- | -------------------------------------------------------------------- |
| `DATABASE_URL`          | yes      | Neon Postgres, pooled connection                                      |
| `DATABASE_URL_UNPOOLED` | yes      | Neon direct connection, used by Prisma migrations                     |
| `R2_ACCOUNT_ID`         | prod     | Cloudflare account id                                                 |
| `R2_ACCESS_KEY_ID`      | prod     | R2 API token access key                                               |
| `R2_SECRET_ACCESS_KEY`  | prod     | R2 API token secret                                                   |
| `R2_BUCKET`             | prod     | Bucket for replays and analysis                                       |
| `UPLOAD_PASSWORD`       | yes      | Shared password for uploads and `/settings`                            |
| `STEAM_API_KEY`         | no       | Steam Web API key. Without it, pictures come from public profile XML  |

Put them in `.env.local` (never commit it). If any `R2_*` variable is missing,
storage falls back to `.storage/` locally. On Vercel nothing is stored, so set
all four there.

## Development

```bash
npm install                 # also runs prisma generate
npx prisma migrate deploy   # create the tables
npm run dev                 # http://localhost:3000
```

### Parser

The analyzer lives in `parser/` (Rust). The compiled `parser/dist/rlparse.wasm`
is committed, so you only need Rust to change it:

```bash
rustup target add wasm32-unknown-unknown
./parser/build.sh
```

Bump `ANALYSIS_VERSION` in `parser/src/lib.rs` when the output changes, then
re-analyze existing games (below).

### Loading and re-analyzing replays

`scripts/ingest.ts` runs the same pipeline as uploads against whatever
`DATABASE_URL` and storage your environment points at:

```bash
npx tsx scripts/ingest.ts ~/Documents/My\ Games/Rocket\ League/TAGame/Demos   # a folder
npx tsx scripts/ingest.ts some.replay other.replay --replace                    # overwrite existing
npx tsx scripts/ingest.ts --reanalyze                                           # every stored game
```

Re-analysis keeps each game's id, so links keep working. The same thing is on
`/settings` ("Re-analyze games"); it runs in chunks so each request stays under
Vercel's 60-second function limit.

## Deploying

Vercel + Neon + Cloudflare R2. `npm run build` runs `prisma generate`,
`prisma migrate deploy` and `next build`. Set the environment variables above in
the Vercel project.

Deleting a game removes its R2 objects. If a dev database shares the production
bucket, deleting a game in dev also deletes the production copy of that replay.
