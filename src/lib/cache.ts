import { createHash } from 'node:crypto';
import { revalidateTag, unstable_cache } from 'next/cache';

/**
 * Cache-until-the-data-changes for the heavy page loaders.
 *
 * Every loader wrapped with `cached()` is stored in Next's data cache under
 * the `games` tag and served from there until `invalidateData()` revalidates
 * the tag (a game is uploaded, re-parsed or deleted, ratings are refitted,
 * avatars refreshed, …). Nothing expires on a timer.
 *
 * The data cache stores JSON, so results go through a small codec that keeps
 * Dates, Maps, Sets, BigInts and non-finite numbers intact: callers get back
 * exactly what the loader returned, cached or not.
 */

export const DATA_TAG = 'games';

/**
 * Part of every cache key: a new deployment (or, in dev, edited loader code)
 * never reads results shaped by older code.
 */
const BUILD = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_BUILD_ID ?? 'local';

type Tagged = { $t: 'd' | 'm' | 's' | 'b' | 'n' | 'u'; v?: unknown };

function encode(v: unknown): unknown {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : ({ $t: 'n', v: String(v) } satisfies Tagged);
    if (v === undefined) return { $t: 'u' } satisfies Tagged;
    if (typeof v === 'bigint') return { $t: 'b', v: v.toString() } satisfies Tagged;
    if (v instanceof Date) return { $t: 'd', v: v.getTime() } satisfies Tagged;
    if (v instanceof Map) return { $t: 'm', v: [...v].map(([k, x]) => [encode(k), encode(x)]) } satisfies Tagged;
    if (v instanceof Set) return { $t: 's', v: [...v].map(encode) } satisfies Tagged;
    if (Array.isArray(v)) return v.map(encode);
    if (typeof v === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = encode(x);
        return out;
    }
    return null;
}

function decode(v: unknown): unknown {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(decode);
    const t = (v as Tagged).$t;
    if (typeof t === 'string' && Object.keys(v).length <= 2) {
        const x = (v as Tagged).v;
        switch (t) {
            case 'd':
                return new Date(x as number);
            case 'm':
                return new Map((x as [unknown, unknown][]).map(([k, y]) => [decode(k), decode(y)]));
            case 's':
                return new Set((x as unknown[]).map(decode));
            case 'b':
                return BigInt(x as string);
            case 'n':
                return Number(x);
            case 'u':
                return undefined;
        }
    }
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = decode(x);
    return out;
}

export const encodeForCache = encode;
export const decodeFromCache = decode;

/** Data cache items over this are skipped by Vercel; warn so it can be split. */
const ITEM_LIMIT = 2 * 1024 * 1024;

/**
 * Wrap a loader in the data cache (tag `games`). `name` must be unique per
 * loader; arguments are part of the key, so they must be plain values.
 */
export function cached<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
    // Dev: the loader's own source is part of the key, so editing it misses the old entries.
    const code = BUILD === 'local' ? createHash('sha1').update(fn.toString()).digest('hex').slice(0, 10) : BUILD;
    const run = unstable_cache(
        async (...args: A) => {
            const out = encode(await fn(...args));
            if (process.env.NODE_ENV !== 'production') {
                const size = JSON.stringify(out).length;
                if (size > ITEM_LIMIT * 0.75) console.warn(`cache ${name}(${args.join(',')}): ${(size / 1e6).toFixed(2)} MB, close to the data cache item limit`);
            }
            return out;
        },
        [name, code],
        { tags: [DATA_TAG] }
    );
    return async (...args: A) => {
        try {
            return decode(await run(...args)) as R;
        } catch (error) {
            // Outside a Next request (scripts) there's no cache: just run it.
            if (error instanceof Error && /incrementalCache|static generation store|workStore/i.test(error.message)) return fn(...args);
            throw error;
        }
    };
}

/**
 * The data behind the pages changed: drop every cached loader result. Safe to
 * call anywhere (a no-op outside a Next request, e.g. in scripts/ingest.ts).
 */
export function invalidateData(reason?: string): void {
    try {
        revalidateTag(DATA_TAG);
        if (reason && process.env.NODE_ENV !== 'production') console.log(`cache: invalidated (${reason})`);
    } catch {
        // Not inside a request (CLI): the cron tick notices the fingerprint moved and invalidates then.
    }
}
