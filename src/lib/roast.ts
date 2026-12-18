/**
 * "Roast" stats built from stored events. Demo revenge lives here; open-net
 * misses, costly whiffs, own goals and save difficulty come from the play-by-
 * play parser data and are added alongside.
 */
import { cache } from 'react';
import { prisma } from './prisma';
import { cached } from './cache';

/** How quickly you have to demo your demoer back for it to count as revenge (respawning takes ~3 s). */
export const REVENGE_WINDOW_S = 20;
/** Demos within this of each other are a trade (both blew up at once), not revenge. */
const TRADE_S = 1;

export interface RevengeMoment {
    gameId: string;
    /** Time of the revenge demo (replay seconds). */
    time: number;
    /** Seconds between being demoed and getting the revenge. */
    after: number;
    avenger: { gpId: string; playerId: string; name: string; img: string | null };
    victim: { gpId: string; playerId: string; name: string; img: string | null };
    playedAt: Date;
}

export interface RevengeRow {
    playerId: string;
    name: string;
    img: string | null;
    /** Times they got revenge. */
    revenges: number;
    /** Times they were demoed. */
    demoed: number;
    /** Revenges per time demoed. */
    rate: number;
    /** Times someone got revenge on them. */
    revengedOn: number;
}

export interface DemoRevenge {
    moments: RevengeMoment[];
    players: RevengeRow[];
    /** Revenge demos followed by a goal for the avenger's team within 5 s. */
    revengeGoals: number;
    /** Two players demolishing each other at the same moment. */
    trades: number;
}

/** Every "you demoed me, so I demoed you back within 10 s" moment, and who does it most. */
const getDemoRevengeUncached = cache(async (): Promise<DemoRevenge> => {
    const demos = await prisma.gameEvent.findMany({
        where: { type: 'demo', playerId: { not: null }, targetId: { not: null } },
        orderBy: [{ gameId: 'asc' }, { time: 'asc' }],
        select: {
            gameId: true,
            time: true,
            team: true,
            playerId: true,
            targetId: true,
            game: { select: { playedAt: true } },
            player: { select: { id: true, playerId: true, player: { select: { name: true, imageUrl: true } } } },
            target: { select: { id: true, playerId: true, player: { select: { name: true, imageUrl: true } } } }
        }
    });
    const goals = await prisma.gameEvent.findMany({ where: { type: 'goal' }, select: { gameId: true, time: true, team: true } });

    const who = (gp: NonNullable<(typeof demos)[number]['player']>) => ({
        gpId: gp.id,
        playerId: gp.playerId,
        name: gp.player.name,
        img: gp.player.imageUrl
    });

    const moments: RevengeMoment[] = [];
    const rows = new Map<string, RevengeRow>();
    const row = (p: { playerId: string; name: string; img: string | null }) => {
        let r = rows.get(p.playerId);
        if (!r) rows.set(p.playerId, (r = { playerId: p.playerId, name: p.name, img: p.img, revenges: 0, demoed: 0, rate: 0, revengedOn: 0 }));
        return r;
    };

    let revengeGoals = 0;
    let trades = 0;
    demos.forEach((d, i) => {
        if (!d.player || !d.target) return;
        row(who(d.target)).demoed++;
        row(who(d.player));
        // Was this demo payback for one the attacker just suffered from this victim?
        for (let j = i - 1; j >= 0; j--) {
            const prev = demos[j];
            if (prev.gameId !== d.gameId || d.time - prev.time > REVENGE_WINDOW_S) break;
            if (prev.playerId === d.targetId && prev.targetId === d.playerId) {
                if (d.time - prev.time < TRADE_S) {
                    trades++;
                    break;
                }
                const avenger = who(d.player);
                const victim = who(d.target);
                moments.push({ gameId: d.gameId, time: d.time, after: d.time - prev.time, avenger, victim, playedAt: d.game.playedAt });
                row(avenger).revenges++;
                row(victim).revengedOn++;
                if (goals.some((g) => g.gameId === d.gameId && g.team === d.team && g.time >= d.time && g.time - d.time <= 5)) revengeGoals++;
                break;
            }
        }
    });

    const players = [...rows.values()]
        .map((r) => ({ ...r, rate: r.demoed ? r.revenges / r.demoed : 0 }))
        .sort((a, b) => b.revenges - a.revenges || b.rate - a.rate);
    return { moments: moments.sort((a, b) => a.after - b.after), players, revengeGoals, trades };
});

// ───────────────────────── hall of shame ─────────────────────────

export interface ShameMoment {
    gameId: string;
    gpId: string;
    time: number;
    playedAt: Date;
    who: { playerId: string; name: string; img: string | null };
    /** What it was worth: chance missed (xG) or chance it handed over. */
    xg: number | null;
    detail: string;
}

export interface ShameCount {
    playerId: string;
    name: string;
    img: string | null;
    count: number;
}

export interface HallOfShame {
    openNetMisses: ShameMoment[];
    costlyWhiffs: ShameMoment[];
    ownGoals: ShameMoment[];
    /** Solo crashes into the post or crossbar that left the car dead (rating/plays.ts postMunches). */
    postMunches: ShameMoment[];
    /** Tallies per player for each list. */
    tally: { openNetMisses: ShameCount[]; costlyWhiffs: ShameCount[]; ownGoals: ShameCount[]; postMunches: ShameCount[] };
    revenge: DemoRevenge;
}

const pct = (v: unknown) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : null);

