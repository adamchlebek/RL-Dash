import { format, formatDistanceToNowStrict, isToday, isYesterday } from 'date-fns';

export const pct = (num: number, den: number): number => (den > 0 ? (num / den) * 100 : 0);

export const fmtPct = (v: number, digits = 1): string => `${v.toFixed(digits)}%`;

export const fmtNum = (v: number | null | undefined, digits = 0): string =>
    v == null || Number.isNaN(v)
        ? '–'
        : v.toLocaleString(undefined, {
              minimumFractionDigits: digits,
              maximumFractionDigits: digits
          });

export const perGame = (total: number, games: number, digits = 2): string =>
    games > 0 ? (total / games).toFixed(digits) : (0).toFixed(digits);

export function fmtDate(d: string | Date): string {
    return format(new Date(d), 'MMM d, yyyy');
}

export function fmtDateTime(d: string | Date): string {
    return format(new Date(d), 'MMM d, yyyy · h:mm a');
}

/** "Today · 9:14 PM", "Yesterday · 8:02 PM", "Mar 3 · 7:40 PM" */
export function fmtSmartDate(d: string | Date): string {
    const date = new Date(d);
    const time = format(date, 'h:mm a');
    if (isToday(date)) return `Today · ${time}`;
    if (isYesterday(date)) return `Yesterday · ${time}`;
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return `${format(date, sameYear ? 'MMM d' : 'MMM d, yyyy')} · ${time}`;
}

export function fmtRelative(d: string | Date): string {
    return `${formatDistanceToNowStrict(new Date(d))} ago`;
}

export function fmtBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function parseScore(score: string): [number, number] {
    const [a, b] = score.split('-').map((n) => Number(n.trim()));
    return [a || 0, b || 0];
}

/** Stat records come back as "A & B & C" strings for team-vs-team cards. */
export function splitTeam(s: string | undefined): string[] {
    if (!s) return [];
    return s
        .split(' & ')
        .map((p) => p.trim())
        .filter(Boolean);
}

/** The viewer's IANA timezone (browser only; UTC during SSR). */
export function viewerTimeZone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
        return 'UTC';
    }
}

/** "1 game", "3 games" */
export function plural(n: number, word: string, pluralWord = `${word}s`): string {
    return `${n.toLocaleString()} ${n === 1 ? word : pluralWord}`;
}

/** 125.4 → "2:05" */
export function fmtClock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Unreal units (cm) per second → miles per hour. */
export const mph = (uu: number): number => uu * 0.0223694;

/** Unreal units (cm) → miles. */
export const miles = (uu: number): number => uu / 160_934.4;
