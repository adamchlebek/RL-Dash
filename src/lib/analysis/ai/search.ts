/**
 * Moment-, game- and player-level search for the chat: every goal, save, miss,
 * demo, mechanic or mistake on record, filtered and sorted, each one a clip into
 * the 3D viewer (and the lot as a cross-game reel). Plus game finders, one-game
 * breakdowns, stat trends and streaks.
 *
 * Everything filters in the database where it can (types, tags, players, dates,
 * JSON paths for speed/xG) and only refines in memory. Never raw SQL: it ignores
 * the dev `?schema=demo` and would read production.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getSessions, type Session } from '@/lib/insights';
import { getDemoRevenge } from '@/lib/roast';
import { GOAL_STYLES, CLUTCH, type GoalShot } from '@/lib/goalStyle';
import { RATING_EVENT } from '@/lib/rating';
import { gameRatingInfo } from '@/lib/ratingBreakdown';
import { statBySlug } from '@/lib/statCatalog';
import { fmtStat } from '@/lib/statQueries';
import { makeClock } from '@/components/game/clock';
import { REEL_MAX, reelHref, watchHref } from '@/components/viewer/links';
import { r1, r2 } from './context';

/* ───────────────────────── shared shapes ───────────────────────── */

export interface Who {
    id: string;
    name: string;
    img: string | null;
}

/** One moment in a compilation: a link into the 3D viewer at that time, following `gp`. */
export interface UiClip {
    id: string;
    gameId: string;
    t: number;
    /** GamePlayer id to follow. */
    gp: string | null;
    who: Who | null;
    /** The other player involved (assister, victim, shooter they saved from…) and how: "from", "beat", "on"… */
    other: Who | null;
    otherRole: string | null;
    label: string;
    detail: string;
    /** YYYY-MM-DD */
    date: string;
    /** From the actor's side, e.g. "W 4–2". */
    score: string;
    href: string;
    tone: 'good' | 'bad' | null;
}

export interface UiCompilation {
    title: string;
    /** Every match, not just the clips carried. */
    total: number;
    clips: UiClip[];
    /** Cross-game reel of the first REEL_MAX clips. */
    reel: string | null;
    reelCount: number;
    by: (Who & { n: number })[];
    note: string | null;
}

export interface Ctx {
    find: (name: string) => { id: string; name: string } | null;
    whoOf: (playerId: string) => Who;
    names: string;
    /** IANA zone for dates and nights. */
    tz: string;
}

const MPH = 0.0223694;
const UU = 1 / MPH;
const mph = (uu: number | null | undefined) => (uu == null ? null : Math.round(uu * MPH));
const pct = (v: number | null | undefined) => (v == null ? null : `${Math.round(v * 100)}%`);
/** YYYY-MM-DD and "Dec 11" in the group's (or viewer's) time zone, so a late night stays on its evening. */
export const dayIn = (tz: string, d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export const fmtDayIn = (tz: string, d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: tz });
/** UTC instant of local midnight on `ymd` in `tz`. */
function zonedMidnight(ymd: string, tz: string): Date {
    const guess = new Date(`${ymd}T00:00:00Z`);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess).map((x) => [x.type, x.value]));
    const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    return new Date(guess.getTime() - (asUtc - guess.getTime()));
}
/** How many rows one search reads at most (then sorts / refines in memory, so sorts on JSON fields stay correct). */
const FETCH_CAP = 1500;

/* ───────────────────────── game scope ───────────────────────── */

export interface Scope {
    from?: string;
    to?: string;
    night?: number;
    gameId?: string;
    mode?: '1v1' | '2v2' | '3v3';
    lastGames?: number;
}

/** Game id → night date and game number, from the cached sessions. */
export async function nightIndex(tz: string): Promise<{ sessions: Session[]; of: Map<string, { date: string; start: Date; n: number; night: number }> }> {
    const sessions = await getSessions();
    const of = new Map<string, { date: string; start: Date; n: number; night: number }>();
    sessions.forEach((s, night) => s.games.forEach((g, i) => of.set(g.id, { date: dayIn(tz, s.start), start: s.start, n: i + 1, night })));
    return { sessions, of };
}

const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** The Prisma game filter for a scope, plus words describing it. */
async function gameWhere(ctx: Ctx, s: Scope): Promise<{ where: Prisma.GameWhereInput; label: string[] } | { error: string }> {
    const where: Prisma.GameWhereInput = {};
    const label: string[] = [];
    if (s.gameId) {
        where.id = s.gameId;
        label.push('one game');
        return { where, label };
    }
    if (s.night != null) {
        const { sessions } = await nightIndex(ctx.tz);
        const night = sessions[s.night];
        if (!night) return { error: `There are only ${sessions.length} nights on record.` };
        where.id = { in: night.games.map((g) => g.id) };
        label.push(`night of ${fmtDayIn(ctx.tz, night.start)}`);
    }
    if (isDay(s.from) || isDay(s.to)) {
        where.playedAt = {
            ...(isDay(s.from) ? { gte: zonedMidnight(s.from!, ctx.tz) } : {}),
            ...(isDay(s.to) ? { lt: new Date(zonedMidnight(s.to!, ctx.tz).getTime() + 86_400_000) } : {})
        };
        label.push(`${s.from ?? '…'} to ${s.to ?? 'now'}`);
    }
    if (s.mode) {
        where.teamSize = Number(s.mode[0]);
        label.push(s.mode);
    }
    if (s.lastGames) {
        const ids = await prisma.game.findMany({ where: { ...where }, orderBy: { playedAt: 'desc' }, take: s.lastGames, select: { id: true } });
        where.id = { in: ids.map((g) => g.id) };
        label.push(`last ${s.lastGames} games`);
    }
    return { where, label };
}

/* ───────────────────────── events → clips ───────────────────────── */

const EV_SELECT = {
    id: true,
    gameId: true,
    type: true,
    time: true,
    team: true,
    value: true,
    tags: true,
    playerId: true,
    targetId: true,
    data: true,
    game: { select: { playedAt: true, blueScore: true, orangeScore: true, players: { select: { id: true, playerId: true, team: true } } } }
} satisfies Prisma.GameEventSelect;
type Ev = Prisma.GameEventGetPayload<{ select: typeof EV_SELECT }>;

const gpOf = (e: { game: { players: { id: string; playerId: string; team: number }[] } }, gp: string | null | undefined) => (gp ? (e.game.players.find((p) => p.id === gp) ?? null) : null);

function scoreFor(g: { blueScore: number; orangeScore: number }, team: number | null | undefined): string {
    if (team !== 0 && team !== 1) return `${g.blueScore}–${g.orangeScore}`;
    const own = team === 0 ? g.blueScore : g.orangeScore;
    const opp = team === 0 ? g.orangeScore : g.blueScore;
    return `${own > opp ? 'W' : 'L'} ${own}–${opp}`;
}

interface Hit {
    gameId: string;
    t: number;
    gp: string | null;
    actor: string | null;
    other: string | null;
    /** How the other player was involved ("from", "beat", "on"…). */
    role?: string;
    team: number | null;
    playedAt: Date;
    game: { blueScore: number; orangeScore: number };
    label: string;
    detail: string;
    /** For the model: short facts. */
    facts: Record<string, string | number | boolean | null | undefined>;
    /** Sort key for "biggest". */
    size: number;
    tone: 'good' | 'bad' | null;
}

function compile(ctx: Ctx, hits: Hit[], title: string, note: string | null, carry = REEL_MAX): UiCompilation {
    const clips: UiClip[] = hits.slice(0, carry).map((h, i) => ({
        id: `${h.gameId}:${h.t.toFixed(2)}:${i}`,
        gameId: h.gameId,
        t: h.t,
        gp: h.gp,
        who: h.actor ? ctx.whoOf(h.actor) : null,
        other: h.other ? ctx.whoOf(h.other) : null,
        otherRole: h.other ? (h.role ?? 'vs') : null,
        label: h.label,
        detail: h.detail,
        date: dayIn(ctx.tz, h.playedAt),
        score: scoreFor(h.game, h.team),
        href: watchHref(h.gameId, { t: h.t, ...(h.gp ? { player: h.gp } : {}) }),
        tone: h.tone
    }));
    const tally = new Map<string, number>();
    for (const h of hits) if (h.actor) tally.set(h.actor, (tally.get(h.actor) ?? 0) + 1);
    const reelClips = clips.slice(0, REEL_MAX).map((c) => ({ gameId: c.gameId, t: c.t, player: c.gp, label: c.label }));
    return {
        title,
        total: hits.length,
        clips,
        reel: reelClips.length ? reelHref(reelClips, title) : null,
        reelCount: reelClips.length,
        by: [...tally.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ ...ctx.whoOf(id), n })),
        note
    };
}

