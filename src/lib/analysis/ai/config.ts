/**
 * AI settings, all overridable from the environment. Calls go through the
 * Vercel AI Gateway: on Vercel it authenticates with the deployment's OIDC
 * token automatically; locally it needs VERCEL_OIDC_TOKEN (`vercel env pull`)
 * or AI_GATEWAY_API_KEY.
 */

const int = (v: string | undefined, fallback: number) => {
    const n = Number.parseInt(v ?? '', 10);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const AI = {
    /** Gateway model id. Sonnet-class keeps a friend-group site at a few dollars a month. */
    model: process.env.AI_MODEL?.trim() || 'anthropic/claude-sonnet-5.5',
    /** Chat messages per client per hour. */
    chatPerHour: int(process.env.AI_CHAT_PER_HOUR, 20),
    /** Every AI call (chat + notes) across all visitors per rolling 24 hours. */
    dailyCap: int(process.env.AI_DAILY_CAP, 300),
    /** Output token caps. */
    chatMaxOutput: int(process.env.AI_CHAT_MAX_OUTPUT, 1200),
    noteMaxOutput: int(process.env.AI_NOTE_MAX_OUTPUT, 1600),
    /** How much conversation history the chat sends. */
    chatMaxMessages: 10,
    chatMaxChars: 1200,
    /** Bump to regenerate every cached note after a prompt change. */
    promptVersion: 'p1-they'
} as const;

/** Whether AI can be attempted at all. Errors at call time are still handled. */
export function aiConfigured(): boolean {
    if (process.env.AI_DISABLED === '1' || process.env.AI_DISABLED === 'true') return false;
    return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);
}

/** A friendly, non-leaky reason for an AI failure. */
export function aiErrorMessage(err: unknown): string {
    const msg = err instanceof Error ? err.message : String(err);
    if (/oidc|token|unauthori[sz]ed|401|403|authentication/i.test(msg)) return 'Claude is not connected right now (the AI Gateway credentials are missing or expired).';
    if (/rate|429|quota|credit|budget/i.test(msg)) return 'Claude is over its usage limit right now. Try again later.';
    return 'Claude could not answer right now. Try again in a bit.';
}
