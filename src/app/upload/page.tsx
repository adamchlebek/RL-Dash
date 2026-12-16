'use client';

import { useUploads } from '@/components/upload/UploadProvider';
import { KeyForm, UploadRow } from '@/components/upload/UploadTray';
import { Panel, Section } from '@/components/ui/primitives';

export default function UploadPage(): React.ReactElement {
    const { openPicker, items, uploadKey, setUploadKey, counts } = useUploads();

    return (
        <div className="grid grid-cols-1 gap-10 pt-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-8">
                <header className="flex flex-col gap-3">
                    <h1 className="text-[40px] leading-tight font-bold tracking-tight">Upload replays</h1>
                    <p className="max-w-xl text-[15px] text-fg-2">
                        Drag your Demos folder anywhere on the site. Each replay&apos;s header is read on your machine; only
                        private matches are sent, analyzed frame by frame, and stored. Ranked, casual and duplicates are
                        skipped.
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
                        className="group relative flex h-64 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-dashed border-line-2 bg-ink-1 transition-colors hover:border-signal"
                    >
                        <span className="text-[22px] font-semibold text-fg-2 transition-colors group-hover:text-fg">Drop or choose replays</span>
                        <span className="text-[13px] text-fg-3">.replay files or whole folders · private 2026 matches only</span>
                    </button>
                )}

                {uploadKey && (
                    <button onClick={() => setUploadKey(null)} className="label self-start hover:!text-fg">
                        Lock uploads on this device
                    </button>
                )}

                {items.length > 0 && (
                    <Section title="This session" aside={<span className="label">{counts.done}/{counts.total}</span>}>
                        <Panel>
                            {items.map((it) => (
                                <UploadRow key={it.id} item={it} />
                            ))}
                        </Panel>
                    </Section>
                )}
            </div>

            <aside className="flex flex-col gap-4 lg:pt-24">
                <Panel className="p-5">
                    <p className="label mb-2">Where replays live</p>
                    <code className="block rounded-lg bg-ink-0 px-3 py-2 font-mono text-[12px] break-all text-fg-2">
                        Documents\My Games\Rocket League\TAGame\Demos
                    </code>
                    <p className="mt-3 text-[13px] text-fg-3">
                        Rocket League only writes a replay when you save it. With BakkesMod gone, save before leaving
                        the match (the save-replay key, Backspace by default) or later from Profile → Match History
                        (last 20 matches, 30 days).
                    </p>
                </Panel>
                <Panel className="p-5">
                    <p className="label mb-2">What gets extracted</p>
                    <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] text-fg-2">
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
