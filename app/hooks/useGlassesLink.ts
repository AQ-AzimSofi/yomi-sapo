'use client';

import { useEffect, useRef } from 'react';
import { STORAGE_KEYS } from '@/lib/constants';
import {
  glassesSocketUrl,
  linesAround,
  parseStoredGlassesLink,
  type GlassesCommand,
  type GlassesLines,
} from '@/lib/glasses/glassesLink';
import { connectGlassesRelay, type GlassesRelay } from '@/lib/glasses/glassesRelay';
import type { PlayableUnit } from '@/lib/types';

interface UseGlassesLinkOptions {
  isEnabled: boolean;
  units: PlayableUnit[];
  // The unit the audiobook is reading, or -1 before it starts.
  index: number;
  onCommand: (command: GlassesCommand) => void;
}

/** Shows the sentence being read on linked Even G2 glasses and lets their taps and swipes drive playback. */
export function useGlassesLink({ isEnabled, units, index, onCommand }: UseGlassesLinkOptions) {
  const relayRef = useRef<GlassesRelay | null>(null);
  const linesRef = useRef<GlassesLines | null>(null);
  const onCommandRef = useRef(onCommand);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    if (!isEnabled) return;
    const link = parseStoredGlassesLink(localStorage.getItem(STORAGE_KEYS.GLASSES_LINK));
    if (!link) return;
    const relay = connectGlassesRelay({
      url: glassesSocketUrl(link),
      getLines: () => linesRef.current,
      onCommand: (command) => onCommandRef.current(command),
    });
    relayRef.current = relay;
    return () => {
      relay.close();
      relayRef.current = null;
    };
  }, [isEnabled]);

  useEffect(() => {
    if (index < 0) return;
    const lines = linesAround(units, index);
    linesRef.current = lines;
    relayRef.current?.sendLines(lines);
  }, [units, index]);
}
