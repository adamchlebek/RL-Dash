import { NextResponse } from 'next/server';
import { analyzeReplay, ReplayAnalysisError } from '@/lib/parser/analyze';
import { guidOf, ingestAnalysis } from '@/lib/ingest';
import { analysisKeyFor, putJsonGz, putObject, rawKeyFor } from '@/lib/storage';
import { parseReplayHeader, rejectReason } from '@/lib/replayHeader';
import { checkUploadKey } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { afterIngest } from '@/lib/admin';
import { after } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_BYTES = 50 * 1024 * 1024;

const fail = (status: number, error: string, code?: string) => NextResponse.json({ error, code }, { status });

/**
 * Upload one .replay: password → private-match check → dedupe → analyze in
 * WebAssembly → store original + analysis in R2 → write stats to Postgres.
 */
export async function POST(req: Request): Promise<NextResponse> {
    if (!checkUploadKey(req)) return fail(401, 'Wrong upload password', 'unauthorized');

    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return fail(400, 'No file attached');
    if (!file.name.toLowerCase().endsWith('.replay')) return fail(400, 'Not a .replay file');
    if (file.size === 0) return fail(400, 'File is empty');
    if (file.size > MAX_BYTES) return fail(413, 'Replay is over 50 MB');

    const bytes = new Uint8Array(await file.arrayBuffer());

    // Cheap checks on the header before spending CPU on the network stream.
    const header = parseReplayHeader(bytes);
    const reason = rejectReason(header);
    if (reason) return fail(422, reason, 'not_private');
    const headerId = String(header.properties?.Id ?? '').trim();
    if (headerId) {
        const known = await prisma.game.findUnique({ where: { guid: headerId }, select: { id: true } });
        if (known) return NextResponse.json({ status: 'duplicate', gameId: known.id });
    }

    let analysis, json;
    try {
        ({ analysis, json } = await analyzeReplay(bytes));
    } catch (error) {
        const message = error instanceof ReplayAnalysisError ? error.message : 'Could not analyze replay';
        console.error(`analyze ${file.name}:`, error);
        return fail(422, message, 'unparseable');
    }

    const guid = guidOf(analysis);
    const rawKey = rawKeyFor(guid);
    const analysisKey = analysisKeyFor(guid, analysis.version);
    try {
        await Promise.all([putObject(rawKey, bytes, 'application/octet-stream'), putJsonGz(analysisKey, json)]);
    } catch (error) {
        console.error('storage:', error);
        return fail(503, 'Could not store the replay, try again', 'storage');
    }

    try {
        const result = await ingestAnalysis({ analysis, fileName: file.name, rawKey, analysisKey, rawSize: bytes.length });
        // Steam pictures for anyone new, after the response is sent.
        if (result.status !== 'duplicate') after(() => afterIngest(result.gameId));
        return NextResponse.json(result, { status: result.status === 'created' ? 201 : 200 });
    } catch (error) {
        console.error(`ingest ${file.name}:`, error);
        return fail(500, 'Could not save the game', 'ingest');
    }
}
