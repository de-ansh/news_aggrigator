'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Stats, fetchStats } from '@/lib/api';
import { readingStreak, weekCounts } from '@/lib/stats';
import styles from './page.module.css';

const WEEKS = 12;

export default function StatsPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetchStats().then(setStats).catch(() => setFailed(true));
  }, []);

  const now = new Date();
  const weeks = stats ? weekCounts(stats.recentReads, now, WEEKS) : [];
  const most = Math.max(1, ...weeks.map((w) => w.count));
  const streak = stats ? readingStreak([...stats.recentReads, ...stats.bookDays], now) : 0;
  const finishedThisYear = stats ? stats.books.finished.filter((b) => new Date(b.at).getFullYear() === now.getFullYear()) : [];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/">← Back to articles</Link>
        <h1>Your reading</h1>
      </header>

      {failed && <p className={styles.note}>Stats couldn&rsquo;t be loaded. Check your connection and try again.</p>}
      {!stats && !failed && <p className={styles.note}>Loading…</p>}

      {stats && (
        <>
          <section className={styles.tiles} aria-label="Totals">
            <Tile label="Articles this week" value={weeks[WEEKS - 1].count} />
            <Tile label="Day streak" value={streak} hint="Days in a row with an article or a book" />
            <Tile label="Articles read" value={stats.articlesRead} />
            <Tile label="Words read" value={stats.wordsRead} />
            <Tile label={`Books finished in ${now.getFullYear()}`} value={finishedThisYear.length} />
            <Tile label="Books in progress" value={stats.books.reading} />
            <Tile label="Highlights" value={stats.highlights} />
          </section>

          <section>
            <h2>Articles per week</h2>
            <ol className={styles.weeks}>
              {weeks.map((w) => {
                const label = w.start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
                return (
                  <li key={w.start.getTime()} title={`Week of ${label}: ${w.count}`}>
                    <span className={styles.count}>{w.count || ''}</span>
                    <span className={styles.bar} style={{ height: `${(w.count / most) * 100}%` }} />
                    <span className={styles.week}>{label}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          {finishedThisYear.length > 0 && (
            <section>
              <h2>Finished this year</h2>
              <ul className={styles.finished}>
                {finishedThisYear.map((b) => (
                  <li key={b.title + b.at}>{b.title}</li>
                ))}
              </ul>
            </section>
          )}
          <p className={styles.note}>An article counts as read once you open it. Nothing here is shared with anyone.</p>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className={styles.tile} title={hint}>
      <strong>{value.toLocaleString()}</strong>
      <span>{label}</span>
    </div>
  );
}
