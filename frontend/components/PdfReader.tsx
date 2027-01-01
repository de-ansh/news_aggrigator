'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { driveRefusal } from '@/lib/google';
import { openDrivePdf, openPdfBytes } from '@/lib/pdf';
import { LookUp } from '@/components/LookUp';
import { HighlightButtons } from '@/components/HighlightButtons';
import { COLOURS, colourOf, type Colour } from '@/lib/highlights';
import { KeepAwakeButton } from '@/components/KeepAwakeButton';
import { canReadAloud } from '@/components/ReadAloud';
import { BookListen, useNaturalVoice, type BookVoice } from '@/components/BookListen';
import { BookExplain, canExplainPassage } from '@/components/BookExplain';
import type { SpeechChunk } from '@/lib/read-aloud';
import { canLookUp } from '@/lib/look-up';
import styles from './Reader.module.css';
import { tapSide } from '@/lib/tap';
import { defaultSpread, swipeTurn } from '@/lib/turns';
import { ContentsEntry, flattenContents } from '@/lib/contents';
import { Contents, Scrubber, useContentsPanel } from './Contents';
import { Marks } from './Marks';
import { useMarks } from '@/lib/useMarks';
import type {Mark} from '@/lib/api';
import type {VisitStatus} from '@/lib/useVaultVisit';
import {verifiedSpan} from '@/lib/vault-visit';
import {rangeIn} from '@/lib/text-search';
import { findMatches, parsePdfMark, pdfMarkPosition, snippet } from '@/lib/text-search';
import { BookSearch, type SearchRun } from './BookSearch';
import PdfReflowPage from './PdfReflowPage';
import reflowStyles from './PdfReflowPage.module.css';

type Dest = string | unknown[];

type Props = {
  bookId: number;
  /** For exported highlights. */
  title?: string;
  fileId: string;
  /** Read from Drive with this token, or, when the book is stored on this device, from `data`. */
  token: string | null;
  data: ArrayBuffer | null;
  startPosition: string | null;
  visitMark?:Mark|null;
  onVisitResult?:(status:VisitStatus)=>void;
  onLocation: (position: string, percent: number) => void;
  onMissing: () => void;
  onAuthError: () => void;
};

const SPREAD_KEY = 'reader.pdf.spread'; // '1' or '2' once the reader has chosen; otherwise by screen shape
const THEME_KEY = 'reader.epub.theme'; // one Light/Dark choice for EPUBs and PDFs
const ZOOMS = [1, 1.25, 1.5, 2, 3];
const KEEP_RENDERED = 8; // drawn pages kept for instant turns (this view, 2 ahead, 1 behind); each can take tens of MB
const DOUBLE_TAP_MS = 280;

