import styles from '../public.module.css';

export const metadata = { title: 'Clean Reader' };

export default function AboutPage() {
  return (
    <>
      <h1>A quiet place to read</h1>
      <p className={styles.muted}>Clean Reader collects articles from engineering blogs and tech news and shows them without ads or clutter. It is also an e-book reader for the PDFs, EPUBs, MOBIs and comics in your own Google Drive.</p>
      <h2>What you can do</h2>
      <ul>
        <li>Read the latest articles from a curated list of sources, in a clean, readable layout.</li>
        <li>Save articles for later, even to read without a connection, and keep track of what you have already read.</li>
        <li>Pick PDF, EPUB, MOBI and CBZ (comic) books from your Google Drive and read them in the browser.</li>
        <li>Pick up where you left off on any device: your reading position is saved as you go.</li>
      </ul>
      <p>You sign in with your Google account. Your books stay in your Google Drive; Clean Reader only opens the files you choose.</p>
      <a href="/" className={styles.button}>Sign in with Google</a>
    </>
  );
}
