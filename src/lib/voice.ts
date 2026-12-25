/**
 * Optional client-side browser speech recognition helper for Genie Chat.
 *
 * Safety & privacy guarantees:
 * - Uses only the browser's built-in SpeechRecognition / webkitSpeechRecognition API.
 * - Zero paid dependencies, zero raw audio recording, zero uploads,
 *   and zero persistent storage of voice audio.
 * - Never submits messages or places orders automatically; recognized text is always
 *   returned as an editable draft for explicit user review before sending.
 */

export type SpeechErrorCode =
  | 'not-allowed'
  | 'service-not-allowed'
  | 'audio-capture'
  | 'no-speech'
  | 'network'
  | 'aborted'
  | 'language-not-supported'
  | 'unsupported'
  | 'unknown';

export interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export interface SpeechWindowLike {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

export const VOICE_FALLBACK_NOTICE =
  'Voice input is unavailable in this browser. Please type your food request below — you can include cuisine, budget, diet, excluded allergens, and spice level.';

export const VOICE_REVIEW_NOTICE =
  'Voice transcript ready. Review or edit your text before sending — orders are never placed automatically from voice input.';

export const VOICE_PRIVACY_NOTE =
  'Uses browser speech recognition locally where supported. Audio is never recorded or uploaded to Twiggy Genie.';

/**
 * Returns the browser-supported SpeechRecognition constructor if available,
 * otherwise null so the UI cleanly falls back to text input.
 */
export function getSpeechRecognitionConstructor(
  win: SpeechWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as SpeechWindowLike)
    : undefined
): SpeechRecognitionConstructor | null {
  if (!win) return null;
  if (typeof win.SpeechRecognition === 'function') {
    return win.SpeechRecognition;
  }
  if (typeof win.webkitSpeechRecognition === 'function') {
    return win.webkitSpeechRecognition;
  }
  return null;
}

export function isSpeechRecognitionSupported(
  win: SpeechWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as SpeechWindowLike)
    : undefined
): boolean {
  return getSpeechRecognitionConstructor(win) !== null;
}

/**
 * Maps browser speech recognition errors into clear, actionable messages
 * with explicit text-input fallback guidance.
 */
export function mapSpeechError(rawError: string | undefined | null): {
  code: SpeechErrorCode;
  message: string;
  severity: 'error' | 'info';
} {
  const normalized = (rawError ?? '').trim().toLowerCase();

  switch (normalized) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        code: normalized,
        severity: 'error',
        message:
          'Microphone permission was denied. Allow microphone access in your browser settings to use voice input, or type your request below.',
      };
    case 'audio-capture':
      return {
        code: 'audio-capture',
        severity: 'error',
        message:
          'No microphone was detected or it is busy in another app. Check your microphone connection, or type your request below.',
      };
    case 'no-speech':
      return {
        code: 'no-speech',
        severity: 'info',
        message:
          'No speech was detected. Tap the microphone to try again, or type your request below.',
      };
    case 'network':
      return {
        code: 'network',
        severity: 'error',
        message:
          'Speech recognition hit a network issue. Check your connection and try again, or type your request below.',
      };
    case 'language-not-supported':
      return {
        code: 'language-not-supported',
        severity: 'error',
        message:
          'Voice recognition for this language is not supported by your browser. Please type your request below.',
      };
    case 'aborted':
      return {
        code: 'aborted',
        severity: 'info',
        message: 'Voice input stopped.',
      };
    case 'unsupported':
      return {
        code: 'unsupported',
        severity: 'info',
        message: VOICE_FALLBACK_NOTICE,
      };
    default:
      return {
        code: 'unknown',
        severity: 'error',
        message:
          'Voice recognition could not complete. Please try again or type your request below.',
      };
  }
}

/**
 * Normalizes whitespace in recognized speech text.
 */
