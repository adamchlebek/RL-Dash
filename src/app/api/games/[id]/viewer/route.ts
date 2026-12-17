import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/prisma';
import { getObject } from '@/lib/storage';
import { ensureViewerData, VIEWER_DATA_VERSION } from '@/lib/viewerData';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * The 3D viewer's precomputed frame data for a game (see src/lib/viewerData.ts),
 * built on first request when it isn't stored yet. Stored gzipped and sent
 * as-is; the viewer inflates it.
 *
 * The client asks for `?v=<codec version>`; a different version is a 404 so an
 * old client falls back to parsing the replay. The bytes for a version never
 * change, so the response is immutable in browsers and on the CDN.
 */
export async function GET(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
    const { id } = await params;
    const v = new URL(req.url).searchParams.get('v');
    if (v != null && v !== String(VIEWER_DATA_VERSION))
        return new Response('Unknown viewer data version', { status: 404 });

    const game = await prisma.game.findUnique({
        where: { id },
        select: { rawKey: true, guid: true }
    });
    if (!game?.rawKey) return new Response('Replay not found', { status: 404 });
    const rawKey = game.rawKey;

    let bytes: Uint8Array | null;
    try {
        bytes = await ensureViewerData(
            game.guid,
            async () => (await getObject(rawKey)) ?? (await readLocalCopy(rawKey))
        );
    } catch (error) {
        console.error(`viewer data ${id}:`, error);
        return new Response('Could not prepare the replay', { status: 500 });
    }
    if (!bytes) return new Response('Replay not found', { status: 404 });

    return new Response(bytes as BodyInit, {
        headers: {
            // Gzip as stored, inflated by the client (DecompressionStream): a `content-encoding`
            // header doesn't survive every hop, and this way the CDN never recompresses it.
            'content-type': 'application/gzip',
            'content-length': String(bytes.byteLength),
            // For the progress bar, where content-length gets dropped (dev, chunked responses).
            'x-viewer-bytes': String(bytes.byteLength),
            'cache-control': 'public, max-age=31536000, s-maxage=31536000, immutable'
        }
    });
}

/** Dev only: games seeded locally keep their replay in `.storage/` even when R2 is configured. */
async function readLocalCopy(key: string): Promise<Uint8Array | null> {
    if (process.env.VERCEL) return null;
    try {
        return new Uint8Array(await fs.readFile(path.join(process.cwd(), '.storage', key)));
    } catch {
        return null;
    }
}
