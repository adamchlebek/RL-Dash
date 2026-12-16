// Shared by server and client components.
/** Gold for first, red for last, otherwise muted. `neutral` stats get neither. */
export function rankTone(rank: number, of: number, neutral = false): string {
    if (neutral || of < 2) return 'text-fg-3';
    if (rank === 1) return 'text-gold';
    if (rank === of) return 'text-loss';
    return 'text-fg-3';
}
