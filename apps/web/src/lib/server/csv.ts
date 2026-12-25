type Cell = string | number | null;

const BYTE_ORDER_MARK = '\uFEFF';

/** Spreadsheets run a cell that starts with one of these as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

function encodeCell(value: Cell): string {
  const text = value === null ? '' : String(value);
  // Customer names come from people. A leading quote makes the cell plain text.
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RFC 4180, with a byte order mark so that Excel reads the names as UTF-8. */
export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return `${BYTE_ORDER_MARK}${[header, ...rows]
    .map((row) => row.map(encodeCell).join(','))
    .join('\r\n')}\r\n`;
}

export interface CsvExport {
  readonly name: 'payments' | 'invoices';
  readonly total: number;
  readonly header: readonly string[];
  readonly rows: readonly (readonly Cell[])[];
}

export function csvResponse({ name, total, header, rows }: CsvExport, now = new Date()): Response {
  const day = now.toISOString().slice(0, 10);
  // A file that leaves rows out has to say so wherever it ends up.
  const part = rows.length < total ? `-first-${rows.length}-of-${total}` : '';
  return new Response(toCsv(header, rows), {
    headers: {
      'cache-control': 'no-store',
      'content-disposition': `attachment; filename="muxledger-${name}-${day}${part}.csv"`,
      'content-type': 'text/csv; charset=utf-8',
    },
  });
}

export function csvFailure(message: string): Response {
  return new Response(`The export could not be made. ${message}\n`, {
    status: 502,
    headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' },
  });
}
