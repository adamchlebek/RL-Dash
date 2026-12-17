/**
 * Group-level insights that need whole-history context:
 *  - sessions (a night of games) and the series inside them
 *  - goal profiles: how each player scores
 *  - duos & head-to-head
 *
 * Everything is computed from a light query over games + player lines, so it
 * stays cheap for thousands of games.
 */
import { cache } from 'react';
import { prisma } from './prisma';
import { FINISH, GOAL_STYLES, VICTIM_STYLES, tagValue, type FinishDim, type GoalShot, type GoalStyle, type VictimStyle } from './goalStyle';
import { addRating, emptyRatingSums, playerRating, pooledSdFromSums, rateGame, type RatingSums } from './rating';
import { getRatingCalibration } from './ratingCalibration';
import { getChemistry } from './chemistryQueries';
import { cached } from './cache';

/** A gap longer than this between games starts a new session. */
export const SESSION_GAP_MIN = 60;

export interface LitePlayer {
    gpId: string;
    playerId: string;
    name: string;
    img: string | null;
    team: number;
    won: boolean;
    mvp: boolean;
    goals: number;
    assists: number;
    saves: number;
    score: number;
    rating: number | null;
}

export interface LiteGame {
    id: string;
    playedAt: Date;
    teamSize: number;
    blueScore: number;
    orangeScore: number;
    winner: number;
    overtime: boolean;
    players: LitePlayer[];
}

export interface Series {
    /** 1-based among the night's series (finished or unfinished); 0 for a single game. */
    index: number;
    games: LiteGame[];
    /** Side A = whoever was blue in the first game. */
    sideA: string[];
    sideB: string[];
    winsA: number;
    winsB: number;
    /** 'A' | 'B' once a side has SERIES_WINS wins; null for a single game or an unfinished series. */
    winner: 'A' | 'B' | null;
    /** A finished series won without dropping a game (2-0). */
    sweep: boolean;
    /** best-of-3 played out; 'unfinished' (two games, 1-1, then the lineups changed or the night ended); 'single' (one game with this lineup). */
    kind: 'series' | 'unfinished' | 'single';
}

/** Series are best of 3: first side to two wins takes it. */
export const SERIES_WINS = 2;

export interface SessionPlayer {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    wins: number;
    seriesPlayed: number;
    seriesWon: number;
    seriesLost: number;
    sweeps: number;
    swept: number;
    goals: number;
    assists: number;
    saves: number;
    mvps: number;
    rating: number | null;
}

export interface Session {
    /** Id of the first game; stable and linkable. */
    id: string;
    start: Date;
    end: Date;
    games: LiteGame[];
    series: Series[];
    players: SessionPlayer[];
    /** Best single game rating of the night. */
    star: { playerId: string; gameId: string; rating: number } | null;
}

const loadGames = cache(async (): Promise<LiteGame[]> => {
    const rows = await prisma.game.findMany({
        orderBy: { playedAt: 'asc' },
        select: {
            id: true,
            playedAt: true,
            teamSize: true,
            blueScore: true,
            orangeScore: true,
            winner: true,
            overtime: true,
            players: {
                select: {
                    id: true,
                    playerId: true,
                    name: true,
                    team: true,
                    won: true,
                    mvp: true,
                    goals: true,
                    assists: true,
                    saves: true,
                    score: true,
                    rating: true,
                    player: { select: { name: true, imageUrl: true } }
                }
            }
        }
    });
    return rows.map((g) => ({
        ...g,
        players: g.players.map((p) => ({
            gpId: p.id,
            playerId: p.playerId,
            name: p.player.name,
            img: p.player.imageUrl,
            team: p.team,
            won: p.won,
            mvp: p.mvp,
            goals: p.goals,
            assists: p.assists,
            saves: p.saves,
            score: p.score,
            rating: p.rating
        }))
    }));
});

const side = (g: LiteGame, team: number) =>
    g.players
        .filter((p) => p.team === team)
        .map((p) => p.playerId)
        .sort();
const lineupKey = (g: LiteGame) => [side(g, 0).join(','), side(g, 1).join(',')].sort().join(' vs ');

/**
 * Back-to-back games with the same lineups (either colour) are played as best-of-3 series: a
 * series ends the moment one side has SERIES_WINS wins, and the next game with the same lineups
 * starts a new one (so four straight wins are two 2-0 sweeps, not a 4-0). What's left when the
 * lineups change or the night ends is a single game (one game) or an unfinished series (1-1).
 */
