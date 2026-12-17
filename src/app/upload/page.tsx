'use client';

import { useUploads } from '@/components/upload/UploadProvider';
import { KeyForm, SkippedSummary, UploadRow } from '@/components/upload/UploadTray';
import { Panel, Section } from '@/components/ui/primitives';
import { ReparseJob } from '@/components/upload/ReparseJob';
import { TuneupJob } from '@/components/upload/TuneupJob';
import { MIN_YEAR } from '@/lib/replayHeader';

export default function UploadPage(): React.ReactElement {
    const { openPicker, items, uploadKey, setUploadKey, counts } = useUploads();

    return (
        <div className="grid grid-cols-1 gap-10 pt-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-8">
                <header className="flex flex-col gap-3">
                    <h1 className="text-[40px] leading-tight font-bold tracking-tight">
                        Upload replays
                    </h1>
                    <p className="text-fg-2 max-w-xl text-[15px]">
                        Drag your Demos folder anywhere on the site. Each replay&apos;s header is
                        read on your machine; only private matches are sent, analyzed frame by
                        frame, and stored. Ranked, casual and duplicates are skipped.
                    </p>
                </header>

                {!uploadKey ? (
                    <Panel className="p-5">
                        <p className="label mb-3">Locked · enter the upload password</p>
                        <KeyForm />
                    </Panel>
                ) : (
                    <button
                        onClick={openPicker}
                        className="group border-line-2 bg-ink-1 hover:border-signal relative flex h-64 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-dashed transition-colors"
                    >
                        <span className="text-fg-2 group-hover:text-fg text-[22px] font-semibold transition-colors">
                            Drop or choose replays
                        </span>
                        <span className="text-fg-3 text-[13px]">
                            .replay files or whole folders · private {MIN_YEAR}+ matches only
                        </span>
                    </button>
                )}

                {uploadKey && (
                    <Panel className="p-5">
                        <p className="label mb-3">Re-parse</p>
                        <ReparseJob />
                    </Panel>
                )}

                {uploadKey && (
                    <Panel className="p-5">
                        <p className="label mb-3">Rating tune-up</p>
                        <TuneupJob />
                    </Panel>
                )}

                {uploadKey && (
                    <button
                        onClick={() => setUploadKey(null)}
                        className="label hover:!text-fg self-start"
                    >
                        Lock uploads on this device
                    </button>
                )}

                {items.length > 0 && (
                    <Section
                        title="This session"
                        aside={
                            <span className="label">
                                {counts.done}/{counts.total}
                            </span>
                        }
                    >
                        <Panel>
                            {items
                                .filter((it) => it.status !== 'skipped')
                                .map((it) => (
                                    <UploadRow key={it.id} item={it} />
                                ))}
                            <SkippedSummary items={items} />
                        </Panel>
                    </Section>
                )}
            </div>

            <aside className="flex flex-col gap-4 lg:pt-24">
                <Panel className="p-5">
                    <p className="label mb-2">Where replays live</p>
                    <code className="bg-ink-0 text-fg-2 block rounded-lg px-3 py-2 font-mono text-[12px] break-all">
                        Documents\My Games\Rocket League\TAGame\Demos
                    </code>
                    <p className="text-fg-3 mt-3 text-[13px]">
                        Rocket League only writes a replay when you save it. With BakkesMod gone,
                        save before leaving the match (the save-replay key, Backspace by default) or
                        later from Profile → Match History (last 20 matches, 30 days).
                    </p>
                </Panel>
                <Panel className="p-5">
                    <p className="label mb-2">What gets extracted</p>
                    <ul className="text-fg-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
                        {[
                            'Goals, shots, saves, xG',
                            'Every touch & its location',
                            'Passes & one-timers',
                            '50/50s & kickoffs',
                            'Rotation (1st/2nd/3rd man)',
                            'Boost per pad',
                            'Heatmaps',
                            'Flicks, resets, dribbles',
                            'Bumps & demos',
                            'Positions at every goal'
                        ].map((x) => (
                            <li key={x} className="flex gap-2">
                                <span className="text-signal">•</span>
                                {x}
                            </li>
                        ))}
                    </ul>
                </Panel>
            </aside>
        </div>
    );
}
