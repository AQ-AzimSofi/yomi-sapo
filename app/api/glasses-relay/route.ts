/**
 * The address and token of yomi-sapo's own glasses relay, so the signed-in owner links
 * the reader with one tap instead of carrying the token over from somewhere else.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/guards';
import { apiError } from '@/lib/api/respond';
import { toGlassesLinkConfig } from '@/lib/glasses/glassesLink';

export const dynamic = 'force-dynamic';

export const GET = withAuth('owner', async () => {
  const link = toGlassesLinkConfig({ relayUrl: process.env.GLASSES_RELAY_URL, token: process.env.GLASSES_RELAY_TOKEN });
  if (!link) return apiError(503, 'not_configured', 'The glasses relay is not deployed for this stage');
  return NextResponse.json(link, { headers: { 'Cache-Control': 'no-store' } });
});
