'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { 
  GroupedSource, 
  Article,
  fetchGroupedArticles, 
  fetchSourceArticles,
  formatDate, 
  getReadingTime 
} from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { LIST_KEY } from '@/lib/reading';
import { bySection } from '@/lib/sections';
import styles from './page.module.css';

const PAGE_SIZE = 20;

interface SourceState {
  articles: Article[];
  total: number;
  loading: boolean;
  hasMore: boolean;
}

export default function GroupedPage() {
  const me = useMe();
  const [groups, setGroups] = useState<GroupedSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedSources, setExpandedSources] = useState<Set<number>>(new Set());
  const [sourceStates, setSourceStates] = useState<Map<number, SourceState>>(new Map());
  // The order an opened article's "Next article" follows: as shown, source by source.
  useEffect(() => sessionStorage.setItem(LIST_KEY, JSON.stringify([...sourceStates.values()].flatMap((s) => s.articles.map((a) => a.id)))), [sourceStates]);

  useEffect(() => {
    loadGroups();
  }, []);

  const loadGroups = async () => {
    setLoading(true);
    try {
      const data = await fetchGroupedArticles();
      setGroups(data);
      
      // Initialize source states with initial articles
      const states = new Map<number, SourceState>();
      data.forEach((g) => {
        states.set(g.id, {
          articles: g.articles,
          total: g.articleCount,
          loading: false,
          hasMore: g.articleCount > g.articles.length,
        });
      });
      setSourceStates(states);
      
      // Expand first 3 sources by default
      setExpandedSources(new Set(data.slice(0, 3).map((g) => g.id)));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const toggleSource = (id: number) => {
    setExpandedSources((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const loadMoreArticles = useCallback(async (sourceId: number) => {
    const state = sourceStates.get(sourceId);
    if (!state || state.loading || !state.hasMore) return;

    setSourceStates((prev) => {
      const next = new Map(prev);
      next.set(sourceId, { ...state, loading: true });
      return next;
    });

    try {
      const data = await fetchSourceArticles(sourceId, PAGE_SIZE, state.articles.length);
      
      setSourceStates((prev) => {
        const next = new Map(prev);
        const currentState = next.get(sourceId)!;
        next.set(sourceId, {
          articles: [...currentState.articles, ...data.articles],
          total: data.total,
          loading: false,
          hasMore: currentState.articles.length + data.articles.length < data.total,
        });
        return next;
      });
    } catch (e) {
      console.error(e);
      setSourceStates((prev) => {
        const next = new Map(prev);
        next.set(sourceId, { ...state, loading: false });
        return next;
      });
    }
  }, [sourceStates]);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h1 className={styles.brand}><img src="/icon.svg" alt="" width={32} height={32} />Clean Reader</h1>
          <nav className={styles.nav}>
            <Link href="/"><button>All</button></Link>
            <Link href="/grouped"><button className={styles.active}>By Source</button></Link>
            {me?.isAdmin && <Link href="/sources"><button>Sources</button></Link>}
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        {loading ? (
          <div className={styles.loading}>Loading...</div>
        ) : groups.length === 0 ? (
          <div className={styles.empty}>
            <p>No articles yet</p>
          </div>
        ) : (
          <div className={styles.groupList}>
            {bySection(groups).map(({ name, items }) => <section key={name} aria-label={name}>
            <h2 className={styles.sectionTitle}>{name}</h2>
            {items.map((group) => {
              const state = sourceStates.get(group.id);
              const articles = state?.articles ?? group.articles;
              const hasMore = state?.hasMore ?? (group.articleCount > group.articles.length);
              const isLoadingMore = state?.loading ?? false;
              const remaining = (state?.total ?? group.articleCount) - articles.length;

              return (
                <div key={group.id} className={styles.sourceGroup}>
                  <button
                    className={styles.sourceHeader}
                    onClick={() => toggleSource(group.id)}
                  >
                    <span className={styles.sourceTitle}>
                      {group.title}
                      <span className={styles.articleCount}>({state?.total ?? group.articleCount})</span>
                    </span>
                    <span className={styles.expandIcon}>
                      {expandedSources.has(group.id) ? '−' : '+'}
                    </span>
                  </button>

                  {expandedSources.has(group.id) && (
                    <div className={styles.articleList}>
                      {articles.map((article) => (
                        <Link
                          href={`/article/${article.id}`}
                          key={article.id}
                          className={`${styles.articleItem} ${article.is_read ? styles.read : ''}`}
                        >
                          <div className={styles.articleMeta}>
                            <span>{formatDate(article.published_at)}</span>
                            {article.has_media && <span className={styles.episodeBadge}>Episode available</span>}
                            {article.word_count && (
                              <span>{getReadingTime(article.word_count)}</span>
                            )}
                          </div>
                          <div className={styles.articleTitle}>
                            {article.is_starred ? <span className={styles.star}>★</span> : null}
                            {article.title}
                          </div>
                        </Link>
                      ))}
                      
                      {hasMore && (
                        <button 
                          className={styles.loadMoreBtn}
                          onClick={() => loadMoreArticles(group.id)}
                          disabled={isLoadingMore}
                        >
                          {isLoadingMore 
                            ? 'Loading...' 
                            : `Load more (+${remaining} articles)`
                          }
                        </button>
                      )}
                      
                      {!hasMore && articles.length > 10 && (
                        <div className={styles.endMessage}>
                          All {articles.length} articles loaded
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            </section>)}
          </div>
        )}
      </main>
    </div>
  );
}