/** What the model sees of a compilation: counts and a few compact rows. */
async function forModelList(ctx: Ctx, hits: Hit[], limit: number, withOther = true) {
    const { of } = await nightIndex(ctx.tz);
    const by: Record<string, number> = {};
    for (const h of hits) if (h.actor) by[ctx.whoOf(h.actor).name] = (by[ctx.whoOf(h.actor).name] ?? 0) + 1;
    return {
        matched: hits.length,
        byPlayer: by,
        rows: hits.slice(0, limit).map((h) => {
            const n = of.get(h.gameId);
            return {
                who: h.actor ? ctx.whoOf(h.actor).name : null,
                ...(h.other && withOther ? { involving: ctx.whoOf(h.other).name } : {}),
                when: n ? `${fmtDayIn(ctx.tz, h.playedAt)} game ${n.n}` : fmtDayIn(ctx.tz, h.playedAt),
                what: h.label,
                ...Object.fromEntries(Object.entries(h.facts).filter(([, v]) => v != null && v !== false))
            };
        }),
        reelNote: hits.length ? `The card lists ${Math.min(hits.length, REEL_MAX)} clips with a "Watch all in 3D" reel button${hits.length > REEL_MAX ? ` (first ${REEL_MAX} of ${hits.length})` : ''}.` : undefined
    };
}

/* ───────────────────────── goals ───────────────────────── */

export const GOAL_STYLE_KEYS = Object.keys(GOAL_STYLES) as [keyof typeof GOAL_STYLES, ...(keyof typeof GOAL_STYLES)[]];
export const FINISH_TAGS = [
    'height:low',
    'height:mid',
    'height:high',
    'side:near',
    'side:far',
    'side:middle',
    'side:corner',
    'power:soft',
    'power:solid',
    'power:rocket',
    'range:close',
    'range:mid',
    'range:far',
    'range:long',
    'angle:central',
    'angle:wide',
    'angle:tight',
    'strike:ground',
    'strike:half_volley',
    'strike:volley',
    'strike:aerial',
    'strike:wall',
    'strike:dribble',
    'touch:first',
    'touch:settled',
    'build:kickoff',
    'build:rebound',
    'build:give_and_go',
    'build:cross',
    'build:pass',
    'build:solo',
    'build:loose',
    'def:open',
    'def:touched',
    'def:keeper',
    'def:lane',
    'def:recovering',
    'path:bounced',
    'path:post',
    'path:bar',
    'path:wall',
    'path:ceiling'
] as const;
export const CLUTCH_KEYS = Object.keys(CLUTCH) as [keyof typeof CLUTCH, ...(keyof typeof CLUTCH)[]];
export const GOAL_PRESETS = ['poop', 'banger', 'lucky', 'sitter'] as const;
export const GOAL_SORTS = ['recent', 'oldest', 'fastest', 'slowest', 'luckiest', 'best_chance', 'longest_range'] as const;

/** Poop shot, broad: the strict tag, or crawling over the line from a so-so chance. */
const POOP_MPH = 34;
const POOP_LUCKY_MPH = 40;
export const POOP_RULE = `poop = tagged poop shot (under ${POOP_MPH} mph at the line, the defender committed and it trickled past) OR any goal under ${POOP_MPH} mph from a chance under 50% xG OR under ${POOP_LUCKY_MPH} mph from under 15% xG`;

export interface GoalQuery extends Scope {
    scorer?: string;
    assister?: string;
    teammate?: string;
    opponent?: string;
    preset?: (typeof GOAL_PRESETS)[number];
    styles?: string[];
    finish?: string[];
    clutch?: string[];
    assisted?: boolean;
    minMph?: number;
    maxMph?: number;
    minXg?: number;
    maxXg?: number;
    minPsxg?: number;
    maxPsxg?: number;
    ownGoals?: 'include' | 'exclude' | 'only';
    deflected?: boolean;
    sort?: (typeof GOAL_SORTS)[number];
    limit?: number;
}

type GoalData = {
    xg?: number | null;
    xgOnTarget?: number | null;
    shot?: GoalShot | null;
    ownGoalBy?: string;
    deflectedBy?: string;
    victim?: Record<string, string | null>;
    facedBy?: string;
};

const styleLabel = (s: string) => (GOAL_STYLES as Record<string, { label: string }>)[s]?.label ?? s;

export async function findGoals(ctx: Ctx, q: GoalQuery) {
    const res = await findGoalsOnce(ctx, q);
    // Nothing that fast: say how close it got, so the answer can be useful anyway.
    if ('matched' in res && res.matched === 0 && q.minMph != null) {
        const near = await findGoalsOnce(ctx, { ...q, minMph: undefined, preset: undefined, sort: 'fastest', limit: 3 });
        if ('rows' in near && near.rows.length) return { ...near, note: `Nothing at ${q.minMph}+ mph. The fastest that match the other filters are shown instead.` };
    }
    return res;
}

async function findGoalsOnce(ctx: Ctx, q: GoalQuery) {
    const scope = await gameWhere(ctx, q);
    if ('error' in scope) return { ui: null, error: scope.error };
    const look = (name?: string) => (name ? ctx.find(name) : null);
    const scorer = look(q.scorer);
    const assister = look(q.assister);
    const mate = look(q.teammate);
    const opp = look(q.opponent);
    for (const [n, p] of [
        [q.scorer, scorer],
        [q.assister, assister],
        [q.teammate, mate],
        [q.opponent, opp]
    ] as const)
        if (n && !p) return { ui: null, error: `No player called "${n}". Players: ${ctx.names}` };

    const own = q.ownGoals ?? (q.scorer ? 'exclude' : 'include');
    const AND: Prisma.GameEventWhereInput[] = [{ type: 'goal' }, { game: scope.where }];
    if (scorer && own !== 'only') AND.push({ player: { playerId: scorer.id } });
    if (scorer && own === 'only') AND.push({ game: { players: { some: { playerId: scorer.id } } } });
    if (assister) AND.push({ target: { playerId: assister.id } });
    for (const p of [mate, opp]) if (p) AND.push({ game: { players: { some: { playerId: p.id } } } });
    if (q.styles?.length) AND.push({ tags: { hasSome: q.styles.map((s) => `style:${s}`) } });
    if (q.finish?.length) AND.push({ tags: { hasEvery: q.finish } });
    if (q.clutch?.length) AND.push({ tags: { hasSome: q.clutch.map((c) => `clutch:${c}`) } });
    if (q.assisted === true) AND.push({ tags: { has: 'assisted' } });
    if (q.assisted === false) AND.push({ tags: { has: 'solo' } });
    if (own === 'exclude') AND.push({ NOT: { tags: { has: 'own_goal' } } });
    if (own === 'only') AND.push({ tags: { has: 'own_goal' } });
    if (q.deflected === true) AND.push({ tags: { has: 'deflected' } });
    if (q.deflected === false) AND.push({ NOT: { tags: { has: 'deflected' } } });
    if (q.minMph != null) AND.push({ value: { gte: q.minMph * UU } });
    if (q.maxMph != null) AND.push({ value: { lte: q.maxMph * UU } });
    if (q.minXg != null) AND.push({ data: { path: ['xg'], gte: q.minXg } });
    if (q.maxXg != null) AND.push({ data: { path: ['xg'], lte: q.maxXg } });
    if (q.minPsxg != null) AND.push({ data: { path: ['xgOnTarget'], gte: q.minPsxg } });
    if (q.maxPsxg != null) AND.push({ data: { path: ['xgOnTarget'], lte: q.maxPsxg } });
    switch (q.preset) {
        case 'poop':
            AND.push({ OR: [{ tags: { has: 'style:poop' } }, { value: { lt: POOP_LUCKY_MPH * UU } }] });
            break;
        case 'banger':
            if (q.minMph == null) AND.push({ value: { gte: 60 * UU } });
            break;
        case 'lucky':
            AND.push({ OR: [{ data: { path: ['xg'], lte: 0.12 } }, { tags: { has: 'deflected' } }] });
            break;
        case 'sitter':
            AND.push({ OR: [{ data: { path: ['xg'], gte: 0.6 } }, { tags: { hasSome: ['style:tap_in', 'style:empty_net'] } }] });
            break;
    }
    const sort = q.sort ?? (q.preset === 'poop' ? 'slowest' : q.preset === 'banger' ? 'fastest' : q.preset === 'lucky' ? 'luckiest' : q.preset === 'sitter' ? 'best_chance' : 'recent');
    const orderBy: Prisma.GameEventOrderByWithRelationInput[] =
        sort === 'fastest'
            ? [{ value: { sort: 'desc', nulls: 'last' } }]
            : sort === 'slowest'
              ? [{ value: { sort: 'asc', nulls: 'last' } }]
              : sort === 'oldest'
                ? [{ game: { playedAt: 'asc' } }, { time: 'asc' }]
                : [{ game: { playedAt: 'desc' } }, { time: 'asc' }];
    const rows = await prisma.gameEvent.findMany({ where: { AND }, orderBy, take: FETCH_CAP, select: EV_SELECT });
    const capped = rows.length >= FETCH_CAP;

    let goals = rows.map((e) => {
        const d = (e.data ?? {}) as GoalData;
        const ogBy = d.ownGoalBy ? gpOf(e, d.ownGoalBy) : null;
        const scorerGp = gpOf(e, e.playerId);
        return { e, d, ogBy, scorerGp, mph: mph(e.value), xg: d.xg ?? null, psxg: d.xgOnTarget ?? null };
    });
    // Refinements the database can't express.
    goals = goals.filter((g) => {
        if (mate && !g.e.game.players.some((p) => p.playerId === mate.id && p.team === g.e.team)) return false;
        if (opp && !g.e.game.players.some((p) => p.playerId === opp.id && p.team !== g.e.team)) return false;
        if (scorer && own === 'only' && g.ogBy?.playerId !== scorer.id) return false;
        if (q.preset === 'poop') {
            const tagged = g.e.tags.includes('style:poop');
            // Tap-ins and empty nets are slow because they can be, not poop.
            if (!tagged && (g.e.tags.includes('own_goal') || g.e.tags.some((t) => t === 'style:tap_in' || t === 'style:empty_net'))) return false;
            const slow = g.mph != null && ((g.mph < POOP_MPH && (g.xg ?? 0) < 0.5) || (g.mph < POOP_LUCKY_MPH && g.xg != null && g.xg < 0.15));
            if (!tagged && !slow) return false;
        }
        return true;
    });
    const nz = (v: number | null, fallback: number) => (v == null ? fallback : v);
    if (sort === 'luckiest') goals.sort((a, b) => nz(a.xg, 9) - nz(b.xg, 9));
    if (sort === 'best_chance') goals.sort((a, b) => nz(b.xg, -1) - nz(a.xg, -1));
    if (sort === 'longest_range') goals.sort((a, b) => (b.d.shot?.dist ?? -1) - (a.d.shot?.dist ?? -1));

    const hits: Hit[] = goals.map(({ e, d, ogBy, scorerGp, mph: m, xg, psxg }) => {
        const styles = e.tags.filter((t) => t.startsWith('style:')).map((t) => t.slice(6));
        const primary = styles[0] ?? 'ground';
        const shown = q.preset === 'poop' && styles.includes('poop') ? 'poop' : q.styles?.find((s) => styles.includes(s)) ?? primary;
        const clutch = e.tags.filter((t) => t.startsWith('clutch:')).map((t) => t.slice(7));
        const isOwn = e.tags.includes('own_goal');
        const actorGp = isOwn && ogBy ? ogBy : scorerGp;
        const assist = gpOf(e, e.targetId);
        const victim = d.victim?.[shown] ? gpOf(e, d.victim[shown]) : null;
        const label = isOwn ? 'Own goal' : styleLabel(shown);
        const bits = [m != null ? `${m} mph` : null, xg != null ? `${pct(xg)} xG` : null, clutch.includes('ot') ? 'OT winner' : clutch.includes('gwg') ? 'game winner' : clutch.includes('equalizer') ? 'equalizer' : null];
        return {
            gameId: e.gameId,
            t: e.time,
            gp: actorGp?.id ?? null,
            actor: actorGp?.playerId ?? null,
            other: isOwn ? null : (assist?.playerId ?? victim?.playerId ?? null),
            role: assist ? 'from' : 'beat',
            team: actorGp?.team ?? e.team,
            playedAt: e.game.playedAt,
            game: e.game,
            label,
            detail: bits.filter(Boolean).join(' · '),
            facts: {
                style: isOwn ? 'own goal' : styles.slice(0, 2).map(styleLabel).join(', '),
                mph: m,
                xgBefore: pct(xg),
                postShotXg: pct(psxg),
                assist: assist && !isOwn ? ctx.whoOf(assist.playerId).name : null,
                beat: victim ? ctx.whoOf(victim.playerId).name : null,
                clutch: clutch.filter((c) => c !== 'go_ahead').map((c) => CLUTCH[c as keyof typeof CLUTCH] ?? c).join(', ') || null,
                deflected: e.tags.includes('deflected') || null,
                creditedTo: isOwn && scorerGp ? ctx.whoOf(scorerGp.playerId).name : null
            },
            size: m ?? 0,
            tone: isOwn ? 'bad' : 'good'
        };
    });

    const who = scorer?.name ?? assister?.name ?? null;
    const what = q.preset === 'poop' ? 'Poop shots' : q.preset === 'banger' ? 'Bangers' : q.preset === 'lucky' ? 'Lucky goals' : q.preset === 'sitter' ? 'Sitters' : own === 'only' ? 'Own goals' : q.styles?.length ? q.styles.map(styleLabel).join(' / ') : 'Goals';
    const title = [who ? `${who}:` : null, what, q.minMph != null ? `${q.minMph}+ mph` : null, ...scope.label].filter(Boolean).join(' ');
    const limit = Math.min(q.limit ?? 12, 25);
    const note = capped ? `Searched the first ${FETCH_CAP} matches only.` : null;
    return {
        ...(await forModelList(ctx, hits, limit, false)),
        sortedBy: sort,
        ...(q.preset === 'poop' ? { poopRule: POOP_RULE } : {}),
        ...(note ? { note } : {}),
        ui: compile(ctx, hits, title, note)
    };
}

