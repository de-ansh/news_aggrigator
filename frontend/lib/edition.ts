export type EditionStory = { id:number; title:string; source:string; published:string; words:number|null; full:boolean; saved?:boolean; reasons:string[] };
export type ReadingEdition = { sections:{id:string;label:string;stories:EditionStory[]}[]; count:number; sourceCount:number; matched:number; generatedAt:string;hours:number;candidates:number;limited:boolean };
export async function fetchEdition(signal:AbortSignal):Promise<ReadingEdition> {
  const response=await fetch(`${process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000'}/api/reading-edition`,{cache:'no-store',signal});
  if(!response.ok) throw new Error('Could not load the daily edition.');
  return response.json();
}

/** Keep edition ranking and topic context, but render the same list rows as Articles. */
export function editionFeedRows(edition:ReadingEdition,query=''){
  const q=query.trim().toLocaleLowerCase();
  return edition.sections.flatMap(section=>section.stories.map(story=>({id:story.id,title:story.title,source_title:story.source,published_at:story.published,word_count:story.words,is_read:0,is_starred:story.saved?1:0,lead_image:null,editionTopic:section.label,excerpt:story.reasons.length?'Matched: '+story.reasons.join(' · '):null}))).filter(row=>!q||[row.title,row.source_title,row.editionTopic,row.excerpt].some(value=>value?.toLocaleLowerCase().includes(q)));
}
