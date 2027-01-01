'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Book as EpubBook, Contents as EpubContents, EpubCFI, Rendition } from 'epubjs';
import { LookUp } from '@/components/LookUp';
import { ImageZoom, NotePopup } from '@/components/Overlays';
import { isNoteLink, linkFacts, noteElement, noteText } from '@/lib/footnotes';
import { HighlightButtons } from '@/components/HighlightButtons';
import { COLOURS, colourOf, type Colour } from '@/lib/highlights';
import { KeepAwakeButton } from '@/components/KeepAwakeButton';
import { canReadAloud } from '@/components/ReadAloud';
import { BookListen, useNaturalVoice, type BookVoice } from '@/components/BookListen';
import { BookExplain, canExplainPassage } from '@/components/BookExplain';
import type { SpeechChunk } from '@/lib/read-aloud';
import { canLookUp } from '@/lib/look-up';
import styles from './Reader.module.css';
import { ALIGN_CSS, FONTS, LINE_HEIGHT, PALETTE, Settings, WIDTH_PX, chapterMinutesLeft } from '@/lib/reading';
import { ReadingSettings, useReadingSettings } from './ReadingSettings';
import { tapSide } from '@/lib/tap';
import { ContentsEntry, flattenContents } from '@/lib/contents';
import { Contents, Scrubber, useContentsPanel } from './Contents';
import { Marks } from './Marks';
import { useMarks } from '@/lib/useMarks';
import type { Mark } from '@/lib/api';
import type {VisitStatus} from '@/lib/useVaultVisit';
import {agreesWithExcerpt} from '@/lib/vault-visit';
import { findMatches, snippet } from '@/lib/text-search';
import { BookSearch, type SearchRun } from './BookSearch';

type Props = {
  bookId: number;
  /** For exported highlights. */
  title?: string;
  data: ArrayBuffer;
  startPosition: string | null;
  visitMark?:Mark|null;
  onVisitResult?:(status:VisitStatus)=>void;
  onLocation: (position: string, percent: number) => void;
};

/** Text size, font, line spacing and theme inside the book's pages (width is the page area, set on the host). */
function applySettings(rendition: Rendition, s: Settings, theme: keyof typeof PALETTE) {
  rendition.themes.select(theme);
  rendition.themes.fontSize(`${s.size}%`);
  rendition.themes.override('font-family', FONTS[s.font]);
  rendition.themes.override('line-height', String(LINE_HEIGHT[s.spacing]));
  for (const c of rendition.getContents() as unknown as EpubContents[]) alignIn(c.document, s.align);
}

// Alignment goes on the paragraphs themselves: books set their own, which a rule on <body> would not beat.
// shortcut: Left also lines up a book's centred paragraphs (verse, epigraphs); upgrade by skipping centred classes.
function alignIn(doc: Document, align: Settings['align']) {
  const a = ALIGN_CSS[align];
  let tag = doc.getElementById('reader-align');
  if (!tag) {
    tag = doc.createElement('style');
    tag.id = 'reader-align';
    doc.head.append(tag);
  }
  tag.textContent = `p, li, dd, blockquote { text-align: ${a.textAlign} !important; hyphens: ${a.hyphens} !important; -webkit-hyphens: ${a.hyphens} !important; }`;
}

const bodyOf = (t: keyof typeof PALETTE) => ({ body: { background: PALETTE[t].background, color: PALETTE[t].color } });

const HIGHLIGHT_STYLE = { fill: '#f5c400', 'fill-opacity': '0.35', 'mix-blend-mode': 'multiply' };

