'use client';

import { useEffect, useState, useMemo, useCallback, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { COLORS, THEME, type PriorityScore } from '@/lib/constants';
import ProgressBar from './components/ProgressBar';
import ReaderFAB from './components/ReaderFAB';
import CopyRangeModal from './components/CopyRangeModal';
import ReaderSettings from './components/ReaderSettings';
import ReadingContent from './components/ReadingContent';
import ReaderHeader from './components/ReaderHeader';
import SaveWordAction from './components/SaveWordAction';
import BottomSheet from '@/app/components/ui/BottomSheet';
import { useBookMetadata } from '@/app/hooks/useBookMetadata';
import { useGuestMode } from '@/app/hooks/useGuestMode';
import GuestModeBanner from '@/app/components/ui/GuestModeBanner';
import { stripFurigana } from '@/lib/utils/furiganaParser';
import {
  NO_SURROUNDINGS,
  sentenceSurroundings,
  type SentenceLocation,
  type SentenceSurroundings,
} from '@/lib/content/explanationContext';
import {
  detectContentType,
  locateBookmark,
  pageOfIndex,
  pageStartIndex,
  parseReaderItems,
  toPlayableUnits,
  totalPagesFor,
} from '@/lib/content/bookModel';
import { copyTextForPages, copyTextWithRephraseForPages } from '@/lib/content/copyText';
import { useAudioBook } from '@/app/hooks/useAudioBook';
import { useMediaSession } from '@/app/hooks/useMediaSession';
import { useGlassesLink } from '@/app/hooks/useGlassesLink';
import type { GlassesCommand } from '@/lib/glasses/glassesLink';
import { cueOfPart } from '@/lib/audio/narrationCues';
import { useNarration } from '@/app/hooks/useNarration';
import { useSpokenHighlight } from '@/app/hooks/useSpokenHighlight';
import { useReadAloud } from '@/app/hooks/useReadAloud';
import { useOpenedOnce } from '@/app/hooks/useOpenedOnce';
import { usePreference } from '@/app/hooks/usePreference';
import { ApiError, fetchBookText, fetchBookmark, prioritize, saveBookmark } from '@/lib/api/client';
import { bookRefFromParams, rubyRegistryKey, toBookKey } from '@/lib/books/bookRef';
import {
  SAVED_SENTENCE_PARAM,
  SAVED_WORD_PARAM,
  locateSavedWord,
  savedWordFrom,
  savedWordParams,
  type SavedWordQuery,
} from '@/lib/vocabulary/sourceLink';
import { loginPathReturningTo } from '@/lib/auth/loginPath';
import { describeLoadFailure } from './loadFailure';
import { markSavedWord } from './savedWordMark';
import { applyReaderTheme } from './readerTheme';
import { READER_PREFERENCES } from './readerPreferences';
import { acceptsAudioShortcut, closePanel, togglePanel, type ActivePanel } from './readerPanels';
import { readerMenuActions } from './readerMenuActions';
import { showsPreviewEnd } from './previewEnd';

const ExplanationSidebar = dynamic(
  () => import('@/app/components/reading/ExplanationSidebar'),
  { ssr: false }
);

const RubyLookupSidebar = dynamic(
  () => import('@/app/components/reading/RubyLookupSidebar'),
  { ssr: false }
);

const FloatingStickyNotes = dynamic(
  () => import('./components/FloatingStickyNotes'),
  { ssr: false }
);

const AudioPlayerBar = dynamic(
  () => import('./components/AudioPlayerBar'),
  { ssr: false }
);

const GuestApiKeyModal = dynamic(
  () => import('@/app/components/reading/GuestApiKeyModal'),
  { ssr: false }
);

// Room the audiobook bar takes at the bottom of the screen.
const AUDIO_BAR_INSET_PX = 150;
const PRIORITIZE_ERROR_MESSAGE = 'このページを分析できませんでした。もう一度お試しください。';
const COPY_ERROR_MESSAGE = 'クリップボードにコピーできませんでした。';

interface ReaderParams {
  directory: string | null;
  fileName: string | null;
  page: number;
  hasExplicitPage: boolean;
  // The saved word a link from the vocabulary list opens the reader at.
  savedWord: string | null;
  savedSentence: string | null;
}

function SearchParamsReader({ children }: { children: (params: ReaderParams) => React.ReactNode }) {
  const searchParams = useSearchParams();
  const directory = searchParams.get('directory');
  const fileName = searchParams.get('fileName');
  const hasExplicitPage = searchParams.has('page');
  const page = parseInt(searchParams.get('page') || '1', 10);
  const savedWord = searchParams.get(SAVED_WORD_PARAM);
  const savedSentence = searchParams.get(SAVED_SENTENCE_PARAM);

  return <>{children({ directory, fileName, page, hasExplicitPage, savedWord, savedSentence })}</>;
}

function ReaderContent({
  directoryParam,
  fileNameParam,
  pageParam,
  hasExplicitPage,
  savedWordParam,
  savedSentenceParam,
}: {
  directoryParam: string | null;
  fileNameParam: string | null;
  pageParam: number;
  hasExplicitPage: boolean;
  savedWordParam: string | null;
  savedSentenceParam: string | null;
}) {
  const router = useRouter();

  const [content, setContent] = useState<string>('');
  const [bookmarkText, setBookmarkText] = useState<string>('');
  const [bookmarkSavedPage, setBookmarkSavedPage] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showFurigana, setShowFurigana] = usePreference(READER_PREFERENCES.showFurigana);
  const [fontSize] = usePreference(READER_PREFERENCES.fontSize);
  const [lineHeight] = usePreference(READER_PREFERENCES.lineHeight);
  const [displayMode, setDisplayMode] = usePreference(READER_PREFERENCES.displayMode);
  const showRephrase = displayMode === 'expanded';
  const [aiExplanationEnabled] = usePreference(READER_PREFERENCES.aiExplanationEnabled);
  const [readerTheme, setReaderTheme] = usePreference(READER_PREFERENCES.readerTheme);
  const isDarkMode = readerTheme === 'dark';

  const [audiobookEnabled, setAudiobookEnabled] = usePreference(READER_PREFERENCES.audiobookEnabled);
  const [keyboardMode, setKeyboardMode] = useState(false);
  const [contentMode, setContentMode] = usePreference(READER_PREFERENCES.audiobookContentMode);
  const [spokenHighlight] = usePreference(READER_PREFERENCES.spokenHighlight);

  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  // Not a panel: the key prompt opens over whichever panel asked for the key.
  const [isGuestKeyPromptOpen, setIsGuestKeyPromptOpen] = useState(false);
  const [explanationTarget, setExplanationTarget] = useState<{ sentence: string; surroundings: SentenceSurroundings }>({
    sentence: '',
    surroundings: NO_SURROUNDINGS,
  });

  const [copyFeedback, setCopyFeedback] = useState(false);
  const [copyRangeFeedback, setCopyRangeFeedback] = useState(false);

  const [priorityScores, setPriorityScores] = useState<Record<number, PriorityScore>>({});
  const [isPrioritizing, setIsPrioritizing] = useState(false);
  // A failed copy or analysis, shown in the reader's error toast.
  const [actionError, setActionError] = useState<string | null>(null);

  const book = useMemo(
    () => (fileNameParam ? bookRefFromParams(directoryParam, fileNameParam) : null),
    [directoryParam, fileNameParam]
  );
  const { imageMap } = useBookMetadata(book);
  const { isGuest, isAuthenticated } = useGuestMode();
  const hasOpenedExplanation = useOpenedOnce(activePanel === 'explanation');
  const hasOpenedRubyLookup = useOpenedOnce(activePanel === 'ruby');

  useEffect(() => applyReaderTheme(document, readerTheme), [readerTheme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setActivePanel(active => togglePanel(active, 'ruby'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!book) {
      router.push('/library');
      return;
    }

    const controller = new AbortController();

    const fetchData = async () => {
      setIsLoading(true);
      setError(null);
      // Keeping the previous book's text would leave every derived value - unit
      // count, page count, narration lookup - describing the book we just left.
      setContent('');
      setBookmarkText('');
      setBookmarkSavedPage(null);

      try {
        const [bookText, bookmark] = await Promise.all([
          fetchBookText(book, controller.signal),
          fetchBookmark(book, controller.signal),
        ]);

        if (controller.signal.aborted) return;
        setContent(bookText);

        if (bookmark) {
          setBookmarkText(bookmark.text || '');
          setBookmarkSavedPage(bookmark.page ?? null);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(describeLoadFailure(err));
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    fetchData();
    // A late response from the book we just left would otherwise overwrite the
    // new book's text, and narration would then be keyed on the wrong unit count.
    return () => controller.abort();
  }, [book, router]);

  // The book is parsed once here; ReadingContent renders these same items.
  const readerItems = useMemo(() => parseReaderItems(content), [content]);
  const contentType = useMemo(() => detectContentType(content), [content]);
  const playableUnits = useMemo(() => toPlayableUnits(readerItems), [readerItems]);
  const unitMainTexts = useMemo(() => playableUnits.map(unit => unit.main), [playableUnits]);
  const totalItems = playableUnits.length;

  const totalPages = totalPagesFor(totalItems);
  const currentPage = Math.min(Math.max(1, pageParam), totalPages || 1);
  const progress = totalPages > 0 ? (currentPage / totalPages) * 100 : 0;

  const currentPageHeaders = useMemo(
    () => unitMainTexts.slice(pageStartIndex(currentPage), pageStartIndex(currentPage + 1)).map(stripFurigana),
    [unitMainTexts, currentPage]
  );

  // Priority scores are per-page; drop them (and any error) on page/book change.
  useEffect(() => {
    setPriorityScores({});
    setActionError(null);
  }, [currentPage, book]);

  useEffect(() => {
    if (!actionError) return;
    const timer = setTimeout(() => setActionError(null), 4000);
    return () => clearTimeout(timer);
  }, [actionError]);

  const handlePrioritize = useCallback(async () => {
    if (isPrioritizing || currentPageHeaders.length === 0) return;
    if (Object.keys(priorityScores).length > 0) {
      setPriorityScores({});
      return;
    }

    setActionError(null);
    setIsPrioritizing(true);
    try {
      const data = await prioritize(currentPageHeaders);
      const scores = Array.isArray(data.scores) ? data.scores : [];
      const start = pageStartIndex(currentPage);
      setPriorityScores(
        Object.fromEntries(scores.map((score, index) => [start + index, score] as const))
      );
    } catch (err) {
      // A 401 is a guest without a key, and it opened the key modal; anything else
      // is a real failure the reader should see rather than a silent empty result.
      if (err instanceof ApiError && err.status === 401) return;
      setActionError(PRIORITIZE_ERROR_MESSAGE);
    } finally {
      setIsPrioritizing(false);
    }
  }, [currentPageHeaders, currentPage, priorityScores, isPrioritizing]);

  const bookmarkLocation = useMemo(
    () => locateBookmark(unitMainTexts, bookmarkText, bookmarkSavedPage),
    [bookmarkText, bookmarkSavedPage, unitMainTexts]
  );
  const bookmarkItemIndex = bookmarkLocation.unitIndex;
  const bookmarkPage = bookmarkLocation.page;

  const savedWord = useMemo(() => savedWordFrom(savedWordParam, savedSentenceParam), [savedWordParam, savedSentenceParam]);
  const savedWordLocation = useMemo(
    () => (savedWord ? locateSavedWord(unitMainTexts, savedWord) : null),
    [savedWord, unitMainTexts]
  );
  const savedWordUnitIndex = savedWordLocation?.unitIndex ?? null;

  const getStartIndex = useCallback(() => {
    const pageTop = pageStartIndex(currentPage);
    if (bookmarkItemIndex == null) return pageTop;
    return pageOfIndex(bookmarkItemIndex) === currentPage ? bookmarkItemIndex : pageTop;
  }, [currentPage, bookmarkItemIndex]);

  const { manifest: narration, error: narrationLoadError } = useNarration(book, totalItems);

  const {
    status: audioStatus,
    index: audioIndex,
    part: audioPart,
    cursor: audioStartCursor,
    total: audioTotal,
    speed: audioSpeed,
    hasNarration,
    hasSubNarration,
    playbackError,
    togglePlayPause,
    next: audioNext,
    previous: audioPrev,
    replay: audioReplay,
    playSub: audioPlaySub,
    setStartCursor,
    setSpeed: setAudioSpeed,
    stop: stopAudioBook,
    getNarrationTime,
  } = useAudioBook({
    units: playableUnits,
    contentMode,
    narration,
    getStartIndex,
  });

  useSpokenHighlight({
    unitIndex: audioIndex,
    part: audioPart,
    words: cueOfPart(narration, { index: audioIndex, part: audioPart })?.words,
    mode: spokenHighlight,
    status: audioStatus,
    getNarrationTime,
    bottomInsetPx: AUDIO_BAR_INSET_PX,
    page: currentPage,
  });

  const { state: readAloud, toggle: toggleReadAloud, stop: stopReadAloud } = useReadAloud(audioSpeed);

  useMediaSession({
    title: book ? rubyRegistryKey(book).bookName : '',
    isEnabled: audiobookEnabled && readAloud.status === 'idle',
    status: audioStatus,
    togglePlayPause,
    next: audioNext,
    previous: audioPrev,
  });

  const runGlassesCommand = useCallback(
    (command: GlassesCommand) => {
      // A stopped reader is not what the glasses show, so a tap there must not start it.
      if (audioIndex < 0) return;
      const actions: Record<GlassesCommand, () => void> = {
        toggle: togglePlayPause,
        previousLine: audioPrev,
        nextLine: audioNext,
        replayLine: audioReplay,
      };
      actions[command]();
    },
    [audioIndex, togglePlayPause, audioPrev, audioNext, audioReplay]
  );

  useGlassesLink({
    isEnabled: audiobookEnabled,
    units: playableUnits,
    index: audioIndex,
    contentMode,
    onCommand: runGlassesCommand,
  });

  // Each item used to own its player, so leaving the page or the book silenced it.
  useEffect(() => {
    stopReadAloud();
  }, [currentPage, book, stopReadAloud]);

  const buildReadHref = useCallback(
    (page: number, keptSavedWord: SavedWordQuery | null) => {
      const params = new URLSearchParams();
      if (directoryParam) params.set('directory', directoryParam);
      if (fileNameParam) params.set('fileName', fileNameParam);
      params.set('page', page.toString());
      const savedWordEntries = keptSavedWord ? Object.entries(savedWordParams(keptSavedWord)) : [];
      savedWordEntries.forEach(([name, value]) => params.set(name, value));
      return `/read?${params.toString()}`;
    },
    [directoryParam, fileNameParam]
  );

  // The whole book is already loaded, so a page change only needs the URL.
  // Next keeps useSearchParams in sync with the History API, and skipping the
  // router avoids a server round trip on every page turn. Only the jump to a
  // saved word's page keeps the word, so the page it lands on can flash it.
  const navigateToPage = useCallback(
    (page: number, { replace, keptSavedWord = null }: { replace: boolean; keptSavedWord?: SavedWordQuery | null }) => {
      const href = buildReadHref(page, keptSavedWord);
      if (replace) {
        window.history.replaceState(null, '', href);
        return;
      }
      window.history.pushState(null, '', href);
    },
    [buildReadHref]
  );

  const [didAutoNavigate, setDidAutoNavigate] = useState(false);
  // A link from the vocabulary list opens on its word's page; otherwise the reader resumes at the bookmark.
  const openingPage = savedWordLocation?.page ?? bookmarkPage;

  useEffect(() => {
    if (isLoading || didAutoNavigate) return;
    if (!hasExplicitPage && openingPage && openingPage > 1 && currentPage !== openingPage) {
      setDidAutoNavigate(true);
      navigateToPage(openingPage, { replace: true, keptSavedWord: savedWord });
    }
  }, [isLoading, hasExplicitPage, openingPage, currentPage, navigateToPage, didAutoNavigate, savedWord]);

  // Read through a ref so that playback stopping is not itself a reason to scroll
  // back to the bookmark; only a page or bookmark change is.
  const isAudioFollowingRef = useRef(false);
  useEffect(() => {
    isAudioFollowingRef.current = audiobookEnabled && audioStatus !== 'idle';
  }, [audiobookEnabled, audioStatus]);

  // A vocabulary link lands on its saved word, but a bookmark saved after landing
  // (the same page and word, only the bookmark changed) scrolls to the bookmark.
  const lastLandingRef = useRef<string | null>(null);
  useEffect(() => {
    if (isLoading) {
      lastLandingRef.current = null;
      return;
    }
    if (isAudioFollowingRef.current) return;
    const landing = `${currentPage}:${savedWordUnitIndex}`;
    const isNewLanding = landing !== lastLandingRef.current;
    lastLandingRef.current = landing;

    const scrollToLanding = () => {
      const savedWordItem =
        isNewLanding && savedWordUnitIndex !== null
          ? document.querySelector(`[data-global-index="${savedWordUnitIndex}"]`)
          : null;
      if (savedWordItem) {
        savedWordItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const bookmarkElement = document.getElementById('bookmark');
      if (bookmarkElement) {
        bookmarkElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    const timer = setTimeout(scrollToLanding, 100);
    return () => clearTimeout(timer);
  }, [currentPage, isLoading, bookmarkText, savedWordUnitIndex]);

  // Marked again whenever its page opens or the furigana toggle redraws the text.
  useEffect(() => {
    if (isLoading || !savedWord || savedWordUnitIndex === null) return;
    return markSavedWord(savedWordUnitIndex, savedWord);
  }, [isLoading, savedWord, savedWordUnitIndex, currentPage, showFurigana]);

  useEffect(() => {
    if (!audiobookEnabled || audioIndex < 0) return;
    const targetPage = pageOfIndex(audioIndex);
    if (targetPage === currentPage) return;
    navigateToPage(targetPage, { replace: true });
  }, [audioIndex, audiobookEnabled, currentPage, navigateToPage]);

  useEffect(() => {
    if (!audiobookEnabled || audioIndex < 0) return;
    const targetPage = pageOfIndex(audioIndex);
    if (targetPage !== currentPage) return;
    const timer = setTimeout(() => {
      const activeItem = document.querySelector(`[data-global-index="${audioIndex}"]`);
      if (!activeItem) return;
      // Centering a unit taller than the screen would hide the line that is read first.
      const fitsScreen = activeItem.clientHeight < window.innerHeight - AUDIO_BAR_INSET_PX;
      activeItem.scrollIntoView({ behavior: 'smooth', block: fitsScreen ? 'center' : 'start' });
    }, 100);
    return () => clearTimeout(timer);
  }, [audioIndex, audiobookEnabled, currentPage]);

  const refetchBookmark = useCallback(async () => {
    if (!book) return;
    try {
      const bookmark = await fetchBookmark(book);
      if (!bookmark) return;
      setBookmarkText(bookmark.text || '');
      setBookmarkSavedPage(bookmark.page ?? null);
    } catch (err) {
      console.error('Failed to refetch bookmark:', err);
    }
  }, [book]);

  const bookmarkPlayingSentence = useCallback(async () => {
    if (!book || audioStatus === 'idle' || audioIndex < 0) return;
    const unit = playableUnits[audioIndex];
    if (!unit) return;
    const page = pageOfIndex(audioIndex);
    try {
      await saveBookmark({ ...book, content: unit.main, page });
      refetchBookmark();
    } catch (err) {
      console.error('Failed to bookmark playing sentence:', err);
    }
  }, [book, audioStatus, audioIndex, playableUnits, refetchBookmark]);

  useEffect(() => {
    if (!audiobookEnabled || !keyboardMode) return;

    const keyActions: Record<string, () => void> = {
      ArrowUp: togglePlayPause,
      ArrowRight: audioNext,
      ArrowLeft: audioPrev,
      ArrowDown: audioReplay,
      // The same JIS key types "\" on Windows and "_" on macOS.
      '\\': audioPlaySub,
      _: audioPlaySub,
      b: bookmarkPlayingSentence,
      B: bookmarkPlayingSentence,
    };

    const handleAudioKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!acceptsAudioShortcut({ activePanel, isKeyPromptOpen: isGuestKeyPromptOpen, target })) return;
      if (e.key === 'Escape') {
        setKeyboardMode(false);
        return;
      }
      const action = keyActions[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };

    window.addEventListener('keydown', handleAudioKey);
    return () => window.removeEventListener('keydown', handleAudioKey);
  }, [audiobookEnabled, keyboardMode, activePanel, isGuestKeyPromptOpen, togglePlayPause, audioNext, audioPrev, audioReplay, audioPlaySub, bookmarkPlayingSentence]);

  const handlePageChange = useCallback(
    (newPage: number) => {
      if (newPage < 1 || newPage > totalPages) return;
      stopAudioBook();
      navigateToPage(newPage, { replace: false });
      window.scrollTo(0, 0);
    },
    [totalPages, navigateToPage, stopAudioBook]
  );

  // Following the stored switch, not the click, also stops playback when another tab turns the audiobook off.
  useEffect(() => {
    if (audiobookEnabled) return;
    stopAudioBook();
    setKeyboardMode(false);
  }, [audiobookEnabled, stopAudioBook]);

  const handleToggleKeyboardMode = () => {
    setKeyboardMode(prev => !prev);
  };

  const handleSentenceClick = useCallback(
    (location: SentenceLocation) => {
      if (!aiExplanationEnabled) return;

      setExplanationTarget({ sentence: location.sentence, surroundings: sentenceSurroundings(readerItems, location) });
      setActivePanel('explanation');
    },
    [aiExplanationEnabled, readerItems]
  );


  const handleGoToBookmark = useCallback(() => {
    if (!bookmarkPage) return;

    if (currentPage === bookmarkPage) {
      const bookmarkElement = document.getElementById('bookmark');
      if (bookmarkElement) {
        bookmarkElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      handlePageChange(bookmarkPage);
    }
  }, [bookmarkPage, currentPage, handlePageChange]);

  const handleCopyPageText = useCallback(async () => {
    const textToCopy = copyTextForPages(unitMainTexts, currentPage, currentPage);
    if (!textToCopy) return;

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
      setActionError(COPY_ERROR_MESSAGE);
    }
  }, [unitMainTexts, currentPage]);

  const handleCopyPageRange = useCallback(async (fromPage: number, toPage: number, includeRephrase: boolean) => {
    const textToCopy = includeRephrase
      ? copyTextWithRephraseForPages(readerItems, fromPage, toPage)
      : copyTextForPages(unitMainTexts, fromPage, toPage);

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopyRangeFeedback(true);
      setTimeout(() => {
        setCopyRangeFeedback(false);
        setActivePanel(active => closePanel(active, 'copyRange'));
      }, 1000);
    } catch (error) {
      console.error('Failed to copy:', error);
      setActionError(COPY_ERROR_MESSAGE);
    }
  }, [readerItems, unitMainTexts]);

  // Without a book the reader is on its way back to the library.
  if (isLoading || !book) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: THEME.READER_BG }}
      >
        <div
          className="w-10 h-10 rounded-full animate-spin"
          style={{
            borderWidth: '2px',
            borderStyle: 'solid',
            borderColor: THEME.NEUTRAL,
            borderTopColor: THEME.INK,
          }}
        />
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-4"
        style={{ backgroundColor: THEME.READER_BG }}
      >
        <div
          className="p-8 text-center max-w-md border"
          style={{
            backgroundColor: THEME.SURFACE,
            borderColor: THEME.NEUTRAL,
          }}
        >
          <p className="font-mincho font-bold text-lg mb-2" style={{ color: THEME.INK }}>
            本を読み込めませんでした
          </p>
          <p className="text-sm mb-5" style={{ color: THEME.SECONDARY }}>
            {error}
          </p>
          <button
            onClick={() => router.push('/library')}
            className="min-h-11 px-5 text-sm font-bold interactive-btn"
            style={{ backgroundColor: THEME.PRIMARY, color: THEME.ON_PRIMARY }}
          >
            本棚に戻る
          </button>
        </div>
      </div>
    );
  }

  const registryKey = rubyRegistryKey(book);
  const menuActions = readerMenuActions(
    {
      bookmarkPage,
      currentPage,
      copyFeedback,
      isPrioritizing,
      hasPriority: Object.keys(priorityScores).length > 0,
      showRephrase,
      showFurigana,
      isDarkMode,
    },
    {
      goToBookmark: handleGoToBookmark,
      copyPage: handleCopyPageText,
      openCopyRange: () => setActivePanel('copyRange'),
      prioritize: handlePrioritize,
      toggleRephrase: () => setDisplayMode(showRephrase ? 'collapsed' : 'expanded'),
      toggleFurigana: () => setShowFurigana(!showFurigana),
      toggleRubyLookup: () => setActivePanel(active => togglePanel(active, 'ruby')),
      toggleDarkMode: () => setReaderTheme(isDarkMode ? 'light' : 'dark'),
      openSettings: () => setActivePanel('settings'),
    }
  );

  return (
    <div
      className="min-h-screen transition-colors duration-300"
      style={{ backgroundColor: THEME.READER_BG, color: THEME.INK }}
    >
      {isGuest && (
        <GuestModeBanner
          message="Preview only. Sign in to read the full book and use your saved bookmarks."
        />
      )}

      {isPrioritizing && (
        <div
          style={{
            position: 'fixed',
            bottom: audiobookEnabled ? AUDIO_BAR_INSET_PX : 24,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 60,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 16px',
            backgroundColor: THEME.SURFACE,
            color: THEME.INK,
            boxShadow: '0 4px 20px rgba(0,0,0,0.18)',
            border: `1px solid ${THEME.NEUTRAL}`,
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          <span
            className="animate-spin"
            style={{ width: 14, height: 14, borderWidth: 2, borderStyle: 'solid', borderColor: COLORS.START_CURSOR, borderTopColor: 'transparent', borderRadius: '50%' }}
          />
          重要度を分析中…
        </div>
      )}

      {actionError && !isPrioritizing && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            bottom: audiobookEnabled ? AUDIO_BAR_INSET_PX : 24,
            left: '50%',
            transform: 'translateX(-50%)',
            // Above the open menu and the copy dialog, where a copy can fail.
            zIndex: 10001,
            padding: '8px 16px',
            backgroundColor: THEME.SURFACE,
            color: THEME.DANGER,
            boxShadow: '0 4px 20px rgba(0,0,0,0.18)',
            border: `1px solid ${THEME.DANGER}`,
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          {actionError}
        </div>
      )}

      <ProgressBar progress={progress} />

      <ReaderHeader
        currentPage={currentPage}
        totalPages={totalPages}
        bookmarkPage={bookmarkPage}
        directoryParam={directoryParam}
        fileNameParam={fileNameParam}
        onPageChange={handlePageChange}
      />

      <main
        className="max-w-3xl mx-auto px-4 py-8 pt-4 pb-12"
        style={{
          fontSize: `${fontSize}px`,
          lineHeight: lineHeight,
          ['--reader-line-height' as string]: lineHeight,
          paddingBottom: audiobookEnabled ? 140 : undefined,
        }}
      >
        <ReadingContent
          items={readerItems}
          contentType={contentType}
          book={book}
          bookmarkIndex={bookmarkItemIndex}
          showFurigana={showFurigana}
          displayMode={displayMode}
          aiExplanationEnabled={aiExplanationEnabled}
          currentPage={currentPage}
          onBookmarkSuccess={refetchBookmark}
          onSentenceClick={handleSentenceClick}
          imageMap={imageMap}
          audiobookEnabled={audiobookEnabled}
          startCursorIndex={audioStartCursor}
          playingIndex={audioStatus === 'idle' ? -1 : audioIndex}
          onStartFromHere={setStartCursor}
          highlightedUnitIndex={savedWordUnitIndex}
          highlightWord={savedWord?.word ?? null}
          priorityScores={priorityScores}
          readAloud={readAloud}
          onReadAloud={toggleReadAloud}
          onStopReadAloud={stopReadAloud}
        />

        {totalPages > 1 && (
          <div
            className="flex justify-between items-center gap-4 mt-10 pt-5 border-t font-gothic"
            style={{ borderColor: THEME.NEUTRAL }}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                handlePageChange(currentPage - 1);
              }}
              disabled={currentPage <= 1}
              className="min-h-11 px-4 border disabled:opacity-30 text-sm interactive-page-btn"
              style={{ borderColor: THEME.NEUTRAL, color: THEME.INK }}
            >
              前のページ
            </button>
            <span className="text-sm" style={{ color: THEME.SECONDARY }}>
              {currentPage} / {totalPages}
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handlePageChange(currentPage + 1);
              }}
              disabled={currentPage >= totalPages}
              className="min-h-11 px-4 border disabled:opacity-30 text-sm font-bold interactive-page-btn"
              style={{ borderColor: THEME.INK, color: THEME.INK }}
            >
              次のページ
            </button>
          </div>
        )}

        {showsPreviewEnd({ isGuest, currentPage, totalPages }) && (
          <div
            className="mt-10 p-6 text-center font-gothic"
            style={{ backgroundColor: THEME.SURFACE_MUTED, border: `1px solid ${THEME.NEUTRAL}` }}
          >
            <p className="text-base font-semibold mb-1" style={{ color: THEME.INK }}>
              End of preview
            </p>
            <p className="text-sm mb-4" style={{ color: THEME.SECONDARY }}>
              You are reading a free sample. Sign in to read the full book.
            </p>
            <button
              onClick={() => router.push(loginPathReturningTo(window.location))}
              className="min-h-11 px-5 text-sm font-bold interactive-btn"
              style={{ backgroundColor: THEME.PRIMARY, color: THEME.ON_PRIMARY }}
            >
              Sign in
            </button>
          </div>
        )}
      </main>

      <ReaderFAB actions={menuActions} />

      {/* Owner only: guests cannot save to the 単語帳. */}
      {isAuthenticated && (
        <SaveWordAction
          unitTexts={unitMainTexts}
          book={book}
          isEnabled={activePanel === null && !isGuestKeyPromptOpen}
          bottomInsetPx={audiobookEnabled ? AUDIO_BAR_INSET_PX : 0}
        />
      )}

      <CopyRangeModal
        isOpen={activePanel === 'copyRange'}
        onClose={() => setActivePanel(active => closePanel(active, 'copyRange'))}
        onCopy={handleCopyPageRange}
        currentPage={currentPage}
        hasRephrase={contentType === 'rephrase'}
        totalPages={totalPages}
        copyFeedback={copyRangeFeedback}
      />

      <BottomSheet
        isOpen={activePanel === 'settings'}
        onClose={() => setActivePanel(active => closePanel(active, 'settings'))}
        title="表示設定"
      >
        <ReaderSettings />
      </BottomSheet>

      {hasOpenedExplanation && (
        <ExplanationSidebar
          isOpen={activePanel === 'explanation'}
          onClose={() => setActivePanel(active => closePanel(active, 'explanation'))}
          sentence={explanationTarget.sentence}
          surroundings={explanationTarget.surroundings}
          fileName={toBookKey(book)}
          showFurigana={showFurigana}
        />
      )}

      {hasOpenedRubyLookup && (
        <RubyLookupSidebar
          isOpen={activePanel === 'ruby'}
          onClose={() => setActivePanel(active => closePanel(active, 'ruby'))}
          directory={registryKey.directory}
          bookName={registryKey.bookName}
        />
      )}

      <FloatingStickyNotes directory={registryKey.directory} bookName={registryKey.bookName} />

      {audiobookEnabled && (
        <AudioPlayerBar
          status={audioStatus}
          index={audioIndex}
          total={audioTotal}
          contentMode={contentMode}
          speed={audioSpeed}
          keyboardMode={keyboardMode}
          hasNarration={hasNarration}
          hasSubNarration={hasSubNarration}
          playbackError={playbackError ?? narrationLoadError}
          onTogglePlay={togglePlayPause}
          onPrev={audioPrev}
          onNext={audioNext}
          onReplay={audioReplay}
          onContentModeChange={setContentMode}
          onSpeedChange={setAudioSpeed}
          onToggleKeyboardMode={handleToggleKeyboardMode}
          onClose={() => setAudiobookEnabled(false)}
        />
      )}

      {/* Always mounted: a failed session check reports a guest as signed in, and the key prompt must still reach them. */}
      <GuestApiKeyModal onOpenChange={setIsGuestKeyPromptOpen} />
    </div>
  );
}

export default function ReadPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen flex items-center justify-center"
          style={{ backgroundColor: THEME.READER_BG }}
        >
          <div
            className="w-10 h-10 border-2 rounded-full animate-spin"
            style={{
              borderColor: THEME.NEUTRAL,
              borderTopColor: THEME.INK,
            }}
          />
        </div>
      }
    >
      <SearchParamsReader>
        {({ directory, fileName, page, hasExplicitPage, savedWord, savedSentence }) => (
          <ReaderContent
            directoryParam={directory}
            fileNameParam={fileName}
            pageParam={page}
            hasExplicitPage={hasExplicitPage}
            savedWordParam={savedWord}
            savedSentenceParam={savedSentence}
          />
        )}
      </SearchParamsReader>
    </Suspense>
  );
}