export default function PdfReader({ bookId, title, fileId, token, data, startPosition, onLocation, onMissing, onAuthError, visitMark, onVisitResult }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Number(startPosition) || 1));
  const pageRef = useRef(page);
  pageRef.current = page;
  // A jump remembers the page it left, so it can be gone back to (and going back offers the jumped-to page).
  const jumpTo = (n: number) => {
    if (n !== pageRef.current) setBack(pageRef.current);
    setPage(n);
  };
  const [spreadChoice, setSpreadChoice] = useState<'1' | '2' | null>(null);
  const [turning, setTurning] = useState(false); // the new page is still being drawn: the old one is dimmed
  const [chromeHidden, setChromeHidden] = useState(false);
  const [reflow, setReflow] = useState(false);
  const [reflowSize, setReflowSize] = useState(1);
  const [reflowWide, setReflowWide] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOMS[zoomIndex];
  const rendered = useRef(new Map<string, Promise<HTMLDivElement>>());
  const { marks, add, setNote, setColor, remove, problem } = useMarks(`books/${bookId}`);
  const [showMarks, setShowMarks] = useState<{ editId: number | null } | null>(null);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(''); // words from the last search picked, marked on the pages shown
  const [picked, setPicked] = useState<{ page: number; start: number; end: number; text: string } | null>(null);
  const [lookingUp, setLookingUp] = useState<string | null>(null);
  // The page before the last jump (contents, slider, search, a note), to go back to.
  const [back, setBack] = useState<number | null>(null);
  const [listening, setListening] = useState<BookVoice | null>(null);
  const natural = useNaturalVoice();
  const [explaining, setExplaining] = useState<string | null>(null);
  const [speechOk, setSpeechOk] = useState(false);
  useEffect(() => setSpeechOk(canReadAloud()), []);
  const [shown, setShown] = useState(0); // bumped each time new pages are put on the stage, so marks are drawn on them
  const hadSelection = useRef(false);
  const [outline, setOutline] = useState<ContentsEntry<Dest>[]>([]);
  const panel = useContentsPanel();
  const [outlinePages, setOutlinePages] = useState<(number | null)[]>([]);
  const [stageSize, setStageSize] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  // One finger: a swipe (x, y, time); two fingers: a pinch (starting distance). Taps in the middle wait for a second tap.
  const touch = useRef<{ x: number; y: number; t: number; dx: number } | null>(null);
  const pinch = useRef<number | null>(null);
  const middleTap = useRef<number | null>(null);
  // Saved only when the page actually changes. Re-reporting the same page (on open, or when a token renewal reloads
  // the document in a tab left open) would send an old position with a fresh time and roll back another device.
  const reported = useRef(String(page));

  // Open the document from Drive. disableAutoFetch + range chunks: only the pages being read are downloaded.
  useEffect(() => {
    let cancelled = false;
    let task: { destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const loading = data
          ? await openPdfBytes(data)
          : await openDrivePdf(fileId, token ?? '', (status) => {
              // A page's bytes failed to arrive: an expired token reconnects (and reopens); anything else is shown.
              if (cancelled) return;
              if (status === 401) onAuthError();
              else setError('Could not load this page from Google Drive. Try again in a minute.');
            });
        task = loading;
        const doc = await loading.promise;
        if (cancelled) return;
        setPdf(doc);
        setPage((p) => Math.min(p, doc.numPages));
        doc
          .getOutline()
          .then((items) => !cancelled && setOutline(flattenContents(items ?? [], (n) => n.title, (n) => n.items, (n) => n.dest as Dest | null)))
          .catch(() => {});
      } catch (e) {
        if (cancelled) return;
        const status = (e as { status?: number }).status;
        if (status === 401) onAuthError();
        else if (status === 404) onMissing();
        else if (status === 403) {
          // A 403 is either rate limiting or a file the app can no longer open; ask Drive which.
          const why = await driveRefusal(fileId, token ?? '').catch(() => 'busy' as const);
          if (cancelled) return;
          if (why === 'missing') onMissing();
          else if (why === 'auth') onAuthError();
          else setError('Google Drive is busy right now. Try again in a minute.');
        }
        else setError('Could not open this PDF.');
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy();
    };
  }, [fileId, token, data, onMissing, onAuthError]);

  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY);
    setDark(saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(SPREAD_KEY);
    if (saved === '1' || saved === '2') setSpreadChoice(saved);
  }, []);
  const [stageW, stageH] = stageSize.split('x').map(Number);
  const spread = spreadChoice ? spreadChoice === '2' : defaultSpread(stageW || 0, stageH || 0);
  const changeMode = (next: boolean) => {
    if (middleTap.current !== null) clearTimeout(middleTap.current);
    middleTap.current = null;
    document.getSelection()?.removeAllRanges();
    setPicked(null);
    setChromeHidden(false);
    setReflow(next);
    // The original PDF page number is the shared cursor. Mode/zoom changes
    // never write progress or reinterpret existing highlight offsets.
  };
  const chooseSpread = () => {
    const next = spread ? '1' : '2';
    localStorage.setItem(SPREAD_KEY, next);
    setSpreadChoice(next);
  };

  useEffect(() => {
    rendered.current.clear();
  }, [pdf]);

  // Draw page n fitted to the stage (perRow pages side by side), at the current zoom. Drawings are kept by size, so a
  // page drawn ahead, or one just left, shows instantly.
  const draw = useCallback(
    (n: number, perRow: number): Promise<HTMLDivElement> => {
      const stage = stageRef.current;
      if (!pdf || !stage) return Promise.reject(new Error('not ready'));
      const key = `${n}:${perRow}:${stage.clientWidth}x${stage.clientHeight}:${zoom}`;
      const cache = rendered.current;
      let canvas = cache.get(key);
      if (canvas) cache.delete(key); // re-added below as the most recent
      else
        canvas = (async () => {
          const p = await pdf.getPage(n);
          const base = p.getViewport({ scale: 1 });
          const fit = Math.min((stage.clientWidth / perRow - 16) / base.width, (stage.clientHeight - 16) / base.height);
          const dpr = window.devicePixelRatio || 1;
          const scale = fit * zoom;
          const viewport = p.getViewport({ scale: scale * dpr });
          const c = document.createElement('canvas');
          c.width = viewport.width;
          c.height = viewport.height;
          const box = document.createElement('div');
          box.className = styles.pdfPage;
          box.dataset.page = String(n);
          box.style.width = c.style.width = `${viewport.width / dpr}px`;
          box.style.height = c.style.height = `${viewport.height / dpr}px`;
          const paint = document.createElement('div');
          paint.className = styles.pageMarks;
          // The page's text, invisible over the image, so it can be selected, copied and highlighted (scanned pages have none).
          const layer = document.createElement('div');
          layer.className = `textLayer ${styles.textLayer}`;
          layer.style.setProperty('--total-scale-factor', String(scale));
          box.append(c, paint, layer);
          await p.render({ canvas: c, viewport }).promise;
          const { TextLayer } = await import('pdfjs-dist');
          await new TextLayer({ textContentSource: p.streamTextContent(), container: layer, viewport: p.getViewport({ scale }) }).render().catch(() => {});
          return box;
        })();
      cache.set(key, canvas);
      canvas.catch(() => cache.get(key) === canvas && cache.delete(key));
      while (cache.size > KEEP_RENDERED) cache.delete(cache.keys().next().value!);
      return canvas;
    },
    [pdf, zoom],
  );

  // Render the current page (and the next one in a two-page spread), then draw the following view ahead of time.
  useEffect(() => {
    const stage = stageRef.current;
    if (!pdf || !stage || !stageSize || reflow || stage.clientWidth === 0 || stage.clientHeight === 0) return;
    let cancelled = false;
    const per = spread ? 2 : 1;
    const view = (first: number) => (spread && first < pdf.numPages ? [first, first + 1] : [first]);
    const pages = view(page);
    setTurning(true);
    (async () => {
      const boxes = await Promise.all(pages.map((n) => draw(n, pages.length)));
      if (cancelled) return;
      stage.replaceChildren(...boxes);
      setShown((x) => x + 1);
      setTurning(false);
      if (zoom > 1) stage.scrollTo(0, 0);
      // Draw ahead (two views) and keep the one behind, so turning either way is instant.
      for (const first of [page + per, page + 2 * per, page - per])
        if (first >= 1 && first <= pdf.numPages) for (const n of view(first)) draw(n, view(first).length).catch(() => {});
    })().catch((e) => {
      if (cancelled) return;
      if ((e as { status?: number }).status === 401) onAuthError(); // token expired while loading pages
      else setError('Could not render this page.');
    });
    return () => {
      cancelled = true;
    };
  }, [pdf, page, spread, zoom, draw, stageSize, onAuthError, reflow]);

  useEffect(() => {
    if (!reflow) return;
    // Reading text needs no canvas cache; let previous high-resolution pages go.
    stageRef.current?.replaceChildren();
    rendered.current.clear();
    setTurning(false);
  }, [reflow]);

  // The page cursor remains unchanged when opening text view or going back to
  // the canvas. Only actual turns/jumps update owner-scoped progress as before.
  useEffect(() => {
    if (!pdf || String(page) === reported.current) return;
    reported.current = String(page);
    const last = !reflow && spread ? Math.min(page + 1, pdf.numPages) : page;
    onLocation(String(page), last / pdf.numPages);
  }, [pdf, page, spread, reflow, onLocation]);

  const step = !reflow && spread ? 2 : 1;
  const go = useCallback(
    (delta: number) => setPage((p) => (pdf ? Math.min(pdf.numPages, Math.max(1, p + delta)) : p)),
    [pdf],
  );

  // An outline entry points at a named or explicit destination; only its page matters here.
  const pageOfDest = useCallback(
    async (dest: Dest): Promise<number | null> => {
      if (!pdf) return null;
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      const ref = explicit?.[0];
      if (ref == null) return null;
      const index = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
      return index + 1;
    },
    [pdf],
  );
  const openDest = useCallback(async (dest: Dest) => {
    const p = await pageOfDest(dest);
    if (p) jumpTo(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jumpTo reads the page from a ref
  }, [pageOfDest]);

  // Each outline entry's page, so the contents can mark the section being read.
  useEffect(() => {
    let cancelled = false;
    Promise.all(outline.map((e) => pageOfDest(e.target).catch(() => null))).then((pages) => !cancelled && setOutlinePages(pages));
    return () => {
      cancelled = true;
    };
  }, [outline, pageOfDest]);
  const activeSection = outlinePages.reduce<number>((best, p, i) => (p !== null && p <= page && (best < 0 || p >= (outlinePages[best] ?? 0)) ? i : best), -1);

  // Re-fit the page when the stage changes size (contents shown or hidden, window resized).
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => setStageSize(`${stage.clientWidth}x${stage.clientHeight}`));
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // Safari zooms the whole site on a pinch unless its gesture events are cancelled; the reader zooms the page instead.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const stop = (e: Event) => e.preventDefault();
    stage.addEventListener('gesturestart', stop);
    stage.addEventListener('gesturechange', stop);
    return () => {
      stage.removeEventListener('gesturestart', stop);
      stage.removeEventListener('gesturechange', stop);
    };
  }, []);

  // While a finger drags, the page follows it; it slides back if the drag doesn't turn.
  const shift = (px: number, animate: boolean) => {
    for (const c of Array.from(stageRef.current?.children ?? []) as HTMLElement[]) {
      c.style.transition = animate ? 'transform 0.18s ease-out' : 'none';
      c.style.transform = px ? `translateX(${px}px)` : '';
    }
  };
  const zoomBy = (steps: number) => setZoomIndex((z) => Math.min(ZOOMS.length - 1, Math.max(0, z + steps)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, button, a, [contenteditable]')) return;
      // PageDown, PageUp and Space scroll text naturally; arrow keys keep PDF navigation.
      if (reflow && !document.getSelection()?.isCollapsed) return;
      if (e.key === 'ArrowRight' || (!reflow && (e.key === 'PageDown' || e.key === ' '))) { e.preventDefault(); go(step); }
      if (e.key === 'ArrowLeft' || (!reflow && e.key === 'PageUp')) { e.preventDefault(); go(-step); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, step, reflow]);

  // Marks: page bookmarks ("12") and highlights of a page's text ("12:40-95"), each with an optional note.
  const onScreen = useMemo(() => (!reflow && spread && pdf && page < pdf.numPages ? [page, page + 1] : [page]), [spread, pdf, page, reflow]);
  const bookmarksHere = marks.filter((m) => m.kind === 'bookmark' && onScreen.includes(Number(m.position)));
  const sortedMarks = useMemo(() => {
    const at = (position: string) => {
      const m = parsePdfMark(position);
      return m ? m.page * 1e6 + (m.start ?? -1) : 0;
    };
    return [...marks].sort((a, b) => at(a.position) - at(b.position));
  }, [marks]);

  // Selected text on a page: where it starts and ends in that page's text, for a highlight.
  useEffect(() => {
    const onSelect = () => {
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return; // kept until the page is tapped, so the buttons can use it
      const range = sel.getRangeAt(0);
      const boxOf = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>(`.${styles.pdfPage}`);
      const box = boxOf(range.startContainer);
      const layer = box?.querySelector('.textLayer');
      if (!box || !layer || box !== boxOf(range.endContainer) || !stageRef.current?.contains(box)) return setPicked(null);
      const upTo = (node: Node, offset: number) => {
        const r = document.createRange();
        r.setStart(layer, 0);
        r.setEnd(node, offset);
        return r.toString().length;
      };
      const start = upTo(range.startContainer, range.startOffset);
      const end = upTo(range.endContainer, range.endOffset);
      const text = range.toString().replace(/\s+/g, ' ').trim();
      setPicked(text && end > start ? { page: Number(box.dataset.page), start, end, text: text.slice(0, 2000) } : null);
    };
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, []);
  useEffect(() => setPicked(null), [page]);

  const highlightPicked = async (color: Colour, withNote: boolean) => {
    if (!picked) return;
    const created = await add({ kind: 'highlight', position: pdfMarkPosition(picked.page, picked.start, picked.end), excerpt: picked.text, color });
    document.getSelection()?.removeAllRanges();
    setPicked(null);
    if (created && withNote) setShowMarks({ editId: created.id });
  };

  const [visitMatch,setVisitMatch]=useState<{id:number;page:number;start:number;end:number}|null>(null);
  // Draw highlights, and the words of the last search, over the pages on the stage.
  useEffect(() => {
    for (const box of Array.from(stageRef.current?.querySelectorAll<HTMLElement>(`.${styles.pdfPage}`) ?? [])) {
      const n = Number(box.dataset.page);
      const layer = box.querySelector('.textLayer');
      const paint = box.querySelector(`.${styles.pageMarks}`);
      if (!layer || !paint) continue;
      const ranges: { start: number; end: number; cls: string; bg?: string }[] = [];
      for (const m of marks) {
        if(m.id===visitMark?.id)continue; // the linked mark is painted only after verification
        const at = m.kind === 'highlight' ? parsePdfMark(m.position) : null;
        if (at?.page === n && at.start !== null && at.end !== null) ranges.push({ start: at.start, end: at.end, cls: styles.pageHighlight, bg: COLOURS[colourOf(m)].css });
      }
      if(visitMark&&visitMatch?.id===visitMark.id&&visitMatch.page===n)ranges.push({...visitMatch,cls:styles.pageFound});
      if (found) for (const f of findMatches(layer.textContent ?? '', found)) ranges.push({ ...f, cls: styles.pageFound });
      paintRanges(box, layer, paint, ranges);
    }
  }, [marks, found, shown,visitMark,visitMatch]);

  const visitPdf=useRef<{mark:Mark;done:boolean}|null>(null);
  useEffect(()=>{
    if(!pdf||!visitMark){visitPdf.current=null;setVisitMatch(null);return;}
    if(visitPdf.current?.mark===visitMark)return;
    visitPdf.current={mark:visitMark,done:false};
    const at=parsePdfMark(visitMark.position);
    if(!at||!Number.isSafeInteger(at.page)||at.page<1||at.page>pdf.numPages){visitPdf.current.done=true;onVisitResult?.('changed');return;}
    changeMode(false);
    setPage(at.page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pdf,visitMark]);
  useEffect(()=>{
    const pending=visitPdf.current;
    if(!pdf||reflow||!visitMark||!pending||pending.done||pending.mark!==visitMark)return;
    const at=parsePdfMark(visitMark.position);
    if(!at||at.page!==page)return;
    const box=stageRef.current?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    const layer=box?.querySelector('.textLayer');
    if(!box||!layer)return;
    pending.done=true;
    if(visitMark.kind==='bookmark'&&at.start===null){onVisitResult?.('found');return;}
    const span=at.start!==null&&at.end!==null?verifiedSpan(layer.textContent??'',at.start,at.end,visitMark.excerpt):null;
    const range=span&&rangeIn(layer,span.start,span.end);
    if(!range||!range.getClientRects().length){onVisitResult?.('changed');return;}
    if(span)setVisitMatch({id:visitMark.id,page,...span});
    const stage=stageRef.current;
    if(stage)stage.scrollBy({top:range.getBoundingClientRect().top-stage.getBoundingClientRect().top-stage.clientHeight/2,behavior:'instant'});
    onVisitResult?.('found');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pdf,visitMark,page,shown,reflow]);

  // Search: page by page through the text, results as they come.
  const runSearch = useCallback<SearchRun<number>>(
    async (query, foundSome, progress, signal) => {
      if (!pdf) return;
      for (let n = 1; n <= pdf.numPages && !signal.aborted; n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        const text = content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? ' ' : '') : '')).join('');
        foundSome(findMatches(text, query).map((m) => ({ label: `Page ${n}`, excerpt: snippet(text, m.start, m.end, 50), target: n })));
        if (n % 10 === 0) progress(`Searching… page ${n} of ${pdf.numPages}`);
      }
    },
    [pdf],
  );
  // Read aloud: page by page from this one, turning to each page as it starts.
  const speechSource = useCallback((): AsyncIterator<SpeechChunk> => {
    const from = pageRef.current;
    return (async function* () {
      if (!pdf) return;
      for (let n = from; n <= pdf.numPages; n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        const text = content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? ' ' : '') : '')).join('');
        if (text.trim()) yield { text, show: () => setPage(n) }; // a scanned page has no text: skipped
      }
    })();
  }, [pdf]);
  const stopListening = useCallback(() => setListening(null), []);

  const toggleBookmark = async () => {
    if (bookmarksHere.length) for (const m of bookmarksHere) await remove(m.id);
    else await add({ kind: 'bookmark', position: String(page), excerpt: `Page ${page}` });
  };

  if (error) return <p className={styles.message}>{error}</p>;

  return (
    <div className={styles.layout}>
      <div className={styles.reader}>
        <div
          ref={stageRef}
          hidden={reflow}
          className={`${styles.stage} ${reflow ? reflowStyles.hideCanvas : ''} ${dark ? styles.dark : ''} ${zoom > 1 ? styles.zoomed : ''} ${turning ? styles.turning : ''}`}
          onPointerDownCapture={() => (hadSelection.current = !document.getSelection()?.isCollapsed)}
          onClick={(e) => {
            // A click that ends selecting text, or one that clears a selection, neither turns the page nor shows the toolbar.
            if (hadSelection.current || !document.getSelection()?.isCollapsed) {
              hadSelection.current = false;
              if (document.getSelection()?.isCollapsed) setPicked(null);
              return;
            }
            const r = e.currentTarget.getBoundingClientRect();
            const side = zoom > 1 ? null : tapSide((e.clientX - r.left) / r.width);
            if (side) return go(side === 'next' ? step : -step);
            // The middle (or anywhere when zoomed): one tap shows or hides the toolbar, a double tap zooms.
            if (middleTap.current) {
              clearTimeout(middleTap.current);
              middleTap.current = null;
              return setZoomIndex((z) => (z === 0 ? ZOOMS.indexOf(2) : 0));
            }
            middleTap.current = window.setTimeout(() => {
              middleTap.current = null;
              setChromeHidden((h) => !h);
            }, DOUBLE_TAP_MS);
          }}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              touch.current = null;
              shift(0, true);
              pinch.current = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            } else if (e.touches.length === 1 && zoom === 1 && document.getSelection()?.isCollapsed !== false) {
              touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0 };
            }
          }}
          onTouchMove={(e) => {
            const t = touch.current;
            if (!t || e.touches.length !== 1) return;
            const dx = e.touches[0].clientX - t.x;
            if (Math.abs(dx) > Math.abs(e.touches[0].clientY - t.y)) shift((t.dx = dx), false);
          }}
          onTouchEnd={(e) => {
            if (pinch.current !== null && e.touches.length < 2) {
              const a = e.changedTouches[0];
              const b = e.touches[0] ?? e.changedTouches[1];
              if (a && b) {
                const ratio = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.current;
                if (ratio > 1.15) zoomBy(ratio > 1.8 ? 2 : 1);
                else if (ratio < 0.87) zoomBy(ratio < 0.55 ? -2 : -1);
              }
              pinch.current = null;
              return;
            }
            const t = touch.current;
            touch.current = null;
            if (!t || e.touches.length) return;
            const end = e.changedTouches[0];
            const turn = swipeTurn({ dx: end.clientX - t.x, dy: end.clientY - t.y, ms: Date.now() - t.t, width: e.currentTarget.clientWidth });
            const atEnd = turn === 'next' ? page + step > (pdf?.numPages ?? 0) : turn === 'prev' && page === 1;
            if (turn && !atEnd) {
              e.preventDefault(); // no click (tap) after a swipe
              shift(0, false);
              go(turn === 'next' ? step : -step);
            } else shift(0, true);
          }}
        >
          {!pdf && <p className={styles.message}>Opening…</p>}
        </div>
        {pdf && reflow && <PdfReflowPage
          pdf={pdf} page={page} dark={dark} sizeIndex={reflowSize} setSizeIndex={setReflowSize}
          wide={reflowWide} setWide={setReflowWide} onPage={setPage}
          onOriginal={() => changeMode(false)} onAuthError={onAuthError}
        />}
        {pdf && (
          <div className={`${styles.footerBar} ${chromeHidden ? styles.chromeHidden : ''}`}>
            {outline.length > 0 && (
              <button onClick={panel.toggle} aria-pressed={panel.docked}>
                Contents
              </button>
            )}
            <Scrubber
              value={page}
              min={1}
              max={pdf.numPages}
              label="Page"
              format={(v) => `Page ${v}${!reflow && spread && v < pdf.numPages ? `–${v + 1}` : ''} of ${pdf.numPages}`}
              onJump={jumpTo}
            />
            <button className={reflowStyles.modeButton} onClick={() => changeMode(!reflow)} aria-label={reflow ? 'Show original PDF' : 'Open text reading view'}>
              {reflow ? 'Original PDF' : 'Text view'}
            </button>
            {!reflow && <>
              <button onClick={chooseSpread} aria-label={spread ? 'Show one page at a time' : 'Show two pages side by side'}>
                {spread ? '1 page' : '2 pages'}
              </button>
              <button onClick={() => zoomBy(-1)} disabled={zoomIndex === 0} aria-label="Zoom out">
                −
              </button>
              <button onClick={() => zoomBy(1)} disabled={zoomIndex === ZOOMS.length - 1} aria-label="Zoom in">
                +
              </button>
            </>}
            <button
              onClick={() => {
                localStorage.setItem(THEME_KEY, dark ? 'light' : 'dark');
                setDark(!dark);
              }}
            >
              {dark ? 'Light' : 'Dark'}
            </button>
            <button onClick={toggleBookmark} aria-pressed={bookmarksHere.length > 0} aria-label="Bookmark this page">
              🔖
            </button>
            <button
              onClick={() => {
                setFound('');
                setSearching(true);
              }}
              aria-label="Search in book"
            >
              Search
            </button>
            <KeepAwakeButton />
            {(speechOk || natural) && (
              <button onClick={() => setListening(l => (l ? null : natural ? 'natural' : 'device'))} aria-pressed={Boolean(listening)} title={natural ? 'Listen with the private natural voice, from this page' : 'Read aloud from this page'}>
                Listen
              </button>
            )}
            <button onClick={() => setShowMarks({ editId: null })}>Notes</button>
          </div>
        )}
        {!reflow && picked && (
          <div className={styles.selectionBar} role="toolbar" aria-label="Selected text" onMouseDown={(e) => e.preventDefault()}>
            <HighlightButtons onHighlight={highlightPicked} />
            {canLookUp(picked.text) && (
              <button
                onClick={() => {
                  setLookingUp(picked.text);
                  document.getSelection()?.removeAllRanges();
                  setPicked(null);
                }}
              >
                Look up
              </button>
            )}
            {canExplainPassage(picked.text) && (
              <button
                onClick={() => {
                  setExplaining(picked.text);
                  document.getSelection()?.removeAllRanges();
                  setPicked(null);
                }}
              >
                Explain
              </button>
            )}
            <button
              onClick={() => {
                document.getSelection()?.removeAllRanges();
                setPicked(null);
              }}
              aria-label="Cancel"
            >
              ✕
            </button>
          </div>
        )}
        {lookingUp && <LookUp text={lookingUp} onClose={() => setLookingUp(null)} />}
        {listening && <BookListen voice={listening} source={speechSource} onClose={stopListening} title={title} onDevice={speechOk ? () => setListening('device') : undefined} />}
        {explaining && <BookExplain bookId={bookId} passage={explaining} onClose={() => setExplaining(null)} />}
        {back !== null && back !== page && (
          <div className={styles.backPill} role="group" aria-label="Back after a jump">
            <button onClick={() => jumpTo(back)}>← Back to page {back}</button>
            <button onClick={() => setBack(null)} aria-label="Hide back button">
              ✕
            </button>
          </div>
        )}

        {showMarks && (
          <Marks
            marks={sortedMarks}
            editId={showMarks.editId}
            onGo={(m) => {
              changeMode(false);
              jumpTo(Math.min(pdf?.numPages ?? 1, Math.max(1, parsePdfMark(m.position)?.page ?? 1)));
            }}
            onSetNote={setNote}
            onSetColor={setColor}
            onRemove={remove}
            onClose={() => setShowMarks(null)}
            title={title}
            where={(m) => (parsePdfMark(m.position) ? `Page ${parsePdfMark(m.position)!.page}` : null)}
          />
        )}
        {searching && (
          <BookSearch
            run={runSearch}
            onPick={(hit, query) => {
              changeMode(false); // search highlights use original PDF text-layer offsets
              setFound(query);
              setSearching(false);
              jumpTo(hit.target);
            }}
            onClose={() => {
              setFound('');
              setSearching(false);
            }}
          />
        )}
        {problem && (
          <div className={styles.toast} role="status">
            {problem}
          </div>
        )}
        {panel.overlay && (
          <Contents entries={outline} onPick={(d) => void openDest(d).catch(() => {})} onClose={panel.closeOverlay} activeIndex={activeSection} />
        )}
      </div>
      {panel.docked && outline.length > 0 && (
        <Contents docked entries={outline} onPick={(d) => void openDest(d).catch(() => {})} onClose={panel.toggle} activeIndex={activeSection} />
      )}
    </div>
  );
}

/** Coloured boxes over the given character ranges of a page's text layer. */
function paintRanges(box: HTMLElement, layer: Element, paint: Element, ranges: { start: number; end: number; cls: string; bg?: string }[]) {
  paint.replaceChildren();
  if (!ranges.length) return;
  const nodes: [Text, number][] = [];
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  let pos = 0;
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    nodes.push([t, pos]);
    pos += t.length;
  }
  const origin = box.getBoundingClientRect();
  for (const { start, end, cls, bg } of ranges)
    for (const [t, at] of nodes) {
      if (at + t.length <= start || at >= end) continue;
      const r = document.createRange();
      r.setStart(t, Math.max(0, start - at));
      r.setEnd(t, Math.min(t.length, end - at));
      for (const rect of Array.from(r.getClientRects())) {
        const d = document.createElement('div');
        d.className = cls;
        d.style.cssText = `left:${rect.left - origin.left}px;top:${rect.top - origin.top}px;width:${rect.width}px;height:${rect.height}px`;
        if (bg) d.style.background = bg;
        paint.append(d);
      }
    }
}
