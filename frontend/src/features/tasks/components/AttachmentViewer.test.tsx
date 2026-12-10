import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Board } from '@/features/boards/api/boardsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import {
  type Attachment,
  type Task,
  taskAttachmentsQueryKey,
  type TaskSummary,
} from '../api/tasksApi';

const pdfMocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  destroyWorker: vi.fn(),
  terminatePort: vi.fn(),
}));

vi.mock('pdfjs-dist', () => ({
  PDFWorker: { create: () => ({ destroy: pdfMocks.destroyWorker }) },
  getDocument: pdfMocks.getDocument,
}));

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?worker', () => ({
  default: class MockPdfWorker {
    terminate = pdfMocks.terminatePort;
  },
}));

const USER_ANA = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ana@opendashboard.dev',
  name: 'Ana Silva',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_ID = '01950000-0000-7000-8000-000000000301';
const TASK_ID = '01950000-0000-7000-8000-000000000610';

const STATUS_TODO = {
  id: '01950000-0000-7000-8000-000000000401',
  name: 'A fazer',
  category: 'TODO' as const,
  countsAsDelivery: true,
  position: 'a0',
  version: 0,
};

const BASE_BOARD: Board = {
  id: BOARD_ID,
  teamId: TEAM_ID,
  name: 'Sprint 4',
  description: null,
  statuses: [STATUS_TODO],
  labels: [],
  version: 0,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const TASK_SUMMARY: TaskSummary = {
  id: TASK_ID,
  number: 42,
  title: 'Revisar prévias de anexos',
  statusId: STATUS_TODO.id,
  position: 'a0',
  priority: 'MEDIUM',
  assignee: null,
  dueDate: null,
  labels: [],
  parentId: null,
  parentNumber: null,
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 5,
  creatorId: USER_ANA.id,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-04T11:00:00Z',
  version: 0,
};

const TASK_DETAIL: Task = {
  ...TASK_SUMMARY,
  boardId: BOARD_ID,
  description: null,
  parent: null,
  creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  timeSpentMinutes: 0,
};

const ATT_IMAGE: Attachment = {
  id: '01950000-0000-7000-8000-000000000701',
  taskId: TASK_ID,
  fileName: 'banner.png',
  size: 2048,
  contentType: 'image/png',
  uploader: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  createdAt: '2026-12-04T11:00:00Z',
};

const ATT_TEXT: Attachment = {
  id: '01950000-0000-7000-8000-000000000702',
  taskId: TASK_ID,
  fileName: 'notes.html',
  size: 128,
  contentType: 'text/html',
  uploader: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  createdAt: '2026-12-04T11:01:00Z',
};

const ATT_VIDEO: Attachment = {
  id: '01950000-0000-7000-8000-000000000703',
  taskId: TASK_ID,
  fileName: 'demo.mp4',
  size: 8192,
  contentType: 'application/octet-stream',
  uploader: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  createdAt: '2026-12-04T11:02:00Z',
};

const ATT_PDF: Attachment = {
  id: '01950000-0000-7000-8000-000000000704',
  taskId: TASK_ID,
  fileName: 'manual.pdf',
  size: 4096,
  contentType: 'application/pdf',
  uploader: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  createdAt: '2026-12-04T11:03:00Z',
};

const ATT_DOCX: Attachment = {
  id: '01950000-0000-7000-8000-000000000705',
  taskId: TASK_ID,
  fileName: 'contrato.docx',
  size: 15_360,
  contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  uploader: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  createdAt: '2026-12-04T11:04:00Z',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getPathname(input: RequestInfo | URL): string {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  return new URL(raw, 'http://localhost').pathname;
}

function renderBoardWithDrawer(initialEntries: string[]) {
  const queryClient = createAppQueryClient();
  queryClient.setDefaultOptions({
    queries: {
      ...queryClient.getDefaultOptions().queries,
      retryDelay: 0,
    },
  });

  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: <AppRoutes showDevLogin />,
      },
    ],
    { initialEntries },
  );

  return {
    queryClient,
    router,
    ...render(
      <AppProviders queryClient={queryClient}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  };
}

