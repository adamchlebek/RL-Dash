'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { Replay } from '@prisma/client';
import {
    AlertTriangle,
    ArrowUpRight,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    FileX,
    Loader2,
    RefreshCw,
    Search
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState, Input, Segmented, Skeleton } from '@/components/ui/misc';
import { useApi } from '@/lib/api';
import { fmtSmartDate } from '@/lib/format';

type Filter = 'all' | 'completed' | 'processing' | 'failed';
const FILTERS: Filter[] = ['all', 'completed', 'processing', 'failed'];
const PAGE_SIZE = 15;

function StatusBadge({ status }: { status: string }): React.ReactElement {
    switch (status) {
        case 'completed':
            return (
                <Badge tone="win">
                    <CheckCircle2 className="h-3 w-3" />
                    Completed
                </Badge>
            );
        case 'failed':
            return (
                <Badge tone="loss">
                    <AlertTriangle className="h-3 w-3" />
                    Failed
                </Badge>
            );
        case 'processing':
        case 'reprocessing':
            return (
                <Badge tone="gold">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {status === 'reprocessing' ? 'Reprocessing' : 'Processing'}
                </Badge>
            );
        default:
            return <Badge>{status}</Badge>;
    }
}

export function ReplayList(): React.ReactElement {
    const router = useRouter();
    const pathname = usePathname();
    const params = useSearchParams();
    const raw = params.get('status') as Filter | null;
    const filter: Filter = raw && FILTERS.includes(raw) ? raw : 'all';

    const { data, error, isLoading, mutate } = useApi<Replay[]>('/api/replays/all');
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);
    const [busy, setBusy] = useState<Record<string, boolean>>({});

    const replays = useMemo(() => (Array.isArray(data) ? data : []), [data]);

    const counts = useMemo(() => {
        const c = { all: replays.length, completed: 0, processing: 0, failed: 0 };
        for (const r of replays) {
            if (r.status === 'completed') c.completed++;
            else if (r.status === 'failed') c.failed++;
            else c.processing++;
        }
        return c;
    }, [replays]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return replays.filter((r) => {
            const statusOk =
                filter === 'all' ||
                (filter === 'processing'
                    ? r.status !== 'completed' && r.status !== 'failed'
                    : r.status === filter);
            const name = `${r.fileName ?? ''} ${r.title ?? ''} ${r.mapName ?? ''}`.toLowerCase();
            return statusOk && (!q || name.includes(q));
        });
    }, [replays, filter, query]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const current = Math.min(page, totalPages);
    const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

    const setFilter = (f: Filter) => {
        const next = new URLSearchParams(params.toString());
        if (f === 'all') next.delete('status');
        else next.set('status', f);
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        setPage(1);
    };

    const reprocess = async (r: Replay) => {
        setBusy((b) => ({ ...b, [r.id]: true }));
        try {
            const res = await fetch(`/api/replays/${r.id}/reprocess`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ballchasingId: r.ballchasingId })
            });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                throw new Error(body.error || 'Failed to reprocess replay');
            }
            await mutate(
                (prev) => prev?.map((x) => (x.id === r.id ? { ...x, status: 'processing' } : x)),
                { revalidate: true }
            );
            toast.success('Reprocessing started', { description: r.fileName ?? undefined });
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to reprocess replay');
        } finally {
            setBusy((b) => ({ ...b, [r.id]: false }));
        }
    };

    const label = (f: Filter, text: string) => (
        <>
            {text}
            <span className="text-subtle tabular text-xs">{counts[f]}</span>
        </>
    );

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <Segmented<Filter>
                    size="sm"
                    value={filter}
                    onChange={setFilter}
                    className="max-w-full overflow-x-auto"
                    options={[
                        { value: 'all', label: label('all', 'All') },
                        { value: 'completed', label: label('completed', 'Completed') },
                        { value: 'processing', label: label('processing', 'Processing') },
                        { value: 'failed', label: label('failed', 'Failed') }
                    ]}
                />
                <div className="flex items-center gap-2">
                    <Input
                        icon={<Search />}
                        placeholder="Search file, map…"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setPage(1);
                        }}
                        className="w-full lg:w-64"
                    />
                    <Button variant="secondary" size="icon" onClick={() => mutate()} aria-label="Refresh">
                        <RefreshCw className={isLoading ? 'animate-spin' : ''} />
                    </Button>
                </div>
            </div>

            <Card className="overflow-hidden">
                {error ? (
                    <EmptyState icon={<AlertTriangle />} title="Couldn't load replays" description={error.message} />
                ) : !data ? (
                    <div className="divide-border divide-y">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="flex items-center gap-4 px-5 py-4">
                                <Skeleton className="h-5 w-24 rounded-full" />
                                <Skeleton className="h-4 flex-1" />
                                <Skeleton className="h-4 w-32" />
                            </div>
                        ))}
                    </div>
                ) : rows.length === 0 ? (
                    <EmptyState
                        icon={<FileX />}
                        title={replays.length === 0 ? 'No replays yet' : 'Nothing here'}
                        description={
                            replays.length === 0
                                ? 'Drop some .replay files above to get started.'
                                : 'No replays match this filter.'
                        }
                    />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-border text-subtle border-b text-[11px] tracking-wider uppercase">
                                    <th className="px-5 py-3 text-left font-medium">Status</th>
                                    <th className="px-3 py-3 text-left font-medium">Replay</th>
                                    <th className="hidden px-3 py-3 text-left font-medium md:table-cell">Uploaded</th>
                                    <th className="px-5 py-3 text-right font-medium">
                                        <span className="sr-only">Actions</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-border divide-y">
                                {rows.map((r) => (
                                    <tr key={r.id} className="hover:bg-surface-2/50 transition-colors">
                                        <td className="px-5 py-3 whitespace-nowrap">
                                            <StatusBadge status={r.status} />
                                        </td>
                                        <td className="max-w-0 px-3 py-3">
                                            <p className="text-foreground truncate font-medium" title={r.fileName ?? ''}>
                                                {r.fileName || r.ballchasingId}
                                            </p>
                                            {(r.mapName || r.teamSize) && (
                                                <p className="text-muted truncate text-xs">
                                                    {[r.mapName, r.teamSize ? `${r.teamSize}v${r.teamSize}` : null]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </p>
                                            )}
                                        </td>
                                        <td className="text-muted tabular hidden px-3 py-3 text-xs whitespace-nowrap md:table-cell">
                                            {fmtSmartDate(r.uploadedAt)}
                                        </td>
                                        <td className="px-5 py-3">
                                            <div className="flex items-center justify-end gap-1">
                                                {(r.status === 'completed' || r.status === 'failed') && (
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => reprocess(r)}
                                                        disabled={busy[r.id]}
                                                        title="Fetch fresh stats from Ballchasing"
                                                    >
                                                        <RefreshCw className={busy[r.id] ? 'animate-spin' : ''} />
                                                        <span className="hidden sm:inline">Reprocess</span>
                                                    </Button>
                                                )}
                                                {r.status === 'completed' && (
                                                    <Link
                                                        href={`/games/${r.id}`}
                                                        className="text-foreground hover:bg-surface-2 inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-medium"
                                                    >
                                                        Game
                                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                                    </Link>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {data && filtered.length > PAGE_SIZE && (
                    <div className="border-border flex items-center justify-between border-t px-5 py-3">
                        <p className="text-muted tabular text-xs">
                            {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, filtered.length)} of{' '}
                            {filtered.length}
                        </p>
                        <div className="flex items-center gap-1">
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setPage(current - 1)}
                                disabled={current === 1}
                                aria-label="Previous page"
                            >
                                <ChevronLeft />
                            </Button>
                            <span className="text-muted tabular px-2 text-xs">
                                {current} / {totalPages}
                            </span>
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setPage(current + 1)}
                                disabled={current === totalPages}
                                aria-label="Next page"
                            >
                                <ChevronRight />
                            </Button>
                        </div>
                    </div>
                )}
            </Card>
        </div>
    );
}
