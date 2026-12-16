'use client';

import dynamic from 'next/dynamic';
import type { ComponentProps } from 'react';
import type { ReplayViewer } from './ReplayViewer';

// three.js and the player touch `window` on import, so the viewer only ever runs in the browser.
const Viewer = dynamic(() => import('./ReplayViewer').then((m) => m.ReplayViewer), {
    ssr: false,
    loading: () => (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="panel aspect-video max-h-[calc(100vh-15rem)] w-full" />
            <div className="panel hidden xl:block" />
        </div>
    )
});

export function WatchClient(props: ComponentProps<typeof ReplayViewer>): React.ReactElement {
    return <Viewer {...props} />;
}
