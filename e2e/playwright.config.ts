import { defineConfig, devices } from '@playwright/test';

/**
 * E2E do OpenDashboard.
 *
 * Pré-requisitos (ver AGENTS.md, "Como rodar"):
 *   docker compose up -d
 *   cd backend && ./gradlew bootRun --args='--spring.profiles.active=dev'
 *   cd frontend && pnpm dev
 *
 * O navegador fala só com o Vite (:5173), que faz proxy de /api, /oauth2,
 * /login/oauth2 e /logout para o backend. Por isso a baseURL é a do front.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 1 : undefined,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    // Idioma fixo para o teste não depender do locale da máquina.
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
