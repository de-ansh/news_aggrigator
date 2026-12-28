'use client';

import { keepOffline, dropOffline } from '@/lib/saved-articles';
import { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Article, fetchArticle, markArticleRead, toggleArticleStar, formatDate } from '@/lib/api';
import { FONTS, LINE_HEIGHT, LIST_KEY, PALETTE, Positions, WIDTH_PX, minutesLeft, neighbours, rememberPosition } from '@/lib/reading';
import { debounce } from '@/lib/debounce';
import { ReadingSettings, useReadingSettings } from '@/components/ReadingSettings';
import styles from './page.module.css';

const POSITIONS_KEY = 'reader.article.positions';
const MAX_POSITIONS = 300;
const READ_AT = 0.9; // marked read once the reader gets this far, not on opening

const readPositions = (): Positions => {
  try {
    const v = JSON.parse(localStorage.getItem(POSITIONS_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

export default function ArticlePage() {
  const params = useParams();
  const router = useRouter();
  const id = parseInt(params.id as string);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [fraction, setFraction] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [next, setNext] = useState<{ prev: number | null; next: number | null }>({ prev: null, next: null });
  const [nextTitle, setNextTitle] = useState<string | null>(null);
  const contentRef = useRef<HTMLElement>(null);
  const markedRead = useRef(false);
  const { settings, theme, change } = useReadingSettings();

  const loadArticle = useCallback(async () => {
    try {
      setArticle(await fetchArticle(id));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    markedRead.current = false;
    setResumed(false);
    setFraction(0);
    loadArticle();
    try {
      const ids = JSON.parse(sessionStorage.getItem(LIST_KEY) ?? '[]');
      setNext(neighbours(Array.isArray(ids) ? ids : [], id));
    } catch {
      setNext({ prev: null, next: null });
    }
  }, [id, loadArticle]);

  useEffect(() => {
    setNextTitle(null);
    if (next.next) fetchArticle(next.next).then((a) => setNextTitle(a.title)).catch(() => {});
  }, [next.next]);

  // How far through the article text the bottom of the screen is: 0 at the start, 1 at its end.
  const measure = useCallback(() => {
    const el = contentRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    if (r.height <= 0) return 1;
    return Math.min(1, Math.max(0, (window.innerHeight - r.top) / r.height));
  }, []);

  // Back to where this article was left, then follow the reader: progress bar, saved position, read at the end.
  useEffect(() => {
    if (!article) return;
    const saved = readPositions().find(([k]) => k === article.id)?.[1];
    const el = contentRef.current;
    if (saved && saved > 0.03 && saved < 0.97 && el) {
      requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        window.scrollTo({ top: window.scrollY + r.top + saved * r.height - window.innerHeight });
        setResumed(true);
      });
    }
    const save = debounce((f: number) => localStorage.setItem(POSITIONS_KEY, JSON.stringify(rememberPosition(readPositions(), article.id, f, MAX_POSITIONS))), 500);
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const f = measure();
        setFraction(f);
        save.call(f);
        if (f >= READ_AT && !markedRead.current) {
          markedRead.current = true;
          markArticleRead(article.id).catch(() => {});
        }
      });
    };
    onScroll(); // a short article that fits on screen is read once shown
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      save.flush();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [article, measure]);

  const handleStar = useCallback(async () => {
    if (!article) return;
    await toggleArticleStar(article.id);
    void (article.is_starred ? dropOffline(article.id) : keepOffline(article.id)).catch(() => {}); // saved: readable offline
    setArticle({ ...article, is_starred: article.is_starred ? 0 : 1 });
  }, [article]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.closest('[role="textbox"]'))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        router.push('/');
      } else if (e.key === 's' && article) {
        e.preventDefault();
        handleStar();
      } else if (e.key === 'n' && next.next) {
        router.push(`/article/${next.next}`);
      } else if (e.key === 'p' && next.prev) {
        router.push(`/article/${next.prev}`);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [article, router, handleStar, next]);

  const p = PALETTE[theme];
  const themeVars = {
    '--bg': p.background,
    '--bg-alt': p.bgAlt,
    '--text': p.color,
    '--text-muted': p.muted,
    '--border': p.border,
    '--accent': p.accent,
    background: p.background,
    color: p.color,
  } as CSSProperties;

  if (loading) {
    return <div className={styles.loading}>Loading...</div>;
  }

  if (!article) {
    return (
      <div className={styles.loading}>
        <p>Article not found.</p>
        <p>
          <button className={styles.linkButton} onClick={() => router.push('/')}>
            ← Back to list
          </button>
        </p>
      </div>
    );
  }

  const left = article.word_count ? minutesLeft(article.word_count, fraction) : null;

  return (
    <div className={styles.container} style={themeVars}>
      <div className={styles.progress} aria-hidden>
        <div style={{ width: `${fraction * 100}%` }} />
      </div>
      <main className={styles.main} style={{ maxWidth: WIDTH_PX[settings.width] }}>
        <header className={styles.readerHeader}>
          <div className={styles.topRow}>
            <button className={styles.backBtn} onClick={() => router.push('/')}>
              ← Back to list
            </button>
            <ReadingSettings settings={settings} change={change} />
          </div>
          <h1 className={styles.title}>{article.title}</h1>
          <div className={styles.meta}>
            <span>{article.source_title}</span>
            {article.author && <span>by {article.author}</span>}
            <span>{formatDate(article.published_at)}</span>
            {article.word_count && <span>{article.word_count} words · {Math.ceil(article.word_count / 230)} min</span>}
          </div>
          <div className={styles.actions}>
            <button onClick={handleStar} title="Saved articles can be read without a connection">{article.is_starred ? '★ Saved' : '☆ Save for later'}</button>
            <a href={article.canonical_url} target="_blank" rel="noopener noreferrer">
              <button type="button">View Original</button>
            </a>
          </div>
        </header>

        {article.from_feed && (
          <p className={styles.feedNote}>
            This is the version from the site&rsquo;s feed: the page itself couldn&rsquo;t be read, so it may be shortened.{' '}
            <a href={article.canonical_url} target="_blank" rel="noopener noreferrer">
              Read the full article on the site
            </a>
          </p>
        )}
        <article
          ref={contentRef}
          className={styles.content}
          style={{ fontFamily: FONTS[settings.font], fontSize: `${1.125 * (settings.size / 100)}rem`, lineHeight: LINE_HEIGHT[settings.spacing] }}
          dangerouslySetInnerHTML={{ __html: article.clean_html || '<p>Content not available</p>' }}
        />

        <nav className={styles.after} aria-label="More to read">
          {next.next ? (
            <button className={styles.nextCard} onClick={() => router.push(`/article/${next.next}`)}>
              <span>Next article</span>
              <strong>{nextTitle ?? '…'}</strong>
            </button>
          ) : (
            <button className={styles.nextCard} onClick={() => router.push('/')}>
              <span>You&apos;re at the end of the list</span>
              <strong>Back to articles</strong>
            </button>
          )}
          {next.prev && (
            <button className={styles.prevLink} onClick={() => router.push(`/article/${next.prev}`)}>
              ← Previous article
            </button>
          )}
        </nav>
      </main>

      {left !== null && left > 0 && <div className={styles.left}>{left} min left</div>}
      {resumed && fraction < 0.97 && (
        <button className={styles.resumed} onClick={() => (window.scrollTo({ top: 0, behavior: 'smooth' }), setResumed(false))}>
          Continued where you left off · Start over
        </button>
      )}

      <div className={styles.keyboardHints}>
        <kbd>Esc</kbd> back
        <kbd>s</kbd> star
        {next.next && (
          <>
            <kbd>n</kbd> next
          </>
        )}
        {next.prev && (
          <>
            <kbd>p</kbd> previous
          </>
        )}
      </div>
    </div>
  );
}
