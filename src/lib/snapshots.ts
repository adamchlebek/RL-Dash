import type { Prisma } from '@prisma/client';
import { after } from 'next/server';
import { prisma } from './prisma';
import { decodeFromCache, encodeForCache } from './cache';

/**
 * Expensive derived data (the group analysis, the search index) persisted in
 * `derived_snapshots`, keyed by the data fingerprint (analysis/index.ts).
 *
 *  - fingerprint matches: served straight from the row.
 *  - data moved since: the old row is served and a rebuild runs after the
 *    response (or right away when there's no request to defer to).
 *  - no row, or built by other code (a new deployment): built now.
 *
 * `rebuildSnapshots()` refreshes them after an ingest so nobody waits.
 */

/** Built by this code: a new deployment never serves a row shaped by older code. */
const CODE = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? 'local';

const building = new Map<string, Promise<unknown>>();

export const SNAPSHOT = { analysis: 'analysis', search: 'search_index' } as const;

/** The data fingerprint plus the code that built it. */
export async function fingerprint(): Promise<string> {
    const { dataFingerprint } = await import('./analysis');
    return `${await dataFingerprint()}|${CODE}`;
}

async function build<T>(key: string, fn: () => Promise<T>, fp: string): Promise<T> {
    const running = building.get(key);
    if (running) return running as Promise<T>;
    const p = (async () => {
        const value = await fn();
        const json = encodeForCache(value) as Prisma.InputJsonValue;
        await prisma.derivedSnapshot
            .upsert({ where: { key }, create: { key, fingerprint: fp, json }, update: { fingerprint: fp, json, builtAt: new Date() } })
            .catch((error) => console.error(`snapshot ${key}: store failed`, error));
        return value;
    })().finally(() => building.delete(key));
    building.set(key, p);
    return p;
}

export async function snapshot<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const [fp, row] = await Promise.all([
        fingerprint(),
        prisma.derivedSnapshot.findUnique({ where: { key } }).catch(() => null)
    ]);
    if (row?.fingerprint === fp) return decodeFromCache(row.json) as T;
    // Same code, older data: serve it and rebuild in the background.
    if (row && row.fingerprint.endsWith(`|${CODE}`)) {
        const rebuild = () => build(key, fn, fp).catch((error) => console.error(`snapshot ${key}: rebuild failed`, error));
        try {
            after(rebuild);
        } catch {
            void rebuild();
        }
        return decodeFromCache(row.json) as T;
    }
    return build(key, fn, fp);
}

/** Rebuild every snapshot now (after an ingest / re-parse), so the next visitor doesn't wait. */
export async function rebuildSnapshots(): Promise<void> {
    const [{ computeAnalysis }, { buildSearchIndex }] = await Promise.all([import('./analysis'), import('./search/buildIndex')]);
    const fp = await fingerprint();
    const all: [string, () => Promise<unknown>][] = [
        [SNAPSHOT.analysis, computeAnalysis],
        [SNAPSHOT.search, buildSearchIndex]
    ];
    for (const [key, fn] of all) await build(key, fn, fp).catch((error) => console.error(`snapshot ${key}: rebuild failed`, error));
}
