/**
 * Game modes (team sizes). The list shown in mode switchers is built from the
 * team sizes actually present in the data (modeQueries.ts); a mode in a URL is
 * any team size, `all` when missing or malformed.
 */
export type TeamSizeMode = `${number}`;
export type Mode = 'all' | TeamSizeMode;
export interface ModeOption {
    id: Mode;
    label: string;
}

export function parseTeamSize(raw: string | null | undefined): TeamSizeMode | null {
    return raw && /^[1-9]$/.test(raw) ? (raw as TeamSizeMode) : null;
}

export function parseMode(raw: string | null | undefined): Mode {
    return parseTeamSize(raw) ?? 'all';
}

export function modeOptions(sizes: number[]): ModeOption[] {
    return [{ id: 'all', label: 'All modes' }, ...[...new Set(sizes)].sort((a, b) => a - b).map((n) => ({ id: String(n) as TeamSizeMode, label: `${n}v${n}` }))];
}
