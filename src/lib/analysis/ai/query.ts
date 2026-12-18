/**
 * The chat's general-purpose query: a small, validated filter / group / aggregate
 * language over three row sets (one row per player per game, per game, per event),
 * for the long tail no specialised tool covers ("highest rating in a loss",
 * "average rating on Fridays", "most saves in overtime games").
 *
 * Rows come from Prisma findMany with only the columns a query names (no raw SQL:
 * it ignores the dev ?schema=demo and reads production), cached per column set
 * until the data changes, then filtered and aggregated in memory. No code is ever
 * evaluated: field names are checked against an allowlist and ops are a fixed enum.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { cached } from '@/lib/cache';
import { GOAL_STYLES, CLUTCH } from '@/lib/goalStyle';
import { REEL_MAX, reelHref, watchHref } from '@/components/viewer/links';
import { nightIndex, type Ctx, type Who } from './search';

export const QUERY_SETS = ['playerGames', 'games', 'events'] as const;
export type QuerySet = (typeof QUERY_SETS)[number];
export const QUERY_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains'] as const;
export const QUERY_FNS = ['count', 'sum', 'avg', 'min', 'max'] as const;

type FType = 'number' | 'string' | 'bool' | 'list';
interface FieldDef {
    type: FType;
    desc: string;
}

const MPH = 0.0223694;

/* ───────────────────────── fields ───────────────────────── */

/** Shared game context on every row set. */
const WHEN: Record<string, FieldDef> = {
    gameId: { type: 'string', desc: 'game id' },
    date: { type: 'string', desc: 'YYYY-MM-DD (local time)' },
    weekday: { type: 'string', desc: 'Mon Tue Wed Thu Fri Sat Sun (local time)' },
    hour: { type: 'number', desc: '0–23 local hour the game was played' },
    month: { type: 'string', desc: 'YYYY-MM' },
    night: { type: 'string', desc: 'YYYY-MM-DD the night (session) started' },
    gameOfNight: { type: 'number', desc: '1 = first game of that night' },
    mode: { type: 'string', desc: '1v1 / 2v2 / 3v3' },
    overtime: { type: 'bool', desc: 'game went to overtime' }
};

/** GamePlayer's numeric columns, from the Prisma schema (descriptions from its /// comments). */
const SKIP_COLS = new Set(['team', 'ratingParts', 'ratingMoments', 'loadout', 'camera', 'heatmap', 'boostPads', 'raw', 'postMunchTimes', 'pointDroughtAt']);
const COL_DESC: Record<string, string> = {
    rating: 'match rating out of 10 (≈7 ordinary)',
    score: 'in-game points',
    xg: 'expected goals of their shots',
    avgSpeed: 'uu/s (see avgSpeedMph)',
    maxHitSpeed: 'uu/s (see hardestHitMph)',
    distance: 'uu driven'
};
const GP_COLUMNS: Record<string, FieldDef> = Object.fromEntries(
    Prisma.dmmf.datamodel.models
        .find((m) => m.name === 'GamePlayer')!
        .fields.filter((f) => f.kind === 'scalar' && (f.type === 'Int' || f.type === 'Float') && !SKIP_COLS.has(f.name))
        .map((f) => [f.name, { type: 'number' as const, desc: COL_DESC[f.name] ?? f.documentation ?? (f.name.startsWith('time') ? 'seconds' : 'per game') }])
);

const PG_COMPUTED: Record<string, FieldDef> = {
    player: { type: 'string', desc: 'player name' },
    ...WHEN,
    team: { type: 'string', desc: 'blue / orange' },
    won: { type: 'bool', desc: 'their team won' },
    result: { type: 'string', desc: 'win / loss' },
    teamGoals: { type: 'number', desc: "their team's goals" },
    oppGoals: { type: 'number', desc: "the other team's goals" },
    margin: { type: 'number', desc: 'teamGoals − oppGoals (negative in a loss)' },
    totalGoals: { type: 'number', desc: 'both teams' },
    gameComeback: { type: 'bool', desc: 'the winner came back from 2+ down' },
    cameBack: { type: 'bool', desc: 'their team won from 2+ down' },
    deficit: { type: 'number', desc: 'biggest deficit the winner overcame' },
    minutes: { type: 'number', desc: 'game length in minutes incl. overtime' },
    teammates: { type: 'list', desc: 'teammate names (not including them)' },
    opponents: { type: 'list', desc: 'opponent names' },
    avgSpeedMph: { type: 'number', desc: 'average speed in mph' },
    hardestHitMph: { type: 'number', desc: 'hardest touch, ball mph' }
};