function buildSeries(games: LiteGame[]): Series[] {
    const out: Series[] = [];
    for (const g of games) {
        const last = out.at(-1);
        const open = last && last.winner == null && lineupKey(last.games[0]) === lineupKey(g);
        const s: Series = open
            ? last
            : { index: out.length + 1, games: [], sideA: side(g, 0), sideB: side(g, 1), winsA: 0, winsB: 0, winner: null, sweep: false, kind: 'single' };
        if (!open) out.push(s);
        s.games.push(g);
        if (side(g, g.winner).join(',') === s.sideA.join(',')) s.winsA++;
        else s.winsB++;
        if (s.winsA >= SERIES_WINS) s.winner = 'A';
        else if (s.winsB >= SERIES_WINS) s.winner = 'B';
    }
    let n = 0;
    for (const s of out) {
        s.kind = s.winner ? 'series' : s.games.length >= 2 ? 'unfinished' : 'single';
        s.sweep = !!s.winner && (s.winsA === 0 || s.winsB === 0);
        // Single games aren't numbered as series.
        s.index = s.kind === 'single' ? 0 : ++n;
    }
    return out;
}

function summarize(games: LiteGame[], series: Series[]): Pick<Session, 'players' | 'star'> {
    const map = new Map<string, SessionPlayer & { ratingSum: number; ratingN: number }>();
    let star: Session['star'] = null;
    for (const g of games)
        for (const p of g.players) {
            let s = map.get(p.playerId);
            if (!s)
                map.set(
                    p.playerId,
                    (s = {
                        playerId: p.playerId,
                        name: p.name,
                        img: p.img,
                        games: 0,
                        wins: 0,
                        seriesPlayed: 0,
                        seriesWon: 0,
                        seriesLost: 0,
                        sweeps: 0,
                        swept: 0,
                        goals: 0,
                        assists: 0,
                        saves: 0,
                        mvps: 0,
                        rating: null,
                        ratingSum: 0,
                        ratingN: 0
                    })
                );
            s.games++;
            if (p.won) s.wins++;
            if (p.mvp) s.mvps++;
            s.goals += p.goals;
            s.assists += p.assists;
            s.saves += p.saves;
            if (p.rating != null) {
                s.ratingSum += p.rating;
                s.ratingN++;
                if (!star || p.rating > star.rating) star = { playerId: p.playerId, gameId: g.id, rating: p.rating };
            }
        }
    // Series records count finished best-of-3s only (single games and unfinished ones don't).
    for (const sr of series.filter((x) => x.kind === 'series'))
        for (const [ids, mine] of [
            [sr.sideA, 'A'],
            [sr.sideB, 'B']
        ] as const)
            for (const id of ids) {
                const s = map.get(id)!;
                s.seriesPlayed++;
                if (sr.winner === mine) s.seriesWon++;
                else if (sr.winner) s.seriesLost++;
                if (sr.sweep && sr.winner === mine) s.sweeps++;
                if (sr.sweep && sr.winner && sr.winner !== mine) s.swept++;
            }

    const players = [...map.values()].map(({ ratingSum, ratingN, ...p }) => ({
        ...p,
        rating: ratingN ? Math.round((ratingSum / ratingN) * 100) / 100 : null
    }));

    players.sort((a, b) => b.seriesWon - b.seriesLost - (a.seriesWon - a.seriesLost) || b.wins - a.wins);
    return { players, star };
}

const getSessionsUncached = cache(async (): Promise<Session[]> => {
    const games = await loadGames();
    const groups: LiteGame[][] = [];
    for (const g of games) {
        const last = groups.at(-1)?.at(-1);
        if (last && g.playedAt.getTime() - last.playedAt.getTime() <= SESSION_GAP_MIN * 60_000) groups.at(-1)!.push(g);
        else groups.push([g]);
    }
    return groups
        .map((gs) => {
            const series = buildSeries(gs);
            return {
                id: gs[0].id,
                start: gs[0].playedAt,
                end: gs.at(-1)!.playedAt,
                games: gs,
                series,
                ...summarize(gs, series)
            };
        })
        .reverse();
});

export async function getSession(id: string): Promise<Session | null> {
    return (await getSessions()).find((s) => s.id === id || s.games.some((g) => g.id === id)) ?? null;
}

export interface SeriesCareer {
    playerId: string;
    name: string;
    img: string | null;
    sessions: number;
    seriesPlayed: number;
    seriesWon: number;
    seriesLost: number;
    sweeps: number;
    swept: number;
}

