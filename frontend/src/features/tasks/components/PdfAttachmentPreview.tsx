import { useEffect, useRef, useState } from 'react';
import { Download, FileWarning, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/button';
import type {
  PdfDocumentLike,
  PdfLoadingTaskLike,
  PdfRenderTaskLike,
} from '../lib/pdfjsLoader';

interface PdfAttachmentPreviewProps {
  downloadUrl: string;
  fileName: string;
  fetchResponse: (url: string, signal: AbortSignal) => Promise<Response>;
  onRetry: () => void;
}

type PdfLoadState =
  | { status: 'loading' }
  | { status: 'ready'; doc: PdfDocumentLike; defaultAspectRatio: number }
  | { status: 'not_found' }
  | { status: 'password' }
  | { status: 'corrupted' }
  | { status: 'error' };

function isPasswordError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = 'name' in error ? String(error.name) : '';
  return name === 'PasswordException';
}

function isCancelledRenderError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = 'name' in error ? String(error.name) : '';
  return name === 'RenderingCancelledException';
}

interface PdfPageItemProps {
  doc: PdfDocumentLike;
  pageNumber: number;
  containerWidth: number;
  defaultAspectRatio: number;
  scrollRoot: HTMLDivElement | null;
}

function PdfPageItem({
  doc,
  pageNumber,
  containerWidth,
  defaultAspectRatio,
  scrollRoot,
}: PdfPageItemProps) {
  const { t } = useTranslation();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  const [aspectRatio, setAspectRatio] = useState(defaultAspectRatio);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) {
          return;
        }
        setIsNearViewport(entry.isIntersecting);
      },
      {
        root: scrollRoot,
        rootMargin: '600px 0px',
      },
    );

    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [scrollRoot]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    if (!isNearViewport || containerWidth <= 0) {
      // Release canvas bitmap memory for distant pages.
      canvas.width = 0;
      canvas.height = 0;
      return;
    }

    let cancelled = false;
    let renderTask: PdfRenderTaskLike | null = null;

    async function renderPage() {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) {
          return;
        }

        const unscaledViewport = page.getViewport({ scale: 1 });
        if (unscaledViewport.width <= 0 || unscaledViewport.height <= 0) {
          return;
        }

        setAspectRatio(unscaledViewport.width / unscaledViewport.height);

        const targetWidth = Math.max(200, Math.min(containerWidth, 960));
        const scale = targetWidth / unscaledViewport.width;
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const currentCanvas = canvasRef.current;
        if (!currentCanvas || cancelled) {
          return;
        }

        const context = currentCanvas.getContext('2d');
        if (!context) {
          return;
        }

        currentCanvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        currentCanvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        currentCanvas.style.width = `${Math.floor(viewport.width)}px`;
        currentCanvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = page.render({
          canvas: currentCanvas,
          canvasContext: context,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        await renderTask.promise;
      } catch (err) {
        if (!cancelled && !isCancelledRenderError(err)) {
          // Ignore individual page render cancellation or transient errors.
        }
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [containerWidth, doc, isNearViewport, pageNumber]);

  const targetWidth = Math.max(200, Math.min(containerWidth || 640, 960));
  const reservedHeight = Math.round(targetWidth / aspectRatio);

  return (
    <div
      ref={wrapperRef}
      style={{ width: `${targetWidth}px`, minHeight: `${reservedHeight}px` }}
      className="mx-auto flex items-center justify-center overflow-hidden rounded-md bg-white shadow-sm"
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t('tasks.attachments.viewer.pdfPageLabel', { page: pageNumber })}
        className="block max-w-full"
      />
    </div>
  );
}

export function PdfAttachmentPreview({
  downloadUrl,
  fileName,
  fetchResponse,
  onRetry,
}: PdfAttachmentPreviewProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<PdfLoadState>({ status: 'loading' });
  const [scrollContainer, setScrollContainer] = useState<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    if (!scrollContainer) {
      return;
    }

    const measure = () => {
      const padding = 32;
      const available = Math.max(200, scrollContainer.clientWidth - padding);
      setContainerWidth(available);
    };

    const rafId = requestAnimationFrame(measure);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(scrollContainer);
      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
      };
    }

    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
    };
  }, [scrollContainer]);

  useEffect(() => {
    const controller = new AbortController();
    let loadingTask: PdfLoadingTaskLike | null = null;

    async function loadPdf() {
      try {
        const response = await fetchResponse(downloadUrl, controller.signal);
        const arrayBuffer = await response.arrayBuffer();
        if (controller.signal.aborted) {
          return;
        }

        const { openPdfDocument } = await import('../lib/pdfjsLoader');
        if (controller.signal.aborted) {
          return;
        }

        loadingTask = openPdfDocument(new Uint8Array(arrayBuffer));
        const doc = await loadingTask.promise;

        if (controller.signal.aborted) {
          return;
        }

        let defaultAspectRatio = 1 / 1.414;
        if (doc.numPages > 0) {
          try {
            const firstPage = await doc.getPage(1);
            const vp = firstPage.getViewport({ scale: 1 });
            if (vp.width > 0 && vp.height > 0) {
              defaultAspectRatio = vp.width / vp.height;
            }
          } catch {
            // Keep default A4 ratio if first page probe fails.
          }
        }

        if (controller.signal.aborted) {
          return;
        }

        setState({ status: 'ready', doc, defaultAspectRatio });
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
        if (isPasswordError(err)) {
          setState({ status: 'password' });
          return;
        }
        if (err instanceof Error && err.message === 'FETCH_FAILED') {
          setState({ status: 'error' });
          return;
        }
        setState({ status: 'corrupted' });
      }
    }

    void loadPdf();

    return () => {
      controller.abort();
      void loadingTask?.destroy();
    };
  }, [downloadUrl, fetchResponse]);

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

  if (state.status === 'password' || state.status === 'corrupted') {
    const Icon = state.status === 'password' ? Lock : FileWarning;
    const message =
      state.status === 'password'
        ? t('tasks.attachments.viewer.pdfPasswordProtected')
        : t('tasks.attachments.viewer.pdfCorrupted');

    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <Icon className="h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="max-w-md text-sm text-zinc-200">{message}</p>
        <Button
          asChild
          variant="outline"
          className="h-11 border-zinc-700 bg-zinc-900 text-zinc-50 hover:bg-zinc-800 hover:text-white"
        >
          <a href={downloadUrl} download={fileName}>
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{t('tasks.attachments.viewer.download')}</span>
          </a>
        </Button>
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

  const pageNumbers = Array.from({ length: state.doc.numPages }, (_, index) => index + 1);

  return (
    <div
      ref={setScrollContainer}
      role="region"
      tabIndex={0}
      className="flex-1 overflow-y-auto px-4 py-5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none focus-visible:ring-inset"
      aria-label={t('tasks.attachments.viewer.pdfDocumentLabel', {
        fileName,
        count: state.doc.numPages,
      })}
    >
      <div className="space-y-4">
        {pageNumbers.map((pageNumber) => (
          <PdfPageItem
            key={pageNumber}
            doc={state.doc}
            pageNumber={pageNumber}
            containerWidth={containerWidth}
            defaultAspectRatio={state.defaultAspectRatio}
            scrollRoot={scrollContainer}
          />
        ))}
      </div>
    </div>
  );
}
