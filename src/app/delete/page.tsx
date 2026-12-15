'use client';

import { useMemo, useState } from 'react';
import { KeyRound, Search, Trash2, Trophy } from 'lucide-react';
import { useApi, refreshAll } from '@/lib/api';
import { fmtSmartDate, parseScore } from '@/lib/format';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, Input, PageHeader, Skeleton } from '@/components/ui/misc';
import { PlayerChip } from '@/components/game/MatchRow';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import type { GameHistoryResult } from '@/models/stats';

export default function DeletePage(): React.ReactElement {
    const { data, isLoading, mutate } = useApi<GameHistoryResult[]>('/api/stats/games');
    const [query, setQuery] = useState('');
    const [target, setTarget] = useState<GameHistoryResult | null>(null);
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [deleting, setDeleting] = useState(false);

    const games = useMemo(() => {
        const q = query.trim().toLowerCase();
        const all = data ?? [];
        if (!q) return all;
        return all.filter((g) =>
            [...g.winningTeam, ...g.losingTeam].some((p) => p.toLowerCase().includes(q))
        );
    }, [data, query]);

    const close = () => {
        setTarget(null);
        setPassword('');
        setError('');
    };

    const handleDelete = async (): Promise<void> => {
        if (!target) return;
        if (!password) {
            setError('Please enter a password');
            return;
        }
        setDeleting(true);
        try {
            const response = await fetch(`/api/game/${target.id}`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password })
            });
            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                throw new Error(body.error || 'Failed to delete game');
            }
            const id = target.id;
            await mutate((prev) => prev?.filter((g) => g.id !== id), { revalidate: false });
            close();
            void refreshAll();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to delete game');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Admin"
                title="Delete games"
                description="Permanently remove a game and its stats. Requires the delete password."
            />

            <Input
                icon={<Search />}
                placeholder="Filter by player name…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="max-w-md"
            />

            <Card className="overflow-hidden">
                {isLoading && !data ? (
                    <div className="divide-border divide-y">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="flex items-center gap-4 px-5 py-4">
                                <Skeleton className="h-4 w-32" />
                                <Skeleton className="h-5 flex-1" />
                                <Skeleton className="h-8 w-20" />
                            </div>
                        ))}
                    </div>
                ) : games.length === 0 ? (
                    <EmptyState icon={<Trophy />} title="No games found" />
                ) : (
                    <div className="divide-border divide-y">
                        {games.map((g) => {
                            const [a, b] = parseScore(g.score);
                            return (
                                <div
                                    key={g.id}
                                    className="hover:bg-surface-2/60 flex flex-col gap-3 px-5 py-3.5 transition-colors sm:flex-row sm:items-center sm:gap-4"
                                >
                                    <span className="text-muted tabular w-40 shrink-0 text-xs">
                                        {fmtSmartDate(g.date)}
                                    </span>
                                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                                        {g.winningTeam.map((p) => (
                                            <PlayerChip key={p} name={p} tone="win" />
                                        ))}
                                        <span className="tabular mx-1.5 font-mono text-sm font-semibold">
                                            {Math.max(a, b)}–{Math.min(a, b)}
                                        </span>
                                        {g.losingTeam.map((p) => (
                                            <PlayerChip key={p} name={p} tone="loss" />
                                        ))}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        className="hover:text-loss self-start sm:self-auto"
                                        onClick={() => setTarget(g)}
                                    >
                                        <Trash2 /> Delete
                                    </Button>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Card>

            <Dialog open={target !== null} onOpenChange={(o) => !o && close()}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Delete this game?</DialogTitle>
                        <DialogDescription>
                            {target && (
                                <>
                                    {target.winningTeam.join(', ')} vs {target.losingTeam.join(', ')} ·{' '}
                                    {fmtSmartDate(target.date)}. This can&apos;t be undone.
                                </>
                            )}
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        className="space-y-3"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void handleDelete();
                        }}
                    >
                        <Input
                            type="password"
                            icon={<KeyRound />}
                            value={password}
                            autoFocus
                            onChange={(e) => {
                                setPassword(e.target.value);
                                setError('');
                            }}
                            placeholder="Delete password"
                        />
                        {error && (
                            <p className="bg-loss-soft text-loss rounded-lg px-3 py-2 text-sm">{error}</p>
                        )}
                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={close}>Cancel</Button>
                            <Button type="submit" variant="danger" disabled={deleting}>
                                <Trash2 /> {deleting ? 'Deleting…' : 'Delete game'}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
