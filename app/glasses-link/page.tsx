'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { STORAGE_KEYS } from '@/lib/constants';
import { parseGlassesLinkFragment, parseStoredGlassesLink, type GlassesLinkConfig } from '@/lib/glasses/glassesLink';

type LinkState = { isLoaded: false } | { isLoaded: true; link: GlassesLinkConfig | null };

/** Opened from the relay's /pair page; saves where the glasses relay is, for the reader to connect to. */
export default function GlassesLinkPage() {
  const [linkState, setLinkState] = useState<LinkState>({ isLoaded: false });

  useEffect(() => {
    const fromFragment = parseGlassesLinkFragment(window.location.hash);
    if (fromFragment) {
      localStorage.setItem(STORAGE_KEYS.GLASSES_LINK, JSON.stringify(fromFragment));
      // The token must not stay in the address bar or the browser history.
      window.history.replaceState(null, '', window.location.pathname);
    }
    const link = fromFragment ?? parseStoredGlassesLink(localStorage.getItem(STORAGE_KEYS.GLASSES_LINK));
    setLinkState({ isLoaded: true, link });
  }, []);

  const unlink = () => {
    localStorage.removeItem(STORAGE_KEYS.GLASSES_LINK);
    setLinkState({ isLoaded: true, link: null });
  };

  if (!linkState.isLoaded) return null;

  return (
    <main className="min-h-screen max-w-md mx-auto px-5 py-10 space-y-5">
      <h1 className="text-2xl font-bold">Even G2 glasses</h1>
      {linkState.link ? (
        <>
          <p>This browser is linked to the glasses relay at {new URL(linkState.link.relayUrl).host}.</p>
          <p>Turn the audiobook on in a book and press play: the sentence being read shows on the glasses, and taps and swipes on the glasses control playback.</p>
          <div className="flex gap-3">
            <Link href="/library" className="px-4 py-2 rounded-lg bg-black text-white">Open the library</Link>
            <button onClick={unlink} className="px-4 py-2 rounded-lg border">Unlink</button>
          </div>
        </>
      ) : (
        <p>Not linked. Open the relay&apos;s /pair page on this phone and tap the link there.</p>
      )}
    </main>
  );
}
