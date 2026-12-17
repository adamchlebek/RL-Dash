import { RATING_MODEL_VERSION } from './rating';

/**
 * Mirror of `ANALYSIS_VERSION` in parser/src/lib.rs: bump both together (and
 * rebuild parser/dist/rlparse.wasm). Every game stores the versions it was
 * ingested with as `ingestVersion`; games below the current one are re-parsed
 * in the background by the job runner (src/lib/jobs/reparse.ts).
 */
export const ANALYSIS_VERSION = 5;

/** analysis version × 1000 + rating model version: one number that grows with either. */
export function ingestVersionOf(analysisVersion: number, ratingModel = RATING_MODEL_VERSION): number {
    return analysisVersion * 1000 + ratingModel;
}

/** What a game ingested now gets; anything lower is stale. */
export const CURRENT_INGEST_VERSION = ingestVersionOf(ANALYSIS_VERSION);
