#!/usr/bin/env python3
"""Download only pinned public model assets, verify before atomic placement. No reading data."""
import argparse, hashlib, json, os, pathlib, ssl, tempfile, urllib.request

REG = 'https://registry.ollama.ai/v2/library/'
# folder, repository, tag, manifest SHA-256, entries (config + layers), largest blob
OLLAMA = {
    'embedding': ('nomic-embed-text', 'v1.5', '0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f', 4, 350000000),
    'writer': ('qwen2.5', '1.5b', '65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b', 5, 1000000000),
}
PIPER = 'https://huggingface.co/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/en/en_US/ljspeech/medium/'
FILES = {
    'MODEL_CARD': ('fbee1529c89d36b3fe76d7e9f3f832dce17f44900a52d76a9bda735654766b4d', 65536),
    'en_US-ljspeech-medium.onnx': ('6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22', 100000000),
    'en_US-ljspeech-medium.onnx.json': ('141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860', 65536),
}
class HTTPSOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith('https://'):
            raise ValueError('Non-HTTPS redirect refused')
        return super().redirect_request(req, fp, code, msg, headers, newurl)
opener=urllib.request.build_opener(HTTPSOnly(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))

def verified(url, dest, digest, cap, exact=None, headers=None):
    dest.parent.mkdir(parents=True,exist_ok=True,mode=0o755)
    if dest.is_symlink(): raise ValueError('Symbolic-link destination refused')
    if dest.exists():
        with dest.open('rb') as f: check=hashlib.file_digest(f,'sha256').hexdigest()
        if check!=digest or (exact is not None and dest.stat().st_size!=exact): raise ValueError('Existing asset digest mismatch')
        return
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as file:
            tmp=pathlib.Path(file.name); h=hashlib.sha256(); size=0
            with opener.open(urllib.request.Request(url,headers=headers or {}),timeout=60) as response:
                while piece:=response.read(1024*1024):
                    size+=len(piece)
                    if size>cap: raise ValueError('Asset too large')
                    h.update(piece);file.write(piece)
            if h.hexdigest()!=digest or (exact is not None and size!=exact): raise ValueError('Asset digest or size mismatch')
        tmp.chmod(0o644);os.replace(tmp,dest);tmp=None
    finally:
        if tmp is not None: tmp.unlink(missing_ok=True)

def main():
    parser=argparse.ArgumentParser();parser.add_argument('root',type=pathlib.Path);parser.add_argument('--only',choices=('embedding','neural','writer','both'),default='both');args=parser.parse_args()
    root=args.root.resolve();root.mkdir(parents=True,exist_ok=True,mode=0o755)
    for folder,(repo,tag,manifest_digest,entries_expected,biggest) in OLLAMA.items():
        if args.only!=folder and not (args.only=='both' and folder=='embedding'): continue  # 'both' predates the writer
        dest=root/folder;manifest=dest/'manifests/registry.ollama.ai/library'/repo/tag
        verified(REG+repo+'/manifests/'+tag,manifest,manifest_digest,65536,headers={'Accept':'application/vnd.docker.distribution.manifest.v2+json'})
        data=json.loads(manifest.read_text()); entries=[data['config'], *data['layers']]
        if len(entries)!=entries_expected: raise ValueError('Unexpected manifest layers')
        for layer in entries:
            digest=layer['digest'];size=layer['size']
            if not digest.startswith('sha256:') or not 0<size<biggest: raise ValueError('Invalid model manifest')
            verified(REG+repo+'/blobs/'+digest,dest/'blobs'/digest.replace(':','-'),digest[7:],size,exact=size)
        print(f'{repo}:{tag} manifest and all {entries_expected} blobs verified')
    if args.only in ('neural','both'):
        for name,(digest,cap) in FILES.items(): verified(PIPER+name,root/'neural/model'/name,digest,cap)
        print('Piper model, config and card verified')
if __name__=='__main__':main()