const FIELDS: Record<QuerySet, Record<string, FieldDef>> = {
    playerGames: { ...PG_COMPUTED, ...GP_COLUMNS },
    games: {
        ...WHEN,
        blue: { type: 'list', desc: 'blue player names' },
        orange: { type: 'list', desc: 'orange player names' },
        players: { type: 'list', desc: 'everyone in the game' },
        winners: { type: 'list', desc: 'names on the winning side' },
        losers: { type: 'list', desc: 'names on the losing side' },
        winner: { type: 'string', desc: 'blue / orange' },
        blueScore: { type: 'number', desc: '' },
        orangeScore: { type: 'number', desc: '' },
        winnerScore: { type: 'number', desc: '' },
        loserScore: { type: 'number', desc: '' },
        margin: { type: 'number', desc: 'winning margin (≥ 1)' },
        totalGoals: { type: 'number', desc: 'both teams' },
        minutes: { type: 'number', desc: 'length incl. overtime' },
        overtimeSeconds: { type: 'number', desc: '' },
        comeback: { type: 'bool', desc: 'the winner came back from 2+ down' },
        deficit: { type: 'number', desc: 'biggest deficit the winner overcame' },
        map: { type: 'string', desc: 'arena name' },
        blueXg: { type: 'number', desc: '' },
        orangeXg: { type: 'number', desc: '' },
        bestRating: { type: 'number', desc: 'top match rating in the game' },
        worstRating: { type: 'number', desc: 'lowest match rating in the game' }
    },
    events: {
        ...WHEN,
        type: { type: 'string', desc: 'goal shot save miss whiff demo bump pass center fifty kickoff flick flip_reset air_dribble one_timer wall_shot teamplay touch (REQUIRED in where: type eq/in)' },
        time: { type: 'number', desc: 'replay seconds' },
        player: { type: 'string', desc: 'who did it (scorer, saver, attacker, passer…)' },
        target: { type: 'string', desc: 'the other player (assister on goals, victim on demos/bumps, receiver on passes)' },
        team: { type: 'string', desc: "actor's team blue / orange" },
        tags: { type: 'list', desc: 'event tags, e.g. goals: style:poop, clutch:gwg, assisted, own_goal, power:soft; saves: clutch; whiffs: whiff, led_to_goal; flicks: musty; touches: hard_hit' },
        value: { type: 'number', desc: 'raw headline number (goal: ball speed uu/s; bump: strength; pass: distance uu)' },
        mph: { type: 'number', desc: 'goal: ball speed at the line; touch/flick: speed change' },
        xg: { type: 'number', desc: 'shot/goal/miss: chance before the strike 0–1; save: danger stopped; whiff: chance given up' },
        psxg: { type: 'number', desc: 'post-shot xG 0–1 (shots, goals, misses)' },
        style: { type: 'string', desc: `goal style: ${Object.keys(GOAL_STYLES).join(' ')}` },
        clutch: { type: 'list', desc: `goal clutch tags: ${Object.keys(CLUTCH).join(' ')}` },
        strikeMph: { type: 'number', desc: 'goal: ball speed off the strike' },
        shotDistance: { type: 'number', desc: 'goal: uu from goal at the strike' },
        ownGoalBy: { type: 'string', desc: 'own goal culprit name' }
    }
};

const NAME_FIELDS = new Set(['player', 'target', 'teammates', 'opponents', 'blue', 'orange', 'players', 'winners', 'losers', 'ownGoalBy']);

