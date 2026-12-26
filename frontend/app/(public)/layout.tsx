import Link from 'next/link';
import styles from './public.module.css';

// Pages anyone can open without signing in (Google's sign-in review needs a public homepage and privacy policy).
// The login proxy lets these paths through: OAUTH2_PROXY_SKIP_AUTH_ROUTES in docker-compose.prod.yml.
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className={styles.page}>
      <Link href="/about" className={styles.brand}>
        <img src="/icon.svg" alt="" width={32} height={32} />
        Clean Reader
      </Link>
      {children}
      <footer className={styles.footer}>
        <Link href="/about">About</Link>
        <Link href="/privacy">Privacy policy</Link>
        <Link href="/terms">Terms of service</Link>
      </footer>
    </main>
  );
}
