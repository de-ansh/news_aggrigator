#!/bin/sh
# Explain's small writing model (Qwen2.5 1.5B instruct, Apache-2.0). Same layout as private-embedding-start.sh:
# verify every pinned byte, keep weights read-only, copy only manifest metadata to tmpfs.
set -eu
cd /model-assets
printf '%s\n' \
 '65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b  manifests/registry.ollama.ai/library/qwen2.5/1.5b' \
 '377ac4d7aeefd5b870c9fccff9a6d4df36901d99fe3277c2f755bc401601ba1c  blobs/sha256-377ac4d7aeefd5b870c9fccff9a6d4df36901d99fe3277c2f755bc401601ba1c' \
 '183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4  blobs/sha256-183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4' \
 '66b9ea09bd5b7099cbb4fc820f31b575c0366fa439b08245566692c6784e281e  blobs/sha256-66b9ea09bd5b7099cbb4fc820f31b575c0366fa439b08245566692c6784e281e' \
 'eb4402837c7829a690fa845de4d7f3fd842c2adee476d5341da8a46ea9255175  blobs/sha256-eb4402837c7829a690fa845de4d7f3fd842c2adee476d5341da8a46ea9255175' \
 '832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e  blobs/sha256-832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e' | sha256sum -c -
work=$(mktemp -d /tmp/reader-ollama.XXXXXX)
cp -R /model-assets/manifests "$work/manifests"
ln -s /model-assets/blobs "$work/blobs"
export OLLAMA_MODELS="$work" OLLAMA_NOPRUNE=1 OLLAMA_NO_CLOUD=1
exec /bin/ollama serve
