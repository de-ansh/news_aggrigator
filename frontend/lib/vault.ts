export type VaultItem = {
  key:string; kind:'book'|'article'; title:string; source:string; excerpt:string; note:string;
  position:string; tags:string[]; type:string; id:number; date:string;
};
export function vaultLink(item:VaultItem){return '/' + item.kind + '/' + item.id;}
const escaped = (s:string) => s.replace(/[\\`*_{}\[\]()<>#+.!|~]/g, '\\$&').replace(/\r?\n/g, ' ');
export function vaultMarkdown(items:VaultItem[], origin:string):string {
  const root = new URL(origin); if(!['http:','https:'].includes(root.protocol))throw new Error('Invalid origin');
  return '# Clean Reader Knowledge Vault\n\n'+items.slice(0,90).map(x=>[
    '## '+escaped(x.title), escaped(x.type)+(x.source?' · '+escaped(x.source):''),
    '[Open in Clean Reader]('+root.origin+vaultLink(x)+')',
    x.tags.length?'Topics: '+x.tags.map(escaped).join(', '):'',
    x.position?'Location: '+escaped(x.position):'',
    x.excerpt?'> '+escaped(x.excerpt):'',x.note?'Note: '+escaped(x.note):''
  ].filter(Boolean).join('\n\n')).join('\n\n---\n\n')+'\n';
}
