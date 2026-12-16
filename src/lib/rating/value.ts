/**
 * Game-state value: V(team, sample) = P(team scores within ~5 s).
 *
 * 2v2 games use subtr-actor's trained threat model, computed by the parser
 * (an entity MLP trained on 2,544 ranked-doubles replays; held-out AUC 0.90).
 * It only exists for 2v2. Other team sizes, and gaps in the trained series,
 * use the fallback below: a logistic model on team-size-independent features,
 * fitted to the trained model's own output on 2v2 games (see FALLBACK_FIT).
 */
import { FrameTrack, GOAL_HALF_WIDTH, HALF_LENGTH, sgn } from './track';

export const FALLBACK_FEATURES = [
    'bias',
    'ballY',
    'ballDistGoal',
    'ballAbsX',
    'ballZ',
    'ballVToGoal',
    'onTarget',
    'ownNearest',
    'oppNearest',
    'oppGoalside',
    'oppKeeperDist',
    'ownNearestBoost'
] as const;

/** Team-frame features for `team` attacking +y at sample i. */
export function stateFeatures(tr: FrameTrack, team: 0 | 1, i: number): number[] | null {
    const s = sgn(team);
    const b = tr.ball(i);
    const bx = b.x * s;
    const by = b.y * s;
    const bvx = b.vx * s;
    const bvy = b.vy * s;
    const gx = 0;
    const gy = HALF_LENGTH;
    const dGoal = Math.hypot(bx - gx, by - gy);
    const vToGoal = dGoal > 0 ? (bvx * (gx - bx) + bvy * (gy - by)) / dGoal : 0;
    // Ballistic-ish on-target: heading at the goal mouth along the ground plane.
    let onTarget = 0;
    if (bvy > 300) {
        const tt = (gy - by) / bvy;
        const xAt = bx + bvx * tt;
        if (tt < 2.5 && Math.abs(xAt) < GOAL_HALF_WIDTH + 100) onTarget = 1;
    }
    let ownNearest = 6000;
    let ownNearestBoost = 0;
    let oppNearest = 6000;
    let oppGoalside = 0;
    let oppCount = 0;
    let keeper = 6000;
    for (const p of tr.players) {
        const c = tr.car(p.idx, i);
        if (!c.present) {
            if (p.team !== team) oppCount++;
            continue;
        }
        const d = Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z);
        if (p.team === team) {
            if (d < ownNearest) {
                ownNearest = d;
                ownNearestBoost = c.boost;
            }
        } else {
            oppCount++;
            oppNearest = Math.min(oppNearest, d);
            const cy = c.y * s;
            if (cy > by) oppGoalside++;
            keeper = Math.min(keeper, Math.hypot(c.x * s - gx, cy - gy));
        }
    }
    if (oppCount === 0) return null;
    return [
        1,
        by / HALF_LENGTH,
        dGoal / 1000,
        Math.abs(bx) / 1000,
        b.z / 1000,
        vToGoal / 1000,
        onTarget,
        Math.min(ownNearest, 4000) / 1000,
        Math.min(oppNearest, 4000) / 1000,
        oppGoalside / oppCount,
        Math.min(keeper, 6000) / 1000,
        ownNearestBoost / 100
    ];
}

/**
 * Logistic weights in FALLBACK_FEATURES order, fitted (soft-label
 * cross-entropy, Adam, light L2) to the trained 2v2 model's V on 16 replays
 * (72k live team-samples at 7.5 Hz). Held out on 4 unseen games it tracks the
 * trained model with r = 0.81 (RMSE 0.075 vs 0.126 for a constant), so it's a
 * reasonable stand-in, not a replacement. Signs read naturally: on-target,
 * ball speed toward goal and closeness raise V; defenders goal-side lower it.
 */
export const FALLBACK_FIT: number[] = [-1.526, 0.303, -0.36, -0.115, -0.272, 0.495, 1.116, -0.371, 0.236, -1.029, 0.244, 0.309];

export function fallbackValue(features: number[], w: number[] = FALLBACK_FIT): number {
    let z = 0;
    for (let k = 0; k < w.length; k++) z += w[k] * features[k];
    return 1 / (1 + Math.exp(-z));
}

/** V for `team` at sample i: the trained model when present, else the fallback; null outside live play. */
export function teamValue(tr: FrameTrack, team: 0 | 1, i: number): number | null {
    if (!tr.isLive(i)) return null;
    const v = tr.hasThreat ? tr.threat(team, i) : null;
    if (v != null) return v;
    const f = stateFeatures(tr, team, i);
    return f ? fallbackValue(f) : null;
}
