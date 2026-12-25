const LOCAL_URL = 'http://localhost:3000';

/**
 * The public address of this site, for links that leave it: previews, the
 * sitemap. Vercel knows its own; anywhere else SITE_URL has to say.
 */
export function siteUrl(source: Readonly<Record<string, string | undefined>> = process.env): URL {
  const vercelHost = source.VERCEL_PROJECT_PRODUCTION_URL;
  const value = source.SITE_URL || (vercelHost ? `https://${vercelHost}` : LOCAL_URL);
  const url = URL.canParse(value) ? new URL(value) : null;
  return url?.protocol === 'https:' || url?.protocol === 'http:' ? url : new URL(LOCAL_URL);
}
