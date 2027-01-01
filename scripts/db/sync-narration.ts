#!/usr/bin/env -S npx tsx --conditions=react-server
/**
 * Loads a narration build into the narration table, pairing it with the S3 key
 * of the recording. See scripts/README.md for the full workflow.
 *
 * The react-server condition is the one Next.js resolves server code with; without
 * it the server-only guard in lib/db/connection.ts throws.
 *
 *   npx tsx --conditions=react-server scripts/db/sync-narration.ts \
 *     --manifest "<book>.narration.json" \
 *     --audio-key "<book>.m4a" \
 *     --directory "bookv2-furigana" \
 *     --file-name "<book>"
 */

import * as fs from 'fs';
import { upsertNarration } from '@/lib/db/narrationQueries.sql';
import type { NarrationCue } from '@/lib/types';
import { isEntryPoint } from '../shared/entryPoint';

function readArg(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1 || index + 1 >= process.argv.length) return null;
  const value = process.argv[index + 1];
  if (value.startsWith('--')) {
    throw new Error(`--${name} needs a value, found "${value}".`);
  }
  return value;
}

interface NarrationBuild {
  unitCount: number;
  cues: (NarrationCue | null)[];
  subCues: (NarrationCue | null)[] | null;
}

function parseBuild(path: string): NarrationBuild {
  const parsed: unknown = JSON.parse(fs.readFileSync(path, 'utf8'));
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`${path} is not an object.`);
  }
  const { unitCount, cues, subCues = null } = parsed as Record<string, unknown>;
  if (typeof unitCount !== 'number' || !Number.isInteger(unitCount) || unitCount <= 0) {
    throw new Error(`${path} has no usable unitCount.`);
  }
  if (!Array.isArray(cues) || cues.length !== unitCount) {
    throw new Error(`${path} declares ${unitCount} units but has ${Array.isArray(cues) ? cues.length : 0} cues.`);
  }
  if (subCues !== null && (!Array.isArray(subCues) || subCues.length !== unitCount)) {
    throw new Error(`${path} has subCues that do not match its ${unitCount} units.`);
  }
  return { unitCount, cues: cues as (NarrationCue | null)[], subCues: subCues as (NarrationCue | null)[] | null };
}

async function main(): Promise<void> {
  const manifestPath = readArg('manifest');
  const audioKey = readArg('audio-key');
  const directory = readArg('directory');
  const fileName = readArg('file-name');

  if (!manifestPath || !audioKey || !directory || !fileName) {
    throw new Error('Usage: --manifest <file> --audio-key <key> --directory <dir> --file-name <name>');
  }

  const { unitCount, cues, subCues } = parseBuild(manifestPath);
  await upsertNarration({ fileName, directory, audioKey, unitCount, cues, subCues });

  const covered = cues.filter(Boolean).length;
  console.log(`synced ${directory}/${fileName}`);
  console.log(`  audio key : ${audioKey}`);
  console.log(`  units     : ${unitCount}`);
  console.log(`  covered   : ${covered} (${((covered / unitCount) * 100).toFixed(1)}%)`);
  console.log(`  やさしく  : ${subCues?.filter(Boolean).length ?? 0}`);
}

if (isEntryPoint(import.meta.url)) {
  main().catch((error) => {
    console.error('sync failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
