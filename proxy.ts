import { NextRequest, NextResponse } from 'next/server';
import { apiError, gatewayOrigin } from './src/server/request';

export function proxy(request: NextRequest) {
  const expected = gatewayOrigin(request);
  const origin = request.headers.get('origin');

  if (!expected || (origin !== null && origin !== expected)) {
    return apiError(403, 'FORBIDDEN', 'Host or origin is not allowed.');
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/tablet/:path*', '/api/:path*', '/admin/:path*', '/integrations/google/callback'],
};
