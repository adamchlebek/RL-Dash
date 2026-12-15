'use client';

import { Suspense } from 'react';
import { PageHeader, SectionTitle, Skeleton } from '@/components/ui/misc';
import { ReplayDropzone } from '@/components/replays/ReplayDropzone';
import { ReplayList } from './components/ReplayList';

export default function ReplayPage(): React.ReactElement {
    return (
        <div className="space-y-10">
            <PageHeader
                eyebrow="Library"
                title="Replays"
                description="Upload private matches and they're sent to Ballchasing, processed, and folded into every stat on the site."
            />

            <ReplayDropzone />

            <section>
                <SectionTitle title="All replays" description="Everything that has been uploaded so far" />
                <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
                    <ReplayList />
                </Suspense>
            </section>
        </div>
    );
}
