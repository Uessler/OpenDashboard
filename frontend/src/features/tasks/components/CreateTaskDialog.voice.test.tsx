import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import type { Status } from '@/features/boards/api/boardsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type {
  SpeechRecognitionConstructor,
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionInstance,
  SpeechRecognitionResultListLike,
} from '../lib/speechText';
import { CreateTaskDialog } from './CreateTaskDialog';

function makeResultList(
  entries: Array<{ transcript: string; isFinal: boolean }>,
): SpeechRecognitionResultListLike {
  const list: Record<
    number,
    { isFinal: boolean; length: number; 0: { transcript: string } }
  > = {};
  entries.forEach((entry, index) => {
    list[index] = {
      isFinal: entry.isFinal,
      length: 1,
      0: { transcript: entry.transcript },
    };
  });
  return Object.assign(list, { length: entries.length });
}

class FakeSpeechRecognition implements SpeechRecognitionInstance {
  static instances: FakeSpeechRecognition[] = [];

  lang = '';
  interimResults = false;
  maxAlternatives = 0;
  continuous = false;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;
  onend: (() => void) | null = null;

  started = false;
  stopped = false;
  aborted = false;

  constructor() {
    FakeSpeechRecognition.instances.push(this);
  }

  start() {
    if (this.started) {
      throw new DOMException('Already started', 'InvalidStateError');
    }
    this.started = true;
  }

  stop() {
    this.stopped = true;
  }

  abort() {
    this.aborted = true;
  }

  emitResults(entries: Array<{ transcript: string; isFinal: boolean }>) {
    this.onresult?.({ results: makeResultList(entries) });
  }

  emitError(error: string) {
    this.onerror?.({ error });
  }

  emitEnd() {
    this.onend?.();
  }
}

const BOARD_ID = '01950000-0000-7000-8000-000000000301';
const TEAM_ID = '01950000-0000-7000-8000-000000000101';

const STATUSES: Status[] = [
  {
    id: '01950000-0000-7000-8000-000000000401',
    name: 'A fazer',
    category: 'TODO',
    countsAsDelivery: true,
    position: 'a0',
    version: 0,
  },
];

function installSpeechRecognition(ctor: SpeechRecognitionConstructor | undefined) {
  const win = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  if (ctor) {
    win.SpeechRecognition = ctor;
    delete win.webkitSpeechRecognition;
  } else {
    delete win.SpeechRecognition;
    delete win.webkitSpeechRecognition;
  }
}

function renderDialog(onOpenChange = vi.fn()) {
  const queryClient = createAppQueryClient();
  const view = render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter>
        <CreateTaskDialog
          open
          onOpenChange={onOpenChange}
          boardId={BOARD_ID}
          teamId={TEAM_ID}
          statuses={STATUSES}
          labels={[]}
          members={[]}
        />
      </MemoryRouter>
    </AppProviders>,
  );
  return { ...view, onOpenChange };
}

