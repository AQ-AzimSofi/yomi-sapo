#!/usr/bin/env npx tsx
/**
 * OCR a folder of book page images into plain text with Claude or Gemini.
 *
 * Each image is transcribed once and cached as a text file, so rerunning on a folder that
 * is still growing (kindle/page-turner.ts --screenshot-dir) only sends the new pages.
 * Every run then joins all cached pages into one text file, one paragraph per line with a
 * blank line between paragraphs.
 *
 * A Claude model (the default) runs through `claude -p` on the Claude subscription. When several pages
 * in a row fail, as they do at the usage limit, the run stops; rerun it to continue.
 *
 * With a gemini-* model, requests go to the free GEMINI_API_KEY* keys first. GEMINI_API_KEY_PAID is used only once
 * every free key has run out of its daily quota for the model or been rejected.
 * Rate limits, server errors and blocked replies are retried; other request errors fail the page at once.
 *
 * Illustrations, photos, diagrams and tables are cropped out of the page image and left in the
 * text as [IMAGE:<file>] markers, the same markers the EPUB extractor writes.
 *
 * Usage: npx tsx scripts/ocr/ocr-pages.ts <image-dir> [options]; --help lists the options and their defaults.
 *
 * Output:
 *   <out-dir>/pages/<image-stem>.txt   one per image (0001.png -> 0001.txt); delete one to transcribe that page again
 *   <out-dir>/images/<image-stem>-<n>.png  figures cropped from that page
 *   <out-dir>/<image-dir-name>.txt     all pages joined
 *
 * Then `npx tsx scripts/epub-to-book.ts <out-dir>` makes the book from this folder, figures included.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import sharp from 'sharp';
import { CONTINUATION_MARKER, findStrayMarker } from './page-markers';
import { isEntryPoint } from '../shared/entryPoint';
import { formatHelp, isHelpRequested, numberFlag, parseCommandLine, textFlag } from '../shared/cliSchema';
import { loadRepoEnv } from '../shared/repoPaths';
import { isClaudeModel, runClaude } from '../shared/claudeCli';
import {
  PAID_API_KEY_ENV_NAME,
  createKeyPool,
  describeError,
  describeUnusableKey,
  isRetryable,
  pickKey,
  retireKey,
  type KeyPool,
} from '../shared/geminiKeyPool';

const MIME_TYPE_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const MAX_ATTEMPTS = 4;
const MAX_RETRY_WAIT_SECS = 30;
const CLAUDE_CONCURRENCY = 4;
// One page can fail on its own; this many in a row means a usage limit or a sign-in problem.
const MAX_CONSECUTIVE_CLAUDE_FAILURES = 3;

const NO_TEXT_MARKER = '<<NO_TEXT>>';
const FIGURE_MARKER_START = '<<FIGURE';
// Box edges in Gemini's own order and scale: top left bottom right, each 0-1000 of the page image.
const FIGURE_MARKER_PATTERN = /^<<FIGURE (\d+) (\d+) (\d+) (\d+)>>$/;
const FIGURE_BOX_SCALE = 1000;
// Gemini's boxes can clip a figure's edge; a thin margin keeps it without reaching the text around it.
const FIGURE_MARGIN_RATIO = 0.01;
const IMAGE_MARKER_AT_START = /^\[IMAGE:[^\]]+\]/;
const IMAGE_MARKER_AT_END = /\[IMAGE:[^\]]+\]$/;

const OCR_PROMPT = `この画像は電子書籍リーダーで表示した本の1ページです。本文のテキストだけを書き起こしてください。

## ルール
- 一字一句そのまま書き写す。要約・修正・補足はしない
- 縦書きは右の行から左の行へ、横書きは上の行から下の行へ読む
- 画面上部の書名や、下部の「Page 30 of 183」「Location 12 of 2218」「mins left in chapter」などのリーダーの表示は書かない
- ルビ（ふりがな）は書かず、親文字だけを書く
- 画面上の折り返しは無視して、1つの段落を1行にまとめる。段落と段落の間には空行を1つ入れる
- 見出しや目次の項目は、それぞれ独立した1行にする
- 前置き、説明、マークダウン記法は付けない
- ページが前のページの段落の途中から始まっている（最初の行に字下げがなく、文の途中から続いている）場合は、1行目に ${CONTINUATION_MARKER} とだけ書き、2行目から本文を書く
- 挿絵・写真・図・グラフ・表などの図版は、読む順番どおりの位置に ${FIGURE_MARKER_START} 上端 左端 下端 右端>> と1行で書く（例: ${FIGURE_MARKER_START} 120 80 640 920>>）。座標は画像全体の縦と横をそれぞれ0〜1000とした整数で、図版全体を囲む。図版の中の文字は書き写さない。図版の外にあるキャプションは本文として書く。出版社のロゴや飾り罫などの装飾は図版にしない
- 挿絵だけのページは ${FIGURE_MARKER_START} …>> の1行だけを書く
- 表紙や白紙など、本文も図版もないページは ${NO_TEXT_MARKER} とだけ書く`;

interface CliOptions {
  imageDir: string;
  outDir: string;
  model: string;
  concurrency?: number;
}

interface Transcriber {
  transcribePage: (job: PageJob) => Promise<string>;
  concurrency: number;
  maxConsecutiveFailures: number;
  description: string;
}

interface GeminiContext {
  keyPool: KeyPool;
  model: string;
  imageDir: string;
}

interface OcrContext {
  transcriber: Transcriber;
  imageDir: string;
  pagesDir: string;
  figuresDir: string;
}

interface FigureBox {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

interface PixelRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PageJob {
  imageName: string;
  keyIndex: number;
}

interface PageText {
  continuesPreviousPage: boolean;
  text: string;
}

export const OCR_FLAGS = {
  outDir: textFlag({
    name: 'out-dir',
    valueName: 'dir',
    defaultLabel: '<image-dir>-ocr, next to the image folder',
    description: 'Where the page texts, figures and joined text go',
  }),
  model: textFlag({ name: 'model', valueName: 'name', defaultValue: 'claude-opus-5-6', description: 'Claude model (an id or an alias such as opus) or a gemini-* model' }),
  concurrency: numberFlag({
    name: 'concurrency',
    valueName: 'n',
    isInteger: true,
    min: 1,
    defaultLabel: `${CLAUDE_CONCURRENCY} for Claude, one per free key for Gemini`,
    description: 'Pages transcribed at once',
  }),
};

export const HELP_TEXT = formatHelp(OCR_FLAGS, {
  summary: 'OCR a folder of book page images into plain text with Claude or Gemini',
  usage: ['npx tsx scripts/ocr/ocr-pages.ts <image-dir> [options]'],
});

export function parseCliOptions(args: string[]): CliOptions {
  const { flags, positionals } = parseCommandLine(OCR_FLAGS, args);
  const [imageDir] = positionals;
  if (!imageDir) throw new Error('Pass the folder of page images (see --help).');
  if (!existsSync(imageDir)) throw new Error(`Image folder not found: ${imageDir}`);
  const resolvedImageDir = path.resolve(imageDir);
  return {
    imageDir: resolvedImageDir,
    // Kept next to the image folder, not inside it, so a page-turner.ts screenshot folder holds only page images.
    outDir: path.resolve(flags.outDir ?? `${resolvedImageDir}-ocr`),
    model: flags.model,
    concurrency: flags.concurrency,
  };
}

async function listImageNames(imageDir: string): Promise<string[]> {
  const entries = await readdir(imageDir);
  const imageNames = entries
    .filter((name) => path.extname(name).toLowerCase() in MIME_TYPE_BY_EXTENSION)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  // Page text is cached per name without the extension, so 0001.png and 0001.jpg would overwrite each other.
  const pageNames = imageNames.map((imageName) => path.parse(imageName).name);
  const sharedPageName = pageNames.find((pageName, index) => pageNames.indexOf(pageName) !== index);
  if (sharedPageName) throw new Error(`Two images in ${imageDir} are both named "${sharedPageName}"; rename or remove one.`);
  return imageNames;
}

function pageTextPath(pagesDir: string, imageName: string): string {
  return path.join(pagesDir, `${path.parse(imageName).name}.txt`);
}

function readTranscript(reply: string): string {
  const transcript = reply.trim();
  return transcript === NO_TEXT_MARKER ? '' : transcript;
}

/** One stream-json user message: the only claude -p input format that carries an image. */
export function formatPageMessage(imageBase64: string, mimeType: string): string {
  const content = [
    { type: 'image', source: { type: 'base64', media_type: mimeType, data: imageBase64 } },
    { type: 'text', text: 'このページを書き起こしてください。' },
  ];
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
}

