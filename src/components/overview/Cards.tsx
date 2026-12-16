import Link from 'next/link';
import { Info, Play } from 'lucide-react';
import { format } from 'date-fns';
import type { GameRef, StatRecord, Who } from '@/lib/aggregate';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export type Tone = 'violet' | 'blue' | 'orange' | 'green' | 'red' | 'yellow' | 'pink' | 'cyan';

const TONES: Record<Tone, string> = {
    violet: 'bg-[#8b7cff]/12 text-[#a99dff]',
    blue: 'bg-blue/12 text-blue',
    orange: 'bg-orange/12 text-orange',
    green: 'bg-[#34d399]/12 text-[#34d399]',
    red: 'bg-loss/12 text-loss',
    yellow: 'bg-gold/12 text-gold',
    pink: 'bg-[#f472b6]/12 text-[#f472b6]',
    cyan: 'bg-[#22d3ee]/12 text-[#22d3ee]'
};

export function IconChip({
    icon,
    tone
}: {
    icon: React.ReactNode;
    tone: Tone;
}): React.ReactElement {
    return (
        <span
            className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4',
                TONES[tone]
            )}
        >
            {icon}
        </span>
    );
}

/** ⓘ with an explanation on hover or keyboard focus. */
export function InfoTip({
    text,
    className
}: {
    text: string;
    className?: string;
}): React.ReactElement {
    return (
        <span className={cn('group/info relative inline-flex', className)}>
            <button
                type="button"
                aria-label={text}
                className="text-fg-4 hover:text-fg-2 focus-visible:text-fg-2 flex h-5 w-5 items-center justify-center rounded-full transition-colors"
            >
                <Info className="h-3.5 w-3.5" />
            </button>
            <span
                role="tooltip"
                className="border-line-2 bg-ink-2 text-fg-2 pointer-events-none absolute top-full right-0 z-30 mt-1.5 w-64 rounded-lg border px-3 py-2 text-[12px] leading-snug font-normal opacity-0 shadow-xl shadow-black/40 transition-opacity group-focus-within/info:opacity-100 group-hover/info:opacity-100"
            >
                {text}
            </span>
        </span>
    );
}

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
    info
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    record: StatRecord | null;
    showAllPlayers?: boolean;
    /** Explanation shown behind an ⓘ for stats that need one. */
    info?: string;
}): React.ReactElement {
    return (
        <div className="panel hover:border-line-2 flex min-h-[148px] flex-col gap-3 p-4 transition-colors">
            <CardHead label={label} icon={icon} tone={tone} info={info} />
            {record ? (
                <>
                    <div className="flex items-baseline gap-2">
                        <span className="num text-[28px] leading-none font-semibold tracking-tight">
                            {record.display}
                        </span>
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

export interface LeaderRow {
    who: Who;
    value: number;
    display: string;
    sub?: string;
}

/** Career leader: #1 big, #2–#3 underneath. */
export function LeaderCard({
    label,
    icon,
    tone,
    rows,
    info
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    rows: LeaderRow[];
    /** Explanation shown behind an ⓘ for stats that need one. */
    info?: string;
}): React.ReactElement {
    const [first, ...rest] = rows;
    return (
        <div className="panel hover:border-line-2 flex flex-col gap-3 p-4 transition-colors">
            <CardHead label={label} icon={icon} tone={tone} info={info} />
            {first ? (
                <>
                    <Link
                        href={`/players/${first.who.id}`}
                        className="group flex items-center gap-3"
                    >
                        <Avatar
                            name={first.who.name}
                            src={first.who.img}
                            size={36}
                            className="!rounded-full"
                        />
                        <div className="min-w-0">
                            <div className="group-hover:text-signal truncate font-medium">
                                {first.who.name}
                            </div>
                            {first.sub && <div className="text-fg-3 text-[12px]">{first.sub}</div>}
                        </div>
                        <span className="num ml-auto text-[24px] font-semibold tracking-tight">
                            {first.display}
                        </span>
                    </Link>
                    {rest.length > 0 && (
                        <div className="border-line flex flex-col gap-1.5 border-t pt-2.5">
                            {rest.map((r, i) => (
                                <Link
                                    key={r.who.id}
                                    href={`/players/${r.who.id}`}
                                    className="group flex items-center gap-2 text-[13px]"
                                >
                                    <span className="text-fg-4 w-4">{i + 2}</span>
                                    <Avatar
                                        name={r.who.name}
                                        src={r.who.img}
                                        size={18}
                                        className="!rounded-full"
                                    />
                                    <span className="text-fg-2 group-hover:text-fg truncate">
                                        {r.who.name}
                                    </span>
                                    <span className="num text-fg-3 ml-auto">{r.display}</span>
                                </Link>
                            ))}
                        </div>
                    )}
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
    info
}: {
    icon: React.ReactNode;
    title: string;
    sub?: string;
    tone?: Tone;
    aside?: React.ReactNode;
    info?: string;
}): React.ReactElement {
    return (
        <div className="mb-4 flex flex-wrap items-end gap-3">
            <div className="flex items-center gap-3">
                <IconChip icon={icon} tone={tone} />
                <div>
                    <h2 className="flex items-center gap-1.5 text-[18px] font-semibold tracking-tight">
                        {title}
                        {info && <InfoTip text={info} />}
                    </h2>
                    {sub && <p className="text-fg-3 text-[13px]">{sub}</p>}
                </div>
            </div>
            {aside && <div className="ml-auto">{aside}</div>}
        </div>
    );
}
