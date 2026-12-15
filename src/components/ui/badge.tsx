import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type Tone = 'neutral' | 'blue' | 'orange' | 'accent' | 'win' | 'loss' | 'gold';

const tones: Record<Tone, string> = {
    neutral: 'bg-surface-2 text-muted border-border',
    blue: 'bg-blue-team-soft text-blue-team border-transparent',
    orange: 'bg-orange-team-soft text-orange-team border-transparent',
    accent: 'bg-accent-soft text-accent border-transparent',
    win: 'bg-win-soft text-win border-transparent',
    loss: 'bg-loss-soft text-loss border-transparent',
    gold: 'bg-gold-soft text-gold border-transparent'
};

// Maps the legacy color names some callers still pass to the new tones.
const legacy: Record<string, Tone> = {
    blue: 'blue',
    orange: 'orange',
    yellow: 'gold',
    red: 'loss',
    green: 'win',
    pink: 'accent'
};

interface BadgeProps {
    children: ReactNode;
    tone?: Tone;
    color?: string;
    size?: 'sm' | 'base';
    className?: string;
    dot?: boolean;
}

export const Badge = ({ children, tone, color, size = 'sm', className, dot }: BadgeProps) => {
    const t: Tone = tone ?? (color ? (legacy[color] ?? 'neutral') : 'neutral');
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap',
                size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm',
                tones[t],
                className
            )}
        >
            {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
            {children}
        </span>
    );
};