function setupMocks(
  attachments: Attachment[],
  contentHandler?: (attachmentId: string) => Response | Promise<Response>,
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const pathname = getPathname(input);
    if (pathname === '/api/me') return jsonResponse(USER_ANA);
    if (pathname === '/api/teams') {
      return jsonResponse([
        {
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        },
      ]);
    }
    if (pathname === `/api/teams/${TEAM_ID}`) {
      return jsonResponse({
        id: TEAM_ID,
        name: 'Produto',
        myRole: 'OWNER',
        memberCount: 1,
        createdAt: '2026-12-01T12:00:00Z',
      });
    }
    if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
    if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
    if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
    if (pathname === `/api/boards/${BOARD_ID}/tasks`) return jsonResponse([TASK_SUMMARY]);
    if (pathname === `/api/tasks/${TASK_ID}`) return jsonResponse(TASK_DETAIL);
    if (pathname === `/api/tasks/${TASK_ID}/attachments`) {
      return jsonResponse(attachments);
    }
    if (pathname.endsWith('/time-entries')) {
      return jsonResponse({
        entries: [],
        ownMinutes: 0,
        subtaskMinutes: 0,
        totalMinutes: 0,
      });
    }
    if (
      pathname.endsWith('/subtasks') ||
      pathname.endsWith('/comments') ||
      pathname.endsWith('/hooks') ||
      pathname.endsWith('/history')
    ) {
      return jsonResponse([]);
    }
    const contentMatch = /^\/api\/attachments\/([^/]+)\/content$/.exec(pathname);
    if (contentMatch && contentHandler) {
      return contentHandler(contentMatch[1]!);
    }
    throw new Error(`Unexpected fetch: ${pathname}`);
  });
}

