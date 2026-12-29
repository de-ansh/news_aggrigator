'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Article, fetchArticles, fetchSections, fetchStarredArticles, fetchGroupedArticles, GroupedSource, formatDate, getReadingTime, markAllRead, toggleArticleStar } from '@/lib/api';
import styles from './page.module.css';
import Sidebar from '@/components/Sidebar';
import MediumImport from '@/components/MediumImport';
import SaveLink from '@/components/SaveLink';
import NewsletterImport from '@/components/NewsletterImport';
import { useMe } from '@/lib/useMe';
import Link from 'next/link';
import { LIST_KEY } from '@/lib/reading';
import { bySection } from '@/lib/sections';

const PAGE_SIZE = 50;

export default function Home() {
  const me = useMe();
  const [articles, setArticles] = useState<Article[]>([]);
  // The order an opened article's "Next article" follows.
  useEffect(() => sessionStorage.setItem(LIST_KEY, JSON.stringify(articles.map((a) => a.id))), [articles]);
  const [groupedArticles, setGroupedArticles] = useState<GroupedSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread' | 'starred'>('all');
  const [viewMode, setViewMode] = useState<'default' | 'bySource'>('default');
  const [searchQuery, setSearchQuery] = useState('');
  const [section, setSection] = useState('');
  const [sections, setSections] = useState<string[]>([]);
  useEffect(() => { fetchSections().then((list) => setSections(list.map((s) => s.name))).catch(() => {}); }, []);
  const loaderRef = useRef<HTMLDivElement>(null);

  const loadedAt = useRef(new Date().toISOString()); // when the list was loaded: 'Mark all as read' stops there
  const loadArticles = useCallback(async (reset = true) => {
    if (reset) {
      setLoading(true);
      setArticles([]);
      setGroupedArticles([]);
    }
    
    if (reset) loadedAt.current = new Date().toISOString();
    try {
      if (viewMode === 'bySource') {
        const data = await fetchGroupedArticles();
        setGroupedArticles(data);
        setHasMore(false);
      } else if (filter === 'starred') {
        const data = await fetchStarredArticles();
        setArticles(data);
        setHasMore(false);
      } else if (filter === 'unread') {
        const data = await fetchArticles(searchQuery || undefined, PAGE_SIZE, 0, section);
        const unreadArticles = data.filter(a => !a.is_read);
        setArticles(unreadArticles);
        setHasMore(false);
      } else {
        const data = await fetchArticles(searchQuery || undefined, PAGE_SIZE, 0, section);
        setArticles(data);
        setHasMore(data.length === PAGE_SIZE);
      }
      setSelectedIndex(0);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [filter, searchQuery, viewMode, section]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || filter === 'starred' || filter === 'unread') return;
    
    setLoadingMore(true);
    try {
      const data = await fetchArticles(searchQuery || undefined, PAGE_SIZE, articles.length, section);
      if (data.length === 0) {
        setHasMore(false);
      } else {
        setArticles(prev => [...prev, ...data]);
        setHasMore(data.length === PAGE_SIZE);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, filter, searchQuery, articles.length, section]);

  useEffect(() => {
    loadArticles();
  }, [loadArticles]);

  // Infinite scroll observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loadingMore) {
          loadMore();
        }
      },
      { threshold: 0.1 }
    );

    if (loaderRef.current) {
      observer.observe(loaderRef.current);
    }

    return () => observer.disconnect();
  }, [hasMore, loadingMore, loadMore]);

  const handleStar = async (id: number) => {
    await toggleArticleStar(id);
    setArticles(
      articles.map(a => (a.id === id ? { ...a, is_starred: a.is_starred ? 0 : 1 } : a)),
    );
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isTypingTarget = (target: EventTarget | null) => {
        if (!target || !(target instanceof HTMLElement)) return false
        const isEditable = target.getAttribute('contenteditable') === 'true'
        return (
          isEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.closest('[role="textbox"]') !== null
        )
      }

      if (isTypingTarget(e.target)) return
      if (viewMode === 'bySource') return // Disable keyboard nav in source view

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex(i => Math.min(i + 1, articles.length - 1))
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex(i => Math.max(i - 1, 0))
      } else if (e.key === 'Enter' && articles[selectedIndex]) {
        e.preventDefault()
        window.location.href = `/article/${articles[selectedIndex].id}`
      } else if (e.key === 's' && articles[selectedIndex]) {
        e.preventDefault()
        handleStar(articles[selectedIndex].id)
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [articles, selectedIndex, viewMode]);

  return (
    <div className={styles.pageWrapper}>
      <Sidebar 
        activeFilter={filter}
        onFilterChange={setFilter}
        viewMode={viewMode}
        sections={sections}
        activeSection={section}
        onSectionChange={setSection}
      />
      
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerContent}>
            <div className={styles.viewControls}>
              <button 
                className={`${styles.viewBtn} ${viewMode === 'default' ? styles.active : ''}`}
                onClick={() => setViewMode('default')}
              >
                Default
              </button>
              <button 
                className={`${styles.viewBtn} ${viewMode === 'bySource' ? styles.active : ''}`}
                onClick={() => setViewMode('bySource')}
              >
                By Source
              </button>
            </div>
            <Link href="/reading" className={styles.viewBtn}>My reading</Link>
            <Link href="/inbox" className={styles.viewBtn}>Smart inbox</Link>
            <input
              type="text"
              placeholder="Search articles..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={styles.searchInput}
            />
            {me?.isAdmin && <><SaveLink /><MediumImport /><NewsletterImport /></>}
          </div>
        </header>

        <main className={styles.main}>
          {loading ? (
            <div className={styles.loading}>Loading…</div>
          ) : (viewMode === 'bySource' ? groupedArticles.length === 0 : articles.length === 0) ? (
            <div className={styles.empty}>
              <p>No articles yet</p>
              <p>Add RSS feeds in Sources, then run fetch and extract.</p>
              <p>
                <Link href="/sources" className={styles.ctaLink}>Go to Sources</Link>
              </p>
            </div>
          ) : viewMode === 'bySource' ? (
            <div className={styles.articleList}>
              {bySection(groupedArticles.filter((g) => !section || g.section === section)).map(({ name, items }) => <section key={name} aria-label={name}>
                <h2 className={styles.sectionTitle}>{name}</h2>
              {items.map((source) => (
                <div key={source.id} className={styles.sourceGroup}>
                  <h2 className={styles.sourceGroupTitle}>{source.title}</h2>
                  <div className={styles.sourceArticles}>
                    {source.articles.map((article) => (
                      <Link 
                        href={`/article/${article.id}`} onClick={(event) => { if (!navigator.onLine) { event.preventDefault(); window.location.assign(event.currentTarget.href); } }}
                        key={article.id}
                        className={`${styles.articleItem} ${article.is_read ? styles.read : ''}`}
                      >
                        <div className={styles.articleMeta}>
                          <span>{formatDate(article.published_at)}</span>
                          {article.word_count && <span>{getReadingTime(article.word_count)}</span>}
                        </div>
                        <div className={styles.articleTitle}>
                          {article.is_starred ? <span className={styles.star}>★</span> : null}
                          {article.title}
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
              </section>)}
            </div>
          ) : (
            <>
            {section && filter !== 'starred' && <h2 className={styles.sectionTitle}>{section}</h2>}
            {filter !== 'starred' && !searchQuery && articles.some((a) => !a.is_read) && (
              <div className={styles.listBar}>
                <button
                  onClick={async () => {
                    if (!confirm('Mark every article in this list as read?')) return;
                    await markAllRead(loadedAt.current, section || undefined).catch((e) => alert(e.message));
                    loadArticles();
                  }}
                >
                  Mark all as read
                </button>
              </div>
            )}
            <div className={styles.articleList}>
              {articles.map((article, index) => (
                <Link 
                  href={`/article/${article.id}`} onClick={(event) => { if (!navigator.onLine) { event.preventDefault(); window.location.assign(event.currentTarget.href); } }}
                  key={article.id}
                  className={`${styles.articleItem} ${article.is_read ? styles.read : ''} ${index === selectedIndex ? styles.selected : ''}`}
                >
                  <div className={styles.articleMeta}>
                    <span>{article.source_title}</span>
                    <span>{formatDate(article.published_at)}</span>
                    {article.word_count && <span>{getReadingTime(article.word_count)}</span>}
                  </div>
                  <div className={styles.articleTitle}>
                    {article.is_starred ? <span className={styles.star}>★</span> : null}
                    {article.title}
                  </div>
                </Link>
              ))}
              
              {/* Infinite scroll loader */}
              <div ref={loaderRef} className={styles.loader}>
                {loadingMore && <span>Loading more...</span>}
                {!hasMore && articles.length > 0 && (
                  <span className={styles.endMessage}>No more articles</span>
                )}
              </div>
            </div>
            </>
          )}
        </main>

        <div className={styles.keyboardHints}>
          <kbd>j</kbd>/<kbd>k</kbd> navigate
          <kbd>Enter</kbd> open
          <kbd>s</kbd> star
        </div>
      </div>
    </div>
  );
}
