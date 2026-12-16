/**
 * Chapter links (`moments=<type>`, with or without `player`) as a montage:
 * each moment's clip back to back, framed for what it is.
 */
import type { MomentType } from './links';
import { TYPE_LABEL } from './labels';
import type { CamMode, Moment } from './types';

/**
 * Seconds of build-up before each moment and of aftermath after it. Short
 * enough to keep a montage moving, long enough to read the play: a demo needs
 * the approach and the explosion, a goal the shot and the net.
 */
export const MONTAGE_WINDOW: Record<MomentType, [before: number, after: number]> = {
    goal: [5, 3],
    assist: [5.5, 3],
    shot: [4, 2.5],
    save: [4, 2],
    demo: [4, 2.5],
    flick: [3.5, 2.5],
    flip_reset: [5, 3],
    air_dribble: [5, 2.5],
    one_timer: [4, 2.5],
    wall_shot: [4, 2.5],
    'touch-hard': [3, 2.5],
    pass: [3, 3],
    fifty: [3, 2]
};

/**
 * Camera per moment. Demos often happen away from the ball, so a ball-tracking
 * camera (theirs with ball cam on, or broadcast) can miss them; car cam rides
 * along behind the demoer into the hit. Aerial plays use ball cam so the ball
 * stays in shot; everything else gets the player's own camera.
 */
export const MONTAGE_CAM: Record<MomentType, CamMode> = {
    goal: 'player',
    assist: 'ball',
    shot: 'player',
    save: 'player',
    demo: 'car',
    flick: 'player',
    flip_reset: 'ball',
    air_dribble: 'ball',
    one_timer: 'player',
    wall_shot: 'player',
    'touch-hard': 'player',
    pass: 'player',
    fifty: 'player'
};

/** [start, end] on the GameEvent clock. */
export function montageClip(m: Moment): [number, number] {
    const [before, after] = MONTAGE_WINDOW[m.type];
    return [Math.max(0, m.time - before), m.time + after];
}

/**
 * The moments a chapter link means: that player's events of the type (a 50/50
 * from their side, assists as the goals they set up), or every one in the game
 * when no player is given. In match order.
 */
export function pickChapters(
    moments: Moment[],
    type: MomentType | undefined,
    who: string | undefined
): Moment[] {
    if (!type) return [];
    if (type === 'assist')
        return moments
            .filter((m) => m.type === 'goal' && m.target != null && (!who || m.target === who))
            .map((m) => ({ ...m, type: 'assist' as const }))
            .sort((a, b) => a.time - b.time);
    return (
        moments
            .filter(
                (m) =>
                    m.type === type &&
                    (!who || m.player === who || (type === 'fifty' && m.target === who))
            )
            // Tell a 50/50 from this player's side: "vs" their opponent.
            .map((m) =>
                !who || m.player === who
                    ? m
                    : { ...m, actor: m.other ?? m.actor, other: m.actor, team: 1 - m.team }
            )
            .sort((a, b) => a.time - b.time)
    );
}

/** Longest montage we play; longer chapter lists keep their best moments. */
export const MONTAGE_MAX = 10;

/**
 * Trims a long chapter list to MONTAGE_MAX: the biggest moments when the type
 * has a size (ball speed for hard hits and goals), otherwise spread evenly
 * through the game. Returned in match order.
 */
export function capChapters(list: Moment[], max = MONTAGE_MAX): Moment[] {
    if (list.length <= max) return list;
    const sized = list.filter((m) => m.value != null && Number.isFinite(m.value));
    const keep =
        sized.length >= max
            ? [...sized].sort((a, b) => b.value! - a.value!).slice(0, max)
            : Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]!);
    return keep.sort((a, b) => a.time - b.time);
}

/** Who else was involved, read after the actor: "on Ross", "to Bob", "assisted by Alice". */
function relation(m: Moment): string | null {
    if (m.type === 'demo' && m.other) return `on ${m.other}`;
    if (m.type === 'pass' && m.other) return `to ${m.other}`;
    if (m.type === 'fifty' && m.other) return `vs ${m.other}`;
    if (m.type === 'assist') return `for ${m.actor}`;
    if (m.type === 'goal' && m.other) return `assisted by ${m.other}`;
    return null;
}

/**
 * The overlay title for clip i of n: "Demo 2 of 4" over "on Ross · 3:12".
 * `withActor` names who did it, for game-wide montages mixing players.
 */
export function montageTitle(
    m: Moment,
    i: number,
    n: number,
    withActor: boolean
): { kicker: string; line: string } {
    const who = m.type === 'assist' ? (m.other ?? m.actor) : m.actor;
    const rel = relation(m);
    const line = [withActor ? [who, rel].filter(Boolean).join(' ') : rel, m.detail, m.clock]
        .filter(Boolean)
        .join(' · ');
    return { kicker: `${TYPE_LABEL[m.type].one} ${i + 1} of ${n}`, line };
}
