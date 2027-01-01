import { describe, expect, it } from 'vitest';
import { isClaudeModel } from './claudeCli';

describe('isClaudeModel', () => {
  it('Test_isClaudeModel_ClaudeAlias', () => {
    expect(isClaudeModel('sonnet')).toBe(true);
  });

  it('Test_isClaudeModel_GeminiModel', () => {
    expect(isClaudeModel('gemini-3-flash-preview')).toBe(false);
  });
});
