'use client';

import { useState } from 'react';
import { FolderOpen, UploadCloud } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { useUploads } from '@/components/upload/UploadProvider';
import { UploadRow } from '@/components/upload/UploadTray';

export function ReplayDropzone(): React.ReactElement {
    const { openPicker, items, counts, clearFinished, retryFailed } = useUploads();
    const [over, setOver] = useState(false);

    return (
        <div className="space-y-4">
            <button
                type="button"
                onClick={openPicker}
                // The window-level GlobalDropZone handles the actual drop (incl. folders);
                // this only drives the hover state so the zone reacts under the cursor.
                onDragEnter={() => setOver(true)}
                onDragLeave={() => setOver(false)}
                onDrop={() => setOver(false)}
                className={cn(
                    'group relative flex w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed px-6 py-14 text-center transition-all',
                    over
                        ? 'border-accent bg-accent-soft scale-[1.005]'
                        : 'border-border-strong bg-surface hover:border-accent/60 hover:bg-surface-2/50'
                )}
            >
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(30rem_12rem_at_20%_0%,var(--blue-soft),transparent_70%),radial-gradient(30rem_12rem_at_80%_100%,var(--orange-soft),transparent_70%)] opacity-70" />
                <div className="pointer-events-none relative">
                    <div className="bg-accent-soft text-accent mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl transition-transform group-hover:-translate-y-1">
                        <UploadCloud className="h-7 w-7" />
                    </div>
                    <p className="text-foreground text-lg font-semibold tracking-tight">
                        Drop replays anywhere, or click to browse
                    </p>
                    <p className="text-muted mx-auto mt-2 max-w-md text-sm">
                        Drag in as many <span className="text-foreground font-medium">.replay</span> files as
                        you like, or a whole folder. Uploads keep going while you browse the rest of the app.
                    </p>
                    <p className="text-subtle mt-4 inline-flex items-center gap-1.5 text-xs">
                        <FolderOpen className="h-3.5 w-3.5" />
                        Documents/My Games/Rocket League/TAGame/Demos
                    </p>
                </div>
            </button>

            {items.length > 0 && (
                <Card className="animate-slide-up overflow-hidden">
                    <CardHeader
                        title="This session"
                        description={`${counts.done} of ${counts.total} finished`}
                        action={
                            <div className="flex items-center gap-1">
                                {counts.error > 0 && (
                                    <button
                                        onClick={retryFailed}
                                        className="text-foreground hover:bg-surface-2 cursor-pointer rounded-md px-2 py-1 text-xs font-medium"
                                    >
                                        Retry failed
                                    </button>
                                )}
                                {counts.done > 0 && (
                                    <button
                                        onClick={clearFinished}
                                        className="text-muted hover:text-foreground hover:bg-surface-2 cursor-pointer rounded-md px-2 py-1 text-xs font-medium"
                                    >
                                        Clear finished
                                    </button>
                                )}
                            </div>
                        }
                    />
                    <div className="divide-border border-border scrollbar-thin mt-4 max-h-96 divide-y overflow-y-auto border-t">
                        {items.map((item) => (
                            <UploadRow key={item.id} item={item} />
                        ))}
                    </div>
                </Card>
            )}
        </div>
    );
}
