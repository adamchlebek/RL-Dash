/**
 * Rocket League standard arena geometry (unreal units). Blue (team 0) defends −y.
 * Shared by the server (pad matching) and the client (field drawings).
 */

export const FIELD = {
    halfWidth: 4096,
    halfLength: 5120,
    goalDepth: 880,
    goalHalfWidth: 892.755,
    goalHeight: 642.775,
    ceiling: 2044,
    cornerCut: 1152
} as const;

export interface BoostPad {
    x: number;
    y: number;
    big: boolean;
}

/** All 34 Soccar boost pads (6 big, 28 small). Index is the pad's stable id. */
export const BOOST_PADS: BoostPad[] = [
    // big
    { x: -3072, y: -4096, big: true },
    { x: 3072, y: -4096, big: true },
    { x: -3584, y: 0, big: true },
    { x: 3584, y: 0, big: true },
    { x: -3072, y: 4096, big: true },
    { x: 3072, y: 4096, big: true },
    // small, blue half → orange half
    { x: 0, y: -4240, big: false },
    { x: -1792, y: -4184, big: false },
    { x: 1792, y: -4184, big: false },
    { x: -940, y: -3308, big: false },
    { x: 940, y: -3308, big: false },
    { x: 0, y: -2816, big: false },
    { x: -3584, y: -2484, big: false },
    { x: 3584, y: -2484, big: false },
    { x: -1788, y: -2300, big: false },
    { x: 1788, y: -2300, big: false },
    { x: -2048, y: -1036, big: false },
    { x: 0, y: -1024, big: false },
    { x: 2048, y: -1036, big: false },
    { x: -1024, y: 0, big: false },
    { x: 1024, y: 0, big: false },
    { x: -2048, y: 1036, big: false },
    { x: 0, y: 1024, big: false },
    { x: 2048, y: 1036, big: false },
    { x: -1788, y: 2300, big: false },
    { x: 1788, y: 2300, big: false },
    { x: -3584, y: 2484, big: false },
    { x: 3584, y: 2484, big: false },
    { x: 0, y: 2816, big: false },
    { x: -940, y: 3308, big: false },
    { x: 940, y: 3308, big: false },
    { x: -1792, y: 4184, big: false },
    { x: 1792, y: 4184, big: false },
    { x: 0, y: 4240, big: false }
];

/** Nearest pad of the given size to a pickup position. */
export function nearestPad(x: number, y: number, big?: boolean): number {
    let best = -1;
    let bestD = Infinity;
    BOOST_PADS.forEach((p, i) => {
        if (big !== undefined && p.big !== big) return;
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < bestD) {
            bestD = d;
            best = i;
        }
    });
    return best;
}

/** Heatmap grid geometry, must match parser/src/lib.rs. */
export const GRID = { cols: 24, rows: 32, extentX: 4096, extentY: 5120 + 880 } as const;
