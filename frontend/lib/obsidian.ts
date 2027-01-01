import JSZip from 'jszip';
import { vaultLink, type VaultItem } from './vault.ts';
import { vaultLocation } from './vault-search.ts';

export type NoteFile = { path: string; text: string };

const yaml = (s: string) => JSON.stringify(s); // a JSON string is a valid YAML double-quoted scalar
// Obsidian renders inline HTML; the text is the reader's own, but keep it as text.
const plain = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const quote = (s: string) => plain(s).split(/\r?\n/).map(line => '> ' + line).join('\n');
const fileName = (title: string) => title.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).trim() || 'Untitled';

/** One Markdown note per article or book: Obsidian properties, then highlights oldest first, then notes. */
export function obsidianFiles(items: VaultItem[], origin: string, today: string): NoteFile[] {
  const root = new URL(origin);
  if (!['http:', 'https:'].includes(root.protocol)) throw new Error('Invalid origin');
  const groups = new Map<string, VaultItem[]>();
  const seen = new Set<string>();
  for (const x of items) {
    if (seen.has(x.key)) continue; // the notes list repeats highlights that have a note
    seen.add(x.key);
    const id = x.kind + ':' + x.id;
    groups.set(id, [...(groups.get(id) ?? []), x]);
  }
  const used = new Set<string>();
  return [...groups.values()].map(group => {
    const first = group[0], book = first.kind === 'book';
    const base = `Clean Reader/${book ? 'Books' : 'Articles'}/${fileName(first.title)}`;
    let path = base + '.md';
    for (let n = 2; used.has(path.toLowerCase()); n++) path = `${base} (${n}).md`;
    used.add(path.toLowerCase());
    const marks = group.filter(x => x.type !== 'note').sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
    const notes = group.filter(x => x.type === 'note' && x.note);
    const tags = [...new Set(group.flatMap(x => x.tags))];
    const lines = ['---', `title: ${yaml(first.title)}`];
    if (first.source) lines.push(`${book ? 'author' : 'source'}: ${yaml(first.source)}`);
    if (tags.length) lines.push(`collections: [${tags.map(yaml).join(', ')}]`);
    lines.push(`clean_reader: ${yaml(root.origin + '/' + first.kind + '/' + first.id)}`, `exported: ${today}`, '---', '', `# ${plain(first.title)}`, '');
    if (marks.length) {
      lines.push('## Highlights', '');
      for (const m of marks) {
        if (m.excerpt) lines.push(quote(m.excerpt), '');
        const where = vaultLocation(m);
        const link = `[Open](${root.origin + vaultLink(m)})`;
        lines.push(where.startsWith('Page') ? `${where} · ${link}` : link, '');
        if (m.note) lines.push(plain(m.note), '');
      }
    }
    for (const n of notes) lines.push('## My note', '', plain(n.note), '');
    return { path, text: lines.join('\n') };
  });
}

export function obsidianZip(files: NoteFile[]): Promise<Blob> {
  const zip = new JSZip();
  for (const f of files) zip.file(f.path, f.text);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
