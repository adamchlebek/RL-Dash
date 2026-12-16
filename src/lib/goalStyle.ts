/**
 * Per-goal classification, run at ingest on the built event rows:
 *  - style: how the goal was scored (aerial, flick, one-timer, long range…)
 *  - clutch: what it meant (game winner, equalizer, late, overtime)
 *  - blame: who was last back / low on boost when it went in
 *
 * Tags are appended as `style:<x>`, `clutch:<x>`, `assisted` / `solo`, after
 * the buildup tag that stays first (UI reads tags[0] as the buildup).
 */
import { makeClock } from '../components/game/clock';
import { FIELD } from './field';

interface Row {
    type: string;
    time: number;
    playerId?: string | null;
    targetId?: string | null;
    team?: number | null;
    x?: number | null;
    y?: number | null;
    z?: number | null;
    value?: number | null;
    tags?: string[] | null;
    data?: unknown;
}

export const GOAL_STYLES = {
    flip_reset: { label: 'Flip reset', info: 'Scored after a flip reset in the air.' },
    air_dribble: { label: 'Air dribble', info: 'Scored at the end of an air dribble.' },
    flick: { label: 'Flick', info: 'Scored with a flick off a dribble.' },
    double_tap: { label: 'Double tap', info: 'Shot off the backboard, then finished it in the air.' },
    one_timer: { label: 'One-timer', info: "First-touch finish off a teammate's pass." },
    wall: { label: 'Off the wall', info: 'Struck from the wall or off a wall aerial.' },
    aerial: { label: 'Aerial', info: 'Struck with the ball well off the ground.' },
    long_range: { label: 'Long range', info: 'Struck from more than ~5,000 uu (a bit under half the field) from goal.' },
    empty_net: { label: 'Empty net', info: 'No defender was anywhere near their goal.' },
    kickoff: { label: 'Kickoff', info: 'Scored within a few seconds of a kickoff.' },
    power: { label: 'Power shot', info: 'Ball crossed the line at 90+ mph.' },
    tap_in: { label: 'Tap-in', info: 'Finished from right in front of the net.' },
    ground: { label: 'Ground shot', info: 'Everything else: a regular shot along the ground.' }
} as const;
export type GoalStyle = keyof typeof GOAL_STYLES;

export const CLUTCH = {
    gwg: 'Game winner',
    equalizer: 'Equalizer',
    go_ahead: 'Go-ahead',
    late: 'Last minute',
    ot: 'Overtime winner'
} as const;

const near = (a: number, b: number, before: number, after: number) => a >= b - before && a <= b + after;

export interface GoalAnnotations {
    /** Per game-player id. */
    perPlayer: Map<
        string,
        { winning: number; equalizers: number; clutch: number; ot: number; lastBack: number; lowBoost: number }
    >;
    comeback: boolean;
    maxDeficit: number;
}

/**
 * Mutates goal rows in place (tags), returns the per-player clutch/blame tallies.
 * `strikeTime` is the time of the scoring touch, keyed by the goal row.
 */
