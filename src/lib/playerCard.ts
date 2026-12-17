/**
 * The collectible player card on /players/[id]: an overall (Power), a role and
 * six face attributes, plus the extras shown on the back.
 *
 * Face attributes are 1–99 group percentiles. Each is built from a few per-5-
 * minute rates (overtime counts as extra time, so long games don't inflate
 * anything):
 *
 *   ATT Attack      goals, shots and xG
 *   FIN Finishing   goals above xG per shot, shooting %, big chances missed (−)
 *   PAS Passing     assists, passes and set-up chances (rating's "setup" credit)
 *   DEF Defence     saves, cleared danger, held attacks up, beaten as last back (−)
 *   POS Positioning out of the play (−), double commits (−), caught upfield (−),
 *                   support spacing (−)
 *   DUE Duels       50/50 win %, won the ball, demos
 *
 * Each rate is z-scored over the players with the ranking's minimum games
 * (powerMinGames), the attribute's components are averaged and re-scaled to
 * one SD, pulled toward the middle by n / (n + POWER_SHRINK_GAMES) like Power,
 * and turned into a percentile with the normal curve (50 = the group's middle).
 *
 * Role (2v2/3v3 lines; 1v1-only players have no lean):
 *   lean = z of (time as most-forward − time as most-back) share of play.
 *   Striker  STK = (lean + zATT) / 2
 *   Anchor   ANC = (zDEF − lean) / 2
 *   Playmaker PLY = 0.75 × zPAS
 *   Enforcer ENF = 0.75 × zDUE
 * (0.75 puts single-term roles on the same spread as the two-term averages.)
 * Highest wins; under ROLE_MIN it's All-rounder ALL. All z here are the shrunk
 * ones, so early players lean All-rounder.
 */
import { cache } from 'react';
import { prisma } from './prisma';
import { partsOf } from './rating';
import { POWER_SHRINK_GAMES, powerMinGames, powerTier, type PowerCell } from './power';
import { getChemistry } from './chemistryQueries';
import { GOAL_STYLES, type GoalStyle } from './goalStyle';
import type { GoalProfile } from './insights';
import type { PlayerProfile } from './playerQueries';
import { cached } from './cache';

// ───────────────────────── definitions ─────────────────────────

export type CardStatKey = 'att' | 'fin' | 'pas' | 'def' | 'pos' | 'due';

export const CARD_STATS: { key: CardStatKey; code: string; label: string; info: string }[] = [
    {
        key: 'att',
        code: 'ATT',
        label: 'Attack',
        info: 'Attack: goals, shots and expected goals (xG) per 5 minutes, against the rest of the group.'
    },
    {
        key: 'fin',
        code: 'FIN',
        label: 'Finishing',
        info: 'Finishing: goals scored above the xG of their shots, shooting %, and big chances missed (fewer is better).'
    },
    {
        key: 'pas',
        code: 'PAS',
        label: 'Passing',
        info: 'Passing: assists, passes, and chances set up for a teammate (the touch before their shot) per 5 minutes.'
    },
    {
        key: 'def',
        code: 'DEF',
        label: 'Defence',
        info: 'Defence: saves, cleared danger, holding attacks up without the ball, and how rarely they’re beaten as last back.'
    },
    {
        key: 'pos',
        code: 'POS',
        label: 'Positioning',
        info: 'Positioning: how rarely they’re out of the play, double commit, get caught upfield when a goal goes in, or leave a teammate without cover.'
    },
    {
        key: 'due',
        code: 'DUE',
        label: 'Duels',
        info: 'Duels: 50/50 win %, winning the ball off the opponents, and demos per 5 minutes.'
    }
];

export const CARD_STATS_INFO =
    'Percentiles within this group: 50 is the middle, 90 beats about nine in ten here. Few games pull it toward 50.';

export type RoleCode = 'STK' | 'ANC' | 'PLY' | 'ENF' | 'ALL';
export const ROLES: Record<RoleCode, { label: string; info: string }> = {
    STK: {
        label: 'Striker',
        info: 'Plays furthest up the field more than most and leads the attack.'
    },
    ANC: {
        label: 'Anchor',
        info: 'Hangs back as the last man more than most and does the defending.'
    },
    PLY: { label: 'Playmaker', info: 'Stands out for passing and setting teammates up.' },
    ENF: { label: 'Enforcer', info: 'Stands out in 50/50s, winning the ball back and demos.' },
    ALL: {
        label: 'All-rounder',
        info: 'No one part of the game stands out: does a bit of everything.'
    }
};
const ROLE_MIN = 0.35;

