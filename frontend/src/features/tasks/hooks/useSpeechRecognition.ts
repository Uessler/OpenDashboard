import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildSessionTranscript,
  getSpeechRecognitionConstructor,
  joinSpeechSegments,
  type SpeechRecognitionConstructor,
  type SpeechRecognitionInstance,
} from '../lib/speechText';

export type SpeechStatus = 'idle' | 'listening' | 'stopping';
export type SpeechErrorCode = 'not-allowed' | 'network' | 'audio-capture' | 'generic';

export interface UseSpeechRecognitionOptions {
  lang: string;
  onComplete: (transcript: string) => void;
  onError?: (code: SpeechErrorCode) => void;
  stopTimeoutMs?: number;
}

export interface UseSpeechRecognitionReturn {
  isSupported: boolean;
  status: SpeechStatus;
  liveText: string;
  errorCode: SpeechErrorCode | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
  clearError: () => void;
}

const DEFAULT_STOP_TIMEOUT_MS = 1500;

function mapErrorCode(rawError: string): SpeechErrorCode | null {
  if (rawError === 'aborted' || rawError === 'no-speech') {
    return null;
  }
  if (rawError === 'not-allowed' || rawError === 'service-not-allowed') {
    return 'not-allowed';
  }
  if (rawError === 'network') {
    return 'network';
  }
  if (rawError === 'audio-capture') {
    return 'audio-capture';
  }
  return 'generic';
}

