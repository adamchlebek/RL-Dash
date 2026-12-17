'use server';

import { OverviewRest } from '@/components/overview/Overview';
import { safeTimeZone } from '@/lib/leaderQueries';
import { parseMode } from '@/lib/modes';

/**
 * The overview below the ranking, rendered on the server and sent as RSC only
 * (no HTML copy), right after the page hydrates. Keeps the first response small.
 */
export async function loadOverviewRest(mode: string, tz: string): Promise<React.ReactElement> {
    return <OverviewRest mode={parseMode(mode)} tz={safeTimeZone(tz)} />;
}
