import { Overview } from '@/components/overview/Overview';
import { safeTimeZone } from '@/lib/leaderQueries';
import { parseMode } from '@/lib/modes';

export const dynamic = 'force-dynamic';

export default async function Home({
    searchParams
}: {
    searchParams: Promise<{ mode?: string; tz?: string }>;
}): Promise<React.ReactElement> {
    const sp = await searchParams;
    const tzParam = typeof sp.tz === 'string' ? sp.tz : null;
    return <Overview mode={parseMode(sp.mode)} tz={safeTimeZone(tzParam ?? undefined)} tzParam={tzParam} sp={sp} />;
}