export default function EpubReader({ bookId, title, data, startPosition, onLocation, visitMark, onVisitResult }: Props) {
  const { marks, add, setNote, setColor, remove, problem } = useMarks(`books/${bookId}`);
  const [showMarks, setShowMarks] = useState<{ editId: number | null } | null>(null);
  const [searching, setSearching] = useState(false);
  const foundMark = useRef<string | null>(null); // the search result jumped to, marked until the next search
  // The page on screen, as the CFIs where it starts and ends, and the chapter file it is in.
  const [here, setHere] = useState<{ start: string; end: string; href: string } | null>(null);
  const [selection, setSelection] = useState<{ cfiRange: string; text: string; contents: EpubContents } | null>(null);
  const [lookingUp, setLookingUp] = useState<string | null>(null);
  const [footnote, setFootnote] = useState<{ text: string; go: string } | null>(null);
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);

  // A tap in the book: a footnote link opens the note in a pop-up (loading its chapter if it's elsewhere);
  // a picture opens on its own. Anything else goes on to the book's own handling.
  const bookClick = useRef<(e: MouseEvent, doc: Document, sectionHref: string) => void>(() => {});
  bookClick.current = (e, doc, sectionHref) => {
    const el = e.target as Element;
    if (doc.getSelection()?.toString()) return;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const a = el.closest('a');
    if (a) {
      const href = a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '';
      const at = href.indexOf('#');
      if (at < 0 || /^[a-z][a-z+.-]*:/i.test(href)) return; // another chapter's start, or a web link
      const id = decodeURIComponent(href.slice(at + 1));
      const file = href.slice(0, at);
      const path = file ? decodeURIComponent(new URL(file, `https://book.invalid/${sectionHref}`).pathname.slice(1)) : sectionHref;
      const go = `${path}#${id}`;
      if (path === sectionHref) {
        const target = doc.getElementById(id);
        if (!target || !isNoteLink(linkFacts(a, target))) return;
        stop();
        setFootnote({ text: noteText(noteElement(target).textContent ?? ''), go });
        return;
      }
      // In another chapter: look there first, then either show the note or go where the link points.
      stop();
      const book = bookRef.current;
      const section = book?.spine.get(path) as unknown as { load: (l: unknown) => Promise<unknown>; document: Document } | undefined;
      if (!book || !section) return jump(go);
      void section
        .load(book.load.bind(book))
        .then(() => {
          const target = section.document.getElementById(id);
          if (target && isNoteLink(linkFacts(a, target))) setFootnote({ text: noteText(noteElement(target).textContent ?? ''), go });
          else jump(go);
        })
        .catch(() => jump(go));
      return;
    }
    if (el.localName === 'img' || el.localName === 'image') {
      const src = (el as HTMLImageElement).currentSrc || el.getAttribute('src') || el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
      if (!src) return;
      // A tap near the edge still turns the page, even on a picture: on a comic page, every tap lands on one.
      const frameLeft = (doc.defaultView?.frameElement as Element | null)?.getBoundingClientRect().left ?? 0;
      const r = hostRef.current?.getBoundingClientRect();
      if (r && tapSide((frameLeft + e.clientX - r.left) / r.width)) return;
      stop();
      setZoom({ src, alt: el.getAttribute('alt') ?? '' });
    }
  };
  // Where the reader was before the last jump (contents, slider, search, a note), to go back to.
  const [back, setBack] = useState<{ cfi: string; label: string } | null>(null);
  const [listening, setListening] = useState<BookVoice | null>(null);
  const natural = useNaturalVoice();
  const [explaining, setExplaining] = useState<string | null>(null);
  const [speechOk, setSpeechOk] = useState(false);
  useEffect(() => setSpeechOk(canReadAloud()), []);
  const [ready, setReady] = useState(false);
  const cfiRef = useRef<EpubCFI | null>(null);
  const drawn = useRef(new Map<string, string>()); // "highlight id:colour" -> CFI range drawn on the page
  const hostRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const bookRef = useRef<EpubBook | null>(null);
  const [toc, setToc] = useState<ContentsEntry<string>[]>([]);
  const panel = useContentsPanel();
  const { settings, theme, change, loaded } = useReadingSettings();
  const scrolling = settings.layout === 'scroll';
  const [chapterLeft, setChapterLeft] = useState<number | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const touchX = useRef(0);
  // Read once at mount: a later prop change must not reopen the book at an old position.
  const startRef = useRef(startPosition);
  // Only a page turn by the reader is saved, never the position the book was opened at (see PdfReader).
  const navigated = useRef(false);
  const jumpingTo = useRef<string | null>(null); // a contents/slider/mark jump not yet shown
  const settingsRef = useRef({ settings, theme });
  settingsRef.current = { settings, theme };
  const onLocationRef = useRef(onLocation);
  onLocationRef.current = onLocation;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !loaded) return; // open in the saved layout, not the defaults first
    let book: EpubBook | null = null;
    let cancelled = false;
    let onKey: ((e: KeyboardEvent) => void) | null = null;
    let resizer: ResizeObserver | null = null;
    (async () => {
      const { default: ePub, EpubCFI } = await import('epubjs');
      cfiRef.current = new EpubCFI();
      book = ePub(data);
      bookRef.current = book;
      book.loaded.navigation
        .then((nav) => !cancelled && setToc(flattenContents(nav.toc, (n) => n.label, (n) => n.subitems, (n) => n.href)))
        .catch(() => {});
      const rendition = book.renderTo(
        host,
        scrolling
          ? { width: '100%', height: '100%', flow: 'scrolled', manager: 'continuous' } // chapters one after another, one long page
          : { width: '100%', height: '100%', flow: 'paginated', spread: 'auto' },
      );
      renditionRef.current = rendition;
      for (const t of ['light', 'sepia', 'dark'] as const) rendition.themes.register(t, bodyOf(t));
      applySettings(rendition, settingsRef.current.settings, settingsRef.current.theme); // from the first page
      rendition.themes.default({ body: { 'touch-action': 'manipulation' } }); // no double-tap zoom eating quick taps
      // Footnote links and pictures, caught before the book's own link handling and the tap-to-turn.
      rendition.hooks.content.register((c: EpubContents & { sectionIndex?: number }) => {
        const href = (c.sectionIndex !== undefined && bookRef.current?.spine.get(c.sectionIndex)?.href) || "";
        c.document.addEventListener('click', (e) => bookClick.current(e, c.document, href), true);
      });
      rendition.hooks.content.register((c: EpubContents) => alignIn(c.document, settingsRef.current.settings.align)); // each chapter as it loads
      // Scrolling: epub.js scrolls to the saved spot while the chapter is still in its unstyled, shorter layout, then keeps
      // that pixel offset as it grows, landing paragraphs early. While the book settles, go back to the spot on each change.
      const opened = Date.now();
      const SETTLE_MS = 3000;
      const settling = () => scrolling && !navigated.current && Date.now() - opened < SETTLE_MS;
      if (scrolling)
        rendition.hooks.content.register((c: EpubContents) => {
          const frame = c.window.frameElement;
          if (!frame) return;
          new ResizeObserver(() => settling() && startRef.current && rendition.display(startRef.current).catch(() => {})).observe(frame);
        });

      // The book is drawn in an iframe, so taps and swipes on the text arrive as rendition events, not on the host div.
      let swipeX = 0;
      rendition.on('touchstart', (e: TouchEvent) => (swipeX = e.changedTouches[0].clientX));
      rendition.on('touchend', (e: TouchEvent) => {
        const dx = e.changedTouches[0].clientX - swipeX;
        if (!scrolling && Math.abs(dx) > 50) turn(dx < 0 ? 'next' : 'prev');
      });
      // Selecting text offers to highlight it.
      rendition.on('selected', (cfiRange: string, contents: EpubContents) => {
        const text = contents.window.getSelection()?.toString().replace(/\s+/g, ' ').trim();
        if (text) setSelection({ cfiRange, text: text.slice(0, 2000), contents });
      });
      rendition.on('click', (e: MouseEvent) => {
        if ((e.target as Element | null)?.closest?.('a')) return; // a link, not a page turn
        if (e.view?.getSelection()?.toString()) return; // the reader is selecting text
        setSelection(null);
        // The iframe can be wider than the screen (one column per page), so measure from where it sits on screen.
        const frameLeft = (e.view?.frameElement as Element | null)?.getBoundingClientRect().left ?? 0;
        const r = host.getBoundingClientRect();
        const side = tapSide((frameLeft + e.clientX - r.left) / r.width);
        if (side && !scrolling) turn(side); // scrolling: a tap is just a tap
      });

      let locationsReady = false;
      let locations: string[] = [];
      let current: string | null = null;
      let lastReported: string | null = null; // a re-layout (e.g. resize) re-fires 'relocated' at the same spot
      const report = () => {
        if (!current || !locationsReady || !book) return;
        const pct = book.locations.percentageFromCfi(current);
        setPercent(pct);
        setChapterLeft(chapterMinutesLeft(locations, book.locations.locationFromCfi(current) as unknown as number));
        if (navigated.current && current !== lastReported) {
          lastReported = current;
          onLocationRef.current(current, pct);
        }
      };
      rendition.on('relocated', (location: { start: { cfi: string; href: string }; end: { cfi: string } }) => {
        current = location.start.cfi;
        setHere({ start: location.start.cfi, end: location.end.cfi, href: location.start.href });
        report();
      });
      onKey = (e: KeyboardEvent) => {
        if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return; // typing a search or a note
        if (e.key === 'ArrowRight' || e.key === 'PageDown') turn('next');
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn('prev');
      };
      rendition.on('keyup', onKey); // key presses inside the book's iframe
      window.addEventListener('keyup', onKey);

      try {
        await rendition.display(startRef.current || undefined);
      } catch {
        await rendition.display(); // a saved position from an older edition of the file: start at the beginning
      }
      if (!cancelled) setReady(true);
      if (scrolling) {
        // Scrolling is moving through the book, as a page turn is. Not while it settles: epub.js filling in the
        // chapters around the opening spot (and the re-anchoring above) mustn't save over another device's place.
        host.querySelector('.epub-container')?.addEventListener('scroll', () => Date.now() - opened > SETTLE_MS && (navigated.current = true), { passive: true });
      }
      // Re-lay the pages when the book area changes width (contents shown or hidden, window resized).
      let last = `${host.clientWidth}x${host.clientHeight}`;
      resizer = new ResizeObserver(() => {
        const size = `${host.clientWidth}x${host.clientHeight}`;
        if (size === last || !host.clientWidth) return;
        last = size;
        const at = jumpingTo.current ?? (scrolling ? current : null); // before the resize moves it
        rendition.resize(host.clientWidth, host.clientHeight);
        // epubjs re-lays the pages at where it last was: a jump still on its way there would be undone.
        // Scrolling keeps its pixel offset while the text rewraps, so it would drift: go back to the same words.
        if (at) rendition.display(at).catch(() => {});
      });
      resizer.observe(host);
      // Percentages need generated locations; that can take a few seconds on a long book, so it runs after first display.
      await book.locations.generate(1600);
      if (cancelled) return;
      locations = JSON.parse(book.locations.save());
      locationsReady = true;
      report();
    })().catch(() => !cancelled && setError('Could not open this EPUB.'));
    return () => {
      cancelled = true;
      if (onKey) window.removeEventListener('keyup', onKey);
      resizer?.disconnect();
      // Switching pages/scroll rebuilds the view: open it again where the reader is now.
      const at = (renditionRef.current?.location as { start?: { cfi?: string } } | undefined)?.start?.cfi;
      if (at) startRef.current = at;
      book?.destroy();
      renditionRef.current = null;
      bookRef.current = null;
      drawn.current.clear();
      setReady(false);
    };
  }, [data, scrolling, loaded]);

  useEffect(() => {
    if (renditionRef.current) applySettings(renditionRef.current, settings, theme);
  }, [settings, theme]);


  const [verifiedVisit,setVerifiedVisit]=useState<Mark|null>(null);
  // Draw saved highlights on the book, and take deleted ones off it.
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!ready || !rendition) return;
    // Keyed by id and colour, so a recoloured highlight is taken off and drawn again.
    const highlights = new Map(marks.filter((m) => m.kind === 'highlight'&&(m.id!==visitMark?.id||verifiedVisit===visitMark)).map((m) => [`${m.id}:${colourOf(m)}`, m.position]));
    for (const [id, cfi] of drawn.current)
      if (!highlights.has(id)) {
        rendition.annotations.remove(cfi, 'highlight');
        drawn.current.delete(id);
      }
    for (const [id, cfi] of highlights)
      if (!drawn.current.has(id)) {
        try {
          const fill = COLOURS[id.split(':')[1] as Colour].fill;
          rendition.annotations.highlight(cfi, { id }, () => setShowMarks({ editId: null }), 'reader-highlight', { ...HIGHLIGHT_STYLE, fill });
          drawn.current.set(id, cfi);
        } catch {
          // a highlight saved against another edition of the file: listed, not drawn
        }
      }
  }, [marks, ready,visitMark,verifiedVisit]);

  useEffect(()=>{
    const book=bookRef.current,rendition=renditionRef.current;
    if(!ready||!visitMark||!book||!rendition)return;
    let live=true;
    const target=visitMark.position;
    (async()=>{
      try{
        // Never let an arbitrary string become an epub.js URL or silently accept a shifted highlight.
        if(!target.startsWith('epubcfi(')||!target.endsWith(')')||target.length>2000)throw Error();
        const range=await book.getRange(target);
        if(!range||(visitMark.kind==='highlight'&&!agreesWithExcerpt(range.toString(),visitMark.excerpt)))throw Error();
        if(!live)return;
        await rendition.display(target);
        if(live){setVerifiedVisit(visitMark);onVisitResult?.('found');}
      }catch{if(live)onVisitResult?.('changed');}
    })();
    return()=>{live=false;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ready,visitMark]);

  const compare = useCallback((a: string, b: string) => {
    try {
      return cfiRef.current?.compare(a, b) ?? 0;
    } catch {
      return 0;
    }
  }, []);

  const sortedMarks = useMemo(() => [...marks].sort((a, b) => compare(a.position, b.position)), [marks, compare]);
  const bookmarksHere = useMemo(
    () => (here ? marks.filter((m) => m.kind === 'bookmark' && compare(m.position, here.start) >= 0 && compare(m.position, here.end) <= 0) : []),
    [marks, here, compare],
  );

  // The chapter a position is in, from the table of contents: marked in the contents, and the label of a bookmark.
  const chapterIndex = (href: string) => {
    const file = (h: string) => h.split('#')[0];
    return toc.findIndex((e) => file(e.target) === file(href) || file(href).endsWith('/' + file(e.target)) || file(e.target).endsWith('/' + file(href)));
  };
  const chapterOf = (href: string) => toc[chapterIndex(href)]?.label;
  const activeChapter = here ? chapterIndex(here.href) : -1;

  const toggleBookmark = async () => {
    if (!here) return;
    if (bookmarksHere.length) for (const m of bookmarksHere) await remove(m.id);
    else await add({ kind: 'bookmark', position: here.start, excerpt: chapterOf(here.href) ?? (percent === null ? '' : `${Math.round(percent * 100)}%`) });
  };

  const highlightSelection = async (color: Colour, withNote: boolean) => {
    if (!selection) return;
    const created = await add({ kind: 'highlight', position: selection.cfiRange, excerpt: selection.text, color });
    selection.contents.window.getSelection()?.removeAllRanges();
    setSelection(null);
    if (created && withNote) setShowMarks({ editId: created.id });
  };

  const goToMark = (m: Mark) => jump(m.position);

  // Read aloud: paragraph by paragraph from the top of this page, through the following chapters, turning pages along.
  const hereRef = useRef(here);
  hereRef.current = here;
  const speechSource = useCallback((): AsyncIterator<SpeechChunk> => {
    const book = bookRef.current;
    const start = hereRef.current;
    return (async function* () {
      if (!book) return;
      type Section = { href: string; load: (l: unknown) => Promise<unknown>; document: Document; cfiFromElement: (el: Element) => string };
      const sections: Section[] = [];
      book.spine.each((s: Section) => sections.push(s));
      const first = Math.max(0, start ? sections.findIndex((s) => s.href === start.href) : 0);
      const sel = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, pre, td, dd, dt';
      for (const section of sections.slice(first)) {
        await section.load(book.load.bind(book));
        const blocks = [...section.document.querySelectorAll(sel)].filter((el) => !el.parentElement?.closest(sel) && el.textContent?.trim());
        for (const el of blocks) {
          let cfi: string;
          try {
            cfi = section.cfiFromElement(el);
          } catch {
            continue;
          }
          // In the first chapter, start at the paragraph the page starts in (the one that ends on this page).
          if (section === sections[first] && start && blocks[blocks.indexOf(el) + 1] && cfiRef.current) {
            try {
              const nextCfi = section.cfiFromElement(blocks[blocks.indexOf(el) + 1]);
              if (cfiRef.current.compare(nextCfi, start.start) <= 0) continue;
            } catch {
              // can't place it: read it
            }
          }
          yield { text: el.textContent ?? '', show: () => void renditionRef.current?.display(cfi).catch(() => {}) };
        }
      }
    })();
  }, []);
  const stopListening = useCallback(() => setListening(null), []);

  // Search: chapter by chapter, each loaded on its own (not shown), matched in its text.
  const runSearch: SearchRun<string> = async (query, foundSome, progress, signal) => {
    const book = bookRef.current;
    if (!book) return;
    const sections: { href: string; load: (l: unknown) => Promise<unknown>; unload: () => void; document: Document; cfiFromRange: (r: Range) => string }[] = [];
    book.spine.each((s: (typeof sections)[number]) => sections.push(s));
    for (const [i, section] of sections.entries()) {
      if (signal.aborted) return;
      await section.load(book.load.bind(book));
      const nodes: [Text, number][] = [];
      let text = '';
      const walk = section.document.createTreeWalker(section.document.body ?? section.document, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
        nodes.push([t, text.length]);
        text += t.data;
      }
      // An offset in the chapter's text, as a point in the text node that holds it.
      const point = (at: number) => {
        let k = nodes.length - 1;
        while (k > 0 && nodes[k][1] > at) k--;
        return [nodes[k][0], Math.min(nodes[k][0].length, at - nodes[k][1])] as const;
      };
      const label = chapterOf(section.href) ?? `Part ${i + 1}`;
      const hits = findMatches(text, query).flatMap((m) => {
        try {
          const range = section.document.createRange();
          range.setStart(...point(m.start));
          range.setEnd(...point(m.end));
          return [{ label, excerpt: snippet(text, m.start, m.end, 50), target: section.cfiFromRange(range) }];
        } catch {
          return [];
        }
      });
      section.unload();
      foundSome(hits);
      progress(`Searching… ${i + 1} of ${sections.length}`);
    }
  };
  const clearFound = () => {
    if (foundMark.current) renditionRef.current?.annotations.remove(foundMark.current, 'underline');
    foundMark.current = null;
  };

  if (error) return <p className={styles.message}>{error}</p>;

  // A jump from the contents or the slider is the reader moving on, so it is saved like a page turn.
  function jump(target: string) {
    const from = hereRef.current;
    if (from) setBack({ cfi: from.start, label: chapterOf(from.href) ?? 'where you were' });
    navigated.current = true;
    jumpingTo.current = target;
    renditionRef.current
      ?.display(target)
      .catch(() => {})
      .finally(() => jumpingTo.current === target && (jumpingTo.current = null));
  }

  function turn(direction: 'next' | 'prev') {
    navigated.current = true;
    if (direction === 'next') renditionRef.current?.next();
    else renditionRef.current?.prev();
  }

  const p = PALETTE[theme];
  // The whole reading area takes the theme, not just the pages, so Sepia isn't a beige box in a grey page.
  const themeVars = { '--bg': p.background, '--bg-alt': p.bgAlt, '--text': p.color, '--text-muted': p.muted, '--border': p.border, '--accent': p.accent, background: p.background, color: p.color } as CSSProperties;

  return (
    <div className={styles.layout} style={themeVars}>
      <div className={styles.reader}>
        <div className={styles.controls}>
          {toc.length > 0 && (
            <button onClick={panel.toggle} aria-pressed={panel.docked}>
              Contents
            </button>
          )}
          <ReadingSettings settings={settings} change={change} showLayout />
          <button onClick={() => turn('prev')} aria-label="Previous page">
            ←
          </button>
          <button onClick={() => turn('next')} aria-label="Next page">
            →
          </button>
          <button onClick={toggleBookmark} aria-pressed={bookmarksHere.length > 0} aria-label="Bookmark this page" disabled={!here}>
            🔖
          </button>
          <button
            onClick={() => {
              clearFound();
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
        <div
          ref={hostRef}
          className={styles.epub}
          style={{ maxWidth: WIDTH_PX[settings.width] + 80 }}
          onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - touchX.current;
            if (!scrolling && Math.abs(dx) > 50) turn(dx < 0 ? 'next' : 'prev');
          }}
        />
        {percent === null ? (
          <div className={styles.footer}>Preparing…</div>
        ) : (
          <div className={styles.footerBar}>
            <Scrubber
              value={Math.round(percent * 1000)}
              min={0}
              max={1000}
              label="Position in book"
              format={(v) => `${Math.round(v / 10)}%`}
              onJump={(v) => {
                const cfi = bookRef.current?.locations.cfiFromPercentage(v / 1000);
                if (cfi) jump(cfi);
              }}
            />
            {chapterLeft !== null && <span className={styles.chapterLeft}>{chapterLeft} min left in chapter</span>}
          </div>
        )}
        {panel.overlay && <Contents entries={toc} onPick={jump} onClose={panel.closeOverlay} activeIndex={activeChapter} />}
        {selection && (
          <div className={styles.selectionBar} role="toolbar" aria-label="Selected text">
            <HighlightButtons onHighlight={highlightSelection} />
            {canLookUp(selection.text) && (
              <button onClick={() => (setLookingUp(selection.text), setSelection(null))}>Look up</button>
            )}
            {canExplainPassage(selection.text) && (
              <button onClick={() => (setExplaining(selection.text), setSelection(null))}>Explain</button>
            )}
            <button onClick={() => setSelection(null)} aria-label="Cancel">
              ✕
            </button>
          </div>
        )}
        {lookingUp && <LookUp text={lookingUp} onClose={() => setLookingUp(null)} />}
        {footnote && <NotePopup text={footnote.text} onGo={() => jump(footnote.go)} onClose={() => setFootnote(null)} />}
        {zoom && <ImageZoom src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
        {listening && <BookListen voice={listening} source={speechSource} onClose={stopListening} title={title} onDevice={speechOk ? () => setListening('device') : undefined} />}
        {explaining && <BookExplain bookId={bookId} passage={explaining} onClose={() => setExplaining(null)} />}
        {back && (
          <div className={styles.backPill} role="group" aria-label="Back after a jump">
            <button onClick={() => jump(back.cfi)}>← Back to {back.label}</button>
            <button onClick={() => setBack(null)} aria-label="Hide back button">
              ✕
            </button>
          </div>
        )}

        {searching && (
          <BookSearch
            run={runSearch}
            onPick={(hit) => {
              setSearching(false);
              clearFound();
              jump(hit.target);
              try {
                renditionRef.current?.annotations.underline(hit.target, {}, undefined, 'reader-found', { stroke: '#e07000', 'stroke-width': '2px' });
                foundMark.current = hit.target;
              } catch {
                // not drawable: the jump alone shows the place
              }
            }}
            onClose={() => setSearching(false)}
          />
        )}
        {showMarks && (
          <Marks
            marks={sortedMarks}
            editId={showMarks.editId}
            onGo={goToMark}
            onSetNote={setNote}
            onSetColor={setColor}
            onRemove={remove}
            onClose={() => setShowMarks(null)}
            title={title}
            where={(m) => {
              try {
                const href = bookRef.current?.spine.get(m.position)?.href;
                return (href && chapterOf(href)) || null;
              } catch {
                return null;
              }
            }}
          />
        )}
        {problem && (
          <div className={styles.toast} role="status">
            {problem}
          </div>
        )}
      </div>
      {panel.docked && toc.length > 0 && <Contents docked entries={toc} onPick={jump} onClose={panel.toggle} activeIndex={activeChapter} />}
    </div>
  );
}
