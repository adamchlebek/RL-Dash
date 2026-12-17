import { prisma } from './prisma';

/**
 * Short-lived named locks in app_settings, for work that must not overlap
 * (rating refits and weight retrains rewrite every stored rating). A lock
 * older than `staleMs` is from a crashed run and is taken over.
 */
export async function takeLock(key: string, staleMs = 3 * 60_000): Promise<boolean> {
    const now = Date.now();
    try {
        await prisma.appSetting.create({ data: { key, value: { at: now } } });
        return true;
    } catch {
        const row = await prisma.appSetting.findUnique({ where: { key } }).catch(() => null);
        if (!row) return takeLock(key, staleMs);
        const at = (row.value as { at?: number } | undefined)?.at ?? 0;
        if (now - at < staleMs) return false;
        // Stale: take it over only if nobody else did in the meantime.
        const res = await prisma.appSetting.updateMany({ where: { key, updatedAt: row.updatedAt }, data: { value: { at: now } } });
        return res.count === 1;
    }
}

export async function releaseLock(key: string): Promise<void> {
    await prisma.appSetting.deleteMany({ where: { key } }).catch(() => {});
}

/** Take `key`, retrying for up to `waitMs`. */
export async function waitForLock(key: string, { waitMs = 20_000, staleMs }: { waitMs?: number; staleMs?: number } = {}): Promise<boolean> {
    const until = Date.now() + waitMs;
    while (!(await takeLock(key, staleMs))) {
        if (Date.now() > until) return false;
        await new Promise((r) => setTimeout(r, 500));
    }
    return true;
}

/** Take `key` (retrying for up to `waitMs`), run `fn`, release. Throws LockBusyError when the lock stays busy. */
export async function withLock<T>(key: string, fn: () => Promise<T>, opts: { waitMs?: number; staleMs?: number } = {}): Promise<T> {
    if (!(await waitForLock(key, opts))) throw new LockBusyError(key);
    try {
        return await fn();
    } finally {
        await releaseLock(key);
    }
}

export class LockBusyError extends Error {
    constructor(key: string) {
        super(`${key} is held by another run`);
    }
}

/** The lock shared by everything that rewrites stored ratings (calibration refits, weight retrains). */
export const RATING_LOCK = 'rating_weights_lock';