export const fieldList = (set: QuerySet) => Object.keys(FIELDS[set]);
export function describeFields(set: QuerySet): Record<string, string> {
    return Object.fromEntries(Object.entries(FIELDS[set]).map(([k, f]) => [k, `${f.type}${f.desc ? `: ${f.desc}` : ''}`]));
}

/* ───────────────────────── loading ───────────────────────── */

type Val = number | string | boolean | string[] | null;
type Row = Record<string, Val> & { _gp?: string | null; _t?: number | null; _pid?: string | null };

function whenOf(d: Date, tz: string) {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
            .formatToParts(d)
            .map((p) => [p.type, p.value])
    );
    return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday, hour: Number(parts.hour), month: `${parts.year}-${parts.month}` };
}

const loadPlayerGames = cached('aiQueryPlayerGames', async (cols: string, roster: boolean) => {
    const extra = Object.fromEntries(cols.split(',').filter(Boolean).map((c) => [c, true]));
    return prisma.gamePlayer.findMany({
        select: {
            ...extra,
            id: true,
            gameId: true,
            playerId: true,
            team: true,
            won: true,
            game: {
                select: {
                    playedAt: true,
                    teamSize: true,
                    duration: true,
                    overtime: true,
                    blueScore: true,
                    orangeScore: true,
                    winner: true,
                    comeback: true,
                    maxDeficit: true,
                    ...(roster ? { players: { select: { playerId: true, team: true } } } : {})
                }
            }
        } as { id: true; gameId: true; playerId: true; team: true; won: true; game: { select: { playedAt: true; teamSize: true; duration: true; overtime: true; blueScore: true; orangeScore: true; winner: true; comeback: true; maxDeficit: true; players: { select: { playerId: true; team: true } } } } }
    });
});

const loadGames = cached('aiQueryGames', async (xg: boolean) =>
    prisma.game.findMany({
        select: {
            id: true,
            playedAt: true,
            teamSize: true,
            duration: true,
            overtime: true,
            overtimeSeconds: true,
            blueScore: true,
            orangeScore: true,
            winner: true,
            comeback: true,
            maxDeficit: true,
            mapName: true,
            ...(xg ? { blueStats: true, orangeStats: true } : {}),
            players: { select: { playerId: true, team: true, rating: true } }
        } as { id: true; playedAt: true; teamSize: true; duration: true; overtime: true; overtimeSeconds: true; blueScore: true; orangeScore: true; winner: true; comeback: true; maxDeficit: true; mapName: true; blueStats: true; orangeStats: true; players: { select: { playerId: true; team: true; rating: true } } }
    })
);

const EVENT_CAP = 20000;