/* ───────────────────────── other moments ───────────────────────── */

export const MOMENT_KINDS = [
    'save',
    'clutch_save',
    'shot',
    'open_net_miss',
    'whiff',
    'costly_whiff',
    'demo',
    'revenge_demo',
    'own_goal',
    'bump',
    'flip_reset',
    'air_dribble',
    'flick',
    'musty_flick',
    'double_tap',
    'one_timer',
    'wall_shot',
    'center',
    'pass',
    'pass_chain',
    'fifty',
    'kickoff_fifty',
    'hard_hit',
    'double_commit',
    'error',
    'caught_out',
    'turnover',
    'big_play',
    'blunder'
] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];
export const MOMENT_SORTS = ['recent', 'oldest', 'biggest', 'smallest'] as const;

const KIND_LABEL: Record<MomentKind, string> = {
    save: 'Save',
    clutch_save: 'Clutch save',
    shot: 'Shot',
    open_net_miss: 'Open-net miss',
    whiff: 'Whiff',
    costly_whiff: 'Costly whiff',
    demo: 'Demo',
    revenge_demo: 'Revenge demo',
    own_goal: 'Own goal',
    bump: 'Bump',
    flip_reset: 'Flip reset',
    air_dribble: 'Air dribble',
    flick: 'Flick',
    musty_flick: 'Musty flick',
    double_tap: 'Double tap',
    one_timer: 'One-timer',
    wall_shot: 'Wall shot',
    center: 'Center',
    pass: 'Pass',
    pass_chain: 'Passing play',
    fifty: '50/50',
    kickoff_fifty: 'Kickoff',
    hard_hit: 'Hard hit',
    double_commit: 'Double commit',
    error: 'Error',
    caught_out: 'Caught out',
    turnover: 'Turnover',
    big_play: 'Big play',
    blunder: 'Blunder'
};

/** Kinds that sort by size by default (the "best" ones first). */
const BIG_FIRST = new Set<MomentKind>(['save', 'clutch_save', 'shot', 'open_net_miss', 'costly_whiff', 'hard_hit', 'pass_chain', 'pass', 'bump', 'big_play', 'blunder', 'error', 'double_commit', 'caught_out', 'turnover', 'revenge_demo']);
const BAD = new Set<MomentKind>(['open_net_miss', 'whiff', 'costly_whiff', 'own_goal', 'double_commit', 'error', 'caught_out', 'turnover', 'blunder']);

/** Event-table kinds: the where clause and who the actor is. */
const EVENT_WHERE: Partial<Record<MomentKind, Prisma.GameEventWhereInput>> = {
    save: { type: 'save' },
    clutch_save: { type: 'save', tags: { has: 'clutch' } },
    shot: { type: 'shot' },
    open_net_miss: { type: { in: ['shot', 'miss'] }, tags: { has: 'open_net_miss' } },
    whiff: { type: 'whiff', tags: { has: 'whiff' } },
    costly_whiff: { type: 'whiff', tags: { has: 'led_to_goal' } },
    demo: { type: 'demo' },
    own_goal: { type: 'goal', tags: { has: 'own_goal' } },
    bump: { type: 'bump', NOT: { tags: { has: 'team' } } },
    flip_reset: { type: 'flip_reset' },
    air_dribble: { type: 'air_dribble' },
    flick: { type: 'flick' },
    musty_flick: { type: 'flick', tags: { has: 'musty' } },
    double_tap: { type: 'goal', tags: { has: 'style:double_tap' } },
    one_timer: { type: 'one_timer' },
    wall_shot: { type: 'wall_shot' },
    center: { type: 'center' },
    pass: { type: 'pass' },
    pass_chain: { type: 'teamplay' },
    fifty: { type: 'fifty', NOT: { tags: { has: 'kickoff' } } },
    kickoff_fifty: { type: 'fifty', tags: { has: 'kickoff' } },
    hard_hit: { type: 'touch', tags: { has: 'hard_hit' } }
};

/** Rating-moment kinds (GamePlayer.ratingMoments `k`). */
const RATING_KIND: Partial<Record<MomentKind, string | null>> = {
    double_commit: 'doubleCommit',
    error: 'error',
    caught_out: 'caughtOut',
    turnover: 'turnover',
    big_play: null,
    blunder: null
};
/** Lines that aren't a moment you'd want to watch. */
const NOT_A_PLAY = new Set(['result', 'decisive', 'boost', 'outOfPlay', 'spacing', 'afk', 'recovery']);

