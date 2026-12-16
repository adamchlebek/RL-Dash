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
import { GOAL_STYLES, type GoalStyle } from './goalStyle';
import { rateGame } from './rating';
import { getRatingCalibration } from './ratingCalibration';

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
    /** 1-based within the session. */
    index: number;
    games: LiteGame[];
    /** Side A = whoever was blue in the first game. */
    sideA: string[];
    sideB: string[];
    winsA: number;
    winsB: number;
    /** 'A' | 'B' | null for a split. */
    winner: 'A' | 'B' | null;
    /** Won every game of a 2+ game series. */
    sweep: boolean;
}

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

function buildSeries(games: LiteGame[]): Series[] {
    const out: Series[] = [];
    for (const g of games) {
        const last = out.at(-1);
        if (last && lineupKey(last.games[0]) === lineupKey(g)) last.games.push(g);
        else out.push({ index: out.length + 1, games: [g], sideA: side(g, 0), sideB: side(g, 1), winsA: 0, winsB: 0, winner: null, sweep: false });
    }
    for (const s of out) {
        for (const g of s.games) {
            const winners = side(g, g.winner).join(',');
            if (winners === s.sideA.join(',')) s.winsA++;
            else s.winsB++;
        }
        s.winner = s.winsA > s.winsB ? 'A' : s.winsB > s.winsA ? 'B' : null;
        s.sweep = s.games.length >= 2 && (s.winsA === 0 || s.winsB === 0);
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
    for (const sr of series)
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

export const getSessions = cache(async (): Promise<Session[]> => {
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
export async function getSeriesCareers(): Promise<SeriesCareer[]> {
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
    /** Each goal, newest first, for linking into the 3D viewer. */
    list: {
        gameId: string;
        time: number;
        style: GoalStyle;
        speed: number | null;
        tags: string[];
        /** Where it crossed the line, from the shooter's view: x −1 (left post) … 1 (right post), z in uu. */
        net: { x: number; z: number } | null;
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

export const getGoalProfiles = cache(async (): Promise<GoalProfile[]> => {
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
            player: { select: { playerId: true, player: { select: { name: true, imageUrl: true } } } }
        }
    });
    const empty = () => Object.fromEntries(Object.keys(GOAL_STYLES).map((k) => [k, 0])) as Record<GoalStyle, number>;
    const group = empty();
    const map = new Map<string, GoalProfile>();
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
                    list: []
                })
            );
        const style = (g.tags.find((t) => t.startsWith('style:'))?.slice(6) ?? 'ground') as GoalStyle;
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
        p.list.push({ gameId: g.gameId, time: g.time, style, speed: g.value, tags: g.tags, net: netSpot(g.ballX, g.ballZ, g.team) });
    }
    const total = Object.values(group).reduce((a, b) => a + b, 0) || 1;
    for (const p of map.values()) {
        const ranked = (Object.entries(p.styles) as [GoalStyle, number][]).sort((a, b) => b[1] - a[1]);
        p.main = ranked[0]?.[1] ? ranked[0][0] : null;
        let best: GoalProfile['signature'] = null;
        for (const [style, count] of ranked) {
            if (count < 2 || style === 'ground') continue;
            const share = count / p.goals;
            const vsGroup = share / (group[style] / total);
            if (vsGroup > 1.2 && (!best || vsGroup > best.vsGroup)) best = { style, share, vsGroup };
        }
        p.signature = best;
    }
    return [...map.values()].sort((a, b) => b.goals - a.goals);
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
}

export const getPairings = cache(async (): Promise<{ together: Pairing[]; against: Pairing[] }> => {
    const games = await loadGames();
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
        if (!a) m.set(k, (a = { a: who(x), b: who(y), games: 0, wins: 0, goalsFor: 0, goalsAgainst: 0, ratingDeltaA: null, ratingDeltaB: null, ra: 0, na: 0, rb: 0, nb: 0 }));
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
    return { together: finish(together), against: finish(against) };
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
export async function getSessionDetail(session: Session): Promise<SessionDetail> {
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
    /** Average match rating out of 10. */
    rating: number;
    /** Average points per game each event added or cost, by RATING_EVENTS key. */
    events: Record<string, number>;
    /** Average total of the positives / negatives per game. */
    plus: number;
    minus: number;
    best: { gameId: string; rating: number } | null;
    worst: { gameId: string; rating: number } | null;
    /** Last five ratings, oldest first. */
    form: number[];
}

/** Every player's average rating out of 10 and what pushed it up or down. `teamSize` filters by mode. */
export async function getRatingBreakdown(teamSize?: number): Promise<RatingRow[]> {
    const cal = await getRatingCalibration();
    const lines = await prisma.gamePlayer.findMany({
        where: teamSize ? { game: { teamSize } } : {},
        orderBy: { game: { playedAt: 'asc' } },
        select: {
            gameId: true,
            playerId: true,
            won: true,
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
            game: { select: { duration: true } },
            player: { select: { name: true, imageUrl: true } }
        }
    });
    type Acc = RatingRow & { n: number; sum: number; ratings: number[] };
    const map = new Map<string, Acc>();
    for (const l of lines) {
        const res = rateGame(l, l.game.duration, cal);
        let r = map.get(l.playerId);
        if (!r) {
            r = { playerId: l.playerId, name: l.player.name, img: l.player.imageUrl, games: 0, rating: 0, events: {}, plus: 0, minus: 0, best: null, worst: null, form: [], n: 0, sum: 0, ratings: [] };
            map.set(l.playerId, r);
        }
        r.n++;
        r.sum += res.rating;
        r.ratings.push(res.rating);
        for (const x of [...res.plus, ...res.minus]) r.events[x.key] = (r.events[x.key] ?? 0) + x.points;
        r.plus += res.plus.reduce((t, x) => t + x.points, 0);
        r.minus += res.minus.reduce((t, x) => t + x.points, 0);
        if (!r.best || res.rating > r.best.rating) r.best = { gameId: l.gameId, rating: res.rating };
        if (!r.worst || res.rating < r.worst.rating) r.worst = { gameId: l.gameId, rating: res.rating };
    }
    return [...map.values()]
        .map(({ n, sum, ratings, ...r }) => {
            for (const k of Object.keys(r.events)) r.events[k] /= n;
            return { ...r, games: n, rating: sum / n, plus: r.plus / n, minus: r.minus / n, form: ratings.slice(-5) };
        })
        .sort((a, b) => b.rating - a.rating);
}
