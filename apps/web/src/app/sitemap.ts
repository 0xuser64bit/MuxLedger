import type { MetadataRoute } from 'next';

import { siteUrl } from '../config/site';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: new URL('/', siteUrl()).href }];
}
