export type ArticleMedia = { url: string; kind: 'audio' | 'episode' | 'video'; label: string; transcript?: {url:string;type:'text/vtt'|'application/x-subrip'} };

/** Defend the UI even when an older offline response is malformed. The backend applies the stricter URL policy. */
export function visibleMedia(value: unknown): (ArticleMedia & { host: string })[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0,12).flatMap(m => {
    if (!m || typeof m.url!=='string' || m.url.length>4096 || typeof m.label!=='string' || !['audio','episode','video'].includes(m.kind)) return [];
    try {
      const u = new URL(m.url);
      if (!['http:','https:'].includes(u.protocol) || u.username || u.password || u.port || !u.hostname.includes('.') ||
          u.hostname.endsWith('.') || /\.(?:local|internal|localhost|test|home|lan|onion)$/.test(u.hostname) ||
          /^\d+(?:\.\d+){3}$/.test(u.hostname) || [...u.searchParams.keys()].some(k=>/^(?:token|(?:access|auth|session|refresh|id)[_-]?token|auth(?:orization)?|key|api[_-]?key|signature|sig|session(?:id)?|jwt|policy|credential|password|secret|x-amz-.*|x-goog-.*)$/i.test(k)) ||
          seen.has(u.href)) return [];
      u.hash='';
      if(seen.has(u.href))return [];
      seen.add(u.href);
      const transcript=m.kind==='audio'&&m.transcript&&['text/vtt','application/x-subrip'].includes(m.transcript.type)&&typeof m.transcript.url==='string'&&m.transcript.url.length<=4096?{url:m.transcript.url,type:m.transcript.type}:undefined;
      return [{ url:u.href, kind:m.kind, label:m.label.trim().slice(0,140)||'Podcast episode',host:u.hostname.replace(/^www\./,''),...(transcript?{transcript}:{}) }];
    }catch{return [];}
  });
}

/** Only a validated HTTPS audio enclosure can be streamed. Other episode pages remain outbound links. */
export function playableEpisode(value: unknown, currentOrigin: string): ArticleMedia | null {
  const item = visibleMedia([value])[0];
  if (!item || item.kind !== 'audio') return null;
  const u = new URL(item.url);
  if (u.protocol !== 'https:' || u.origin === currentOrigin) return null;
  return { url: item.url, kind: item.kind, label: item.label };
}
export function episodeTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const n = Math.floor(seconds), hours = Math.floor(n / 3600);
  return (hours ? hours + ':' + String(Math.floor(n / 60) % 60).padStart(2,'0') : String(Math.floor(n / 60))) + ':' + String(n % 60).padStart(2,'0');
}