/** Card finish per Power tier (keys match POWER_TIERS labels). */
export type CardFinish = 'prism' | 'gold' | 'silver' | 'steel' | 'bronze' | 'iron' | 'blank';
const FINISH_BY_TIER: Record<string, CardFinish> = {
    Elite: 'prism',
    Top: 'gold',
    Strong: 'silver',
    'Mid-pack': 'steel',
    Chasing: 'bronze',
    Struggling: 'iron'
};

// ───────────────────────── pool (every player) ─────────────────────────

interface Sums {
    games: number;
    seconds: number;
    goals: number;
    shots: number;
    assists: number;
    saves: number;
    passes: number;
    demos: number;
    fiftyWins: number;
    fiftyLosses: number;
    outOfPlayTime: number;
    doubleCommits: number;
    caughtAhead: number;
    concededLastBack: number;
    /** xG and the goals/shots/seconds of games that had it. */
    xg: number;
    xgGoals: number;
    xgShots: number;
    xgSeconds: number;
    /** Rating parts (raw points) summed over the games that had them, and those games' seconds. */
    parts: Record<string, number>;
    partSeconds: number;
    /** Team-mode positioning. */
    tracked: number;
    mostBack: number;
    mostForward: number;
}

const empty = (): Sums => ({
    games: 0,
    seconds: 0,
    goals: 0,
    shots: 0,
    assists: 0,
    saves: 0,
    passes: 0,
    demos: 0,
    fiftyWins: 0,
    fiftyLosses: 0,
    outOfPlayTime: 0,
    doubleCommits: 0,
    caughtAhead: 0,
    concededLastBack: 0,
    xg: 0,
    xgGoals: 0,
    xgShots: 0,
    xgSeconds: 0,
    parts: {},
    partSeconds: 0,
    tracked: 0,
    mostBack: 0,
    mostForward: 0
});

type Rate = (s: Sums) => number | null;
const per5 = (n: number, seconds: number) => (seconds > 0 ? (n * 300) / seconds : null);
const col =
    (k: keyof Sums): Rate =>
    (s) =>
        per5(s[k] as number, s.seconds);
const part =
    (k: string): Rate =>
    (s) =>
        s.partSeconds > 0 ? per5(s.parts[k] ?? 0, s.partSeconds) : null;
const neg =
    (r: Rate): Rate =>
    (s) => {
        const v = r(s);
        return v == null ? null : -v;
    };

/** Components of each attribute: higher is always better. */
const COMPONENTS: Record<CardStatKey, Rate[]> = {
    att: [col('goals'), col('shots'), (s) => per5(s.xg, s.xgSeconds)],
    fin: [
        (s) => (s.xgShots >= 3 ? (s.xgGoals - s.xg) / s.xgShots : null),
        (s) => (s.shots >= 3 ? s.goals / s.shots : null),
        part('bigMiss')
    ],
    pas: [col('assists'), col('passes'), part('setup')],
    def: [
        col('saves'),
        part('cleared'),
        part('defence'),
        (s) => (s.partSeconds > 0 ? part('lastBack')(s) : neg(col('concededLastBack'))(s))
    ],
    pos: [
        neg(col('outOfPlayTime')),
        neg(col('doubleCommits')),
        neg(col('caughtAhead')),
        part('spacing')
    ],
    due: [
        (s) =>
            s.fiftyWins + s.fiftyLosses >= 5 ? s.fiftyWins / (s.fiftyWins + s.fiftyLosses) : null,
        part('won'),
        col('demos')
    ]
};

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sdOf = (a: number[]) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf). */
function phi(z: number): number {
    const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const erf =
        1 -
        ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
            0.254829592) *
            t *
            Math.exp(-x * x);
    return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
const toPct = (z: number) => Math.max(1, Math.min(99, Math.round(phi(z) * 100)));

