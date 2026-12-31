import { describe, expect, it } from 'vitest';
import { splitIntoBlocks } from './sentenceBlocks';

const sentenceOf = (length: number) => `${'あ'.repeat(length - 1)}。`;

describe('splitIntoBlocks', () => {
  it('Test_splitIntoBlocks_ShortParagraphStaysWhole', () => {
    expect(splitIntoBlocks('吾輩は猫である。名前はまだ無い。')).toEqual(['吾輩は猫である。名前はまだ無い。']);
  });

  it('Test_splitIntoBlocks_ThirdSentenceStartsANewBlock', () => {
    expect(splitIntoBlocks('一。二。三。')).toEqual(['一。二。', '三。']);
  });

  it('Test_splitIntoBlocks_SentencesFillingTheLimitShareABlock', () => {
    expect(splitIntoBlocks(sentenceOf(45) + sentenceOf(45))).toHaveLength(1);
  });

  it('Test_splitIntoBlocks_SentencesOverTheLimitAreSeparated', () => {
    expect(splitIntoBlocks(sentenceOf(45) + sentenceOf(46))).toEqual([sentenceOf(45), sentenceOf(46)]);
  });

  it('Test_splitIntoBlocks_ShortQuotationIsNotCut', () => {
    expect(splitIntoBlocks('彼は「一。二。三。」と言った。')).toEqual(['彼は「一。二。三。」と言った。']);
  });

  it('Test_splitIntoBlocks_LongQuotationIsCutAtItsSentences', () => {
    const quotation = `「${sentenceOf(70)}${sentenceOf(70)}」と言った。`;
    expect(splitIntoBlocks(quotation)).toEqual([`「${sentenceOf(70)}`, `${sentenceOf(70)}」と言った。`]);
  });

  it('Test_splitIntoBlocks_QuestionBeforeAParticleIsNotAnEnd', () => {
    expect(splitIntoBlocks('なぜ？と思った。二。三。')).toEqual(['なぜ？と思った。二。', '三。']);
  });

  it('Test_splitIntoBlocks_SentenceStartingWithToIsCut', () => {
    expect(splitIntoBlocks('一。二。とはいえ三。')).toEqual(['一。二。', 'とはいえ三。']);
  });

  it('Test_splitIntoBlocks_FootnoteMarkStaysWithItsSentence', () => {
    expect(splitIntoBlocks('一。二。<sup>*2</sup>三。')).toEqual(['一。二。<sup>*2</sup>', '三。']);
  });

  it('Test_splitIntoBlocks_BracketedFootnoteMarkStaysWithItsSentence', () => {
    expect(splitIntoBlocks('一。二。［４］三。［14］')).toEqual(['一。二。［４］', '三。［14］']);
  });

  it('Test_splitIntoBlocks_OtherBracketsAreNotCut', () => {
    expect(splitIntoBlocks('《一？二？三？》')).toEqual(['《一？二？三？》']);
    expect(splitIntoBlocks('〝一？二？三？〟と思う。')).toEqual(['〝一？二？三？〟と思う。']);
    expect(splitIntoBlocks('【一？】【二？】')).toEqual(['【一？】【二？】']);
  });

  it('Test_splitIntoBlocks_ParticleAfterASpaceIsNotCut', () => {
    expect(splitIntoBlocks('一。なぜ？　と思った。')).toEqual(['一。なぜ？　と思った。']);
    expect(splitIntoBlocks('なぜ？　と思った。二。三。')).toHaveLength(2);
    expect(splitIntoBlocks('一。二？なんて言う。三。')).toEqual(['一。二？なんて言う。', '三。']);
  });

  it('Test_splitIntoBlocks_NewSentenceStartingWithToAfterAQuestionIsCut', () => {
    expect(splitIntoBlocks('一。なぜ？　とりあえず三。')).toHaveLength(2);
    expect(splitIntoBlocks('一。なぜ？　ところで三。')).toHaveLength(2);
  });

  it('Test_splitIntoBlocks_ClosingBracketWithoutAnOpeningOne', () => {
    expect(splitIntoBlocks('一」二。三。四。')).toEqual(['一」二。三。', '四。']);
  });

  it('Test_splitIntoBlocks_ImageMarkerAndHeadingStayWhole', () => {
    expect(splitIntoBlocks('[IMAGE:images/001.png]')).toEqual(['[IMAGE:images/001.png]']);
    expect(splitIntoBlocks('第一章')).toEqual(['第一章']);
  });

  it('Test_splitIntoBlocks_KeepsEveryCharacterButTheSpaceBetweenSentences', () => {
    expect(splitIntoBlocks('え？　本当！　一。二。').join('')).toBe('え？本当！一。二。');
  });
});
