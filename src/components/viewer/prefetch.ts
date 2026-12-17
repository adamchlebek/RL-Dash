import { FRAME_CODEC_VERSION } from './frameCodec';
import { VIEWER_ASSET_BASE } from './assets';

/**
 * Getting the 3D viewer's bytes moving early. Light on purpose (no three.js):
 * WatchPrefetch imports this on every page to start downloads when a watch
 * link is hovered, focused or touched.
 *
 * - Viewer data (src/lib/viewerData.ts) is fetched once per game and kept in
 *   memory, shared with the viewer, so an opened link picks up a download
 *   that's already running or done.
 * - Models are fetched into the HTTP cache (they're immutable) so the player's
 *   loaders, which only start once the data is ready and load cars one at a
 *   time, find them there.
 */

export const viewerDataUrl = (gameId: string) =>
    `/api/games/${gameId}/viewer?v=${FRAME_CODEC_VERSION}`;

export type Fetching = {
    /** Gzipped viewer data, or null when there is none (the viewer parses the replay instead). */
    bytes: Promise<Uint8Array | null>;
    received: number;
    total: number;
    listeners: Set<() => void>;
};

/** Recent fetches by game id, ~1 MB each. */
const fetches = new Map<string, Fetching>();
const KEEP = 4;

export const canInflate = () => typeof DecompressionStream !== 'undefined';

/** Read a response body, calling `onChunk` with the running byte count. */
export async function readBody(
    res: Response,
    onChunk: (received: number) => void
): Promise<Uint8Array> {
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onChunk(received);
    }
    if (chunks.length === 1) return chunks[0];
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
        bytes.set(c, offset);
        offset += c.byteLength;
    }
    return bytes;
}

/** The (shared) download of a game's viewer data. */
export function fetchViewerData(gameId: string): Fetching {
    const hit = fetches.get(gameId);
    if (hit) {
        fetches.delete(gameId);
        fetches.set(gameId, hit);
        return hit;
    }
    const entry: Fetching = {
        bytes: Promise.resolve(null),
        received: 0,
        total: 0,
        listeners: new Set()
    };
    entry.bytes = (async () => {
        const res = await fetch(viewerDataUrl(gameId));
        if (!res.ok || !res.body) {
            fetches.delete(gameId);
            return null;
        }
        entry.total =
            Number(res.headers.get('x-viewer-bytes') ?? res.headers.get('content-length')) || 0;
        return readBody(res, (n) => {
            entry.received = n;
            entry.listeners.forEach((l) => l());
        });
    })().catch(() => {
        fetches.delete(gameId);
        return null;
    });
    fetches.set(gameId, entry);
    while (fetches.size > KEEP) fetches.delete(fetches.keys().next().value!);
    return entry;
}

/** Drop a game's cached download (it turned out unusable). */
export function forgetViewerData(gameId: string): void {
    fetches.delete(gameId);
}

/** Every replay needs these: ball, wheels, Draco decoder, the (empty) stock stadium. */
const COMMON = [
    'models/stadium/stadium.glb',
    'models/ball/scene.gltf',
    'models/ball/scene.bin',
    'models/ball/textures/Mat.3_baseColor.webp',
    'models/wheels/Wheel_Boog.glb',
    'draco/draco_wasm_wrapper.js',
    'draco/draco_decoder.wasm'
];

/** The player's car model per body name (its carNameToModel; patchReplay names every car after one). */
const CAR_MODEL: Record<string, string> = {
    Octane: 'octane',
    'Octane ZSR': 'octane',
    Fennec: 'fennec',
    Dominus: 'dominus',
    'Dominus GT': 'dominus',
    Breakout: 'breakout',
    'Breakout Type-S': 'breakout',
    Merc: 'merc',
    Mantis: 'mantis',
    'X-Devil': 'x-devil',
    'X-Devil Mk2': 'x-devil'
};

const warmed = new Set<string>();

function warm(path: string): void {
    const url = new URL(path, new URL(VIEWER_ASSET_BASE, location.href)).href;
    if (warmed.has(url)) return;
    warmed.add(url);
    fetch(url)
        .then((r) => r.arrayBuffer())
        .catch(() => warmed.delete(url));
}

/** Start downloading the models a replay with these car bodies needs. Unknown names are skipped. */
export function preloadViewerAssets(cars: (string | null | undefined)[] = []): void {
    if (typeof window === 'undefined') return;
    COMMON.forEach(warm);
    for (const car of cars) {
        const model = car ? CAR_MODEL[car] : undefined;
        if (model) warm(`models/cars/${model}/${model}.glb`);
    }
}

/** Get a watch link's game ready to open: its viewer data and the common models. */
export function prefetchReplay(gameId: string): void {
    if (canInflate()) fetchViewerData(gameId);
    preloadViewerAssets();
}