export interface CardAttrs {
    stats: Record<CardStatKey, number>;
    /** Shrunk z per attribute (what the role reads). */
    z: Record<CardStatKey, number>;
    role: RoleCode;
    /** Per-5-minute numbers for the tooltips. */
    detail: Record<CardStatKey, string>;
}

const f2 = (v: number | null) => (v == null ? '–' : v.toFixed(2));
const f1 = (v: number | null) => (v == null ? '–' : v.toFixed(1));
const pctS = (v: number | null) => (v == null ? '–' : `${Math.round(v * 100)}%`);

function detailOf(s: Sums): Record<CardStatKey, string> {
    const p5 = (n: number) => per5(n, s.seconds);
    const shotPct = s.shots ? s.goals / s.shots : null;
    const fifty = s.fiftyWins + s.fiftyLosses ? s.fiftyWins / (s.fiftyWins + s.fiftyLosses) : null;
    const vsXg = s.xgSeconds > 0 ? s.xgGoals - s.xg : null;
    return {
        att: `${f2(p5(s.goals))} goals, ${f2(p5(s.shots))} shots, ${f2(per5(s.xg, s.xgSeconds))} xG per 5 min.`,
        fin: `${pctS(shotPct)} of shots scored${vsXg == null ? '' : `, ${vsXg >= 0 ? '+' : '−'}${Math.abs(vsXg).toFixed(1)} goals vs xG`}.`,
        pas: `${f2(p5(s.assists))} assists, ${f2(p5(s.passes))} passes per 5 min.`,
        def: `${f2(p5(s.saves))} saves per 5 min, ${s.concededLastBack} goals let in as last back.`,
        pos: `${f1(p5(s.outOfPlayTime))}s out of the play, ${f2(p5(s.doubleCommits))} double commits per 5 min.`,
        due: `${pctS(fifty)} of 50/50s won, ${f2(p5(s.demos))} demos per 5 min.`
    };
}

