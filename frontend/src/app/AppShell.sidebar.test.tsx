import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import { AppShell } from './AppShell';
import { AppProviders } from './providers';

const USER = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ana@opendashboard.dev',
  name: 'Ana Silva',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';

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

function mockShellRequests() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const pathname = getPathname(input);
    if (pathname === '/api/me') return jsonResponse(USER);
    if (pathname === '/api/teams') {
      return jsonResponse([
        {
          id: TEAM_ID,
          name: 'Engenharia',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        },
      ]);
    }
    if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
    throw new Error(`Unexpected request: ${pathname}`);
  });
}

function renderShell(content: React.ReactNode = <div>Conteúdo</div>) {
  const queryClient = createAppQueryClient();
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[`/teams/${TEAM_ID}`]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/teams/:teamId" element={content} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('AppShell collapsible desktop sidebar', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('pt-BR');
    mockShellRequests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toggles sidebar via topbar button, updates aria/inert/brand, and persists in localStorage', async () => {
    const user = userEvent.setup();
    const { unmount } = renderShell();

    const toggleButton = screen.getByRole('button', { name: 'Ocultar menu lateral' });
    const sidebarId = toggleButton.getAttribute('aria-controls');
    expect(sidebarId).toBeTruthy();

    const aside = document.getElementById(sidebarId!);
    expect(aside).not.toBeNull();
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(toggleButton.getAttribute('title')).toContain('Ocultar menu lateral');
    expect(aside).not.toHaveAttribute('inert');
    expect(aside?.className).not.toContain('transition-[width]');

    // Brand is only in the sidebar when open (not duplicated in topbar link)
    const header = screen.getByRole('banner');
    expect(header.querySelector('a[href="/"]')).toBeNull();

    // Collapse sidebar
    await user.click(toggleButton);

    const showButton = screen.getByRole('button', { name: 'Mostrar menu lateral' });
    expect(showButton).toHaveAttribute('aria-expanded', 'false');
    expect(aside).toHaveAttribute('inert');
    expect(aside?.className).toContain('transition-[width]');
    expect(header.querySelector('a[href="/"]')).not.toBeNull();
    expect(localStorage.getItem('opendashboard:sidebar-collapsed')).toBe('true');

    // Remount -> starts collapsed from localStorage without transition on load
    unmount();
    renderShell();

    const persistedButton = screen.getByRole('button', { name: 'Mostrar menu lateral' });
    expect(persistedButton).toHaveAttribute('aria-expanded', 'false');
    const persistedAside = document.getElementById(
      persistedButton.getAttribute('aria-controls')!,
    );
    expect(persistedAside).toHaveAttribute('inert');
    expect(persistedAside?.className).not.toContain('transition-[width]');

    // Expand again -> removes key from localStorage
    await user.click(persistedButton);
    expect(screen.getByRole('button', { name: 'Ocultar menu lateral' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(persistedAside).not.toHaveAttribute('inert');
    expect(localStorage.getItem('opendashboard:sidebar-collapsed')).toBeNull();
  });

  it('toggles sidebar with Ctrl+B / Cmd+B and ignores shortcut in editable elements or with modifiers/dialog', () => {
    renderShell(
      <div>
        <input aria-label="Campo de texto" />
        <textarea aria-label="Área de texto" />
      </div>,
    );

    const toggleButton = screen.getByRole('button', { name: 'Ocultar menu lateral' });
    const aside = document.getElementById(toggleButton.getAttribute('aria-controls')!)!;

    // Ctrl+B collapses
    const ctrlEvent = createEvent.keyDown(window, {
      key: 'b',
      ctrlKey: true,
    });
    fireEvent(window, ctrlEvent);
    expect(ctrlEvent.defaultPrevented).toBe(true);
    expect(aside).toHaveAttribute('inert');

    // Cmd+B expands
    fireEvent.keyDown(window, { key: 'b', metaKey: true });
    expect(aside).not.toHaveAttribute('inert');

    // Ctrl+Shift+B is ignored
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true, shiftKey: true });
    expect(aside).not.toHaveAttribute('inert');

    // Ctrl+Alt+B is ignored
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true, altKey: true });
    expect(aside).not.toHaveAttribute('inert');

    // Focused input ignores Ctrl+B
    const input = screen.getByLabelText('Campo de texto');
    input.focus();
    fireEvent.keyDown(input, { key: 'b', ctrlKey: true });
    expect(aside).not.toHaveAttribute('inert');

    // Focused textarea ignores Cmd+B
    const textarea = screen.getByLabelText('Área de texto');
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'b', metaKey: true });
    expect(aside).not.toHaveAttribute('inert');
  });

  it('ignores Ctrl+B while a dialog is open', () => {
    renderShell(<div role="dialog" aria-label="Diálogo aberto" />);

    const toggleButton = screen.getByRole('button', { name: 'Ocultar menu lateral' });
    const aside = document.getElementById(toggleButton.getAttribute('aria-controls')!)!;

    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(aside).not.toHaveAttribute('inert');
  });
});
