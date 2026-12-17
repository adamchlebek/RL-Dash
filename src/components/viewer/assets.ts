/**
 * Where the 3D viewer gets its heavy files.
 *
 * @rlrml/player ships ~57 MB of assets (5–6 MB per car, mostly 2048px PNG
 * textures). We serve a slimmed copy from public/rlv/v1/ instead, built by
 * scripts/viewer-assets.mjs: the same models with WebP textures at 1024px,
 * about 0.5 MB a car and ~3 MB for a typical replay instead of ~38 MB. The
 * folder is versioned, so next.config.ts serves it as immutable.
 *
 * The replay parser's WASM (7 MB) comes from jsDelivr so the parse worker
 * doesn't depend on how the bundler handles `.wasm` inside a worker; it's only
 * needed when a game has no precomputed viewer data (see viewerData.ts).
 *
 * NEXT_PUBLIC_VIEWER_ASSET_BASE overrides the asset folder (trailing slash).
 * Keep PLAYER_VERSION in step with the pinned version in package.json, and
 * rebuild the assets into a new folder when it changes.
 */
export const PLAYER_VERSION = '3.1.3';

export const VIEWER_ASSET_BASE = process.env.NEXT_PUBLIC_VIEWER_ASSET_BASE || '/rlv/v1/';

export const PARSER_WASM_URL = `https://cdn.jsdelivr.net/npm/@rlrml/subtr-actor@${PLAYER_VERSION}/rl_replay_subtr_actor_bg.wasm`;
