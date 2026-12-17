import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { encodeFrameData, FRAME_CODEC_VERSION } from '@/components/viewer/frameCodec';
import { getObject, putObject, viewerKeyFor } from '@/lib/storage';

/**
 * Precomputed data for the 3D replay viewer.
 *
 * The viewer needs subtr-actor's frame data for a replay. Parsing it in the
 * browser costs a 7 MB WASM download plus ~20 MB of JSON; instead we run the
 * same parser (@rlrml/subtr-actor, same version as the browser) here, encode
 * the result with frameCodec.ts and store it gzipped in R2 next to the replay
 * (viewer/v<codec version>/<guid>.bin.gz, about 1 MB a game). The viewer
 * fetches it from /api/games/[id]/viewer and falls back to parsing the raw
 * replay itself when it's missing.
 *
 * Generated at upload (after the response), on first request if missing, and
 * in bulk with `npx tsx scripts/ingest.ts --viewer`.
 */

export const VIEWER_DATA_VERSION = FRAME_CODEC_VERSION;

type Parser = typeof import('@rlrml/subtr-actor');
let parser: Promise<Parser> | null = null;

function loadParser(): Promise<Parser> {
    parser ??= (async () => {
        const mod = await import('@rlrml/subtr-actor');
        const wasm = await fs.readFile(
            path.join(
                process.cwd(),
                'node_modules/@rlrml/subtr-actor/rl_replay_subtr_actor_bg.wasm'
            )
        );
        await mod.default({ module_or_path: wasm });
        return mod;
    })().catch((error) => {
        parser = null;
        throw error;
    });
    return parser;
}

/** Parse a .replay and encode its frame data for the viewer (gzipped). */
export async function buildViewerData(replay: Uint8Array): Promise<Uint8Array> {
    const { get_replay_frames_data_json_with_progress } = await loadParser();
    const json = get_replay_frames_data_json_with_progress(replay, () => {}, 1e9);
    const frames = JSON.parse(new TextDecoder().decode(json)) as unknown;
    return gzipSync(encodeFrameData(frames), { level: 9 });
}

/** The stored viewer data for a game, building and storing it first if needed. */
export async function ensureViewerData(
    guid: string,
    readReplay: () => Promise<Uint8Array | null>
): Promise<Uint8Array | null> {
    const key = viewerKeyFor(guid, VIEWER_DATA_VERSION);
    const stored = await getObject(key).catch(() => null);
    if (stored) return stored;
    const replay = await readReplay();
    if (!replay) return null;
    const bytes = await buildViewerData(replay);
    await putObject(key, bytes, 'application/gzip').catch((error) =>
        console.error('viewer data store:', error)
    );
    return bytes;
}

/** Build and store a game's viewer data (at ingest). Never throws. */
export async function storeViewerData(guid: string, replay: Uint8Array): Promise<boolean> {
    try {
        await putObject(
            viewerKeyFor(guid, VIEWER_DATA_VERSION),
            await buildViewerData(replay),
            'application/gzip'
        );
        return true;
    } catch (error) {
        console.error(`viewer data ${guid}:`, error);
        return false;
    }
}
