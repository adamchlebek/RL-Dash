/**
 * Moment names and the "which moment does this link point at" lookup.
 * Plain module (no 'use client') so server pages and the viewer share it.
 */
import type { MomentType } from './links';
import type { Moment } from './types';

export const TYPE_LABEL: Record<MomentType, { one: string; many: string }> = {
    goal: { one: 'Goal', many: 'Goals' },
    save: { one: 'Save', many: 'Saves' },
    demo: { one: 'Demo', many: 'Demos' },
    'touch-hard': { one: 'Hard hit', many: 'Hardest hits' },
    flick: { one: 'Flick', many: 'Flicks' },
    flip_reset: { one: 'Flip reset', many: 'Flip resets' },
    air_dribble: { one: 'Air dribble', many: 'Air dribbles' },
    one_timer: { one: 'One-timer', many: 'One-timers' },
    wall_shot: { one: 'Wall shot', many: 'Wall shots' },
    shot: { one: 'Shot', many: 'Shots' },
    pass: { one: 'Pass', many: 'Passes' },
    fifty: { one: '50/50', many: '50/50s' },
    assist: { one: 'Assist', many: 'Assists' }
};

/** "Name · goal" */
export const momentLabel = (m: Moment): string =>
    `${m.type === 'assist' ? (m.other ?? m.actor) : m.actor} · ${TYPE_LABEL[m.type].one.toLowerCase()}`;

/** The moment a `?t=…&player=…` link points at: the closest one within 0.75s, involving that player if given. */
export function linkedMoment(moments: Moment[], t: number, player?: string): Moment | undefined {
    return moments
        .filter(
            (m) =>
                Math.abs(m.time - t) < 0.75 &&
                (!player || m.player === player || m.target === player)
        )
        .sort((x, y) => Math.abs(x.time - t) - Math.abs(y.time - t))[0];
}
