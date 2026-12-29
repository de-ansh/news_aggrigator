'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Source, fetchSources, addSource, deleteSource, fetchMutes, addMute, removeMute, type Mute } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import styles from './page.module.css';

export default function SourcesPage() {
  const router = useRouter();
  const me = useMe();
  const [sources, setSources] = useState<Source[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [mutes, setMutes] = useState<Mute[]>([]);
  const [word, setWord] = useState('');
  const loadMutes = () => fetchMutes().then(setMutes).catch(console.error);
  const mutedSource = (id: number) => mutes.find((m) => m.kind === 'source' && m.value === String(id));
  const toggleMute = async (id: number) => {
    const m = mutedSource(id);
    await (m ? removeMute(m.id) : addMute('source', String(id))).catch(console.error);
    loadMutes();
  };

  const loadSources = async () => {
    loadMutes();
    try {
      const data = await fetchSources();
      setSources(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSources();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !feedUrl) return;

    setSubmitting(true);
    try {
      await addSource(title, feedUrl);
      setTitle('');
      setFeedUrl('');
      await loadSources();
    } catch (e) {
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this source and all its articles?')) return;
    try {
      await deleteSource(id);
      await loadSources();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <button className={styles.backBtn} onClick={() => router.push('/')}>
            ← Back
          </button>
          <h1>RSS Sources</h1>
        </div>
      </header>

      <main className={styles.main}>
        {me && !me.isAdmin ? (
          <p>Only the admin can manage sources.</p>
        ) : (
        <>
        <form className={styles.form} onSubmit={handleSubmit}>
          <input
            type="text"
            placeholder="Feed title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <input
            type="url"
            placeholder="RSS feed URL"
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
            required
          />
          <button type="submit" disabled={submitting}>
            {submitting ? 'Adding...' : 'Add'}
          </button>
        </form>

        <section className={styles.mutedWords} aria-label="Muted words">
          <h2>Muted words</h2>
          <p>Articles whose title contains one of these are hidden from the list (searching still finds them).</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!word.trim()) return;
              await addMute('word', word).catch(console.error);
              setWord('');
              loadMutes();
            }}
          >
            <input aria-label="Word to mute" placeholder="e.g. crypto" value={word} onChange={(e) => setWord(e.target.value)} maxLength={100} />
            <button type="submit">Mute</button>
          </form>
          <ul>
            {mutes.filter((m) => m.kind === 'word').map((m) => (
              <li key={m.id}>
                {m.value}
                <button aria-label={`Unmute ${m.value}`} onClick={() => removeMute(m.id).then(loadMutes)}>×</button>
              </li>
            ))}
          </ul>
        </section>

        {loading ? (
          <div className={styles.loading}>Loading...</div>
        ) : sources.length === 0 ? (
          <div className={styles.empty}>
            <p>No sources added yet</p>
            <p>Try these feeds:</p>
            <ul>
              <li>https://hnrss.org/frontpage (Hacker News)</li>
              <li>https://feeds.arstechnica.com/arstechnica/index</li>
              <li>https://www.theverge.com/rss/index.xml</li>
            </ul>
          </div>
        ) : (
          <div className={styles.sourceList}>
            {sources.map((source) => (
              <div key={source.id} className={styles.sourceItem}>
                <div>
                  <strong>{source.title}</strong>
                  <div className={styles.feedUrl}>{source.feed_url}</div>
                  {source.last_fetched_at && (
                    <div className={styles.lastFetched}>
                      Last fetched: {new Date(source.last_fetched_at).toLocaleString()}
                    </div>
                  )}
                </div>
                <button className={styles.muteBtn} onClick={() => toggleMute(source.id)} aria-pressed={!!mutedSource(source.id)} title="Hide this source's articles from the list">
                  {mutedSource(source.id) ? 'Unmute' : 'Mute'}
                </button>
                <button 
                  className={styles.deleteBtn}
                  onClick={() => handleDelete(source.id)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}

        <div className={styles.instructions}>
          <p><strong>To fetch articles:</strong></p>
          <code>npm run fetch && npm run extract</code>
        </div>
        </>
        )}
      </main>
    </div>
  );
}