/** Each player's series record across every session. */
async function getSeriesCareersUncached(): Promise<SeriesCareer[]> {
    const map = new Map<string, SeriesCareer>();
    for (const s of await getSessions())
        for (const p of s.players) {
            let c = map.get(p.playerId);
            if (!c)
                map.set(
                    p.playerId,
                    (c = { playerId: p.playerId, name: p.name, img: p.img, sessions: 0, seriesPlayed: 0, seriesWon: 0, seriesLost: 0, sweeps: 0, swept: 0 })
                );
            c.sessions++;
            c.seriesPlayed += p.seriesPlayed;
            c.seriesWon += p.seriesWon;
            c.seriesLost += p.seriesLost;
            c.sweeps += p.sweeps;
            c.swept += p.swept;
        }
    return [...map.values()].sort((a, b) => b.seriesWon - b.seriesLost - (a.seriesWon - a.seriesLost));
}

// ───────────────────────── goal profiles ─────────────────────────

export type FinishCounts = { [D in FinishDim]: Partial<Record<keyof (typeof FINISH)[D]['values'], number>> };

/** A finish trait (e.g. height:high) this player shows far more than the group. */
export interface FinishTrait {
    dim: FinishDim;
    value: string;
    n: number;
    /** Share of their goals with this dimension tracked. */
    share: number;
    vsGroup: number;
}

export interface GoalProfile {
    playerId: string;
    name: string;
    img: string | null;
    goals: number;
    styles: Record<GoalStyle, number>;
    buildup: { counter_attack: number; sustained_pressure: number; other: number };
    assisted: number;
    solo: number;
    clutch: { gwg: number; equalizer: number; go_ahead: number; late: number; ot: number };
    /** Most common style. */
    main: GoalStyle | null;
    /** Style this player scores far more often than the group (2+ goals). */
    signature: { style: GoalStyle; share: number; vsGroup: number } | null;
    /** Finish dimensions: how many goals had each value (height:low, side:far, …). */
    finish: FinishCounts;
    /** Goals with shot tracking (strike speed, flight, defenders). */
    tracked: number;
    /** Average / hardest ball speed off the strike (uu/s), first-time and flip-shot counts. */
    strike: { avg: number | null; max: number | null; firstTime: number; touchKnown: number; flip: number };
    /** Finish traits far above the group's rate (2+ goals, ≥1.3×), strongest first. */
    traits: FinishTrait[];
    /** Submarines, bounce shots and poop shots they scored, and whom on. */
    victims: Record<VictimStyle, { n: number; on: { playerId: string; name: string; n: number }[] }>;
    /** Times they were on the receiving end of each (as the defender). */
    received: Record<VictimStyle, number>;
    /** Each goal, newest first, for linking into the 3D viewer. */
    list: {
        gameId: string;
        time: number;
        style: GoalStyle;
        /** Ball speed at the goal line (uu/s). */
        speed: number | null;
        /** Ball speed off the strike (uu/s). */
        strikeSpeed: number | null;
        tags: string[];
        /** Where it crossed the line, from the shooter's view: x −1 (left post) … 1 (right post), z in uu. */
        net: { x: number; z: number } | null;
        /** Defender on the receiving end of a submarine / bounce / poop. */
        victims: { style: VictimStyle; name: string }[];
    }[];
}

/** Goal mouth half-width and crossbar height (uu). */
export const GOAL_HALF_WIDTH = 892.755;
export const GOAL_HEIGHT = 642.775;

/**
 * Where the ball crossed the goal line, seen from the shooter. Rocket League's
 * +x is on blue's left when facing the orange goal (blue's "right corner"
 * kickoff is at x = −2048), so blue shots flip x and orange shots keep it.
 */
function netSpot(x: number | null, z: number | null, team: number | null): GoalProfile['list'][number]['net'] {
    if (x == null || z == null || team == null) return null;
    const across = (team === 0 ? -x : x) / GOAL_HALF_WIDTH;
    return { x: Math.max(-1, Math.min(1, across)), z: Math.max(0, Math.min(GOAL_HEIGHT, z)) };
}

const emptyFinish = (): FinishCounts =>
    Object.fromEntries((Object.keys(FINISH) as FinishDim[]).map((d) => [d, {}])) as FinishCounts;
const emptyVictims = (): GoalProfile['victims'] =>
    Object.fromEntries(VICTIM_STYLES.map((v) => [v, { n: 0, on: [] }])) as unknown as GoalProfile['victims'];