async function rowsFor(set: QuerySet, need: Set<string>, ctx: Ctx, tz: string, types: string[] | null): Promise<{ rows: Row[]; note?: string }> {
    const { of } = await nightIndex(tz);
    const name = (id: string | null | undefined) => (id ? ctx.whoOf(id).name : null);
    const when = (gameId: string, playedAt: Date, teamSize: number, overtime: boolean) => {
        const w = whenOf(playedAt, tz);
        const n = of.get(gameId);
        return { gameId, ...w, night: n ? whenOf(n.start, tz).date : w.date, gameOfNight: n?.n ?? null, mode: `${teamSize}v${teamSize}`, overtime };
    };
    if (set === 'playerGames') {
        const cols = [...need].filter((f) => f in GP_COLUMNS || f === 'avgSpeedMph' || f === 'hardestHitMph').map((f) => (f === 'avgSpeedMph' ? 'avgSpeed' : f === 'hardestHitMph' ? 'maxHitSpeed' : f));
        const roster = need.has('teammates') || need.has('opponents');
        const lines = await loadPlayerGames([...new Set(cols)].sort().join(','), roster);
        return {
            rows: lines.map((l) => {
                const g = l.game;
                const own = l.team === 0 ? g.blueScore : g.orangeScore;
                const opp = l.team === 0 ? g.orangeScore : g.blueScore;
                const raw = l as unknown as Record<string, unknown>;
                const r: Row = {
                    player: name(l.playerId),
                    ...when(l.gameId, g.playedAt, g.teamSize, g.overtime),
                    team: l.team === 0 ? 'blue' : 'orange',
                    won: l.won,
                    result: l.won ? 'win' : 'loss',
                    teamGoals: own,
                    oppGoals: opp,
                    margin: own - opp,
                    totalGoals: own + opp,
                    gameComeback: g.comeback,
                    cameBack: g.comeback && l.won,
                    deficit: g.maxDeficit,
                    minutes: g.duration / 60,
                    _gp: l.id,
                    _pid: l.playerId
                };
                if (roster) {
                    const ps = (g as { players?: { playerId: string; team: number }[] }).players ?? [];
                    r.teammates = ps.filter((p) => p.team === l.team && p.playerId !== l.playerId).map((p) => name(p.playerId)!);
                    r.opponents = ps.filter((p) => p.team !== l.team).map((p) => name(p.playerId)!);
                }
                for (const c of cols) r[c] = typeof raw[c] === 'number' ? (raw[c] as number) : null;
                if (need.has('avgSpeedMph')) r.avgSpeedMph = typeof raw.avgSpeed === 'number' ? (raw.avgSpeed as number) * MPH : null;
                if (need.has('hardestHitMph')) r.hardestHitMph = typeof raw.maxHitSpeed === 'number' ? (raw.maxHitSpeed as number) * MPH : null;
                return r;
            })
        };
    }
    if (set === 'games') {
        const games = await loadGames(need.has('blueXg') || need.has('orangeXg'));
        const xgOf = (s: unknown) => {
            const v = (s as { xg?: unknown } | null | undefined)?.xg;
            return typeof v === 'number' ? v : null;
        };
        return {
            rows: games.map((g) => {
                const side = (t: number) => g.players.filter((p) => p.team === t).map((p) => name(p.playerId)!);
                const ratings = g.players.map((p) => p.rating).filter((x): x is number => x != null);
                return {
                    ...when(g.id, g.playedAt, g.teamSize, g.overtime),
                    blue: side(0),
                    orange: side(1),
                    players: g.players.map((p) => name(p.playerId)!),
                    winners: side(g.winner),
                    losers: side(1 - g.winner),
                    winner: g.winner === 0 ? 'blue' : 'orange',
                    blueScore: g.blueScore,
                    orangeScore: g.orangeScore,
                    winnerScore: Math.max(g.blueScore, g.orangeScore),
                    loserScore: Math.min(g.blueScore, g.orangeScore),
                    margin: Math.abs(g.blueScore - g.orangeScore),
                    totalGoals: g.blueScore + g.orangeScore,
                    minutes: g.duration / 60,
                    overtimeSeconds: g.overtimeSeconds ?? 0,
                    comeback: g.comeback,
                    deficit: g.maxDeficit,
                    map: g.mapName,
                    blueXg: xgOf((g as { blueStats?: unknown }).blueStats),
                    orangeXg: xgOf((g as { orangeStats?: unknown }).orangeStats),
                    bestRating: ratings.length ? Math.max(...ratings) : null,
                    worstRating: ratings.length ? Math.min(...ratings) : null
                } as Row;
            })
        };
    }
    // events
    const needData = ['xg', 'psxg', 'strikeMph', 'shotDistance', 'ownGoalBy'].some((f) => need.has(f));
    const evs = await prisma.gameEvent.findMany({
        where: { type: types?.length ? { in: types } : { not: 'touch' } },
        take: EVENT_CAP,
        orderBy: [{ game: { playedAt: 'desc' } }, { time: 'asc' }],
        select: {
            gameId: true,
            type: true,
            time: true,
            team: true,
            value: true,
            tags: true,
            playerId: true,
            targetId: true,
            ...(needData ? { data: true } : {}),
            game: { select: { playedAt: true, teamSize: true, overtime: true, players: { select: { id: true, playerId: true } } } }
        } as { gameId: true; type: true; time: true; team: true; value: true; tags: true; playerId: true; targetId: true; data: true; game: { select: { playedAt: true; teamSize: true; overtime: true; players: { select: { id: true; playerId: true } } } } }
    });
    return {
        note: evs.length >= EVENT_CAP ? `Only the latest ${EVENT_CAP} events were searched; filter by type.` : undefined,
        rows: evs.map((e) => {
            const pid = (gp: string | null | undefined) => (gp ? (e.game.players.find((p) => p.id === gp)?.playerId ?? null) : null);
            const d = ((e as { data?: unknown }).data ?? {}) as { xg?: number; xgOnTarget?: number; shot?: { speedOut?: number; dist?: number }; ownGoalBy?: string };
            const actor = pid(e.playerId);
            const speedy = e.type === 'goal' || e.type === 'touch' || e.type === 'flick';
            return {
                ...when(e.gameId, e.game.playedAt, e.game.teamSize, e.game.overtime),
                type: e.type,
                time: e.time,
                player: name(actor),
                target: name(pid(e.targetId)),
                team: e.team === 0 ? 'blue' : e.team === 1 ? 'orange' : null,
                tags: e.tags,
                value: e.value,
                mph: speedy && e.value != null ? e.value * MPH : null,
                xg: typeof d.xg === 'number' ? d.xg : null,
                psxg: typeof d.xgOnTarget === 'number' ? d.xgOnTarget : null,
                style: e.tags.find((t) => t.startsWith('style:'))?.slice(6) ?? null,
                clutch: e.tags.filter((t) => t.startsWith('clutch:')).map((t) => t.slice(7)),
                strikeMph: typeof d.shot?.speedOut === 'number' ? d.shot.speedOut * MPH : null,
                shotDistance: typeof d.shot?.dist === 'number' ? d.shot.dist : null,
                ownGoalBy: name(pid(d.ownGoalBy)),
                _gp: e.playerId,
                _t: e.time,
                _pid: actor
            } as Row;
        })
    };
}

