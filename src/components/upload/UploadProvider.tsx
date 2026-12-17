'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useReducer,
    useRef,
    useState
} from 'react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { headerLength, parseReplayHeader, rejectReason, type ReplayHeader } from '@/lib/replayHeader';
import { refreshAll } from '@/lib/api';

export type UploadStatus = 'queued' | 'uploading' | 'success' | 'duplicate' | 'skipped' | 'error';

export interface UploadItem {
    id: string;
    file: File;
    status: UploadStatus;
    progress: number; // 0..100, bytes sent
    error?: string;
    /** Our game id once analyzed (new or already known) */
    gameId?: string;
    addedAt: number;
    /** Automatic retries so far (rate limits, timeouts, network blips) */
    attempts?: number;
    /** When queued for a retry: don't start before this time (ms epoch) */
    retryAt?: number;
}

interface UploadContextValue {
    items: UploadItem[];
    counts: Record<UploadStatus, number> & { active: number; done: number; total: number };
    isBusy: boolean;
    trayOpen: boolean;
    setTrayOpen: (open: boolean) => void;
    addFiles: (files: File[] | FileList) => void;
    openPicker: () => void;
    retry: (id: string) => void;
    retryFailed: () => void;
    cancel: (id: string) => void;
    clearFinished: () => void;
    /** Upload password (kept in localStorage); uploads wait until it's set. */
    uploadKey: string | null;
    setUploadKey: (key: string | null) => void;
}

const UploadContext = createContext<UploadContextValue | null>(null);

const CONCURRENCY = 3;
const MAX_ATTEMPTS = 6;
/** Transient failures worth retrying automatically. */
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
/** Backoff: honour Retry-After, else 5s, 10s, 20s, 40s… plus jitter, capped at 2 min. */
const backoffMs = (attempt: number, retryAfter: number | null) =>
    Math.min(120_000, (retryAfter ?? 5 * 2 ** (attempt - 1)) * 1000) + Math.random() * 1500;
const MAX_BYTES = 50 * 1024 * 1024;
const FINISHED: UploadStatus[] = ['success', 'duplicate', 'skipped', 'error'];

const isReplay = (f: File) => f.name.toLowerCase().endsWith('.replay');
const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

interface UploadResult {
    ok: boolean;
    status: number;
    /** Seconds from the Retry-After header, if any */
    retryAfter: number | null;
    body: {
        gameId?: string;
        status?: 'created' | 'duplicate' | 'replaced';
        error?: string;
        code?: string;
    };
}

const KEY_STORAGE = 'rl-dash:upload-key';

function sendFile(
    file: File,
    key: string,
    onProgress: (pct: number) => void,
    xhrRef: (xhr: XMLHttpRequest) => void
): Promise<UploadResult> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef(xhr);
        xhr.open('POST', '/api/replays');
        xhr.responseType = 'json';
        xhr.setRequestHeader('x-upload-key', key);
        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) onProgress((e.loaded / e.total) * 100);
        };
        xhr.onload = () => {
            const body = (xhr.response ?? {}) as UploadResult['body'];
            const ra = Number(xhr.getResponseHeader('Retry-After'));
            resolve({
                ok: xhr.status >= 200 && xhr.status < 300,
                status: xhr.status,
                retryAfter: Number.isFinite(ra) && ra > 0 ? ra : null,
                body
            });
        };
        xhr.onerror = () => reject(new Error('Network error'));
        xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
        const fd = new FormData();
        fd.append('file', file);
        xhr.send(fd);
    });
}

/**
 * Reads just the replay header in the browser (a few KB) to check the match
 * type, so non-private replays are skipped without being uploaded at all.
 * The server repeats the check; this one only saves bandwidth and time.
 */
async function readHeader(file: File): Promise<ReplayHeader> {
    try {
        const prefix = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        const len = headerLength(prefix);
        if (len <= 8 || len > file.size) return { match_type: 'Unknown' };
        return parseReplayHeader(new Uint8Array(await file.slice(0, len).arrayBuffer()));
    } catch {
        return { match_type: 'Unknown' };
    }
}