/** Shared goal load: every goal with its scorer, plus victim game-player → player names. */
const loadGoals = cache(async () => {
    const goals = await prisma.gameEvent.findMany({
        where: { type: 'goal', playerId: { not: null } },
        orderBy: [{ game: { playedAt: 'desc' } }, { time: 'asc' }],
        select: {
            gameId: true,
            time: true,
            value: true,
            tags: true,
            team: true,
            ballX: true,
            ballZ: true,
            data: true,
            player: { select: { playerId: true, player: { select: { name: true, imageUrl: true } } } }
        }
    });
    const victimIds = new Set<string>();
    for (const g of goals) for (const id of Object.values(goalVictims(g.data))) if (id) victimIds.add(id);
    const gps = victimIds.size
        ? await prisma.gamePlayer.findMany({
              where: { id: { in: [...victimIds] } },
              select: { id: true, playerId: true, player: { select: { name: true, imageUrl: true } } }
          })
        : [];
    const victimOf = new Map(gps.map((p) => [p.id, { playerId: p.playerId, name: p.player.name, img: p.player.imageUrl }]));
    return { goals, victimOf };
});

function goalVictims(data: unknown): Partial<Record<VictimStyle, string | null>> {
    return ((data as { victim?: Partial<Record<VictimStyle, string | null>> } | null)?.victim ?? {}) as Partial<Record<VictimStyle, string | null>>;
}

const getGoalProfilesUncached = cache(async (): Promise<GoalProfile[]> => {
    const { goals, victimOf } = await loadGoals();
    const empty = () => Object.fromEntries(Object.keys(GOAL_STYLES).map((k) => [k, 0])) as Record<GoalStyle, number>;
    const group = empty();
    const groupFinish = emptyFinish();
    const map = new Map<string, GoalProfile>();
    const speeds = new Map<string, number[]>();
    const receivedBy = new Map<string, number>();
    for (const g of goals) {
        if (!g.player) continue;
        const pid = g.player.playerId;
        let p = map.get(pid);
        if (!p)
            map.set(
                pid,
                (p = {
                    playerId: pid,
                    name: g.player.player.name,
                    img: g.player.player.imageUrl,
                    goals: 0,
                    styles: empty(),
                    buildup: { counter_attack: 0, sustained_pressure: 0, other: 0 },
                    assisted: 0,
                    solo: 0,
                    clutch: { gwg: 0, equalizer: 0, go_ahead: 0, late: 0, ot: 0 },
                    main: null,
                    signature: null,
                    finish: emptyFinish(),
                    tracked: 0,
                    strike: { avg: null, max: null, firstTime: 0, touchKnown: 0, flip: 0 },
                    traits: [],
                    victims: emptyVictims(),
                    received: { submarine: 0, bounce: 0, poop: 0 },
                    list: []
                })
            );
        const raw = g.tags.find((t) => t.startsWith('style:'))?.slice(6);
        const style = (raw && raw in GOAL_STYLES ? raw : 'ground') as GoalStyle;
        p.goals++;
        p.styles[style]++;
        group[style]++;
        const b = g.tags[0] as keyof GoalProfile['buildup'];
        if (b in p.buildup) p.buildup[b]++;
        if (g.tags.includes('assisted')) p.assisted++;
        if (g.tags.includes('solo')) p.solo++;
        for (const t of g.tags)
            if (t.startsWith('clutch:')) {
                const c = t.slice(7) as keyof GoalProfile['clutch'];
                if (c in p.clutch) p.clutch[c]++;
            }
        for (const d of Object.keys(FINISH) as FinishDim[]) {
            const v = tagValue(g.tags, d);
            if (!v) continue;
            const mine = p.finish[d] as Record<string, number>;
            const all = groupFinish[d] as Record<string, number>;
            mine[v] = (mine[v] ?? 0) + 1;
            all[v] = (all[v] ?? 0) + 1;
        }
        const shot = (g.data as { shot?: GoalShot | null } | null)?.shot ?? null;
        if (shot) {
            p.tracked++;
            const list = speeds.get(pid) ?? [];
            list.push(shot.speedOut);
            speeds.set(pid, list);
        }
        const touch = tagValue(g.tags, 'touch');
        if (touch) p.strike.touchKnown++;
        if (touch === 'first') p.strike.firstTime++;
        if (g.tags.includes('tech:flip')) p.strike.flip++;
        const victims: GoalProfile['list'][number]['victims'] = [];
        for (const [v, id] of Object.entries(goalVictims(g.data)) as [VictimStyle, string | null][]) {
            const who = id ? victimOf.get(id) : undefined;
            if (who) receivedBy.set(`${who.playerId}:${v}`, (receivedBy.get(`${who.playerId}:${v}`) ?? 0) + 1);
            const slot = p.victims[v];
            if (!slot) continue;
            slot.n++;
            if (who) {
                victims.push({ style: v, name: who.name });
                const row = slot.on.find((o) => o.playerId === who.playerId);
                if (row) row.n++;
                else slot.on.push({ playerId: who.playerId, name: who.name, n: 1 });
            }
        }
        p.list.push({
            gameId: g.gameId,
            time: g.time,
            style,
            speed: g.value,
            strikeSpeed: shot?.speedOut ?? null,
            tags: g.tags,
            net: netSpot(g.ballX, g.ballZ, g.team),
            victims
        });
    }
    const total = Object.values(group).reduce((a, b) => a + b, 0) || 1;
    const dimTotal = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
    for (const p of map.values()) {
        const ranked = (Object.entries(p.styles) as [GoalStyle, number][]).sort((a, b) => b[1] - a[1]);
        p.main = ranked[0]?.[1] ? ranked[0][0] : null;
        let best: GoalProfile['signature'] = null;
        for (const [style, count] of ranked) {
            if (count < 2 || style === 'ground' || style === 'placed') continue;
            const share = count / p.goals;
            const vsGroup = share / (group[style] / total);
            if (vsGroup > 1.2 && (!best || vsGroup > best.vsGroup)) best = { style, share, vsGroup };
        }
        p.signature = best;
        const sp = speeds.get(p.playerId) ?? [];
        if (sp.length) {
            p.strike.avg = sp.reduce((a, b) => a + b, 0) / sp.length;
            p.strike.max = Math.max(...sp);
        }
        const traits: FinishTrait[] = [];
        for (const d of Object.keys(FINISH) as FinishDim[]) {
            const mine = p.finish[d] as Record<string, number>;
            const all = groupFinish[d] as Record<string, number>;
            const n = dimTotal(mine);
            const gn = dimTotal(all);
            if (n < 3 || !gn) continue;
            for (const [value, count] of Object.entries(mine)) {
                if (count < 2) continue;
                const share = count / n;
                const vsGroup = share / ((all[value] ?? 0) / gn);
                // A trait has to be both distinctive and a real habit (a third of their goals).
                if (vsGroup >= 1.3 && share >= 0.33) traits.push({ dim: d, value, n: count, share, vsGroup });
            }
        }
        p.traits = traits.sort((a, b) => b.vsGroup - a.vsGroup).slice(0, 3);
        for (const v of VICTIM_STYLES) {
            p.victims[v].on.sort((a, b) => b.n - a.n);
            p.received[v] = receivedBy.get(`${p.playerId}:${v}`) ?? 0;
        }
    }
    return [...map.values()].sort((a, b) => b.goals - a.goals);
});

