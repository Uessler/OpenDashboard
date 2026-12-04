import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Regras WCAG 2.1 A e AA (o que o axe chama de wcag2a, wcag2aa, wcag21a e wcag21aa). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Espera as animações (abertura de painel, modal, menu) terminarem, para o axe não medir contraste no meio de um fade. */
export async function waitForAnimations(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    { timeout: 5_000 },
  );
}

/**
 * Roda o axe na página atual e falha se houver violação `serious` ou `critical`.
 * A mensagem lista regra, impacto, ajuda e os seletores, para o dono do front achar o elemento.
 * É uma verificação `soft`: o teste segue para as outras telas e falha no fim com a lista completa.
 */
export async function expectNoSeriousA11yViolations(page: Page, screen: string): Promise<void> {
  await waitForAnimations(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      help: v.help,
      // O id do Radix muda a cada render; o trecho de HTML é o que ajuda a achar o elemento.
      nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} → ${n.html.slice(0, 160)}`),
      count: v.nodes.length,
    }));
  expect.soft(blocking, `axe em "${screen}": violações serious/critical`).toEqual([]);
}

/** O `body` (e o documento) não podem rolar na horizontal. */
export async function expectNoHorizontalScroll(page: Page, where: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth,
        ),
      { message: `rolagem horizontal no body em "${where}" (px a mais)`, timeout: 5_000 },
    )
    .toBeLessThanOrEqual(0);
}
