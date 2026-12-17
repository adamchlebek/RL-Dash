import type { RawReplayFramesData, ReplayLoadResult } from '@rlrml/player';
import { patchRawReplay } from './patchReplay';
import { decodeFrameData } from './frameCodec';
import {
    canInflate,
    fetchViewerData,
    forgetViewerData,
    preloadViewerAssets,
    readBody
} from './prefetch';

export type LoadStage = 'download' | 'parse' | 'build' | 'assets';

export type LoadProgress = {
    stage: LoadStage;
    /** 0–1 within the stage */ fraction: number;
    detail?: string;
};

export class ReplayMissingError extends Error {}

/** Timeline marks for the load pipeline (`rlv:*` in the Performance panel; read by perf tests). */
export function mark(name: string): void {
    try {
        performance.mark(`rlv:${name}`);
    } catch {
        // Marks are diagnostics only.
    }
}

const aborted = () => new DOMException('Aborted', 'AbortError');

const downloadProgress = (received: number, total: number): LoadProgress => ({
    stage: 'download',
    fraction: total ? Math.min(1, received / total) : 0,
    detail: `${(received / 1e6).toFixed(1)} MB`
});

/** Fetch the replay bytes, reporting download progress when the size is known. */
async function download(
    gameId: string,
    signal: AbortSignal,
    onProgress: (p: LoadProgress) => void
): Promise<ArrayBuffer> {
    const res = await fetch(`/api/games/${gameId}/replay`, { signal });
    if (res.status === 404) throw new ReplayMissingError('No replay file is stored for this game.');
    if (!res.ok || !res.body) throw new Error(`Couldn't download the replay (${res.status}).`);
    const total = Number(res.headers.get('content-length')) || 0;
    const bytes = await readBody(res, (n) => onProgress(downloadProgress(n, total)));
    return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
}

async function inflate(gz: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Frame data from the precomputed viewer data (~1 MB instead of the replay, a
 * 7 MB parser and ~20 MB of JSON), or null to parse the replay instead.
 */
async function loadViewerData(
    gameId: string,
    signal: AbortSignal,
    onProgress: (p: LoadProgress) => void
): Promise<RawReplayFramesData | null> {
    if (!canInflate()) return null;
    const entry = fetchViewerData(gameId);
    const report = () => onProgress(downloadProgress(entry.received, entry.total));
    entry.listeners.add(report);
    let gz: Uint8Array | null;
    try {
        gz = await Promise.race([
            entry.bytes,
            new Promise<never>((_, reject) => {
                if (signal.aborted) reject(aborted());
                signal.addEventListener('abort', () => reject(aborted()), { once: true });
            })
        ]);
    } finally {
        entry.listeners.delete(report);
    }
    if (!gz) return null;
    mark('viewer-fetched');
    onProgress({ stage: 'parse', fraction: 0.3 });
    try {
        const raw = decodeFrameData<RawReplayFramesData>(await inflate(gz));
        if (signal.aborted) throw aborted();
        return raw;
    } catch (error) {
        if (signal.aborted) throw error;
        // Corrupt or unreadable: forget it and parse the replay instead.
        console.warn('viewer data unusable, parsing the replay:', error);
        forgetViewerData(gameId);
        return null;
    }
}

/** Run the WASM parser in a worker; resolves with the raw frame data. */
function parse(
    bytes: ArrayBuffer,
    signal: AbortSignal,
    onProgress: (p: LoadProgress) => void
): Promise<RawReplayFramesData> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./replay.worker.ts', import.meta.url), {
            type: 'module'
        });
        const stop = () => {
            worker.terminate();
            reject(new DOMException('Aborted', 'AbortError'));
        };
        signal.addEventListener('abort', stop, { once: true });
        const finish = () => {
            signal.removeEventListener('abort', stop);
            worker.terminate();
        };
        worker.onmessage = (e: MessageEvent) => {
            const msg = e.data as
                | {
                      type: 'progress';
                      progress: {
                          progress?: number;
                          processedFrames?: number;
                          totalFrames?: number;
                      };
                  }
                | { type: 'done'; json: ArrayBuffer; timing?: { init: number; parse: number } }
                | { type: 'error'; error: string };
            if (msg.type === 'progress') {
                const p = msg.progress ?? {};
                const fraction =
                    p.progress ?? (p.totalFrames ? (p.processedFrames ?? 0) / p.totalFrames : 0);
                onProgress({
                    stage: 'parse',
                    fraction,
                    detail: p.totalFrames ? `${p.totalFrames.toLocaleString()} frames` : undefined
                });
            } else if (msg.type === 'done') {
                mark('parse-end');
                (globalThis as { __rlvWorker?: unknown }).__rlvWorker = msg.timing;
                finish();
                try {
                    resolve(JSON.parse(new TextDecoder().decode(msg.json)) as RawReplayFramesData);
                } catch (err) {
                    reject(err);
                }
            } else {
                finish();
                reject(new Error(msg.error));
            }
        };
        worker.onerror = (e) => {
            finish();
            reject(new Error(e.message || 'The replay parser failed to start.'));
        };
        worker.postMessage({ bytes }, [bytes]);
    });
}

