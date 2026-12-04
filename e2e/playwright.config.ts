import { defineConfig, devices } from '@playwright/test';
import { E2E_LOCALE } from './support/locale';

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
    // locale vale para o navegador; o header vale também para page.request (dev-login e API).
    locale: E2E_LOCALE,
    extraHTTPHeaders: { 'Accept-Language': E2E_LOCALE },
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