describe('Task attachment cards and AttachmentViewer', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
    pdfMocks.getDocument.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('renders image and icon cards, falls back on image error, and preserves download/remove actions', async () => {
    setupMocks([ATT_IMAGE, ATT_PDF, ATT_VIDEO, ATT_DOCX]);

    renderBoardWithDrawer([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    const imagePreviewBtn = await screen.findByRole('button', {
      name: 'Ver prévia de banner.png',
    });
    const thumbImg = imagePreviewBtn.querySelector('img');
    expect(thumbImg).not.toBeNull();
    expect(thumbImg).toHaveAttribute('loading', 'lazy');
    expect(thumbImg).toHaveAttribute('decoding', 'async');
    expect(thumbImg).toHaveAttribute('alt', '');

    // Image error falls back to icon + extension badge
    fireEvent.error(thumbImg!);
    expect(imagePreviewBtn.querySelector('img')).toBeNull();
    expect(within(imagePreviewBtn).getByText('PNG')).toBeInTheDocument();

    // Non-image cards show extension badges and preserve filename <a download>, download link, and remove button
    const pdfCard = screen
      .getByRole('button', { name: 'Ver prévia de manual.pdf' })
      .closest('li')!;
    expect(within(pdfCard).getByText('PDF')).toBeInTheDocument();
    expect(within(pdfCard).getByRole('link', { name: 'manual.pdf' })).toHaveAttribute(
      'download',
      'manual.pdf',
    );
    expect(
      within(pdfCard).getByRole('link', { name: 'Baixar manual.pdf' }),
    ).toBeInTheDocument();
    expect(
      within(pdfCard).getByRole('button', { name: 'Remover anexo manual.pdf' }),
    ).toBeInTheDocument();

    const videoCard = screen
      .getByRole('button', { name: 'Ver prévia de demo.mp4' })
      .closest('li')!;
    expect(within(videoCard).getByText('MP4')).toBeInTheDocument();
  });

  it('navigates next/prev by button and keyboard, and closes only the viewer on Esc or browser Back while keeping the task drawer open', async () => {
    const user = userEvent.setup();
    setupMocks([ATT_IMAGE, ATT_DOCX], () => new Response('ok', { status: 200 }));

    const { router } = renderBoardWithDrawer([
      `/teams/${TEAM_ID}/boards/${BOARD_ID}`,
      `/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`,
    ]);

    const imageCardButton = await screen.findByRole('button', {
      name: 'Ver prévia de banner.png',
    });
    await user.click(imageCardButton);

    // Viewer opens showing 1 of 2
    expect(await screen.findByText('1 de 2')).toBeInTheDocument();
    const prevBtn = screen.getByRole('button', { name: 'Anexo anterior' });
    const nextBtn = screen.getByRole('button', { name: 'Próximo anexo' });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    // Next by button -> 2 of 2 ('none' shows no-preview message + Download button)
    await user.click(nextBtn);
    expect(await screen.findByText('2 de 2')).toBeInTheDocument();
    expect(screen.getByText('Este tipo de arquivo não tem prévia.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próximo anexo' })).toBeDisabled();

    // Previous by ArrowLeft -> back to 1 of 2
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(await screen.findByText('1 de 2')).toBeInTheDocument();

    // Next by ArrowRight -> 2 of 2
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByText('2 de 2')).toBeInTheDocument();

    // Escape closes ONLY the viewer; task drawer stays open and focus returns to card
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByText('2 de 2')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('Título')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Ver prévia de contrato.docx' }),
    ).toHaveFocus();

    // Reopen and simulate Android/browser Back button via router.navigate(-1)
    await user.click(imageCardButton);
    expect(await screen.findByText('1 de 2')).toBeInTheDocument();

    await act(async () => {
      await router.navigate(-1);
    });

    await waitFor(() => {
      expect(screen.queryByText('1 de 2')).not.toBeInTheDocument();
    });
    // Task drawer is still open!
    expect(screen.getByLabelText('Título')).toBeInTheDocument();
    expect(router.state.location.search).toContain(`task=${TASK_ID}`);
  });

  it('renders UTF-8, windows-1252, and truncated (> 512 KB) text previews safely as plain text', async () => {
    const user = userEvent.setup();
    const textAttachments: Attachment[] = [
      { ...ATT_TEXT, id: 'att-utf8', fileName: 'utf8.html' },
      {
        ...ATT_TEXT,
        id: 'att-win1252',
        fileName: 'legacy.txt',
        contentType: 'text/plain',
      },
      { ...ATT_TEXT, id: 'att-large', fileName: 'big.log', contentType: 'text/plain' },
    ];

    setupMocks(textAttachments, (id) => {
      if (id === 'att-utf8') {
        return new Response('<script>alert(1)</script>\nOlá UTF-8', { status: 200 });
      }
      if (id === 'att-win1252') {
        // "ação" in windows-1252
        return new Response(new Uint8Array([0x61, 0xe7, 0xe3, 0x6f]), { status: 200 });
      }
      // > 512 KB
      const large = new Uint8Array(512 * 1024 + 64);
      large.fill(0x78); // 'x'
      return new Response(large, {
        status: 200,
        headers: { 'Content-Length': String(large.byteLength) },
      });
    });

    renderBoardWithDrawer([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    // UTF-8 (HTML stays plain text inside <pre>)
    await user.click(
      await screen.findByRole('button', { name: 'Ver prévia de utf8.html' }),
    );
    expect(await screen.findByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(screen.getByText(/Olá UTF-8/)).toBeInTheDocument();

    // Next -> windows-1252
    await user.click(screen.getByRole('button', { name: 'Próximo anexo' }));
    expect(await screen.findByText('ação')).toBeInTheDocument();

    // Next -> > 512 KB truncated notice
    await user.click(screen.getByRole('button', { name: 'Próximo anexo' }));
    expect(await screen.findByText(/Exibindo os primeiros 512 KB/)).toBeInTheDocument();
  });

  it('creates an allowlisted Blob object URL for video and revokes it on close', async () => {
    const user = userEvent.setup();
    const createdBlobs: Blob[] = [];
    const revokedUrls: string[] = [];

    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) {
        createdBlobs.push(blob);
      }
      return 'blob:http://localhost/video-1';
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    setupMocks(
      [ATT_VIDEO],
      () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
    );

    renderBoardWithDrawer([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    await user.click(
      await screen.findByRole('button', { name: 'Ver prévia de demo.mp4' }),
    );

    await waitFor(() => {
      const video = document.querySelector('video');
      expect(video).not.toBeNull();
      expect(video).toHaveAttribute('src', 'blob:http://localhost/video-1');
      expect(video).toHaveAttribute('controls');
      expect(video).toHaveAttribute('playsinline');
      expect(video).not.toHaveAttribute('autoplay');
    });

    expect(createdBlobs).toHaveLength(1);
    expect(createdBlobs[0]!.type).toBe('video/mp4');

    // Close viewer -> revokes object URL
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(revokedUrls).toContain('blob:http://localhost/video-1');
    });
  });

  it('shows 404 unavailable message when attachment content returns 404', async () => {
    const user = userEvent.setup();
    setupMocks([ATT_TEXT], () => new Response(null, { status: 404 }));

    renderBoardWithDrawer([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    await user.click(
      await screen.findByRole('button', { name: 'Ver prévia de notes.html' }),
    );

    expect(await screen.findByText('Anexo indisponível.')).toBeInTheDocument();
  });

  it('renders PDF with pdfjs-dist (own worker, no wasm), releases it on close, and handles PasswordException', async () => {
    const user = userEvent.setup();
    const destroyTask = vi.fn().mockResolvedValue(undefined);
    const renderPageMock = vi.fn().mockReturnValue({
      promise: Promise.resolve(),
      cancel: vi.fn(),
    });
    const getPageMock = vi.fn().mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
      }),
      render: renderPageMock,
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as CanvasRenderingContext2D,
    );

    pdfMocks.getDocument.mockReturnValueOnce({
      promise: Promise.resolve({
        numPages: 1,
        getPage: getPageMock,
      }),
      destroy: destroyTask,
    });

    const lockedPdf: Attachment = {
      ...ATT_PDF,
      id: 'att-pdf-locked',
      fileName: 'segredo.pdf',
    };

    setupMocks([ATT_PDF, lockedPdf], () => {
      return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200 });
    });

    renderBoardWithDrawer([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    await user.click(
      await screen.findByRole('button', { name: 'Ver prévia de manual.pdf' }),
    );

    await waitFor(() => {
      expect(pdfMocks.getDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          useWasm: false,
        }),
      );
      expect(screen.getByLabelText('Página 1')).toBeInTheDocument();
    });

    // Switch to password-protected PDF -> previous doc is destroyed and password error + download shown
    const passwordErr = new Error('Password required');
    passwordErr.name = 'PasswordException';
    pdfMocks.getDocument.mockImplementationOnce(() => ({
      // Created on call, so the rejection always has a handler.
      promise: Promise.reject(passwordErr),
      destroy: vi.fn().mockResolvedValue(undefined),
    }));

    await user.click(screen.getByRole('button', { name: 'Próximo anexo' }));

    await waitFor(() => {
      expect(destroyTask).toHaveBeenCalled();
      expect(pdfMocks.destroyWorker).toHaveBeenCalled();
      expect(pdfMocks.terminatePort).toHaveBeenCalled();
      expect(screen.getByText(/PDF protegido por senha/)).toBeInTheDocument();
    });
  });

  it('closes viewer cleanly without error when the open attachment is removed remotely', async () => {
    const user = userEvent.setup();
    setupMocks([ATT_DOCX]);

    const { queryClient } = renderBoardWithDrawer([
      `/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`,
    ]);

    await user.click(
      await screen.findByRole('button', { name: 'Ver prévia de contrato.docx' }),
    );
    expect(
      await screen.findByText('Este tipo de arquivo não tem prévia.'),
    ).toBeInTheDocument();

    // Simulate real-time removal of the attachment
    act(() => {
      queryClient.setQueryData(taskAttachmentsQueryKey(TASK_ID), []);
    });

    await waitFor(() => {
      expect(
        screen.queryByText('Este tipo de arquivo não tem prévia.'),
      ).not.toBeInTheDocument();
    });
    // Task drawer remains open and functional
    expect(screen.getByLabelText('Título')).toBeInTheDocument();
  });
});
