import { NextRequest, NextResponse } from 'next/server';
import { refreshSteamAvatars } from '@/lib/avatars';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** POST ?all=1 re-checks every Steam player; otherwise only those without a picture. */
export async function POST(req: NextRequest): Promise<NextResponse> {
    try {
        const all = req.nextUrl.searchParams.get('all') === '1';
        return NextResponse.json(await refreshSteamAvatars({ all }));
    } catch (error) {
        console.error('Failed to refresh Steam avatars:', error);
        return NextResponse.json({ error: 'Failed to refresh Steam avatars' }, { status: 500 });
    }
}
