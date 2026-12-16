/**
 * Where the 3D viewer gets its heavy files.
 *
 * @rlrml/player ships ~57 MB of assets in its npm package's `public/` folder:
 * stadium models, seven car bodies, the ball, wheels, Draco decoders and an HDR
 * skybox. Copying that into `public/` would bloat every Vercel deployment, so we
 * point the player at jsDelivr's mirror of the exact npm version instead. Those
 * URLs are immutable, CORS-enabled and cached for a year, and the browser only
 * fetches what a replay uses: the stadium, the car bodies on the field, the
 * ball and the skybox, roughly 15–20 MB on first view.
 *
 * The replay parser's WASM (7 MB) comes from the same CDN so the parse worker
 * doesn't depend on how the bundler handles `.wasm` inside a worker.
 *
 * To self-host instead, copy `node_modules/@rlrml/player/public/` somewhere and
 * set NEXT_PUBLIC_VIEWER_ASSET_BASE to its URL (with a trailing slash).
 *
 * Keep PLAYER_VERSION in step with the pinned version in package.json.
 */
export const PLAYER_VERSION = '3.1.3';

export const VIEWER_ASSET_BASE =
    process.env.NEXT_PUBLIC_VIEWER_ASSET_BASE || `https://cdn.jsdelivr.net/npm/@rlrml/player@${PLAYER_VERSION}/public/`;

export const PARSER_WASM_URL = `https://cdn.jsdelivr.net/npm/@rlrml/subtr-actor@${PLAYER_VERSION}/rl_replay_subtr_actor_bg.wasm`;
