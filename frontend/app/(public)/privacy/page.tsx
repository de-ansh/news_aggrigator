import styles from '../public.module.css';

export const metadata = { title: 'Privacy policy · Clean Reader' };

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className={styles.muted}>Last updated 27 December 2026</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Your email address</strong>, from Google sign-in. It identifies your account.</li>
        <li><strong>Your reading activity</strong>: which articles you have read or starred, and when you read them (shown to you as reading stats), and the highlights and notes you make in articles.</li>
        <li><strong>Your library</strong>: for each book you add, its Google Drive file ID, title and file type; your reading position, percentage read and whether you finished it; and the bookmarks, highlights (with the highlighted text) and notes you make in it.</li>
      </ul>
      <p>We do not collect anything else: no tracking, no analytics, no advertising.</p>

      <h2>Google Drive</h2>
      <p>Clean Reader asks for the <code>drive.file</code> permission, which gives it access only to the files you pick in the Google file picker. It cannot see any other file in your Drive.</p>
      <p>Books are downloaded straight from Google Drive to your browser to be displayed. They are never copied to or stored on our server.</p>
      <p>So that you don&rsquo;t have to reconnect Google Drive every hour, our server keeps the long-lived sign-in Google gives for the <code>drive.file</code> permission (a refresh token), encrypted, and uses it only to give your browser short-lived access. <strong>Disconnect</strong> in the Library deletes it and withdraws it from Google. You can also remove Clean Reader&rsquo;s access at any time in your Google Account&rsquo;s security settings.</p>
      <p>Books you have opened and articles you have saved are also kept in your browser, so they open without a connection. Signing out deletes them from that browser.</p>
      <p>Clean Reader&apos;s use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>

      <h2>How it is used and shared</h2>
      <p>Your data is used only to run the app for you: to show your library, your read and starred articles, and to reopen your books where you stopped. It is not sold, shared with anyone, or used for advertising or to train AI models.</p>
      <p>When you use <strong>Look up</strong> on a word or name, our server asks the Free Dictionary API (dictionaryapi.dev) and Wikipedia about those words only. Nothing that identifies you is sent with them.</p>

      <h2>Where it is kept</h2>
      <p>On the server that runs Clean Reader, with regular backups. Connections use HTTPS.</p>

      <h2>Deleting your data</h2>
      <p>You can remove any book from your library at any time, which deletes its saved position. To have your whole account deleted, email us and we will delete it. You can also withdraw Clean Reader&apos;s access to your Google account at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.</p>

      <h2>Contact</h2>
      <p>Questions about this policy: <a href="mailto:anshm9448@gmail.com">anshm9448@gmail.com</a></p>
    </>
  );
}
