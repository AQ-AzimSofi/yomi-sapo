import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELP_TEXT, formatPageMessage, parseCliOptions, transcribePages } from './ocr-pages';

const IMAGE_DIR = os.tmpdir();

describe('parseCliOptions', () => {
  it('Test_parseCliOptions_Defaults', () => {
    expect(parseCliOptions([IMAGE_DIR])).toEqual({
      imageDir: path.resolve(IMAGE_DIR),
      outDir: `${path.resolve(IMAGE_DIR)}-ocr`,
      model: 'claude-opus-5-6',
      concurrency: undefined,
    });
  });

  it('Test_parseCliOptions_EveryFlag', () => {
    const options = parseCliOptions([IMAGE_DIR, '--out-dir', 'out', '--model', 'gemini-x', '--concurrency', '3']);
    expect(options).toMatchObject({ outDir: path.resolve('out'), model: 'gemini-x', concurrency: 3 });
  });

  it('Test_parseCliOptions_ConcurrencyMustBePositive', () => {
    expect(() => parseCliOptions([IMAGE_DIR, '--concurrency', '0'])).toThrow('--concurrency must be a whole number of at least 1, got "0".');
  });

  it('Test_parseCliOptions_MissingFolderThrows', () => {
    expect(() => parseCliOptions(['--model', 'gemini-x'])).toThrow('Pass the folder of page images');
  });
});

describe('HELP_TEXT', () => {
  it('Test_HELP_TEXT_ShowsTheSchemaDefaults', () => {
    expect(HELP_TEXT).toContain('(default: claude-opus-5-6)');
    expect(HELP_TEXT).toContain('Pages transcribed at once (default: 4 for Claude, one per free key for Gemini)');
  });
});

describe('formatPageMessage', () => {
  it('Test_formatPageMessage_CarriesTheImageOnOneLine', () => {
    const message = formatPageMessage('QUJD', 'image/png');
    expect(message.trimEnd()).not.toContain('\n');
    expect(JSON.parse(message).message.content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } });
  });
});

describe('transcribePages', () => {
  const IMAGE_NAMES = ['1.png', '2.png', '3.png', '4.png', '5.png'];
  const state = { pagesDir: '' };

  beforeEach(async () => {
    state.pagesDir = await mkdtemp(path.join(os.tmpdir(), 'ocr-pages-'));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(state.pagesDir, { recursive: true });
  });

  function transcribeWithFailures(failingImageNames: string[], maxConsecutiveFailures: number) {
    const transcribePage = vi.fn(async ({ imageName }: { imageName: string }) => {
      if (failingImageNames.includes(imageName)) throw new Error('usage limit');
      return `text of ${imageName}`;
    });
    const transcriber = { transcribePage, concurrency: 1, maxConsecutiveFailures, description: 'fake' };
    const missing = transcribePages({ transcriber, imageDir: '', pagesDir: state.pagesDir, figuresDir: '' }, IMAGE_NAMES);
    return { transcribePage, missing };
  }

  it('Test_transcribePages_StopsAfterFailuresInARow', async () => {
    const { transcribePage, missing } = transcribeWithFailures(['2.png', '3.png'], 2);
    expect(await missing).toEqual(['2.png', '3.png', '4.png', '5.png']);
    expect(transcribePage).toHaveBeenCalledTimes(3);
    expect(await readFile(path.join(state.pagesDir, '1.txt'), 'utf8')).toBe('text of 1.png');
  });

  it('Test_transcribePages_SeparateFailuresDoNotStopTheRun', async () => {
    const { missing } = transcribeWithFailures(['2.png', '4.png'], 2);
    expect(await missing).toEqual(['2.png', '4.png']);
  });

  it('Test_transcribePages_NoFailureLimitTriesEveryPage', async () => {
    const { transcribePage } = transcribeWithFailures(IMAGE_NAMES, Infinity);
    await vi.waitFor(() => expect(transcribePage).toHaveBeenCalledTimes(5));
  });
});
