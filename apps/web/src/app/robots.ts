import type { MetadataRoute } from 'next';

import { siteUrl } from '../config/site';

export const dynamic = 'force-dynamic';

/**
 * Checkout and console pages are not listed here on purpose: they carry
 * `noindex`, and a crawler has to be allowed to fetch a page to see that.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/demo'] },
    sitemap: new URL('/sitemap.xml', siteUrl()).href,
  };
}
