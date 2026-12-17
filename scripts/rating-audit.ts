/**
 * Rating audit (read-only): re-runs the play-by-play analysis (rating/plays.ts) on every stored
 * game with the current code and prints, per rating line, how often it fires and whether it
 * tells good games from bad ones, plus whole-rating checks. Meant for the periodic manual
 * tune-up, never per upload. Writes nothing to the database or storage.
 *
 *   npx tsx --env-file=.env.local scripts/rating-audit.ts [--cache DIR] [--save FILE] [--compare FILE] [--moments KIND]
 *
 *   --cache DIR      keep downloaded analysis JSON in DIR (re-runs skip the download)
 *   --save FILE      write each player-game's parts (for a later --compare)
 *   --compare FILE   also print the whole-rating checks for the saved parts (before vs now)
 *   --moments KIND   list every moment of one line (game, time, player, points, detail)
 *   --set KEY=VALUE  try a different RATING_WEIGHTS number for this run (repeatable; in memory only)
 *   --why            also break every line down by the moments' detail (e.g. boost:steal-big)
 *
 * Ratings here use a calibration fitted in memory on these games, without learned weights,
 * so "before" and "now" are compared on equal terms.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { prisma } from '../src/lib/prisma';
import { getObject } from '../src/lib/storage';
import { analyzePlays, MOMENT_KINDS, RATING_WEIGHTS, type Moment } from '../src/lib/rating/plays';
import { RATING_EVENTS, fitCalibration } from '../src/lib/rating';
import { identity } from '../src/lib/ingest';
import type { Analysis } from '../src/lib/parser/types';

const args = process.argv.slice(2);
const opt = (f: string) => {
    const i = args.indexOf(f);
    return i >= 0 ? args[i + 1] : undefined;
};

interface Row {
    game: string;
    player: string;
    name: string;
    team: number;
    won: boolean;
    mvp: boolean;
    gd: number;
    ts: number;
    parts: Record<string, number>;
    counts: Record<string, number>;
    /** Points per line and detail ("boost:steal-big"), for --why. */
    sub: Record<string, number>;
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a: number[]) => {
    const m = mean(a);
    return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
const corr = (a: number[], b: number[]) => {
    const ma = mean(a);
    const mb = mean(b);
    let sab = 0;
    let saa = 0;
    let sbb = 0;
    for (let i = 0; i < a.length; i++) {
        sab += (a[i] - ma) * (b[i] - mb);
        saa += (a[i] - ma) ** 2;
        sbb += (b[i] - mb) ** 2;
    }
    return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
};
const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '–');
const f3 = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : '–');

