/**
 * アプリケーション全体で使用される定数と設定値
 */

// デフォルト値（サブディレクトリ対応）
// No default file: pages opened without a book go to the library.
export const DEFAULT_FILE_NAME = null;
// AIモデルの設定
export const AI_MODELS = {
  GEMINI_FLASH: 'gemini-2.0-flash-exp',
  GEMINI_2_5_FLASH: 'gemini-2.5-flash',
  GEMINI_2_5_FLASH_LITE: 'gemini-2.5-flash-lite',
  GEMINI_3_5_FLASH: 'gemini-3.5-flash',
  GEMINI_3_FLASH_PREVIEW: 'gemini-3-flash-preview',
  GEMINI_PRO: 'gemini-1.5-pro-latest',
} as const;

// ビジュアルノベル処理のリトライ設定
export const VN_RETRY_CONFIG = {
  MAX_ATTEMPTS: 4,
  INITIAL_ATTEMPT: 1,
} as const;

// マークダウン解析パターン
export const MARKDOWN_PATTERNS = {
  HEADING_PREFIX: '<',
  HEADING_PREFIX_FULLWIDTH: '＜',
  SUBITEM_PREFIX: '>>',
  BOLD_PATTERN: /\*\*(.*?)\*\*/g,
  HEADING_HASH: '##',
  HEADING_HASH_FULLWIDTH: '＃＃',
} as const;

// APIルート
export const API_ROUTES = {
  READ_TEXT: '/api/read-public-txt',
  READ_BOOKMARK: '/api/read-bookmark',
  WRITE_BOOKMARK: '/api/write-bookmark',
  LIST_TEXT_FILES: '/api/list-text-files',
  EXPLAIN_SENTENCE: '/api/explain-sentence',
  PRIORITIZE: '/api/prioritize',
  TRANSLATE: '/api/translate',
  NARRATION: '/api/narration',
  GLASSES_RELAY: '/api/glasses-relay',
  BOOK_COVER: '/api/covers',
  BOOK_ASSET: '/api/book-assets',
  VOCABULARY: '/api/vocabulary',
  AUTH_LOGIN: '/api/auth?action=login',
  AUTH_LOGOUT: '/api/auth?action=logout',
  AUTH_SESSION: '/api/auth?action=session',
  // Text entries management
  TEXT_ENTRIES: '/api/text-entries',
  // TTS
  TTS: '/api/tts',
  // Ruby Registry
  RUBY_REGISTRY: '/api/ruby-registry',
  // Library
  LIBRARY_PROGRESS: '/api/library-progress',
  // DB Sync
  DB_SYNC: '/api/db-sync',
} as const;

// Guest mode passes the reader's own API key to paid endpoints via these headers.
// The key is stored only in the browser and never falls back to the owner's key.
export const GUEST_KEY_HEADERS = {
  GEMINI: 'x-guest-gemini-key',
  TTS: 'x-guest-tts-key',
  TRANSLATE: 'x-guest-translate-key',
} as const;

// Importance analysis: how the reader marks each score (1 = least important, 5 = most).
// A left rule in the accent color grows heavier and darker with the score, `opacity`
// fades the less important units, and `label` names the level; how the reader applies
// them lives in ReadingContent.
export type PriorityScore = 1 | 2 | 3 | 4 | 5;

export interface PriorityLevel {
  ruleWidthPx: number;
  ruleTintPercent: number;
  opacity: number;
  label: string;
}

export const PRIORITY_LEVELS: Record<PriorityScore, PriorityLevel> = {
  5: { ruleWidthPx: 3, ruleTintPercent: 100, opacity: 1, label: '最重要' },
  4: { ruleWidthPx: 2, ruleTintPercent: 100, opacity: 1, label: '重要' },
  3: { ruleWidthPx: 2, ruleTintPercent: 55, opacity: 0.9, label: '標準' },
  2: { ruleWidthPx: 1, ruleTintPercent: 55, opacity: 0.6, label: '低め' },
  1: { ruleWidthPx: 1, ruleTintPercent: 35, opacity: 0.45, label: '読み飛ばし可' },
};

// ページルート
export const PAGE_ROUTES = {
  HOME: '/',
  LIBRARY: '/library',
  VOCABULARY: '/vocabulary',
  LOGIN: '/login',
  RUBY_REGISTRY: '/ruby-registry',
} as const;

