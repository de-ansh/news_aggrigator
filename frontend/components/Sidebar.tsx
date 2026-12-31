'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { clearCovers } from '@/lib/covers';
import { clearDriveToken } from '@/lib/google';
import { clearListenQueue } from '@/lib/listen-queue';
import { clearPending } from '@/lib/pending-progress';
import { useMe } from '@/lib/useMe';
import styles from './Sidebar.module.css';

interface Source {
  id: number;
  title: string;
  unreadCount: number;
}

interface SidebarProps {
  activeEdition?: boolean;
  sources?: Source[];
  activeSource?: number | null;
  activeFilter?: 'all' | 'unread' | 'starred';
  onFilterChange?: (filter: 'all' | 'unread' | 'starred') => void;
  viewMode?: 'default' | 'bySource';
  sections?: string[];
  activeSection?: string;
  onSectionChange?: (section: string) => void;
  onDrawerChange?: (open:boolean)=>void;
}

export default function Sidebar({ 
  activeEdition = false,
  sources = [], 
  activeSource, 
  activeFilter = 'all',
  onFilterChange,
  sections = [],
  activeSection = '',
  onSectionChange,
  onDrawerChange
}: SidebarProps) {
  const me = useMe();
  const [isOpen, setIsOpen] = useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  const close=useRef<HTMLButtonElement>(null);
  const panel=useRef<HTMLElement>(null);
  const wasOpen=useRef(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const update = () => {
      setIsMobile(media.matches);
      setIsOpen(!media.matches);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if(!isMobile||!isOpen)return;
      if(e.key==='Escape'){e.preventDefault();setIsOpen(false);return;}
      if(e.key==='Tab'&&panel.current){
        const focusable=[...panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),summary')].filter(el=>el.getClientRects().length>0);
        const first=focusable[0],last=focusable.at(-1);
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isMobile, isOpen])

  useEffect(()=>{onDrawerChange?.(isMobile&&isOpen);},[isMobile,isOpen,onDrawerChange]);
  useEffect(()=>{if(isMobile&&isOpen)close.current?.focus();else if(isMobile&&wasOpen.current)toggle.current?.focus();wasOpen.current=isMobile&&isOpen;},[isMobile,isOpen]);

  const totalUnread = sources.reduce((sum, source) => sum + source.unreadCount, 0);

  const handleFilterClick = (filter: 'all' | 'unread' | 'starred') => {
    onFilterChange?.(filter);
    if (isMobile) setIsOpen(false);
  };

  return (
    <>
      {/* Mobile toggle button */}
      <button 
        className={styles.toggleButton}
        ref={toggle}
        aria-expanded={isOpen}
        aria-controls="reader-sidebar"
        tabIndex={isMobile&&isOpen?-1:0}
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Toggle sidebar"
      >
        <span></span>
        <span></span>
        <span></span>
      </button>

      {/* Overlay for mobile */}
      {isMobile && isOpen && (
        <div 
          className={styles.overlay}
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside ref={panel} id="reader-sidebar" aria-label="Reader navigation" role={isMobile&&isOpen?'dialog':undefined} aria-modal={isMobile&&isOpen?true:undefined} inert={isMobile&&!isOpen} className={`${styles.sidebar} ${isOpen ? styles.open : ''}`}>
        <div className={styles.sidebarContent}>
          {/* Header */}
          <div className={styles.header}>
            <h2 className={styles.brand}><img src="/icon.svg" alt="" width={28} height={28} />Clean Reader</h2>
            {isMobile && (
              <button 
                className={styles.closeButton}
                ref={close}
                onClick={() => setIsOpen(false)}
                aria-label="Close sidebar"
              >
                ✕
              </button>
            )}
          </div>

          {/* Quick Filters */}
          <nav className={styles.filters} aria-label="Browse articles">
            <h3>Browse</h3>
            <div className={styles.filterButtons}>
              <button 
                className={`${styles.filterBtn} ${!activeEdition && activeFilter === 'all' ? styles.active : ''}`}
                aria-pressed={!activeEdition && activeFilter === 'all'}
                onClick={() => handleFilterClick('all')}
              >
                All articles
              </button>
              <button 
                className={`${styles.filterBtn} ${!activeEdition && activeFilter === 'unread' ? styles.active : ''}`}
                aria-pressed={!activeEdition && activeFilter === 'unread'}
                onClick={() => handleFilterClick('unread')}
              >
                Unread
                {totalUnread > 0 && <span className={styles.badge}>{totalUnread}</span>}
              </button>
              <button 
                className={`${styles.filterBtn} ${!activeEdition && activeFilter === 'starred' ? styles.active : ''}`}
                aria-pressed={!activeEdition && activeFilter === 'starred'}
                onClick={() => handleFilterClick('starred')}
                title="Articles saved for later, readable offline"
              >
                Saved
              </button>
            </div>
            <Link href="/edition" aria-current={activeEdition?"page":undefined} className={`${styles.quickLink} ${activeEdition?styles.active:""}`}>Daily edition</Link>
            <Link href="/inbox" className={styles.quickLink}>Smart inbox</Link>
            <Link href="/grouped" className={styles.quickLink}>By source</Link>
          </nav>

          {sections.length > 0 && (
            <details className={styles.sectionDisclosure} open={activeSection ? true : undefined}>
              <summary>Sections <span>{sections.length}</span></summary>
              <nav className={styles.filters} aria-label="Sections">
              <div className={styles.filterButtons}>
                {['', ...sections].map((name) => (
                  <button
                    key={name || 'everything'}
                    className={`${styles.filterBtn} ${!activeEdition && activeSection === name ? styles.active : ''}`}
                    aria-pressed={!activeEdition && activeSection === name}
                    onClick={() => { onSectionChange?.(name); if (isMobile) setIsOpen(false); }}
                  >
                    {name || 'Everything'}
                  </button>
                ))}
              </div>
              </nav>
            </details>
          )}

          {/* Sources Section */}
          {sources.length > 0 && (
            <nav className={styles.sourcesSection}>
              <h3>Sources</h3>
              <ul className={styles.sourcesList}>
                {sources.map(source => (
                  <li key={source.id}>
                    <Link 
                      href={`/sources/${source.id}`}
                      className={`${styles.sourceItem} ${activeSource === source.id ? styles.active : ''}`}
                    >
                      <span className={styles.sourceName}>{source.title}</span>
                      {source.unreadCount > 0 && (
                        <span className={styles.unreadBadge}>{source.unreadCount}</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <nav className={styles.quickLinks} aria-label="Your reading">
            <h3>Your reading</h3>
            <Link href="/reading" className={styles.quickLink}>My reading</Link>
            <Link href="/reading/shelves" className={styles.quickLink}>Smart shelves</Link>
            <Link href="/reading/learning" className={styles.quickLink}>Learning paths</Link>
            <Link href="/library" className={styles.quickLink}>Book library</Link>
            <Link href="/listen" className={styles.quickLink}>Listening queue</Link>
            <Link href="/vault" className={styles.quickLink}>Knowledge Vault</Link>
            <Link href="/semantic" className={styles.quickLink}>Find by meaning</Link>
          </nav>
          <nav className={styles.quickLinks} aria-label="Reading settings and management">
            <h3>Manage</h3>
            <Link href="/stats" className={styles.quickLink}>Reading stats</Link>
            {me?.isAdmin && <Link href="/sources" className={styles.quickLink}>Manage sources</Link>}
          </nav>
        </div>

        {/* Footer Info */}
        <div className={styles.footer}>
          <p className={styles.hint}>
            <kbd>/</kbd> search · <kbd>j</kbd>/<kbd>k</kbd> navigate · <kbd>s</kbd> save
          </p>
          {me && me.email !== 'local' && (
            <p className={styles.hint}>
              {me.email} • <a href="/oauth2/sign_out" onClick={() => (clearDriveToken(), clearCovers(), clearPending(localStorage), clearListenQueue())}>Sign out</a>
            </p>
          )}
        </div>
      </aside>
    </>
  );
}
