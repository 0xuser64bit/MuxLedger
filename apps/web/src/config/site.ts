type Source = Readonly<Record<string, string | undefined>>;

/**
 * The public address of this site, or `null` if nobody said what it is. Vercel
 * knows its own; anywhere else SITE_URL has to say.
 */
export function publicSiteUrl(source: Source = process.env): URL | null {
  const vercelHost = source.VERCEL_PROJECT_PRODUCTION_URL;
  const value = source.SITE_URL || (vercelHost ? `https://${vercelHost}` : '');
  const url = URL.canParse(value) ? new URL(value) : null;
  return url?.protocol === 'https:' || url?.protocol === 'http:' ? url : null;
}

/** For links that leave the site: previews, the sitemap. */
export function siteUrl(source: Source = process.env): URL {
  return publicSiteUrl(source) ?? new URL('http://localhost:3000');
}
