import { NextRequest, NextResponse } from 'next/server';
import { parseReplayHeader } from '@/lib/replayHeader';

export async function POST(request: NextRequest): Promise<NextResponse> {
    try {
        const formData = await request.formData();
        const file = formData.get('file') as File;

        if (!file) {
            return NextResponse.json({ error: 'No file provided' }, { status: 400 });
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        // Headers contain 64-bit IDs (bigint), which JSON can't serialize natively.
        const body = JSON.stringify(parseReplayHeader(buffer), (_k, v) =>
            typeof v === 'bigint' ? v.toString() : v
        );
        return new NextResponse(body, { headers: { 'Content-Type': 'application/json' } });
    } catch (error) {
        console.error('Error parsing replay:', error);
        return NextResponse.json(
            { error: 'Failed to parse replay file', match_type: 'Unknown' },
            { status: 500 }
        );
    }
}
