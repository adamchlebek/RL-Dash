'use client';

import Link from 'next/link';
import {
    Bomb,
    Crosshair,
    Flame,
    Goal,
    Handshake,
    Shield,
    Snowflake,
    Star,
    Zap
} from 'lucide-react';
import type { CareerHigh } from '@/lib/insights';
import { Card } from '@/components/ui/card';
import { fmtDate } from '@/lib/format';

const ORDER: { label: string; icon: React.ReactNode }[] = [
    { label: 'Score', icon: <Star /> },
    { label: 'Goals', icon: <Goal /> },
    { label: 'Assists', icon: <Handshake /> },
    { label: 'Saves', icon: <Shield /> },
    { label: 'Shots', icon: <Crosshair /> },
    { label: 'Demos', icon: <Bomb /> },
    { label: 'Boost stolen', icon: <Zap /> }
];

function Tile({
    icon,
    label,
    value,
    sub,
    href
}: {
    icon: React.ReactNode;
    label: string;
    value: string;
    sub?: string;
    href?: string;
}): React.ReactElement {
    const body = (
        <>
            <div className="text-muted flex items-center gap-2 text-xs font-medium [&>svg]:h-3.5 [&>svg]:w-3.5">
                {icon}
                {label}
            </div>
            <p className="text-foreground tabular mt-2 text-2xl font-semibold tracking-tight">{value}</p>
            {sub && <p className="text-subtle mt-0.5 text-xs">{sub}</p>}
        </>
    );
    return href ? (
        <Link href={href} className="block">
            <Card interactive className="h-full p-4">
                {body}
            </Card>
        </Link>
    ) : (
        <Card className="h-full p-4">{body}</Card>
    );
}

export function CareerHighs({
    highs,
    longestWinStreak,
    longestLossStreak
}: {
    highs: CareerHigh[];
    longestWinStreak: number;
    longestLossStreak: number;
}): React.ReactElement {
    const byLabel = new Map(highs.map((h) => [h.label, h]));
    return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
            {ORDER.map(({ label, icon }) => {
                const h = byLabel.get(label);
                return (
                    <Tile
                        key={label}
                        icon={icon}
                        label={label}
                        value={h ? Math.round(h.value).toLocaleString() : '–'}
                        sub={h ? fmtDate(h.date) : 'No data'}
                        href={h ? `/games/${h.gameId}` : undefined}
                    />
                );
            })}
            <Tile icon={<Flame />} label="Win streak" value={String(longestWinStreak)} sub="Longest run" />
            <Tile icon={<Snowflake />} label="Loss streak" value={String(longestLossStreak)} sub="Longest run" />
        </div>
    );
}
