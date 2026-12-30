import type {SVGProps} from 'react';
type Glyph='articles'|'edition'|'reading'|'books'|'listen'|'play'|'pause'|'close'|'expand'|'collapse'|'settings';
const paths:Record<Glyph,React.ReactNode>={
 articles:<><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></>,
 edition:<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M6 9h5v6H6zm8 0h4m-4 3h4m-4 3h4"/></>,
 reading:<><path d="M3 6c3-1 6-.5 9 1.5C15 5.5 18 5 21 6v13c-3-1-6-.5-9 1.5C9 18.5 6 18 3 19zM12 7.5v13"/></>,
 books:<><path d="M4 4h4v16H4zm6 0h4v16h-4zm6 1 4-1 4 15-4 1z" transform="translate(0 0) scale(.93 1)"/></>,
 listen:<><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="12" width="4" height="8" rx="2"/><rect x="17" y="12" width="4" height="8" rx="2"/></>,
 play:<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none"/>,
 pause:<path d="M8 5v14m8-14v14" strokeWidth="3"/>,
 close:<path d="m6 6 12 12M18 6 6 18"/>,
 expand:<><path d="m7 15 5-5 5 5"/><path d="M7 11l5-5 5 5"/></>,
 collapse:<><path d="m7 9 5 5 5-5"/><path d="m7 13 5 5 5-5"/></>,
 settings:<><path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--bg)"/><circle cx="15" cy="12" r="2" fill="var(--bg)"/><circle cx="10" cy="17" r="2" fill="var(--bg)"/></>
};
export function ReaderGlyph({name,...props}:{name:Glyph}&SVGProps<SVGSVGElement>){return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" {...props}>{paths[name]}</svg>;}
