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
import { duoLine, groupContext, nightContext, playerContext, r1, r2, splitLine } from './context';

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
const day = (d: Date) => d.toISOString().slice(0, 10);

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

/* ───────────────────────── tools ───────────────────────── */

export function buildTools(a: Analysis) {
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
        })
    };
}

export type ChatTools = ReturnType<typeof buildTools>;