// 文説明機能の設定
export const EXPLANATION_CONFIG = {
  MIN_CONTEXT_SIZE: 10,
  MAX_CONTEXT_SIZE: 100,
  DEFAULT_CONTEXT_SIZE: 50,
  CACHE_KEY_PREFIX: 'explanation_',
  // An entry (sentence with ruby markup, the passage around it and a Japanese
  // answer) is at most about 2,400 characters, so 300 stay near 1.4 MB of UTF-16:
  // under a third of the 5 MB a browser gives the origin, leaving room for every
  // other saved setting, while still holding several books' worth of lookups.
  MAX_CACHED_EXPLANATIONS: 300,
  SENTENCE_DELIMITERS: ['。', '！', '？'],
  CONTEXT_SIZE_EXPANDED_DEFAULT: false,
} as const;

// 説明モードの設定
export const EXPLANATION_MODES = {
  QUICK: 'quick',           // 簡潔
  STORY: 'story',           // 物語
  NUANCE: 'nuance',         // 詳細
  SPEAKER: 'speaker',       // 話者
  NARRATIVE: 'narrative',   // 文体
} as const;

export type ExplanationMode = typeof EXPLANATION_MODES[keyof typeof EXPLANATION_MODES];

export const EXPLANATION_MODE_CONFIG = {
  [EXPLANATION_MODES.QUICK]: {
    label: '簡潔',
    icon: '[簡]',
    description: '短く要点のみ',
  },
  [EXPLANATION_MODES.STORY]: {
    label: '物語',
    icon: '[物]',
    description: '物語の流れと感想',
  },
  [EXPLANATION_MODES.NUANCE]: {
    label: '詳細',
    icon: '[詳]',
    description: 'ニュアンス分析',
  },
  [EXPLANATION_MODES.SPEAKER]: {
    label: '話者',
    icon: '[話]',
    description: '登場人物の特定',
  },
  [EXPLANATION_MODES.NARRATIVE]: {
    label: '文体',
    icon: '[文]',
    description: '文章構造の分析',
  },
} as const;

export const DEFAULT_EXPLANATION_MODE = EXPLANATION_MODES.QUICK;

// 読書ページの設定
export const READER_CONFIG = {
  MIN_FONT_SIZE: 12,
  MAX_FONT_SIZE: 24,
  DEFAULT_FONT_SIZE: 16,
  MIN_LINE_HEIGHT: 1.2,
  MAX_LINE_HEIGHT: 2.5,
  DEFAULT_LINE_HEIGHT: 1.8,
  PARAGRAPH_SPLIT_PATTERN: /\n\n+/,
} as const;

// ページネーション設定
export const PAGINATION_CONFIG = {
  ITEMS_PER_PAGE: 50,
  MAX_PAGE_BUTTONS: 5, // 表示する最大ページボタン数
} as const;

// LocalStorage キー
export const STORAGE_KEYS = {
  FURIGANA_ENABLED: 'furigana_enabled',
  EXPLANATION_CONTEXT_SIZE: 'explanation_context_size',
  EXPLANATION_CACHE: 'explanation_cache',
  EXPLANATION_MODE: 'explanation_mode',
  CONTEXT_SIZE_EXPANDED: 'context_size_expanded',
  READER_FONT_SIZE: 'reader_font_size',
  READER_LINE_HEIGHT: 'reader_line_height',
  AI_EXPLANATION_ENABLED: 'ai_explanation_enabled',
  SHOW_REPHRASE: 'show_rephrase',
  STARRED_WORDS: 'starred_words', // Format: starred_words_{directory}_{bookName}
  // Reader menu button
  FAB_POSITION: 'fab_position',
  // Floating sticky notes
  STICKY_NOTES_POSITION: 'sticky_notes_position',
  STICKY_NOTES_COLLAPSED: 'sticky_notes_collapsed',
  // Dark mode
  READER_DARK_MODE: 'reader_dark_mode',
  // TTS設定
  TTS_SPEED: 'tts_speed',
  TTS_VOICE_GENDER: 'tts_voice_gender',
  // オーディオブック設定
  AUDIOBOOK_ENABLED: 'audiobook_enabled',
  AUDIOBOOK_CONTENT_MODE: 'audiobook_content_mode',
  AUDIOBOOK_HIGHLIGHT: 'audiobook_highlight',
  // Even G2 glasses relay (address and token, set by /glasses-link)
  GLASSES_LINK: 'glasses_link',
  // Guest mode (bring-your-own API keys, stored only in the browser)
  GUEST_GEMINI_KEY: 'guest_gemini_api_key',
  GUEST_TTS_KEY: 'guest_google_tts_api_key',
  GUEST_TRANSLATE_KEY: 'guest_google_translate_key',
} as const;

