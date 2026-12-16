'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import useSWR from 'swr';
import { format, isToday, isYesterday } from 'date-fns';
import { BarChart3, CalendarDays, CornerDownLeft, Gamepad2, Goal, Hash, History, LayoutGrid, Search, Swords, X } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { indexDoc, matchedWords, normalize, queryWords, scoreDoc, type Indexed, type SearchDoc } from '@/lib/search/fuzzy';

const fetcher = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
const RECENT_KEY = 'rl-dash:recent-searches';
const MAX_RECENT = 6;

/** Words for a date in the viewer's time zone: "dec 15", "december 15", "12/15", "tuesday", "today"… */
function dateWords(iso: string): string[] {
    const d = new Date(iso);
    return [
        format(d, 'MMM d'),
        format(d, 'MMMM d'),
        format(d, 'M/d'),
        format(d, 'M-d'),
        format(d, 'EEEE'),
        format(d, 'EEE'),
        format(d, 'MMMM yyyy'),
        format(d, 'h a'),
        ...(isToday(d) ? ['today', 'tonight'] : []),
        ...(isYesterday(d) ? ['yesterday', 'last night'] : [])
    ];
}

type Result = {
    key: string;
    doc: SearchDoc;
    score: number;
    /** Shown instead of the doc's own subtitle (combos). */
    sub?: string;
    icon?: React.ReactNode;
};

const GROUPS: { kind: SearchDoc['kind'] | 'combo'; label: string; max: number }[] = [
    { kind: 'combo', label: 'Player stats', max: 6 },
    { kind: 'player', label: 'Players', max: 8 },
    { kind: 'stat', label: 'Stats', max: 8 },
    { kind: 'style', label: 'Goal types', max: 4 },
    { kind: 'game', label: 'Games', max: 8 },
    { kind: 'night', label: 'Nights', max: 5 },
    { kind: 'section', label: 'On the overview', max: 5 },
    { kind: 'page', label: 'Pages', max: 8 }
];

const ICON: Record<SearchDoc['kind'], React.ReactNode> = {
    page: <LayoutGrid className="text-fg-3 h-4 w-4" />,
    section: <Hash className="text-fg-3 h-4 w-4" />,
    player: null,
    stat: <BarChart3 className="text-fg-3 h-4 w-4" />,
    style: <Goal className="text-fg-3 h-4 w-4" />,
    game: <Gamepad2 className="text-fg-3 h-4 w-4" />,
    night: <CalendarDays className="text-fg-3 h-4 w-4" />
};

/** Bold the parts of `text` that start a query word. */
function Highlight({ text, words }: { text: string; words: string[] }): React.ReactElement {
    if (!words.length) return <>{text}</>;
    const parts: React.ReactNode[] = [];
    const lower = text.toLowerCase();
    let i = 0;
    while (i < text.length) {
        const hit = words
            .map((w) => (lower.startsWith(w, i) && (i === 0 || /[^a-z0-9]/i.test(text[i - 1]) || /[a-z][A-Z]/.test(text.slice(i - 1, i + 1))) ? w.length : 0))
            .reduce((a, b) => Math.max(a, b), 0);
        if (hit) {
            parts.push(
                <mark key={i} className="text-fg bg-transparent font-semibold">
                    {text.slice(i, i + hit)}
                </mark>
            );
            i += hit;
        } else {
            parts.push(text[i]);
            i++;
        }
    }
    return <>{parts}</>;
}

/**
 * Site search. Opens with ⌘K, ⌘F (Ctrl on Windows) or "/". Finds players
 * (and names they used before), every stat, goal types, games by player /
 * score / date, nights, overview sections and pages, forgiving typos. Two-part
 * queries like "ross demos" jump straight to that stat with that player.
 */
