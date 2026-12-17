import { cache } from 'react';
import { prisma } from './prisma';
import { cached } from './cache';
import { modeOptions, type ModeOption } from './modes';

/** Team sizes with at least one game, smallest first. */
async function teamSizesUncached(): Promise<number[]> {
    const rows = await prisma.game.groupBy({ by: ['teamSize'], orderBy: { teamSize: 'asc' } });
    return rows.map((r) => r.teamSize);
}

export const getTeamSizes = cache(cached('getTeamSizes', teamSizesUncached));

/** "All modes" plus one entry per team size in the data. */
export async function getModeOptions(): Promise<ModeOption[]> {
    return modeOptions(await getTeamSizes());
}
