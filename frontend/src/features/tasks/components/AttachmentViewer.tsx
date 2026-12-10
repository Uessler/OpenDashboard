import { type TouchEvent, useCallback, useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Download, File, FileWarning, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { notifyUnauthorized } from '@/shared/api/client';
import { formatFileSize } from '@/shared/lib/formatFileSize';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { type Attachment, getAttachmentDownloadUrl } from '../api/tasksApi';
import {
  decodeTextPreviewBytes,
  getAttachmentExtensionLabel,
  getAttachmentPreviewKind,
  getSafeMediaMimeType,
  MAX_TEXT_PREVIEW_BYTES,
} from '../lib/attachmentPreview';
import { PdfAttachmentPreview } from './PdfAttachmentPreview';

interface AttachmentViewerProps {
  attachments: Attachment[];
  activeAttachmentId: string;
  onSelectAttachment: (attachmentId: string) => void;
  onClose: () => void;
}

async function fetchAttachmentResponse(
  url: string,
  signal: AbortSignal,
): Promise<Response> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    signal,
  });
  if (response.status === 401) {
    notifyUnauthorized(url);
    throw new Error('UNAUTHORIZED');
  }
  if (response.status === 404) {
    throw new Error('NOT_FOUND');
  }
  if (!response.ok) {
    throw new Error('FETCH_FAILED');
  }
  return response;
}

async function readUpToLimitBytes(
  response: Response,
  limit: number,
): Promise<{ bytes: Uint8Array; totalBytes?: number }> {
  const contentLengthHeader = response.headers.get('content-length');
  const parsedContentLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
  const headerTotal =
    Number.isFinite(parsedContentLength) && parsedContentLength >= 0
      ? parsedContentLength
      : undefined;

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let accumulated = 0;
    let exceeded = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (!value || value.byteLength === 0) {
          continue;
        }
        if (accumulated + value.byteLength > limit) {
          const remaining = limit - accumulated;
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            accumulated += remaining;
          }
          exceeded = true;
          await reader.cancel();
          break;
        }
        chunks.push(value);
        accumulated += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }

    const merged = new Uint8Array(accumulated);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return {
      bytes: merged,
      totalBytes: exceeded ? Math.max(headerTotal ?? 0, limit + 1) : headerTotal,
    };
  }

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  return {
    bytes,
    totalBytes: Math.max(headerTotal ?? 0, bytes.byteLength),
  };
}

interface ImageAttachmentPreviewProps {
  downloadUrl: string;
  fileName: string;
  canSwipePrev: boolean;
  canSwipeNext: boolean;
  onSwipePrev: () => void;
  onSwipeNext: () => void;
  onRetry: () => void;
}

function ImageAttachmentPreview({
  downloadUrl,
  fileName,
  canSwipePrev,
  canSwipeNext,
  onSwipePrev,
  onSwipeNext,
  onRetry,
}: ImageAttachmentPreviewProps) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [zoomed, setZoomed] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (zoomed || event.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || zoomed) {
      return;
    }
    const touch = event.changedTouches[0];
    if (!touch) {
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }
    if (dx < 0 && canSwipeNext) {
      onSwipeNext();
    } else if (dx > 0 && canSwipePrev) {
      onSwipePrev();
    }
  }

  if (status === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <FileWarning className="h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="max-w-md text-sm text-zinc-200">
          {t('tasks.attachments.viewer.imageError')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="h-11 border-zinc-700 bg-zinc-900 text-zinc-50 hover:bg-zinc-800 hover:text-white"
          >
            {t('common.retry')}
          </Button>
          <Button
            asChild
            variant="ghost"
            className="h-11 text-zinc-200 hover:bg-zinc-800 hover:text-white"
          >
            <a href={downloadUrl} download={fileName}>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t('tasks.attachments.viewer.download')}</span>
            </a>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={cn(
        'relative flex flex-1 p-4 sm:p-6',
        zoomed
          ? 'items-start justify-start overflow-auto'
          : 'items-center justify-center overflow-hidden',
      )}
    >
      {status === 'loading' && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-zinc-200"
        >
          <div
            className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-100 motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span className="text-sm">{t('tasks.attachments.viewer.loading')}</span>
        </div>
      )}

      <button
        type="button"
        onClick={() => setZoomed((prev) => !prev)}
        aria-pressed={zoomed}
        aria-label={
          zoomed
            ? t('tasks.attachments.viewer.zoomFit')
            : t('tasks.attachments.viewer.zoomActual')
        }
        className={cn(
          'rounded-sm focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none',
          zoomed ? 'cursor-zoom-out' : 'flex max-h-full max-w-full cursor-zoom-in',
        )}
      >
        <img
          src={downloadUrl}
          alt=""
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
          className={cn(
            'block rounded-sm select-none',
            status === 'loading' && 'opacity-0',
            zoomed ? 'max-w-none' : 'max-h-[calc(100dvh-7rem)] max-w-full object-contain',
          )}
        />
      </button>
    </div>
  );
}