export function useSpeechRecognition({
  lang,
  onComplete,
  onError,
  stopTimeoutMs = DEFAULT_STOP_TIMEOUT_MS,
}: UseSpeechRecognitionOptions): UseSpeechRecognitionReturn {
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [liveText, setLiveText] = useState('');
  const [errorCode, setErrorCode] = useState<SpeechErrorCode | null>(null);

  const isSupported = Boolean(getSpeechRecognitionConstructor());

  const langRef = useRef(lang);
  const onCompleteRef = useRef(onComplete);
  const onErrorRef = useRef(onError);
  const stopTimeoutMsRef = useRef(stopTimeoutMs);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const activeInstanceIdRef = useRef(0);
  const statusRef = useRef<SpeechStatus>('idle');
  const accumulatedBeforeSessionRef = useRef('');
  const currentSessionTextRef = useRef('');
  const sessionHadSpeechRef = useRef(false);
  const userRequestedStopRef = useRef(false);
  const hadErrorRef = useRef(false);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    langRef.current = lang;
    onCompleteRef.current = onComplete;
    onErrorRef.current = onError;
    stopTimeoutMsRef.current = stopTimeoutMs;
  }, [lang, onComplete, onError, stopTimeoutMs]);

  const clearStopTimer = useCallback(() => {
    if (stopTimerRef.current !== null) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
  }, []);

  const teardownInstance = useCallback(
    (callAbort: boolean) => {
      clearStopTimer();
      activeInstanceIdRef.current += 1;
      const instance = recognitionRef.current;
      recognitionRef.current = null;
      if (instance) {
        instance.onresult = null;
        instance.onerror = null;
        instance.onend = null;
        if (callAbort) {
          try {
            instance.abort();
          } catch {
            // Ignore abort errors from already-ended instances.
          }
        }
      }
    },
    [clearStopTimer],
  );

  const finishAndDeliver = useCallback(
    (transcript: string, callAbort: boolean) => {
      teardownInstance(callAbort);
      accumulatedBeforeSessionRef.current = '';
      currentSessionTextRef.current = '';
      sessionHadSpeechRef.current = false;
      userRequestedStopRef.current = false;
      statusRef.current = 'idle';
      setStatus('idle');
      setLiveText('');
      onCompleteRef.current(transcript);
    },
    [teardownInstance],
  );

  const start = useCallback(() => {
    if (statusRef.current !== 'idle' || recognitionRef.current !== null) {
      return;
    }
    const InitialCtor = getSpeechRecognitionConstructor();
    if (!InitialCtor) {
      return;
    }

    accumulatedBeforeSessionRef.current = '';
    currentSessionTextRef.current = '';
    sessionHadSpeechRef.current = false;
    userRequestedStopRef.current = false;
    hadErrorRef.current = false;
    setErrorCode(null);
    setLiveText('');

    function launchSession(Ctor: SpeechRecognitionConstructor) {
      const instanceId = activeInstanceIdRef.current + 1;
      activeInstanceIdRef.current = instanceId;

      const recognition = new Ctor();
      recognition.lang = langRef.current;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.continuous = false;

      currentSessionTextRef.current = '';
      sessionHadSpeechRef.current = false;
      recognitionRef.current = recognition;
      statusRef.current = 'listening';
      setStatus('listening');

      recognition.onresult = (event) => {
        if (instanceId !== activeInstanceIdRef.current) {
          return;
        }
        const { fullText } = buildSessionTranscript(event.results);
        if (fullText) {
          sessionHadSpeechRef.current = true;
          currentSessionTextRef.current = fullText;
        }
        const combined = joinSpeechSegments(
          accumulatedBeforeSessionRef.current,
          currentSessionTextRef.current,
        );
        setLiveText(combined);
      };

      recognition.onerror = (event) => {
        if (instanceId !== activeInstanceIdRef.current) {
          return;
        }
        const mapped = mapErrorCode(event.error);
        if (!mapped) {
          return;
        }
        hadErrorRef.current = true;
        // Deliver what was already heard: an error mid-dictation must not lose the text.
        finishAndDeliver(
          joinSpeechSegments(
            accumulatedBeforeSessionRef.current,
            currentSessionTextRef.current,
          ),
          true,
        );
        setErrorCode(mapped);
        onErrorRef.current?.(mapped);
      };

      recognition.onend = () => {
        if (instanceId !== activeInstanceIdRef.current) {
          return;
        }
        clearStopTimer();
        recognitionRef.current = null;

        if (hadErrorRef.current) {
          statusRef.current = 'idle';
          setStatus('idle');
          setLiveText('');
          return;
        }

        const merged = joinSpeechSegments(
          accumulatedBeforeSessionRef.current,
          currentSessionTextRef.current,
        );
        accumulatedBeforeSessionRef.current = merged;
        currentSessionTextRef.current = '';

        if (userRequestedStopRef.current || !sessionHadSpeechRef.current) {
          finishAndDeliver(merged, false);
          return;
        }

        const NextCtor = getSpeechRecognitionConstructor();
        if (!NextCtor) {
          finishAndDeliver(merged, false);
          return;
        }

        launchSession(NextCtor);
      };

      try {
        recognition.start();
      } catch {
        if (instanceId !== activeInstanceIdRef.current) {
          return;
        }
        const captured = joinSpeechSegments(
          accumulatedBeforeSessionRef.current,
          currentSessionTextRef.current,
        );
        if (captured) {
          finishAndDeliver(captured, true);
        } else {
          hadErrorRef.current = true;
          teardownInstance(true);
          statusRef.current = 'idle';
          setStatus('idle');
          setLiveText('');
          setErrorCode('generic');
          onErrorRef.current?.('generic');
        }
      }
    }

    launchSession(InitialCtor);
  }, [clearStopTimer, finishAndDeliver, teardownInstance]);

  const stop = useCallback(() => {
    if (statusRef.current !== 'listening') {
      return;
    }
    userRequestedStopRef.current = true;
    statusRef.current = 'stopping';
    setStatus('stopping');

    const instanceId = activeInstanceIdRef.current;
    const instance = recognitionRef.current;
    if (!instance) {
      const captured = joinSpeechSegments(
        accumulatedBeforeSessionRef.current,
        currentSessionTextRef.current,
      );
      finishAndDeliver(captured, false);
      return;
    }

    clearStopTimer();
    stopTimerRef.current = setTimeout(() => {
      if (instanceId !== activeInstanceIdRef.current) {
        return;
      }
      const captured = joinSpeechSegments(
        accumulatedBeforeSessionRef.current,
        currentSessionTextRef.current,
      );
      finishAndDeliver(captured, true);
    }, stopTimeoutMsRef.current);

    try {
      instance.stop();
    } catch {
      const captured = joinSpeechSegments(
        accumulatedBeforeSessionRef.current,
        currentSessionTextRef.current,
      );
      finishAndDeliver(captured, true);
    }
  }, [clearStopTimer, finishAndDeliver]);

  const abort = useCallback(() => {
    teardownInstance(true);
    accumulatedBeforeSessionRef.current = '';
    currentSessionTextRef.current = '';
    sessionHadSpeechRef.current = false;
    userRequestedStopRef.current = false;
    hadErrorRef.current = false;
    statusRef.current = 'idle';
    setStatus('idle');
    setLiveText('');
  }, [teardownInstance]);

  const clearError = useCallback(() => {
    setErrorCode(null);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden' && statusRef.current !== 'idle') {
        const captured = joinSpeechSegments(
          accumulatedBeforeSessionRef.current,
          currentSessionTextRef.current,
        );
        finishAndDeliver(captured, true);
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [finishAndDeliver]);

  useEffect(() => {
    return () => {
      teardownInstance(true);
    };
  }, [teardownInstance]);

  return {
    isSupported,
    status,
    liveText,
    errorCode,
    start,
    stop,
    abort,
    clearError,
  };
}
