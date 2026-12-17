/**
 * Read-only tools the chat can call. Each wraps an existing query and returns
 * compact JSON. No free-form queries: the model only picks names and stats.
 *
 * Every tool returns `{ ...forTheModel, ui }`. The chat panel renders `ui` as a
 * card (ids, avatars, links); `toModelOutput` strips it so the model only pays
 * for the numbers it needs.
 */
import { minGamesFor } from '../../minGames';
import { tool, type JSONValue } from 'ai';
import { z } from 'zod';
import { getOverview, type StatRecord } from '@/lib/aggregate';
import { getGoalProfiles, getPairings, getSessions, type Session } from '@/lib/insights';
import { STATS as CATALOG, statBySlug } from '@/lib/statCatalog';
import { fmtStat, getStatDetail } from '@/lib/statQueries';
import type { GoalStyle } from '@/lib/goalStyle';
import { FEATURE, FEATURES } from '../features';
import type { Analysis } from '../index';
import { mean, type Evidence } from '../stats';
import { prisma } from '@/lib/prisma';
import { RATING_CATEGORIES, RATING_EVENTS, RATING_SCALE, GOAL_BLAME_CAP } from '@/lib/rating';
import { getRatingCalibration } from '@/lib/ratingCalibration';
import { gameRatingInfo } from '@/lib/ratingBreakdown';
import { POWER_APM_MORE, POWER_BAND_LEVEL, POWER_MEAN, POWER_SCALE, POWER_MARGIN_CAP, POWER_MORE, POWER_SHRINK_GAMES, POWER_TIERS, POWER_TIE_P } from '@/lib/power';
import { CHEM_PILLARS, CHEMISTRY_MORE } from '@/lib/chemistry';
import { CARD_STATS, CARD_STATS_INFO, ROLES } from '@/lib/playerCard';
import { duoLine, groupContext, nightContext, playerContext, r1, r2, splitLine } from './context';
import {
    CLUTCH_KEYS,
    FINISH_TAGS,
    GAME_SORTS,
    GOAL_PRESETS,
    GOAL_SORTS,
    GOAL_STYLE_KEYS,
    MOMENT_KINDS,
    MOMENT_SORTS,
    findGames,
    findGoals,
    findMoments,
    gameDetail,
    headToHead,
    playerStreaks,
    playerTrend,
    dayIn,
    type Ctx
} from './search';
import { QUERY_EXAMPLES, QUERY_FNS, QUERY_OPS, QUERY_SETS, describeFields, fieldList, runQuery } from './query';

/* ───────────────────────── shared UI shapes ───────────────────────── */

export interface UiWho {
    id: string;
    name: string;
    img: string | null;
}

/** Analysis feature key → /stats/<slug> page, where one exists. */
const FEATURE_SLUG: Record<string, string> = {
    rating: 'rating',
    goals: 'goals',
    assists: 'assists',
    shots: 'shots',
    xg: 'xg',
    saves: 'saves',
    passes: 'passes',
    touches: 'touches',
    aerials: 'aerial-touches',
    fifties: 'fifty-wins',
    kickoffs: 'kickoff-wins',
    demos: 'demos',
    demoed: 'demoed',
    bumps: 'bumps',
    stolen: 'boost-stolen',
    speed: 'average-speed',
    supersonic: 'supersonic',
    carry: 'carry-time',
    whiffs: 'whiffs',
    lastBack: 'last-back',
    caughtAhead: 'caught-ahead',
    lowBoostConceded: 'low-boost-concedes'
};

/** Lower is better. */
const ASC = new Set(['demoed', 'whiffs', 'lastBack', 'caughtAhead', 'lowBoostConceded', 'empty']);

/** Stats only the per-game catalog has (mechanics, clutch, boost pads…), by slug. */
const CATALOG_ONLY = CATALOG.map((s) => s.slug).filter((s) => !Object.values(FEATURE_SLUG).includes(s));

const STAT_KEYS = ['rating', 'winRate', 'skillAdjustedWin', ...FEATURES.map((f) => f.key), ...CATALOG_ONLY] as [string, ...string[]];

export interface UiBoardRow extends UiWho {
    rank: number;
    tied: boolean;
    games: number;
    value: number;
    display: string;
    /** Career total, for count stats from the catalog. */
    total?: string;
}

export interface UiBoard {
    key: string;
    label: string;
    unit: string;
    slug: string | null;
    asc: boolean;
    rows: UiBoardRow[];
    /** Too few games to rank. */
    few: (UiWho & { games: number; display: string })[];
    minGames: number;
}

export interface UiKeyStat {
    label: string;
    value: string;
    group: string;
    /** Player value and group average, for the comparison bar. */
    v: number;
    g: number;
    rank: number;
    of: number;
    /** Above the group average is good. */
    good: boolean;
    slug: string | null;
}

export interface UiFinding {
    who?: UiWho[];
    title: string;
    detail?: string;
    value?: string;
    /** Positive/negative/neutral tint for the value. */
    tone?: 'up' | 'down' | 'flat';
    evidence?: Evidence;
}

export interface UiRecord {
    id: string;
    label: string;
    group: string;
    display: string;
    sub?: string;
    who: UiWho[];
    game: { id: string; date: string; score: string } | null;
    watch: string | null;
}

export interface UiSeries {
    a: string[];
    b: string[];
    winsA: number;
    winsB: number;
    sweep: boolean;
}

export interface UiNight {
    id: string;
    date: string;
    games: number;
    series: UiSeries[];
    star: (UiWho & { rating: number }) | null;
    players: (UiWho & { wins: number; games: number; rating: number | null })[];
}

/* ───────────────────────── helpers ───────────────────────── */

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The model sees everything except the `ui` payload. */
function forModel({ output }: { output: unknown }): { type: 'json'; value: JSONValue } {
    if (output && typeof output === 'object' && !Array.isArray(output) && 'ui' in output) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { ui, ...rest } = output as Record<string, unknown>;
        return { type: 'json', value: JSON.parse(JSON.stringify(rest)) };
    }
    return { type: 'json', value: JSON.parse(JSON.stringify(output ?? null)) };
}

/** Shared ("1, 1, 3") ranks when the shown values match. */
function rank<T extends { display: string }>(rows: T[]): (T & { rank: number; tied: boolean })[] {
    const ranks: number[] = [];
    rows.forEach((r, i) => ranks.push(i > 0 && r.display === rows[i - 1].display ? ranks[i - 1] : i + 1));
    return rows.map((r, i) => ({ ...r, rank: ranks[i], tied: ranks.filter((x) => x === ranks[i]).length > 1 }));
}

