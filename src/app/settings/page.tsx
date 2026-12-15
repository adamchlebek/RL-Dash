'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, RadioTower, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { getEdgeConfig, setEdgeConfig } from '@/lib/edgeConfig';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { refreshAll } from '@/lib/api';

const MIN_INTERVAL = 5;
const MAX_INTERVAL = 1000;

function Row({
    title,
    description,
    children,
    className
}: {
    title: string;
    description: React.ReactNode;
    children: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <div className={cn('flex items-center justify-between gap-6 px-5 py-4', className)}>
            <div className="min-w-0">
                <p className="text-foreground text-sm font-medium">{title}</p>
                <p className="text-muted mt-0.5 text-xs">{description}</p>
            </div>
            <div className="shrink-0">{children}</div>
        </div>
    );
}

export default function SettingsPage(): React.ReactElement {
    const [loaded, setLoaded] = useState(false);
    const [polling, setPolling] = useState(true);
    const [privateCheck, setPrivateCheck] = useState(true);
    const [interval, setIntervalValue] = useState(30);
    const [intervalDraft, setIntervalDraft] = useState('30');
    const [saving, setSaving] = useState<string | null>(null);

    useEffect(() => {
        (async () => {
            const [p, c, i] = await Promise.all([
                getEdgeConfig<boolean>('polling_enabled'),
                getEdgeConfig<boolean>('check_private_matches'),
                getEdgeConfig<number>('polling_interval')
            ]);
            setPolling(typeof p?.value === 'boolean' ? p.value : true);
            setPrivateCheck(typeof c?.value === 'boolean' ? c.value : true);
            const iv = typeof i?.value === 'number' ? i.value : 30;
            setIntervalValue(iv);
            setIntervalDraft(String(iv));
            setLoaded(true);
        })().catch(() => {
            toast.error('Failed to load settings');
            setLoaded(true);
        });
    }, []);

    const toggle = async (
        key: string,
        next: boolean,
        set: (v: boolean) => void,
        label: string
    ): Promise<void> => {
        set(next);
        setSaving(key);
        try {
            await setEdgeConfig(key, { value: next });
            toast.success(`${label} ${next ? 'enabled' : 'disabled'}`);
        } catch {
            set(!next);
            toast.error('Failed to update settings');
        } finally {
            setSaving(null);
        }
    };

    const saveInterval = async (): Promise<void> => {
        const n = Number(intervalDraft);
        if (!Number.isInteger(n) || n < MIN_INTERVAL || n > MAX_INTERVAL) {
            toast.error(`Interval must be a whole number between ${MIN_INTERVAL} and ${MAX_INTERVAL}`);
            setIntervalDraft(String(interval));
            return;
        }
        if (n === interval) return;
        setSaving('polling_interval');
        try {
            await setEdgeConfig('polling_interval', { value: n });
            setIntervalValue(n);
            toast.success(`Polling every ${n}s`);
        } catch {
            setIntervalDraft(String(interval));
            toast.error('Failed to update interval');
        } finally {
            setSaving(null);
        }
    };

    const control = (node: React.ReactNode) =>
        loaded ? node : <Skeleton className="h-6 w-11 rounded-full" />;

    return (
        <div className="mx-auto max-w-3xl space-y-8">
            <PageHeader eyebrow="Configuration" title="Settings" description="Shared across everyone using this dashboard." />

            <Card className="overflow-hidden">
                <CardHeader
                    icon={<RadioTower />}
                    title="Replay processing"
                    description="How the app checks Ballchasing for finished replays"
                />
                <div className="divide-border mt-4 divide-y border-t border-border">
                    <Row title="Background polling" description="Automatically check processing replays while the app is open.">
                        {control(
                            <Switch
                                checked={polling}
                                disabled={saving === 'polling_enabled'}
                                onCheckedChange={(v) => toggle('polling_enabled', v, setPolling, 'Background polling')}
                            />
                        )}
                    </Row>
                    <Row
                        title="Polling interval"
                        description={`Seconds between checks (${MIN_INTERVAL}–${MAX_INTERVAL}).`}
                        className={cn(!polling && 'opacity-50')}
                    >
                        {loaded ? (
                            <div className="relative">
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={MIN_INTERVAL}
                                    max={MAX_INTERVAL}
                                    value={intervalDraft}
                                    disabled={saving === 'polling_interval'}
                                    onChange={(e) => setIntervalDraft(e.target.value)}
                                    onBlur={saveInterval}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                        if (e.key === 'Escape') {
                                            setIntervalDraft(String(interval));
                                            (e.target as HTMLInputElement).blur();
                                        }
                                    }}
                                    className="border-border bg-surface text-foreground focus:border-accent focus:ring-accent/20 tabular h-9 w-24 rounded-lg border pr-7 pl-3 text-sm outline-none focus:ring-4 disabled:opacity-50"
                                />
                                <span className="text-subtle pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs">s</span>
                            </div>
                        ) : (
                            <Skeleton className="h-9 w-24 rounded-lg" />
                        )}
                    </Row>
                </div>
            </Card>

            <Card className="overflow-hidden">
                <CardHeader icon={<ShieldCheck />} title="Uploads" description="Rules applied to every uploaded replay" />
                <div className="divide-border mt-4 divide-y border-t border-border">
                    <Row
                        title="Private matches only"
                        description="Skip replays from ranked, casual or tournament games so they don't pollute your stats."
                    >
                        {control(
                            <Switch
                                checked={privateCheck}
                                disabled={saving === 'check_private_matches'}
                                onCheckedChange={(v) =>
                                    toggle('check_private_matches', v, setPrivateCheck, 'Private match check')
                                }
                            />
                        )}
                    </Row>
                </div>
            </Card>

            <Card className="overflow-hidden">
                <CardHeader icon={<UserRound />} title="Players" description="Profile pictures come from Steam" />
                <div className="divide-border mt-4 divide-y border-t border-border">
                    <Row
                        title="Steam profile pictures"
                        description="New players get theirs automatically once their first game is processed. Refresh to pick up changed avatars."
                    >
                        <AvatarRefreshButton />
                    </Row>
                </div>
            </Card>

            <Card className="border-loss/30 overflow-hidden">
                <CardHeader icon={<Trash2 />} title="Danger zone" description="Irreversible actions" />
                <div className="mt-4 border-t border-border">
                    <Row title="Delete games" description="Remove games and their stats. Requires the delete password.">
                        <Link
                            href="/delete"
                            className="text-loss hover:bg-loss-soft inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors"
                        >
                            Manage
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                    </Row>
                </div>
            </Card>
        </div>
    );
}

function AvatarRefreshButton(): React.ReactElement {
    const [busy, setBusy] = useState(false);
    const run = async () => {
        setBusy(true);
        try {
            const res = await fetch('/api/players/avatars?all=1', { method: 'POST' });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || 'Refresh failed');
            await refreshAll();
            const missing = body.missing?.length
                ? ` · no picture for ${body.missing.join(', ')} (private profile?)`
                : '';
            toast.success(
                body.updated
                    ? `Updated ${body.updated} of ${body.checked} pictures${missing}`
                    : `All ${body.checked} pictures are current${missing}`
            );
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Refresh failed');
        } finally {
            setBusy(false);
        }
    };
    return (
        <Button size="sm" onClick={run} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {busy ? 'Refreshing…' : 'Refresh'}
        </Button>
    );
}
