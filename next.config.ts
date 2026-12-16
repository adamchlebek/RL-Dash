import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    // The replay analyzer is a WebAssembly file read from disk at runtime; make
    // sure Vercel ships it with every function that analyzes replays.
    outputFileTracingIncludes: {
        '/api/replays': ['./parser/dist/rlparse.wasm'],
        '/api/admin/reanalyze': ['./parser/dist/rlparse.wasm']
    },
    images: {
        remotePatterns: [{ protocol: 'https', hostname: 'avatars.steamstatic.com' }]
    }
};

export default nextConfig;
