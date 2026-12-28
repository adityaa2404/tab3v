import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'StudyDeck',
    short_name: 'StudyDeck',
    id: '/tablet/index.html',
    start_url: '/tablet/index.html',
    scope: '/tablet/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: '/tablet/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/tablet/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