/** "On the receiving end": everyone who has been subbed, bounced over or poop-shotted, and by whom. */
export interface StyleVictim {
    playerId: string;
    name: string;
    img: string | null;
    total: number;
    by: Record<VictimStyle, { n: number; scorers: { playerId: string; name: string; n: number }[] }>;
}

const getStyleVictimsUncached = cache(async (): Promise<StyleVictim[]> => {
    const { goals, victimOf } = await loadGoals();
    const map = new Map<string, StyleVictim>();
    for (const g of goals) {
        if (!g.player) continue;
        for (const [v, id] of Object.entries(goalVictims(g.data)) as [VictimStyle, string | null][]) {
            const who = id ? victimOf.get(id) : undefined;
            if (!who || !VICTIM_STYLES.includes(v)) continue;
            let row = map.get(who.playerId);
            if (!row)
                map.set(
                    who.playerId,
                    (row = {
                        playerId: who.playerId,
                        name: who.name,
                        img: who.img,
                        total: 0,
                        by: Object.fromEntries(VICTIM_STYLES.map((s) => [s, { n: 0, scorers: [] }])) as unknown as StyleVictim['by']
                    })
                );
            row.total++;
            const slot = row.by[v];
            slot.n++;
            const s = slot.scorers.find((x) => x.playerId === g.player!.playerId);
            if (s) s.n++;
            else slot.scorers.push({ playerId: g.player.playerId, name: g.player.player.name, n: 1 });
        }
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
});

// ───────────────────────── duos & rivals ─────────────────────────

export interface Pairing {
    a: { playerId: string; name: string; img: string | null };
    b: { playerId: string; name: string; img: string | null };
    games: number;
    /** Together: wins as teammates. Against: wins by `a`. */
    wins: number;
    goalsFor: number;
    goalsAgainst: number;
    /** Each player's rating in these games minus their overall average. */
    ratingDeltaA: number | null;
    ratingDeltaB: number | null;
    /** Teammates only: their chemistry (chemistry.ts; the mode they've played most together). */
    chemistry: { score: number | null; early: boolean; vsExpected: number | null; strength: string | null; friction: string | null } | null;
}

const getPairingsUncached = cache(async (): Promise<{ together: Pairing[]; against: Pairing[] }> => {
    const [games, chem] = await Promise.all([loadGames(), getChemistry()]);
    const chemOf = (a: string, b: string): Pairing['chemistry'] => {
        const d = chem.duos
            .filter((x) => (x.players[0].playerId === a && x.players[1].playerId === b) || (x.players[0].playerId === b && x.players[1].playerId === a))
            .sort((x, y) => y.games - x.games)[0];
        return d ? { score: d.score, early: d.early, vsExpected: d.vsExpected, strength: d.strength?.text ?? null, friction: d.friction?.text ?? null } : null;
    };
    const overall = new Map<string, { s: number; n: number }>();
    for (const g of games)
        for (const p of g.players)
            if (p.rating != null) {
                const o = overall.get(p.playerId) ?? { s: 0, n: 0 };
                o.s += p.rating;
                o.n++;
                overall.set(p.playerId, o);
            }
    const avg = (id: string) => {
        const o = overall.get(id);
        return o?.n ? o.s / o.n : null;
    };

    type Acc = Pairing & { ra: number; na: number; rb: number; nb: number };
    const together = new Map<string, Acc>();
    const against = new Map<string, Acc>();
    const who = (p: LitePlayer) => ({ playerId: p.playerId, name: p.name, img: p.img });
    const get = (m: Map<string, Acc>, x: LitePlayer, y: LitePlayer) => {
        const k = `${x.playerId}|${y.playerId}`;
        let a = m.get(k);
        if (!a) m.set(k, (a = { a: who(x), b: who(y), games: 0, wins: 0, goalsFor: 0, goalsAgainst: 0, ratingDeltaA: null, ratingDeltaB: null, chemistry: null, ra: 0, na: 0, rb: 0, nb: 0 }));
        return a;
    };
    const addRatings = (acc: Acc, x: LitePlayer, y: LitePlayer) => {
        if (x.rating != null) {
            acc.ra += x.rating;
            acc.na++;
        }
        if (y.rating != null) {
            acc.rb += y.rating;
            acc.nb++;
        }
    };

    for (const g of games) {
        const score = [g.blueScore, g.orangeScore];
        for (const x of g.players)
            for (const y of g.players) {
                if (x.playerId === y.playerId) continue;
                if (x.team === y.team) {
                    if (x.playerId > y.playerId) continue;
                    const acc = get(together, x, y);
                    acc.games++;
                    if (x.won) acc.wins++;
                    acc.goalsFor += score[x.team];
                    acc.goalsAgainst += score[1 - x.team];
                    addRatings(acc, x, y);
                } else {
                    const acc = get(against, x, y);
                    acc.games++;
                    if (x.won) acc.wins++;
                    acc.goalsFor += score[x.team];
                    acc.goalsAgainst += score[y.team];
                    addRatings(acc, x, y);
                }
            }
    }
    const finish = (m: Map<string, Acc>): Pairing[] =>
        [...m.values()]
            .map(({ ra, na, rb, nb, ...p }) => {
                const oa = avg(p.a.playerId);
                const ob = avg(p.b.playerId);
                return {
                    ...p,
                    ratingDeltaA: na && oa != null ? Math.round((ra / na - oa) * 100) / 100 : null,
                    ratingDeltaB: nb && ob != null ? Math.round((rb / nb - ob) * 100) / 100 : null
                };
            })
            .sort((a, b) => b.games - a.games);
    return { together: finish(together).map((p) => ({ ...p, chemistry: chemOf(p.a.playerId, p.b.playerId) })), against: finish(against) };
});

// ───────────────────────── one night, in depth ─────────────────────────

export interface NightGoal {
    gameId: string;
    /** Replay seconds, for watchHref. */
    time: number;
    /** GamePlayer id of the scorer. */
    gpId: string;
    playerId: string;
    name: string;
    img: string | null;
    team: number;
    style: GoalStyle;
    /** Extra style tags after the primary one (musty, kickoff, empty_net). */
    extras: string[];
    clutch: string[];
    buildup: string | null;
    assisted: boolean;
    /** Ball speed at the goal line, uu/s. */
    speed: number | null;
}

export interface NightLine {
    gpId: string;
    gameId: string;
    playerId: string;
    demos: number;
    demosTaken: number;
    concededLastBack: number;
    caughtAhead: number;
    concededLowBoost: number;
    timeShadowDefense: number;
    kickoffGoals: number;
    counterGoals: number;
    winningGoals: number;
    equalizers: number;
    clutchGoals: number;
    otGoals: number;
    longestCarry: number;
    carryTime: number;
    doubleTaps: number;
    mustyFlicks: number;
    flipResets: number;
    longestFirstMan: number;
    shots: number;
    trackedTime: number;
    timeZeroBoost: number;
}

export interface SessionDetail {
    /** Per game id. */
    games: Record<string, { comeback: boolean; maxDeficit: number; mapName: string | null; duration: number }>;
    lines: NightLine[];
    goals: NightGoal[];
}

/** The heavier per-night data the recap page needs on top of a Session. */
async function getSessionDetailUncached(session: Session): Promise<SessionDetail> {
    const ids = session.games.map((g) => g.id);
    const [games, lines, goals] = await Promise.all([
        prisma.game.findMany({
            where: { id: { in: ids } },
            select: { id: true, comeback: true, maxDeficit: true, mapName: true, duration: true }
        }),
        prisma.gamePlayer.findMany({
            where: { gameId: { in: ids } },
            select: {
                id: true,
                gameId: true,
                playerId: true,
                demos: true,
                demosTaken: true,
                concededLastBack: true,
                caughtAhead: true,
                concededLowBoost: true,
                timeShadowDefense: true,
                kickoffGoals: true,
                counterGoals: true,
                winningGoals: true,
                equalizers: true,
                clutchGoals: true,
                otGoals: true,
                longestCarry: true,
                carryTime: true,
                doubleTaps: true,
                mustyFlicks: true,
                flipResets: true,
                longestFirstMan: true,
                shots: true,
                trackedTime: true,
                timeZeroBoost: true
            }
        }),
        prisma.gameEvent.findMany({
            where: { gameId: { in: ids }, type: 'goal', playerId: { not: null } },
            orderBy: { time: 'asc' },
            select: {
                gameId: true,
                time: true,
                value: true,
                tags: true,
                team: true,
                player: { select: { id: true, playerId: true, team: true, player: { select: { name: true, imageUrl: true } } } }
            }
        })
    ]);
    const order = new Map(ids.map((id, i) => [id, i]));
    return {
        games: Object.fromEntries(games.map(({ id, ...g }) => [id, g])),
        lines: lines.map(({ id, ...l }) => ({ gpId: id, ...l })),
        goals: goals
            .filter((g) => g.player)
            .sort((a, b) => order.get(a.gameId)! - order.get(b.gameId)! || a.time - b.time)
            .map((g) => {
                const styles = g.tags.filter((t) => t.startsWith('style:')).map((t) => t.slice(6));
                const style = (styles[0] && styles[0] in GOAL_STYLES ? styles[0] : 'ground') as GoalStyle;
                return {
                    gameId: g.gameId,
                    time: g.time,
                    gpId: g.player!.id,
                    playerId: g.player!.playerId,
                    name: g.player!.player.name,
                    img: g.player!.player.imageUrl,
                    team: g.team ?? g.player!.team,
                    style,
                    extras: styles.slice(1),
                    clutch: g.tags.filter((t) => t.startsWith('clutch:')).map((t) => t.slice(7)),
                    buildup: g.tags[0] && !g.tags[0].includes(':') ? g.tags[0] : null,
                    assisted: g.tags.includes('assisted'),
                    speed: g.value
                };
            })
    };
}

// ───────────────────────── rating breakdown ─────────────────────────

export interface RatingRow {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    /** Average match rating out of 10 (plain mean over their games; playerRating). */
    rating: number;
    /** One standard error of `rating` (playerRating, the group's pooled game-to-game SD). */
    se: number;
    /** `rating` ± 1.96 × se, for the interval bar. */
    low: number;
    high: number;
    /** Few games (RATING_EARLY_GAMES or fewer). */
    early: boolean;
    /** Average points per game each event added or cost, by RATING_EVENTS key. */
    events: Record<string, number>;
    /** Average total of the positives / negatives per game. */
    plus: number;
    minus: number;
    best: { gameId: string; rating: number } | null;
    worst: { gameId: string; rating: number } | null;
    /** Last five ratings, oldest first. */
    form: number[];
    /** The same last five games, for linking each pill to its game. */
    formGames: { gameId: string; rating: number }[];
}

/**
 * Every player-game of a mode rated with the live calibration, oldest first
 * (per request). The rating breakdown averages these; Power's bootstrap and
 * the rating health check resample them per game.
 */
export const loadRatedLines = cache(async (teamSize?: number) => {
    const cal = await getRatingCalibration();
    const lines = await prisma.gamePlayer.findMany({
        where: teamSize ? { game: { teamSize } } : {},
        orderBy: { game: { playedAt: 'asc' } },
        select: {
            gameId: true,
            playerId: true,
            team: true,
            won: true,
            mvp: true,
            goals: true,
            assists: true,
            saves: true,
            shots: true,
            xg: true,
            passes: true,
            fiftyWins: true,
            fiftyLosses: true,
            demos: true,
            demosTaken: true,
            winningGoals: true,
            equalizers: true,
            concededLastBack: true,
            caughtAhead: true,
            concededLowBoost: true,
            whiffs: true,
            ratingParts: true,
            game: { select: { duration: true, teamSize: true } },
            player: { select: { name: true, imageUrl: true } }
        }
    });
    return lines.map((l) => ({ line: l, res: rateGame(l, l.game.duration, cal) }));
});

/** Every player's average rating out of 10 and what pushed it up or down. `teamSize` filters by mode (cached per request). */
const getRatingBreakdownUncached = cache(async (teamSize?: number): Promise<RatingRow[]> => {
    const rated = await loadRatedLines(teamSize);
    type Acc = RatingRow & { s: RatingSums; ratings: number[]; ids: string[] };
    const map = new Map<string, Acc>();
    for (const { line: l, res } of rated) {
        let r = map.get(l.playerId);
        if (!r) {
            r = { playerId: l.playerId, name: l.player.name, img: l.player.imageUrl, games: 0, rating: 0, se: 0, low: 0, high: 0, early: false, events: {}, plus: 0, minus: 0, best: null, worst: null, form: [], formGames: [], s: emptyRatingSums(), ratings: [], ids: [] };
            map.set(l.playerId, r);
        }
        addRating(r.s, res.rating);
        r.ratings.push(res.rating);
        r.ids.push(l.gameId);
        for (const x of [...res.plus, ...res.minus]) r.events[x.key] = (r.events[x.key] ?? 0) + x.points;
        r.plus += res.plus.reduce((t, x) => t + x.points, 0);
        r.minus += res.minus.reduce((t, x) => t + x.points, 0);
        if (!r.best || res.rating > r.best.rating) r.best = { gameId: l.gameId, rating: res.rating };
        if (!r.worst || res.rating < r.worst.rating) r.worst = { gameId: l.gameId, rating: res.rating };
    }
    const sdWithin = pooledSdFromSums([...map.values()].map((r) => r.s));
    return [...map.values()]
        .map(({ s, ratings, ids, ...r }) => {
            const n = s.games;
            for (const k of Object.keys(r.events)) r.events[k] /= n;
            const pr = playerRating(s, sdWithin);
            return { ...r, games: n, rating: pr.avg!, se: pr.se, low: pr.low, high: pr.high, early: pr.early, plus: r.plus / n, minus: r.minus / n, form: ratings.slice(-5), formGames: ratings.slice(-5).map((rating, i) => ({ gameId: ids[ids.length - Math.min(5, ids.length) + i]!, rating })) };
        })
        .sort((a, b) => b.rating - a.rating);
});

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getSessions = cache(cached('getSessions', getSessionsUncached));
export const getGoalProfiles = cache(cached('getGoalProfiles', getGoalProfilesUncached));
export const getStyleVictims = cache(cached('getStyleVictims', getStyleVictimsUncached));
export const getPairings = cache(cached('getPairings', getPairingsUncached));
export const getRatingBreakdown = cache(cached('getRatingBreakdown', getRatingBreakdownUncached));
export const getSeriesCareers = cache(cached('getSeriesCareers', getSeriesCareersUncached));

const sessionDetailById = cached('getSessionDetail', async (id: string): Promise<SessionDetail | null> => {
    const s = await getSession(id);
    return s ? getSessionDetailUncached(s) : null;
});

/** The heavier per-night data the recap page needs on top of a Session (cached by session id). */
export async function getSessionDetail(session: Session): Promise<SessionDetail> {
    return (await sessionDetailById(session.id)) ?? getSessionDetailUncached(session);
}