const RECORD_LABEL: Record<string, Record<string, string>> = {
    singleGame: {
        goals: 'Most goals in a game',
        assists: 'Most assists in a game',
        saves: 'Most saves in a game',
        shots: 'Most shots in a game',
        score: 'Highest score',
        lowScore: 'Lowest score',
        demos: 'Most demos in a game',
        touches: 'Most touches in a game',
        passes: 'Most passes in a game',
        xg: 'Most xG in a game',
        hardestHit: 'Hardest hit',
        fastest: 'Fastest average speed',
        stolen: 'Most boost stolen',
        fifties: 'Most 50/50s won',
        lowTouches: 'Fewest touches',
        lowXg: 'Lowest xG',
        slowest: 'Slowest average speed',
        rating: 'Best match rating',
        lowRating: 'Worst match rating',
        boostUsed: 'Most boost used',
        lowBoostUsed: 'Least boost used'
    },
    goals: {
        fastestShot: 'Fastest goal',
        slowestShot: 'Slowest goal',
        quickest: 'Quickest goal from kickoff',
        longest: 'Longest wait from kickoff'
    },
    games: {
        biggestWin: 'Biggest win',
        longest: 'Longest game',
        highestScoring: 'Highest-scoring game',
        mostShots: 'Most shots (both teams)',
        mostSaves: 'Most saves (both teams)',
        mostDemos: 'Most demos (both teams)',
        mostTouches: 'Most touches (both teams)',
        mostPasses: 'Most passes (both teams)',
        bestPlayed: 'Best-played game',
        worstPlayed: 'Worst-played game',
        mostEqualizers: 'Most equalizers',
        biggestComeback: 'Biggest comeback'
    },
    streaks: {
        winStreak: 'Longest win streak',
        lossStreak: 'Longest losing streak',
        mostMvps: 'Most MVPs',
        mostDemoed: 'Most times demoed'
    }
};
const RECORD_GROUP: Record<string, string> = { singleGame: 'Single game', goals: 'Goals', games: 'Games', streaks: 'Career' };
const RECORD_HIGHLIGHTS = ['singleGame.goals', 'singleGame.saves', 'singleGame.rating', 'singleGame.hardestHit', 'games.biggestComeback', 'streaks.winStreak'];

/** Which games a search covers; every field optional. */
const SCOPE = {
    from: z.string().optional().describe('YYYY-MM-DD, inclusive'),
    to: z.string().optional().describe('YYYY-MM-DD, inclusive'),
    night: z.number().int().min(0).max(200).optional().describe('One night: 0 = the latest, 1 = the one before…'),
    gameId: z.string().optional().describe('One game (ids from findGames / gameDetail)'),
    mode: z.enum(['1v1', '2v2', '3v3']).optional(),
    lastGames: z.number().int().min(1).max(500).optional().describe('Only the latest N games')
};

/* ───────────────────────── tools ───────────────────────── */

