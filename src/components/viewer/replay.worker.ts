/**
 * Parses a .replay into frame data off the main thread.
 *
 * @rlrml/player has its own worker, but its published build expects a global
 * that doesn't exist outside its Vite demo, so we run the same WASM call here.
 */
import init, { get_replay_frames_data_json_with_progress } from '@rlrml/subtr-actor';
import { PARSER_WASM_URL } from './assets';

type Scope = { postMessage(message: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null };
const scope = self as unknown as Scope;

let ready: Promise<unknown> | null = null;

scope.onmessage = async (e: MessageEvent<{ bytes: ArrayBuffer }>) => {
    try {
        ready ??= init({ module_or_path: PARSER_WASM_URL });
        await ready;
        const out = get_replay_frames_data_json_with_progress(
            new Uint8Array(e.data.bytes),
            (progress: unknown) => scope.postMessage({ type: 'progress', progress }),
            250
        );
        const json = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
        scope.postMessage({ type: 'done', json }, [json]);
    } catch (error) {
        scope.postMessage({ type: 'error', error: error instanceof Error ? error.message : String(error) });
    }
};
