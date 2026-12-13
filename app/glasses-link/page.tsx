'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { STORAGE_KEYS } from '@/lib/constants';
import { parseGlassesLinkFragment, parseStoredGlassesLink, type GlassesLinkConfig } from '@/lib/glasses/glassesLink';

type LinkState =
  | { isLoaded: false }
  | { isLoaded: true; saved: GlassesLinkConfig | null; offered: GlassesLinkConfig | null };

const relayHost = (link: GlassesLinkConfig) => new URL(link.relayUrl).host;

/**
 * Opened from the relay's /pair page. A link from the address is only offered: anyone can send
 * such a URL, so it is saved after the user checks the relay address and taps Link.
 */
export default function GlassesLinkPage() {
  const [linkState, setLinkState] = useState<LinkState>({ isLoaded: false });

  useEffect(() => {
    const offered = parseGlassesLinkFragment(window.location.hash);
    // The token must not stay in the address bar or the browser history.
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    const saved = parseStoredGlassesLink(localStorage.getItem(STORAGE_KEYS.GLASSES_LINK));
    setLinkState({ isLoaded: true, saved, offered });
  }, []);

  if (!linkState.isLoaded) return null;
  const { saved, offered } = linkState;

  const accept = (link: GlassesLinkConfig) => {
    localStorage.setItem(STORAGE_KEYS.GLASSES_LINK, JSON.stringify(link));
    setLinkState({ isLoaded: true, saved: link, offered: null });
  };

  const unlink = () => {
    localStorage.removeItem(STORAGE_KEYS.GLASSES_LINK);
    setLinkState({ isLoaded: true, saved: null, offered: null });
  };

  return (
    <main className="min-h-screen max-w-md mx-auto px-5 py-10 space-y-5">
      <h1 className="text-2xl font-bold">Even G2 glasses</h1>
      {offered && (
        <section className="space-y-3">
          <p>
            Link this browser to the glasses relay at <strong>{relayHost(offered)}</strong>? The reader will send it the
            sentences it reads and follow its play, pause and skip commands. Only link a relay you run yourself.
          </p>
          <div className="flex gap-3">
            <button onClick={() => accept(offered)} className="px-4 py-2 rounded-lg bg-black text-white">Link</button>
            <button onClick={() => setLinkState({ isLoaded: true, saved, offered: null })} className="px-4 py-2 rounded-lg border">
              Cancel
            </button>
          </div>
        </section>
      )}
      {!offered && saved && (
        <>
          <p>This browser is linked to the glasses relay at {relayHost(saved)}.</p>
          <p>Turn the audiobook on in a book and press play: the sentence being read shows on the glasses, and taps and swipes on the glasses control playback.</p>
          <div className="flex gap-3">
            <Link href="/library" className="px-4 py-2 rounded-lg bg-black text-white">Open the library</Link>
            <button onClick={unlink} className="px-4 py-2 rounded-lg border">Unlink</button>
          </div>
        </>
      )}
      {!offered && !saved && <p>Not linked. Open the relay&apos;s /pair page on this phone and tap the link there.</p>}
    </main>
  );
}
