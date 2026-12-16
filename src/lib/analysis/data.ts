/**
 * One light pass over every game for the analysis page: player lines with the
 * per-game features, plus each game's goal timeline on the match clock.
 */
import { prisma } from '@/lib/prisma';
import { makeClock } from '@/components/game/clock';
import { SESSION_GAP_MIN } from '@/lib/insights';
import { FEATURES, LINE_SELECT, type RawLine } from './features';

export interface ALine {
    gpId: string;
    gameId: string;
    playerId: string;
    team: number;
    won: boolean;
    rating: number | null;
    /** Feature key → per-game value (null when the replay didn't have it). */
    f: Record<string, number | null>;
    raw: RawLine;
}

export interface AGoal {
    /** Seconds of play when it went in (dead time removed). */
    at: number;
    team: number;
    playerId: string | null;
}

export interface AGame {
    id: string;
    playedAt: Date;
    teamSize: number;
    duration: number;
    blueScore: number;
    orangeScore: number;
    winner: number;
    overtime: boolean;
    comeback: boolean;
    maxDeficit: number;
    lines: ALine[];
    goals: AGoal[];
    /** Id of the first game of the night this game belongs to. */
    nightId: string;
    /** 1-based position within that night. */
    nightIndex: number;
}

export interface APlayer {
    id: string;
    name: string;
    img: string | null;
    games: number;
}

export interface Dataset {
    games: AGame[];
    players: Map<string, APlayer>;
}

export async function loadDataset(): Promise<Dataset> {
    const [games, lines, events] = await Promise.all([
        prisma.game.findMany({
            orderBy: { playedAt: 'asc' },
            select: {
                id: true,
                playedAt: true,
                teamSize: true,
                duration: true,
                blueScore: true,
                orangeScore: true,
                winner: true,
                overtime: true,
                comeback: true,
                maxDeficit: true
            }
        }),
        prisma.gamePlayer.findMany({
            select: { ...LINE_SELECT, player: { select: { name: true, imageUrl: true } } }
        }),
        // Enough to rebuild the match clock and the goal timeline.
        prisma.gameEvent.findMany({
            where: {
                OR: [{ type: { in: ['kickoff', 'goal'] } }, { type: 'fifty', tags: { has: 'kickoff' } }]
            },
            select: { gameId: true, type: true, time: true, team: true, player: { select: { playerId: true } } }
        })
    ]);

    const players = new Map<string, APlayer>();
    const byGame = new Map<string, ALine[]>();
    const durations = new Map(games.map((g) => [g.id, g.duration]));
    for (const { player, ...l } of lines) {
        const d = durations.get(l.gameId) ?? 300;
        const f: Record<string, number | null> = {};
        for (const feat of FEATURES) {
            const v = feat.get(l, d);
            f[feat.key] = v != null && Number.isFinite(v) ? v : null;
        }
        const line: ALine = { gpId: l.id, gameId: l.gameId, playerId: l.playerId, team: l.team, won: l.won, rating: l.rating, f, raw: l };
        (byGame.get(l.gameId) ?? byGame.set(l.gameId, []).get(l.gameId)!).push(line);
        const p = players.get(l.playerId);
        if (p) p.games++;
        else players.set(l.playerId, { id: l.playerId, name: player.name, img: player.imageUrl, games: 1 });
    }

    // A stat that is zero in every game wasn't tracked by the parser: treat it as missing.
    const all = [...byGame.values()].flat();
    for (const feat of FEATURES) if (all.length && all.every((l) => !l.f[feat.key])) for (const l of all) l.f[feat.key] = null;

    const evByGame = new Map<string, typeof events>();
    for (const e of events) (evByGame.get(e.gameId) ?? evByGame.set(e.gameId, []).get(e.gameId)!).push(e);

    let nightId = '';
    let nightIndex = 0;
    let prev: Date | null = null;
    const out: AGame[] = [];
    for (const g of games) {
        if (!prev || g.playedAt.getTime() - prev.getTime() > SESSION_GAP_MIN * 60_000) {
            nightId = g.id;
            nightIndex = 0;
        }
        nightIndex++;
        prev = g.playedAt;
        const ev = evByGame.get(g.id) ?? [];
        const clock = makeClock(ev.map((e) => ({ type: e.type === 'fifty' ? 'touch' : e.type, time: e.time })));
        const goals = ev
            .filter((e) => e.type === 'goal' && e.team != null)
            .sort((a, b) => a.time - b.time)
            .map((e) => ({ at: clock.at(e.time), team: e.team!, playerId: e.player?.playerId ?? null }));
        out.push({ ...g, lines: byGame.get(g.id) ?? [], goals, nightId, nightIndex });
    }
    return { games: out.filter((g) => g.lines.length > 0), players };
}