/** Every player's card attributes and role (cached per request). */
const getCardAttrsUncached = cache(async (): Promise<Map<string, CardAttrs>> => {
    const lines = await prisma.gamePlayer.findMany({
        select: {
            playerId: true,
            goals: true,
            shots: true,
            assists: true,
            saves: true,
            passes: true,
            demos: true,
            fiftyWins: true,
            fiftyLosses: true,
            outOfPlayTime: true,
            doubleCommits: true,
            caughtAhead: true,
            concededLastBack: true,
            xg: true,
            ratingParts: true,
            trackedTime: true,
            timeMostBack: true,
            timeMostForward: true,
            game: { select: { duration: true, teamSize: true } }
        }
    });
    const sums = new Map<string, Sums>();
    for (const l of lines) {
        let s = sums.get(l.playerId);
        if (!s) sums.set(l.playerId, (s = empty()));
        const secs = Math.max(60, l.game.duration || 300);
        s.games++;
        s.seconds += secs;
        s.goals += l.goals;
        s.shots += l.shots;
        s.assists += l.assists;
        s.saves += l.saves;
        s.passes += l.passes;
        s.demos += l.demos;
        s.fiftyWins += l.fiftyWins;
        s.fiftyLosses += l.fiftyLosses;
        s.outOfPlayTime += l.outOfPlayTime;
        s.doubleCommits += l.doubleCommits;
        s.caughtAhead += l.caughtAhead;
        s.concededLastBack += l.concededLastBack;
        if (l.xg != null) {
            s.xg += l.xg;
            s.xgGoals += l.goals;
            s.xgShots += l.shots;
            s.xgSeconds += secs;
        }
        const parts = partsOf({ ratingParts: l.ratingParts } as Parameters<typeof partsOf>[0]);
        if (parts) {
            for (const [k, v] of Object.entries(parts))
                if (Number.isFinite(v)) s.parts[k] = (s.parts[k] ?? 0) + v;
            s.partSeconds += secs;
        }
        if (l.game.teamSize > 1 && l.trackedTime > 0) {
            s.tracked += l.trackedTime;
            s.mostBack += l.timeMostBack;
            s.mostForward += l.timeMostForward;
        }
    }

    const all = [...sums.entries()];
    const minGames = powerMinGames(all.map(([, s]) => s.games));
    const pool = all.filter(([, s]) => s.games >= minGames);
    const shrink = (n: number) => n / (n + POWER_SHRINK_GAMES);

    /** z of a rate for any player, against the pool's mean / SD (null when the player has no value). */
    const zFn = (r: Rate) => {
        const vals = pool
            .map(([, s]) => r(s))
            .filter((v): v is number => v != null && Number.isFinite(v));
        const m = mean(vals);
        const sd = sdOf(vals);
        return (s: Sums) => {
            const v = r(s);
            return v == null || !Number.isFinite(v) || sd < 1e-9 ? null : (v - m) / sd;
        };
    };

    // Raw composite per attribute, then re-scaled to one SD over the pool.
    const rawZ = new Map<string, Record<CardStatKey, number>>();
    const keys = CARD_STATS.map((c) => c.key);
    const compZ = Object.fromEntries(keys.map((k) => [k, COMPONENTS[k].map(zFn)])) as Record<
        CardStatKey,
        ((s: Sums) => number | null)[]
    >;
    for (const [id, s] of all) {
        const r = {} as Record<CardStatKey, number>;
        for (const k of keys) {
            const zs = compZ[k].map((f) => f(s)).filter((v): v is number => v != null);
            r[k] = zs.length ? mean(zs) : 0;
        }
        rawZ.set(id, r);
    }
    const scale = Object.fromEntries(
        keys.map((k) => {
            const sd = sdOf(pool.map(([id]) => rawZ.get(id)![k]));
            return [k, sd > 1e-9 ? 1 / sd : 0];
        })
    ) as Record<CardStatKey, number>;

    const leanOf = (s: Sums) => (s.tracked > 0 ? (s.mostForward - s.mostBack) / s.tracked : null);
    const leanZ = zFn(leanOf);

    const out = new Map<string, CardAttrs>();
    for (const [id, s] of all) {
        const k1 = shrink(s.games);
        const z = Object.fromEntries(
            keys.map((k) => [k, rawZ.get(id)![k] * scale[k] * k1])
        ) as Record<CardStatKey, number>;
        const lean = (leanZ(s) ?? 0) * k1;
        const affinity: [RoleCode, number][] = [
            ['STK', (lean + z.att) / 2],
            ['ANC', (z.def - lean) / 2],
            ['PLY', 0.75 * z.pas],
            ['ENF', 0.75 * z.due]
        ];
        const best = affinity.reduce((a, b) => (b[1] > a[1] ? b : a));
        out.set(id, {
            z,
            stats: Object.fromEntries(keys.map((k) => [k, toPct(z[k])])) as Record<
                CardStatKey,
                number
            >,
            role: best[1] >= ROLE_MIN ? best[0] : 'ALL',
            detail: detailOf(s)
        });
    }
    return out;
});

// ───────────────────────── one player's card ─────────────────────────

export interface CardWho {
    id: string;
    name: string;
    img: string | null;
}

export interface PlayerCardData {
    id: string;
    name: string;
    img: string | null;
    platform: string | null;
    power: number | null;
    finish: CardFinish;
    tierLabel: string | null;
    early: boolean;
    /** Games still needed before Power shows. */
    needs: number;
    rank: number | null;
    of: number;
    role: { code: RoleCode; label: string; info: string };
    stats: {
        key: CardStatKey;
        code: string;
        label: string;
        value: number;
        info: string;
        detail: string | null;
    }[];
    rating: { avg: number | null; early: boolean };
    games: number;
    back: {
        wins: number;
        losses: number;
        mvps: number;
        streak: number;
        bestStreak: number;
        perGame: { goals: number; assists: number; saves: number; shots: number };
        best: { gameId: string; rating: number } | null;
        style: { label: string; n: number; of: number } | null;
        duo: (CardWho & { score: number | null; games: number; wins: number }) | null;
        victim: (CardWho & { n: number }) | null;
        nemesis: (CardWho & { n: number }) | null;
        hardestHit: { display: string; gameId: string | null } | null;
        car: string | null;
        camera: {
            fov: number | null;
            distance: number | null;
            height: number | null;
            angle: number | null;
            stiffness: number | null;
        } | null;
    };
}

const PLATFORMS: Record<string, string> = {
    steam: 'Steam',
    epic: 'Epic',
    psn: 'PlayStation',
    ps4: 'PlayStation',
    xbox: 'Xbox',
    xboxone: 'Xbox',
    switch: 'Switch'
};

