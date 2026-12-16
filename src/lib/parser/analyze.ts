import fs from 'node:fs/promises';
import path from 'node:path';
import type { Analysis } from './types';

/**
 * Runs parser/dist/rlparse.wasm (subtr-actor + boxcars, built from ./parser).
 * The module is compiled once per process; each replay gets a fresh instance so
 * its linear memory (~200–300 MB peak) is released when we're done.
 */
let compiled: Promise<WebAssembly.Module> | null = null;

function wasmModule(): Promise<WebAssembly.Module> {
    compiled ??= fs
        .readFile(path.join(process.cwd(), 'parser/dist/rlparse.wasm'))
        .then((bytes) => WebAssembly.compile(bytes));
    return compiled;
}

interface Exports {
    memory: WebAssembly.Memory;
    alloc(n: number): number;
    analyze_replay(ptr: number, len: number): number;
    out_ptr(): number;
    out_len(): number;
}

export class ReplayAnalysisError extends Error {}

export async function analyzeReplay(bytes: Uint8Array): Promise<{ analysis: Analysis; json: Uint8Array }> {
    const instance = await WebAssembly.instantiate(await wasmModule(), {});
    const e = instance.exports as unknown as Exports;
    const ptr = e.alloc(bytes.length);
    new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
    let code: number;
    try {
        code = e.analyze_replay(ptr, bytes.length);
    } catch (error) {
        // A Rust panic surfaces as a wasm trap ("unreachable").
        throw new ReplayAnalysisError(`Parser crashed: ${error instanceof Error ? error.message : error}`);
    }
    const json = new Uint8Array(e.memory.buffer, e.out_ptr(), e.out_len()).slice();
    const parsed = JSON.parse(new TextDecoder().decode(json));
    if (code !== 0) throw new ReplayAnalysisError(parsed?.error ?? 'Could not analyze replay');
    return { analysis: parsed as Analysis, json };
}