describe('CreateTaskDialog voice mode', () => {
  beforeEach(async () => {
    FakeSpeechRecognition.instances = [];
    installSpeechRecognition(FakeSpeechRecognition);
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=voice-csrf; path=/';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: '01950000-0000-7000-8000-000000000001',
          email: 'ada@opendashboard.dev',
          name: 'Ada',
          avatarUrl: null,
          locale: 'pt-BR',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  });

  afterEach(() => {
    installSpeechRecognition(undefined);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('hides the voice button when SpeechRecognition is unavailable', () => {
    installSpeechRecognition(undefined);
    renderDialog();

    expect(
      screen.queryByRole('button', { name: 'Criar por voz' }),
    ).not.toBeInTheDocument();
  });

  it('dictates title and description, continues existing text on re-record, deduplicates Android accumulated results, and submits POST', async () => {
    const user = userEvent.setup();
    const postedBodies: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const request = input instanceof Request ? input : new Request(String(input));
      const pathname = new URL(request.url).pathname;
      if (pathname === '/api/me') {
        return new Response(
          JSON.stringify({
            id: '01950000-0000-7000-8000-000000000001',
            email: 'ada@opendashboard.dev',
            name: 'Ada',
            avatarUrl: null,
            locale: 'pt-BR',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && request.method === 'POST') {
        const body = (await request.json()) as Record<string, unknown>;
        postedBodies.push(body);
        return new Response(
          JSON.stringify({
            id: '01950000-0000-7000-8000-000000000901',
            boardId: BOARD_ID,
            number: 1,
            title: body.title,
            description: body.description ?? null,
            statusId: STATUSES[0]!.id,
            position: 'a0',
            priority: 'MEDIUM',
            assignee: null,
            dueDate: null,
            labels: [],
            parentId: null,
            parentNumber: null,
            parent: null,
            subtaskCount: 0,
            subtaskDoneCount: 0,
            commentCount: 0,
            attachmentCount: 0,
            creatorId: '01950000-0000-7000-8000-000000000001',
            creator: {
              id: '01950000-0000-7000-8000-000000000001',
              name: 'Ada',
              avatarUrl: null,
            },
            createdAt: '2026-12-10T10:00:00Z',
            updatedAt: '2026-12-10T10:00:00Z',
            version: 0,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();

    // Dictate title with Android accumulated results
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));
    const rec1 = FakeSpeechRecognition.instances[0]!;
    expect(rec1.lang).toBe('pt-BR');
    expect(rec1.interimResults).toBe(true);
    expect(rec1.maxAlternatives).toBe(1);
    expect(rec1.continuous).toBe(false);

    act(() => {
      rec1.emitResults([
        { transcript: 'trocar', isFinal: true },
        { transcript: 'trocar o', isFinal: true },
        { transcript: 'trocar o banner', isFinal: true },
      ]);
    });

    const stopOverlay = screen.getByRole('button', {
      name: /toque em qualquer lugar para terminar/i,
    });
    expect(stopOverlay).toHaveFocus();
    await user.click(stopOverlay);
    expect(rec1.stopped).toBe(true);
    expect(screen.getAllByText('Transcrevendo…').length).toBeGreaterThan(0);

    // Final result arrives AFTER stop()
    act(() => {
      rec1.emitResults([
        { transcript: 'trocar o banner', isFinal: true },
        { transcript: 'trocar o banner principal', isFinal: true },
      ]);
      rec1.emitEnd();
    });

    expect(screen.getByText('Trocar o banner principal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Gravar título/ })).toHaveFocus();

    // Record title again -> continues text separated by space
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));
    const rec2 = FakeSpeechRecognition.instances[1]!;
    act(() => {
      rec2.emitResults([{ transcript: 'na home', isFinal: true }]);
    });
    await user.click(
      screen.getByRole('button', { name: /toque em qualquer lugar para terminar/i }),
    );
    act(() => {
      rec2.emitEnd();
    });

    expect(screen.getByText('Trocar o banner principal na home')).toBeInTheDocument();

    // Dictate description
    await user.click(screen.getByRole('button', { name: /^Gravar descrição/ }));
    const rec3 = FakeSpeechRecognition.instances[2]!;
    act(() => {
      rec3.emitResults([{ transcript: 'usar contraste AA no texto', isFinal: true }]);
    });
    await user.click(
      screen.getByRole('button', { name: /toque em qualquer lugar para terminar/i }),
    );
    act(() => {
      rec3.emitEnd();
    });

    expect(screen.getByText('Usar contraste AA no texto')).toBeInTheDocument();

    // Save -> sends POST with dictated title and description and closes dialog
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(postedBodies).toHaveLength(1);
      expect(postedBodies[0]).toMatchObject({
        title: 'Trocar o banner principal na home',
        description: 'Usar contraste AA no texto',
        statusId: STATUSES[0]!.id,
        priority: 'MEDIUM',
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('restarts automatically after a pause with speech and stops cleanly after silence', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const first = FakeSpeechRecognition.instances[0]!;
    act(() => {
      first.emitResults([{ transcript: 'primeira parte', isFinal: true }]);
      // Chrome ends session on pause without user pressing stop
      first.emitEnd();
    });

    // A second instance starts automatically
    expect(FakeSpeechRecognition.instances).toHaveLength(2);
    const second = FakeSpeechRecognition.instances[1]!;
    expect(second.started).toBe(true);

    act(() => {
      second.emitResults([{ transcript: 'segunda parte', isFinal: true }]);
      second.emitEnd();
    });

    // Third instance starts, then ends with NO speech -> finishes and commits full text
    expect(FakeSpeechRecognition.instances).toHaveLength(3);
    const third = FakeSpeechRecognition.instances[2]!;
    act(() => {
      third.emitEnd();
    });

    expect(FakeSpeechRecognition.instances).toHaveLength(3);
    expect(screen.getByText('Primeira parte segunda parte')).toBeInTheDocument();
  });

  it('shows permission error on not-allowed and does not restart', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const rec = FakeSpeechRecognition.instances[0]!;
    act(() => {
      rec.emitError('not-allowed');
      rec.emitEnd();
    });

    expect(FakeSpeechRecognition.instances).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'O microfone está bloqueado. Libere nas permissões do site no navegador.',
    );
  });

  it('keeps what was already heard when the connection fails mid-dictation', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const first = FakeSpeechRecognition.instances[0]!;
    act(() => {
      first.emitResults([{ transcript: 'trocar o banner', isFinal: true }]);
      first.emitEnd();
    });
    const second = FakeSpeechRecognition.instances[1]!;
    act(() => {
      second.emitResults([{ transcript: 'do site', isFinal: false }]);
      second.emitError('network');
    });

    expect(FakeSpeechRecognition.instances).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent('internet');
    expect(screen.getByText('Trocar o banner do site')).toBeInTheDocument();
  });

  it('finishes the keyboard edit on Enter without creating the task', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: 'Editar título com teclado' }));
    expect(
      screen.queryByRole('button', { name: /^Gravar descrição/ }),
    ).not.toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Título' }), 'Corrigido{Enter}');

    expect(screen.getByRole('button', { name: /^Gravar descrição/ })).toBeInTheDocument();
    expect(screen.getByText('Corrigido')).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('returns to the normal form with captured text when clicking X in voice mode', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));
    const rec = FakeSpeechRecognition.instances[0]!;
    act(() => {
      rec.emitResults([{ transcript: 'tarefa falada', isFinal: true }]);
    });
    await user.click(
      screen.getByRole('button', { name: /toque em qualquer lugar para terminar/i }),
    );
    act(() => {
      rec.emitEnd();
    });

    await user.click(screen.getByRole('button', { name: 'Voltar ao formulário' }));

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe(
      'Tarefa falada',
    );
  });

  it('stops recording on Escape without closing the dialog', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const rec = FakeSpeechRecognition.instances[0]!;
    act(() => {
      rec.emitResults([{ transcript: 'parou com escape', isFinal: true }]);
    });

    await user.keyboard('{Escape}');

    expect(rec.stopped).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    act(() => {
      rec.emitEnd();
    });

    expect(screen.getByText('Parou com escape')).toBeInTheDocument();
  });

  it('moves title overflow above 200 characters to the start of description with a notice', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const longSentence = `${'palavra '.repeat(27)}restante que vai para descricao`;
    const rec = FakeSpeechRecognition.instances[0]!;
    act(() => {
      rec.emitResults([{ transcript: longSentence, isFinal: true }]);
    });
    await user.click(
      screen.getByRole('button', { name: /toque em qualquer lugar para terminar/i }),
    );
    act(() => {
      rec.emitEnd();
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'O título passou de 200 caracteres; o restante foi movido para o início da descrição.',
    );
    expect(screen.getByText(/restante que vai para descricao/i)).toBeInTheDocument();
  });

  it('aborts active speech recognition when unmounting', async () => {
    const user = userEvent.setup();
    const { unmount } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const rec = FakeSpeechRecognition.instances[0]!;
    expect(rec.aborted).toBe(false);

    unmount();
    expect(rec.aborted).toBe(true);
  });

  it('aborts and preserves captured text when page becomes hidden', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Criar por voz' }));
    await user.click(screen.getByRole('button', { name: /^Gravar título/ }));

    const rec = FakeSpeechRecognition.instances[0]!;
    act(() => {
      rec.emitResults([{ transcript: 'texto antes de minimizar', isFinal: false }]);
    });

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(rec.aborted).toBe(true);
    expect(screen.getByText('Texto antes de minimizar')).toBeInTheDocument();
  });
});
