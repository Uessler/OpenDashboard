import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/locales/i18n';
import { CSRF_HEADER_NAME } from '@/shared/api/csrf';
import { createAppQueryClient } from '@/shared/api/queryClient';
import { AppProviders } from './providers';
import { AppRoutes } from './router';

const MOCK_USER = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'grace@opendashboard.dev',
  name: 'Grace Hopper',
  avatarUrl: null,
  locale: 'pt-BR',
};

function renderApp(initialEntries: string[] = ['/'], showDevLogin = true) {
  const queryClient = createAppQueryClient();
  queryClient.setDefaultOptions({
    queries: {
      ...queryClient.getDefaultOptions().queries,
      retryDelay: 0,
    },
  });
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes showDevLogin={showDevLogin} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function getRequestInfo(input: RequestInfo | URL, init?: RequestInit) {
  const url = typeof input === 'string' ? input : input.toString();
  if (input instanceof Request) {
    return {
      url: input.url,
      method: input.method,
      headers: input.headers,
      request: input,
    };
  }
  return {
    url,
    method: init?.method ?? 'GET',
    headers: new Headers(init?.headers),
    request: null,
  };
}

describe('OpenDashboard auth and shell flows', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users from / to /login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({ code: 'auth.unauthorized', status: 401, title: 'Unauthorized' }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
    });

    renderApp(['/']);

    expect(
      await screen.findByRole('heading', { name: 'Entrar no OpenDashboard' }),
    ).toBeInTheDocument();

    const googleLink = screen.getByRole('link', { name: 'Entrar com Google' });
    expect(googleLink).toHaveAttribute('href', '/oauth2/authorization/google');
  });

  it('shows retryable error state instead of redirecting on 500 from /api/me', async () => {
    const user = userEvent.setup();
    let failCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url } = getRequestInfo(input, init);
      if (url.endsWith('/api/teams')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (failCount < 2) {
        failCount += 1;
        return new Response(
          JSON.stringify({ code: 'internal', status: 500, title: 'Internal Error' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/problem+json' },
          },
        );
      }
      return new Response(JSON.stringify(MOCK_USER), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    renderApp(['/']);

    expect(
      await screen.findByRole('heading', {
        name: 'Não foi possível carregar sua sessão',
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(
      await screen.findByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();
  });

  it('redirects authenticated users away from /login to /teams/new when they have no teams', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url } = getRequestInfo(input, init);
      if (url.endsWith('/api/me')) {
        return new Response(JSON.stringify(MOCK_USER), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/teams')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    renderApp(['/login']);

    expect(
      await screen.findByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();
  });

  it('hides the dev-login form when showDevLogin is false', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 'auth.unauthorized', status: 401 }), {
        status: 401,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    renderApp(['/login'], false);

    expect(
      await screen.findByRole('link', { name: 'Entrar com Google' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Entrar em modo dev' })).toBeNull();
  });

  it('handles dev-login CSRF rotation and immediate logout smoothly', async () => {
    const user = userEvent.setup();
    let authenticated = false;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const { url, method, headers, request } = getRequestInfo(input, init);

        if (url.endsWith('/api/me') && method === 'GET') {
          if (!authenticated) {
            document.cookie = 'XSRF-TOKEN=pre-login-csrf; path=/';
            return new Response(
              JSON.stringify({ code: 'auth.unauthorized', status: 401 }),
              {
                status: 401,
                headers: { 'Content-Type': 'application/problem+json' },
              },
            );
          }
          document.cookie = 'XSRF-TOKEN=post-login-csrf; path=/';
          return new Response(JSON.stringify(MOCK_USER), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url.endsWith('/api/teams') && method === 'GET') {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url.endsWith('/api/dev/login') && method === 'POST') {
          expect(headers.get(CSRF_HEADER_NAME)).toBe('pre-login-csrf');
          const payload = (await request?.json()) as { email: string; name: string };
          expect(payload).toEqual({
            email: 'grace@opendashboard.dev',
            name: 'Grace Hopper',
          });
          authenticated = true;
          document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
          return new Response(JSON.stringify(MOCK_USER), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url.endsWith('/logout') && method === 'POST') {
          expect(headers.get(CSRF_HEADER_NAME)).toBe('post-login-csrf');
          authenticated = false;
          return new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${method} ${url}`);
      });

    renderApp(['/login'], true);

    await user.type(await screen.findByLabelText('E-mail'), 'grace@opendashboard.dev');
    await user.type(screen.getByLabelText('Nome'), 'Grace Hopper');
    await user.click(screen.getByRole('button', { name: 'Entrar em modo dev' }));

    expect(
      await screen.findByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Grace Hopper, conta' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sair' }));

    expect(
      await screen.findByRole('heading', { name: 'Entrar no OpenDashboard' }),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('shows translated ApiProblem error when dev-login fails validation', async () => {
    const user = userEvent.setup();
    document.cookie = 'XSRF-TOKEN=dev-csrf-token; path=/';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url.endsWith('/api/me')) {
        return new Response(JSON.stringify({ code: 'auth.unauthorized', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/dev/login') && method === 'POST') {
        return new Response(
          JSON.stringify({
            code: 'validation.failed',
            status: 400,
            title: 'Bad Request',
            errors: [{ field: 'email', code: 'Email', message: 'invalid email' }],
          }),
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/login'], true);

    await user.type(await screen.findByLabelText('E-mail'), 'grace@bad');
    await user.type(screen.getByLabelText('Nome'), 'Grace');
    await user.click(screen.getByRole('button', { name: 'Entrar em modo dev' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Alguns dados informados são inválidos. Revise os campos e tente novamente.',
    );
    expect(screen.getByText('Informe um endereço de e-mail válido.')).toBeInTheDocument();
  });

  it('persists language change via PATCH /api/me and surfaces error on logout failure', async () => {
    const user = userEvent.setup();
    document.cookie = 'XSRF-TOKEN=session-csrf; path=/';
    let localePatched: string | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method, headers, request } = getRequestInfo(input, init);
      if (url.endsWith('/api/me') && method === 'GET') {
        return new Response(JSON.stringify(MOCK_USER), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/me') && method === 'PATCH') {
        expect(headers.get(CSRF_HEADER_NAME)).toBe('session-csrf');
        const body = (await request?.json()) as { locale: string };
        localePatched = body.locale;
        return new Response(JSON.stringify({ ...MOCK_USER, locale: body.locale }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/teams') && method === 'GET') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/logout') && method === 'POST') {
        return new Response(
          JSON.stringify({ code: 'internal', status: 500, title: 'Server Error' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/problem+json' },
          },
        );
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/']);

    expect(
      await screen.findByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();

    // Switch language to English -> persists via PATCH /api/me
    await user.click(screen.getByRole('button', { name: 'PT, idioma' }));
    await user.click(await screen.findByRole('menuitem', { name: 'English' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Hello, Grace Hopper' }),
      ).toBeInTheDocument();
      expect(localePatched).toBe('en');
    });

    // Open user menu and trigger failing logout
    await user.click(screen.getByRole('button', { name: 'Grace Hopper, account' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Internal server error. Please try again shortly.',
    );
  });

  it('applies user.locale from backend on session load without triggering PATCH /api/me', async () => {
    const patchSpy = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url.endsWith('/api/me') && method === 'GET') {
        return new Response(JSON.stringify({ ...MOCK_USER, locale: 'en' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/me') && method === 'PATCH') {
        patchSpy();
        return new Response(JSON.stringify({ ...MOCK_USER, locale: 'en' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/teams') && method === 'GET') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/']);

    expect(
      await screen.findByRole('heading', { name: 'Hello, Grace Hopper' }),
    ).toBeInTheDocument();
    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('reverts language and shows alert when PATCH /api/me fails', async () => {
    const user = userEvent.setup();
    document.cookie = 'XSRF-TOKEN=session-csrf; path=/';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url.endsWith('/api/me') && method === 'GET') {
        return new Response(JSON.stringify(MOCK_USER), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/me') && method === 'PATCH') {
        return new Response(
          JSON.stringify({ code: 'internal.error', status: 500, title: 'Server Error' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/problem+json' },
          },
        );
      }
      if (url.endsWith('/api/teams') && method === 'GET') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/']);

    expect(
      await screen.findByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'PT, idioma' }));
    await user.click(await screen.findByRole('menuitem', { name: 'English' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Erro interno no servidor. Tente novamente em instantes.',
    );
    expect(
      screen.getByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();
  });

  it('renders a translated 404 page with a link to home for unknown routes', async () => {
    const user = userEvent.setup();
    renderApp(['/this/route/does-not-exist']);

    expect(
      await screen.findByRole('heading', { name: 'Página não encontrada' }),
    ).toBeInTheDocument();
    const homeLink = screen.getByRole('link', { name: 'Voltar para o início' });
    expect(homeLink).toHaveAttribute('href', '/');

    // Language switch translates 404 page dynamically
    await user.click(screen.getByRole('button', { name: 'PT, idioma' }));
    await user.click(await screen.findByRole('menuitem', { name: 'English' }));

    expect(
      await screen.findByRole('heading', { name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('provides skip-to-content link, landmarks, and accessible mobile navigation drawer', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url } = getRequestInfo(input, init);
      if (url.endsWith('/api/me')) {
        return new Response(JSON.stringify(MOCK_USER), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/teams')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    renderApp(['/teams/new']);

    expect(
      await screen.findByRole('heading', { name: 'Olá, Grace Hopper' }),
    ).toBeInTheDocument();

    const skipLink = screen.getByRole('link', { name: 'Pular para o conteúdo' });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(screen.getByRole('banner')).toBeInTheDocument();

    // Open mobile navigation drawer -> dialog with Escape support
    await user.click(screen.getByRole('button', { name: 'Abrir menu de navegação' }));
    expect(screen.getByRole('dialog', { name: 'Menu de navegação' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'Menu de navegação' }),
    ).not.toBeInTheDocument();
  });
});
