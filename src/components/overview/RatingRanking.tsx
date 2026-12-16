import Link from 'next/link';
import type { RatingRow } from '@/lib/insights';
import { RATING_BASELINE, RATING_PARTS, RATING_WEIGHTS, type RatingPart } from '@/lib/rating';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from './InfoTip';
import { cn } from '@/lib/utils';

const TIERS = [
    { min: 1.3, label: 'Took over', tone: 'text-[#ffcf4a]', range: '1.30+' },
    { min: 1.1, label: 'Great', tone: 'text-[#34d399]', range: '1.10–1.29' },
    { min: 0.9, label: 'Solid', tone: 'text-fg', range: '0.90–1.09' },
    { min: 0.75, label: 'Quiet', tone: 'text-fg-2', range: '0.75–0.89' },
    { min: -Infinity, label: 'Rough night', tone: 'text-loss', range: 'under 0.75' }
];
// Tier by the rating as shown (two decimals), so 0.749 → "0.75" reads as Quiet.
const tierOf = (r: number) => TIERS.find((t) => Math.round(r * 100) / 100 >= t.min)!;

const ONE: Record<RatingPart, string> = {
    goals: '1 goal',
    saves: '1 save',
    assists: '1 assist',
    xg: '1.0 xG',
    fiftyWins: '1 50/50 won',
    passes: '1 pass',
    shots: '1 shot',
    demos: '1 demo'
};

/** What one more of each stat adds to a single game's rating. */
const PER_ONE = RATING_PARTS.map((p) => ({ ...p, add: RATING_WEIGHTS[p.key] / RATING_BASELINE[p.key] }));

const sign = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;

/**
 * The player ranking by average rating, with how the rating is built and a
 * per-player breakdown of where their number comes from.
 */