export function annotateGoals(
    rows: Row[],
    { winner, overtime, strikeTime }: { winner: number; overtime: boolean; strikeTime: Map<Row, number> }
): GoalAnnotations {
    const perPlayer: GoalAnnotations['perPlayer'] = new Map();
    const tally = (id: string | null | undefined) => {
        if (!id) return null;
        let t = perPlayer.get(id);
        if (!t) perPlayer.set(id, (t = { winning: 0, equalizers: 0, clutch: 0, ot: 0, lastBack: 0, lowBoost: 0 }));
        return t;
    };

    const clock = makeClock(rows.map((r) => ({ type: r.type, time: r.time })));
    const goals = rows.filter((r) => r.type === 'goal').sort((a, b) => a.time - b.time);
    const byType = (type: string, pid: string | null | undefined) =>
        rows.filter((r) => r.type === type && r.playerId === pid);
    const kickoffStarts = rows
        .filter((r) => r.type === 'fifty' && r.tags?.includes('kickoff'))
        .map((r) => r.time)
        .sort((a, b) => a - b);

    const loserFinal = goals.filter((g) => g.team !== winner).length;
    let winnerGoals = 0;
    const score = [0, 0];
    let maxDeficit = 0;

    for (const g of goals) {
        const team = g.team ?? 0;
        const before = [...score];
        score[team]++;
        if (team === winner) winnerGoals++;
        const loser = 1 - winner;
        maxDeficit = Math.max(maxDeficit, score[loser] - score[winner]);

        const t = strikeTime.get(g) ?? g.time;
        const pid = g.playerId;
        const tags = [...(g.tags ?? [])];
        const data = (g.data ?? {}) as { players?: { id: string | null; team: number | null; boost: number; x?: number; y?: number }[]; defendingMostBack?: string | null };

        // ── style ──
        const target = team === 0 ? FIELD.halfLength : -FIELD.halfLength;
        const dist = g.x != null && g.y != null ? Math.hypot(g.x, g.y - target) : null;
        const defenders = (data.players ?? []).filter((p) => p.team != null && p.team !== team);
        // Defenders defend the goal being scored on.
        const ownGoal = target;
        const emptyNet =
            defenders.length > 0 &&
            defenders.every((p) => p.x != null && p.y != null && Math.hypot(p.x, p.y - ownGoal) > 3000);
        const kickoff = kickoffStarts.some((k) => t >= k && t - k <= 5);

        const has = (type: string, b: number, a: number) => byType(type, pid).some((e) => near(e.time, t, b, a));
        let style: GoalStyle = 'ground';
        if (has('flip_reset', 5, 0.3)) style = 'flip_reset';
        else if (has('air_dribble', 5, 0.3)) style = 'air_dribble';
        else if (has('flick', 1.5, 0.3)) style = 'flick';
        else if (has('double_tap', 2, 0.3)) style = 'double_tap';
        else if (has('one_timer', 0.5, 0.5)) style = 'one_timer';
        else if (has('wall_shot', 1, 0.5)) style = 'wall';
        else if ((g.z ?? 0) > 350) style = 'aerial';
        else if (dist != null && dist > 5000) style = 'long_range';
        else if (emptyNet) style = 'empty_net';
        else if (kickoff) style = 'kickoff';
        else if ((g.value ?? 0) >= 4000) style = 'power';
        else if (dist != null && dist < 1300) style = 'tap_in';
        const musty = style === 'flick' && byType('flick', pid).some((e) => near(e.time, t, 1.5, 0.3) && e.tags?.includes('musty'));

        tags.push(`style:${style}`);
        if (musty) tags.push('style:musty');
        if (kickoff && style !== 'kickoff') tags.push('style:kickoff');
        if (emptyNet && style !== 'empty_net') tags.push('style:empty_net');
        tags.push(g.targetId ? 'assisted' : 'solo');

        // ── clutch ──
        const mine = tally(pid);
        const elapsed = clock.at(g.time);
        const isOt = overtime && g === goals.at(-1);
        if (team === winner && winnerGoals === loserFinal + 1) {
            tags.push('clutch:gwg');
            if (mine) mine.winning++;
        }
        if (score[0] === score[1]) {
            tags.push('clutch:equalizer');
            if (mine) mine.equalizers++;
        } else if (before[0] === before[1]) tags.push('clutch:go_ahead');
        if (isOt) {
            tags.push('clutch:ot');
            if (mine) mine.ot++;
        }
        // Last minute of regulation with the game within a goal before it.
        if (!isOt && elapsed >= 240 && Math.abs(before[0] - before[1]) <= 1) tags.push('clutch:late');
        if (isOt || (elapsed >= 240 && Math.abs(before[0] - before[1]) <= 1)) if (mine) mine.clutch++;

        // ── blame ──
        const lastBack = tally(data.defendingMostBack);
        if (lastBack) lastBack.lastBack++;
        for (const d of defenders) if (d.boost < 10) {
            const x = tally(d.id);
            if (x) x.lowBoost++;
        }

        g.tags = tags;
    }

    return { perPlayer, comeback: maxDeficit >= 2, maxDeficit };
}
