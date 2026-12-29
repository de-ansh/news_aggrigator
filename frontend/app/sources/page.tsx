'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Source, fetchSources, addSource, deleteSource, findFeed, importOpml, OPML_EXPORT_URL, fetchMutes, addMute, removeMute, setSourceSection, type Mute } from '@/lib/api';
import { SECTIONS, bySection } from '@/lib/sections';
import { useMe } from '@/lib/useMe';
import styles from './page.module.css';

export default function SourcesPage() {
  const router = useRouter();
  const me = useMe();
  const [sources, setSources] = useState<Source[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');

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
    if (!address.trim()) return;

    setSubmitting(true);
    setMessage('');
    try {
      const feed = await findFeed(address);
      const name = title.trim() || feed.title;
      await addSource(name, feed.feed_url, feed.type);
      setTitle('');
      setAddress('');
      await loadSources();
      setMessage(`Added ${name} (${feed.feed_url}). Its articles arrive with the next refresh.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not add the source.');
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
          <h1>Sources</h1>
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
            inputMode="url"
            aria-label="Website or feed address"
            placeholder="Website or feed address, e.g. stripe.com/blog"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
          />
          <input type="text" aria-label="Name (optional)" placeholder="Name (optional: the feed's own name otherwise)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <button type="submit" disabled={submitting}>
            {submitting ? 'Finding the feed…' : 'Add'}
          </button>
        </form>
        {message && <p className={styles.message} role="status">{message}</p>}
        <div className={styles.opml}>
          <a href={OPML_EXPORT_URL} download>Export subscriptions (OPML)</a>
          <label>
            Import OPML…
            <input
              type="file"
              accept=".opml,.xml,text/xml,text/x-opml,application/xml"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setMessage('');
                try {
                  const { added, skipped } = await importOpml(await file.text());
                  await loadSources();
                  setMessage(`Imported ${added} new feed${added === 1 ? '' : 's'}${skipped ? `; ${skipped} you already follow` : ''}.`);
                } catch (err) {
                  setMessage(err instanceof Error ? err.message : 'Could not import that file.');
                }
              }}
            />
          </label>
        </div>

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
            <datalist id="section-names">{[...new Set([...SECTIONS, ...sources.map((s) => s.section).filter(Boolean)])].map((n) => <option key={n} value={n} />)}</datalist>
            {bySection(sources).map(({ name, items }) => <section key={name} aria-label={name}>
            <h2 className={styles.sectionTitle}>{name} <span>({items.length})</span></h2>
            {items.map((source) => (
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
                <input
                  className={styles.sectionInput}
                  list="section-names"
                  aria-label={`Section for ${source.title}`}
                  placeholder="Section"
                  defaultValue={source.section}
                  onBlur={async (e) => {
                    const section = e.currentTarget.value.trim();
                    if (section === source.section) return;
                    try {
                      await setSourceSection(source.id, section);
                      setSources((all) => all.map((s) => (s.id === source.id ? { ...s, section } : s)));
                    } catch (err) {
                      setMessage(err instanceof Error ? err.message : 'Couldn’t change the section.');
                    }
                  }}
                />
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
            </section>)}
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
