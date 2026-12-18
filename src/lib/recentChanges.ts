/**
 * "What changed since the last replays": the latest night's games against the
 * state just before them. Power and rank moves (including players who sat out
 * and still moved, since Power re-reads everyone's past results), average
 * rating moves, and career milestones crossed. Records set that night are
 * picked out by the overview from its own records (their game ids).
 *
 * One extra Power fit without the night's games: a few tens of ms, cached
 * with everything else until the data changes.
 */
import { prisma } from './prisma';
import { cached } from './cache';
import { computePower, type PowerResult } from './power';
import { loadPowerGames, loadPowerLines, storedPowerParams } from './powerQueries';

/** A gap longer than this between two games starts a new night. */
const NIGHT_GAP_MS = 3 * 3600 * 1000;
const MILESTONES = [10, 25, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 5000];

export interface ChangeWho {
    id: string;
    name: string;
    img: string | null;
}

export interface PowerMove {
    who: ChangeWho;
    /** Games this player played in the batch (0 = sat out). */
    played: number;
    before: { power: number; rank: number } | null;
    after: { power: number; rank: number } | null;
    /** Average match rating before / after (all their games). */
    ratingBefore: number | null;
    ratingAfter: number | null;
}

export interface Milestone {
    who: ChangeWho;
    stat: string;
    value: number;
}

export interface RecentChanges {
    from: Date;
    to: Date;
    games: number;
    gameIds: string[];
    /** Every ranked player, biggest Power move first. */
    moves: PowerMove[];
    milestones: Milestone[];
    /** Players ranked for the first time. */
    debuts: ChangeWho[];
}

const rankOf = (res: PowerResult) => new Map(res.rows.filter((r) => r.power != null && r.rank != null).map((r) => [r.playerId, { power: r.power!, rank: r.rank! }]));

async function getRecentChangesUncached(teamSize?: number): Promise<RecentChanges | null> {
    const [games, lines, stored] = await Promise.all([loadPowerGames(teamSize), loadPowerLines(teamSize), storedPowerParams()]);
    if (games.length < 2) return null;

    // The latest night: walk back from the last game while the gaps stay short.
    let start = games.length - 1;
    while (start > 0 && (games[start].playedAt ?? 0) - (games[start - 1].playedAt ?? 0) <= NIGHT_GAP_MS) start--;
    if (start === 0) return null; // everything is one night: nothing to compare against
    const batch = new Set(games.slice(start).map((g) => g.id));

    const params = stored ? { beta: stored.beta, tau: stored.tau } : undefined;
    const before = computePower(
        games.filter((g) => !batch.has(g.id)),
        lines.filter((l) => !batch.has(l.gameId)),
        { params, draws: 0 }
    );
    const after = computePower(games, lines, { params, draws: 0 });
    const rb = rankOf(before);
    const ra = rankOf(after);

    const playedIn = new Map<string, number>();
    for (const g of games.slice(start)) for (const id of [...g.teams[0], ...g.teams[1]]) playedIn.set(id, (playedIn.get(id) ?? 0) + 1);

    const avg = (ls: typeof lines) => {
        const m = new Map<string, { s: number; n: number }>();
        for (const l of ls) {
            const x = m.get(l.playerId) ?? { s: 0, n: 0 };
            x.s += l.rating;
            x.n++;
            m.set(l.playerId, x);
        }
        return new Map([...m].map(([id, x]) => [id, x.s / x.n]));
    };
    const avgBefore = avg(lines.filter((l) => !batch.has(l.gameId)));
    const avgAfter = avg(lines);

    const ids = new Set([...ra.keys(), ...rb.keys()]);
    const people = await prisma.player.findMany({ where: { id: { in: [...ids, ...playedIn.keys()] } }, select: { id: true, name: true, imageUrl: true } });
    const who = new Map(people.map((p) => [p.id, { id: p.id, name: p.name, img: p.imageUrl }]));

    const moves: PowerMove[] = [...ids]
        .filter((id) => who.has(id))
        .map((id) => ({
            who: who.get(id)!,
            played: playedIn.get(id) ?? 0,
            before: rb.get(id) ?? null,
            after: ra.get(id) ?? null,
            ratingBefore: avgBefore.get(id) ?? null,
            ratingAfter: avgAfter.get(id) ?? null
        }))
        .sort((a, b) => (a.after?.rank ?? 99) - (b.after?.rank ?? 99));
    const debuts = moves.filter((m) => m.after && !m.before).map((m) => m.who);

    // Career milestones crossed tonight.
    const sums = await prisma.gamePlayer.groupBy({
        by: ['playerId'],
        where: { playerId: { in: [...playedIn.keys()] }, game: teamSize ? { teamSize } : {} },
        _sum: { goals: true, assists: true, saves: true, demos: true },
        _count: { _all: true }
    });
    const nightSums = await prisma.gamePlayer.groupBy({
        by: ['playerId'],
        where: { gameId: { in: [...batch] } },
        _sum: { goals: true, assists: true, saves: true, demos: true },
        _count: { _all: true }
    });
    const night = new Map(nightSums.map((s) => [s.playerId, s]));
    const milestones: Milestone[] = [];
    for (const s of sums) {
        const n = night.get(s.playerId);
        const p = who.get(s.playerId);
        if (!n || !p) continue;
        const check = (stat: string, total: number, add: number) => {
            const hit = MILESTONES.filter((m) => total >= m && total - add < m).at(-1);
            if (hit) milestones.push({ who: p, stat, value: hit });
        };
        check('games', s._count._all, n._count._all);
        check('goals', s._sum.goals ?? 0, n._sum.goals ?? 0);
        check('assists', s._sum.assists ?? 0, n._sum.assists ?? 0);
        check('saves', s._sum.saves ?? 0, n._sum.saves ?? 0);
        check('demos', s._sum.demos ?? 0, n._sum.demos ?? 0);
    }
    milestones.sort((a, b) => b.value - a.value);

    return {
        from: new Date(games[start].playedAt ?? 0),
        to: new Date(games.at(-1)!.playedAt ?? 0),
        games: batch.size,
        gameIds: [...batch],
        moves,
        milestones,
        debuts
    };
}

/** Cached until the data changes (src/lib/cache.ts). */
export const getRecentChanges = cached('getRecentChanges', getRecentChangesUncached);
