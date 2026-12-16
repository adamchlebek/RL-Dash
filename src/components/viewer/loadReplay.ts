import type { RawReplayFramesData, ReplayLoadResult } from '@rlrml/player';
import { patchRawReplay } from './patchReplay';

export type LoadStage = 'download' | 'parse' | 'build' | 'assets';

export type LoadProgress = { stage: LoadStage; /** 0–1 within the stage */ fraction: number; detail?: string };

export class ReplayMissingError extends Error {}

/** Fetch the replay bytes, reporting download progress when the size is known. */
async function download(gameId: string, signal: AbortSignal, onProgress: (p: LoadProgress) => void): Promise<ArrayBuffer> {
    const res = await fetch(`/api/games/${gameId}/replay`, { signal });
    if (res.status === 404) throw new ReplayMissingError('No replay file is stored for this game.');
    if (!res.ok || !res.body) throw new Error(`Couldn't download the replay (${res.status}).`);

    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onProgress({
            stage: 'download',
            fraction: total ? received / total : 0,
            detail: `${(received / 1e6).toFixed(1)} MB`
        });
    }
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
        bytes.set(c, offset);
        offset += c.byteLength;
    }
    return bytes.buffer;
}

/** Run the WASM parser in a worker; resolves with the raw frame data. */
function parse(bytes: ArrayBuffer, signal: AbortSignal, onProgress: (p: LoadProgress) => void): Promise<RawReplayFramesData> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./replay.worker.ts', import.meta.url), { type: 'module' });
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
                | { type: 'progress'; progress: { progress?: number; processedFrames?: number; totalFrames?: number } }
                | { type: 'done'; json: ArrayBuffer }
                | { type: 'error'; error: string };
            if (msg.type === 'progress') {
                const p = msg.progress ?? {};
                const fraction = p.progress ?? (p.totalFrames ? (p.processedFrames ?? 0) / p.totalFrames : 0);
                onProgress({ stage: 'parse', fraction, detail: p.totalFrames ? `${p.totalFrames.toLocaleString()} frames` : undefined });
            } else if (msg.type === 'done') {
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

/** Download, parse and normalise a game's replay for @rlrml/player. */
export async function loadGameReplay(
    gameId: string,
    signal: AbortSignal,
    onProgress: (p: LoadProgress) => void
): Promise<ReplayLoadResult> {
    const bytes = await download(gameId, signal, onProgress);
    onProgress({ stage: 'parse', fraction: 0 });
    const raw = patchRawReplay(await parse(bytes, signal, onProgress));
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    onProgress({ stage: 'build', fraction: 0 });
    const { normalizeReplayDataAsync } = await import('@rlrml/player');
    const replay = await normalizeReplayDataAsync(raw, {
        progressReportMinDelta: 0.05,
        onProgress: (fraction) => onProgress({ stage: 'build', fraction })
    });
    return { raw, replay };
}
