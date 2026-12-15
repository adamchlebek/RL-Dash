'use client';

import { Suspense, useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Award, BarChart3, HeartHandshake, LayoutGrid, Map as MapIcon, Medal } from 'lucide-react';
import { PageHeader, Segmented } from '@/components/ui/misc';
import { useApi } from '@/lib/api';
import { Overview } from '@/components/dashboard/Overview';
import { Leaderboard } from '@/components/dashboard/Leaderboard';
import { Records } from '@/components/dashboard/Records';
import { Playstyle } from '@/components/dashboard/Playstyle';
import { ChemistryView, Leaders } from '@/components/dashboard/Insights';
import { WeekdayGrid } from '@/components/dashboard/Weekdays';
import type { PlayerRow } from '@/components/dashboard/types';

const TABS = ['overview', 'leaderboard', 'leaders', 'chemistry', 'records', 'playstyle'] as const;
type Tab = (typeof TABS)[number];

function Dashboard(): React.ReactElement {
    const params = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();
    const raw = params.get('tab');
    const tab: Tab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'overview';

    const setTab = useCallback(
        (t: Tab) => {
            const next = new URLSearchParams(params.toString());
            if (t === 'overview') next.delete('tab');
            else next.set('tab', t);
            // minGames only applies to the Leaders and Chemistry tabs.
            if (t !== 'leaders' && t !== 'chemistry') next.delete('minGames');
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        },
        [params, pathname, router]
    );

    const players = useApi<PlayerRow[]>('/api/stats/players');

    return (
        <div className="space-y-8">
            <PageHeader
                eyebrow="Private match stats"
                title="Dashboard"
                description="Every private match we've played, broken down. Drop replays anywhere to add more."
                actions={
                    <Segmented
                        value={tab}
                        onChange={setTab}
                        options={[
                            {
                                value: 'overview',
                                label: (
                                    <>
                                        <LayoutGrid /> Overview
                                    </>
                                )
                            },
                            {
                                value: 'leaderboard',
                                label: (
                                    <>
                                        <BarChart3 /> Leaderboard
                                    </>
                                )
                            },
                            {
                                value: 'leaders',
                                label: (
                                    <>
                                        <Medal /> Leaders
                                    </>
                                )
                            },
                            {
                                value: 'chemistry',
                                label: (
                                    <>
                                        <HeartHandshake /> Chemistry
                                    </>
                                )
                            },
                            {
                                value: 'records',
                                label: (
                                    <>
                                        <Award /> Records
                                    </>
                                )
                            },
                            {
                                value: 'playstyle',
                                label: (
                                    <>
                                        <MapIcon /> Playstyle
                                    </>
                                )
                            }
                        ]}
                        className="max-w-full overflow-x-auto"
                    />
                }
            />

            <div key={tab} className="animate-slide-up">
                {tab === 'overview' && <Overview />}
                {tab === 'leaderboard' && (
                    <Leaderboard players={players.data} isLoading={players.isLoading} />
                )}
                {tab === 'leaders' && (
                    <div className="space-y-8">
                        <Leaders />
                        <WeekdayGrid />
                    </div>
                )}
                {tab === 'chemistry' && <ChemistryView />}
                {tab === 'records' && <Records />}
                {tab === 'playstyle' && <Playstyle />}
            </div>
        </div>
    );
}

export default function Home(): React.ReactElement {
    return (
        <Suspense fallback={null}>
            <Dashboard />
        </Suspense>
    );
}
