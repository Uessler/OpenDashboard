import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type { Invitation, Team } from './api/teamsApi';
import { getLastTeamId, setLastTeamId } from './lib/lastTeamStorage';

const OWNER_USER = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ada@opendashboard.dev',
  name: 'Ada Lovelace',
  avatarUrl: null,
  locale: 'pt-BR',
};

const MEMBER_USER = {
  id: '01950000-0000-7000-8000-000000000002',
  email: 'bob@opendashboard.dev',
  name: 'Bob Martin',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ALPHA = {
  id: '01950000-0000-7000-8000-000000000101',
  name: 'Produto',
  myRole: 'OWNER' as const,
  memberCount: 2,
  createdAt: '2026-12-01T12:00:00Z',
};

const TEAM_BETA = {
  id: '01950000-0000-7000-8000-000000000102',
  name: 'Engenharia',
  myRole: 'MEMBER' as const,
  memberCount: 4,
  createdAt: '2026-12-02T12:00:00Z',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
    },
  });
}

function getRequestInfo(input: RequestInfo | URL, init?: RequestInit) {
  if (input instanceof Request) {
    return {
      url: new URL(input.url).pathname,
      method: input.method,
      request: input,
    };
  }
  return {
    url: new URL(input.toString(), 'http://localhost:5173').pathname,
    method: init?.method ?? 'GET',
    request: null,
  };
}