export interface MomentQuery extends Scope {
    kind: MomentKind;
    player?: string;
    target?: string;
    minXg?: number;
    sort?: (typeof MOMENT_SORTS)[number];
    limit?: number;
}

export async function findMoments(ctx: Ctx, q: MomentQuery) {
    const scope = await gameWhere(ctx, q);
    if ('error' in scope) return { ui: null, error: scope.error };
    const player = q.player ? ctx.find(q.player) : null;
    const target = q.target ? ctx.find(q.target) : null;
    if (q.player && !player) return { ui: null, error: `No player called "${q.player}". Players: ${ctx.names}` };
    if (q.target && !target) return { ui: null, error: `No player called "${q.target}". Players: ${ctx.names}` };
    const kind = q.kind;
    const sort = q.sort ?? (BIG_FIRST.has(kind) ? 'biggest' : 'recent');
    let hits: Hit[] = [];
    let note: string | null = null;
    const tone = BAD.has(kind) ? 'bad' : 'good';

    if (kind === 'revenge_demo') {
        const rv = await getDemoRevenge();
        const ids = new Set((await prisma.game.findMany({ where: scope.where, select: { id: true } })).map((g) => g.id));
        hits = rv.moments
            .filter((m) => ids.has(m.gameId) && (!player || m.avenger.playerId === player.id) && (!target || m.victim.playerId === target.id))
            .map((m) => ({
                gameId: m.gameId,
                t: m.time,
                gp: m.avenger.gpId,
                actor: m.avenger.playerId,
                other: m.victim.playerId,
                team: null,
                playedAt: m.playedAt,
                game: { blueScore: 0, orangeScore: 0 },
                role: 'on',
                label: 'Revenge demo',
                detail: `${m.after.toFixed(1)}s after being demoed`,
                facts: { victim: m.victim.name, secondsLater: r1(m.after) },
                size: -m.after,
                tone: 'good' as const
            }));
        // Revenge moments don't carry the score: fill it in.
        const games = new Map((await prisma.game.findMany({ where: { id: { in: [...new Set(hits.map((h) => h.gameId))] } }, select: { id: true, blueScore: true, orangeScore: true } })).map((g) => [g.id, g]));
        hits = hits.map((h) => ({ ...h, game: games.get(h.gameId) ?? h.game }));
    } else if (kind in RATING_KIND) {
        const k = RATING_KIND[kind];
        const take = player ? 400 : 150;
        const lines = await prisma.gamePlayer.findMany({
            where: { game: scope.where, ...(player ? { playerId: player.id } : {}) },
            orderBy: { game: { playedAt: 'desc' } },
            take,
            select: { id: true, playerId: true, team: true, gameId: true, ratingMoments: true, game: { select: { playedAt: true, blueScore: true, orangeScore: true, players: { select: { id: true, playerId: true, team: true } } } } }
        });
        if (lines.length >= take) note = `Searched the latest ${take} player-games.`;
        const scale = (await gameRatingScale()) ?? 1;
        for (const l of lines) {
            const ms = (Array.isArray(l.ratingMoments) ? l.ratingMoments : []) as { t: number; k: string; d: number; w?: string; why?: string; v?: number }[];
            for (const m of ms) {
                if (k ? m.k !== k || m.d >= 0 : NOT_A_PLAY.has(m.k) || (kind === 'big_play' ? m.d <= 0 : m.d >= 0)) continue;
                const w = m.w ? gpOf(l, m.w) : null;
                if (target && w?.playerId !== target.id) continue;
                const ev = RATING_EVENT.get(m.k);
                const pts = m.d * scale;
                hits.push({
                    gameId: l.gameId,
                    t: m.t,
                    gp: l.id,
                    actor: l.playerId,
                    other: w?.playerId ?? null,
                    role: 'with',
                    team: l.team,
                    playedAt: l.game.playedAt,
                    game: l.game,
                    label: k ? KIND_LABEL[kind] : (ev?.label ?? m.k),
                    detail: [`${pts > 0 ? '+' : '−'}${Math.abs(pts).toFixed(2)} rating`, tidyWhy(m.why)].filter(Boolean).join(' · '),
                    facts: { line: ev?.label ?? m.k, rating: r2(pts), why: tidyWhy(m.why) },
                    size: Math.abs(m.d),
                    tone
                });
            }
        }
    } else {
        const base = EVENT_WHERE[kind]!;
        const AND: Prisma.GameEventWhereInput[] = [base, { game: scope.where }];
        // The actor is the event's player, except for these.
        const actorInMemory = kind === 'own_goal' || kind === 'fifty' || kind === 'kickoff_fifty' || kind === 'pass_chain';
        if (player && !actorInMemory) AND.push({ player: { playerId: player.id } });
        if (player && actorInMemory) AND.push({ game: { players: { some: { playerId: player.id } } } });
        if (target && (kind === 'demo' || kind === 'bump' || kind === 'pass')) AND.push({ target: { playerId: target.id } });
        else if (target) AND.push({ game: { players: { some: { playerId: target.id } } } });
        if (q.minXg != null) AND.push({ data: { path: ['xg'], gte: q.minXg } });
        const byValue = kind === 'hard_hit' || kind === 'bump' || kind === 'pass';
        const orderBy: Prisma.GameEventOrderByWithRelationInput[] =
            byValue && sort === 'biggest'
                ? [{ value: { sort: 'desc', nulls: 'last' } }]
                : sort === 'oldest'
                  ? [{ game: { playedAt: 'asc' } }, { time: 'asc' }]
                  : [{ game: { playedAt: 'desc' } }, { time: 'asc' }];
        const rows: Ev[] = await prisma.gameEvent.findMany({ where: { AND }, orderBy, take: FETCH_CAP, select: EV_SELECT });
        if (rows.length >= FETCH_CAP) note = `Searched the first ${FETCH_CAP} matches only.`;
        const role: Partial<Record<MomentKind, string>> = { save: 'shot by', clutch_save: 'shot by', demo: 'on', bump: 'on', pass: 'to', pass_chain: 'with' };
        for (const e of rows) hits.push(...eventHits(kind, e, player?.id ?? null, target?.id ?? null, tone).map((h) => ({ ...h, role: role[kind] ?? 'vs' })));
    }

    if (sort === 'biggest') hits.sort((a, b) => b.size - a.size);
    if (sort === 'smallest') hits.sort((a, b) => a.size - b.size);
    const title = [player ? `${player.name}:` : null, `${KIND_LABEL[kind]}${kind.endsWith('s') ? '' : 's'}`.replace(/ss$/, 'ses').replace('50/50s', '50/50s'), target ? `vs ${target.name}` : null, ...scope.label].filter(Boolean).join(' ');
    const limit = Math.min(q.limit ?? 10, 25);
    return {
        kind,
        sortedBy: sort,
        ...(await forModelList(ctx, hits, limit)),
        ...(note ? { note } : {}),
        ui: compile(ctx, hits, title, note)
    };
}

/** Rating-moment `why` codes in words ("post18", "psxg", "reach-0.32" say nothing to a reader). */
function tidyWhy(why: string | undefined): string | null {
    if (!why || /^post\d|^psxg$|^reach|^r\d/.test(why)) return null;
    return why.replace(/^-/, '').replace(/[-:]/g, ' ').replace(/\bdef\b/, 'own half').replace(/\boff\b/, 'upfield').trim() || null;
}

let scaleMemo: { at: number; v: number | null } | null = null;
/** Calibration multiplier (raw points → rating points), for showing rating moments. */
async function gameRatingScale(): Promise<number | null> {
    if (scaleMemo && Date.now() - scaleMemo.at < 60_000) return scaleMemo.v;
    const { getRatingCalibration } = await import('@/lib/ratingCalibration');
    const cal = await getRatingCalibration();
    scaleMemo = { at: Date.now(), v: cal.scale };
    return cal.scale;
}

