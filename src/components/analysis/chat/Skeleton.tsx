import { cn } from '@/lib/utils';

const Bar = ({ className }: { className?: string }) => <span className={cn('shimmer block rounded', className)} />;

function Rows({ n, avatar = true }: { n: number; avatar?: boolean }): React.ReactElement {
    return (
        <div className="flex flex-col gap-2.5">
            {Array.from({ length: n }, (_, i) => (
                <div key={i} className="flex items-center gap-2.5">
                    {avatar && <Bar className="h-5 w-5 shrink-0 !rounded-full" />}
                    <Bar className="h-2.5 w-24" />
                    <span className="flex-1" />
                    <Bar className="h-1 w-14 shrink-0" />
                    <Bar className="h-2.5 w-9 shrink-0" />
                </div>
            ))}
        </div>
    );
}

const SHAPES: Record<string, () => React.ReactElement> = {
    leaderboard: () => <Rows n={5} />,
    playerReport: () => (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
                <Bar className="h-10 w-10 shrink-0 !rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                    <Bar className="h-3 w-28" />
                    <Bar className="h-2 w-20" />
                </div>
                <Bar className="h-6 w-10" />
            </div>
            <Bar className="h-9 w-full" />
            <div className="grid grid-cols-2 gap-3">
                <Bar className="h-10" />
                <Bar className="h-10" />
                <Bar className="h-10" />
                <Bar className="h-10" />
            </div>
        </div>
    ),
    pair: () => (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
                <Bar className="h-8 w-24" />
                <Bar className="h-8 w-24" />
            </div>
            <div className="grid grid-cols-2 gap-3">
                <Bar className="h-12" />
                <Bar className="h-12" />
            </div>
        </div>
    ),
    records: () => (
        <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 4 }, (_, i) => (
                <Bar key={i} className="h-[92px] !rounded-lg" />
            ))}
        </div>
    ),
    nights: () => (
        <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex flex-col gap-1.5">
                    <Bar className="h-3 w-28" />
                    <Bar className="h-2.5 w-full" />
                </div>
            ))}
        </div>
    ),
    goalProfiles: () => <Rows n={4} />,
    analysis: () => <Rows n={4} />,
    findGoals: () => (
        <div className="flex flex-col gap-3">
            <Bar className="h-9 w-full !rounded-lg" />
            <Rows n={4} />
        </div>
    ),
    findMoments: () => (
        <div className="flex flex-col gap-3">
            <Bar className="h-9 w-full !rounded-lg" />
            <Rows n={4} />
        </div>
    ),
    findGames: () => <Rows n={5} avatar={false} />,
    headToHead: () => <Rows n={4} avatar={false} />,
    gameDetail: () => (
        <div className="flex flex-col gap-3">
            <Bar className="mx-auto h-7 w-24" />
            <div className="grid grid-cols-2 gap-3">
                <Bar className="h-12" />
                <Bar className="h-12" />
            </div>
            <Rows n={3} avatar={false} />
        </div>
    ),
    playerTrend: () => <Bar className="h-[90px] w-full" />,
    compare: () => <Rows n={3} />,
    rankings: () => <Rows n={5} />,
    streaks: () => <Rows n={4} avatar={false} />,
    query: () => <Rows n={4} avatar={false} />
};

/**
 * The card's silhouette with a quiet shimmer while its tool runs, so the
 * answer's layout doesn't jump when the numbers land.
 */
export function ToolSkeleton({ name, label }: { name: string; label: string }): React.ReactElement | null {
    const Shape = SHAPES[name];
    if (!Shape) return null;
    return (
        <section className="border-line bg-ink-0/60 overflow-hidden rounded-xl border" aria-busy="true" aria-label={label}>
            <header className="flex min-h-9 items-center gap-2 px-3 pt-2.5 pb-1.5">
                <span className="bg-signal h-1.5 w-1.5 shrink-0 animate-pulse rounded-full" />
                <span className="text-fg-3 truncate text-[12px]">{label}</span>
            </header>
            <div className="px-3 pt-1 pb-3">
                <Shape />
            </div>
        </section>
    );
}
