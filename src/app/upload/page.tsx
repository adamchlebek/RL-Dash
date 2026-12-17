'use client';

import { ChevronDown, Lock, UploadCloud } from 'lucide-react';
import { useUploads } from '@/components/upload/UploadProvider';
import { KeyForm, SkippedSummary, UploadRow } from '@/components/upload/UploadTray';
import { ReparseJob } from '@/components/upload/ReparseJob';
import { TuneupJob } from '@/components/upload/TuneupJob';
import { MIN_YEAR } from '@/lib/replayHeader';

const DEMOS = 'Documents\\My Games\\Rocket League\\TAGame\\Demos';

/** A quiet expandable row under the drop zone (help and the occasional maintenance jobs). */
function More({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
    return (
        <details className="group border-line border-t">
            <summary className="text-fg-3 hover:text-fg flex cursor-pointer list-none items-center gap-2 py-3 text-[13px] font-medium [&::-webkit-details-marker]:hidden">
                {title}
                <ChevronDown className="ml-auto h-4 w-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="pb-4">{children}</div>
        </details>
    );
}

/** One page: a password, then a drop zone. Everything else is tucked away. */
export default function UploadPage(): React.ReactElement {
    const { openPicker, items, uploadKey, setUploadKey, counts } = useUploads();
    const shown = items.filter((it) => it.status !== 'skipped');

    if (!uploadKey) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center pt-4">
                <div className="panel flex w-full max-w-sm flex-col items-center gap-4 p-7 text-center">
                    <span className="bg-ink-3 text-fg-2 flex h-11 w-11 items-center justify-center rounded-full">
                        <Lock className="h-5 w-5" />
                    </span>
                    <div>
                        <h1 className="text-[22px] font-semibold tracking-tight">Upload replays</h1>
                        <p className="text-fg-3 mt-1 text-[13px]">Enter the upload password to continue.</p>
                    </div>
                    <KeyForm className="w-full" />
                </div>
            </div>
        );
    }

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 pt-4">
            <header className="flex items-end gap-3">
                <div>
                    <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Upload replays</h1>
                    <p className="text-fg-3 mt-1 text-[13px]">
                        Private {MIN_YEAR}+ matches only. Ranked, casual and duplicates are skipped automatically.
                    </p>
                </div>
                <button onClick={() => setUploadKey(null)} className="text-fg-3 hover:text-fg ml-auto shrink-0 text-[12.5px]">
                    Lock
                </button>
            </header>

            <button
                onClick={openPicker}
                className="group border-line-2 bg-ink-1 hover:border-signal flex h-64 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed transition-colors"
            >
                <UploadCloud className="text-fg-3 group-hover:text-signal h-9 w-9 transition-colors" />
                <span className="text-fg-2 group-hover:text-fg text-[20px] font-semibold transition-colors">Drop or choose replays</span>
                <span className="text-fg-3 px-4 text-center text-[13px]">.replay files or a whole folder · or drag them anywhere on the site</span>
            </button>

            {items.length > 0 && (
                <div className="panel overflow-hidden">
                    <div className="border-line text-fg-3 flex items-center border-b px-4 py-2.5 text-[12.5px]">
                        This session
                        <span className="num ml-auto">
                            {counts.done}/{counts.total}
                        </span>
                    </div>
                    {shown.map((it) => (
                        <UploadRow key={it.id} item={it} />
                    ))}
                    <SkippedSummary items={items} />
                </div>
            )}

            <div>
                <More title="Where are my replays?">
                    <code className="bg-ink-0 text-fg-2 block rounded-lg px-3 py-2 font-mono text-[12px] break-all">{DEMOS}</code>
                    <p className="text-fg-3 mt-2 text-[13px]">
                        Rocket League only saves a replay when you ask it to: press the save-replay key (Backspace by default) before leaving
                        the match, or save it later from Profile → Match History (last 20 matches, 30 days).
                    </p>
                </More>
                <More title="Maintenance">
                    <div className="flex flex-col gap-6">
                        <div>
                            <p className="text-fg-2 mb-2 text-[13px] font-medium">Re-parse every replay</p>
                            <ReparseJob />
                        </div>
                        <div>
                            <p className="text-fg-2 mb-2 text-[13px] font-medium">Tune up ratings (every few weeks)</p>
                            <TuneupJob />
                        </div>
                    </div>
                </More>
            </div>
        </div>
    );
}
