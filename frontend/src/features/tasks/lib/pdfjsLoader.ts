import * as pdfjsLib from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

export interface PdfViewportLike {
  width: number;
  height: number;
}

export interface PdfRenderTaskLike {
  promise: Promise<void>;
  cancel: () => void;
}

export interface PdfPageLike {
  getViewport: (params: { scale: number }) => PdfViewportLike;
  render: (params: {
    canvas: HTMLCanvasElement;
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewportLike;
    transform?: number[];
  }) => PdfRenderTaskLike;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
}

export interface PdfLoadingTaskLike {
  promise: Promise<PdfDocumentLike>;
  destroy: () => Promise<void>;
}

/**
 * Opens a PDF with a worker of its own, so closing one document never interferes with the next.
 * Always release it through the returned `destroy`, even before `promise` settles.
 */
export function openPdfDocument(data: Uint8Array): PdfLoadingTaskLike {
  const port = new PdfWorker();
  const worker = pdfjsLib.PDFWorker.create({ port });
  const task = pdfjsLib.getDocument({ data, worker, useWasm: false });

  return {
    promise: task.promise as unknown as Promise<PdfDocumentLike>,
    destroy: async () => {
      try {
        await task.destroy();
      } finally {
        worker.destroy();
        port.terminate();
      }
    },
  };
}
