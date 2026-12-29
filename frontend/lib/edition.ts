export type EditionStory = { id:number; title:string; source:string; published:string; words:number|null; full:boolean; reasons:string[] };
export type ReadingEdition = { sections:{id:string;label:string;stories:EditionStory[]}[]; count:number; sourceCount:number; matched:number; generatedAt:string;hours:number;candidates:number;limited:boolean };
export async function fetchEdition(signal:AbortSignal):Promise<ReadingEdition> {
  const response=await fetch(`${process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000'}/api/reading-edition`,{cache:'no-store',signal});
  if(!response.ok) throw new Error('Could not load the daily edition.');
  return response.json();
}
