'use client';

import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import useSWR from 'swr';
import { format } from 'date-fns';
import { CalendarDays, Gamepad2, LayoutGrid, Search, Settings, Upload, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';

interface SearchData {
    players: { id: string; name: string; img: string | null; games: number }[];
    games: {
        id: string;
        playedAt: string;
        teamSize: number;
        mapName: string | null;
        blueScore: number;
        orangeScore: number;
        players: { name: string; team: number }[];
    }[];
}

const PAGES = [
    { href: '/', label: 'Overview', icon: LayoutGrid },
    { href: '/games', label: 'Games', icon: Gamepad2 },
    { href: '/sessions', label: 'Sessions', icon: CalendarDays },
    { href: '/players', label: 'Players', icon: Users },
    { href: '/upload', label: 'Upload replays', icon: Upload },
    { href: '/settings', label: 'Settings', icon: Settings }
];

const fetcher = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));

const itemClass =
    'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[13px] text-fg-2 data-[selected=true]:bg-ink-3 data-[selected=true]:text-fg';
const groupClass =
    '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg-4';

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): React.ReactElement {
    const router = useRouter();
    const { data, error, isLoading } = useSWR<SearchData>(open ? '/api/search' : null, fetcher, {
        revalidateOnFocus: false,
        dedupingInterval: 60_000
    });

    const go = (href: string) => {
        onOpenChange(false);
        router.push(href);
    };

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-[2px]" />
                <Dialog.Content
                    aria-describedby={undefined}
                    className="fixed top-[12vh] left-1/2 z-[61] w-[min(600px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-[14px] border border-line-2 bg-ink-1 shadow-[0_24px_80px_rgb(0_0_0/0.6)]"
                >
                    <Dialog.Title className="sr-only">Search players and games</Dialog.Title>
                    <Command loop className="flex max-h-[min(560px,70vh)] flex-col">
                        <div className="flex items-center gap-3 border-b border-line px-4">
                            <Search className="h-4 w-4 shrink-0 text-fg-3" />
                            <Command.Input
                                autoFocus
                                placeholder="Jump to a player or game…"
                                className="h-12 flex-1 bg-transparent text-[14px] text-fg !outline-none placeholder:text-fg-4"
                            />
                            <kbd className="rounded-md border border-line-2 px-1.5 py-0.5 text-[11px] text-fg-3">Esc</kbd>
                        </div>
                        <Command.List className="overflow-y-auto p-2">
                            <Command.Empty className="px-3 py-8 text-center text-[13px] text-fg-3">
                                {isLoading ? 'Loading…' : 'Nothing matches that.'}
                            </Command.Empty>

                            <Command.Group heading="Pages" className={groupClass}>
                                {PAGES.map(({ href, label, icon: Icon }) => (
                                    <Command.Item key={href} value={`page ${label}`} onSelect={() => go(href)} className={itemClass}>
                                        <Icon className="h-4 w-4 text-fg-3" />
                                        {label}
                                    </Command.Item>
                                ))}
                            </Command.Group>

                            {data && data.players.length > 0 && (
                                <Command.Group heading="Players" className={groupClass}>
                                    {data.players.map((p) => (
                                        <Command.Item
                                            key={p.id}
                                            value={`player ${p.name} ${p.id}`}
                                            onSelect={() => go(`/players/${p.id}`)}
                                            className={itemClass}
                                        >
                                            <Avatar name={p.name} src={p.img} size={22} className="!rounded-full" />
                                            <span className="truncate font-medium">{p.name}</span>
                                            <span className="ml-auto shrink-0 text-[12px] text-fg-4">
                                                {p.games} game{p.games === 1 ? '' : 's'}
                                            </span>
                                        </Command.Item>
                                    ))}
                                </Command.Group>
                            )}

                            {data && data.games.length > 0 && (
                                <Command.Group heading="Recent games" className={groupClass}>
                                    {data.games.map((g) => {
                                        const blue = g.players.filter((p) => p.team === 0).map((p) => p.name);
                                        const orange = g.players.filter((p) => p.team === 1).map((p) => p.name);
                                        const date = new Date(g.playedAt);
                                        return (
                                            <Command.Item
                                                key={g.id}
                                                value={`game ${blue.join(' ')} ${orange.join(' ')} ${g.mapName ?? ''} ${format(date, 'MMM d')} ${g.teamSize}v${g.teamSize} ${g.id}`}
                                                onSelect={() => go(`/games/${g.id}`)}
                                                className={itemClass}
                                            >
                                                <span className="w-8 shrink-0 text-[12px] text-fg-4">
                                                    {g.teamSize}v{g.teamSize}
                                                </span>
                                                <span className="min-w-0 flex-1 truncate">
                                                    {blue.join(', ')}
                                                    <span className="num mx-2 font-semibold">
                                                        <span className="text-blue">{g.blueScore}</span>
                                                        <span className="text-fg-4"> – </span>
                                                        <span className="text-orange">{g.orangeScore}</span>
                                                    </span>
                                                    {orange.join(', ')}
                                                </span>
                                                <span className="shrink-0 text-[12px] text-fg-4">{format(date, 'MMM d, h:mm a')}</span>
                                            </Command.Item>
                                        );
                                    })}
                                </Command.Group>
                            )}

                            {error && <p className="px-3 py-3 text-[13px] text-loss">Couldn&apos;t load players and games.</p>}
                        </Command.List>
                    </Command>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
