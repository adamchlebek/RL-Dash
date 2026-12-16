'use client';

import dynamic from 'next/dynamic';
import type { ComponentProps } from 'react';
import type { ReplayViewer } from './ReplayViewer';

const load = () => import('./ReplayViewer').then((m) => m.ReplayViewer);

// three.js and the player touch `window` on import, so the viewer only ever runs in the browser.
const Viewer = dynamic(load, {
    ssr: false,
    loading: () => (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="panel aspect-video max-h-[calc(100vh-15rem)] w-full" />
            <div className="panel hidden xl:block" />
        </div>
    )
});

// Same chunk; only the placeholder differs. Inside the modal it fills the sheet.
const ModalViewer = dynamic(load, { ssr: false, loading: () => <ViewerLoading /> });

export function WatchClient(props: ComponentProps<typeof ReplayViewer>): React.ReactElement {
    return props.variant === 'modal' ? <ModalViewer {...props} /> : <Viewer {...props} />;
}

/** Placeholder while the viewer's code (or the modal's data) loads. */
export function ViewerLoading({ label }: { label?: string | null }): React.ReactElement {
    return (
        <div className="bg-ink-0 flex h-full min-h-0 flex-col">
            <div className="flex min-h-0 flex-1 items-center justify-center">
                <div className="flex w-64 flex-col items-center gap-3">
                    {label && (
                        <span className="text-fg truncate text-[15px] font-medium">{label}</span>
                    )}
                    <div className="bg-ink-3 relative h-[3px] w-full overflow-hidden rounded-full">
                        <div className="via-signal animate-scan absolute inset-0 bg-gradient-to-r from-transparent to-transparent" />
                    </div>
                    <span className="text-fg-3 text-[13px]">Opening the replay</span>
                </div>
            </div>
            <div className="border-line bg-ink-1 h-[72px] border-t" />
        </div>
    );
}