/**
 * The last game loaded, kept for a few minutes: opening another moment of the
 * same game (a game page's goal list, a montage's "full replay") skips the
 * download, decode and build. The player doesn't modify what it's given, so one
 * result can serve successive viewers (only one is ever open at a time).
 */
let recent: {
    gameId: string;
    result: ReplayLoadResult;
    timer: ReturnType<typeof setTimeout>;
} | null = null;
const RECENT_MS = 5 * 60_000;

function remember(gameId: string, result: ReplayLoadResult): void {
    if (recent) clearTimeout(recent.timer);
    recent = { gameId, result, timer: setTimeout(() => (recent = null), RECENT_MS) };
}

/**
 * Loads in flight, by game id. A load runs to the end even if its viewer goes
 * away (closing the modal only stops waiting for it), so it can be started
 * early by a prefetch and picked up by the viewer, or reused on reopening.
 */
const inflight = new Map<
    string,
    { result: Promise<ReplayLoadResult>; listeners: Set<(p: LoadProgress) => void> }
>();
const never = new AbortController().signal;

function startLoad(gameId: string) {
    const running = inflight.get(gameId);
    if (running) return running;
    const listeners = new Set<(p: LoadProgress) => void>();
    const onProgress = (p: LoadProgress) => listeners.forEach((l) => l(p));
    const result = (async (): Promise<ReplayLoadResult> => {
        // Start loading the player library alongside the data.
        const lib = import('@rlrml/player');
        let frames = await loadViewerData(gameId, never, onProgress);
        if (!frames) {
            const bytes = await download(gameId, never, onProgress);
            mark('download-end');
            onProgress({ stage: 'parse', fraction: 0 });
            frames = await parse(bytes, never, onProgress);
        }
        const raw = patchRawReplay(frames);
        mark('decode-end');
        // The exact car models, now that the replay says which (the roster's names were a guess).
        const meta = (
            raw as unknown as {
                meta?: {
                    team_zero?: { car_body_name?: string }[];
                    team_one?: { car_body_name?: string }[];
                };
            }
        ).meta;
        preloadViewerAssets(
            [...(meta?.team_zero ?? []), ...(meta?.team_one ?? [])].map((p) => p.car_body_name)
        );

        onProgress({ stage: 'build', fraction: 0 });
        const { normalizeReplayDataAsync } = await lib;
        const replay = await normalizeReplayDataAsync(raw, {
            progressReportMinDelta: 0.05,
            // Each yield is a setTimeout round trip; the default (16 ms) spends a good share of
            // a phone's build time waiting. 50 ms still keeps the progress bar moving.
            yieldEveryMs: 50,
            onProgress: (fraction) => onProgress({ stage: 'build', fraction })
        });
        mark('build-end');
        const loaded = { raw, replay };
        remember(gameId, loaded);
        return loaded;
    })().finally(() => inflight.delete(gameId));
    const entry = { result, listeners };
    inflight.set(gameId, entry);
    return entry;
}

/**
 * Download, decode and build a game's replay ahead of opening it (a tap or a
 * long hover on a watch link), so the viewer only has to pick it up.
 */
export function warmReplay(gameId: string): void {
    if (recent?.gameId === gameId) return;
    startLoad(gameId).result.catch(() => {});
}

/** Download, parse and normalise a game's replay for @rlrml/player. */
export async function loadGameReplay(
    gameId: string,
    signal: AbortSignal,
    onProgress: (p: LoadProgress) => void
): Promise<ReplayLoadResult> {
    mark('download-start');
    if (recent?.gameId === gameId) {
        const { result } = recent;
        remember(gameId, result);
        mark('decode-end');
        mark('build-end');
        return result;
    }
    const load = startLoad(gameId);
    load.listeners.add(onProgress);
    try {
        return await Promise.race([
            load.result,
            new Promise<never>((_, reject) => {
                if (signal.aborted) reject(aborted());
                signal.addEventListener('abort', () => reject(aborted()), { once: true });
            })
        ]);
    } finally {
        load.listeners.delete(onProgress);
    }
}
