import { ratingBand } from '@/lib/rating';
import { cn } from '@/lib/utils';

/** A football-app style rating pill: dark number on the band's colour. Use it everywhere a rating shows. */
export function RatingPill({
    value,
    size = 'md',
    className
}: {
    value: number | null | undefined;
    size?: 'sm' | 'md' | 'lg';
    className?: string;
}): React.ReactElement {
    if (value == null) return <span className={cn('text-fg-3', className)}>–</span>;
    const band = ratingBand(value);
    return (
        <span
            className={cn(
                'num inline-flex items-center justify-center rounded-md font-bold text-[#0b0b0d] tabular-nums',
                size === 'lg' && 'h-9 min-w-[3.25rem] px-2 text-[19px]',
                size === 'md' && 'h-6 min-w-[2.5rem] px-1.5 text-[13px]',
                size === 'sm' && 'h-[18px] min-w-[1.9rem] px-1 text-[10.5px]',
                className
            )}
            style={{ background: band.color }}
            title={`${value.toFixed(1)} · ${band.label}`}
        >
            {value.toFixed(1)}
        </span>
    );
}
