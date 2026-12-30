import type { Metadata, Viewport } from 'next';
import EpisodePlayerProvider from '@/components/EpisodePlayer';
import {ListenQueueProvider} from '@/components/ListenQueueProvider';
import OfflineSupport from '@/components/OfflineSupport';
import WorkspaceNavigation from '@/components/WorkspaceNavigation';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';
import './layout.css';

export const metadata: Metadata = {
  title: 'Clean Reader',
  description: 'Distraction-free article reading',
  referrer: 'no-referrer',
  // Added to the iPhone or iPad home screen, it opens full screen like an app.
  appleWebApp: { capable: true, title: 'Clean Reader', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#0066cc' };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The theme script sets data-theme before React loads, so the server's <html> differs from the browser's on purpose.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <OfflineSupport><ListenQueueProvider><EpisodePlayerProvider><div className="layoutContainer">
          <WorkspaceNavigation/>
          {children}
        </div></EpisodePlayerProvider></ListenQueueProvider></OfflineSupport>
      </body>
    </html>
  );
}