async function loadAnalysis(key: string, cache?: string): Promise<Analysis | null> {
    const file = cache ? path.join(cache, key.replace(/\//g, '_')) : null;
    let gz: Uint8Array | null = null;
    if (file) gz = await fs.readFile(file).catch(() => null);
    if (!gz) {
        gz = await getObject(key);
        if (gz && file) {
            await fs.mkdir(cache!, { recursive: true });
            await fs.writeFile(file, gz);
        }
    }
    return gz ? (JSON.parse(gunzipSync(gz).toString('utf8')) as Analysis) : null;
}

/** Ratings from raw parts with a calibration fitted on these rows (no learned weights). */
function ratingsOf(rows: Row[]): number[] {
    const raws = rows.map((r) => Object.values(r.parts).reduce((a, b) => a + b, 0) * r.ts);
    const c = fitCalibration(raws, undefined, 1);
    return raws.map((x) => c.start + c.scale * x);
}

function overall(rows: Row[], label: string) {
    const rating = ratingsOf(rows);
    const games = [...new Set(rows.map((r) => r.game))];
    let winHigher = 0;
    let topMvp = 0;
    for (const g of games) {
        const idx = rows.map((r, i) => (r.game === g ? i : -1)).filter((i) => i >= 0);
        const w = mean(idx.filter((i) => rows[i].won).map((i) => rating[i]));
        const l = mean(idx.filter((i) => !rows[i].won).map((i) => rating[i]));
        if (w > l) winHigher++;
        const top = idx.reduce((a, b) => (rating[b] > rating[a] ? b : a));
        if (rows[top].mvp) topMvp++;
    }
    // Split-half reliability of player averages (players with ≥ 4 games): each player's games
    // split at random into two halves, the halves' averages correlated across players, averaged
    // over many splits (fixed seed), then Spearman-Brown. Plus ICC(1): the share of game-rating
    // variance that sits between players.
    const byPlayer = new Map<string, number[]>();
    rows.forEach((r, i) => byPlayer.set(r.player, [...(byPlayer.get(r.player) ?? []), rating[i]]));
    const players = [...byPlayer.values()].filter((rs) => rs.length >= 4);
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const rs: number[] = [];
    for (let s = 0; s < 500; s++) {
        const a: number[] = [];
        const b: number[] = [];
        for (const g of players) {
            const sh = [...g].sort(() => rand() - 0.5);
            const h = Math.floor(sh.length / 2);
            a.push(mean(sh.slice(0, h)));
            b.push(mean(sh.slice(h)));
        }
        rs.push(corr(a, b));
    }
    const rh = mean(rs);
    const sb = (2 * rh) / (1 + rh);
    const within = mean(players.map((g) => sd(g) ** 2));
    const between = sd(players.map(mean)) ** 2;
    console.log(
        `${label}: winners higher ${winHigher}/${games.length} · top-rated = MVP ${topMvp}/${games.length} · r(rating, won) ${f3(
            corr(
                rating,
                rows.map((r) => (r.won ? 1 : 0))
            )
        )} · r(rating, team GD) ${f3(
            corr(
                rating,
                rows.map((r) => r.gd)
            )
        )} · split-half ${f3(sb)} (half r ${f3(rh)}, ${players.length} players) · ICC ${f3(between / (between + within))} · winners ${f2(mean(rating.filter((_, i) => rows[i].won)))} vs losers ${f2(mean(rating.filter((_, i) => !rows[i].won)))}`
    );
}

function perLine(rows: Row[], bySub = false) {
    const totalSwing = mean(
        rows.map((r) => Object.values(r.parts).reduce((a, b) => a + Math.abs(b * r.ts), 0))
    );
    const val = (r: Row, k: string) => (bySub ? r.sub[k] : r.parts[k]) ?? 0;
    console.log(
        `\n${'line'.padEnd(bySub ? 30 : 14)} fires/pg   mean     sd   share   win    lose   r(won)  r(GD)  between%`
    );
    const all = bySub
        ? [...new Set(rows.flatMap((r) => Object.keys(r.sub)))].sort()
        : [...MOMENT_KINDS];
    const kinds = bySub
        ? all
        : all.sort(
              (a, b) =>
                  mean(rows.map((r) => Math.abs(val(r, b) * r.ts))) -
                  mean(rows.map((r) => Math.abs(val(r, a) * r.ts)))
          );
    for (const k of kinds) {
        const x = rows.map((r) => val(r, k) * r.ts);
        const n = mean(rows.map((r) => r.counts[k] ?? 0));
        // Share of variance between players (one-way ANOVA style, players with ≥ 3 games).
        const groups = new Map<string, number[]>();
        rows.forEach((r, i) => groups.set(r.player, [...(groups.get(r.player) ?? []), x[i]]));
        const gs = [...groups.values()].filter((g) => g.length >= 3);
        const within = mean(gs.map((g) => sd(g) ** 2));
        const between = sd(gs.map(mean)) ** 2;
        const bshare = between + within > 0 ? between / (between + within) : 0;
        console.log(
            `${k.padEnd(bySub ? 30 : 14)} ${n.toFixed(2).padStart(7)} ${f3(mean(x)).padStart(7)} ${f3(sd(x)).padStart(6)} ${(((mean(x.map(Math.abs)) / totalSwing) * 100).toFixed(1) + '%').padStart(6)} ${f3(mean(x.filter((_, i) => rows[i].won))).padStart(6)} ${f3(mean(x.filter((_, i) => !rows[i].won))).padStart(6)} ${f2(
                corr(
                    x,
                    rows.map((r) => (r.won ? 1 : 0))
                )
            ).padStart(7)} ${f2(
                corr(
                    x,
                    rows.map((r) => r.gd)
                )
            ).padStart(6)} ${(bshare * 100).toFixed(0).padStart(8)}%`
        );
    }
    const listed = new Set(RATING_EVENTS.map((e) => e.key as string));
    const missing = MOMENT_KINDS.filter((k) => !listed.has(k));
    const extra = [...listed].filter((k) => !(MOMENT_KINDS as readonly string[]).includes(k));
    if (missing.length || extra.length)
        console.log(
            `\nexplainer mismatch: not in RATING_EVENTS ${missing.join(', ') || '–'} · not in MOMENT_KINDS ${extra.join(', ') || '–'}`
        );
}

async function main() {
    const cache = opt('--cache');
    args.forEach((a, i) => {
        if (a !== '--set') return;
        const [k, v] = args[i + 1].split('=');
        if (typeof (RATING_WEIGHTS as Record<string, unknown>)[k] !== 'number')
            throw new Error(`--set: ${k} is not a numeric weight`);
        (RATING_WEIGHTS as Record<string, unknown>)[k] = Number(v);
    });
    const games = await prisma.game.findMany({
        where: { analysisKey: { not: null } },
        orderBy: { playedAt: 'asc' },
        select: {
            id: true,
            guid: true,
            analysisKey: true,
            winner: true,
            duration: true,
            blueScore: true,
            orangeScore: true,
            players: {
                select: {
                    id: true,
                    team: true,
                    won: true,
                    mvp: true,
                    name: true,
                    player: { select: { id: true, platform: true, platformId: true } }
                }
            }
        }
    });
    const rows: Row[] = [];
    const momentsOf = new Map<string, { game: string; m: Moment; name: string }[]>();
    for (const g of games) {
        const analysis = await loadAnalysis(g.analysisKey!, cache);
        if (!analysis) {
            console.log(`${g.guid}: analysis missing, skipped`);
            continue;
        }
        const res = analyzePlays(analysis, g.winner);
        if (!res) continue;
        const ts = 300 / Math.max(300, g.duration || 300);
        for (const p of g.players) {
            const key = [...res.stats.keys()].find((k) => {
                const id = identity(JSON.parse(k));
                return id.platform === p.player.platform && id.platformId === p.player.platformId;
            });
            if (!key) continue;
            const parts: Record<string, number> = {};
            const counts: Record<string, number> = {};
            const sub: Record<string, number> = {};
            for (const m of res.moments) {
                if (m.p !== key) continue;
                parts[m.k] = (parts[m.k] ?? 0) + m.d;
                if (Math.abs(m.d) >= 0.005) counts[m.k] = (counts[m.k] ?? 0) + 1;
                const sk = `${m.k}:${(m.why ?? '').replace(/[-+]?[\d.]+/g, '').split(':')[0] || '-'}`;
                sub[sk] = (sub[sk] ?? 0) + m.d;
                if (Math.abs(m.d) >= 0.005) counts[sk] = (counts[sk] ?? 0) + 1;
                const list = momentsOf.get(m.k) ?? [];
                list.push({ game: g.guid.slice(0, 8), m, name: p.name });
                momentsOf.set(m.k, list);
            }
            const gd = (p.team === 0 ? 1 : -1) * (g.blueScore - g.orangeScore);
            rows.push({
                game: g.id,
                player: p.player.id,
                name: p.name,
                team: p.team,
                won: p.won,
                mvp: p.mvp,
                gd,
                ts,
                parts,
                counts,
                sub
            });
        }
    }
    console.log(`${games.length} games, ${rows.length} player-games`);
    perLine(rows);
    if (args.includes('--why')) perLine(rows, true);
    console.log('');
    overall(rows, 'now');
    const cmp = opt('--compare');
    if (cmp) {
        const before = JSON.parse(await fs.readFile(cmp, 'utf8')) as Row[];
        overall(before, 'before');
        const byKey = new Map(before.map((r) => [`${r.game}:${r.player}`, r]));
        const changed = new Set<string>();
        for (const r of rows) {
            const b = byKey.get(`${r.game}:${r.player}`);
            if (!b) continue;
            for (const k of new Set([...Object.keys(r.parts), ...Object.keys(b.parts)]))
                if (Math.abs((r.parts[k] ?? 0) - (b.parts[k] ?? 0)) > 0.0015) changed.add(k);
        }
        console.log(`lines that changed: ${[...changed].join(', ') || 'none'}`);
    }
    const save = opt('--save');
    if (save) await fs.writeFile(save, JSON.stringify(rows));
    const kind = opt('--moments');
    if (kind)
        for (const { game, m, name } of momentsOf.get(kind) ?? [])
            console.log(
                `${game} t=${m.t.toFixed(2).padStart(7)} ${name.padEnd(16)} ${m.d.toFixed(3).padStart(7)} ${m.why ?? ''} v=${m.v ?? ''} dur=${m.dur ?? ''}`
            );
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
