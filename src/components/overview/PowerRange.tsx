import { POWER_RANGE_INFO, powerTier, type PowerBand } from '@/lib/power';
import { InfoTip } from './InfoTip';
import { cn } from '@/lib/utils';

/** The shared scale for every Power range bar, so bars down a column compare. */
const LO = 30;
const HI = 95;
const pos = (v: number) => ((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * 100;

/**
 * A Power's likely range (80%, from powerBands) as a mini bar on a fixed
 * 30–95 scale with a tick at the Power, plus the numbers; hover or tap says
 * what it means, with the rank range and the chance of being #1.
 */
export function PowerRange({ power, band, name, className }: { power: number; band: PowerBand; name: string; className?: string }): React.ReactElement {
    const color = powerTier(power).color;
    const rank = band.rankLow === band.rankHigh ? `#${band.rankLow}` : `#${band.rankLow}–#${band.rankHigh}`;
    const text = `${name}: Power ${power}, likely between ${band.low} and ${band.high}. Probably finishes ${rank}; ${Math.round(band.pTop * 100)}% chance of being #1. ${POWER_RANGE_INFO}`;
    return (
        <InfoTip text={text} className={cn('items-center', className)}>
            <span className="inline-flex items-center gap-1.5">
                <span className="bg-ink-3 relative inline-block h-1.5 w-12 rounded-full" aria-hidden>
                    <span className="absolute top-0 h-full rounded-full opacity-45" style={{ left: `${pos(band.low)}%`, right: `${100 - pos(band.high)}%`, background: color }} />
                    <span className="absolute top-[-2px] h-2.5 w-[3px] -translate-x-1/2 rounded-sm" style={{ left: `${pos(power)}%`, background: color, boxShadow: '0 0 0 1px var(--ink-1)' }} />
                </span>
                <span className="num text-fg-3 text-[11px]">
                    {band.low}–{band.high}
                </span>
            </span>
        </InfoTip>
    );
}
