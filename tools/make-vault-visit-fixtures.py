"""Create only original, fictional reader fixtures for verify-vault-visit.mjs."""
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED
import sys
base = Path(sys.argv[1])
base.mkdir(parents=True, exist_ok=True)
pages = ['First page is the saved reading position.', 'Second page contains filler content.', 'The queue preserves ordering across retries.']
objs = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>']
for i, t in enumerate(pages):
    stream = f'BT /F1 18 Tf 40 700 Td ({t}) Tj ET'.encode()
    objs += [f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents {4+i*2} 0 R >>'.encode(),
             b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream']
objs += [b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
data = bytearray(b'%PDF-1.4\n')
offsets = [0]
for i, o in enumerate(objs, 1):
    offsets.append(len(data))
    data += f'{i} 0 obj\n'.encode()+o+b'\nendobj\n'
xref = len(data)
data += f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode()
for o in offsets[1:]:
    data += f'{o:010d} 00000 n \n'.encode()
data += f'trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()
(base/'fixture.pdf').write_bytes(data)
with ZipFile(base/'fixture.epub', 'w', compression=ZIP_DEFLATED) as z:
    z.writestr('mimetype', 'application/epub+zip', compress_type=ZIP_STORED)
    z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    z.writestr('OEBPS/content.opf', '''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">fixture</dc:identifier><dc:title>Fictional book</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-30T00:00:00Z</meta></metadata><manifest><item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="chapter2.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>''')
    for i, phrase in [(1, pages[0]), (2, pages[2])]:
        z.writestr(f'OEBPS/chapter{i}.xhtml', f'<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter {i}</title></head><body><p>{phrase}</p></body></html>')
    z.writestr('OEBPS/nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="chapter1.xhtml">One</a></li><li><a href="chapter2.xhtml">Two</a></li></ol></nav></body></html>')
