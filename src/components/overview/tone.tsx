import { cn } from '@/lib/utils';

export type Tone = 'violet' | 'blue' | 'orange' | 'green' | 'red' | 'yellow' | 'pink' | 'cyan';

export const TONES: Record<Tone, string> = {
    violet: 'bg-[#8b7cff]/12 text-[#a99dff]',
    blue: 'bg-blue/12 text-blue',
    orange: 'bg-orange/12 text-orange',
    green: 'bg-[#34d399]/12 text-[#34d399]',
    red: 'bg-loss/12 text-loss',
    yellow: 'bg-gold/12 text-gold',
    pink: 'bg-[#f472b6]/12 text-[#f472b6]',
    cyan: 'bg-[#22d3ee]/12 text-[#22d3ee]'
};

/** Text colour per tone. */
export const TONE_CLASS: Record<Tone, string> = {
    violet: 'text-[#a99dff]',
    blue: 'text-blue',
    orange: 'text-orange',
    green: 'text-[#34d399]',
    red: 'text-loss',
    yellow: 'text-gold',
    pink: 'text-[#f472b6]',
    cyan: 'text-[#22d3ee]'
};

/** Solid fill per tone (bars). */
export const TONE_BAR: Record<Tone, string> = {
    violet: 'bg-[#a99dff]',
    blue: 'bg-blue',
    orange: 'bg-orange',
    green: 'bg-[#34d399]',
    red: 'bg-loss',
    yellow: 'bg-gold',
    pink: 'bg-[#f472b6]',
    cyan: 'bg-[#22d3ee]'
};

export function IconChip({ icon, tone }: { icon: React.ReactNode; tone: Tone }): React.ReactElement {
    return (
        <span
            className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4',
                TONES[tone]
            )}
        >
            {icon}
        </span>
    );
}
