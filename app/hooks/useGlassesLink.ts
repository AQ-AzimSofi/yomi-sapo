'use client';

import { useEffect, useRef, useState } from 'react';
import { STORAGE_KEYS } from '@/lib/constants';
import {
  glassesSocketUrl,
  linesAround,
  parseStoredGlassesLink,
  type GlassesCommand,
  type GlassesLines,
} from '@/lib/glasses/glassesLink';
import { connectGlassesRelay, type GlassesRelay } from '@/lib/glasses/glassesRelay';
import type { AudioBookContentMode, PlayableUnit } from '@/lib/types';

interface UseGlassesLinkOptions {
  isEnabled: boolean;
  units: PlayableUnit[];
  // The unit the audiobook is reading, or -1 before it starts.
  index: number;
  contentMode: AudioBookContentMode;
  onCommand: (command: GlassesCommand) => void;
}

/**
 * What the glasses should show: nothing once the reader stops (index -1), otherwise the unit being read
 * and its neighbours. 'both' reads the original first, so only 'sub' shows the rephrase.
 */
export function linesForReader(units: readonly PlayableUnit[], index: number, contentMode: AudioBookContentMode): GlassesLines | null {
  if (index < 0) return null;
  return linesAround(units, index, contentMode === 'sub' ? 'sub' : 'main');
}

/** Shows the sentence being read on linked Even G2 glasses and lets their taps and swipes drive playback. */
export function useGlassesLink({ isEnabled, units, index, contentMode, onCommand }: UseGlassesLinkOptions) {
  const relayRef = useRef<GlassesRelay | null>(null);
  const linesRef = useRef<GlassesLines | null>(null);
  const onCommandRef = useRef(onCommand);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  // Kept as the raw stored string so a Link or Unlink in another tab (storage event) reconnects this one.
  const [storedLink, setStoredLink] = useState<string | null>(null);

  useEffect(() => {
    const readStoredLink = () => setStoredLink(localStorage.getItem(STORAGE_KEYS.GLASSES_LINK));
    readStoredLink();
    window.addEventListener('storage', readStoredLink);
    return () => window.removeEventListener('storage', readStoredLink);
  }, []);

  useEffect(() => {
    if (!isEnabled) return;
    const link = parseStoredGlassesLink(storedLink);
    if (!link) return;
    const relay = connectGlassesRelay({
      url: glassesSocketUrl(link),
      getLines: () => linesRef.current,
      onCommand: (command) => onCommandRef.current(command),
    });
    relayRef.current = relay;
    return () => {
      relay.sendLines(null);
      relay.close();
      relayRef.current = null;
    };
  }, [isEnabled, storedLink]);

  useEffect(() => {
    const lines = linesForReader(units, index, contentMode);
    linesRef.current = lines;
    relayRef.current?.sendLines(lines);
  }, [units, index, contentMode]);
}
