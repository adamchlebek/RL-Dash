/**
 * Replay time includes kickoff countdowns and goal replays. The match clock only
 * runs from the first touch after each kickoff until the next goal, so we map
 * replay seconds onto "seconds of play" by stitching those live segments together.
 */

export interface ClockEvent {
    type: string;
    time: number;
}

export interface MatchClock {
    /** Replay seconds → elapsed match seconds (dead time collapses). */
    at: (t: number) => number;
    /** Is this replay moment during live play? */
    live: (t: number) => boolean;
    total: number;
    segments: [number, number][];
}

export function makeClock(events: ClockEvent[]): MatchClock {
    const kicks = events.filter((e) => e.type === 'kickoff').map((e) => e.time).sort((a, b) => a - b);
    const goals = events.filter((e) => e.type === 'goal').map((e) => e.time).sort((a, b) => a - b);
    const touches = events.filter((e) => e.type === 'touch' || e.type === 'fifty').map((e) => e.time).sort((a, b) => a - b);
    const last = events.reduce((m, e) => Math.max(m, e.time), 0);

    const segments: [number, number][] = [];
    if (!kicks.length) segments.push([events[0]?.time ?? 0, last]);
    kicks.forEach((k, i) => {
        const next = kicks[i + 1] ?? Infinity;
        const touch = touches.find((t) => t >= k && t < next);
        const start = touch ?? Math.min(k + 3, next);
        const goal = goals.find((g) => g >= start && g < next);
        const end = goal ?? (Number.isFinite(next) ? next : last);
        if (end > start) segments.push([start, end]);
    });

    const at = (t: number) => {
        let s = 0;
        for (const [a, b] of segments) {
            if (t <= a) break;
            s += Math.min(t, b) - a;
        }
        return s;
    };
    const total = at(Infinity);
    const live = (t: number) => segments.some(([a, b]) => t >= a && t <= b);
    return { at, live, total, segments };
}
