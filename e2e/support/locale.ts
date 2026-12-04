import type { BrowserContextOptions } from '@playwright/test';

/**
 * Idioma fixo dos E2E. Os testes não podem depender do locale da máquina nem da JVM:
 * o dev-login cria o usuário com o Locale da requisição, e sem Accept-Language o Spring
 * cai no padrão do servidor (os quadros nasceriam com status em outro idioma).
 */
export const E2E_LOCALE = 'pt-BR';

/** Opções de todo contexto criado à mão (browser.newContext): navegador e page.request em pt-BR. */
export const E2E_CONTEXT_OPTIONS: BrowserContextOptions = {
  locale: E2E_LOCALE,
  extraHTTPHeaders: { 'Accept-Language': E2E_LOCALE },
};

/** Junta as opções fixas com as do teste, sem perder o Accept-Language se o teste passar outros headers. */
export function contextOptions(extra: BrowserContextOptions = {}): BrowserContextOptions {
  return {
    ...E2E_CONTEXT_OPTIONS,
    ...extra,
    extraHTTPHeaders: { ...E2E_CONTEXT_OPTIONS.extraHTTPHeaders, ...extra.extraHTTPHeaders },
  };
}