export function UploadProvider({ children }: { children: React.ReactNode }): React.ReactElement {
    const [items, setItems] = useState<UploadItem[]>([]);
    const [trayOpen, setTrayOpen] = useState(false);
    const xhrs = useRef(new Map<string, XMLHttpRequest>());
    const started = useRef(new Set<string>());
    const inputRef = useRef<HTMLInputElement>(null);
    const batchHadSuccess = useRef(false);
    const router = useRouter();
    const [uploadKey, setKeyState] = useState<string | null>(null);
    useEffect(() => setKeyState(localStorage.getItem(KEY_STORAGE)), []);
    const keyRef = useRef<string | null>(null);
    keyRef.current = uploadKey;
    const setUploadKey = useCallback((key: string | null) => {
        if (key) localStorage.setItem(KEY_STORAGE, key);
        else localStorage.removeItem(KEY_STORAGE);
        keyRef.current = key;
        setKeyState(key);
    }, []);
    // Forces the scheduler to re-run after a slot frees up.
    const [tick, bump] = useReducer((x: number) => x + 1, 0);

    const patch = useCallback((id: string, p: Partial<UploadItem>) => {
        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...p } : it)));
    }, []);

    const run = useCallback(
        async (item: UploadItem) => {
            patch(item.id, { status: 'uploading', progress: 0, error: undefined });
            try {
                // Only private MIN_YEAR+ matches are kept: check the header locally first.
                const reason = rejectReason(await readHeader(item.file));
                if (reason) {
                    patch(item.id, { status: 'skipped', error: reason });
                    return;
                }
                const key = keyRef.current;
                if (!key) {
                    patch(item.id, { status: 'queued', progress: 0 });
                    return;
                }
                const res = await sendFile(
                    item.file,
                    key,
                    (progress) => patch(item.id, { progress }),
                    (xhr) => xhrs.current.set(item.id, xhr)
                );
                if (res.ok) {
                    batchHadSuccess.current = true;
                    patch(item.id, {
                        status: res.body.status === 'duplicate' ? 'duplicate' : 'success',
                        progress: 100,
                        gameId: res.body.gameId
                    });
                } else if (res.status === 401) {
                    setUploadKey(null);
                    patch(item.id, { status: 'queued', progress: 0, error: 'Wrong upload password' });
                    toast.error('Wrong upload password', { description: 'Enter it again to continue.' });
                } else if (res.body.code === 'not_private') {
                    patch(item.id, { status: 'skipped', error: res.body.error });
                } else if (RETRYABLE.has(res.status) && (item.attempts ?? 0) + 1 < MAX_ATTEMPTS) {
                    const attempts = (item.attempts ?? 0) + 1;
                    patch(item.id, {
                        status: 'queued',
                        progress: 0,
                        attempts,
                        retryAt: Date.now() + backoffMs(attempts, res.retryAfter),
                        error: res.body.error || `Server busy (${res.status})`
                    });
                } else {
                    patch(item.id, {
                        status: 'error',
                        error: res.body.error || `Upload failed (${res.status})`
                    });
                }
            } catch (err) {
                const cancelled = err instanceof DOMException && err.name === 'AbortError';
                if (!cancelled && (item.attempts ?? 0) + 1 < MAX_ATTEMPTS) {
                    const attempts = (item.attempts ?? 0) + 1;
                    patch(item.id, {
                        status: 'queued',
                        progress: 0,
                        attempts,
                        retryAt: Date.now() + backoffMs(attempts, null),
                        error: 'Connection problem'
                    });
                    return;
                }
                patch(item.id, {
                    status: 'error',
                    error: cancelled ? 'Cancelled' : err instanceof Error ? err.message : 'Upload failed'
                });
            } finally {
                xhrs.current.delete(item.id);
                started.current.delete(item.id);
                bump();
            }
        },
        [patch, setUploadKey]
    );

    // Scheduler: keep up to CONCURRENCY uploads in flight.
    useEffect(() => {
        if (!uploadKey) return;
        const now = Date.now();
        const slots = CONCURRENCY - started.current.size;
        if (slots > 0) {
            const next = items
                .filter(
                    (i) =>
                        i.status === 'queued' &&
                        !started.current.has(i.id) &&
                        (!i.retryAt || i.retryAt <= now)
                )
                .slice(0, slots);
            for (const item of next) {
                started.current.add(item.id);
                void run(item);
            }
        }
        // Wake up when the next delayed retry is due.
        const waits = items
            .filter((i) => i.status === 'queued' && i.retryAt && i.retryAt > now)
            .map((i) => i.retryAt! - now);
        if (waits.length === 0) return;
        const timer = setTimeout(bump, Math.min(...waits) + 50);
        return () => clearTimeout(timer);
        // `tick` re-runs the scheduler when a slot frees up or a retry comes due.
    }, [items, run, tick, uploadKey]);

    const counts = useMemo(() => {
        const c = {
            queued: 0,
            uploading: 0,
            success: 0,
            duplicate: 0,
            skipped: 0,
            error: 0,
            active: 0,
            done: 0,
            total: items.length
        };
        for (const i of items) c[i.status]++;
        c.active = c.queued + c.uploading;
        c.done = c.total - c.active;
        return c;
    }, [items]);

    const isBusy = counts.active > 0;

    // When a batch drains, refresh data everywhere and summarize just that batch.
    const wasBusy = useRef(false);
    const batchBaseline = useRef(new Set<string>());
    useEffect(() => {
        if (!wasBusy.current && isBusy) {
            batchBaseline.current = new Set(
                items.filter((i) => FINISHED.includes(i.status)).map((i) => i.id)
            );
        }
        if (wasBusy.current && !isBusy) {
            if (batchHadSuccess.current) {
                router.refresh();
                // Client-side data too: search index, rating breakdowns, … (all /api/ SWR keys).
                void refreshAll();
            }
            batchHadSuccess.current = false;
            const batch = items.filter((i) => !batchBaseline.current.has(i.id));
            const n = (s: UploadStatus) => batch.filter((i) => i.status === s).length;
            const parts: string[] = [];
            if (n('success')) parts.push(`${n('success')} analyzed`);
            if (n('duplicate')) parts.push(`${n('duplicate')} already known`);
            if (n('skipped')) parts.push(`${n('skipped')} skipped`);
            if (n('error')) parts.push(`${n('error')} failed`);
            const msg = parts.join(' · ') || 'Uploads finished';
            const uploaded = n('success') > 0;
            if (n('error')) toast.error(msg);
            else if (uploaded)
                toast.success(msg, { description: 'New games are live.' });
            else toast(msg, { description: n('skipped') ? 'Only private matches are uploaded.' : undefined });
        }
        wasBusy.current = isBusy;
    }, [isBusy, items, router]);

    // Don't let people close the tab mid-upload by accident.
    useEffect(() => {
        if (!isBusy) return;
        const handler = (e: BeforeUnloadEvent) => {
            e.preventDefault();
        };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [isBusy]);

    const itemsRef = useRef(items);
    itemsRef.current = items;

    const addFiles = useCallback((input: File[] | FileList) => {
        const files = Array.from(input);
        const replays = files.filter(isReplay);
        const ignored = files.length - replays.length;
        const tooBig = replays.filter((f) => f.size > MAX_BYTES);
        const ok = replays.filter((f) => f.size <= MAX_BYTES);

        // Skip files already queued, in flight, or uploaded this session.
        const live = new Set(
            itemsRef.current.filter((p) => p.status !== 'error').map((p) => fileKey(p.file))
        );
        const fresh: UploadItem[] = [];
        for (const f of ok) {
            const key = fileKey(f);
            if (live.has(key)) continue;
            live.add(key);
            fresh.push({
                id: `${key}:${Math.random().toString(36).slice(2, 8)}`,
                file: f,
                status: 'queued',
                progress: 0,
                addedAt: Date.now()
            });
        }

        if (fresh.length > 0) {
            const readded = new Set(fresh.map((f) => fileKey(f.file)));
            // Re-adding a failed file replaces its old entry.
            const next = [...fresh, ...itemsRef.current.filter((p) => !readded.has(fileKey(p.file)))];
            // Update the ref now so a second addFiles in the same tick sees these files.
            itemsRef.current = next;
            setItems((prev) => [...fresh, ...prev.filter((p) => !readded.has(fileKey(p.file)))]);
            setTrayOpen(true);
            toast(`Checking ${fresh.length} replay${fresh.length === 1 ? '' : 's'}`, {
                description: keyRef.current
                    ? 'Private matches get analyzed; everything else is skipped.'
                    : 'Enter the upload password in the tray to start.'
            });
        } else if (ok.length > 0) {
            toast('Those replays are already in the queue');
        }
        if (files.length > 0 && replays.length === 0) {
            toast.error('No .replay files found', {
                description: 'Replays live in Documents/My Games/Rocket League/TAGame/Demos'
            });
        } else if (ignored > 0) {
            toast.warning(
                `Ignored ${ignored} file${ignored === 1 ? '' : 's'} that ${ignored === 1 ? "isn't a" : "aren't"} .replay`
            );
        }
        if (tooBig.length > 0) {
            toast.error(`${tooBig.length} replay${tooBig.length === 1 ? ' is' : 's are'} over 50 MB`);
        }
    }, []);

    const retry = useCallback((id: string) => {
        setItems((prev) =>
            prev.map((it) =>
                it.id === id ? { ...it, status: 'queued', progress: 0, error: undefined, attempts: 0, retryAt: undefined } : it
            )
        );
    }, []);

    const retryFailed = useCallback(() => {
        setItems((prev) =>
            prev.map((it) =>
                it.status === 'error'
                    ? { ...it, status: 'queued', progress: 0, error: undefined, attempts: 0, retryAt: undefined }
                    : it
            )
        );
    }, []);

    const cancel = useCallback((id: string) => {
        const xhr = xhrs.current.get(id);
        if (xhr) {
            xhr.abort();
            return;
        }
        setItems((prev) => prev.filter((it) => it.id !== id));
    }, []);

    const clearFinished = useCallback(() => {
        setItems((prev) => prev.filter((it) => !FINISHED.includes(it.status)));
    }, []);

    const openPicker = useCallback(() => inputRef.current?.click(), []);

    const value = useMemo<UploadContextValue>(
        () => ({
            items,
            counts,
            isBusy,
            trayOpen,
            setTrayOpen,
            addFiles,
            openPicker,
            retry,
            retryFailed,
            cancel,
            clearFinished,
            uploadKey,
            setUploadKey
        }),
        [items, counts, isBusy, trayOpen, addFiles, openPicker, retry, retryFailed, cancel, clearFinished, uploadKey, setUploadKey]
    );

    return (
        <UploadContext.Provider value={value}>
            {children}
            <input
                ref={inputRef}
                type="file"
                multiple
                accept=".replay"
                className="hidden"
                onChange={(e) => {
                    if (e.target.files) addFiles(e.target.files);
                    e.target.value = '';
                }}
            />
        </UploadContext.Provider>
    );
}

export function useUploads(): UploadContextValue {
    const ctx = useContext(UploadContext);
    if (!ctx) throw new Error('useUploads must be used inside <UploadProvider>');
    return ctx;
}
