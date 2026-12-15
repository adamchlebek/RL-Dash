'use client';

import { useSyncExternalStore } from 'react';
import { fmtDate, fmtDateTime, fmtRelative, fmtSmartDate } from '@/lib/format';

const FORMATS = {
    date: fmtDate,
    datetime: fmtDateTime,
    smart: fmtSmartDate,
    relative: fmtRelative
} as const;

const subscribe = () => () => {};

/**
 * Renders a date formatted in the viewer's timezone. The server can't know
 * that timezone, so it renders a placeholder and the real text appears on
 * hydration; this avoids hydration mismatches (React #418).
 *
 * `format` is a name rather than a function so server components can use
 * this too (functions can't cross the server/client boundary).
 */
export function LocalTime({
    date,
    format,
    placeholder = ' '
}: {
    date: string | Date;
    format: keyof typeof FORMATS;
    placeholder?: string;
}): React.ReactElement {
    const isClient = useSyncExternalStore(
        subscribe,
        () => true,
        () => false
    );
    return (
        <time dateTime={new Date(date).toISOString()} suppressHydrationWarning>
            {isClient ? FORMATS[format](date) : placeholder}
        </time>
    );
}