function renderApp(initialEntries: string[] = ['/']) {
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
        <AppRoutes showDevLogin />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('Phase 1: teams, members, and invitations', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects / to last active team and allows switching teams and creating a new team', async () => {
    const user = userEvent.setup();
    setLastTeamId(TEAM_BETA.id);

    const teams: Team[] = [TEAM_ALPHA, TEAM_BETA];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method, request } = getRequestInfo(input, init);
      if (url === '/api/me' && method === 'GET') {
        return jsonResponse(OWNER_USER);
      }
      if (url === '/api/teams' && method === 'GET') {
        return jsonResponse(teams);
      }
      if (url === '/api/teams' && method === 'POST') {
        const body = (await request?.json()) as { name: string };
        const created = {
          id: '01950000-0000-7000-8000-000000000103',
          name: body.name,
          myRole: 'OWNER' as const,
          memberCount: 1,
          createdAt: '2026-12-03T12:00:00Z',
        };
        teams.push(created);
        return jsonResponse(created, 201);
      }
      if (url.endsWith('/boards') && method === 'GET') {
        return jsonResponse([]);
      }
      if (url.endsWith('/members') && method === 'GET') {
        return jsonResponse([]);
      }
      if (url.endsWith('/home') && method === 'GET') {
        return jsonResponse({
          myTasks: { count: 0, tasks: [] },
          boards: [],
          activity: [],
        });
      }
      if (url.endsWith('/reports/progress') && method === 'GET') {
        return jsonResponse({
          from: '2026-12-07',
          to: '2026-12-10',
          scope: 'TEAM',
          attention: {
            staleDays: 7,
            taskCount: 0,
            stale: { count: 0, tasks: [] },
            overdue: { count: 0, tasks: [] },
            unassigned: { count: 0, tasks: [] },
          },
          deliveries: { created: 0, delivered: 0, reopened: 0, openNow: 0, weeks: [] },
          cycle: { measuredCount: 0, medianHours: null, p85Hours: null, statuses: [] },
          workload: [],
        });
      }
      if (url.startsWith('/api/teams/') && method === 'GET') {
        const id = url.split('/')[3];
        const found = teams.find((t) => t.id === id);
        return found
          ? jsonResponse(found)
          : jsonResponse({ code: 'team.not_found', status: 404 }, 404);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/']);

    // Redirected to lastTeamId (Engenharia)
    expect(await screen.findByRole('heading', { name: 'Olá, Ada' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Engenharia, trocar de equipe' }),
    ).toBeInTheDocument();

    // Switch to Produto via sidebar switcher
    await user.click(
      screen.getByRole('button', { name: 'Engenharia, trocar de equipe' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Produto' }));

    expect(
      await screen.findByRole('button', { name: 'Produto, trocar de equipe' }),
    ).toBeInTheDocument();
    expect(getLastTeamId()).toBe(TEAM_ALPHA.id);

    // Open switcher and go to New team
    await user.click(screen.getByRole('button', { name: 'Produto, trocar de equipe' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Nova equipe' }));

    expect(
      await screen.findByRole('heading', { name: 'Criar nova equipe' }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('Nome da equipe'), 'Design');
    await user.click(screen.getByRole('button', { name: 'Criar equipe' }));

    expect(
      await screen.findByRole('button', { name: 'Design, trocar de equipe' }),
    ).toBeInTheDocument();
    expect(getLastTeamId()).toBe('01950000-0000-7000-8000-000000000103');
  });

  it('lets OWNER invite, revoke invitations, remove members, and displays team.last_owner error', async () => {
    const user = userEvent.setup();
    let members = [
      {
        userId: OWNER_USER.id,
        name: OWNER_USER.name,
        email: OWNER_USER.email,
        avatarUrl: null,
        role: 'OWNER' as const,
        joinedAt: '2026-12-01T12:00:00Z',
      },
      {
        userId: MEMBER_USER.id,
        name: MEMBER_USER.name,
        email: MEMBER_USER.email,
        avatarUrl: null,
        role: 'MEMBER' as const,
        joinedAt: '2026-12-02T12:00:00Z',
      },
    ];
    let invitations: Invitation[] = [
      {
        id: '01950000-0000-7000-8000-000000000201',
        email: 'carol@opendashboard.dev',
        role: 'ADMIN',
        status: 'PENDING',
        expiresAt: '2026-12-10T12:00:00Z',
        invitedBy: OWNER_USER.id,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method, request } = getRequestInfo(input, init);
      if (url === '/api/me') return jsonResponse(OWNER_USER);
      if (url === '/api/teams') return jsonResponse([TEAM_ALPHA]);
      if (url === `/api/teams/${TEAM_ALPHA.id}`) return jsonResponse(TEAM_ALPHA);
      if (url === `/api/teams/${TEAM_ALPHA.id}/boards` && method === 'GET') {
        return jsonResponse([]);
      }
      if (url === `/api/teams/${TEAM_ALPHA.id}/members` && method === 'GET') {
        return jsonResponse(members);
      }
      if (url === `/api/teams/${TEAM_ALPHA.id}/invitations` && method === 'GET') {
        return jsonResponse(invitations);
      }
      if (url === `/api/teams/${TEAM_ALPHA.id}/invitations` && method === 'POST') {
        const body = (await request?.json()) as { email: string; role: 'MEMBER' };
        if (body.email === MEMBER_USER.email) {
          return jsonResponse({ code: 'team.already_member', status: 409 }, 409);
        }
        const created = {
          id: '01950000-0000-7000-8000-000000000202',
          email: body.email,
          role: body.role,
          status: 'PENDING' as const,
          expiresAt: '2026-12-10T12:00:00Z',
          invitedBy: OWNER_USER.id,
        };
        invitations = [...invitations, created];
        return jsonResponse(created, 201);
      }
      if (
        url === `/api/teams/${TEAM_ALPHA.id}/invitations/${invitations[0]?.id}` &&
        method === 'DELETE'
      ) {
        invitations = invitations.slice(1);
        return new Response(null, { status: 204 });
      }
      if (
        url === `/api/teams/${TEAM_ALPHA.id}/members/${OWNER_USER.id}` &&
        method === 'DELETE'
      ) {
        return jsonResponse({ code: 'team.last_owner', status: 409 }, 409);
      }
      if (
        url === `/api/teams/${TEAM_ALPHA.id}/members/${MEMBER_USER.id}` &&
        method === 'DELETE'
      ) {
        members = members.filter((m) => m.userId !== MEMBER_USER.id);
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp([`/teams/${TEAM_ALPHA.id}/members`]);

    expect(await screen.findByText('Bob Martin')).toBeInTheDocument();
    expect(screen.getByText('carol@opendashboard.dev')).toBeInTheDocument();

    // Inviting existing member shows translated team.already_member error
    await user.type(screen.getByLabelText('E-mail'), MEMBER_USER.email);
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Esta pessoa já faz parte da equipe.',
    );

    // Inviting new email succeeds
    await user.clear(screen.getByLabelText('E-mail'));
    await user.type(screen.getByLabelText('E-mail'), 'dave@opendashboard.dev');
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Convite enviado para dave@opendashboard.dev.',
    );
    expect(await screen.findByText('dave@opendashboard.dev')).toBeInTheDocument();

    // Revoke first pending invitation
    const revokeButtons = screen.getAllByRole('button', { name: 'Revogar' });
    await user.click(revokeButtons[0]!);
    await user.click(await screen.findByRole('button', { name: 'Revogar convite' }));
    await waitFor(() => {
      expect(screen.queryByText('carol@opendashboard.dev')).not.toBeInTheDocument();
    });

    // Attempting to leave as last owner shows translated team.last_owner error in dialog
    await user.click(screen.getByRole('button', { name: 'Sair da equipe' }));
    const confirmLeaveButtons = await screen.findAllByRole('button', {
      name: 'Sair da equipe',
    });
    await user.click(confirmLeaveButtons[confirmLeaveButtons.length - 1]!);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A equipe precisa ter ao menos um dono.',
    );
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    // Removing another member succeeds
    await user.click(screen.getByRole('button', { name: 'Remover' }));
    await user.click(await screen.findByRole('button', { name: 'Remover membro' }));
    await waitFor(() => {
      expect(screen.queryByText('Bob Martin')).not.toBeInTheDocument();
    });
  });

  it('hides invite form, pending invitations, and remove controls for MEMBER role', async () => {
    const invitationsFetchSpy = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url === '/api/me') return jsonResponse(MEMBER_USER);
      if (url === '/api/teams') return jsonResponse([TEAM_BETA]);
      if (url === `/api/teams/${TEAM_BETA.id}`) return jsonResponse(TEAM_BETA);
      if (url === `/api/teams/${TEAM_BETA.id}/boards`) return jsonResponse([]);
      if (url === `/api/teams/${TEAM_BETA.id}/members`) {
        return jsonResponse([
          {
            userId: OWNER_USER.id,
            name: OWNER_USER.name,
            email: OWNER_USER.email,
            avatarUrl: null,
            role: 'OWNER',
            joinedAt: '2026-12-01T12:00:00Z',
          },
          {
            userId: MEMBER_USER.id,
            name: MEMBER_USER.name,
            email: MEMBER_USER.email,
            avatarUrl: null,
            role: 'MEMBER',
            joinedAt: '2026-12-02T12:00:00Z',
          },
        ]);
      }
      if (url === `/api/teams/${TEAM_BETA.id}/invitations`) {
        invitationsFetchSpy();
        return jsonResponse({ code: 'forbidden', status: 403 }, 403);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp([`/teams/${TEAM_BETA.id}/members`]);

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByText('Convidar pessoa')).not.toBeInTheDocument();
    expect(screen.queryByText('Convites pendentes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sair da equipe' })).toBeInTheDocument();
    expect(invitationsFetchSpy).not.toHaveBeenCalled();
  });

  it('saves /invite/:token in sessionStorage before login, returns after login, and accepts the invite', async () => {
    const user = userEvent.setup();
    let authenticated = false;

    const invitedTeam = {
      id: '01950000-0000-7000-8000-000000000199',
      name: 'Plataforma',
      myRole: 'MEMBER' as const,
      memberCount: 3,
      createdAt: '2026-12-01T12:00:00Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url === '/api/me' && method === 'GET') {
        if (!authenticated) {
          return jsonResponse({ code: 'auth.unauthorized', status: 401 }, 401);
        }
        return jsonResponse(MEMBER_USER);
      }
      if (url === '/api/dev/login' && method === 'POST') {
        authenticated = true;
        return jsonResponse(MEMBER_USER);
      }
      if (url === '/api/invitations/secret-tok' && method === 'GET') {
        return jsonResponse({
          teamName: invitedTeam.name,
          invitedByName: OWNER_USER.name,
          email: MEMBER_USER.email,
          role: 'MEMBER',
          status: 'PENDING',
          expiresAt: '2026-12-10T12:00:00Z',
        });
      }
      if (url === '/api/invitations/secret-tok/accept' && method === 'POST') {
        return jsonResponse(invitedTeam);
      }
      if (url === '/api/teams' && method === 'GET') {
        return jsonResponse([invitedTeam]);
      }
      if (url === `/api/teams/${invitedTeam.id}/boards` && method === 'GET') {
        return jsonResponse([]);
      }
      if (url === `/api/teams/${invitedTeam.id}/members` && method === 'GET') {
        return jsonResponse([]);
      }
      if (url === `/api/teams/${invitedTeam.id}/home` && method === 'GET') {
        return jsonResponse({
          myTasks: { count: 0, tasks: [] },
          boards: [],
          activity: [],
        });
      }
      if (url === `/api/teams/${invitedTeam.id}/reports/progress` && method === 'GET') {
        return jsonResponse({
          from: '2026-12-07',
          to: '2026-12-10',
          scope: 'SELF',
          attention: {
            staleDays: 7,
            taskCount: 0,
            stale: { count: 0, tasks: [] },
            overdue: { count: 0, tasks: [] },
            unassigned: { count: 0, tasks: [] },
          },
          deliveries: { created: 0, delivered: 0, reopened: 0, openNow: 0, weeks: [] },
          cycle: { measuredCount: 0, medianHours: null, p85Hours: null, statuses: [] },
          workload: [],
        });
      }
      if (url === `/api/teams/${invitedTeam.id}` && method === 'GET') {
        return jsonResponse(invitedTeam);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/invite/secret-tok']);

    // Redirected to /login and saved path in sessionStorage
    expect(
      await screen.findByRole('heading', { name: 'Entrar no OpenDashboard' }),
    ).toBeInTheDocument();
    expect(sessionStorage.getItem('opendashboard.postLoginRedirect')).toBe(
      '/invite/secret-tok',
    );

    // Log in with dev-login -> automatically returns to /invite/secret-tok
    await user.type(screen.getByLabelText('E-mail'), MEMBER_USER.email);
    await user.type(screen.getByLabelText('Nome'), MEMBER_USER.name);
    await user.click(screen.getByRole('button', { name: 'Entrar em modo dev' }));

    expect(
      await screen.findByRole('heading', { name: 'Convite para equipe' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Plataforma')).toBeInTheDocument();

    // Accept invitation -> lands on /teams/:teamId
    await user.click(screen.getByRole('button', { name: 'Aceitar convite' }));
    expect(await screen.findByRole('heading', { name: 'Olá, Bob' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Plataforma, trocar de equipe' }),
    ).toBeInTheDocument();
  });

  it('shows unavailable invitation screen when GET /api/invitations/:token returns 410 invitation.gone', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url } = getRequestInfo(input, init);
      if (url === '/api/me') return jsonResponse(MEMBER_USER);
      if (url === '/api/invitations/expired-tok') {
        return jsonResponse({ code: 'invitation.gone', status: 410 }, 410);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    renderApp(['/invite/expired-tok']);

    expect(
      await screen.findByRole('heading', { name: 'Convite indisponível' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Este convite expirou, já foi utilizado ou foi revogado.',
    );
  });

  it('enforces ADMIN permissions on members page and translates invitation.rate_limited', async () => {
    const user = userEvent.setup();
    const adminTeam: Team = {
      ...TEAM_ALPHA,
      myRole: 'ADMIN',
      memberCount: 3,
    };
    const otherAdmin = {
      userId: '01950000-0000-7000-8000-000000000003',
      name: 'Clara Admin',
      email: 'clara@opendashboard.dev',
      avatarUrl: null,
      role: 'ADMIN' as const,
      joinedAt: '2026-12-01T15:00:00Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url === '/api/me') return jsonResponse(MEMBER_USER);
      if (url === '/api/teams') return jsonResponse([adminTeam]);
      if (url === `/api/teams/${adminTeam.id}`) return jsonResponse(adminTeam);
      if (url === `/api/teams/${adminTeam.id}/boards`) return jsonResponse([]);
      if (url === `/api/teams/${adminTeam.id}/members`) {
        return jsonResponse([
          {
            userId: OWNER_USER.id,
            name: OWNER_USER.name,
            email: OWNER_USER.email,
            avatarUrl: null,
            role: 'OWNER',
            joinedAt: '2026-12-01T12:00:00Z',
          },
          {
            userId: MEMBER_USER.id,
            name: MEMBER_USER.name,
            email: MEMBER_USER.email,
            avatarUrl: null,
            role: 'ADMIN',
            joinedAt: '2026-12-02T12:00:00Z',
          },
          otherAdmin,
          {
            userId: '01950000-0000-7000-8000-000000000004',
            name: 'Dan Member',
            email: 'dan@opendashboard.dev',
            avatarUrl: null,
            role: 'MEMBER',
            joinedAt: '2026-12-02T16:00:00Z',
          },
        ]);
      }
      if (url === `/api/teams/${adminTeam.id}/invitations` && method === 'GET') {
        return jsonResponse([]);
      }
      if (url === `/api/teams/${adminTeam.id}/invitations` && method === 'POST') {
        return jsonResponse({ code: 'invitation.rate_limited', status: 429 }, 429);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp([`/teams/${adminTeam.id}/members`]);

    expect(await screen.findByText('Dan Member')).toBeInTheDocument();

    // ADMIN cannot change roles (no role-change comboboxes on members)
    expect(screen.queryByRole('combobox', { name: /Alterar papel/i })).toBeNull();

    // ADMIN can only remove MEMBER (1 remove button, not OWNER or other ADMIN)
    expect(screen.getAllByRole('button', { name: 'Remover' })).toHaveLength(1);

    // Rate limit error translated by code
    await user.type(screen.getByLabelText('E-mail'), 'extra@opendashboard.dev');
    await user.click(screen.getByRole('button', { name: 'Enviar convite' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Limite diário de convites atingido.',
    );
  });

  it('redirects / back to saved /invite/:token in sessionStorage (Google OAuth return flow) and translates email_mismatch', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem('opendashboard.postLoginRedirect', '/invite/oauth-tok');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url === '/api/me') return jsonResponse(OWNER_USER);
      if (url === '/api/teams') return jsonResponse([]);
      if (url === '/api/invitations/oauth-tok' && method === 'GET') {
        return jsonResponse({
          teamName: 'Plataforma',
          invitedByName: MEMBER_USER.name,
          email: 'other@opendashboard.dev',
          role: 'MEMBER',
          status: 'PENDING',
          expiresAt: '2026-12-10T12:00:00Z',
        });
      }
      if (url === '/api/invitations/oauth-tok/accept' && method === 'POST') {
        return jsonResponse({ code: 'invitation.email_mismatch', status: 403 }, 403);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderApp(['/']);

    expect(
      await screen.findByRole('heading', { name: 'Convite para equipe' }),
    ).toBeInTheDocument();
    expect(sessionStorage.getItem('opendashboard.postLoginRedirect')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Aceitar convite' }));
    expect(
      await screen.findByText(
        'Convite enviado para outro e-mail. Entre com a conta correta.',
      ),
    ).toBeInTheDocument();
  });

  it('does not refetch left team or save foreign 404 team id into localStorage', async () => {
    const user = userEvent.setup();
    let leftTeam = false;
    let postLeaveTeamGetCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { url, method } = getRequestInfo(input, init);
      if (url === '/api/me') return jsonResponse(MEMBER_USER);
      if (url === '/api/teams' && method === 'GET') {
        return jsonResponse(leftTeam ? [] : [TEAM_BETA]);
      }
      if (url === `/api/teams/${TEAM_BETA.id}` && method === 'GET') {
        if (leftTeam) {
          postLeaveTeamGetCount += 1;
          return jsonResponse({ code: 'resource.not_found', status: 404 }, 404);
        }
        return jsonResponse(TEAM_BETA);
      }
      if (url === `/api/teams/${TEAM_BETA.id}/boards` && method === 'GET') {
        return jsonResponse([]);
      }
      if (url === `/api/teams/${TEAM_BETA.id}/members` && method === 'GET') {
        if (leftTeam) {
          postLeaveTeamGetCount += 1;
          return jsonResponse({ code: 'resource.not_found', status: 404 }, 404);
        }
        return jsonResponse([
          {
            userId: OWNER_USER.id,
            name: OWNER_USER.name,
            email: OWNER_USER.email,
            avatarUrl: null,
            role: 'OWNER',
            joinedAt: '2026-12-01T12:00:00Z',
          },
          {
            userId: MEMBER_USER.id,
            name: MEMBER_USER.name,
            email: MEMBER_USER.email,
            avatarUrl: null,
            role: 'MEMBER',
            joinedAt: '2026-12-02T12:00:00Z',
          },
        ]);
      }
      if (
        url === `/api/teams/${TEAM_BETA.id}/members/${MEMBER_USER.id}` &&
        method === 'DELETE'
      ) {
        leftTeam = true;
        return new Response(null, { status: 204 });
      }
      if (url === '/api/teams/foreign-team/boards' && method === 'GET') {
        return jsonResponse({ code: 'resource.not_found', status: 404 }, 404);
      }
      if (url === '/api/teams/foreign-team' && method === 'GET') {
        return jsonResponse({ code: 'resource.not_found', status: 404 }, 404);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const firstRender = renderApp([`/teams/${TEAM_BETA.id}/members`]);

    const leaveButton = await screen.findByRole('button', { name: 'Sair da equipe' });
    expect(getLastTeamId()).toBe(TEAM_BETA.id);

    await user.click(leaveButton);
    const confirmLeaveButtons = await screen.findAllByRole('button', {
      name: 'Sair da equipe',
    });
    await user.click(confirmLeaveButtons[confirmLeaveButtons.length - 1]!);

    expect(
      await screen.findByRole('heading', { name: 'Olá, Bob Martin' }),
    ).toBeInTheDocument();
    expect(postLeaveTeamGetCount).toBe(0);
    expect(getLastTeamId()).toBeNull();

    firstRender.unmount();

    // Opening a foreign 404 team must not overwrite localStorage with that id
    renderApp(['/teams/foreign-team']);
    expect(
      await screen.findByRole('heading', { name: 'Equipe não encontrada' }),
    ).toBeInTheDocument();
    expect(getLastTeamId()).toBeNull();
  });
});