/** The moments everyone wants to forget, each linkable into the 3D viewer. */
const getHallOfShameUncached = cache(async (): Promise<HallOfShame> => {
    const select = {
        gameId: true,
        time: true,
        tags: true,
        data: true,
        playerId: true,
        game: { select: { playedAt: true } },
        player: { select: { id: true, playerId: true, player: { select: { name: true, imageUrl: true } } } }
    } as const;
    const [misses, whiffs, ownGoalEvents, revenge, munchLines] = await Promise.all([
        prisma.gameEvent.findMany({ where: { tags: { has: 'open_net_miss' } }, select }),
        prisma.gameEvent.findMany({ where: { type: 'whiff', tags: { has: 'led_to_goal' } }, select }),
        prisma.gameEvent.findMany({ where: { type: 'goal', tags: { has: 'own_goal' } }, select }),
        getDemoRevenge(),
        prisma.gamePlayer.findMany({
            where: { postsMunched: { gt: 0 } },
            select: { id: true, gameId: true, playerId: true, postMunchTimes: true, game: { select: { playedAt: true } }, player: { select: { name: true, imageUrl: true } } }
        })
    ]);

    // Own goals are credited to the scorer's team; the culprit is in data.ownGoalBy (a game-player id).
    const culpritIds = ownGoalEvents.map((e) => (e.data as { ownGoalBy?: string } | null)?.ownGoalBy).filter((x): x is string => !!x);
    const culprits = new Map(
        (
            await prisma.gamePlayer.findMany({
                where: { id: { in: culpritIds } },
                select: { id: true, playerId: true, player: { select: { name: true, imageUrl: true } } }
            })
        ).map((g) => [g.id, g])
    );

    type Ev = (typeof misses)[number];
    const moment = (e: Ev, detail: string, xg: number | null): ShameMoment | null =>
        e.player
            ? {
                  gameId: e.gameId,
                  gpId: e.player.id,
                  time: e.time,
                  playedAt: e.game.playedAt,
                  who: { playerId: e.player.playerId, name: e.player.player.name, img: e.player.player.imageUrl },
                  xg,
                  detail
              }
            : null;

    const openNetMisses = misses
        .map((e) => {
            const d = (e.data ?? {}) as { xg?: number; xgOnTarget?: number; openNet?: boolean };
            // The chance they had before the strike: what a miss is judged on (rating/plays.ts bigChance).
            const xg = d.xg ?? null;
            return moment(e, `${d.openNet ? 'empty net' : 'big chance'}, ${pct(xg) ?? '?'}`, xg);
        })
        .filter((m): m is ShameMoment => !!m)
        .sort((a, b) => (b.xg ?? 0) - (a.xg ?? 0));

    const costlyWhiffs = whiffs
        .map((e) => {
            const d = (e.data ?? {}) as { xg?: number; ownThird?: boolean };
            return moment(e, d.ownThird ? 'in own third' : 'upfield', d.xg ?? null);
        })
        .filter((m): m is ShameMoment => !!m)
        .sort((a, b) => (b.xg ?? 0) - (a.xg ?? 0));

    const ownGoals = ownGoalEvents
        .map((e): ShameMoment | null => {
            const od = (e.data ?? {}) as { ownGoalBy?: string; ogDanger?: number | null; ogHeading?: string; ogSpeed?: number };
            const id = od.ownGoalBy;
            const c = id ? culprits.get(id) : undefined;
            if (!c) return null;
            return {
                gameId: e.gameId,
                gpId: c.id,
                time: e.time,
                playedAt: e.game.playedAt,
                who: { playerId: c.playerId, name: c.player.name, img: c.player.imageUrl },
                // Avoidability: 1 − the scorers' chance before the touch (an own goal from nothing is the worst).
                xg: od.ogDanger != null ? 1 - od.ogDanger : null,
                detail: [
                    od.ogHeading === 'wide' ? 'going wide' : od.ogHeading === 'safe' ? 'nothing on' : od.ogHeading === 'in' ? 'going in anyway' : null,
                    od.ogSpeed ? `${Math.round(od.ogSpeed * 0.0223694)} mph` : null
                ]
                    .filter(Boolean)
                    .join(' · ')
            };
        })
        .filter((m): m is ShameMoment => !!m)
        // Worst first: the most avoidable (least danger before the touch), then most recent.
        .sort((a, b) => (b.xg ?? -1) - (a.xg ?? -1) || b.playedAt.getTime() - a.playedAt.getTime());

    const postMunches: ShameMoment[] = munchLines
        .flatMap((l) =>
            l.postMunchTimes.map((t) => ({
                gameId: l.gameId,
                gpId: l.id,
                time: t,
                playedAt: l.game.playedAt,
                who: { playerId: l.playerId, name: l.player.name, img: l.player.imageUrl },
                xg: null,
                detail: l.postMunchTimes.length > 1 ? `munched the post (${l.postMunchTimes.length} that game)` : 'munched the post'
            }))
        )
        .sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime() || b.time - a.time);

    const tallyOf = (list: ShameMoment[]): ShameCount[] => {
        const m = new Map<string, ShameCount>();
        for (const x of list) {
            const c = m.get(x.who.playerId) ?? { ...x.who, count: 0 };
            c.count++;
            m.set(x.who.playerId, c);
        }
        return [...m.values()].sort((a, b) => b.count - a.count);
    };

    return {
        openNetMisses,
        costlyWhiffs,
        ownGoals,
        postMunches,
        tally: { openNetMisses: tallyOf(openNetMisses), costlyWhiffs: tallyOf(costlyWhiffs), ownGoals: tallyOf(ownGoals), postMunches: tallyOf(postMunches) },
        revenge
    };
});

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getDemoRevenge = cache(cached('getDemoRevenge', getDemoRevengeUncached));
export const getHallOfShame = cache(cached('getHallOfShame', getHallOfShameUncached));
