import { buildSearchIndex } from '@/lib/search/buildIndex';
import { dataJson } from '@/lib/etag';
import { snapshot, SNAPSHOT } from '@/lib/snapshots';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Everything the site search can find (players, stats, games, nights, sections,
 * pages), from its stored snapshot. Revalidated on every use (ETag = the data
 * fingerprint), so a new upload shows up right away and an unchanged index is
 * a 304.
 */
export async function GET(req: Request): Promise<Response> {
    return dataJson(req, async () => ({ docs: await snapshot(SNAPSHOT.search, buildSearchIndex) }));
}
