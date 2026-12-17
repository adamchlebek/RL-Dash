import { ratingBand } from '@/lib/rating';
import { cn } from '@/lib/utils';

/** A football-app style rating pill: dark number on the band's colour. Use it everywhere a rating shows. */
export function RatingPill({
    value,
    size = 'md',
    early,
    title,
    className
}: {
    value: number | null | undefined;
    size?: 'sm' | 'md' | 'lg';
    /** Average over few games: drawn hollow so it reads as provisional (same as PowerPill). */
    early?: boolean;
    /** Hover text; false when the pill opens its own popover. */
    title?: string | false;
    className?: string;
}): React.ReactElement {
    if (value == null) return <span className={cn('text-fg-3', className)}>–</span>;
    const band = ratingBand(value);
    return (
        <span
            className={cn(
                'num inline-flex items-center justify-center rounded-md font-bold tabular-nums',
                size === 'lg' && 'h-9 min-w-[3.25rem] px-2 text-[19px]',
                size === 'md' && 'h-6 min-w-[2.5rem] px-1.5 text-[13px]',
                size === 'sm' && 'h-[18px] min-w-[1.9rem] px-1 text-[10.5px]',
                early ? 'border-2 bg-transparent' : 'text-[#0b0b0d]',
                className
            )}
            style={early ? { borderColor: band.color, color: band.color } : { background: band.color }}
            title={title === false ? undefined : (title ?? `${value.toFixed(1)} · ${band.label}${early ? ' · early (few games)' : ''}`)}
        >
            {value.toFixed(1)}
        </span>
    );
}
