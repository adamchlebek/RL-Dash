'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { useApi } from '@/lib/api';

const AVATAR_HUES = [210, 25, 265, 155, 340, 190, 45, 290];

function hueFor(name: string): number {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return AVATAR_HUES[h % AVATAR_HUES.length];
}

type KnownPlayer = { id: string; name: string; imageUrl: string | null };

/**
 * Looks up a player's Steam picture from /api/global-players (one shared,
 * cached request per page) when the caller didn't pass `src`.
 */
function useResolvedSrc(name: string, playerId?: string, src?: string | null): string | null {
    const { data } = useApi<KnownPlayer[]>(src ? null : '/api/global-players', {
        dedupingInterval: 60_000
    });
    if (src) return src;
    if (!Array.isArray(data)) return null;
    const hit =
        (playerId && data.find((p) => p.id === playerId)) ||
        data.find((p) => p.name === name) ||
        data.find((p) => p.name.toLowerCase() === name.toLowerCase());
    return hit?.imageUrl ?? null;
}

export function Avatar({
    name,
    src,
    playerId,
    size = 32,
    className
}: {
    name: string;
    src?: string | null;
    /** GlobalPlayer id; more precise than matching by name */
    playerId?: string;
    size?: number;
    className?: string;
}): React.ReactElement {
    const resolved = useResolvedSrc(name, playerId, src);
    const [failed, setFailed] = useState<string | null>(null);

    if (resolved && failed !== resolved) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={resolved}
                alt={name}
                width={size}
                height={size}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setFailed(resolved)}
                className={cn('bg-surface-2 shrink-0 rounded-full object-cover', className)}
                style={{ width: size, height: size }}
            />
        );
    }

    const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase())
        .join('');
    const hue = hueFor(name);
    return (
        <div
            aria-hidden
            className={cn('flex shrink-0 items-center justify-center rounded-full font-semibold', className)}
            style={{
                width: size,
                height: size,
                fontSize: Math.max(10, size * 0.38),
                background: `hsl(${hue} 80% 55% / 0.16)`,
                color: `hsl(${hue} 85% 60%)`
            }}
        >
            {initials || '?'}
        </div>
    );
}
