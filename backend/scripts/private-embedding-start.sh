#!/bin/sh
# Ollama 0.40.26 migrates manifests-v1 to manifests-v2 on startup.
# Keep verified public weights immutable; only small runtime metadata may change in tmpfs.
set -eu
cd /model-assets
printf '%s\n' \
 '0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f  manifests/registry.ollama.ai/library/nomic-embed-text/v1.5' \
 '31df23ea7daa448f9ccdbbcecce6c14689c8552222b80defd3830707c0139d4f  blobs/sha256-31df23ea7daa448f9ccdbbcecce6c14689c8552222b80defd3830707c0139d4f' \
 '970aa74c0a90ef7482477cf803618e776e173c007bf957f635f1015bfcfef0e6  blobs/sha256-970aa74c0a90ef7482477cf803618e776e173c007bf957f635f1015bfcfef0e6' \
 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4  blobs/sha256-c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4' \
 'ce4a164fc04605703b485251fe9f1a181688ba0eb6badb80cc6335c0de17ca0d  blobs/sha256-ce4a164fc04605703b485251fe9f1a181688ba0eb6badb80cc6335c0de17ca0d' | sha256sum -c -
work=$(mktemp -d /tmp/reader-ollama.XXXXXX)
cp -R /model-assets/manifests "$work/manifests"
ln -s /model-assets/blobs "$work/blobs"
export OLLAMA_MODELS="$work" OLLAMA_NOPRUNE=1 OLLAMA_NO_CLOUD=1
exec /bin/ollama serve
