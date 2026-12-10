import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Pencil, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/button';
import { DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import {
  type SpeechErrorCode,
  useSpeechRecognition,
} from '../hooks/useSpeechRecognition';
import {
  applyVoiceResultToFields,
  resolveSpeechLanguage,
  type VoiceTaskField,
} from '../lib/speechText';

interface VoiceTaskComposerProps {
  title: string;
  description: string;
  maxTitleLength: number;
  maxDescriptionLength: number;
  isSubmitting: boolean;
  errorMessage: string | null;
  onChangeTitle: (next: string) => void;
  onChangeDescription: (next: string) => void;
  onExitVoiceMode: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onRecordingActiveChange: (active: boolean) => void;
  onRegisterStopRecording: (stopFn: (() => void) | null) => void;
}

const ERROR_KEY_MAP: Record<SpeechErrorCode, string> = {
  'not-allowed': 'tasks.voice.errors.notAllowed',
  network: 'tasks.voice.errors.network',
  'audio-capture': 'tasks.voice.errors.audioCapture',
  generic: 'tasks.voice.errors.generic',
};

export function VoiceTaskComposer({
  title,
  description,
  maxTitleLength,
  maxDescriptionLength,
  isSubmitting,
  errorMessage,
  onChangeTitle,
  onChangeDescription,
  onExitVoiceMode,
  onSubmit,
  onRecordingActiveChange,
  onRegisterStopRecording,
}: VoiceTaskComposerProps) {
  const { t, i18n } = useTranslation();
  const [recordingField, setRecordingField] = useState<VoiceTaskField | null>(null);
  const [editingField, setEditingField] = useState<VoiceTaskField | null>(null);
  const [titleOverflowNotice, setTitleOverflowNotice] = useState(false);

  const recordingFieldRef = useRef<VoiceTaskField | null>(null);
  const lastRecordedFieldRef = useRef<VoiceTaskField | null>(null);
  const latestValuesRef = useRef({ title, description });
  const overlayButtonRef = useRef<HTMLButtonElement | null>(null);
  const titleCardButtonRef = useRef<HTMLButtonElement | null>(null);
  const descriptionCardButtonRef = useRef<HTMLButtonElement | null>(null);
  const titleEditInputRef = useRef<HTMLInputElement | null>(null);
  const descriptionEditTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    latestValuesRef.current = { title, description };
  }, [title, description]);

  const handleSpeechComplete = useCallback(
    (transcript: string) => {
      const targetField = recordingFieldRef.current;
      recordingFieldRef.current = null;
      setRecordingField(null);

      if (!targetField || !transcript.trim()) {
        return;
      }

      const { title: currentTitle, description: currentDescription } =
        latestValuesRef.current;
      const updated = applyVoiceResultToFields({
        field: targetField,
        currentTitle,
        currentDescription,
        spokenText: transcript,
        maxTitleLength,
        maxDescriptionLength,
      });

      onChangeTitle(updated.title);
      onChangeDescription(updated.description);
      if (updated.titleOverflowed) {
        setTitleOverflowNotice(true);
      }
    },
    [maxDescriptionLength, maxTitleLength, onChangeDescription, onChangeTitle],
  );

  const handleSpeechError = useCallback(() => {
    recordingFieldRef.current = null;
    setRecordingField(null);
  }, []);

  const speech = useSpeechRecognition({
    lang: resolveSpeechLanguage(i18n.resolvedLanguage ?? i18n.language),
    onComplete: handleSpeechComplete,
    onError: handleSpeechError,
  });

  const isRecording = recordingField !== null;

  useEffect(() => {
    onRecordingActiveChange(isRecording);
    return () => {
      onRecordingActiveChange(false);
    };
  }, [isRecording, onRecordingActiveChange]);

  useEffect(() => {
    onRegisterStopRecording(speech.stop);
    return () => {
      onRegisterStopRecording(null);
    };
  }, [onRegisterStopRecording, speech.stop]);

  useEffect(() => {
    if (recordingField !== null) {
      lastRecordedFieldRef.current = recordingField;
      overlayButtonRef.current?.focus({ preventScroll: true });
      return;
    }
    const previousField = lastRecordedFieldRef.current;
    if (previousField !== null) {
      lastRecordedFieldRef.current = null;
      const targetButton =
        previousField === 'title'
          ? titleCardButtonRef.current
          : descriptionCardButtonRef.current;
      targetButton?.focus({ preventScroll: true });
    }
  }, [recordingField]);

  useEffect(() => {
    if (editingField === 'title') {
      titleEditInputRef.current?.focus();
    } else if (editingField === 'description') {
      descriptionEditTextareaRef.current?.focus();
    }
  }, [editingField]);

  function startRecording(field: VoiceTaskField) {
    if (isSubmitting || speech.status !== 'idle') {
      return;
    }
    setEditingField(null);
    setTitleOverflowNotice(false);
    speech.clearError();
    recordingFieldRef.current = field;
    setRecordingField(field);
    speech.start();
  }

  function handleExit() {
    recordingFieldRef.current = null;
    setRecordingField(null);
    speech.abort();
    onExitVoiceMode();
  }

  const speechErrorMessage = speech.errorCode ? t(ERROR_KEY_MAP[speech.errorCode]) : null;
  const activeExistingText =
    recordingField === 'title'
      ? title.trim()
      : recordingField === 'description'
        ? description.trim()
        : '';

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="bg-background flex h-dvh min-h-0 w-full flex-col gap-3"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
      }}
    >
      <header className="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0"
          aria-label={t('tasks.voice.backToForm')}
          onClick={handleExit}
          disabled={isSubmitting}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </Button>
        <DialogTitle className="text-lg font-semibold">
          {t('tasks.createModal.title')}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t('tasks.voice.screenDescription')}
        </DialogDescription>
      </header>

      {(speechErrorMessage || errorMessage) && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive shrink-0 rounded-lg border px-3.5 py-2.5 text-sm"
        >
          {speechErrorMessage ?? errorMessage}
        </div>
      )}

      {titleOverflowNotice && (
        <p
          role="status"
          className="border-border bg-muted/60 text-muted-foreground shrink-0 rounded-lg border px-3.5 py-2 text-xs"
        >
          {t('tasks.voice.titleOverflowNotice', { max: maxTitleLength })}
        </p>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {/* Title card (hidden while the other one is being typed, so the keyboard does not cover it) */}
        {editingField !== 'description' && (
          <section
            aria-label={t('tasks.fields.title')}
            className="border-border bg-card relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
          >
            {editingField === 'title' ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                    {t('tasks.fields.title')}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11 px-3"
                    onClick={() => setEditingField(null)}
                  >
                    {t('tasks.voice.doneEditing')}
                  </Button>
                </div>
                <Input
                  ref={titleEditInputRef}
                  value={title}
                  onChange={(event) => onChangeTitle(event.target.value)}
                  onKeyDown={(event) => {
                    // Enter finishes the edit instead of submitting the task.
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      setEditingField(null);
                    }
                  }}
                  enterKeyHint="done"
                  maxLength={maxTitleLength}
                  placeholder={t('tasks.fields.titlePlaceholder')}
                  aria-label={t('tasks.fields.title')}
                  disabled={isSubmitting}
                />
              </div>
            ) : (
              <>
                <button
                  ref={titleCardButtonRef}
                  type="button"
                  disabled={isSubmitting || isRecording}
                  onClick={() => startRecording('title')}
                  className="focus-visible:ring-ring hover:bg-muted/30 flex min-h-0 w-full flex-1 cursor-pointer flex-col p-4 pt-12 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="sr-only">{t('tasks.voice.recordTitle')}: </span>
                  {title.trim() ? (
                    <>
                      <span className="text-foreground block min-h-0 flex-1 overflow-y-auto text-xl leading-snug font-semibold break-words whitespace-pre-wrap">
                        {title}
                      </span>
                      <span className="text-muted-foreground mt-2 flex shrink-0 items-center gap-1.5 text-sm">
                        <Mic className="h-4 w-4" aria-hidden="true" />
                        <span>{t('tasks.voice.tapToContinue')}</span>
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 text-center">
                      <Mic className="text-primary h-14 w-14" aria-hidden="true" />
                      <span className="text-lg font-medium">
                        {t('tasks.voice.tapAndSpeak')}
                      </span>
                    </span>
                  )}
                </button>

                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-4 py-1.5">
                  <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                    {t('tasks.fields.title')}
                  </span>
                  <div className="pointer-events-auto flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-foreground h-11 w-11"
                      aria-label={t('tasks.voice.editTitle')}
                      title={t('tasks.voice.editTitle')}
                      disabled={isSubmitting || isRecording}
                      onClick={() => setEditingField('title')}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {title.trim() && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive h-11 w-11"
                        aria-label={t('tasks.voice.clearTitle')}
                        title={t('tasks.voice.clearTitle')}
                        disabled={isSubmitting || isRecording}
                        onClick={() => {
                          onChangeTitle('');
                          setTitleOverflowNotice(false);
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* Description card */}
        {editingField !== 'title' && (
          <section
            aria-label={t('tasks.fields.description')}
            className="border-border bg-card relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
          >
            {editingField === 'description' ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                    {t('tasks.fields.description')}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11 px-3"
                    onClick={() => setEditingField(null)}
                  >
                    {t('tasks.voice.doneEditing')}
                  </Button>
                </div>
                <Textarea
                  ref={descriptionEditTextareaRef}
                  value={description}
                  onChange={(event) => onChangeDescription(event.target.value)}
                  maxLength={maxDescriptionLength}
                  placeholder={t('tasks.fields.descriptionPlaceholder')}
                  aria-label={t('tasks.fields.description')}
                  className="min-h-0 flex-1 resize-none"
                  disabled={isSubmitting}
                />
              </div>
            ) : (
              <>
                <button
                  ref={descriptionCardButtonRef}
                  type="button"
                  disabled={isSubmitting || isRecording}
                  onClick={() => startRecording('description')}
                  className="focus-visible:ring-ring hover:bg-muted/30 flex min-h-0 w-full flex-1 cursor-pointer flex-col p-4 pt-12 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="sr-only">{t('tasks.voice.recordDescription')}: </span>
                  {description.trim() ? (
                    <>
                      <span className="text-foreground block min-h-0 flex-1 overflow-y-auto text-lg leading-relaxed break-words whitespace-pre-wrap">
                        {description}
                      </span>
                      <span className="text-muted-foreground mt-2 flex shrink-0 items-center gap-1.5 text-sm">
                        <Mic className="h-4 w-4" aria-hidden="true" />
                        <span>{t('tasks.voice.tapToContinue')}</span>
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 text-center">
                      <Mic className="text-primary h-14 w-14" aria-hidden="true" />
                      <span className="text-lg font-medium">
                        {t('tasks.voice.tapAndSpeak')}
                      </span>
                    </span>
                  )}
                </button>

                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between px-4 py-1.5">
                  <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                    {t('tasks.fields.description')}
                  </span>
                  <div className="pointer-events-auto flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-foreground h-11 w-11"
                      aria-label={t('tasks.voice.editDescription')}
                      title={t('tasks.voice.editDescription')}
                      disabled={isSubmitting || isRecording}
                      onClick={() => setEditingField('description')}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {description.trim() && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive h-11 w-11"
                        aria-label={t('tasks.voice.clearDescription')}
                        title={t('tasks.voice.clearDescription')}
                        disabled={isSubmitting || isRecording}
                        onClick={() => onChangeDescription('')}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      <div className="shrink-0 pt-1">
        <Button
          type="submit"
          className="min-h-14 w-full text-base font-semibold"
          disabled={!title.trim() || isSubmitting || isRecording}
        >
          {isSubmitting ? t('common.creating') : t('tasks.voice.saveButton')}
        </Button>
      </div>

      {recordingField && (
        <button
          ref={overlayButtonRef}
          type="button"
          onClick={() => speech.stop()}
          className="bg-background text-foreground focus-visible:ring-ring fixed inset-0 z-50 flex h-dvh w-full cursor-pointer flex-col items-center justify-between text-center focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
          style={{
            paddingTop: 'max(2rem, env(safe-area-inset-top))',
            paddingBottom: 'max(2rem, env(safe-area-inset-bottom))',
            paddingLeft: 'max(1.5rem, env(safe-area-inset-left))',
            paddingRight: 'max(1.5rem, env(safe-area-inset-right))',
          }}
        >
          <span className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="bg-destructive h-3 w-3 animate-pulse rounded-full motion-reduce:animate-none"
            />
            <span role="status" className="text-sm font-semibold tracking-wide uppercase">
              {speech.status === 'stopping'
                ? t('tasks.voice.transcribing')
                : recordingField === 'title'
                  ? t('tasks.voice.listeningTitle')
                  : t('tasks.voice.listeningDescription')}
            </span>
          </span>

          <span className="block max-h-[55dvh] w-full max-w-lg overflow-y-auto px-2 text-2xl leading-snug font-medium break-words whitespace-pre-wrap sm:text-3xl">
            {activeExistingText || speech.liveText ? (
              <>
                {activeExistingText && (
                  <span
                    className={
                      speech.liveText
                        ? 'text-muted-foreground mr-2'
                        : 'text-muted-foreground'
                    }
                  >
                    {activeExistingText}
                  </span>
                )}
                {speech.liveText && (
                  <span className="text-foreground">{speech.liveText}</span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground text-lg font-normal">
                {t('tasks.voice.speakNow')}
              </span>
            )}
          </span>

          <span className="flex flex-col items-center gap-2">
            <span className="bg-primary/10 text-primary flex h-14 w-14 items-center justify-center rounded-full">
              <Mic className="h-6 w-6" aria-hidden="true" />
            </span>
            <span className="text-muted-foreground text-sm font-medium">
              {speech.status === 'stopping'
                ? t('tasks.voice.transcribing')
                : t('tasks.voice.tapAnywhereToStop')}
            </span>
          </span>
        </button>
      )}
    </form>
  );
}