const numOr = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

function carOf(loadout: unknown): string | null {
    const l = loadout as { car?: unknown; items?: { body?: { name?: unknown } } } | null;
    const v = l?.car ?? l?.items?.body?.name;
    return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function cameraOf(camera: unknown): PlayerCardData['back']['camera'] {
    if (!camera || typeof camera !== 'object') return null;
    const c = camera as Record<string, unknown>;
    const out = {
        fov: numOr(c.fov),
        distance: numOr(c.distance),
        height: numOr(c.height),
        angle: numOr(c.pitch),
        stiffness: numOr(c.stiffness)
    };
    return Object.values(out).some((v) => v != null) ? out : null;
}

/** Everything the card shows for one player (plain object for the client component). */
export async function getPlayerCard(
    p: PlayerProfile,
    power: PowerCell | null,
    goals: GoalProfile | undefined
): Promise<PlayerCardData> {
    const [attrs, chem] = await Promise.all([getCardAttrs(), getChemistry().catch(() => null)]);
    const id = p.player.id;
    const a = attrs.get(id);
    const h = p.hero;
    const G = h.games || 1;
    const role = a?.role ?? 'ALL';

    // Best duo by chemistry score (scored duos first, then most games together).
    const duos = (chem?.duos ?? []).filter((d) => d.players.some((x) => x.playerId === id));
    const pickDuo = [...duos].sort(
        (x, y) => (y.score ?? -1) - (x.score ?? -1) || y.games - x.games
    )[0];
    const mate = pickDuo?.players.find((x) => x.playerId !== id);

    const style =
        goals?.main && goals.goals > 0
            ? {
                  label: GOAL_STYLES[goals.main as GoalStyle].label,
                  n: goals.styles[goals.main],
                  of: goals.goals
              }
            : null;
    const top = <
        T extends { who: { id: string; name: string; img: string | null }; count: number }
    >(
        list: T[]
    ) =>
        list[0]
            ? { id: list[0].who.id, name: list[0].who.name, img: list[0].who.img, n: list[0].count }
            : null;

    const tier = power?.power != null ? powerTier(power.power) : null;
    return {
        id,
        name: p.player.name,
        img: p.player.img,
        platform: p.player.platform
            ? (PLATFORMS[p.player.platform.toLowerCase()] ?? p.player.platform)
            : null,
        power: power?.power ?? null,
        finish: tier ? FINISH_BY_TIER[tier.label] : 'blank',
        tierLabel: tier?.label ?? null,
        early: !!power?.early,
        needs: power?.needs ?? 0,
        rank: power?.rank ?? null,
        of: power?.of ?? 0,
        role: { code: role, ...ROLES[role] },
        stats: CARD_STATS.map((c) => ({
            key: c.key,
            code: c.code,
            label: c.label,
            value: a?.stats[c.key] ?? 50,
            info: c.info,
            detail: a?.detail[c.key] ?? null
        })),
        rating: { avg: p.rating.avg.avg, early: p.rating.avg.early },
        games: h.games,
        back: {
            wins: h.wins,
            losses: h.losses,
            mvps: h.mvps,
            streak: h.streak,
            bestStreak: h.bestWin,
            perGame: {
                goals: h.goals / G,
                assists: h.assists / G,
                saves: h.saves / G,
                shots: h.shots / G
            },
            best: p.rating.best
                ? { gameId: p.rating.best.gameId, rating: p.rating.best.rating }
                : null,
            style,
            duo:
                mate && pickDuo
                    ? {
                          id: mate.playerId,
                          name: mate.name,
                          img: mate.img,
                          score: pickDuo.score,
                          games: pickDuo.games,
                          wins: pickDuo.wins
                      }
                    : null,
            victim: top(p.demos.victims),
            nemesis: top(p.demos.nemeses),
            hardestHit: p.highs.hardestHit
                ? {
                      display: p.highs.hardestHit.display,
                      gameId: p.highs.hardestHit.game?.gameId ?? null
                  }
                : null,
            car: carOf(p.gear?.loadout),
            camera: cameraOf(p.gear?.camera)
        }
    };
}

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getCardAttrs = cache(cached('getCardAttrs', getCardAttrsUncached));