export function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): React.ReactElement {
    const router = useRouter();
    const [query, setQuery] = useState('');
    const [recent, setRecent] = useState<string[]>([]);
    // Load the index as soon as the shell mounts so the first search is instant.
    const { data, error, isLoading } = useSWR<{ docs: SearchDoc[] }>('/api/search/index', fetcher, {
        revalidateOnFocus: false,
        dedupingInterval: 60_000
    });

    useEffect(() => {
        try {
            setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'));
        } catch {
            setRecent([]);
        }
    }, [open]);

    // ⌘K / ⌘F / Ctrl+K / Ctrl+F, and "/" when not typing, open the search.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const mod = e.metaKey || e.ctrlKey;
            const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
            if ((mod && (e.key === 'k' || e.key === 'f') && !e.shiftKey && !e.altKey) || (e.key === '/' && !mod && !typing)) {
                e.preventDefault();
                onOpenChange(true);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onOpenChange]);

    useEffect(() => {
        if (!open) setQuery('');
    }, [open]);

    const index: Indexed[] = useMemo(
        () => (data?.docs ?? []).map((d) => indexDoc(d.at ? { ...d, keywords: [...(d.keywords ?? []), ...dateWords(d.at)] } : d)),
        [data]
    );

    const results = useMemo((): Result[] => {
        const q = query.trim();
        if (!q) return [];
        const scored = index
            .map((ix) => ({ ix, score: scoreDoc(q, ix) }))
            .filter((x) => x.score > 0)
            .map(({ ix, score }) => ({ key: ix.doc.id, doc: ix.doc, score }));

        // Combos: a player plus a stat ("ross demos") or two players ("ross vs bigups").
        const words = queryWords(q);
        const combos: Result[] = [];
        if (words.length >= 2) {
            const players = index.filter((ix) => ix.doc.kind === 'player').map((ix) => ({ ix, hit: matchedWords(q, ix) })).filter((p) => p.hit.size);
            const stats = index.filter((ix) => ix.doc.kind === 'stat').map((ix) => ({ ix, hit: matchedWords(q, ix) })).filter((s) => s.hit.size);
            const covers = (a: Set<string>, b: Set<string>) => words.every((w) => a.has(w) || b.has(w) || w === 'vs' || w === 'v');
            for (const p of players)
                for (const s of stats) {
                    const onlyP = [...p.hit].some((w) => !s.hit.has(w));
                    const onlyS = [...s.hit].some((w) => !p.hit.has(w));
                    if (!onlyP || !onlyS || !covers(p.hit, s.hit)) continue;
                    const score = (scoreDoc([...p.hit].join(' '), p.ix) + scoreDoc([...s.hit].join(' '), s.ix)) / 2 + 0.6;
                    combos.push({
                        key: `combo:${p.ix.doc.ref}:${s.ix.doc.ref}`,
                        doc: { ...s.ix.doc, kind: 'stat', id: `combo:${p.ix.doc.id}:${s.ix.doc.id}`, title: `${p.ix.doc.title} · ${s.ix.doc.title}`, href: `/stats/${s.ix.doc.ref}?player=${p.ix.doc.ref}#p-${p.ix.doc.ref}`, img: p.ix.doc.img },
                        sub: `Where ${p.ix.doc.title} ranks in ${s.ix.doc.title.toLowerCase()}, their best games and every moment`,
                        score
                    });
                }
            for (const a of players)
                for (const b of players) {
                    if (a.ix.doc.id >= b.ix.doc.id) continue;
                    const onlyA = [...a.hit].some((w) => !b.hit.has(w));
                    const onlyB = [...b.hit].some((w) => !a.hit.has(w));
                    if (!onlyA || !onlyB || !covers(a.hit, b.hit)) continue;
                    combos.push({
                        key: `combo:${a.ix.doc.ref}:${b.ix.doc.ref}`,
                        doc: { ...a.ix.doc, id: `vs:${a.ix.doc.id}:${b.ix.doc.id}`, title: `${a.ix.doc.title} & ${b.ix.doc.title}`, href: `/players/${a.ix.doc.ref}#duos` },
                        sub: `Their record together and against each other`,
                        icon: <Swords className="text-fg-3 h-4 w-4" />,
                        score: (scoreDoc([...a.hit].join(' '), a.ix) + scoreDoc([...b.hit].join(' '), b.ix)) / 2 + 0.6
                    });
                }
        }
        return [...combos.map((c) => ({ ...c, group: 'combo' as const })), ...scored.map((r) => ({ ...r, group: r.doc.kind }))].sort(
            (a, b) => b.score - a.score
        ) as Result[];
    }, [index, query]);

    const words = useMemo(() => queryWords(query), [query]);

    const remember = (q: string) => {
        const t = q.trim();
        if (!t) return;
        const next = [t, ...recent.filter((r) => normalize(r) !== normalize(t))].slice(0, MAX_RECENT);
        setRecent(next);
        try {
            localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        } catch {
            // private mode
        }
    };

    const go = (href: string) => {
        remember(query);
        onOpenChange(false);
        router.push(href);
    };

    const top = results[0];
    const grouped = GROUPS.map((g) => ({
        ...g,
        items: results.filter((r) => (r.key.startsWith('combo:') ? 'combo' : r.doc.kind) === g.kind && r !== top).slice(0, g.max)
    })).filter((g) => g.items.length);

    const item = (r: Result) => (
        <Command.Item key={r.key} value={r.key} onSelect={() => go(r.doc.href)} className={itemClass}>
            {r.doc.kind === 'player' || (r.key.startsWith('combo:') && r.doc.img !== undefined && !r.icon) ? (
                <Avatar name={r.doc.title} src={r.doc.img ?? null} size={22} className="!rounded-full" />
            ) : (
                (r.icon ?? ICON[r.doc.kind])
            )}
            <span className="min-w-0 flex-1">
                <span className="text-fg block truncate">
                    <Highlight text={r.doc.title} words={words} />
                    {r.doc.kind === 'night' && r.doc.at && <span className="text-fg-2"> · {format(new Date(r.doc.at), 'EEE MMM d')}</span>}
                </span>
                {(r.sub ?? r.doc.subtitle) && <span className="text-fg-3 block truncate text-[12px]">{r.sub ?? r.doc.subtitle}</span>}
            </span>
            {r.doc.kind === 'game' && r.doc.at && <span className="text-fg-3 shrink-0 text-[12px]">{format(new Date(r.doc.at), 'MMM d, h:mm a')}</span>}
        </Command.Item>
    );

    const suggestions = useMemo(() => {
        const players = (data?.docs ?? []).filter((d) => d.kind === 'player').slice(0, 2);
        const p = players[0]?.title.split(/(?=[A-Z])/)[0]?.toLowerCase();
        return ['flip resets', ...(p ? [`${p} demos`] : []), 'game winners', 'last back', ...(players[1] ? [`${players[1].title.toLowerCase()} saves`] : []), 'overtime'];
    }, [data]);

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-[2px]" />
                <Dialog.Content
                    aria-describedby={undefined}
                    className="border-line-2 bg-ink-1 fixed top-[10vh] left-1/2 z-[61] w-[min(680px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-[14px] border shadow-[0_24px_80px_rgb(0_0_0/0.6)]"
                >
                    <Dialog.Title className="sr-only">Search</Dialog.Title>
                    <Command loop shouldFilter={false} className="flex max-h-[min(620px,78vh)] flex-col">
                        <div className="border-line flex items-center gap-3 border-b px-4">
                            <Search className="text-fg-3 h-4 w-4 shrink-0" />
                            <Command.Input
                                autoFocus
                                value={query}
                                onValueChange={setQuery}
                                placeholder="Search players, stats, games, dates…"
                                className="text-fg placeholder:text-fg-3 h-13 flex-1 bg-transparent text-[15px] !outline-none"
                            />
                            {query && (
                                <button onClick={() => setQuery('')} className="text-fg-3 hover:text-fg" aria-label="Clear">
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                            <kbd className="border-line-2 text-fg-3 rounded-md border px-1.5 py-0.5 text-[11px]">Esc</kbd>
                        </div>
                        <Command.List className="overflow-y-auto p-2">
                            {query.trim() ? (
                                <>
                                    <Command.Empty className="text-fg-3 px-3 py-8 text-center text-[13px]">
                                        {isLoading ? 'Loading…' : `Nothing matches “${query}”. Try a player, a stat like “demos”, a score like “4-2” or a date like “dec 15”.`}
                                    </Command.Empty>
                                    {top && (
                                        <Command.Group heading="Top hit" className={groupClass}>
                                            {item(top)}
                                        </Command.Group>
                                    )}
                                    {grouped.map((g) => (
                                        <Command.Group key={g.kind} heading={g.label} className={groupClass}>
                                            {g.items.map(item)}
                                        </Command.Group>
                                    ))}
                                </>
                            ) : (
                                <>
                                    {recent.length > 0 && (
                                        <Command.Group heading="Recent searches" className={groupClass}>
                                            {recent.map((r) => (
                                                <Command.Item key={`recent:${r}`} value={`recent:${r}`} onSelect={() => setQuery(r)} className={itemClass}>
                                                    <History className="text-fg-3 h-4 w-4" />
                                                    {r}
                                                </Command.Item>
                                            ))}
                                        </Command.Group>
                                    )}
                                    <Command.Group heading="Try" className={groupClass}>
                                        {suggestions.map((s) => (
                                            <Command.Item key={`try:${s}`} value={`try:${s}`} onSelect={() => setQuery(s)} className={itemClass}>
                                                <Search className="text-fg-3 h-4 w-4" />
                                                {s}
                                            </Command.Item>
                                        ))}
                                    </Command.Group>
                                    <Command.Group heading="Players" className={groupClass}>
                                        {(data?.docs ?? [])
                                            .filter((d) => d.kind === 'player')
                                            .map((d) => item({ key: d.id, doc: d, score: 0 }))}
                                    </Command.Group>
                                    <Command.Group heading="Pages" className={groupClass}>
                                        {(data?.docs ?? [])
                                            .filter((d) => d.kind === 'page')
                                            .map((d) => item({ key: d.id, doc: d, score: 0 }))}
                                    </Command.Group>
                                </>
                            )}
                            {error && <p className="text-loss px-3 py-3 text-[13px]">Couldn&apos;t load search.</p>}
                        </Command.List>
                        <div className="border-line text-fg-3 hidden items-center gap-4 border-t px-4 py-2 text-[11.5px] sm:flex">
                            <span className="inline-flex items-center gap-1">
                                <kbd className="border-line-2 rounded border px-1">↑</kbd>
                                <kbd className="border-line-2 rounded border px-1">↓</kbd> move
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <CornerDownLeft className="h-3 w-3" /> open
                            </span>
                            <span className="ml-auto">⌘F or ⌘K anywhere</span>
                        </div>
                    </Command>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

const itemClass =
    'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[13px] text-fg-2 data-[selected=true]:bg-ink-3 data-[selected=true]:text-fg';
const groupClass =
    '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg-3';
