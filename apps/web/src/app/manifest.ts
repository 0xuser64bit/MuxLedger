import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MuxLedger',
    short_name: 'MuxLedger',
    description: 'A Stellar address for every invoice, and books that match the chain.',
    start_url: '/overview',
    display: 'standalone',
    background_color: '#f1f2f4',
    theme_color: '#fdda24',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
