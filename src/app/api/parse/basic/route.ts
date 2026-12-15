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
        return NextResponse.json(parseReplayHeader(buffer));
    } catch (error) {
        console.error('Error parsing replay:', error);
        return NextResponse.json(
            { error: 'Failed to parse replay file', match_type: 'Unknown' },
            { status: 500 }
        );
    }
}