async function transcribeWithClaude(model: string, imagePath: string): Promise<string> {
  const imageBase64 = (await readFile(imagePath)).toString('base64');
  const mimeType = MIME_TYPE_BY_EXTENSION[path.extname(imagePath).toLowerCase()];
  const reply = await runClaude({
    model,
    stdin: formatPageMessage(imageBase64, mimeType),
    // claude -p accepts stream-json input only with stream-json output, which in turn needs --verbose.
    extraArgs: ['--system-prompt', OCR_PROMPT, '--effort', 'low', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
  });
  if (!reply.trim()) throw new Error('empty response from claude -p');
  return readTranscript(reply);
}

async function transcribeWithGemini(client: GoogleGenAI, model: string, imagePath: string): Promise<string> {
  const imageBase64 = (await readFile(imagePath)).toString('base64');
  const mimeType = MIME_TYPE_BY_EXTENSION[path.extname(imagePath).toLowerCase()];
  const response = await client.models.generateContent({
    model,
    contents: [{ text: OCR_PROMPT }, { inlineData: { mimeType, data: imageBase64 } }],
  });
  // Read the parts directly: response.text warns on every Gemini 3 reply because of its thoughtSignature part.
  const answerParts = (response.candidates?.[0]?.content?.parts ?? []).filter((part) => part.text && !part.thought);
  const transcript = answerParts.map((part) => part.text).join('').trim();
  // A page with no text answers NO_TEXT_MARKER, so an empty reply means the request was blocked (e.g. RECITATION).
  if (!transcript) throw new Error(`empty response (finishReason: ${response.candidates?.[0]?.finishReason ?? 'unknown'})`);
  return readTranscript(transcript);
}

async function transcribePageWithGemini(context: GeminiContext, job: PageJob, attemptNumber = 1): Promise<string> {
  // Each retry moves to the next key, so one key's transient errors do not sink the page.
  const key = pickKey(context.keyPool, job.keyIndex + attemptNumber - 1);
  if (!key) throw new Error(`no usable free key left for ${context.model} and ${PAID_API_KEY_ENV_NAME} is not set`);
  try {
    return await transcribeWithGemini(key.client, context.model, path.join(context.imageDir, job.imageName));
  } catch (error) {
    const isFreeKey = key !== context.keyPool.paidKey;
    const unusableKeyReason = isFreeKey ? describeUnusableKey(error, context.model) : undefined;
    if (unusableKeyReason) {
      retireKey(context.keyPool, key, unusableKeyReason);
      return transcribePageWithGemini(context, job, attemptNumber);
    }
    const isLastAttempt = attemptNumber >= MAX_ATTEMPTS;
    if (isLastAttempt || !isRetryable(error)) throw error;
    const waitSecs = Math.min(MAX_RETRY_WAIT_SECS, attemptNumber * 10);
    console.log(`  ${job.imageName}: attempt ${attemptNumber} failed (${describeError(error)}), retrying in ${waitSecs}s`);
    await sleep(waitSecs * 1000);
    return transcribePageWithGemini(context, job, attemptNumber + 1);
  }
}

function createTranscriber({ model, imageDir, concurrency }: CliOptions): Transcriber {
  if (isClaudeModel(model)) {
    return {
      transcribePage: (job) => transcribeWithClaude(model, path.join(imageDir, job.imageName)),
      concurrency: concurrency ?? CLAUDE_CONCURRENCY,
      maxConsecutiveFailures: MAX_CONSECUTIVE_CLAUDE_FAILURES,
      description: 'claude -p',
    };
  }
  const keyPool = createKeyPool();
  const paidKeyNote = keyPool.paidKey ? `, ${PAID_API_KEY_ENV_NAME} as fallback` : '';
  return {
    transcribePage: (job) => transcribePageWithGemini({ keyPool, model, imageDir }, job),
    concurrency: concurrency ?? Math.max(keyPool.freeKeys.length, 1),
    maxConsecutiveFailures: Infinity,
    description: `${keyPool.freeKeys.length} free key(s)${paidKeyNote}`,
  };
}

function parseFigureBox(markerLine: string): FigureBox {
  const match = FIGURE_MARKER_PATTERN.exec(markerLine);
  if (!match) throw new Error(`malformed figure marker "${markerLine}"`);
  const [top, left, bottom, right] = match.slice(1).map(Number);
  const isInsidePage = bottom <= FIGURE_BOX_SCALE && right <= FIGURE_BOX_SCALE;
  const hasArea = top < bottom && left < right;
  if (!isInsidePage || !hasArea) throw new Error(`figure marker "${markerLine}" is not a box inside the page`);
  return { top, left, bottom, right };
}

function toPixelRegion(box: FigureBox, pageSize: { width: number; height: number }): PixelRegion {
  const marginX = pageSize.width * FIGURE_MARGIN_RATIO;
  const marginY = pageSize.height * FIGURE_MARGIN_RATIO;
  const left = Math.max(0, Math.floor((box.left / FIGURE_BOX_SCALE) * pageSize.width - marginX));
  const top = Math.max(0, Math.floor((box.top / FIGURE_BOX_SCALE) * pageSize.height - marginY));
  const right = Math.min(pageSize.width, Math.ceil((box.right / FIGURE_BOX_SCALE) * pageSize.width + marginX));
  const bottom = Math.min(pageSize.height, Math.ceil((box.bottom / FIGURE_BOX_SCALE) * pageSize.height + marginY));
  return { left, top, width: right - left, height: bottom - top };
}

/** Crops each figure marker's box out of the page image and swaps the marker for an [IMAGE:] marker naming the crop. */
async function saveFigures(transcript: string, imagePath: string, figuresDir: string): Promise<string> {
  const lines = transcript.split('\n').map((line) => line.trim());
  const figureLineIndexes = lines.flatMap((line, lineIndex) => (line.startsWith(FIGURE_MARKER_START) ? [lineIndex] : []));
  if (figureLineIndexes.length === 0) return transcript;

  const { width, height } = await sharp(imagePath).metadata();
  if (!width || !height) throw new Error(`could not read the size of ${imagePath}`);
  const pageStem = path.parse(imagePath).name;
  await mkdir(figuresDir, { recursive: true });
  const savedLines = await Promise.all(
    lines.map(async (line, lineIndex) => {
      const figureNumber = figureLineIndexes.indexOf(lineIndex) + 1;
      if (figureNumber === 0) return line;
      const figureFileName = `${pageStem}-${figureNumber}.png`;
      const region = toPixelRegion(parseFigureBox(line), { width, height });
      await sharp(imagePath).extract(region).toFile(path.join(figuresDir, figureFileName));
      return `[IMAGE:${figureFileName}]`;
    }),
  );
  return savedLines.join('\n');
}

/** Returns the names of the images left without a transcript: failed, or not started because the run stopped. */
export async function transcribePages(context: OcrContext, imageNames: string[]): Promise<string[]> {
  const queue: PageJob[] = imageNames.map((imageName, keyIndex) => ({ imageName, keyIndex }));
  const finishedImageNames: string[] = [];
  const failedImageNames: string[] = [];
  const { concurrency, maxConsecutiveFailures } = context.transcriber;
  const hasStopped = (): boolean => {
    const latestImageNames = finishedImageNames.slice(-maxConsecutiveFailures);
    return latestImageNames.length >= maxConsecutiveFailures && latestImageNames.every((imageName) => failedImageNames.includes(imageName));
  };

  const runWorker = async (): Promise<void> => {
    while (queue.length > 0 && !hasStopped()) {
      const job = queue.shift();
      if (!job) return;
      try {
        const transcript = await context.transcriber.transcribePage(job);
        const pageText = await saveFigures(transcript, path.join(context.imageDir, job.imageName), context.figuresDir);
        const strayMarker = findStrayMarker(pageText);
        if (strayMarker) throw new Error(`the reply left "${strayMarker}" where it is not read`);
        await writeFile(pageTextPath(context.pagesDir, job.imageName), pageText);
        finishedImageNames.push(job.imageName);
        console.log(`[${finishedImageNames.length}/${imageNames.length}] ${job.imageName}: ${pageText.length} chars`);
      } catch (error) {
        finishedImageNames.push(job.imageName);
        failedImageNames.push(job.imageName);
        console.log(`[${finishedImageNames.length}/${imageNames.length}] ${job.imageName}: FAILED (${describeError(error)})`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => runWorker()));
  if (queue.length > 0) console.log(`Stopped after ${maxConsecutiveFailures} failed pages in a row; ${queue.length} page(s) not started`);
  return [...failedImageNames, ...queue.map((job) => job.imageName)];
}

function parsePageText(pageFileContent: string): PageText {
  const continuesPreviousPage = pageFileContent.startsWith(CONTINUATION_MARKER);
  const body = continuesPreviousPage ? pageFileContent.slice(CONTINUATION_MARKER.length) : pageFileContent;
  return { continuesPreviousPage, text: body.trim().replace(/\n+/g, '\n\n') };
}

async function readPageTexts(pagesDir: string, imageNames: string[]): Promise<PageText[]> {
  const pagePaths = imageNames.map((imageName) => pageTextPath(pagesDir, imageName)).filter((pagePath) => existsSync(pagePath));
  const pageFileContents = await Promise.all(pagePaths.map((pagePath) => readFile(pagePath, 'utf8')));
  return pageFileContents.map(parsePageText);
}

function joinPages(pages: PageText[]): string {
  return pages.reduce((joinedText, page) => {
    if (!page.text) return joinedText;
    if (!joinedText) return page.text;
    // A paragraph split by the page break is glued back together; Japanese needs no space at the seam.
    // A figure at the seam stays its own paragraph, so the text continues after it instead.
    const isFigureAtSeam = IMAGE_MARKER_AT_END.test(joinedText) || IMAGE_MARKER_AT_START.test(page.text);
    const isGlued = page.continuesPreviousPage && !isFigureAtSeam;
    return joinedText + (isGlued ? '' : '\n\n') + page.text;
  }, '');
}

async function main(options: CliOptions): Promise<void> {
  const transcriber = createTranscriber(options);
  const pagesDir = path.join(options.outDir, 'pages');
  await mkdir(pagesDir, { recursive: true });

  const imageNames = await listImageNames(options.imageDir);
  if (imageNames.length === 0) throw new Error(`No images (${Object.keys(MIME_TYPE_BY_EXTENSION).join(', ')}) in ${options.imageDir}`);
  const pendingImageNames = imageNames.filter((imageName) => !existsSync(pageTextPath(pagesDir, imageName)));
  console.log(
    `${imageNames.length} images, ${imageNames.length - pendingImageNames.length} already done, ${pendingImageNames.length} to transcribe ` +
      `(${options.model}, ${transcriber.concurrency} at a time, ${transcriber.description})`,
  );

  const figuresDir = path.join(options.outDir, 'images');
  const context: OcrContext = { transcriber, imageDir: options.imageDir, pagesDir, figuresDir };
  const missingImageNames = await transcribePages(context, pendingImageNames);

  const joinedText = joinPages(await readPageTexts(pagesDir, imageNames));
  const outputPath = path.join(options.outDir, `${path.basename(options.imageDir)}.txt`);
  await writeFile(outputPath, `${joinedText}\n`);
  console.log(`Wrote ${joinedText.length} chars to ${outputPath}`);

  if (missingImageNames.length === 0) return;
  throw new Error(`${missingImageNames.length} page(s) are missing from the text: ${missingImageNames.join(', ')}. Rerun to retry them.`);
}

async function runCli(args: string[]): Promise<void> {
  if (args.length === 0 || isHelpRequested(args)) {
    console.log(HELP_TEXT);
    return;
  }
  await main(parseCliOptions(args));
}

if (isEntryPoint(import.meta.url)) {
  loadRepoEnv();
  runCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(describeError(error));
    // process.exit() while Gemini's sockets are still closing trips a libuv assertion on Windows; let the event loop drain instead.
    process.exitCode = 1;
  });
}