interface MediaAttachmentPreviewProps {
  kind: 'video' | 'audio';
  downloadUrl: string;
  fileName: string;
  safeMimeType: string | null;
  onRetry: () => void;
}

type MediaLoadState =
  | { status: 'loading' }
  | { status: 'ready'; objectUrl: string }
  | { status: 'not_found' }
  | { status: 'error' };

function MediaAttachmentPreview({
  kind,
  downloadUrl,
  fileName,
  safeMimeType,
  onRetry,
}: MediaAttachmentPreviewProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<MediaLoadState>(() =>
    safeMimeType ? { status: 'loading' } : { status: 'error' },
  );

  useEffect(() => {
    if (!safeMimeType) {
      return;
    }

    const controller = new AbortController();
    let createdObjectUrl: string | null = null;

    async function loadMedia() {
      try {
        const response = await fetchAttachmentResponse(downloadUrl, controller.signal);
        const arrayBuffer = await response.arrayBuffer();
        if (controller.signal.aborted) {
          return;
        }
        const blob = new Blob([arrayBuffer], { type: safeMimeType! });
        createdObjectUrl = URL.createObjectURL(blob);
        if (controller.signal.aborted) {
          URL.revokeObjectURL(createdObjectUrl);
          createdObjectUrl = null;
          return;
        }
        setState({ status: 'ready', objectUrl: createdObjectUrl });
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof Error && err.message === 'UNAUTHORIZED') {
          return;
        }
        if (err instanceof Error && err.message === 'NOT_FOUND') {
          setState({ status: 'not_found' });
          return;
        }
        setState({ status: 'error' });
      }
    }

    void loadMedia();

    return () => {
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [downloadUrl, safeMimeType]);

  if (state.status === 'loading') {
    return (
      <div
        role="status"
        className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-zinc-200"
      >
        <div
          className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-100 motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span className="text-sm">{t('tasks.attachments.viewer.loading')}</span>
      </div>
    );
  }

  if (state.status === 'not_found') {
    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <FileWarning className="h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="max-w-md text-sm text-zinc-200">
          {t('tasks.attachments.viewer.notFound')}
        </p>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <FileWarning className="h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="max-w-md text-sm text-zinc-200">
          {t('tasks.attachments.viewer.loadError')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="h-11 border-zinc-700 bg-zinc-900 text-zinc-50 hover:bg-zinc-800 hover:text-white"
          >
            {t('common.retry')}
          </Button>
          <Button
            asChild
            variant="ghost"
            className="h-11 text-zinc-200 hover:bg-zinc-800 hover:text-white"
          >
            <a href={downloadUrl} download={fileName}>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t('tasks.attachments.viewer.download')}</span>
            </a>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center p-4 sm:p-8">
      {kind === 'video' ? (
        <video
          src={state.objectUrl}
          controls
          playsInline
          preload="metadata"
          className="max-h-[calc(100dvh-7rem)] max-w-full rounded-lg bg-black"
        />
      ) : (
        <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-zinc-900 p-6">
          <p className="mb-4 truncate text-center text-sm font-medium text-zinc-100">
            {fileName}
          </p>
          <audio src={state.objectUrl} controls preload="metadata" className="w-full" />
        </div>
      )}
    </div>
  );
}

interface TextAttachmentPreviewProps {
  downloadUrl: string;
  fileName: string;
  onRetry: () => void;
}

type TextLoadState =
  | { status: 'loading' }
  | { status: 'ready'; text: string; truncated: boolean }
  | { status: 'not_found' }
  | { status: 'error' };

function TextAttachmentPreview({
  downloadUrl,
  fileName,
  onRetry,
}: TextAttachmentPreviewProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<TextLoadState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    async function loadText() {
      try {
        const response = await fetchAttachmentResponse(downloadUrl, controller.signal);
        const { bytes, totalBytes } = await readUpToLimitBytes(
          response,
          MAX_TEXT_PREVIEW_BYTES,
        );
        if (controller.signal.aborted) {
          return;
        }
        const decoded = decodeTextPreviewBytes(bytes, totalBytes);
        setState({
          status: 'ready',
          text: decoded.text,
          truncated: decoded.truncated,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof Error && err.message === 'UNAUTHORIZED') {
          return;
        }
        if (err instanceof Error && err.message === 'NOT_FOUND') {
          setState({ status: 'not_found' });
          return;
        }
        setState({ status: 'error' });
      }
    }

    void loadText();

    return () => {
      controller.abort();
    };
  }, [downloadUrl]);

  if (state.status === 'loading') {
    return (
      <div
        role="status"
        className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-zinc-200"
      >
        <div
          className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-100 motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span className="text-sm">{t('tasks.attachments.viewer.loading')}</span>
      </div>
    );
  }

  if (state.status === 'not_found') {
    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <FileWarning className="h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="max-w-md text-sm text-zinc-200">
          {t('tasks.attachments.viewer.notFound')}
        </p>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <FileWarning className="h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="max-w-md text-sm text-zinc-200">
          {t('tasks.attachments.viewer.loadError')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="h-11 border-zinc-700 bg-zinc-900 text-zinc-50 hover:bg-zinc-800 hover:text-white"
          >
            {t('common.retry')}
          </Button>
          <Button
            asChild
            variant="ghost"
            className="h-11 text-zinc-200 hover:bg-zinc-800 hover:text-white"
          >
            <a href={downloadUrl} download={fileName}>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t('tasks.attachments.viewer.download')}</span>
            </a>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={fileName}
      tabIndex={0}
      className="flex-1 overflow-y-auto px-4 py-5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none focus-visible:ring-inset sm:px-8"
    >
      <div className="mx-auto w-full max-w-4xl space-y-3">
        {state.truncated && (
          <p
            role="status"
            className="rounded-lg border border-amber-400/40 bg-amber-950/70 px-3.5 py-2 text-xs text-amber-100"
          >
            {t('tasks.attachments.viewer.textTruncated')}
          </p>
        )}
        <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900 p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-zinc-100 sm:text-sm">
          {state.text}
        </pre>
      </div>
    </div>
  );
}

