type Level = 'info' | 'warn' | 'error';

const PINO_LEVELS: Readonly<Record<Level, number>> = { info: 30, warn: 40, error: 50 };

/**
 * Writes one JSON line in the shape the API logs, so one tool can read both.
 * Never pass request headers, form values, or checkout links: a link lets
 * whoever reads the log open the invoice.
 */
export function log(
  level: Level,
  msg: string,
  fields: Readonly<Record<string, string | number | null | undefined>> = {},
): void {
  const line = JSON.stringify({
    level: PINO_LEVELS[level],
    time: Date.now(),
    service: 'muxledger-web',
    ...fields,
    msg,
  });
  console[level](line);
}
