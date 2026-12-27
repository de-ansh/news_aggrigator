'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Article, fetchArticle, markArticleRead, toggleArticleStar, formatDate } from '@/lib/api';
import styles from './page.module.css';

export default function ArticlePage() {
  const params = useParams();
  const router = useRouter();
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);

  const loadArticle = useCallback(async () => {
    const id = parseInt(params.id as string);
    try {
      const data = await fetchArticle(id);
      setArticle(data);
      await markArticleRead(id);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    loadArticle();
  }, [loadArticle]);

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

      if (e.key === 'Escape') {
        e.preventDefault()
        router.push('/')
      } else if (e.key === 's' && article) {
        e.preventDefault()
        handleStar()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [article, router])

  const handleStar = async () => {
    if (!article) return;
    await toggleArticleStar(article.id);
    setArticle({ ...article, is_starred: article.is_starred ? 0 : 1 });
  };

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
    )
  }

  return (
    <div className={styles.container}>
      <main className={styles.main}>
        <header className={styles.readerHeader}>
          <button className={styles.backBtn} onClick={() => router.push('/')}>
            ← Back to list
          </button>
          <h1 className={styles.title}>{article.title}</h1>
          <div className={styles.meta}>
            <span>{article.source_title}</span>
            {article.author && <span>by {article.author}</span>}
            <span>{formatDate(article.published_at)}</span>
            {article.word_count && (
              <span>{article.word_count} words · {Math.ceil(article.word_count / 200)} min</span>
            )}
          </div>
          <div className={styles.actions}>
            <button onClick={handleStar}>
              {article.is_starred ? '★ Starred' : '☆ Star'}
            </button>
            <a href={article.canonical_url} target="_blank" rel="noopener noreferrer">
              <button type="button">View Original</button>
            </a>
          </div>
        </header>

        <article 
          className={styles.content}
          dangerouslySetInnerHTML={{ __html: article.clean_html || '<p>Content not available</p>' }}
        />
      </main>

      <div className={styles.keyboardHints}>
        <kbd>Esc</kbd> back
        <kbd>s</kbd> star
        <kbd>Space</kbd> scroll
      </div>
    </div>
  );
}
