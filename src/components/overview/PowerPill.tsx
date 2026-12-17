import { powerTier } from '@/lib/power';
import { cn } from '@/lib/utils';

/** A Power number (1–99, group-relative overall): dark number on the tier's colour, like a rating pill but whole numbers. */
export function PowerPill({
    value,
    size = 'md',
    early,
    className
}: {
    value: number | null | undefined;
    size?: 'sm' | 'md' | 'lg';
    /** Few games: drawn hollow so it reads as provisional. */
    early?: boolean;
    className?: string;
}): React.ReactElement {
    if (value == null) return <span className={cn('text-fg-3', className)}>–</span>;
    const tier = powerTier(value);
    return (
        <span
            className={cn(
                'num inline-flex items-center justify-center rounded-md font-bold tabular-nums',
                size === 'lg' && 'h-10 min-w-[3.25rem] px-2 text-[22px] tracking-tight',
                size === 'md' && 'h-6 min-w-[2.25rem] px-1.5 text-[13px]',
                size === 'sm' && 'h-[18px] min-w-[1.7rem] px-1 text-[10.5px]',
                early ? 'border-2 bg-transparent' : 'text-[#0b0b0d]',
                className
            )}
            style={early ? { borderColor: tier.color, color: tier.color } : { background: tier.color }}
            title={`Power ${value} · ${tier.label}${early ? ' · early (few games)' : ''}`}
        >
            {value}
        </span>
    );
}
