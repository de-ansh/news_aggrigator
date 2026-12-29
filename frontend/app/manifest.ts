import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Clean Reader',
    short_name: 'Clean Reader',
    description: 'Distraction-free articles and books',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0066cc',
    // Installed on Android, Clean Reader shows up in the Share menu: shared links open /save.
    share_target: { action: '/save', method: 'GET', params: { url: 'url', text: 'text', title: 'title' } },
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
