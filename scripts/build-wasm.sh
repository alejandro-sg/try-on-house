#!/bin/sh
# Compiles rust/trace.rs. Needed only after changing it: public/data/trace.wasm is in the repo.
#   rustup target add wasm32-unknown-unknown     once
set -e
cd "$(dirname "$0")/.."
rustc --edition 2024 --crate-type cdylib --target wasm32-unknown-unknown -C opt-level=3 -C lto=fat -C panic=abort -C strip=symbols \
  -C target-feature=+simd128 -C link-arg=-zstack-size=262144 -A unsafe_op_in_unsafe_fn -o public/data/trace.wasm rust/trace.rs