export function buildTools(a: Analysis, opts: { tz?: string } = {}) {
    const tz = opts.tz ?? 'America/Chicago';
    const day = (d: Date) => dayIn(tz, d);
    const find = (name: string) => {
        const n = norm(name);
        if (!n) return null;
        return (
            a.players.find((p) => norm(p.name) === n) ??
            a.players.find((p) => norm(p.name).startsWith(n)) ??
            a.players.find((p) => n.length >= 3 && norm(p.name).includes(n)) ??
            null
        );
    };
    const unknown = (name: string) => ({ error: `No player called "${name}". Players: ${a.players.map((p) => p.name).join(', ')}` });
    const whoOf = (id: string): UiWho => {
        const p = a.players.find((x) => x.id === id);
        return { id, name: p?.name ?? '?', img: p?.img ?? null };
    };
    const minGames = minGamesFor(a.players.map((p) => p.games));
    const ctx: Ctx = { find, whoOf, names: a.players.map((p) => p.name).join(', '), tz };

    /** One board from the analysis' per-game means (per 5 minutes / shares). */
    const featureBoard = (stat: string, lowestFirst: boolean): UiBoard => {
        const f = FEATURE[stat];
        const asc = lowestFirst !== ASC.has(stat);
        const rows = a.means.map((m) => {
            const s = a.duos.strengths.find((x) => x.playerId === m.playerId);
            const v = stat === 'rating' ? m.rating : stat === 'winRate' ? (m.wins / m.games) * 100 : stat === 'skillAdjustedWin' ? (s?.impact ?? null) : m.means[stat];
            const display = v == null ? '–' : f ? f.fmt(v) : stat === 'rating' ? v.toFixed(1) : `${v.toFixed(0)}%`;
            return { ...whoOf(m.playerId), games: m.games, value: v ?? 0, has: v != null, display };
        });
        const sorted = rows.filter((r) => r.has).sort((x, y) => (asc ? x.value - y.value : y.value - x.value));
        return {
            key: stat,
            label: f ? f.label : stat === 'rating' ? 'Match rating' : stat === 'winRate' ? 'Win rate' : 'Skill-adjusted win %',
            unit: f ? f.unit : stat === 'rating' ? 'avg out of 10' : stat === 'winRate' ? '% of games' : 'avg teammates vs avg opponents',
            slug: FEATURE_SLUG[stat] ?? null,
            asc,
            rows: rank(sorted.filter((r) => r.games >= minGames)).map((r) => ({ id: r.id, name: r.name, img: r.img, games: r.games, value: r.value, display: r.display, rank: r.rank, tied: r.tied })),
            few: sorted.filter((r) => r.games < minGames).map(({ id, name, img, games, display }) => ({ id, name, img, games, display })),
            minGames
        };
    };

    /** One board from the stat catalog (raw per-game counts, totals, bests). */
    const catalogBoard = async (slug: string, lowestFirst: boolean): Promise<UiBoard | null> => {
        const s = statBySlug(slug);
        if (!s) return null;
        const d = await getStatDetail(s);
        const asc = lowestFirst !== Boolean(s.asc);
        const list = [...d.players].sort((x, y) => (asc ? x.value - y.value : y.value - x.value));
        const shaped = list.map((p) => ({
            id: p.id,
            name: p.name,
            img: p.img,
            games: p.games,
            value: p.value,
            display: fmtStat(s, p.value, true),
            total: s.kind === 'count' ? fmtStat(s, p.total, false) : undefined
        }));
        return {
            key: slug,
            label: s.label,
            unit: s.kind === 'count' ? 'per game' : s.kind === 'seconds' ? 'per game' : s.kind === 'max-speed' ? 'best ever' : 'average',
            slug,
            asc,
            rows: rank(shaped.filter((r) => r.games >= minGames)),
            few: shaped.filter((r) => r.games < minGames).map(({ id, name, img, games, display }) => ({ id, name, img, games, display })),
            minGames
        };
    };

    return {
        listPlayers: tool({
            description: 'Every player with games played, win rate and average match rating (out of 10). Call this first if unsure of names.',
            inputSchema: z.object({}),
            toModelOutput: forModel,
            execute: async () => ({
                totals: { games: a.totals.games, nights: a.totals.nights, sample: a.totals.sample },
                players: a.means.map((m) => ({ name: m.name, games: m.games, wins: m.wins, winPct: r1((m.wins / m.games) * 100), avgRating: r2(m.rating), ratingSe: r2(m.ratingSe), early: m.ratingEarly || undefined })),
                ui: null
            })
        }),

        howItWorks: tool({
            description:
                "How any number on the site is worked out: the match rating (every line that adds or takes away points, with the exact rule), Power, team impact (the +/− next to Power, each player's goals-a-game value to their team), chemistry/team play, and the player-card attributes and roles. Call it for any 'how is X calculated / what does X mean / why' question. No card.",
            inputSchema: z.object({ topic: z.enum(['rating', 'power', 'teamImpact', 'chemistry', 'card', 'all']) }),
            toModelOutput: forModel,
            execute: async ({ topic }) => {
                const cal = await getRatingCalibration();
                const all = topic === 'all';
                const out: Record<string, unknown> = {};
                if (all || topic === 'rating')
                    out.rating = {
                        summary: `A match rating out of 10. Everyone starts every game on ${cal.start.toFixed(2)}; every touch is valued by how much it changed the chance of your team scoring next versus theirs, goals/assists/saves add their own credit, and mistakes are charged when they happen. Raw points × ${cal.scale.toFixed(3)} (calibrated on ${cal.n} player-games so an ordinary game is about 7.0). One goal against costs any one player at most ${Math.abs(GOAL_BLAME_CAP * cal.scale).toFixed(2)}. Overtime is scaled back to 5 minutes. Clamped 1.0–10.0. A player's average rating is the plain average of their game ratings.`,
                        bands: RATING_SCALE.map((b) => `${b.label}: ${Number.isFinite(b.min) ? `${b.min}+` : 'below'}`),
                        lines: RATING_CATEGORIES.map((c) => ({
                            category: c,
                            lines: RATING_EVENTS.filter((e) => e.category === c).map((e) => ({
                                line: e.label,
                                effect: e.sign > 0 ? 'adds' : e.sign < 0 ? 'takes away' : 'either',
                                rule: e.rule(cal.scale),
                                what: e.more ?? e.info,
                                experimental: e.experimental ? true : undefined
                            }))
                        }))
                    };
                if (all || topic === 'power')
                    out.power = {
                        summary: POWER_MORE,
                        parts: `One Bayesian regression over every game (the xRAPM / EPM design). Each player has a value θ in goals a game. Prior: θ ~ N(β·z, τ²), z = their average match rating without the result lines ('result', 'decisive'), pulled toward the group average with few games, as a group z-score (β = ${a.power.params.beta} goals per SD, τ = ${a.power.params.tau}). Data: each game's goal difference (capped ±${POWER_MARGIN_CAP}, noise σ = ${a.power.params.sigmaGoals.toFixed(2)}) and xG difference (σ = ${a.power.params.sigmaXg.toFixed(2)}), +1 per blue player and −1 per orange, overtime scaled to 5 minutes. The posterior is closed form; Power = ${POWER_MEAN} + ${POWER_SCALE} × (θ − group mean) in goals a game (a fixed scale: ${POWER_SCALE} points = one goal a game), clamped 1–99, tagged early up to ${POWER_SHRINK_GAMES} games.`,
                        uncertainty: `Each ranked player gets a ${Math.round(POWER_BAND_LEVEL * 100)}% likely range for Power and for rank and the chance of being #1, from draws of the posterior. Neighbours are grouped as "too close to call" when the lower one comes out ahead in at least ${Math.round(POWER_TIE_P * 100)}% of draws. Quote the ranges when comparing players.`,
                        tiers: POWER_TIERS.map((t) => `${t.label}: ${Number.isFinite(t.min) ? `${t.min}+` : 'below'}`)
                    };
                if (all || topic === 'teamImpact' || topic === 'power')
                    out.teamImpact = {
                        summary: 'The +/− shown as "team impact" next to Power: the player\'s value to their team in goals a game compared with the group middle (θ − group mean). +0.40 ≈ their team does 0.4 goals a game better with them on it. It starts from their match ratings and moves toward their team\'s actual goal and xG difference (adjusted for teammates and opponents) as games pile up; ± is its posterior SD. Power is this number on a 1–99 scale; it never changes match ratings.',
                        detail: POWER_APM_MORE,
                        settings: a.power.params
                    };
                if (all || topic === 'chemistry')
                    out.chemistry = {
                        summary: CHEMISTRY_MORE,
                        pillars: CHEM_PILLARS.map((p) => ({ pillar: p.label, weight2v2: p.w2, weight3v3: p.w3, what: p.more ?? p.info }))
                    };
                if (all || topic === 'card')
                    out.card = {
                        summary: `Player cards on /players: the big number is Power; six attributes are group percentiles (1–99). ${CARD_STATS_INFO}`,
                        attributes: CARD_STATS.map((c) => ({ code: c.code, attribute: c.label, what: c.info })),
                        roles: Object.entries(ROLES).map(([code, r]) => ({ code, role: r.label, what: r.info }))
                    };
                return { ...out, ui: null };
            }
        }),

        gameRating: tool({
            description:
                "Why a player got the rating they did in one game: the start, then every line that added or took away points. Pick the game by 'latest', 'best', 'worst', or a date (YYYY-MM-DD, latest game that day). Also lists their recent games so you can point to others. No card.",
            inputSchema: z.object({
                name: z.string().describe('Player name'),
                pick: z.enum(['latest', 'best', 'worst', 'date']).default('latest'),
                date: z.string().optional().describe('YYYY-MM-DD when pick is date')
            }),
            toModelOutput: forModel,
            execute: async ({ name, pick, date }) => {
                const p = find(name);
                if (!p) return { ...unknown(name), ui: null };
                const games = await prisma.gamePlayer.findMany({
                    where: { playerId: p.id, rating: { not: null } },
                    select: { gameId: true, rating: true, team: true, game: { select: { playedAt: true, blueScore: true, orangeScore: true } } },
                    orderBy: { game: { playedAt: 'desc' } }
                });
                if (!games.length) return { error: `${p.name} has no rated games.`, ui: null };
                let g = games[0];
                if (pick === 'best') g = games.reduce((x, y) => ((y.rating ?? 0) > (x.rating ?? 0) ? y : x));
                if (pick === 'worst') g = games.reduce((x, y) => ((y.rating ?? 10) < (x.rating ?? 10) ? y : x));
                if (pick === 'date' && date) {
                    const hit = games.find((x) => day(x.game.playedAt) === date);
                    if (!hit) return { error: `${p.name} has no game on ${date}.`, recent: games.slice(0, 8).map((x) => day(x.game.playedAt)), ui: null };
                    g = hit;
                }
                const info = await gameRatingInfo(g.gameId, p.id);
                if (!info) return { error: 'No breakdown for that game.', ui: null };
                const own = g.team === 0 ? g.game.blueScore : g.game.orangeScore;
                const opp = g.team === 0 ? g.game.orangeScore : g.game.blueScore;
                const line = (x: { label: string; count: number; points: number }) => ({ line: x.label, times: x.count || undefined, points: r2(x.points) });
                return {
                    player: p.name,
                    date: day(g.game.playedAt),
                    result: `${own > opp ? 'won' : 'lost'} ${own}-${opp}`,
                    rating: r1(info.rating),
                    start: r2(info.breakdown.start),
                    added: info.breakdown.plus.map(line),
                    takenAway: info.breakdown.minus.map(line),
                    note: 'start + added + takenAway = rating (before rounding and the 1–10 clamp). The game page lists every moment.',
                    recent: games.slice(0, 8).map((x) => ({ date: day(x.game.playedAt), rating: r1(x.rating) })),
                    ui: null
                };
            }
        }),

        playerReport: tool({
            description:
                "Full profile of one player vs the group: rating and what drives it, form, consistency, playstyle archetype, per-game stats with group rank, what happens in their wins vs losses, teammates (with chemistry vs expectation), opponents, and how they score. Shows the player's card.",
            inputSchema: z.object({ name: z.string().describe('Player name (case-insensitive, prefix ok)') }),
            toModelOutput: forModel,
            execute: async ({ name }) => {
                const p = find(name);
                if (!p) return { ...unknown(name), ui: null };
                const ctx = await playerContext(a, p.id);
                if (!ctx) return { ...unknown(name), ui: null };
                const me = a.means.find((m) => m.playerId === p.id)!;
                const others = a.means.filter((m) => m.games >= minGames);
                // The 4 stats where they stand out most from the group (z-score), for the card.
                const keyStats: (UiKeyStat & { z: number })[] = FEATURES.flatMap((f) => {
                    const v = me.means[f.key];
                    const vals = others.map((o) => o.means[f.key]).filter((x): x is number => x != null);
                    if (v == null || vals.length < 2) return [];
                    const g = mean(vals);
                    const sd = Math.sqrt(mean(vals.map((x) => (x - g) ** 2))) || 1;
                    const higher = vals.filter((x) => x > v).length;
                    const lower = vals.filter((x) => x < v).length;
                    const asc = ASC.has(f.key);
                    return [
                        {
                            label: f.label,
                            value: f.fmt(v),
                            group: f.fmt(g),
                            v,
                            g,
                            rank: (asc ? lower : higher) + 1,
                            of: vals.length,
                            good: asc ? v <= g : v >= g,
                            slug: FEATURE_SLUG[f.key] ?? null,
                            z: Math.abs((v - g) / sd)
                        }
                    ];
                })
                    .sort((x, y) => y.z - x.z)
                    .slice(0, 4);
                const form = a.form.rows.find((x) => x.playerId === p.id);
                return {
                    ...ctx,
                    ui: {
                        ...whoOf(p.id),
                        games: p.games,
                        wins: me.wins,
                        rating: me.rating,
                        ratingRank: ctx.ratingRank,
                        ratedPlayers: a.means.filter((m) => m.rating != null).length,
                        archetype: ctx.archetype?.name ?? null,
                        form: form ? { status: form.status, last: form.ratings.slice(-8), evidence: form.evidence } : null,
                        keyStats: keyStats.map((k): UiKeyStat => ({ label: k.label, value: k.value, group: k.group, v: k.v, g: k.g, rank: k.rank, of: k.of, good: k.good, slug: k.slug }))
                    }
                };
            }
        }),

        leaderboard: tool({
            description:
                'Rank every player on up to 4 stats at once (shown as one tabbed board). camelCase stats are per 5 minutes or % shares; kebab-case stats (mechanics, clutch, boost pads) are per game with career totals. E.g. saves/defThird/behind/lastBack for defending, goals/shots/xg for attacking, passes for playmaking, demos for aggression, flip-resets for mechanics. Blame stats (lastBack, whiffs, demoed…) already rank lowest first.',
            inputSchema: z.object({
                stats: z.array(z.enum(STAT_KEYS)).min(1).max(4),
                lowestFirst: z.boolean().optional().describe('Flip the usual order'),
                focus: z.string().optional().describe('Player the question is about, highlighted on the board')
            }),
            toModelOutput: forModel,
            execute: async ({ stats, lowestFirst, focus }) => {
                const boards = (
                    await Promise.all([...new Set(stats)].map((k) => (FEATURE[k] || k === 'rating' || k === 'winRate' || k === 'skillAdjustedWin' ? featureBoard(k, Boolean(lowestFirst)) : catalogBoard(k, Boolean(lowestFirst)))))
                ).filter((b): b is UiBoard => b != null);
                const fp = focus ? find(focus) : null;
                return {
                    boards: boards.map((b) => ({
                        stat: `${b.label} (${b.unit})`,
                        order: b.asc ? 'lowest first' : 'highest first',
                        rows: b.rows.map((r) => ({ rank: r.tied ? `T${r.rank}` : r.rank, name: r.name, games: r.games, value: r.display, ...(r.total ? { total: r.total } : {}) })),
                        ...(b.few.length ? { tooFewGames: b.few.map((r) => `${r.name} (${r.games})`) } : {})
                    })),
                    ui: { boards, focusId: fp?.id ?? null }
                };
            }
        }),

        pair: tool({
            description: 'Two players: their record as teammates (with chemistry vs what their individual strengths predict) and head-to-head as opponents. Shows a duo card.',
            inputSchema: z.object({ a: z.string(), b: z.string() }),
            toModelOutput: forModel,
            execute: async (input) => {
                const pa = find(input.a);
                const pb = find(input.b);
                if (!pa) return { ...unknown(input.a), ui: null };
                if (!pb) return { ...unknown(input.b), ui: null };
                const pairings = await getPairings();
                const together = pairings.together.find((x) => (x.a.playerId === pa.id && x.b.playerId === pb.id) || (x.a.playerId === pb.id && x.b.playerId === pa.id));
                const vs = pairings.against.find((x) => x.a.playerId === pa.id && x.b.playerId === pb.id);
                const chem = a.duos.duos.find((d) => (d.a.playerId === pa.id && d.b.playerId === pb.id) || (d.a.playerId === pb.id && d.b.playerId === pa.id));
                const flip = together ? together.a.playerId !== pa.id : false;
                const deltaA = together ? (flip ? together.ratingDeltaB : together.ratingDeltaA) : null;
                const deltaB = together ? (flip ? together.ratingDeltaA : together.ratingDeltaB) : null;
                const rating = (id: string) => a.means.find((m) => m.playerId === id)?.rating ?? null;
                return {
                    together: together
                        ? {
                              games: together.games,
                              wins: together.wins,
                              goalsFor: together.goalsFor,
                              goalsAgainst: together.goalsAgainst,
                              ...(chem ? { chemistry: duoLine(chem) } : {}),
                              ratingVsUsual: { [pa.name]: r2(deltaA), [pb.name]: r2(deltaB) }
                          }
                        : 'Never teamed up',
                    headToHead: vs ? { games: vs.games, [`${pa.name} wins`]: vs.wins, [`${pb.name} wins`]: vs.games - vs.wins } : 'Never played against each other',
                    ui: {
                        a: { ...whoOf(pa.id), rating: rating(pa.id), delta: deltaA },
                        b: { ...whoOf(pb.id), rating: rating(pb.id), delta: deltaB },
                        together: together
                            ? {
                                  games: together.games,
                                  wins: together.wins,
                                  goalsFor: together.goalsFor,
                                  goalsAgainst: together.goalsAgainst,
                                  chemistry: chem?.score ?? null,
                                  early: chem?.early ?? false,
                                  vsExpected: chem?.vsExpected ?? null,
                                  strength: chem?.strength ?? null,
                                  friction: chem?.friction ?? null
                              }
                            : null,
                        vs: vs ? { games: vs.games, aWins: vs.wins, bWins: vs.games - vs.wins } : null
                    }
                };
            }
        }),

        nights: tool({
            description:
                "Recent nights (sessions) newest first: date, games, each player's W-L and rating, series results. Pass detail=true with index (0 = latest) for a game-by-game breakdown of one night. Shows night cards.",
            inputSchema: z.object({ limit: z.number().int().min(1).max(10).optional(), index: z.number().int().min(0).max(50).optional(), detail: z.boolean().optional() }),
            toModelOutput: forModel,
            execute: async ({ limit, index, detail }) => {
                const sessions = await getSessions();
                const uiNight = (s: Session): UiNight => {
                    const nm = (ids: string[]) => ids.map((id) => s.players.find((p) => p.playerId === id)?.name ?? '?');
                    return {
                        id: s.id,
                        date: day(s.start),
                        games: s.games.length,
                        series: s.series.map((sr) => ({ a: nm(sr.sideA), b: nm(sr.sideB), winsA: sr.winsA, winsB: sr.winsB, sweep: sr.sweep })),
                        star: s.star ? { ...whoOf(s.star.playerId), rating: s.star.rating } : null,
                        players: [...s.players].sort((x, y) => (y.rating ?? 0) - (x.rating ?? 0)).map((p) => ({ id: p.playerId, name: p.name, img: p.img, wins: p.wins, games: p.games, rating: p.rating }))
                    };
                };
                if (detail) {
                    const s = sessions[index ?? 0];
                    if (!s) return { error: 'No such night', ui: null };
                    const ctx = await nightContext(s);
                    return {
                        ...ctx,
                        ui: {
                            nights: [uiNight(s)],
                            games: s.games.map((g, i) => ({
                                id: g.id,
                                n: i + 1,
                                blue: g.players.filter((p) => p.team === 0).map((p) => p.name),
                                orange: g.players.filter((p) => p.team === 1).map((p) => p.name),
                                blueScore: g.blueScore,
                                orangeScore: g.orangeScore,
                                overtime: g.overtime
                            }))
                        }
                    };
                }
                const list = sessions.slice(0, limit ?? 5);
                return {
                    nights: list.map((s) => ({
                        date: day(s.start),
                        games: s.games.length,
                        players: s.players.map((p) => `${p.name} ${p.wins}-${p.games - p.wins}, rating ${p.rating ?? '–'}`),
                        series: s.series.map((sr) => {
                            const nm = (ids: string[]) => ids.map((id) => s.players.find((p) => p.playerId === id)?.name ?? '?').join(' + ');
                            return `${nm(sr.sideA)} ${sr.winsA}-${sr.winsB} ${nm(sr.sideB)}`;
                        })
                    })),
                    ui: { nights: list.map(uiNight), games: null }
                };
            }
        }),

        goalProfiles: tool({
            description: 'How players score: goal styles (aerial, flick, power…), assisted vs solo, clutch goals (game winners, equalizers, overtime). Optional name for one player. Shows goal-style bars.',
            inputSchema: z.object({ name: z.string().optional() }),
            toModelOutput: forModel,
            execute: async ({ name }) => {
                const p = name ? find(name) : null;
                if (name && !p) return { ...unknown(name), ui: null };
                const profiles = (await getGoalProfiles()).filter((g) => !p || g.playerId === p.id);
                const fastest = (g: (typeof profiles)[number]) => {
                    const top = g.list.reduce((m, x) => Math.max(m, x.speed ?? 0), 0);
                    return top ? Math.round(top * 0.0223694) : null;
                };
                return {
                    profiles: profiles.map((g) => ({
                        name: g.name,
                        goals: g.goals,
                        main: g.main,
                        signature: g.signature ? { style: g.signature.style, timesGroupRate: r1(g.signature.vsGroup) } : null,
                        styles: Object.fromEntries(Object.entries(g.styles).filter(([, n]) => n > 0)),
                        assisted: g.assisted,
                        solo: g.solo,
                        clutch: Object.fromEntries(Object.entries(g.clutch).filter(([, n]) => n > 0)),
                        fastestMph: fastest(g)
                    })),
                    ui: {
                        single: Boolean(p),
                        profiles: profiles
                            .filter((g) => g.goals > 0)
                            .sort((x, y) => y.goals - x.goals)
                            .map((g) => ({
                                id: g.playerId,
                                name: g.name,
                                img: g.img,
                                goals: g.goals,
                                main: g.main,
                                signature: g.signature?.style ?? null,
                                styles: (Object.entries(g.styles) as [GoalStyle, number][]).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]),
                                assisted: g.assisted,
                                solo: g.solo,
                                gameWinners: g.clutch.gwg,
                                fastestMph: fastest(g)
                            }))
                    }
                };
            }
        }),

        records: tool({
            description:
                "All-time records: single-game bests (most goals, saves, hardest hit, best rating…), goal records (fastest goal…), game records (biggest win, comebacks) and streaks. Optional `about`: a player name (their records) or a topic word like 'saves', 'speed', 'streak'. Shows record cards with replay links.",
            inputSchema: z.object({ about: z.string().optional() }),
            toModelOutput: forModel,
            execute: async ({ about }) => {
                const o = await getOverview('all');
                const groups: Record<string, Record<string, StatRecord | null>> = { singleGame: o.lineRecords, goals: o.goalRecords, games: o.gameRecords, streaks: o.achievements };
                const all: UiRecord[] = [];
                for (const [g, recs] of Object.entries(groups))
                    for (const [k, r] of Object.entries(recs)) {
                        if (!r) continue;
                        const game = r.game;
                        all.push({
                            id: `${g}.${k}`,
                            label: RECORD_LABEL[g]?.[k] ?? k,
                            group: RECORD_GROUP[g] ?? g,
                            display: r.display,
                            sub: r.sub,
                            who: r.who.map((w) => ({ id: w.id, name: w.name, img: w.img })),
                            game: game ? { id: game.gameId, date: day(game.playedAt), score: `${game.blueScore}–${game.orangeScore}` } : null,
                            watch: r.watch ?? (game ? `/games/${game.gameId}/watch` : null)
                        });
                    }
                let picked: UiRecord[] = [];
                let focus: string | null = null;
                if (about?.trim()) {
                    const p = find(about);
                    if (p) {
                        picked = all.filter((r) => r.who.some((w) => w.id === p.id));
                        focus = p.name;
                    } else {
                        const words = about.toLowerCase().split(/\s+/).map((w) => w.replace(/s$/, '')).filter((w) => w.length >= 3);
                        picked = all.filter((r) => words.some((w) => r.label.toLowerCase().includes(w)));
                        focus = about.trim();
                    }
                }
                const matched = picked.length > 0;
                const shown = matched ? picked : RECORD_HIGHLIGHTS.map((id) => all.find((r) => r.id === id)).filter((r): r is UiRecord => r != null);
                const forModelList = (matched ? picked : all).map((r) => ({ record: r.label, value: r.display, who: r.who.map((w) => w.name).join(', '), ...(r.sub ? { note: r.sub } : {}), ...(r.game ? { date: r.game.date } : {}) }));
                return {
                    ...(about && !matched ? { note: `Nothing matched "${about}", so here is everything.` } : {}),
                    records: forModelList,
                    ui: { focus: matched ? focus : null, shown, all }
                };
            }
        }),

        analysis: tool({
            description:
                'Group-level statistics: whatWins (stats that separate wins from losses, per player), duos (chemistry vs expectation), form (hot/cold), consistency (rating spread), archetypes (playstyle clusters), nights (warm-up/fatigue by game number), scoring (first goal, leads, comebacks, goals by minute), finishing (goals vs xG). Shows a findings card.',
            inputSchema: z.object({ section: z.enum(['whatWins', 'duos', 'form', 'consistency', 'archetypes', 'nights', 'scoring', 'finishing']) }),
            toModelOutput: forModel,
            execute: async ({ section }) => {
                const g = groupContext(a);
                const pc = (k: number, n: number) => (n ? `${Math.round((k / n) * 100)}%` : '–');
                const signed = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(d)}`;
                const ui = (title: string, items: UiFinding[], note?: string) => ({ section, title, note: note ?? null, items });
                switch (section) {
                    case 'whatWins':
                        return {
                            group: g.whatWinsGroup,
                            players: a.wins.players.map((p) => ({ name: p.name, games: p.games, splits: p.splits.map((s) => splitLine(p.name, s)) })),
                            ui: ui(
                                'What wins games',
                                a.wins.players
                                    .filter((p) => p.splits[0])
                                    .map((p) => {
                                        const s = p.splits[0];
                                        return {
                                            who: [whoOf(p.playerId)],
                                            title: `When ${p.name} ${s.more}`,
                                            detail: `${pc(s.above.wins, s.above.games)} wins (${s.above.games}g) vs ${pc(s.below.wins, s.below.games)} (${s.below.games}g)`,
                                            evidence: s.evidence
                                        };
                                    }),
                                a.wins.group[0] ? `Across everyone, the biggest split is ${a.wins.group[0].label.toLowerCase()}` : undefined
                            )
                        };
                    case 'duos':
                        return {
                            duos: g.duos,
                            strengths: a.duos.strengths.map((s) => ({ name: s.name, games: s.games, winPct: r1(s.winRate), skillAdjustedWinPct: r1(s.impact) })),
                            ui: ui(
                                'Duo chemistry',
                                [...a.duos.duos]
                                    .sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || y.games - x.games)
                                    .map((d) => ({
                                        who: [whoOf(d.a.playerId), whoOf(d.b.playerId)],
                                        title: `${d.a.name} + ${d.b.name}`,
                                        detail: `${d.wins}–${d.games - d.wins}${d.vsExpected != null ? `, ${signed(d.vsExpected, 1)} goals/game vs expected` : ''}${d.strength ? ` · ${d.strength}` : ''}${d.friction ? ` · ${d.friction}` : ''}`,
                                        value: d.score == null ? 'too few games' : `${d.score}/100${d.early ? ' (early)' : ''}`,
                                        tone: d.score == null ? 'flat' : d.score >= 55 ? 'up' : d.score <= 45 ? 'down' : 'flat'
                                    }))
                            )
                        };
                    case 'form':
                        return {
                            players: g.players.map((p) => ({ name: p.name, ...p.form })),
                            ui: ui(
                                'Form',
                                a.form.rows
                                    .filter((f) => f.status !== 'new')
                                    .sort((x, y) => y.delta - x.delta)
                                    .map((f) => ({
                                        who: [whoOf(f.playerId)],
                                        title: f.status === 'hot' ? 'On fire' : f.status === 'cold' ? 'In a slump' : 'Steady',
                                        detail: `${f.recent.rating.toFixed(1)} over last ${f.recent.games} vs ${f.before ? f.before.rating.toFixed(1) : '–'} before`,
                                        value: signed(f.delta),
                                        tone: f.status === 'hot' ? 'up' : f.status === 'cold' ? 'down' : 'flat',
                                        evidence: f.evidence
                                    }))
                            )
                        };
                    case 'consistency':
                        return {
                            players: a.form.consistency.map((c) => ({ name: c.name, games: c.games, avg: r2(c.mean), sd: r2(c.sd), floor: r1(c.floor), ceiling: r1(c.ceiling), best: r1(c.max), worst: r1(c.min) })),
                            ui: ui(
                                'Consistency',
                                [...a.form.consistency]
                                    .sort((x, y) => x.sd - y.sd)
                                    .map((c) => ({
                                        who: [whoOf(c.playerId)],
                                        title: `Avg ${c.mean.toFixed(1)} ± ${c.sd.toFixed(2)}`,
                                        detail: `Usual range ${c.floor.toFixed(1)}–${c.ceiling.toFixed(1)} · ${c.games} games`,
                                        value: `±${c.sd.toFixed(2)}`,
                                        tone: 'flat'
                                    })),
                                'Smallest spread first'
                            )
                        };
                    case 'archetypes':
                        return {
                            archetypes: g.archetypes,
                            players: g.players.map((p) => ({ name: p.name, archetype: p.archetype, standout: p.standout })),
                            styleShifts: g.styleShifts,
                            ui: ui(
                                'Playstyles',
                                a.archetypes.archetypes.map((x) => ({ who: x.members.map(whoOf), title: x.name, detail: x.blurb }))
                            )
                        };
                    case 'nights':
                        return {
                            ...g.nights,
                            byGameNumber: a.nights.buckets.map((b) => ({ game: b.label, games: b.games, avgRating: r2(b.rating), vsUsual: r2(b.vsUsual), goalsPerGame: r1(b.goals) })),
                            ui: ui(
                                'Across a night',
                                [
                                    {
                                        title: 'Group trend',
                                        detail: `${signed(a.nights.trend.slope, 2)} rating per game into a night`,
                                        value: signed(a.nights.trend.slope, 2),
                                        tone: a.nights.trend.slope > 0.02 ? 'up' : a.nights.trend.slope < -0.02 ? 'down' : 'flat',
                                        evidence: a.nights.trend.evidence
                                    } as UiFinding,
                                    ...a.nights.players.map(
                                        (p): UiFinding => ({
                                            who: [whoOf(p.playerId)],
                                            title: p.slope > 0 ? 'Warms up' : 'Fades late',
                                            detail: `${p.early.toFixed(1)} early → ${p.late.toFixed(1)} late`,
                                            value: signed(p.slope, 2),
                                            tone: p.slope > 0.02 ? 'up' : p.slope < -0.02 ? 'down' : 'flat',
                                            evidence: p.evidence
                                        })
                                    )
                                ],
                                `${a.nights.nights} nights, ${a.nights.avgLength.toFixed(1)} games on average`
                            )
                        };
                    case 'scoring': {
                        const s = a.scoring;
                        const rate = (title: string, r: { pct: number; n: number }, detail: string): UiFinding => ({ title, detail: `${detail} · ${r.n} games`, value: `${r.pct.toFixed(0)}%`, tone: 'flat' });
                        return {
                            ...g.scoring,
                            ui: ui('How games unfold', [
                                rate('Score first, win', s.firstGoal, 'Team that scores first wins'),
                                rate('Comebacks', s.comeback, 'Teams that went behind and won'),
                                rate('One-goal games', s.oneGoal, 'Decided by a single goal'),
                                rate('Overtime', s.overtime, 'Games that went to OT'),
                                rate('Blue side wins', s.blueWins, 'Share won by blue'),
                                { title: 'Goals per game', detail: 'Both teams', value: s.goalsPerGame.toFixed(1), tone: 'flat' }
                            ])
                        };
                    }
                    case 'finishing':
                        return {
                            players: g.finishing,
                            ui: ui(
                                'Finishing vs xG',
                                [...a.scoring.finishing]
                                    .sort((x, y) => y.diff - x.diff)
                                    .map((f) => ({
                                        who: [whoOf(f.playerId)],
                                        title: `${f.goals} goals from ${f.xg.toFixed(1)} xG`,
                                        detail: `${f.games} games`,
                                        value: `${signed(f.diff, 2)}/g`,
                                        tone: f.diff > 0.05 ? 'up' : f.diff < -0.05 ? 'down' : 'flat',
                                        evidence: f.evidence
                                    }))
                            )
                        };
                }
            }
        }),

        findGoals: tool({
            description: `Search every goal ever scored and build a clip compilation: a card listing each goal (who, how, mph, xG, date) linking into the 3D viewer at that moment, with a "Watch all in 3D" reel button. Use for any "compilation / montage / reel / clips / show me / every / all the … goals" request, and for questions about specific goals (fastest, slowest, luckiest, someone's best). Filters combine (AND). Speeds are ball speed crossing the line in mph. xg = the chance before the strike (0–1), psxg = after the strike (post-shot). Presets: poop = poop shots / soft / trickler / dribbler / slow scrappy goals (${'tagged poop shot, or under 34 mph from a chance under 50% xG, or under 40 mph from under 15% xG'}), sorted slowest first; banger = 60+ mph, fastest first; lucky = under 12% xG or deflected, luckiest first; sitter = 60%+ xG, tap-ins, empty nets. Styles (any of): ${GOAL_STYLE_KEYS.join(', ')}. finish tags (all of): height/side/power/range/angle/strike/touch/build/def/path, e.g. strike:aerial, build:kickoff, def:open, path:ceiling. clutch (any of): gwg (game winner), equalizer, go_ahead, late (last minute, close game), ot (overtime winner). Own goals: with a scorer they're excluded unless ownGoals='only' (then the scorer is who put it in their own net).`,
            inputSchema: z.object({
                scorer: z.string().optional(),
                assister: z.string().optional(),
                teammate: z.string().optional().describe('Scorer had this player on their team'),
                opponent: z.string().optional().describe('Scored against a team with this player'),
                preset: z.enum(GOAL_PRESETS).optional(),
                styles: z.array(z.enum(GOAL_STYLE_KEYS)).optional(),
                finish: z.array(z.enum(FINISH_TAGS)).optional(),
                clutch: z.array(z.enum(CLUTCH_KEYS)).optional(),
                assisted: z.boolean().optional().describe('true = assisted only, false = solo only'),
                minMph: z.number().optional(),
                maxMph: z.number().optional(),
                minXg: z.number().min(0).max(1).optional(),
                maxXg: z.number().min(0).max(1).optional(),
                minPsxg: z.number().min(0).max(1).optional(),
                maxPsxg: z.number().min(0).max(1).optional(),
                ownGoals: z.enum(['include', 'exclude', 'only']).optional(),
                deflected: z.boolean().optional(),
                ...SCOPE,
                sort: z.enum(GOAL_SORTS).optional().describe('Default: recent (or the preset order). luckiest = lowest xG, best_chance = highest xG'),
                limit: z.number().int().min(1).max(50).optional().describe('Rows you see (default 12); the card always carries up to 25 clips')
            }),
            toModelOutput: forModel,
            execute: async (q) => findGoals(ctx, q)
        }),

        findMoments: tool({
            description: `Search every non-goal moment and build a clip compilation card (each clip links into the 3D viewer, plus a "Watch all in 3D" reel button and a per-player tally). Kinds: save, clutch_save (stopped a 50%+ chance or last minute/OT of a close game: "epic/clutch/best saves"), shot, open_net_miss (big chances and open nets missed: "sitters missed"), whiff (swung and missed), costly_whiff (whiff that led to a goal), demo, revenge_demo (demoed back the player who just demoed you), own_goal, bump, flip_reset, air_dribble, flick, musty_flick, double_tap, one_timer, wall_shot, center, pass, pass_chain (team passing plays, 2+ passes), fifty (50/50s), kickoff_fifty (kickoff challenges), hard_hit (hardest touches by ball speed), and rating moments: double_commit, error (mistake leading to a shot/goal), caught_out (caught upfield on a goal), turnover, big_play (the biggest rating swings up), blunder (biggest swings down). player = who did it; target = the other one involved (demo/bump victim, pass receiver, shooter they saved from, 50/50 opponent). biggest = most dangerous save/shot/miss, hardest hit, longest chain, biggest rating swing, quickest revenge. Also answers "who whiffs / misses / demos the most" via byPlayer.`,
            inputSchema: z.object({
                kind: z.enum(MOMENT_KINDS),
                player: z.string().optional(),
                target: z.string().optional(),
                minXg: z.number().min(0).max(1).optional().describe('Saves/shots/misses/whiffs: at least this chance (0–1)'),
                ...SCOPE,
                sort: z.enum(MOMENT_SORTS).optional(),
                limit: z.number().int().min(1).max(50).optional()
            }),
            toModelOutput: forModel,
            execute: async (q) => findMoments(ctx, q)
        }),

        findGames: tool({
            description:
                'Find games: by who played (side = teammates on one side, opponents = the other side, played = anywhere), result for the first side/played player, overtime, comebacks (won from 2+ down), margin, total goals, dates/night/mode; sorted (recent, oldest, biggest_margin = blowouts, closest, most_goals, fewest_goals, longest, best_rating, worst_rating). Returns the record and a games card (each links to its page and the 3D viewer). Game ids it returns can be passed to gameDetail / findGoals / findMoments.',
            inputSchema: z.object({
                side: z.array(z.string()).max(3).optional(),
                opponents: z.array(z.string()).max(3).optional(),
                played: z.array(z.string()).max(6).optional(),
                result: z.enum(['win', 'loss']).optional(),
                overtime: z.boolean().optional(),
                comeback: z.boolean().optional(),
                minMargin: z.number().int().optional(),
                maxMargin: z.number().int().optional(),
                minGoals: z.number().int().optional().describe('Both teams combined'),
                ...SCOPE,
                sort: z.enum(GAME_SORTS).optional(),
                limit: z.number().int().min(1).max(50).optional()
            }),
            toModelOutput: forModel,
            execute: async (q) => findGames(ctx, q)
        }),

        gameDetail: tool({
            description:
                "Everything about ONE game: score, xG, threat share by half (momentum), every goal with clock time, style and speed, each player's box score and rating with their top rating adds/costs, and the biggest plays and worst moments. Shows a game card with every goal and moment linked into the 3D viewer. Pick by gameId, or night (0 = latest) + n (game number in that night, default its last game), or date, or player + pick best/worst. No arguments = the latest game.",
            inputSchema: z.object({
                gameId: z.string().optional(),
                night: z.number().int().min(0).max(200).optional(),
                n: z.number().int().min(1).max(40).optional(),
                date: z.string().optional().describe('YYYY-MM-DD'),
                player: z.string().optional(),
                pick: z.enum(['best', 'worst', 'latest']).optional()
            }),
            toModelOutput: forModel,
            execute: async (q) => gameDetail(ctx, q)
        }),

        headToHead: tool({
            description: 'Two players as OPPONENTS: record, their goals, average rating and demos on each other in those games, and the recent games (card). For as-teammates use pair.',
            inputSchema: z.object({ a: z.string(), b: z.string(), ...SCOPE }),
            toModelOutput: forModel,
            execute: async ({ a: x, b: y, ...scope }) => headToHead(ctx, x, y, scope)
        }),

        playerTrend: tool({
            description: `One stat over time for 1–4 players, per night (default), per game or per month: "is X improving", "Y's saves lately", "rating by night". Stats: ${CATALOG.map((s) => s.slug).join(', ')}. Shows a trend chart.`,
            inputSchema: z.object({
                names: z.array(z.string()).min(1).max(4),
                stat: z.enum(CATALOG.map((s) => s.slug) as [string, ...string[]]),
                by: z.enum(['night', 'game', 'month']).optional(),
                last: z.number().int().min(2).max(40).optional().describe('How many nights/games/months (default 12)')
            }),
            toModelOutput: forModel,
            execute: async ({ names, stat, by, last }) => playerTrend(ctx, names, stat, by ?? 'night', last ?? 12)
        }),

        compare: tool({
            description: 'Compare 2–4 named players on up to 4 stats side by side (same stats as leaderboard; e.g. defense = saves, defThird, behind, lastBack; attack = goals, shots, xg). Shows a board with only those players.',
            inputSchema: z.object({ names: z.array(z.string()).min(2).max(4), stats: z.array(z.enum(STAT_KEYS)).min(1).max(4) }),
            toModelOutput: forModel,
            execute: async ({ names, stats }) => {
                const ps = names.map((n) => ({ n, p: find(n) }));
                const miss = ps.find((x) => !x.p);
                if (miss) return { ...unknown(miss.n), ui: null };
                const ids = new Set(ps.map((x) => x.p!.id));
                const boards = (
                    await Promise.all([...new Set(stats)].map((k) => (FEATURE[k] || k === 'rating' || k === 'winRate' || k === 'skillAdjustedWin' ? featureBoard(k, false) : catalogBoard(k, false))))
                )
                    .filter((b): b is UiBoard => b != null)
                    .map((b): UiBoard => {
                        const rows = [...b.rows.map(({ rank: _r, tied: _t, ...r }) => (void _r, void _t, r)), ...b.few.map((f) => ({ ...f, value: Number.NaN }))].filter((r) => ids.has(r.id));
                        const known = rows.filter((r) => Number.isFinite(r.value));
                        const fromFew = b.few.filter((f) => ids.has(f.id));
                        return { ...b, rows: rank(known), few: fromFew };
                    });
                return {
                    boards: boards.map((b) => ({
                        stat: `${b.label} (${b.unit})`,
                        order: b.asc ? 'lowest is best' : 'highest is best',
                        rows: b.rows.map((r) => ({ name: r.name, games: r.games, value: r.display })),
                        ...(b.few.length ? { tooFewGames: b.few.map((r) => `${r.name} ${r.display} (${r.games}g)`) } : {})
                    })),
                    ui: { boards, focusId: null }
                };
            }
        }),

        rankings: tool({
            description: "Power rankings: everyone's Power (1–99 group overall), its 80% likely range, rank range, chance of being #1, team impact in goals a game. For 'who's the best overall / power rankings / tiers'. Shows a board.",
            inputSchema: z.object({}),
            toModelOutput: forModel,
            execute: async () => {
                const rows = a.power.rows.filter((r) => r.power != null).sort((x, y) => (y.power ?? 0) - (x.power ?? 0));
                const board: UiBoard = {
                    key: 'power',
                    label: 'Power',
                    unit: '1–99',
                    slug: null,
                    asc: false,
                    rows: rank(
                        rows.map((r) => {
                            const b = a.power.bands[r.playerId];
                            return { ...whoOf(r.playerId), games: r.games, value: r.power ?? 0, display: `${r.power}${r.early ? '*' : ''}`, total: b ? `${b.low}–${b.high}` : undefined };
                        })
                    ),
                    few: a.power.rows.filter((r) => r.power == null).map((r) => ({ ...whoOf(r.playerId), games: r.games, display: `needs ${r.needs}` })),
                    minGames: a.power.minGames
                };
                return {
                    note: 'Power is relative to this group. Players whose ranges overlap are too close to call. * = early (few games).',
                    rows: rows.map((r) => {
                        const b = a.power.bands[r.playerId];
                        return { name: whoOf(r.playerId).name, power: r.power, games: r.games, early: r.early || undefined, range80: b ? `${b.low}–${b.high}` : undefined, rankRange: b ? `#${b.rankLow}–#${b.rankHigh}` : undefined, chanceNo1: b ? `${Math.round(b.pTop * 100)}%` : undefined, teamImpact: r2(r.apm) };
                    }),
                    ui: { boards: [board], focusId: null }
                };
            }
        }),

        query: tool({
            description: `General structured query for ANY question no other tool answers exactly (records with conditions, splits, "highest X in a Y", averages by weekday/teammate/opponent, counts). from = playerGames (one row per player per game), games (one row per game) or events (one row per event; ALWAYS filter type). where: [{field, op, value}] ANDed; ops ${QUERY_OPS.join(' ')} (on list fields eq/contains = includes all values, in = includes any). Optional groupBy fields + aggregate [{fn: ${QUERY_FNS.join('|')}, field, as}] (+ having on aliases, e.g. games >= 3 for averages) , orderBy [{field or alias, dir}], select extra columns, limit ≤ 50. A min/max aggregate also returns 'at' (where it happened). Names are matched loosely. Weekday/hour/date are local time. Fields — playerGames: ${fieldList('playerGames').join(', ')}. games: ${fieldList('games').join(', ')}. events: ${fieldList('events').join(', ')}. Call describeData for field meanings and examples. Shows a table card with game links (events also get a "Watch all in 3D" reel).`,
            inputSchema: z.object({
                from: z.enum(QUERY_SETS),
                where: z.array(z.object({ field: z.string(), op: z.enum(QUERY_OPS), value: z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))]) })).max(20).optional(),
                groupBy: z.array(z.string()).max(4).optional(),
                aggregate: z.array(z.object({ fn: z.enum(QUERY_FNS), field: z.string().optional(), as: z.string() })).max(8).optional(),
                having: z.array(z.object({ field: z.string(), op: z.enum(QUERY_OPS), value: z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))]) })).max(6).optional(),
                orderBy: z.array(z.object({ field: z.string(), dir: z.enum(['asc', 'desc']) })).max(4).optional(),
                select: z.array(z.string()).max(12).optional(),
                limit: z.number().int().min(1).max(50).optional(),
                title: z.string().optional().describe('Short card title, e.g. "Highest rating in a loss"')
            }),
            toModelOutput: forModel,
            execute: async (q) => runQuery(ctx, tz, q)
        }),

        describeData: tool({
            description: 'Field meanings, ops and worked examples for the query tool. Call it when unsure which field or shape to use. No card.',
            inputSchema: z.object({ from: z.enum(QUERY_SETS).optional() }),
            toModelOutput: forModel,
            execute: async ({ from }) => ({
                ops: 'eq ne gt gte lt lte in contains. Booleans as true/false. Dates YYYY-MM-DD. weekday Mon..Sun. Lists (teammates, opponents, tags, clutch, blue, orange, winners, losers, players): eq/contains = has all, in = has any, ne = has none.',
                timeZone: tz,
                fields: from ? { [from]: describeFields(from) } : Object.fromEntries(QUERY_SETS.map((s) => [s, describeFields(s)])),
                examples: QUERY_EXAMPLES,
                ui: null
            })
        }),

        streaks: tool({
            description: "One player's streaks (longest and current win/loss streaks, scoring streaks, games rated 7+ in a row, goal droughts) and career highs (most goals/assists/saves/demos in a game, best and worst rating) with dates. Shows a card.",
            inputSchema: z.object({ name: z.string() }),
            toModelOutput: forModel,
            execute: async ({ name }) => playerStreaks(ctx, name)
        })
    };
}

export type ChatTools = ReturnType<typeof buildTools>;
