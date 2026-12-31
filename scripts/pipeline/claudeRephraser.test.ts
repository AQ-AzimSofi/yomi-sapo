import { describe, expect, it, vi } from 'vitest';
import { formatPairs, rephraseWithClaude } from '../utils/claude-rephrase';
import { createClaudeRephraser } from './rephraseChunk';

vi.mock('../utils/claude-rephrase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/claude-rephrase')>()),
  rephraseWithClaude: vi.fn(),
}));

describe('createClaudeRephraser', () => {
  it('Test_createClaudeRephraser_LongParagraphIsAskedInBlocks', async () => {
    vi.mocked(rephraseWithClaude).mockImplementation(async (blocks) => ({ text: formatPairs(blocks, new Map()), skippedParagraphs: [], attempts: 1 }));
    const { signal } = new AbortController();

    const output = await createClaudeRephraser('opus').rephraseChunk('<ruby>一<rt>いち</rt></ruby>。二。三。\n\n四。', { chunkIndex: 0, workerIndex: 0, signal });

    expect(rephraseWithClaude).toHaveBeenCalledWith(['一。二。', '三。', '四。'], 'opus', signal);
    expect(output.readerText).toBe('< 一。二。\n>> 一。二。\n\n< 三。\n>> 三。\n\n< 四。\n>> 四。');
  });
});
