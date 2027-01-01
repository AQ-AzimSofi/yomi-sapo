import { sql } from './connection';
import { runWriteTransaction } from './writeTransaction';
import type { NarrationCue } from '@/lib/types';

export interface NarrationRow {
  audio_key: string;
  unit_count: number;
  cues: (NarrationCue | null)[];
  sub_cues: (NarrationCue | null)[] | null;
}

export async function getNarration(
  fileName: string,
  directory: string
): Promise<NarrationRow | null> {
  const [row] = await sql<NarrationRow[]>`
    SELECT audio_key, unit_count, cues, sub_cues
    FROM narration
    WHERE file_name = ${fileName} AND directory = ${directory}
  `;
  return row ?? null;
}

// The ::text step is load-bearing: casting a JS string straight to jsonb makes
// the driver send it as a jsonb *string*, storing "[...]" instead of the array,
// which the reader then rejects as a malformed manifest.
export async function upsertNarration(entry: {
  fileName: string;
  directory: string;
  audioKey: string;
  unitCount: number;
  cues: (NarrationCue | null)[];
  subCues: (NarrationCue | null)[] | null;
}): Promise<void> {
  const subCuesJson = entry.subCues && JSON.stringify(entry.subCues);
  await runWriteTransaction(sql, async (tx) => {
    await tx`
      INSERT INTO narration (file_name, directory, audio_key, unit_count, cues, sub_cues, created_at, updated_at)
      VALUES (
        ${entry.fileName}, ${entry.directory}, ${entry.audioKey}, ${entry.unitCount},
        ${JSON.stringify(entry.cues)}::text::jsonb, ${subCuesJson}::text::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
      ON CONFLICT (file_name, directory)
      DO UPDATE SET
        audio_key = ${entry.audioKey},
        unit_count = ${entry.unitCount},
        cues = ${JSON.stringify(entry.cues)}::text::jsonb,
        sub_cues = ${subCuesJson}::text::jsonb,
        updated_at = CURRENT_TIMESTAMP
    `;
  });
}
