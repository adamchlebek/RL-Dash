import Link from 'next/link';
import { Play } from 'lucide-react';
import { format } from 'date-fns';
import type { GameRef, StatRecord, Who } from '@/lib/aggregate';
import { Avatar } from '@/components/ui/primitives';
import { IconChip, type Tone } from './tone';
import { InfoTip } from './InfoTip';
import { RatingPopover } from '@/components/game/RatingPopover';

export { IconChip, type Tone } from './tone';
export { InfoTip } from './InfoTip';
export { LeaderCard, type LeaderRow } from './LeaderCard';

function CardHead({
    label,
    icon,
    tone,
    info
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    info?: string;
}): React.ReactElement {
    return (
        <div className="flex items-center gap-2.5">
            <IconChip icon={icon} tone={tone} />
            <span className="text-fg-2 text-[13px] font-medium">{label}</span>
            {info && <InfoTip text={info} className="ml-auto" />}
        </div>
    );
}

function People({ who, max = 3 }: { who: Who[]; max?: number }): React.ReactElement {
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            {who.slice(0, max).map((w) => (
                <Link
                    key={w.id}
                    href={`/players/${w.id}`}
                    className="group flex min-w-0 items-center gap-1.5"
                >
                    <Avatar name={w.name} src={w.img} size={20} className="!rounded-full" />
                    <span className="text-fg-2 group-hover:text-fg truncate text-[13px] font-medium">
                        {w.name}
                    </span>
                </Link>
            ))}
        </div>
    );
}

function Matchup({ game }: { game: GameRef }): React.ReactElement {
    return (
        <Link
            href={`/games/${game.gameId}`}
            className="border-line text-fg-3 hover:text-fg-2 mt-auto flex items-center gap-2 border-t pt-3 text-[12px]"
        >
            <span className="truncate">{game.blue.map((p) => p.name).join(', ')}</span>
            <span className="num shrink-0 font-semibold">
                <span className="text-blue">{game.blueScore}</span>
                <span className="text-fg-4"> – </span>
                <span className="text-orange">{game.orangeScore}</span>
            </span>
            <span className="truncate">{game.orange.map((p) => p.name).join(', ')}</span>
            <span className="ml-auto shrink-0">{format(game.playedAt, 'MMM d')}</span>
        </Link>
    );
}

/** A record: label, the number, who did it, and (for single games) which game. */
export function RecordCard({
    label,
    icon,
    tone,
    record,
    showAllPlayers = false,
    info,
    rating = false
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    record: StatRecord | null;
    showAllPlayers?: boolean;
    /** Explanation shown behind an ⓘ for stats that need one. */
    info?: string;
    /** A single-game rating record: the number is a rating pill with that game's breakdown. */
    rating?: boolean;
}): React.ReactElement {
    const who = record?.who[0];
    return (
        <div className="panel hover:border-line-2 flex min-h-[148px] flex-col gap-3 p-4 transition-colors">
            <CardHead label={label} icon={icon} tone={tone} info={info} />
            {record ? (
                <>
                    <div className="flex items-baseline gap-2">
                        {rating && record.game && who ? (
                            <RatingPopover value={record.value} size="lg" name={who.name} gameId={record.game.gameId} playerId={who.id} />
                        ) : (
                            <span className="num text-[28px] leading-none font-semibold tracking-tight">{record.display}</span>
                        )}
                        {record.sub && (
                            <span className="num text-fg-3 text-[13px]">{record.sub}</span>
                        )}
                    </div>
                    {!showAllPlayers && <People who={record.who} />}
                    {record.watch && (
                        <Link
                            href={record.watch}
                            className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition-colors"
                        >
                            <Play className="h-3 w-3 fill-current" />
                            {record.watch.includes('t=')
                                ? 'Watch the moment'
                                : record.watch.includes('moments=')
                                  ? 'Watch every one'
                                  : 'Watch in 3D'}
                        </Link>
                    )}
                    {record.game && <Matchup game={record.game} />}
                </>
            ) : (
                <p className="text-fg-4 text-[13px]">No data yet</p>
            )}
        </div>
    );
}

export function SectionTitle({
    icon,
    title,
    sub,
    tone = 'violet',
    aside,
    info,
    more
}: {
    icon: React.ReactNode;
    title: string;
    sub?: string;
    tone?: Tone;
    aside?: React.ReactNode;
    info?: string;
    /** Longer detail behind "More" in the info tip. */
    more?: React.ReactNode;
}): React.ReactElement {
    return (
        <div className="mb-4 flex flex-wrap items-end gap-3">
            <div className="flex items-center gap-3">
                <IconChip icon={icon} tone={tone} />
                <div>
                    <h2 className="flex items-center gap-1.5 text-[18px] font-semibold tracking-tight">
                        {title}
                        {info && <InfoTip text={info} more={more} />}
                    </h2>
                    {sub && <p className="text-fg-3 text-[13px]">{sub}</p>}
                </div>
            </div>
            {aside && <div className="ml-auto">{aside}</div>}
        </div>
    );
}