interface UnsupportedAttachmentPreviewProps {
  attachment: Attachment;
  downloadUrl: string;
}

function UnsupportedAttachmentPreview({
  attachment,
  downloadUrl,
}: UnsupportedAttachmentPreviewProps) {
  const { t, i18n } = useTranslation();
  const extensionLabel = getAttachmentExtensionLabel(attachment);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 px-8 py-6">
        <File className="h-12 w-12 text-zinc-300" aria-hidden="true" />
        {extensionLabel && (
          <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs font-semibold tracking-wide text-zinc-200">
            {extensionLabel}
          </span>
        )}
      </div>
      <div className="max-w-md space-y-1">
        <p className="text-sm font-medium break-all text-zinc-100">
          {attachment.fileName}
        </p>
        <p className="text-xs text-zinc-300 tabular-nums">
          {formatFileSize(attachment.size, i18n.language)}
        </p>
        <p className="pt-1 text-sm text-zinc-300">
          {t('tasks.attachments.viewer.noPreview')}
        </p>
      </div>
      <Button
        asChild
        variant="outline"
        className="h-11 border-zinc-700 bg-zinc-900 text-zinc-50 hover:bg-zinc-800 hover:text-white"
      >
        <a href={downloadUrl} download={attachment.fileName}>
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>{t('tasks.attachments.viewer.download')}</span>
        </a>
      </Button>
    </div>
  );
}

