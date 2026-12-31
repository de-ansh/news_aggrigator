export type WorkspaceDestination = { href: string; label: string; admin?: true };
export const WORKSPACE_GROUPS: {label: string; links: WorkspaceDestination[]}[] = [
  {label:'Browse',links:[{href:'/',label:'Articles'},{href:'/edition',label:'Daily edition'},{href:'/inbox',label:'Smart inbox'},{href:'/grouped',label:'By source'}]},
  {label:'Your reading',links:[{href:'/reading',label:'My reading'},{href:'/reading/shelves',label:'Smart shelves'},{href:'/reading/learning',label:'Learning paths'},{href:'/reading/history',label:'Reading history'},{href:'/reading/saved',label:'Saved articles'},{href:'/reading/downloads',label:'Downloads'},{href:'/library',label:'Book library'},{href:'/listen',label:'Listening queue'},{href:'/vault',label:'Knowledge Vault'},{href:'/semantic',label:'Find by meaning'}]},
  {label:'Manage',links:[{href:'/stats',label:'Reading stats'},{href:'/save',label:'Add article',admin:true},{href:'/sources',label:'Manage sources',admin:true}]},
];
export const WORKSPACE_PRIMARY = [
  {href:'/',label:'Articles'},{href:'/edition',label:'Daily edition'},{href:'/reading',label:'My reading'},{href:'/library',label:'Library'},{href:'/listen',label:'Listen'},
];
export function workspaceDestination(path: string): string | null {
  if(path.startsWith('/article/'))return '/';
  if(path.startsWith('/book/'))return '/library';
  return WORKSPACE_GROUPS.some(group=>group.links.some(link=>link.href===path))?path:null;
}
export function workspaceLabel(path: string): string {
  const active=workspaceDestination(path);
  return WORKSPACE_GROUPS.flatMap(group=>group.links).find(link=>link.href===active)?.label??'Clean Reader';
}
/** The article/book readers provide their own compact menu; the home page has its own full sidebar. Never show private nav on public or OAuth callback routes. */
export function usesWorkspaceBar(path: string): boolean {
  return path!=='/'&&path!=='/edition'&&!path.startsWith('/article/')&&!path.startsWith('/book/')&&workspaceDestination(path)!==null;
}
