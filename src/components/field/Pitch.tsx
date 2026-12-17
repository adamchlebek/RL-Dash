import { useId } from 'react';
import { BOOST_PADS, FIELD, GRID } from '@/lib/field';
import { alphaMaskPng } from '@/lib/png';

/**
 * Top-down Soccar pitch drawn in world units, rotated so the long axis runs
 * left→right: blue goal on the left (world −y), orange on the right.
 * Children render in screen coords; use `toScreen(x, y)` to place things.
 */

const { halfWidth: W, halfLength: L, goalDepth: G, goalHalfWidth: GW, cornerCut: C } = FIELD;
const PAD = 120;
export const VIEW = { x: -(L + G + PAD), y: -(W + PAD), w: 2 * (L + G + PAD), h: 2 * (W + PAD) };

/** world (x across, y along) → svg (sx along, sy across). Orange goal (+y) on the right. */
export const toScreen = (x: number, y: number) => ({ sx: y, sy: -x });

const outline = [
    [-L, -W + C],
    [-L + C, -W],
    [L - C, -W],
    [L, -W + C],
    [L, W - C],
    [L - C, W],
    [-L + C, W],
    [-L, W - C]
]
    .map(([sx, sy]) => `${sx},${sy}`)
    .join(' ');

export function Pitch({
    children,
    className,
    showPads = false,
    tone = 'default',
    overlay
}: {
    children?: React.ReactNode;
    className?: string;
    showPads?: boolean;
    tone?: 'default' | 'quiet';
    /** Rendered under the lines (e.g. heatmaps), clipped to the field. */
    overlay?: React.ReactNode;
}): React.ReactElement {
    const id = useId().replace(/:/g, '');
    const line = tone === 'quiet' ? 'rgb(255 255 255 / 0.10)' : 'rgb(255 255 255 / 0.16)';
    return (
        <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} className={className} role="img" aria-label="Field">
            <defs>
                <clipPath id={`field-${id}`}>
                    <polygon points={outline} />
                    <rect x={-L - G} y={-GW} width={G} height={2 * GW} />
                    <rect x={L} y={-GW} width={G} height={2 * GW} />
                </clipPath>
                <linearGradient id={`turf-${id}`} x1="0" x2="1">
                    <stop offset="0" stopColor="rgb(59 140 255 / 0.07)" />
                    <stop offset="0.5" stopColor="rgb(255 255 255 / 0.012)" />
                    <stop offset="1" stopColor="rgb(255 122 46 / 0.07)" />
                </linearGradient>
                <pattern id={`stripes-${id}`} width="1024" height="1" patternUnits="userSpaceOnUse">
                    <rect width="512" height="1" fill="rgb(255 255 255 / 0.012)" />
                </pattern>
            </defs>

            <polygon points={outline} fill={`url(#turf-${id})`} />
            <polygon points={outline} fill={`url(#stripes-${id})`} />
            {overlay && <g clipPath={`url(#field-${id})`}>{overlay}</g>}

            <g fill="none" stroke={line} strokeWidth={22} vectorEffect="non-scaling-stroke" style={{ strokeWidth: 1 }}>
                <polygon points={outline} />
                <line x1={0} y1={-W} x2={0} y2={W} />
                <circle cx={0} cy={0} r={1000} />
                {/* goal boxes */}
                <rect x={-L} y={-GW - 400} width={900} height={2 * GW + 800} />
                <rect x={L - 900} y={-GW - 400} width={900} height={2 * GW + 800} />
            </g>
            {/* goals */}
            <rect x={-L - G} y={-GW} width={G} height={2 * GW} fill="rgb(59 140 255 / 0.14)" stroke="var(--blue)" strokeOpacity={0.7} vectorEffect="non-scaling-stroke" />
            <rect x={L} y={-GW} width={G} height={2 * GW} fill="rgb(255 122 46 / 0.14)" stroke="var(--orange)" strokeOpacity={0.7} vectorEffect="non-scaling-stroke" />
            <circle cx={0} cy={0} r={46} fill={line} />

            {showPads &&
                BOOST_PADS.map((p, i) => {
                    const { sx, sy } = toScreen(p.x, p.y);
                    return <circle key={i} cx={sx} cy={sy} r={p.big ? 150 : 70} fill="rgb(255 255 255 / 0.07)" />;
                })}

            {children}
        </svg>
    );
}

/** Time-at-position heat layer for a GRID-shaped array (tenths of a second per cell). */
export function HeatLayer({
    grid,
    color: colorFill,
    blur = 190,
    gamma = 1.1,
    maxOverride
}: {
    grid: number[];
    color: string;
    blur?: number;
    gamma?: number;
    maxOverride?: number;
}): React.ReactElement {
    const id = useId().replace(/:/g, '');
    // Normalise to the 97th percentile so one camping spot doesn't wash everything out.
    const sorted = grid.filter((v) => v > 0).sort((a, b) => a - b);
    const max = maxOverride ?? Math.max(1, sorted[Math.floor(sorted.length * 0.97)] ?? 1);
    // One pixel per grid cell, drawn as an alpha mask over a rect of the colour (a ~1 KB image
    // instead of a rect per cell). Screen x runs along the field (grid rows), screen y across it
    // with world +x at the top, so pixel (px, py) is cell (cx = cols-1-py, cy = px).
    const level = (px: number, py: number) => {
        const v = grid[(GRID.cols - 1 - py) + px * GRID.cols];
        return v ? Math.min(1, Math.pow(v / max, gamma)) : 0;
    };
    const color = alphaMaskPng(GRID.rows, GRID.cols, (px, py) => level(px, py) * 0.95);
    // White-hot core where the player lived.
    const hot = alphaMaskPng(GRID.rows, GRID.cols, (px, py) => Math.max(0, (level(px, py) - 0.6) * 1.1));
    const box = { x: -GRID.extentY, y: -GRID.extentX, width: 2 * GRID.extentY, height: 2 * GRID.extentX };
    return (
        <g>
            <defs>
                <filter id={`blur-${id}`} x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation={blur} />
                </filter>
            </defs>
            <defs>
                <mask id={`heat-${id}`} maskUnits="userSpaceOnUse" {...box} style={{ maskType: 'alpha' }}>
                    <image href={color} {...box} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} />
                </mask>
                <mask id={`hot-${id}`} maskUnits="userSpaceOnUse" {...box} style={{ maskType: 'alpha' }}>
                    <image href={hot} {...box} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} />
                </mask>
            </defs>
            <g filter={`url(#blur-${id})`}>
                <rect {...box} fill={colorFill} mask={`url(#heat-${id})`} />
                <rect {...box} fill="#fff" mask={`url(#hot-${id})`} />
            </g>
        </g>
    );
}
