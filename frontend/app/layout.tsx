import type { Metadata, Viewport } from 'next';
import OfflineSupport from '@/components/OfflineSupport';
import './globals.css';
import './layout.css';

export const metadata: Metadata = {
  title: 'Clean Reader',
  description: 'Distraction-free article reading',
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
    <html lang="en">
      <body>
        <OfflineSupport><div className="layoutContainer">
          {children}
        </div></OfflineSupport>
      </body>
    </html>
  );
}