/* ───────────────────────── evaluation ───────────────────────── */

export interface QueryInput {
    from: QuerySet;
    where?: { field: string; op: (typeof QUERY_OPS)[number]; value: string | number | boolean | (string | number)[] }[];
    groupBy?: string[];
    aggregate?: { fn: (typeof QUERY_FNS)[number]; field?: string; as: string }[];
    having?: { field: string; op: (typeof QUERY_OPS)[number]; value: string | number | boolean | (string | number)[] }[];
    orderBy?: { field: string; dir: 'asc' | 'desc' }[];
    select?: string[];
    limit?: number;
    title?: string;
}

export interface UiTable {
    title: string;
    set: QuerySet;
    columns: string[];
    rows: { cells: string[]; who: Who | null; gameId: string | null; href: string | null; watch: string | null }[];
    total: number;
    reel: string | null;
    reelCount: number;
}

const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : v);

function test(have: Val | undefined, op: (typeof QUERY_OPS)[number], want: unknown): boolean {
    const wants = Array.isArray(want) ? want : [want];
    if (Array.isArray(have)) {
        const hs = have.map(lower);
        if (op === 'ne') return !wants.some((w) => hs.includes(lower(w) as string));
        if (op === 'eq' || op === 'contains') return wants.every((w) => hs.includes(lower(w) as string));
        if (op === 'in') return wants.some((w) => hs.includes(lower(w) as string));
        const n = have.length;
        return test(n, op, want);
    }
    if (have == null) return op === 'ne' ? want != null : op === 'eq' ? want == null : false;
    const h = lower(have);
    const w = typeof want === 'string' && typeof have === 'boolean' ? want === 'true' : typeof want === 'string' && typeof have === 'number' && want.trim() !== '' && Number.isFinite(Number(want)) ? Number(want) : lower(want);
    switch (op) {
        case 'eq':
            return h === w;
        case 'ne':
            return h !== w;
        case 'in':
            return wants.map(lower).includes(h as string);
        case 'contains':
            return typeof h === 'string' && wants.some((x) => h.includes(String(lower(x))));
        case 'gt':
            return (h as number) > (w as number);
        case 'gte':
            return (h as number) >= (w as number);
        case 'lt':
            return (h as number) < (w as number);
        case 'lte':
            return (h as number) <= (w as number);
    }
}

