import type { Metadata } from 'next';
import './globals.css';
import './layout.css';

export const metadata: Metadata = {
  title: 'Clean Reader',
  description: 'Distraction-free article reading',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <div className="layoutContainer">
          {children}
        </div>
      </body>
    </html>
  );
}
