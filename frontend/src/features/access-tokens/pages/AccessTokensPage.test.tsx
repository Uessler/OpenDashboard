import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/locales/i18n';
import type { AccessToken, CreatedAccessToken } from '../api/accessTokensApi';
import { AccessTokensPage } from './AccessTokensPage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/settings/access-tokens']}>
          <main>
            <AccessTokensPage />
          </main>
        </MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );

  return { ...view, queryClient };
}

describe('AccessTokensPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf-token; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists active tokens with prefix and never-used text, and shows MCP snippets', async () => {
    const tokens: AccessToken[] = [
      {
        id: '0195a000-0000-7000-8000-000000000001',
        name: 'Claude Code',
        prefix: 'odp_a1B2c3',
        createdAt: '2026-12-01T12:00:00Z',
        lastUsedAt: null,
        expiresAt: '2027-03-01T12:00:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(tokens));

    renderPage();

    const row = await screen.findByRole('row', { name: /Claude Code/i });
    expect(within(row).getByText('odp_a1B2c3')).toBeInTheDocument();
    expect(within(row).getByText('nunca')).toBeInTheDocument();
    expect(
      within(row).getByRole('button', { name: 'Revogar, Claude Code' }),
    ).toBeInTheDocument();

    const main = screen.getByRole('main');
    expect(main).toHaveTextContent(`${window.location.origin}/mcp`);
  });

  it('shows empty state when user has no active tokens', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse([]));

    renderPage();

    expect(
      await screen.findByText('Você ainda não criou nenhum token pessoal.'),
    ).toBeInTheDocument();
  });

  it('shows error state with retry button when loading fails', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          { status: 500, code: 'internal.error', title: 'Internal Error' },
          500,
        ),
      )
      .mockResolvedValueOnce(jsonResponse([]));

    const user = userEvent.setup();
    renderPage();

    const retryButton = await screen.findByRole('button', { name: 'Tentar novamente' });
    await user.click(retryButton);

    expect(
      await screen.findByText('Você ainda não criou nenhum token pessoal.'),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('creates a token, focuses the readonly field, fills snippets, and keeps secret out of MutationCache', async () => {
    const created: CreatedAccessToken = {
      id: '0195a000-0000-7000-8000-000000000002',
      name: 'Cursor Work',
      prefix: 'odp_XyZ987',
      createdAt: '2026-12-08T15:00:00Z',
      lastUsedAt: null,
      expiresAt: '2027-03-08T15:00:00Z',
      token: 'odp_XyZ987secretFullTokenValue1234567890',
    };

    const currentTokens: AccessToken[] = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const request = input instanceof Request ? input : new Request(String(input));
      if (request.method === 'POST') {
        const body = (await request.json()) as {
          name: string;
          expiresInDays: number | null;
        };
        expect(body).toEqual({ name: 'Cursor Work', expiresInDays: 90 });
        currentTokens.unshift({
          id: created.id,
          name: created.name,
          prefix: created.prefix,
          createdAt: created.createdAt,
          lastUsedAt: created.lastUsedAt,
          expiresAt: created.expiresAt,
        });
        return jsonResponse(created, 201);
      }
      return jsonResponse([...currentTokens]);
    });

    const user = userEvent.setup();
    const { queryClient } = renderPage();

    await screen.findByText('Você ainda não criou nenhum token pessoal.');

    const nameInput = screen.getByLabelText('Nome');
    await user.type(nameInput, 'Cursor Work');
    await user.click(screen.getByRole('button', { name: 'Criar token' }));

    expect(await screen.findByText(/não será mostrado de novo/i)).toBeInTheDocument();

    const tokenField = screen.getByLabelText('Token pessoal') as HTMLInputElement;
    expect(tokenField).toHaveAttribute('readonly');
    expect(tokenField.value).toBe(created.token);
    expect(tokenField).toHaveFocus();

    const main = screen.getByRole('main');
    expect(main).toHaveTextContent(
      `claude mcp add --transport http opendashboard ${window.location.origin}/mcp --header "Authorization: Bearer ${created.token}"`,
    );

    const row = await screen.findByRole('row', { name: /Cursor Work/i });
    expect(within(row).getByText('odp_XyZ987')).toBeInTheDocument();
    expect(within(row).getByText('nunca')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();

    await waitFor(() => {
      const cached = queryClient
        .getMutationCache()
        .getAll()
        .map((mutation) => mutation.state.data);
      expect(JSON.stringify(cached)).not.toContain(created.token);
    });
  });

  it('revokes a token after confirming in alertdialog and focuses the section heading', async () => {
    let tokens: AccessToken[] = [
      {
        id: '0195a000-0000-7000-8000-000000000003',
        name: 'Old CLI',
        prefix: 'odp_111222',
        createdAt: '2026-12-01T12:00:00Z',
        lastUsedAt: null,
        expiresAt: null,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const request = input instanceof Request ? input : new Request(String(input));
      if (request.method === 'DELETE') {
        expect(request.url).toContain(
          '/api/me/access-tokens/0195a000-0000-7000-8000-000000000003',
        );
        tokens = [];
        return new Response(null, { status: 204 });
      }
      return jsonResponse(tokens);
    });

    const user = userEvent.setup();
    renderPage();

    const row = await screen.findByRole('row', { name: /Old CLI/i });
    await user.click(within(row).getByRole('button', { name: 'Revogar, Old CLI' }));

    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Revogar' }));

    expect(
      await screen.findByText('Você ainda não criou nenhum token pessoal.'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Tokens ativos' })).toHaveFocus();
    });
  });

  it('returns focus to the revoke button when canceling the revoke dialog', async () => {
    const tokens: AccessToken[] = [
      {
        id: '0195a000-0000-7000-8000-000000000004',
        name: 'Keep Me',
        prefix: 'odp_333444',
        createdAt: '2026-12-01T12:00:00Z',
        lastUsedAt: null,
        expiresAt: null,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(tokens));

    const user = userEvent.setup();
    renderPage();

    const row = await screen.findByRole('row', { name: /Keep Me/i });
    const revokeButton = within(row).getByRole('button', { name: 'Revogar, Keep Me' });
    await user.click(revokeButton);

    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(revokeButton).toHaveFocus();
  });
});
