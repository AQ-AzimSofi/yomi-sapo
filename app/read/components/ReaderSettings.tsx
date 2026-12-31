'use client';

import { READER_CONFIG, THEME } from '@/lib/constants';
import type { SpokenHighlightMode } from '@/lib/audio/narrationWords';
import { usePreference } from '@/app/hooks/usePreference';
import { READER_PREFERENCES } from '../readerPreferences';

const SPOKEN_HIGHLIGHT_CHOICES: { value: SpokenHighlightMode; label: string }[] = [
  { value: 'phrase', label: '文節' },
  { value: 'word', label: '単語' },
  { value: 'off', label: 'なし' },
];

function sliderGradient(value: number, min: number, max: number): string {
  const percent = ((value - min) / (max - min)) * 100;
  return `linear-gradient(to right, var(--range-fill) 0%, var(--range-fill) ${percent}%, var(--range-track) ${percent}%, var(--range-track) 100%)`;
}

export default function ReaderSettings() {
  const [fontSize, setFontSize] = usePreference(READER_PREFERENCES.fontSize);
  const [lineHeight, setLineHeight] = usePreference(READER_PREFERENCES.lineHeight);
  const [aiExplanationEnabled, setAiExplanationEnabled] = usePreference(READER_PREFERENCES.aiExplanationEnabled);
  const [audiobookEnabled, setAudiobookEnabled] = usePreference(READER_PREFERENCES.audiobookEnabled);
  const [spokenHighlight, setSpokenHighlight] = usePreference(READER_PREFERENCES.spokenHighlight);

  return (
    <div className="space-y-6">
      <div>
        <label className="settings-label font-bold">文字サイズ</label>
        <div className="flex items-center gap-4 mt-3">
          <span className="settings-sublabel" style={{ fontSize: '14px' }}>A</span>
          <input
            type="range"
            min={READER_CONFIG.MIN_FONT_SIZE}
            max={READER_CONFIG.MAX_FONT_SIZE}
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            className="flex-1"
            style={{
              background: sliderGradient(fontSize, READER_CONFIG.MIN_FONT_SIZE, READER_CONFIG.MAX_FONT_SIZE),
            }}
          />
          <span className="settings-sublabel" style={{ fontSize: '20px' }}>A</span>
        </div>
      </div>

      <div>
        <label className="settings-label font-bold">行間</label>
        <div className="flex items-center gap-4 mt-3">
          <span className="settings-sublabel">狭い</span>
          <input
            type="range"
            min={READER_CONFIG.MIN_LINE_HEIGHT * 10}
            max={READER_CONFIG.MAX_LINE_HEIGHT * 10}
            value={lineHeight * 10}
            onChange={(e) => setLineHeight(Number(e.target.value) / 10)}
            className="flex-1"
            style={{
              background: sliderGradient(
                lineHeight * 10,
                READER_CONFIG.MIN_LINE_HEIGHT * 10,
                READER_CONFIG.MAX_LINE_HEIGHT * 10
              ),
            }}
          />
          <span className="settings-sublabel">広い</span>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-label">AI解説</div>
            <div className="settings-sublabel">文をタップすると解説を表示</div>
          </div>
          <button
            className={`apple-toggle ${aiExplanationEnabled ? 'on' : ''}`}
            onClick={() => setAiExplanationEnabled(!aiExplanationEnabled)}
          >
            <span className="thumb" />
          </button>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-label">オーディオブック</div>
            <div className="settings-sublabel">プレーヤーで文を読み上げる</div>
          </div>
          <button
            className={`apple-toggle ${audiobookEnabled ? 'on' : ''}`}
            onClick={() => setAudiobookEnabled(!audiobookEnabled)}
          >
            <span className="thumb" />
          </button>
        </div>
        {audiobookEnabled && (
          <div className="settings-row flex-wrap">
            <div className="w-full">
              <div className="settings-label">読んでいる部分の表示</div>
              <div className="settings-sublabel">朗読に合わせて本文に色をつける</div>
            </div>
            <div
              role="group"
              aria-label="読んでいる部分の表示"
              className="inline-flex flex-shrink-0"
              style={{ border: `1px solid ${THEME.NEUTRAL}` }}
            >
              {SPOKEN_HIGHLIGHT_CHOICES.map(({ value, label }) => (
                <button
                  key={value}
                  aria-pressed={value === spokenHighlight}
                  onClick={() => setSpokenHighlight(value)}
                  className="min-h-11 px-4 text-[13px] cursor-pointer"
                  style={{
                    backgroundColor: value === spokenHighlight ? THEME.INK : 'transparent',
                    color: value === spokenHighlight ? THEME.ON_INK : THEME.SECONDARY,
                    fontWeight: value === spokenHighlight ? 700 : 400,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