export function AttachmentViewer({
  attachments,
  activeAttachmentId,
  onSelectAttachment,
  onClose,
}: AttachmentViewerProps) {
  const { t } = useTranslation();
  const [retryNonce, setRetryNonce] = useState(0);

  const currentIndex = attachments.findIndex((item) => item.id === activeAttachmentId);
  const attachment = currentIndex >= 0 ? attachments[currentIndex] : undefined;

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < attachments.length - 1;

  const goPrev = useCallback(() => {
    if (currentIndex <= 0) {
      return;
    }
    const prev = attachments[currentIndex - 1];
    if (prev) {
      onSelectAttachment(prev.id);
    }
  }, [attachments, currentIndex, onSelectAttachment]);

  const goNext = useCallback(() => {
    if (currentIndex < 0 || currentIndex >= attachments.length - 1) {
      return;
    }
    const next = attachments[currentIndex + 1];
    if (next) {
      onSelectAttachment(next.id);
    }
  }, [attachments, currentIndex, onSelectAttachment]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      // Arrow keys seek inside a focused player.
      if (event.target instanceof HTMLMediaElement) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        if (hasPrev) {
          event.preventDefault();
          goPrev();
        }
      } else if (event.key === 'ArrowRight') {
        if (hasNext) {
          event.preventDefault();
          goNext();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [goNext, goPrev, hasNext, hasPrev]);

  if (!attachment) {
    return null;
  }

  const downloadUrl = getAttachmentDownloadUrl(attachment.id);
  const previewKind = getAttachmentPreviewKind(attachment);
  const contentKey = `${attachment.id}:${retryNonce}`;
  const handleRetry = () => setRetryNonce((prev) => prev + 1);

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-zinc-950/95" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
          }}
          onPointerDownOutside={(event) => {
            event.stopPropagation();
            event.preventDefault();
          }}
          onInteractOutside={(event) => {
            event.stopPropagation();
            event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          className="fixed inset-0 z-[60] flex h-[100dvh] w-full flex-col bg-zinc-950 text-zinc-50 focus:outline-none"
        >
          {/* Top toolbar */}
          <header
            style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950/95 px-3 py-2 sm:px-5"
          >
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title
                title={attachment.fileName}
                className="truncate text-sm font-semibold text-zinc-50"
              >
                {attachment.fileName}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-xs text-zinc-300 tabular-nums">
                {t('tasks.attachments.viewer.counter', {
                  current: currentIndex + 1,
                  total: attachments.length,
                })}
              </DialogPrimitive.Description>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <a
                href={downloadUrl}
                download={attachment.fileName}
                title={t('tasks.attachments.downloadLabel', {
                  fileName: attachment.fileName,
                })}
                className="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm font-medium text-zinc-100 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">
                  {t('tasks.attachments.viewer.download')}
                </span>
                <span className="sr-only">
                  {t('tasks.attachments.viewer.fileTargetSuffix', {
                    fileName: attachment.fileName,
                  })}
                </span>
              </a>

              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                title={t('common.close')}
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Main preview area with previous/next controls */}
          <div
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
            className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {attachments.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={!hasPrev}
                  aria-label={t('tasks.attachments.viewer.previous')}
                  title={t('tasks.attachments.viewer.previous')}
                  className="absolute top-1/2 left-2 z-10 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-zinc-700 bg-zinc-900/90 text-zinc-100 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-35 sm:left-4"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={goNext}
                  disabled={!hasNext}
                  aria-label={t('tasks.attachments.viewer.next')}
                  title={t('tasks.attachments.viewer.next')}
                  className="absolute top-1/2 right-2 z-10 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-zinc-700 bg-zinc-900/90 text-zinc-100 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-35 sm:right-4"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            )}

            {previewKind === 'image' ? (
              <ImageAttachmentPreview
                key={contentKey}
                downloadUrl={downloadUrl}
                fileName={attachment.fileName}
                canSwipePrev={hasPrev}
                canSwipeNext={hasNext}
                onSwipePrev={goPrev}
                onSwipeNext={goNext}
                onRetry={handleRetry}
              />
            ) : previewKind === 'video' || previewKind === 'audio' ? (
              <MediaAttachmentPreview
                key={contentKey}
                kind={previewKind}
                downloadUrl={downloadUrl}
                fileName={attachment.fileName}
                safeMimeType={getSafeMediaMimeType(attachment)}
                onRetry={handleRetry}
              />
            ) : previewKind === 'pdf' ? (
              <PdfAttachmentPreview
                key={contentKey}
                downloadUrl={downloadUrl}
                fileName={attachment.fileName}
                fetchResponse={fetchAttachmentResponse}
                onRetry={handleRetry}
              />
            ) : previewKind === 'text' ? (
              <TextAttachmentPreview
                key={contentKey}
                downloadUrl={downloadUrl}
                fileName={attachment.fileName}
                onRetry={handleRetry}
              />
            ) : (
              <UnsupportedAttachmentPreview
                key={contentKey}
                attachment={attachment}
                downloadUrl={downloadUrl}
              />
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default AttachmentViewer;