/** One event row → the clip(s) it stands for. */
function eventHits(kind: MomentKind, e: Ev, playerId: string | null, targetId: string | null, tone: 'good' | 'bad'): Hit[] {
    const d = (e.data ?? {}) as Record<string, unknown>;
    const num = (k: string) => (typeof d[k] === 'number' ? (d[k] as number) : null);
    const actor = gpOf(e, e.playerId);
    const tgt = gpOf(e, e.targetId);
    const base = (gp: { id: string; playerId: string; team: number } | null, other: string | null, label: string, detail: string, facts: Hit['facts'], size: number, t = e.time): Hit => ({
        gameId: e.gameId,
        t,
        gp: gp?.id ?? null,
        actor: gp?.playerId ?? null,
        other,
        team: gp?.team ?? e.team,
        playedAt: e.game.playedAt,
        game: e.game,
        label,
        detail,
        facts,
        size,
        tone
    });
    const join = (...xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(' · ');
    switch (kind) {
        case 'save':
        case 'clutch_save': {
            const danger = num('xg');
            const shooter = gpOf(e, d.shooter as string | undefined);
            if (targetId && shooter?.playerId !== targetId) return [];
            const reason = d.clutchReason === 'late' ? 'last minute' : d.clutchReason === 'overtime' ? 'overtime' : null;
            return [base(actor, shooter?.playerId ?? null, kind === 'clutch_save' || (danger ?? 0) >= 0.5 ? 'Clutch save' : 'Save', join(danger != null && `stopped a ${pct(danger)} chance`, reason), { dangerStopped: pct(danger), why: reason }, danger ?? 0)];
        }
        case 'shot': {
            const xg = num('xg');
            const ps = num('xgOnTarget');
            return [base(actor, null, d.scored ? 'Shot (scored)' : d.stopped ? 'Shot (saved)' : 'Shot', join(xg != null && `${pct(xg)} xG`, ps != null && `${pct(ps)} on target`), { xg: pct(xg), postShotXg: pct(ps), scored: d.scored === true }, xg ?? 0)];
        }
        case 'open_net_miss': {
            const xg = num('xg');
            return [base(actor, null, d.openNet ? 'Open-net miss' : 'Big chance missed', join(xg != null && `${pct(xg)} chance`, d.openNet === true && 'empty net'), { chance: pct(xg), emptyNet: d.openNet === true }, xg ?? 0)];
        }
        case 'whiff':
        case 'costly_whiff': {
            const xg = num('xg');
            const led = d.ledTo === 'goal' ? 'led to a goal' : d.ledTo === 'shot' ? 'led to a shot' : null;
            return [base(actor, null, kind === 'costly_whiff' ? 'Costly whiff' : e.tags.includes('aerial') ? 'Air whiff' : 'Whiff', join(led, d.ownThird === true && 'own third', xg != null && xg > 0.05 && `gave up ${pct(xg)} xG`), { ledTo: (d.ledTo as string) ?? null, ownThird: d.ownThird === true, chanceGivenUp: pct(xg) }, xg ?? 0)];
        }
        case 'demo':
            return [base(actor, tgt?.playerId ?? null, 'Demo', '', {}, 0)];
        case 'bump':
            return [base(actor, tgt?.playerId ?? null, 'Bump', e.value ? `strength ${Math.round(e.value)}` : '', { strength: e.value ? Math.round(e.value) : null }, e.value ?? 0)];
        case 'own_goal': {
            const by = gpOf(e, d.ownGoalBy as string | undefined);
            if (playerId && by?.playerId !== playerId) return [];
            const head = d.ogHeading === 'wide' ? 'was going wide' : d.ogHeading === 'safe' ? 'nothing on' : d.ogHeading === 'in' ? 'going in anyway' : null;
            return [base(by, null, 'Own goal', join(head, typeof d.ogSpeed === 'number' && d.ogSpeed > 0 && `${mph(d.ogSpeed)} mph`), { ballWas: head, mph: typeof d.ogSpeed === 'number' && d.ogSpeed > 0 ? mph(d.ogSpeed) : null }, 1 - (num('ogDanger') ?? 0))];
        }
        case 'flick':
        case 'musty_flick':
            return [base(actor, null, e.tags.includes('musty') ? 'Musty flick' : 'Flick', join(e.tags.filter((t) => t !== 'musty' && t !== 'other').join(' '), e.value ? `+${mph(e.value)} mph` : null), { kind: e.tags.join(' ') || null }, e.value ?? 0)];
        case 'hard_hit':
            return [base(actor, null, e.tags.includes('shot') ? 'Hard shot' : e.tags.includes('clear') ? 'Big clear' : 'Hard hit', e.value ? `${mph(e.value)} mph swing` : '', { ballSpeedChangeMph: mph(e.value) }, e.value ?? 0)];
        case 'pass':
            return [base(actor, tgt?.playerId ?? null, 'Pass', join(e.value ? `${Math.round(e.value / 100) / 10}k uu` : null, e.tags.includes('backboard') && 'off the backboard'), { distanceUu: e.value ? Math.round(e.value) : null }, e.value ?? 0)];
        case 'fifty':
        case 'kickoff_fifty': {
            const a = gpOf(e, e.playerId);
            const b = gpOf(e, e.targetId);
            const winner = e.team === 0 || e.team === 1 ? [a, b].find((x) => x?.team === e.team) ?? null : null;
            const loser = winner ? ([a, b].find((x) => x && x !== winner) ?? null) : null;
            if (playerId && a?.playerId !== playerId && b?.playerId !== playerId) return [];
            if (playerId && targetId && ![a?.playerId, b?.playerId].includes(targetId)) return [];
            const won = winner ? winner.playerId === (playerId ?? winner.playerId) : null;
            const me = playerId ? ([a, b].find((x) => x?.playerId === playerId) ?? null) : (winner ?? a);
            const them = me === a ? b : a;
            return [base(me, them?.playerId ?? null, kind === 'kickoff_fifty' ? 'Kickoff' : '50/50', winner ? (won ? 'won it' : 'lost it') : 'neutral', { won, opponent: null }, won ? 1 : 0)].map((h) => ({ ...h, tone: won == null ? null : won ? 'good' : 'bad' }) as Hit).concat(loser && !playerId ? [] : []);
        }
        case 'pass_chain': {
            const clips = (Array.isArray(d.clips) ? d.clips : []) as { t: number; kind: string; keys: string[]; n?: number; shot?: boolean }[];
            return clips
                .filter((c) => c.kind === 'chain' && (c.n ?? 0) >= 2)
                .map((c) => ({ c, gps: c.keys.map((k) => gpOf(e, k)).filter((x): x is NonNullable<typeof x> => !!x) }))
                .filter(({ gps }) => (!playerId || gps.some((g) => g.playerId === playerId)) && (!targetId || gps.some((g) => g.playerId === targetId)))
                .map(({ c, gps }) => {
                    const first = gps[0] ?? null;
                    return base(first, gps[1]?.playerId ?? null, 'Passing play', join(`${c.n} passes`, c.shot && 'ended in a shot'), { passes: c.n, endedInShot: c.shot === true }, (c.n ?? 0) + (c.shot ? 0.5 : 0), c.t + 2);
                });
        }
        default:
            return [base(actor, tgt?.playerId ?? null, KIND_LABEL[kind], e.value ? `${mph(e.value)} mph` : '', {}, e.value ?? 0)];
    }
}

/* ───────────────────────── games ───────────────────────── */

export const GAME_SORTS = ['recent', 'oldest', 'biggest_margin', 'closest', 'most_goals', 'fewest_goals', 'longest', 'best_rating', 'worst_rating'] as const;

export interface GameQuery extends Scope {
    side?: string[];
    opponents?: string[];
    played?: string[];
    result?: 'win' | 'loss';
    overtime?: boolean;
    comeback?: boolean;
    minMargin?: number;
    maxMargin?: number;
    minGoals?: number;
    sort?: (typeof GAME_SORTS)[number];
    limit?: number;
}

export interface UiGameRow {
    id: string;
    date: string;
    n: number | null;
    blue: Who[];
    orange: Who[];
    blueScore: number;
    orangeScore: number;
    overtime: boolean;
    comeback: boolean;
    /** The side the search is about (0 blue / 1 orange), to colour W/L. */
    side: 0 | 1 | null;
    star: (Who & { rating: number }) | null;
}

export interface UiGames {
    title: string;
    total: number;
    record: { wins: number; losses: number } | null;
    summary: { label: string; value: string }[];
    games: UiGameRow[];
}

const GAME_SELECT = {
    id: true,
    playedAt: true,
    teamSize: true,
    duration: true,
    overtime: true,
    blueScore: true,
    orangeScore: true,
    winner: true,
    comeback: true,
    maxDeficit: true,
    players: { select: { id: true, playerId: true, team: true, goals: true, assists: true, saves: true, shots: true, demos: true, rating: true } }
} satisfies Prisma.GameSelect;
type GameRow = Prisma.GameGetPayload<{ select: typeof GAME_SELECT }>;

export async function findGames(ctx: Ctx, q: GameQuery) {
    const scope = await gameWhere(ctx, q);
    if ('error' in scope) return { ui: null, error: scope.error };
    const resolve = (names?: string[]) => (names ?? []).map((n) => ({ n, p: ctx.find(n) }));
    const groups = { side: resolve(q.side), opponents: resolve(q.opponents), played: resolve(q.played) };
    for (const x of [...groups.side, ...groups.opponents, ...groups.played]) if (!x.p) return { ui: null, error: `No player called "${x.n}". Players: ${ctx.names}` };
    const side = groups.side.map((x) => x.p!.id);
    const opps = groups.opponents.map((x) => x.p!.id);
    const played = groups.played.map((x) => x.p!.id);
    const all = [...side, ...opps, ...played];
    const where: Prisma.GameWhereInput = { AND: [scope.where, ...all.map((id) => ({ players: { some: { playerId: id } } }))] };
    if (q.overtime != null) (where.AND as Prisma.GameWhereInput[]).push({ overtime: q.overtime });
    if (q.comeback != null) (where.AND as Prisma.GameWhereInput[]).push({ comeback: q.comeback });
    const rows = await prisma.game.findMany({ where, orderBy: { playedAt: q.sort === 'oldest' ? 'asc' : 'desc' }, select: GAME_SELECT });

    const teamOf = (g: GameRow, id: string) => g.players.find((p) => p.playerId === id)?.team ?? null;
    const focus = side[0] ?? played[0] ?? null;
    let games = rows.filter((g) => {
        if (side.length) {
            const t = teamOf(g, side[0]);
            if (side.some((id) => teamOf(g, id) !== t)) return false;
            if (opps.some((id) => teamOf(g, id) === t)) return false;
        } else if (opps.length > 1) {
            const t = teamOf(g, opps[0]);
            if (opps.some((id) => teamOf(g, id) !== t)) return false;
        }
        const margin = Math.abs(g.blueScore - g.orangeScore);
        if (q.minMargin != null && margin < q.minMargin) return false;
        if (q.maxMargin != null && margin > q.maxMargin) return false;
        if (q.minGoals != null && g.blueScore + g.orangeScore < q.minGoals) return false;
        if (q.result && focus) {
            const t = teamOf(g, focus);
            if ((g.winner === t) !== (q.result === 'win')) return false;
        }
        return true;
    });
    const best = (g: GameRow) => Math.max(...g.players.map((p) => p.rating ?? 0));
    const worst = (g: GameRow) => Math.min(...g.players.map((p) => p.rating ?? 10));
    const sorters: Partial<Record<(typeof GAME_SORTS)[number], (a: GameRow, b: GameRow) => number>> = {
        biggest_margin: (a, b) => Math.abs(b.blueScore - b.orangeScore) - Math.abs(a.blueScore - a.orangeScore),
        closest: (a, b) => Math.abs(a.blueScore - a.orangeScore) - Math.abs(b.blueScore - b.orangeScore) || Number(b.overtime) - Number(a.overtime),
        most_goals: (a, b) => b.blueScore + b.orangeScore - (a.blueScore + a.orangeScore),
        fewest_goals: (a, b) => a.blueScore + a.orangeScore - (b.blueScore + b.orangeScore),
        longest: (a, b) => b.duration - a.duration,
        best_rating: (a, b) => best(b) - best(a),
        worst_rating: (a, b) => worst(a) - worst(b)
    };
    const sorter = q.sort ? sorters[q.sort] : undefined;
    if (sorter) games = [...games].sort(sorter);

    const { of } = await nightIndex(ctx.tz);
    const focusTeam = (g: GameRow) => (focus ? teamOf(g, focus) : null);
    const wins = focus ? games.filter((g) => g.winner === focusTeam(g)).length : 0;
    const record = focus ? { wins, losses: games.length - wins } : null;
    const names = (g: GameRow, t: number) => g.players.filter((p) => p.team === t).map((p) => ctx.whoOf(p.playerId).name);
    const limit = Math.min(q.limit ?? 10, 25);
    const label = [side.length ? side.map((id) => ctx.whoOf(id).name).join(' + ') : null, opps.length ? `vs ${opps.map((id) => ctx.whoOf(id).name).join(' + ')}` : null, played.length && !side.length ? `with ${played.map((id) => ctx.whoOf(id).name).join(', ')}` : null, q.overtime ? 'overtime' : null, q.comeback ? 'comebacks' : null, q.result ? `${q.result}s` : null, ...scope.label].filter(Boolean);
    const uiRow = (g: GameRow): UiGameRow => {
        const top = [...g.players].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
        const n = of.get(g.id);
        const ft = focusTeam(g);
        return {
            id: g.id,
            date: dayIn(ctx.tz, g.playedAt),
            n: n?.n ?? null,
            blue: g.players.filter((p) => p.team === 0).map((p) => ctx.whoOf(p.playerId)),
            orange: g.players.filter((p) => p.team === 1).map((p) => ctx.whoOf(p.playerId)),
            blueScore: g.blueScore,
            orangeScore: g.orangeScore,
            overtime: g.overtime,
            comeback: g.comeback,
            side: ft === 0 || ft === 1 ? ft : null,
            star: top?.rating != null ? { ...ctx.whoOf(top.playerId), rating: top.rating } : null
        };
    };
    return {
        matched: games.length,
        ...(record ? { record: `${ctx.whoOf(focus!).name}${side.length > 1 ? ' and co' : ''}: ${record.wins}-${record.losses}` } : {}),
        games: games.slice(0, limit).map((g) => {
            const n = of.get(g.id);
            return {
                gameId: g.id,
                when: n ? `${fmtDayIn(ctx.tz, g.playedAt)} game ${n.n}` : fmtDayIn(ctx.tz, g.playedAt),
                blue: names(g, 0).join(' + '),
                orange: names(g, 1).join(' + '),
                score: `${g.blueScore}-${g.orangeScore}`,
                ...(g.overtime ? { overtime: true } : {}),
                ...(g.comeback ? { comebackFrom: g.maxDeficit } : {}),
                best: (() => {
                    const top = [...g.players].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
                    return top?.rating != null ? `${ctx.whoOf(top.playerId).name} ${r1(top.rating)}` : undefined;
                })()
            };
        }),
        ui: { title: label.join(' · ') || 'Games', total: games.length, record, summary: [], games: games.slice(0, 25).map(uiRow) } satisfies UiGames
    };
}

/** Two players as opponents: record, per-player numbers in those games, the games. */
export async function headToHead(ctx: Ctx, a: string, b: string, scope: Scope) {
    const pa = ctx.find(a);
    const pb = ctx.find(b);
    if (!pa) return { ui: null, error: `No player called "${a}". Players: ${ctx.names}` };
    if (!pb) return { ui: null, error: `No player called "${b}". Players: ${ctx.names}` };
    const res = await findGames(ctx, { ...scope, side: [pa.name], opponents: [pb.name], limit: 8 });
    if ('error' in res) return res;
    const sw = await gameWhere(ctx, scope);
    if ('error' in sw) return { ui: null, error: sw.error };
    const lines = await prisma.gamePlayer.findMany({
        where: { playerId: { in: [pa.id, pb.id] }, game: { AND: [sw.where, { players: { some: { playerId: pa.id } } }, { players: { some: { playerId: pb.id } } }] } },
        select: { gameId: true, playerId: true, team: true, goals: true, assists: true, saves: true, demos: true, rating: true }
    });
    const byGame = new Map<string, typeof lines>();
    for (const l of lines) (byGame.get(l.gameId) ?? byGame.set(l.gameId, []).get(l.gameId)!).push(l);
    const vs = [...byGame.values()].filter((ls) => ls.length === 2 && ls[0].team !== ls[1].team).flat();
    const sum = (id: string) => {
        const ls = vs.filter((l) => l.playerId === id);
        const rated = ls.filter((l) => l.rating != null);
        return {
            games: ls.length,
            goals: ls.reduce((s, l) => s + l.goals, 0),
            assists: ls.reduce((s, l) => s + l.assists, 0),
            saves: ls.reduce((s, l) => s + l.saves, 0),
            demosOnEachOther: undefined as number | undefined,
            avgRating: rated.length ? r2(rated.reduce((s, l) => s + (l.rating ?? 0), 0) / rated.length) : null
        };
    };
    const A = sum(pa.id);
    const B = sum(pb.id);
    // Demos on each other in those games.
    const demos = await prisma.gameEvent.groupBy({
        by: ['playerId'],
        where: { type: 'demo', gameId: { in: [...byGame.keys()] }, OR: [{ player: { playerId: pa.id }, target: { playerId: pb.id } }, { player: { playerId: pb.id }, target: { playerId: pa.id } }] },
        _count: true
    });
    const gpA = new Set(lines.filter((l) => l.playerId === pa.id).map((l) => l.gameId));
    void gpA;
    const demoGps = await prisma.gamePlayer.findMany({ where: { id: { in: demos.map((d) => d.playerId!).filter(Boolean) } }, select: { id: true, playerId: true } });
    const demoCount = (pid: string) => demos.filter((d) => demoGps.find((g) => g.id === d.playerId)?.playerId === pid).reduce((s, d) => s + d._count, 0);
    A.demosOnEachOther = demoCount(pa.id);
    B.demosOnEachOther = demoCount(pb.id);
    const rec = res.ui.record ?? { wins: 0, losses: 0 };
    const ui: UiGames = {
        ...res.ui,
        title: `${pa.name} vs ${pb.name}${sw.label.length ? ` · ${sw.label.join(' · ')}` : ''}`,
        summary: [
            { label: `${pa.name} avg rating`, value: A.avgRating != null ? A.avgRating.toFixed(1) : '–' },
            { label: `${pb.name} avg rating`, value: B.avgRating != null ? B.avgRating.toFixed(1) : '–' },
            { label: 'Goals', value: `${A.goals}–${B.goals}` },
            { label: 'Demos on each other', value: `${A.demosOnEachOther}–${B.demosOnEachOther}` }
        ]
    };
    return {
        games: res.matched,
        record: { [`${pa.name} wins`]: rec.wins, [`${pb.name} wins`]: rec.losses },
        [pa.name]: A,
        [pb.name]: B,
        recent: res.games,
        ui
    };
}

/* ───────────────────────── one game ───────────────────────── */

export interface UiGameDetail {
    id: string;
    date: string;
    n: number | null;
    mode: string;
    map: string | null;
    blueScore: number;
    orangeScore: number;
    overtime: boolean;
    comeback: number | null;
    xg: [number | null, number | null];
    players: (Who & { gp: string; team: number; goals: number; assists: number; saves: number; shots: number; demos: number; rating: number | null; mvp: boolean })[];
    goals: { t: number; clock: string; team: number; who: Who | null; gp: string | null; assist: string | null; label: string; mph: number | null; score: string; href: string }[];
    moments: { t: number; who: Who; gp: string; label: string; points: number; href: string }[];
    reel: string | null;
    watch: string;
}

export interface GameQueryOne {
    gameId?: string;
    night?: number;
    n?: number;
    date?: string;
    player?: string;
    pick?: 'best' | 'worst' | 'latest';
}

export async function gameDetail(ctx: Ctx, q: GameQueryOne) {
    const { sessions, of } = await nightIndex(ctx.tz);
    let id = q.gameId ?? null;
    const p = q.player ? ctx.find(q.player) : null;
    if (q.player && !p) return { ui: null, error: `No player called "${q.player}". Players: ${ctx.names}` };
    if (!id) {
        let pool = sessions.flatMap((s) => [...s.games].reverse());
        if (q.night != null) pool = [...(sessions[q.night]?.games ?? [])].reverse();
        if (isDay(q.date)) pool = pool.filter((g) => dayIn(ctx.tz, g.playedAt) === q.date || dayIn(ctx.tz, sessions.find((s) => s.games.includes(g))!.start) === q.date);
        if (p) pool = pool.filter((g) => g.players.some((x) => x.playerId === p.id));
        if (!pool.length) return { ui: null, error: 'No game matches that.' };
        let g = pool[0];
        if (q.n != null) {
            const night = q.night != null ? sessions[q.night] : sessions.find((s) => s.games.includes(pool[0]));
            g = night?.games[q.n - 1] ?? g;
        } else if (p && q.pick === 'best') g = pool.reduce((x, y) => ((y.players.find((z) => z.playerId === p.id)?.rating ?? 0) > (x.players.find((z) => z.playerId === p.id)?.rating ?? 0) ? y : x));
        else if (p && q.pick === 'worst') g = pool.reduce((x, y) => ((y.players.find((z) => z.playerId === p.id)?.rating ?? 10) < (x.players.find((z) => z.playerId === p.id)?.rating ?? 10) ? y : x));
        id = g.id;
    }
    const game = await prisma.game.findUnique({
        where: { id },
        select: {
            id: true,
            playedAt: true,
            teamSize: true,
            mapName: true,
            duration: true,
            overtime: true,
            blueScore: true,
            orangeScore: true,
            winner: true,
            comeback: true,
            maxDeficit: true,
            blueStats: true,
            orangeStats: true,
            momentum: true,
            players: { select: { id: true, playerId: true, team: true, goals: true, assists: true, saves: true, shots: true, demos: true, rating: true, mvp: true, ratingMoments: true }, orderBy: [{ team: 'asc' }, { score: 'desc' }] },
            events: { where: { type: { in: ['goal', 'kickoff', 'touch', 'fifty'] } }, select: { type: true, time: true, team: true, playerId: true, targetId: true, value: true, tags: true }, orderBy: { time: 'asc' } }
        }
    });
    if (!game) return { ui: null, error: 'No such game.' };
    const clock = makeClock(game.events);
    const fmtClock = (t: number) => {
        const el = clock.at(t);
        const left = 300 - el;
        const s = Math.abs(Math.round(left));
        return `${left < 0 ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    const gp = new Map(game.players.map((x) => [x.id, x]));
    const score = [0, 0];
    const goals = game.events
        .filter((e) => e.type === 'goal')
        .map((e) => {
            score[e.team ?? 0]++;
            const s = gp.get(e.playerId ?? '');
            const a = gp.get(e.targetId ?? '');
            const styles = e.tags.filter((t) => t.startsWith('style:')).map((t) => t.slice(6));
            const own = e.tags.includes('own_goal');
            return {
                t: e.time,
                clock: fmtClock(e.time),
                team: e.team ?? 0,
                who: s ? ctx.whoOf(s.playerId) : null,
                gp: s?.id ?? null,
                assist: a ? ctx.whoOf(a.playerId).name : null,
                label: own ? 'Own goal' : styleLabel(styles[0] ?? 'ground'),
                mph: mph(e.value),
                score: `${score[0]}–${score[1]}`,
                href: watchHref(game.id, { t: e.time, ...(s ? { player: s.id } : {}) }),
                clutch: e.tags.filter((t) => t.startsWith('clutch:')).map((t) => CLUTCH[t.slice(7) as keyof typeof CLUTCH] ?? t)
            };
        });
    const [infos, scale] = await Promise.all([Promise.all(game.players.map((x) => gameRatingInfo(game.id, x.playerId))), gameRatingScale()]);
    const sc = scale ?? 1;
    type M = { t: number; k: string; d: number; why?: string };
    const allMoments = game.players.flatMap((x) => ((Array.isArray(x.ratingMoments) ? x.ratingMoments : []) as M[]).filter((m) => !NOT_A_PLAY.has(m.k)).map((m) => ({ m, x })));
    const top = [...allMoments].sort((a, b) => b.m.d - a.m.d).slice(0, 4);
    const low = [...allMoments].sort((a, b) => a.m.d - b.m.d).slice(0, 4);
    const moment = ({ m, x }: (typeof allMoments)[number]) => ({
        t: m.t,
        who: ctx.whoOf(x.playerId),
        gp: x.id,
        label: `${RATING_EVENT.get(m.k)?.label ?? m.k}${tidyWhy(m.why) ? ` (${tidyWhy(m.why)})` : ''}`,
        points: Math.round(m.d * sc * 100) / 100,
        href: watchHref(game.id, { t: m.t, player: x.id })
    });
    // Momentum: each team's share of the scoring threat, overall and by half.
    const mom = game.momentum as { teams?: { points?: [number, number | null, number?][] }[] } | null;
    const share = (lo: number, hi: number) => {
        const v = (i: number) => (mom?.teams?.[i]?.points ?? []).filter(([t, x]) => t >= lo && t < hi && x != null).reduce((s, [, x]) => s + (x ?? 0), 0);
        const b = v(0);
        const o = v(1);
        return b + o > 0 ? Math.round((b / (b + o)) * 100) : null;
    };
    const end = game.events.at(-1)?.time ?? game.duration;
    const mid = clock.segments.length ? (() => {
        // Replay time when 150 s of play had gone.
        let acc = 0;
        for (const [a, b] of clock.segments) {
            if (acc + (b - a) >= 150) return a + (150 - acc);
            acc += b - a;
        }
        return end / 2;
    })() : end / 2;
    const xg = (s: unknown) => {
        const v = (s as { xg?: unknown } | null)?.xg;
        return typeof v === 'number' ? Math.round(v * 100) / 100 : null;
    };
    const n = of.get(game.id);
    const line = (l: { label: string; points: number }) => `${l.label} ${l.points > 0 ? '+' : ''}${r2(l.points)}`;
    const ui: UiGameDetail = {
        id: game.id,
        date: dayIn(ctx.tz, game.playedAt),
        n: n?.n ?? null,
        mode: `${game.teamSize}v${game.teamSize}`,
        map: game.mapName,
        blueScore: game.blueScore,
        orangeScore: game.orangeScore,
        overtime: game.overtime,
        comeback: game.comeback ? game.maxDeficit : null,
        xg: [xg(game.blueStats), xg(game.orangeStats)],
        players: game.players.map((x) => ({ ...ctx.whoOf(x.playerId), gp: x.id, team: x.team, goals: x.goals, assists: x.assists, saves: x.saves, shots: x.shots, demos: x.demos, rating: x.rating, mvp: x.mvp })),
        goals: goals.map(({ clutch: _c, ...g }) => (void _c, g)),
        moments: [...top.map(moment), ...low.map(moment)],
        reel: goals.length ? reelHref(goals.map((g) => ({ gameId: game.id, t: g.t, player: g.gp, label: g.label })), `Every goal, ${fmtDayIn(ctx.tz, game.playedAt)}`) : null,
        watch: watchHref(game.id, { clip: false })
    };
    return {
        gameId: game.id,
        when: n ? `${fmtDayIn(ctx.tz, game.playedAt)} game ${n.n} of ${sessions[n.night].games.length}` : fmtDayIn(ctx.tz, game.playedAt),
        mode: ui.mode,
        score: `blue ${game.blueScore}-${game.orangeScore} orange${game.overtime ? ' (overtime)' : ''}`,
        ...(game.comeback ? { comebackFrom: game.maxDeficit } : {}),
        xg: { blue: ui.xg[0], orange: ui.xg[1] },
        threatShareBlue: { wholeGame: share(0, Infinity), firstHalf: share(0, mid), secondHalf: share(mid, Infinity) },
        players: game.players.map((x, i) => {
            const info = infos[i];
            return {
                name: ctx.whoOf(x.playerId).name,
                team: x.team === 0 ? 'blue' : 'orange',
                g: x.goals,
                a: x.assists,
                sv: x.saves,
                sh: x.shots,
                demos: x.demos,
                rating: r1(x.rating),
                ...(x.mvp ? { mvp: true } : {}),
                topAdds: info?.breakdown.plus.slice(0, 2).map(line),
                topCosts: info?.breakdown.minus.slice(0, 2).map(line)
            };
        }),
        goals: goals.map((g) => ({ clock: g.clock, by: g.who?.name, ...(g.assist ? { assist: g.assist } : {}), how: g.label, mph: g.mph, score: g.score, ...(g.clutch.length ? { clutch: g.clutch.join(', ') } : {}) })),
        biggestPlays: top.map((x) => ({ who: ctx.whoOf(x.x.playerId).name, clock: fmtClock(x.m.t), what: moment(x).label, rating: moment(x).points })),
        worstMoments: low.map((x) => ({ who: ctx.whoOf(x.x.playerId).name, clock: fmtClock(x.m.t), what: moment(x).label, rating: moment(x).points })),
        note: 'Blue is listed first in scores. The card links every goal and moment into the 3D viewer.',
        ui
    };
}

/* ───────────────────────── player over time ───────────────────────── */

export interface UiTrend {
    stat: string;
    unit: string;
    by: 'night' | 'game' | 'month';
    series: (Who & { points: { label: string; v: number; display: string }[]; overall: string })[];
}

export async function playerTrend(ctx: Ctx, names: string[], slug: string, by: 'night' | 'game' | 'month', last: number) {
    const s = statBySlug(slug);
    if (!s) return { ui: null, error: `Unknown stat ${slug}.` };
    const ps = names.map((n) => ({ n, p: ctx.find(n) }));
    for (const x of ps) if (!x.p) return { ui: null, error: `No player called "${x.n}". Players: ${ctx.names}` };
    const ids = ps.map((x) => x.p!.id);
    const lines = await prisma.gamePlayer.findMany({
        where: { playerId: { in: ids } },
        select: { playerId: true, gameId: true, [s.column]: true, game: { select: { playedAt: true } } } as { playerId: true; gameId: true; game: { select: { playedAt: true } } },
        orderBy: { game: { playedAt: 'asc' } }
    });
    const { of } = await nightIndex(ctx.tz);
    const val = (l: (typeof lines)[number]) => {
        const v = (l as unknown as Record<string, unknown>)[s.column];
        return typeof v === 'number' && Number.isFinite(v) ? v : null;
    };
    const agg = (vs: number[]) => (s.kind === 'max-speed' ? Math.max(...vs) : vs.reduce((a, b) => a + b, 0) / vs.length);
    const series = ids.map((id) => {
        const mine = lines.filter((l) => l.playerId === id);
        const buckets = new Map<string, { label: string; vs: number[] }>();
        mine.forEach((l, i) => {
            const v = val(l);
            if (v == null) return;
            const key = by === 'game' ? String(i) : by === 'month' ? dayIn(ctx.tz, l.game.playedAt).slice(0, 7) : (of.get(l.gameId)?.date ?? dayIn(ctx.tz, l.game.playedAt));
            const label = by === 'game' ? `${fmtDayIn(ctx.tz, l.game.playedAt)} g${of.get(l.gameId)?.n ?? ''}` : by === 'month' ? l.game.playedAt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: ctx.tz }) : fmtDayIn('UTC', new Date(`${key}T12:00:00Z`));
            (buckets.get(key) ?? buckets.set(key, { label, vs: [] }).get(key)!).vs.push(v);
        });
        const points = [...buckets.values()].slice(-last).map((b) => {
            const v = agg(b.vs);
            return { label: b.label, v, display: fmtStat(s, v, true), games: b.vs.length };
        });
        const allVs = mine.map(val).filter((v): v is number => v != null);
        return { ...ctx.whoOf(id), points, overall: allVs.length ? fmtStat(s, agg(allVs), true) : '–' };
    });
    const unit = s.kind === 'count' ? 'per game' : s.kind === 'max-speed' ? 'best' : 'average';
    return {
        stat: `${s.label} (${unit}, by ${by})`,
        series: series.map((x) => ({ name: x.name, overall: x.overall, points: x.points.map((p) => `${p.label}: ${p.display}${by === 'game' ? '' : ` (${p.games}g)`}`) })),
        ui: { stat: s.label, unit, by, series: series.map((x) => ({ id: x.id, name: x.name, img: x.img, overall: x.overall, points: x.points.map(({ label, v, display }) => ({ label, v, display })) })) } satisfies UiTrend
    };
}

/* ───────────────────────── streaks & career highs ───────────────────────── */

export interface UiFacts {
    section: string;
    title: string;
    note: string | null;
    href: string | null;
    items: { who?: Who[]; title: string; detail?: string; value?: string; tone?: 'up' | 'down' | 'flat'; href?: string }[];
}

export async function playerStreaks(ctx: Ctx, name: string) {
    const p = ctx.find(name);
    if (!p) return { ui: null, error: `No player called "${name}". Players: ${ctx.names}` };
    const lines = await prisma.gamePlayer.findMany({
        where: { playerId: p.id },
        orderBy: { game: { playedAt: 'asc' } },
        select: { gameId: true, won: true, goals: true, assists: true, saves: true, demos: true, shots: true, mvp: true, rating: true, game: { select: { playedAt: true, blueScore: true, orangeScore: true } } }
    });
    if (!lines.length) return { ui: null, error: `${p.name} has no games.` };
    type L = (typeof lines)[number];
    const run = (ok: (l: L) => boolean) => {
        let best = { n: 0, from: -1, to: -1 };
        let cur = 0;
        lines.forEach((l, i) => {
            cur = ok(l) ? cur + 1 : 0;
            if (cur > best.n) best = { n: cur, from: i - cur + 1, to: i };
        });
        let now = 0;
        for (let i = lines.length - 1; i >= 0 && ok(lines[i]); i--) now++;
        return { best: best.n, now, span: best.n ? `${fmtDayIn(ctx.tz, lines[best.from].game.playedAt)}${best.from !== best.to && dayIn(ctx.tz, lines[best.from].game.playedAt) !== dayIn(ctx.tz, lines[best.to].game.playedAt) ? ` → ${fmtDayIn(ctx.tz, lines[best.to].game.playedAt)}` : ''}` : '' };
    };
    const streaks = [
        { key: 'Win streak', ...run((l) => l.won) },
        { key: 'Losing streak', ...run((l) => !l.won) },
        { key: 'Games in a row scoring', ...run((l) => l.goals > 0) },
        { key: 'Games in a row with a save', ...run((l) => l.saves > 0) },
        { key: 'Games in a row rated 7+', ...run((l) => (l.rating ?? 0) >= 7) },
        { key: 'Games in a row without a goal', ...run((l) => l.goals === 0) }
    ];
    const high = (k: 'goals' | 'assists' | 'saves' | 'demos' | 'shots' | 'rating', lowest = false) => {
        const pool = lines.filter((l) => l[k] != null);
        if (!pool.length) return null;
        const b = pool.reduce((x, y) => ((lowest ? (y[k] ?? 0) < (x[k] ?? 0) : (y[k] ?? 0) > (x[k] ?? 0)) ? y : x));
        return { v: b[k] as number, l: b };
    };
    const highs = [
        ['Most goals in a game', high('goals')],
        ['Most assists in a game', high('assists')],
        ['Most saves in a game', high('saves')],
        ['Most demos in a game', high('demos')],
        ['Best rating', high('rating')],
        ['Worst rating', high('rating', true)]
    ] as const;
    const last10 = lines.slice(-10);
    const ui: UiFacts = {
        section: 'streaks',
        title: `${p.name}: streaks & career highs`,
        note: `${lines.length} games · last 10: ${last10.filter((l) => l.won).length}-${last10.filter((l) => !l.won).length}`,
        href: `/players/${p.id}`,
        items: [
            ...streaks.map((s) => ({ title: s.key, detail: [s.span ? `Longest: ${s.span}` : null, s.now ? `${s.now} running now` : null].filter(Boolean).join(' · '), value: String(s.best), tone: (s.key.startsWith('Losing') || s.key.includes('without') ? 'down' : 'up') as 'up' | 'down' })),
            ...highs
                .filter(([, h]) => h)
                .map(([label, h]) => ({
                    title: label,
                    detail: `${fmtDayIn(ctx.tz, h!.l.game.playedAt)} · ${h!.l.won ? 'W' : 'L'} ${h!.l.game.blueScore}–${h!.l.game.orangeScore}`,
                    value: label.includes('rating') ? h!.v.toFixed(1) : String(h!.v),
                    tone: (label === 'Worst rating' ? 'down' : 'flat') as 'down' | 'flat',
                    href: `/games/${h!.l.gameId}`
                }))
        ]
    };
    return {
        player: p.name,
        games: lines.length,
        streaks: Object.fromEntries(streaks.map((s) => [s.key, { longest: s.best, when: s.span || undefined, current: s.now || undefined }])),
        careerHighs: Object.fromEntries(highs.filter(([, h]) => h).map(([label, h]) => [label, `${label.includes('rating') ? h!.v.toFixed(1) : h!.v} on ${fmtDayIn(ctx.tz, h!.l.game.playedAt)}`])),
        totals: { wins: lines.filter((l) => l.won).length, goals: lines.reduce((s, l) => s + l.goals, 0), assists: lines.reduce((s, l) => s + l.assists, 0), saves: lines.reduce((s, l) => s + l.saves, 0), mvps: lines.filter((l) => l.mvp).length },
        ui
    };
}
