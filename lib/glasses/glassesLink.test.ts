import { describe, expect, it } from 'vitest';
import {
  glassesSocketUrl,
  linesAround,
  parseGlassesLinkFragment,
  parseRelayCommand,
  parseStoredGlassesLink,
} from './glassesLink';

const CONFIG = { relayUrl: 'wss://relay.example/ws', token: 'secret' };
const unit = (globalIndex: number, main: string) => ({ globalIndex, main, sub: null });

describe('parseGlassesLinkFragment', () => {
  it('Test_parseGlassesLinkFragment_ReadsRelayAndToken', () => {
    expect(parseGlassesLinkFragment('#relay=wss%3A%2F%2Frelay.example%2Fws&token=secret')).toEqual(CONFIG);
  });

  it('Test_parseGlassesLinkFragment_RejectsANonWebSocketAddress', () => {
    expect(parseGlassesLinkFragment('#relay=https%3A%2F%2Frelay.example&token=secret')).toBeNull();
  });

  it('Test_parseGlassesLinkFragment_RejectsAPlainWsAddress', () => {
    expect(parseGlassesLinkFragment('#relay=ws%3A%2F%2F100.64.0.1%2Fws&token=secret')).toBeNull();
  });

  it('Test_parseGlassesLinkFragment_RejectsAMissingToken', () => {
    expect(parseGlassesLinkFragment('#relay=wss%3A%2F%2Frelay.example%2Fws')).toBeNull();
  });
});

describe('parseStoredGlassesLink', () => {
  it('Test_parseStoredGlassesLink_ReadsWhatTheLinkPageSaved', () => {
    expect(parseStoredGlassesLink(JSON.stringify(CONFIG))).toEqual(CONFIG);
  });

  it('Test_parseStoredGlassesLink_TreatsBrokenJsonAsNoLink', () => {
    expect(parseStoredGlassesLink('{')).toBeNull();
  });

  it('Test_parseStoredGlassesLink_TreatsNothingStoredAsNoLink', () => {
    expect(parseStoredGlassesLink(null)).toBeNull();
  });
});

describe('glassesSocketUrl', () => {
  it('Test_glassesSocketUrl_AddsTheTokenAsAQueryParameter', () => {
    expect(glassesSocketUrl({ relayUrl: 'wss://relay.example/ws', token: 'a&b' })).toBe('wss://relay.example/ws?token=a%26b');
  });
});

describe('linesAround', () => {
  it('Test_linesAround_GivesTheSentenceAndItsNeighboursWithoutFurigana', () => {
    const units = [unit(0, '一つ目。'), unit(1, '<ruby>漢字<rt>かんじ</rt></ruby>の文。'), unit(2, '三つ目。')];
    expect(linesAround(units, 1, 'main')).toEqual({ previous: '一つ目。', current: '漢字の文。', next: '三つ目。' });
  });

  it('Test_linesAround_LeavesMissingNeighboursEmpty', () => {
    expect(linesAround([unit(0, '一つ目。')], 0, 'main')).toEqual({ previous: '', current: '一つ目。', next: '' });
  });
});

describe('linesAround with the rephrase', () => {
  it('Test_linesAround_SubPart_ShowsTheRephraseAndFallsBackToMain', () => {
    const units = [{ globalIndex: 0, main: '原文。', sub: '言い換え。' }, { globalIndex: 1, main: '二つ目。', sub: null }];
    expect(linesAround(units, 0, 'sub')).toEqual({ previous: '', current: '言い換え。', next: '二つ目。' });
  });
});

describe('parseRelayCommand', () => {
  it('Test_parseRelayCommand_ReadsAKnownCommand', () => {
    expect(parseRelayCommand('{"type":"command","action":"nextLine","issuedMs":1}')).toBe('nextLine');
  });

  it('Test_parseRelayCommand_IgnoresOtherMessages', () => {
    expect(parseRelayCommand('{"type":"lines","lines":null}')).toBeNull();
  });

  it('Test_parseRelayCommand_IgnoresAnUnknownAction', () => {
    expect(parseRelayCommand('{"type":"command","action":"deleteAll"}')).toBeNull();
  });
});
