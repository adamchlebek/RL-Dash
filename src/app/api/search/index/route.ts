import { NextResponse } from 'next/server';
import { buildSearchIndex } from '@/lib/search/buildIndex';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Everything the site search can find (players, stats, games, nights, sections, pages). */
export async function GET(): Promise<NextResponse> {
    return NextResponse.json({ docs: await buildSearchIndex() }, { headers: { 'Cache-Control': 'private, max-age=30' } });
}
