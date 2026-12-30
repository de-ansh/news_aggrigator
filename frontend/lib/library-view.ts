/** Device-local book display preferences; these do not change a book's reading state. */
export type LibraryLayout = 'covers'|'list';
export type LibraryStatus = 'all'|'reading'|'not-started'|'finished'|'offline';
export const LIBRARY_STATUSES: {id:LibraryStatus;label:string}[] = [
  {id:'all',label:'All books'},{id:'reading',label:'Reading'},{id:'not-started',label:'Not started'},{id:'finished',label:'Finished'},{id:'offline',label:'Offline'},
];
type Book = {driveFileId:string;progress:{finished:boolean}|null};
export const parseLibraryLayout=(value:unknown):LibraryLayout=>value==='list'?'list':'covers';
export function filterLibrary<T extends Book>(books:T[],status:LibraryStatus,offline:Set<string>):T[]{
  return books.filter(book=>status==='all'||(status==='reading'&&!!book.progress&&!book.progress.finished)||(status==='not-started'&&!book.progress)||(status==='finished'&&book.progress?.finished)||(status==='offline'&&offline.has(book.driveFileId)));
}
export function libraryCounts(books:Book[],offline:Set<string>):Record<LibraryStatus,number>{
  return Object.fromEntries(LIBRARY_STATUSES.map(({id})=>[id,filterLibrary(books,id,offline).length])) as Record<LibraryStatus,number>;
}