export function normalizeTranscript(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Merges newly recognized speech into an existing text input draft without
 * losing user-typed text or introducing double spaces.
 */
export function mergeVoiceTranscript(existingDraft: string, recognizedText: string): string {
  const base = existingDraft.trim();
  const addition = normalizeTranscript(recognizedText);
  if (!addition) return existingDraft;
  if (!base) return addition;
  return `${base} ${addition}`;
}

/**
 * Extracts final and interim transcript strings from a SpeechRecognitionEvent.
 */
export function extractTranscriptParts(event: SpeechRecognitionEventLike): {
  finalText: string;
  interimText: string;
} {
  const finalParts: string[] = [];
  const interimParts: string[] = [];
  const startIdx = Math.max(0, event.resultIndex ?? 0);

  for (let i = startIdx; i < event.results.length; i++) {
    const result = event.results[i];
    const alternative = result?.[0];
    const transcript = typeof alternative?.transcript === 'string' ? alternative.transcript : '';
    if (!transcript.trim()) continue;
    if (result.isFinal) {
      finalParts.push(transcript.trim());
    } else {
      interimParts.push(transcript.trim());
    }
  }

  return {
    finalText: normalizeTranscript(finalParts.join(' ')),
    interimText: normalizeTranscript(interimParts.join(' ')),
  };
}

export interface VoiceSessionCallbacks {
  onStart?: () => void;
  onInterim?: (interimText: string) => void;
  /** Delivered strictly for populating the editable composer input — never auto-sent. */
  onFinalTranscript?: (finalText: string) => void;
  onError?: (err: { code: SpeechErrorCode; message: string; severity: 'error' | 'info' }) => void;
  onEnd?: () => void;
}

export interface VoiceSessionController {
  start: () => boolean;
  stop: () => void;
  abort: () => void;
  isListening: () => boolean;
}

/**
 * Creates a safe, disposable SpeechRecognition session controller.
 * Calling abort() releases handlers so unmounted views never leak updates.
 */
export function createVoiceSession(
  ctor: SpeechRecognitionConstructor | null,
  callbacks: VoiceSessionCallbacks,
  options?: { lang?: string }
): VoiceSessionController {
  let recognition: SpeechRecognitionLike | null = null;
  let listening = false;
  let abortedByUser = false;

  const detach = (instance: SpeechRecognitionLike | null) => {
    if (!instance) return;
    instance.onstart = null;
    instance.onresult = null;
    instance.onerror = null;
    instance.onend = null;
  };

  return {
    start() {
      if (!ctor) {
        callbacks.onError?.(mapSpeechError('unsupported'));
        return false;
      }
      if (listening) {
        return true;
      }

      abortedByUser = false;
      try {
        const instance = new ctor();
        recognition = instance;
        instance.lang = options?.lang ?? 'en-IN';
        instance.continuous = false;
        instance.interimResults = true;
        instance.maxAlternatives = 1;

        instance.onstart = () => {
          listening = true;
          callbacks.onStart?.();
        };

        instance.onresult = (event) => {
          const { finalText, interimText } = extractTranscriptParts(event);
          if (interimText) {
            callbacks.onInterim?.(interimText);
          }
          if (finalText) {
            callbacks.onInterim?.('');
            callbacks.onFinalTranscript?.(finalText);
          }
        };

        instance.onerror = (event) => {
          // Swallow 'aborted' noise if caller intentionally cancelled/unmounted
          if (abortedByUser && event.error === 'aborted') {
            return;
          }
          callbacks.onError?.(mapSpeechError(event.error));
        };

        instance.onend = () => {
          listening = false;
          detach(instance);
          if (recognition === instance) {
            recognition = null;
          }
          callbacks.onInterim?.('');
          callbacks.onEnd?.();
        };

        instance.start();
        return true;
      } catch (err) {
        listening = false;
        detach(recognition);
        recognition = null;
        const message = err instanceof Error ? err.message : '';
        callbacks.onError?.(
          mapSpeechError(/not-allowed|denied|permission/i.test(message) ? 'not-allowed' : 'unknown')
        );
        return false;
      }
    },

    stop() {
      if (!recognition) return;
      try {
        recognition.stop();
      } catch {
        // ignore if already stopped
      }
    },

    abort() {
      abortedByUser = true;
      listening = false;
      const instance = recognition;
      recognition = null;
      if (!instance) return;
      detach(instance);
      try {
        instance.abort();
      } catch {
        // ignore if already stopped
      }
    },

    isListening() {
      return listening;
    },
  };
}