export function RatingRanking({ rows, minGames }: { rows: RatingRow[]; minGames: number }): React.ReactElement {
    const ranked = rows.filter((r) => r.games >= minGames);
    const unranked = rows.filter((r) => r.games < minGames);
    const max = Math.max(1.4, ...rows.map((r) => r.rating));

    // Group average contribution of each part, weighted by games, to find strengths.
    const totalGames = ranked.reduce((s, r) => s + r.games, 0) || 1;
    const groupPart = Object.fromEntries(
        RATING_PARTS.map((p) => [p.key, ranked.reduce((s, r) => s + r.parts[p.key] * r.games, 0) / totalGames])
    ) as Record<RatingPart, number>;
    const edge = (r: RatingRow) => {
        const diffs = RATING_PARTS.map((p) => ({ ...p, d: r.parts[p.key] - groupPart[p.key] })).sort((a, b) => b.d - a.d);
        return { best: diffs[0], worst: diffs.at(-1)! };
    };

    return (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
            {/* Ranking */}
            <div className="panel overflow-hidden">
                <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
                    <span className="text-fg-3 text-[13px]">Average rating per game · at least {minGames} games to rank</span>
                    <div className="ml-auto flex flex-wrap gap-x-3 gap-y-1">
                        {RATING_PARTS.map((p) => (
                            <span key={p.key} className="text-fg-3 inline-flex items-center gap-1.5 text-[11.5px]">
                                <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
                                {p.label}
                            </span>
                        ))}
                    </div>
                </div>
                <ol>
                    {[...ranked, ...unranked].map((r, i) => {
                        const isRanked = i < ranked.length;
                        const tier = tierOf(r.rating);
                        const { best, worst } = edge(r);
                        return (
                            <li
                                key={r.playerId}
                                className={cn('border-line grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t px-4 py-3 first:border-t-0', !isRanked && 'opacity-50')}
                            >
                                <span className="num text-fg-4 text-right text-[13px]">{isRanked ? i + 1 : '–'}</span>
                                <div className="flex min-w-0 flex-col gap-2">
                                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                                        <Link href={`/players/${r.playerId}`} className="group flex min-w-0 items-center gap-2.5">
                                            <Avatar name={r.name} src={r.img} size={28} className="!rounded-full" />
                                            <span className="group-hover:text-signal truncate font-medium">{r.name}</span>
                                        </Link>
                                        <span className="text-fg-4 basis-full pl-[38px] text-[12px] sm:basis-auto sm:pl-0">
                                            {r.games} games · {Math.round(r.aboveAvg * 100)}% above 1.00
                                        </span>
                                    </div>
                                    {/* What the rating is made of */}
                                    <div className="relative">
                                        <div className="bg-ink-3 flex h-2.5 overflow-hidden rounded-full" style={{ width: `${(r.rating / max) * 100}%` }}>
                                            {RATING_PARTS.map((p) => (
                                                <div
                                                    key={p.key}
                                                    title={`${p.label}: ${r.parts[p.key].toFixed(2)}`}
                                                    style={{ width: `${(r.parts[p.key] / r.rating) * 100}%`, background: p.color }}
                                                />
                                            ))}
                                        </div>
                                        {/* 1.00 marker */}
                                        <span className="bg-fg-3 absolute -top-1 -bottom-1 w-px" style={{ left: `${(1 / max) * 100}%` }} title="1.00 = average game" />
                                    </div>
                                    {isRanked && (
                                        <div className="text-fg-3 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px]">
                                            <span>
                                                Strength <span className="font-medium" style={{ color: best.color }}>{best.label}</span>{' '}
                                                <span className="num text-[#34d399]">{sign(best.d)}</span>
                                            </span>
                                            <span>
                                                Weakest <span className="font-medium" style={{ color: worst.color }}>{worst.label}</span>{' '}
                                                <span className="num text-loss">{sign(worst.d)}</span>
                                            </span>
                                        </div>
                                    )}
                                </div>
                                <div className="flex flex-col items-end">
                                    <span className="num text-[22px] leading-none font-semibold tracking-tight">{r.rating.toFixed(2)}</span>
                                    <span className={cn('mt-1 text-[11.5px] font-medium', tier.tone)}>{tier.label}</span>
                                </div>
                            </li>
                        );
                    })}
                </ol>
                <p className="border-line text-fg-4 border-t px-4 py-2.5 text-[12px]">
                    The bar is the rating split into its parts; the line marks 1.00. Strength and weakest compare each part with the group average.
                </p>
            </div>

            {/* How it works */}
            <div className="panel flex flex-col gap-5 p-4">
                <div>
                    <h3 className="text-[15px] font-semibold">How the rating works</h3>
                    <p className="text-fg-2 mt-1.5 text-[13px] leading-relaxed">
                        One number per game that sums up how much you did. <span className="text-fg font-medium">1.00 is an average game for this group</span>.
                        Each stat is compared with the group&apos;s average per game, weighted, and added up. A player&apos;s ranking is the average over all their games.
                    </p>
                </div>

                <div>
                    <div className="text-fg-3 mb-2 text-[12px]">What one more of each adds to a game</div>
                    <ul className="flex flex-col gap-1.5">
                        {PER_ONE.map((p) => (
                            <li key={p.key} className="flex items-center gap-2 text-[13px]">
                                <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: p.color }} />
                                <span className="text-fg-2">{ONE[p.key]}</span>
                                <InfoTip text={`${p.info} Weight ${Math.round(RATING_WEIGHTS[p.key] * 100)}% of the rating; the group averages ${RATING_BASELINE[p.key]} per game.`} />
                                <span className="text-fg-4 ml-auto text-[11.5px]">{Math.round(RATING_WEIGHTS[p.key] * 100)}%</span>
                                <span className="num text-fg w-12 text-right font-medium">+{p.add.toFixed(2)}</span>
                            </li>
                        ))}
                    </ul>
                </div>

                <div>
                    <div className="text-fg-3 mb-2 text-[12px]">Reading a rating</div>
                    <ul className="flex flex-col gap-1">
                        {TIERS.map((t) => (
                            <li key={t.label} className="flex items-center justify-between text-[13px]">
                                <span className={cn('font-medium', t.tone)}>{t.label}</span>
                                <span className="num text-fg-3">{t.range}</span>
                            </li>
                        ))}
                    </ul>
                </div>

                <ul className="text-fg-3 border-line flex flex-col gap-1.5 border-t pt-3 text-[12px] leading-relaxed">
                    <li>Overtime games are scaled back to five minutes, so a long game doesn&apos;t inflate it.</li>
                    <li>Winning or losing isn&apos;t part of it: a great game in a loss still rates well.</li>
                    <li>Averages are fixed from this group&apos;s games, so ratings don&apos;t shift as more games are added.</li>
                </ul>
            </div>
        </div>
    );
}
