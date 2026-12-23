import { NextResponse } from 'next/server';

import { loadOperatorEnv } from '../../../../config/env';
import { isApiClientError } from '../../../../lib/api-client';
import { isUuid } from '../../../../lib/ids';
import { createOperatorApiClient } from '../../../../lib/server/operator-api';

export const dynamic = 'force-dynamic';

/** Public: the checkout page polls this. The API omits customer details. */
export async function GET(
  _request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const headers = { 'cache-control': 'no-store' };
  if (!isUuid(id)) {
    return NextResponse.json(null, { status: 404, headers });
  }
  try {
    const checkout = await createOperatorApiClient(loadOperatorEnv()).getCheckout(id);
    return NextResponse.json(checkout, { headers });
  } catch (error) {
    const notFound = isApiClientError(error) && error.status === 404;
    return NextResponse.json(null, { status: notFound ? 404 : 502, headers });
  }
}
