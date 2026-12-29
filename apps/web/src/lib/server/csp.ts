/**
 * The policy for one response. Browsers run only scripts that carry this
 * request's nonce, and may talk to this site, to Stellar testnet, and to what a
 * payment from Base needs if that is on. Nothing else: an injected script could
 * neither run nor send anything away.
 */
export function contentSecurityPolicy(
  nonce: string,
  { development, payFromBase }: { readonly development: boolean; readonly payFromBase: boolean },
): string {
  const directives: Readonly<Record<string, readonly string[]>> = {
    'default-src': ["'self'"],
    // React needs eval in development only, for readable error stacks.
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    // React writes `style` attributes, which a nonce cannot cover.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      'https://soroban-testnet.stellar.org',
      'https://friendbot.stellar.org',
      ...(payFromBase
        ? [
            'https://iris-api-sandbox.circle.com',
            'https://sepolia.base.org',
            'https://public.pimlico.io',
          ]
        : []),
      ...(development ? ['ws:'] : []),
    ],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}
