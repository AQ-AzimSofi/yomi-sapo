import { stripFurigana } from '@/lib/utils/furiganaParser';
import { HIDDEN_SUB_ITEM_INDEX, itemMainText, pageStartIndex, type ReaderItem } from './bookModel';

const IMAGE_MARKER = /\[IMAGE:[^\]]+\]/g;
const REPHRASE_COPY_PREFIX = '> ';

function toCopyLines(text: string): string[] {
  return stripFurigana(text.replace(IMAGE_MARKER, ''))
    .split('\n')
    .filter((line) => line.trim().length > 0);
}

function pageSlice<T>(units: readonly T[], firstPage: number, lastPage: number): readonly T[] {
  return units.slice(pageStartIndex(firstPage), pageStartIndex(lastPage + 1));
}

/**
 * The text the reader puts on the clipboard for a run of pages: one line per
 * unit line, without furigana and without the illustration markers, which only
 * mean something to the reader. A line that held nothing but a marker is dropped.
 */
export function copyTextForPages(mainTexts: readonly string[], firstPage: number, lastPage: number): string {
  return pageSlice(mainTexts, firstPage, lastPage).flatMap(toCopyLines).join('\n');
}

/** As copyTextForPages, with each unit's rewrites the reader shows after it as "> " lines. */
export function copyTextWithRephraseForPages(items: readonly ReaderItem[], firstPage: number, lastPage: number): string {
  return pageSlice(items, firstPage, lastPage)
    .flatMap((item) => [
      ...toCopyLines(itemMainText(item)),
      ...('head' in item ? item.subItems : [])
        .filter((_, sub_i) => sub_i !== HIDDEN_SUB_ITEM_INDEX)
        .flatMap(toCopyLines)
        .map((line) => REPHRASE_COPY_PREFIX + line),
    ])
    .join('\n');
}
