/**
 * What a highlight reel (/reel) shows about each clip before its game loads:
 * the game (sides, score, date), who it follows and what happens at `t`. One
 * light query for the games and one for the events near each clip; the viewer
 * data itself loads clip by clip in the browser.
 */
import { prisma } from '@/lib/prisma';
import {
    CLIP_AFTER,
    CLIP_BEFORE,
    watchHref,
    type MomentType,
    type ReelClip
} from '@/components/viewer/links';
import { TYPE_LABEL } from '@/components/viewer/labels';

export type ReelItem = {
    gameId: string;
    /** The moment, on the GameEvent clock. */
    t: number;
    /** GamePlayer to follow (dropped when it isn't in this game). */
    player: string | null;
    /** [start, end] to play. */
    clip: [number, number];
    /** Whose clip it is: the followed player, else whoever made the moment. */
    who: string | null;
    /** "Goal", "Save"… for the moment at `t`, when there is one. */
    what: string | null;
    team: number | null;
    playedAt: string;
    blue: string;
    orange: string;
    blueScore: number;
    orangeScore: number;
    /** The whole game in the viewer, at this moment. */
    href: string;
};

export type ReelSkip = { position: number; reason: string };

/** Moments a clip can be about, most telling first (a goal over the shot that made it). */
const PRIORITY: MomentType[] = [
    'goal',
    'save',
    'demo',
    'flip_reset',
    'air_dribble',
    'flick',
    'one_timer',
    'wall_shot',
    'shot',
    'touch-hard',
    'pass',
    'fifty'
];
const EVENT_TYPES = [
    'goal',
    'shot',
    'save',
    'demo',
    'flick',
    'flip_reset',
    'air_dribble',
    'one_timer',
    'wall_shot',
    'pass',
    'fifty',
    'touch'
];
/** How far from `t` an event can be and still be "the" moment (as linkedMoment). */
const NEAR = 0.75;

export async function loadReel(
    clips: ReelClip[]
): Promise<{ items: ReelItem[]; skipped: ReelSkip[] }> {
    if (!clips.length) return { items: [], skipped: [] };
    const ids = [...new Set(clips.map((c) => c.gameId))];
    const [games, lastEvents, events] = await Promise.all([
        prisma.game.findMany({
            where: { id: { in: ids } },
            select: {
                id: true,
                playedAt: true,
                blueScore: true,
                orangeScore: true,
                rawKey: true,
                players: {
                    select: { id: true, name: true, team: true },
                    orderBy: [{ team: 'asc' }, { score: 'desc' }]
                }
            }
        }),
        // The end of each game on the event clock, to catch times past it.
        prisma.gameEvent.groupBy({
            by: ['gameId'],
            where: { gameId: { in: ids } },
            _max: { time: true }
        }),
        prisma.gameEvent.findMany({
            where: {
                type: { in: EVENT_TYPES },
                OR: clips.map((c) => ({
                    gameId: c.gameId,
                    time: { gte: c.t - NEAR, lte: c.t + NEAR }
                }))
            },
            select: {
                gameId: true,
                type: true,
                time: true,
                playerId: true,
                targetId: true,
                team: true,
                tags: true
            }
        })
    ]);
    const byId = new Map(games.map((g) => [g.id, g]));
    const endOf = new Map(lastEvents.map((e) => [e.gameId, e._max.time ?? 0]));

    const items: ReelItem[] = [];
    const skipped: ReelSkip[] = [];
    clips.forEach((c, i) => {
        const g = byId.get(c.gameId);
        if (!g) return skipped.push({ position: i + 1, reason: 'game not found' });
        if (!g.rawKey) return skipped.push({ position: i + 1, reason: 'no replay stored' });
        const end = endOf.get(g.id) ?? 0;
        if (c.t < 0 || (end > 0 && c.t > end + 15))
            return skipped.push({ position: i + 1, reason: 'time is outside the game' });

        const roster = new Map(g.players.map((p) => [p.id, p]));
        const player = c.player && roster.has(c.player) ? c.player : null;
        const near = events
            .filter(
                (e) =>
                    e.gameId === g.id &&
                    Math.abs(e.time - c.t) <= NEAR &&
                    (e.type !== 'touch' || e.tags.includes('hard_hit')) &&
                    (!player || e.playerId === player || e.targetId === player)
            )
            .map((e) => ({
                ...e,
                kind: (e.type === 'touch' ? 'touch-hard' : e.type) as MomentType
            }))
            .sort(
                (a, b) =>
                    PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind) ||
                    Math.abs(a.time - c.t) - Math.abs(b.time - c.t)
            )[0];
        const whoId = player ?? near?.playerId ?? null;
        const who = whoId ? (roster.get(whoId) ?? null) : null;
        const side = (team: number) =>
            g.players
                .filter((p) => p.team === team)
                .map((p) => p.name)
                .join(' & ');
        items.push({
            gameId: g.id,
            t: c.t,
            player,
            clip: [Math.max(0, c.t - CLIP_BEFORE), c.t + CLIP_AFTER],
            who: who?.name ?? null,
            what: near ? TYPE_LABEL[near.kind].one : null,
            team: who?.team ?? near?.team ?? null,
            playedAt: g.playedAt.toISOString(),
            blue: side(0),
            orange: side(1),
            blueScore: g.blueScore,
            orangeScore: g.orangeScore,
            href: watchHref(g.id, { t: c.t, clip: false, player: player ?? undefined })
        });
    });
    return { items, skipped };
}
