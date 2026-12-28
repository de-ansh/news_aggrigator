// Builds a small EPUB 3 from converted chapters and pictures, for the EPUB reader. The same input always makes the
// same file names and order, so saved positions (CFIs) still point at the same place next time.
import JSZip from 'jszip';

export type Chapter = { id: string; href: string; html: string; mime?: string };
export type Asset = { id: string; href: string; bytes: Uint8Array; mime: string; cover?: boolean };
export type TocEntry = { href: string; title: string };

export const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function buildEpub(meta: { title: string; author?: string }, chapters: Chapter[], assets: Asset[], toc: TocEntry[]): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    ...chapters.map((c) => `<item id="${c.id}" href="${escapeXml(c.href)}" media-type="${c.mime ?? 'application/xhtml+xml'}"/>`),
    ...assets.map((a) => `<item id="${a.id}" href="${escapeXml(a.href)}" media-type="${a.mime}"${a.cover ? ' properties="cover-image"' : ''}/>`),
  ];
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">converted</dc:identifier><dc:title>${escapeXml(meta.title)}</dc:title>${meta.author ? `<dc:creator>${escapeXml(meta.author)}</dc:creator>` : ''}<dc:language>en</dc:language><meta property="dcterms:modified">2000-01-01T00:00:00Z</meta></metadata>
<manifest>${manifest.join('')}</manifest>
<spine>${chapters.map((c) => `<itemref idref="${c.id}"/>`).join('')}</spine></package>`,
  );
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${toc
      .map((t) => `<li><a href="${escapeXml(t.href)}">${escapeXml(t.title)}</a></li>`)
      .join('')}</ol></nav></body></html>`,
  );
  for (const c of chapters) zip.file(`OEBPS/${c.href}`, c.html);
  for (const a of assets) zip.file(`OEBPS/${a.href}`, a.bytes, { compression: 'STORE' }); // pictures are compressed already
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}
