import Link from 'next/link';
import type { GoalProfile } from '@/lib/insights';
import { GOAL_HALF_WIDTH, GOAL_HEIGHT } from '@/lib/insights';
import { GOAL_STYLES } from '@/lib/goalStyle';
import { STYLE_COLOR } from '@/components/overview/GoalStyles';
import { watchHref } from '@/components/viewer/links';
import { mph } from '@/lib/format';

const W = GOAL_HALF_WIDTH * 2;
const H = GOAL_HEIGHT;
const BALL = 92.75;
const PAD = 60;
const COLS = ['Left', 'Middle', 'Right'] as const;
const ROWS = ['Top', 'Middle', 'Low'] as const;

type Goal = GoalProfile['list'][number];

const cellOf = (g: Goal) => {
    const n = g.net!;
    const col = Math.min(2, Math.floor(((n.x + 1) / 2) * 3));
    const row = 2 - Math.min(2, Math.floor((n.z / H) * 3));
    return { col, row };
};

/**
 * Where a player's goals crossed the line, seen from behind the shooter:
 * a 3×3 zone heatmap with every goal as a dot (coloured by goal type, click to
 * watch). Zones are thirds of the goal mouth.
 */
export function GoalNet({ goals, gpByGame }: { goals: Goal[]; gpByGame: Map<string, string> }): React.ReactElement {
    const placed = goals.filter((g) => g.net);
    const grid = Array.from({ length: 3 }, () => [0, 0, 0]);
    for (const g of placed) {
        const { col, row } = cellOf(g);
        grid[row][col]++;
    }
    const max = Math.max(1, ...grid.flat());
    const total = placed.length;
    let fav = { row: 0, col: 0, n: -1 };
    grid.forEach((r, row) => r.forEach((n, col) => n > fav.n && (fav = { row, col, n })));
    const favLabel =
        fav.row === 1 && fav.col === 1 ? 'dead centre' : `${ROWS[fav.row].toLowerCase()} ${COLS[fav.col].toLowerCase()}`.replace('middle middle', 'centre');
    const side = { left: grid.reduce((s, r) => s + r[0], 0), right: grid.reduce((s, r) => s + r[2], 0) };
    const high = grid[0].reduce((a, b) => a + b, 0);
    const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);

    return (
        <div className="flex flex-col gap-4">
            {total > 0 && (
                <p className="text-fg-2 text-[14px] leading-relaxed">
                    Favourite spot: <span className="text-fg font-medium">{favLabel}</span>
                    <span className="num text-fg-3"> ({pct(fav.n)}%)</span> ·{' '}
                    <span className="num text-fg-3">
                        {pct(side.left)}% left · {pct(side.right)}% right · {pct(high)}% top third
                    </span>
                </p>
            )}
            <svg viewBox={`${-PAD} ${-PAD} ${W + PAD * 2} ${H + PAD * 1.4}`} className="mx-auto w-full max-w-3xl" role="img" aria-label="Where their goals went in">
                <defs>
                    <pattern id="goalnet-mesh" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                        <path d="M0 0 L0 60 M0 0 L60 0" stroke="currentColor" strokeWidth="3" className="text-white/[0.07]" />
                    </pattern>
                </defs>
                {/* zones */}
                {grid.map((r, row) =>
                    r.map((n, col) => (
                        <g key={`${row}-${col}`}>
                            <rect
                                x={(col * W) / 3}
                                y={(row * H) / 3}
                                width={W / 3}
                                height={H / 3}
                                fill="var(--orange)"
                                fillOpacity={n ? 0.08 + 0.42 * (n / max) : 0}
                            />
                            {n > 0 && (
                                <text
                                    x={(col * W) / 3 + 28}
                                    y={(row * H) / 3 + 26}
                                    dominantBaseline="hanging"
                                    className="num fill-white/55 font-semibold"
                                    fontSize="50"
                                >
                                    {pct(n)}%
                                </text>
                            )}
                        </g>
                    ))
                )}
                <rect x={0} y={0} width={W} height={H} fill="url(#goalnet-mesh)" />
                {/* zone lines */}
                {[1, 2].map((i) => (
                    <g key={i} stroke="white" strokeOpacity={0.08} strokeWidth={3} strokeDasharray="14 14">
                        <line x1={(i * W) / 3} y1={0} x2={(i * W) / 3} y2={H} />
                        <line x1={0} y1={(i * H) / 3} x2={W} y2={(i * H) / 3} />
                    </g>
                ))}
                {/* goals */}
                {placed.map((g, i) => {
                    const cx = ((g.net!.x + 1) / 2) * W;
                    const cy = H - g.net!.z;
                    return (
                        <Link key={i} href={watchHref(g.gameId, { t: g.time, player: gpByGame.get(g.gameId) })}>
                            <title>{`${GOAL_STYLES[g.style].label}${g.speed ? ` · ${mph(g.speed).toFixed(0)} mph` : ''} · click to watch`}</title>
                            <circle
                                cx={cx}
                                cy={cy}
                                r={BALL * 0.36}
                                fill={STYLE_COLOR[g.style] === '#52525b' ? '#a1a1aa' : STYLE_COLOR[g.style]}
                                fillOpacity={0.9}
                                stroke="#0a0a0c"
                                strokeWidth={6}
                                className="cursor-pointer transition-opacity hover:opacity-70"
                            />
                        </Link>
                    );
                })}
                {/* frame: posts, crossbar, goal line */}
                <path d={`M0 ${H} V0 H${W} V${H}`} fill="none" stroke="white" strokeWidth={22} strokeLinejoin="round" />
                <line x1={-PAD} y1={H} x2={W + PAD} y2={H} stroke="white" strokeOpacity={0.35} strokeWidth={8} />
            </svg>
            <div className="text-fg-4 mx-auto flex w-full max-w-3xl justify-between gap-3 text-center text-[11.5px]">
                <span>Left post</span>
                <span>Seen from behind the shooter · dot colour = goal type · click to watch</span>
                <span>Right post</span>
            </div>
        </div>
    );
}
