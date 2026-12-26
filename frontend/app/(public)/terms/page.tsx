import styles from '../public.module.css';

export const metadata = { title: 'Terms of service · Clean Reader' };

export default function TermsPage() {
  return (
    <>
      <h1>Terms of service</h1>
      <p className={styles.muted}>Last updated 27 December 2026</p>

      <h2>The service</h2>
      <p>Clean Reader is a free, personal reading app. You can use it with any Google account. It may change, or stop, at any time.</p>

      <h2>Articles</h2>
      <p>Articles come from their publishers&apos; public feeds and belong to them. Each one links back to the original.</p>

      <h2>Your books</h2>
      <p>You are responsible for the books you add, and for having the right to read them. They stay in your own Google Drive.</p>

      <h2>Fair use</h2>
      <p>Do not try to break, overload or get around the security of the service. Accounts that do may be suspended.</p>

      <h2>No warranty</h2>
      <p>The service is provided as is, without any warranty. To the extent the law allows, we are not liable for any loss from using it, including lost reading positions or data.</p>

      <h2>Privacy</h2>
      <p>How your data is handled is described in the <a href="/privacy">privacy policy</a>.</p>

      <h2>Contact</h2>
      <p><a href="mailto:anshm9448@gmail.com">anshm9448@gmail.com</a></p>
    </>
  );
}