const round = (v: Val | undefined): Val => (typeof v === 'number' ? Math.round(v * 100) / 100 : (v ?? null));
const show = (v: Val | undefined): string => (v == null ? '–' : Array.isArray(v) ? v.join(' + ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'number' ? String(Math.round(v * 100) / 100) : v);

export async function runQuery(ctx: Ctx, tz: string, q: QueryInput) {
    const fields = FIELDS[q.from];
    const aliases = new Set((q.aggregate ?? []).map((a) => a.as));
    const bad = [
        ...(q.where ?? []).map((w) => w.field),
        ...(q.groupBy ?? []),
        ...(q.aggregate ?? []).map((a) => a.field).filter((f): f is string => !!f),
        ...(q.select ?? []),
        ...(q.orderBy ?? []).map((o) => o.field).filter((f) => !aliases.has(f)),
        ...(q.having ?? []).map((h) => h.field).filter((f) => !aliases.has(f) && !(q.groupBy ?? []).includes(f))
    ].filter((f) => !(f in fields));
    if (bad.length) return { ui: null, error: `Unknown field(s) for ${q.from}: ${[...new Set(bad)].join(', ')}. Valid: ${Object.keys(fields).join(', ')}` };
    for (const a of q.aggregate ?? []) if (a.fn !== 'count' && (!a.field || fields[a.field].type !== 'number')) return { ui: null, error: `${a.fn} needs a number field.` };

    // Names: "ross" → "Ross".
    const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : typeof v === 'string' ? (ctx.find(v)?.name ?? v) : v);
    // Weekdays: "Friday" / "fri" → "Fri".
    const wd = (v: unknown): unknown => (Array.isArray(v) ? v.map(wd) : typeof v === 'string' && v.length >= 3 ? v.slice(0, 1).toUpperCase() + v.slice(1, 3).toLowerCase() : v);
    const where = (q.where ?? []).map((w) => (NAME_FIELDS.has(w.field) ? { ...w, value: canon(w.value) as typeof w.value } : w.field === 'weekday' ? { ...w, value: wd(w.value) as typeof w.value } : w));

    const types = q.from === 'events' ? where.filter((w) => w.field === 'type' && (w.op === 'eq' || w.op === 'in')).flatMap((w) => (Array.isArray(w.value) ? w.value.map(String) : [String(w.value)])) : null;
    const need = new Set<string>([...where.map((w) => w.field), ...(q.groupBy ?? []), ...(q.aggregate ?? []).map((a) => a.field ?? ''), ...(q.select ?? []), ...(q.orderBy ?? []).map((o) => o.field)]);
    const { rows: all, note } = await rowsFor(q.from, need, ctx, tz, types);
    const rows = all.filter((r) => where.every((w) => test(r[w.field], w.op, w.value)));
    const limit = Math.min(q.limit ?? 20, 50);

    let out: Row[];
    let columns: string[];
    let src: Row[][] | null = null;
    if (q.groupBy?.length || q.aggregate?.length) {
        const keys = q.groupBy ?? [];
        const groups = new Map<string, Row[]>();
        for (const r of rows) {
            const k = JSON.stringify(keys.map((f) => (Array.isArray(r[f]) ? [...(r[f] as string[])].sort().join(' + ') : r[f])));
            (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
        }
        const aggs = q.aggregate?.length ? q.aggregate : [{ fn: 'count' as const, as: 'count' }];
        const entries = [...groups.entries()].map(([k, rs]) => {
            const vals = JSON.parse(k) as Val[];
            const o: Row = Object.fromEntries(keys.map((f, i) => [f, vals[i]]));
            for (const a of aggs) {
                const nums = a.field ? rs.map((r) => r[a.field!]).filter((v): v is number => typeof v === 'number') : [];
                o[a.as] = a.fn === 'count' ? (a.field ? nums.length : rs.length) : !nums.length ? null : a.fn === 'sum' ? nums.reduce((s, v) => s + v, 0) : a.fn === 'avg' ? nums.reduce((s, v) => s + v, 0) / nums.length : a.fn === 'min' ? Math.min(...nums) : Math.max(...nums);
            }
            if (!aggs.some((a) => a.fn === 'count')) o.rows = rs.length;
            if (keys.includes('player') && rs[0]?._pid) o._pid = rs[0]._pid;
            // Where a single min/max came from, so the answer can name the game.
            const ext = aggs.find((a) => (a.fn === 'min' || a.fn === 'max') && a.field);
            if (ext && o[ext.as] != null) {
                const hit = rs.find((r) => r[ext.field!] === o[ext.as]);
                if (hit) Object.assign(o, { at: `${hit.date}${hit.gameOfNight ? ` game ${hit.gameOfNight}` : ''}${q.from !== 'games' && hit.player ? ` (${hit.player})` : ''}` }, { _game: hit.gameId, _gp: hit._gp ?? null, _t: hit._t ?? null, _pid: hit._pid ?? null });
            }
            return { o, rs };
        });
        const having = (q.having ?? []).map((h) => h);
        let list = entries.filter(({ o }) => having.every((h) => test(o[h.field], h.op, h.value)));
        for (const ob of [...(q.orderBy ?? [])].reverse()) list = [...list].sort((a, b) => cmp(a.o[ob.field], b.o[ob.field], ob.dir));
        out = list.slice(0, limit).map((x) => x.o);
        src = list.slice(0, limit).map((x) => x.rs);
        columns = [...keys, ...aggs.map((a) => a.as), ...(aggs.some((a) => a.fn === 'count') ? [] : ['rows']), ...(out.some((o) => o.at) ? ['at'] : [])];
    } else {
        let list = rows;
        for (const ob of [...(q.orderBy ?? [])].reverse()) list = [...list].sort((a, b) => cmp(a[ob.field], b[ob.field], ob.dir));
        if (!q.orderBy?.length) list = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)) || ((a._t as number) ?? 0) - ((b._t as number) ?? 0));
        out = list.slice(0, limit);
        // Who, then what it was sorted / asked for, then when and the score.
        const lead = q.from === 'games' ? [] : ['player'];
        const asked = [...(q.orderBy ?? []).map((o) => o.field), ...(q.select ?? []), ...where.map((w) => w.field).filter((f) => !['type', 'player', 'date', 'won', 'result'].includes(f))];
        const tail = q.from === 'games' ? ['date', 'gameOfNight', 'blue', 'orange', 'blueScore', 'orangeScore'] : q.from === 'events' ? ['date', 'gameOfNight', 'type'] : ['date', 'gameOfNight', 'result', 'teamGoals', 'oppGoals'];
        columns = [...new Set([...lead, ...asked, ...tail])].filter((c) => c !== 'gameId').slice(0, 8);
        out = out.map((r) => ({ ...r, _game: r.gameId as string }));
    }
    void src;

    const ui: UiTable = {
        title: q.title?.slice(0, 80) || 'Query',
        set: q.from,
        columns,
        total: q.groupBy?.length || q.aggregate?.length ? out.length : rows.length,
        rows: out.map((r) => {
            const gameId = (r._game as string | undefined) ?? null;
            const t = typeof r._t === 'number' ? r._t : null;
            const gp = (r._gp as string | null | undefined) ?? null;
            return {
                cells: columns.map((c) => ((c === 'date' || c === 'night') && typeof r[c] === 'string' ? shortDay(r[c] as string) : show(r[c]))),
                who: r._pid ? ctx.whoOf(r._pid as string) : null,
                gameId,
                href: gameId ? `/games/${gameId}` : null,
                watch: gameId ? watchHref(gameId, t != null ? { t, ...(gp ? { player: gp } : {}) } : gp ? { player: gp, clip: false } : { clip: false }) : null
            };
        }),
        reel: null,
        reelCount: 0
    };
    if (q.from === 'events') {
        const clips = out.filter((r) => r._game && typeof r._t === 'number').slice(0, REEL_MAX).map((r) => ({ gameId: r._game as string, t: r._t as number, player: (r._gp as string | null) ?? null }));
        if (clips.length) {
            ui.reel = reelHref(clips, ui.title);
            ui.reelCount = clips.length;
        }
    }
    // Nothing matched: show what values the filtered text fields actually take, so the next try can hit.
    const hint =
        rows.length === 0
            ? Object.fromEntries(
                  where
                      .filter((w) => fields[w.field].type === 'string' || fields[w.field].type === 'list')
                      .map((w) => [w.field, [...new Set(all.flatMap((r) => (Array.isArray(r[w.field]) ? (r[w.field] as string[]) : [r[w.field]])).filter((v) => v != null).map(String))].slice(0, 15)])
              )
            : null;
    return {
        matchedRows: rows.length,
        ...(hint && Object.keys(hint).length ? { noMatchValuesInData: hint } : {}),
        ...(note ? { note } : {}),
        rows: out.map((r) => Object.fromEntries(columns.map((c) => [c, round(r[c])]).concat(r.gameId && !columns.includes('gameId') ? [['gameId', r.gameId as string]] : []))),
        ...(ui.reel ? { reelNote: `The card has a "Watch all ${ui.reelCount} in 3D" reel button.` } : {}),
        ui
    };
}

const shortDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function cmp(a: Val | undefined, b: Val | undefined, dir: 'asc' | 'desc'): number {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    const x = Array.isArray(a) ? a.length : a;
    const y = Array.isArray(b) ? b.length : b;
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return dir === 'asc' ? c : -c;
}

export const QUERY_EXAMPLES = [
    { q: 'highest rating in a loss', query: { from: 'playerGames', where: [{ field: 'won', op: 'eq', value: false }], orderBy: [{ field: 'rating', dir: 'desc' }], limit: 3 } },
    { q: 'most goals in a game someone still lost', query: { from: 'playerGames', where: [{ field: 'result', op: 'eq', value: 'loss' }], orderBy: [{ field: 'goals', dir: 'desc' }], limit: 3 } },
    { q: 'best average rating on Fridays (3+ games)', query: { from: 'playerGames', where: [{ field: 'weekday', op: 'eq', value: 'Fri' }], groupBy: ['player'], aggregate: [{ fn: 'avg', field: 'rating', as: 'avgRating' }, { fn: 'count', as: 'games' }], having: [{ field: 'games', op: 'gte', value: 3 }], orderBy: [{ field: 'avgRating', dir: 'desc' }] } },
    { q: "Ross's best rating with BigUps as a teammate", query: { from: 'playerGames', where: [{ field: 'player', op: 'eq', value: 'Ross' }, { field: 'teammates', op: 'contains', value: 'BigUps' }], orderBy: [{ field: 'rating', dir: 'desc' }], limit: 1 } },
    { q: 'most saves in overtime games', query: { from: 'playerGames', where: [{ field: 'overtime', op: 'eq', value: true }], groupBy: ['player'], aggregate: [{ fn: 'sum', field: 'saves', as: 'saves' }], orderBy: [{ field: 'saves', dir: 'desc' }] } },
    { q: 'biggest comeback', query: { from: 'games', where: [{ field: 'comeback', op: 'eq', value: true }], orderBy: [{ field: 'deficit', dir: 'desc' }], limit: 3 } },
    { q: 'who scores the most game winners off assists', query: { from: 'events', where: [{ field: 'type', op: 'eq', value: 'goal' }, { field: 'clutch', op: 'contains', value: 'gwg' }, { field: 'tags', op: 'contains', value: 'assisted' }], groupBy: ['player'], aggregate: [{ fn: 'count', as: 'goals' }], orderBy: [{ field: 'goals', dir: 'desc' }] } }
];
