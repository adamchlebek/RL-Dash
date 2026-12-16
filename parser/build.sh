#!/usr/bin/env bash
# Builds the replay analyzer to WebAssembly → parser/dist/rlparse.wasm (committed).
# Needs: rustup target add wasm32-unknown-unknown
set -euo pipefail
cd "$(dirname "$0")"
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/rlparse.wasm dist/rlparse.wasm
ls -la dist/rlparse.wasm
