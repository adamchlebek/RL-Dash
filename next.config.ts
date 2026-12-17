import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    // The replay analyzer is a WebAssembly file read from disk at runtime; make
    // sure Vercel ships it with every function that analyzes replays.
    outputFileTracingIncludes: {
        // Background re-parse (src/lib/jobs/reparse.ts): the analyzer plus the viewer-data parser.
        '/api/admin/jobs/tick': ['./parser/dist/rlparse.wasm', './node_modules/@rlrml/subtr-actor/rl_replay_subtr_actor_bg.wasm'],
        // The 3D viewer's frame data is built with the same parser the browser uses (src/lib/viewerData.ts).
        '/api/games/[id]/viewer': ['./node_modules/@rlrml/subtr-actor/rl_replay_subtr_actor_bg.wasm'],
        '/api/replays': ['./parser/dist/rlparse.wasm', './node_modules/@rlrml/subtr-actor/rl_replay_subtr_actor_bg.wasm']
    },
    // Loaded natively (ESM + its .wasm read from node_modules), not bundled.
    serverExternalPackages: ['@rlrml/subtr-actor'],
    // The 3D viewer's models (public/rlv/v<N>/, versioned by folder) never change in place.
    async headers() {
        return [{ source: '/rlv/:path*', headers: [{ key: 'cache-control', value: 'public, max-age=31536000, immutable' }] }];
    },
    images: {
        remotePatterns: [{ protocol: 'https', hostname: 'avatars.steamstatic.com' }]
    }
};

export default nextConfig;
