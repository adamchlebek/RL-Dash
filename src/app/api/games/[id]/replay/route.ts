import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/prisma';
import { getObject } from '@/lib/storage';

export const runtime = 'nodejs';

/**
 * The original .replay file for a game, for the in-browser 3D viewer.
 * A stored replay never changes, so it is cached as immutable.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
    const { id } = await params;
    const game = await prisma.game.findUnique({ where: { id }, select: { rawKey: true, guid: true } });
    if (!game?.rawKey) return new Response('Replay not found', { status: 404 });

    const bytes = (await getObject(game.rawKey)) ?? (await readLocalCopy(game.rawKey));
    if (!bytes) return new Response('Replay not found', { status: 404 });

    return new Response(bytes as BodyInit, {
        headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(bytes.byteLength),
            'content-disposition': `inline; filename="${game.guid}.replay"`,
            'cache-control': 'public, max-age=31536000, immutable'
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