// TTS（Text-to-Speech）設定
export const TTS_CONFIG = {
  MIN_SPEED: 0.5,
  MAX_SPEED: 2.0,
  DEFAULT_SPEED: 1.0,
  SPEED_STEP: 0.05,
  DEFAULT_VOICE_GENDER: 'FEMALE' as const,
  // Google Cloud TTS日本語音声
  VOICES: {
    FEMALE: 'ja-JP-Neural2-B',
    MALE: 'ja-JP-Neural2-C',
  },
  LANGUAGE_CODE: 'ja-JP',
} as const;

export type TTSVoiceGender = 'FEMALE' | 'MALE';

// カラーパレット (Bunko: paper, ink, and one indigo accent)
export const COLORS = {
  BASE: '#F6F7F9',
  SURFACE: '#FFFFFF',
  INK: '#15171C',
  NEUTRAL: '#D5D8DE',
  NEUTRAL_SOFT: '#EEF0F3',
  PRIMARY: '#2F4BA0',
  PRIMARY_DARK: '#243B80',
  SECONDARY: '#5B6270',
  SECONDARY_DARK: '#3A3F4A',
  START_CURSOR: '#B3311D',
  PLAYING: '#1F6F5C',
  DANGER: '#B3311D',
  SUCCESS: '#1F6F5C',
} as const;

// Dark mode color palette
export const DARK_COLORS = {
  BASE: '#15171C',
  SURFACE: '#1E2128',
  NEUTRAL: '#343943',
  PRIMARY: '#9DB0EC',
  PRIMARY_MUTED: '#9DB0EC80',
  SECONDARY: '#48484A',
  TEXT: '#ECEAE4',
  TEXT_MUTED: '#A3AAB8',
  DANGER: '#E5806F',
};

// Minimal Reader Theme
export const READER_THEME = {
  SURFACE: '#FFFFFF',
  SURFACE_MUTED: '#F6F7F9',
  FAB_BG: '#2F4BA0',
  FAB_ICON: '#FFFFFF',
  PROGRESS_TRACK: '#EEF0F3',
  PROGRESS_FILL: '#2F4BA0',
  TRANSITION_FAST: '150ms',
  TRANSITION_NORMAL: '300ms',
} as const;

// Theme-aware colors for inline styles: CSS variables from app/globals.css, which hold the
// palettes above and switch to DARK_COLORS when the reader sets data-theme="dark".
export const THEME = {
  BASE: 'var(--color-base)',
  SURFACE: 'var(--color-surface)',
  SURFACE_MUTED: 'var(--color-surface-muted)',
  READER_BG: 'var(--color-reader-bg)',
  FIELD: 'var(--color-field)',
  INK: 'var(--color-ink)',
  ON_INK: 'var(--color-on-ink)',
  NEUTRAL: 'var(--color-neutral)',
  NEUTRAL_SOFT: 'var(--color-neutral-soft)',
  PRIMARY: 'var(--color-primary)',
  ON_PRIMARY: 'var(--color-on-primary)',
  SECONDARY: 'var(--color-secondary)',
  SECONDARY_DARK: 'var(--color-secondary-dark)',
  DANGER: 'var(--color-danger)',
  PROGRESS_TRACK: 'var(--color-progress-track)',
  HOVER: 'var(--color-hover)',
  SCRIM_SOFT: 'var(--color-scrim-soft)',
  SCRIM: 'var(--color-scrim)',
  SCRIM_STRONG: 'var(--color-scrim-strong)',
  FAB_SCRIM: 'var(--color-fab-scrim)',
  SHADOW_FAB: 'var(--shadow-fab)',
  SHADOW_FAB_LIFTED: 'var(--shadow-fab-lifted)',
  SHADOW_MENU: 'var(--shadow-menu)',
} as const;
