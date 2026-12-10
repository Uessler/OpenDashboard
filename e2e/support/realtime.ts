import { expect, type Page } from '@playwright/test';

// Fase 5: tempo real (docs/03-plano-de-implementacao.md, "Fase 5: contrato e regras").

/** Prazo do contrato para um aviso aparecer no outro navegador. */
export const LIVE_TIMEOUT = 5_000;

export const RT_RX = {
  live: /^(ao vivo|live)$/i,
  reconnecting: /^(reconectando…?|reconectando\.\.\.|reconnecting…?|reconnecting\.\.\.)$/i,
  changedBanner: /(esta tarefa foi alterada por outra pessoa|this task was changed by someone else)/i,
  reload: /^(recarregar|reload)$/i,
  conflictTitle: /^(outra pessoa salvou antes de você|someone else saved before you)$/i,
  copy: /^(copiar|copy)$/i,
  cancel: /^(cancelar|cancel)$/i,
  boardDeleted: /(quadro.*(excluído|apagado|removido)|board.*(deleted|removed))/i,
};

/** Espera o indicador "Ao vivo" (conexão SSE ativa) antes de agir. */
export async function waitLive(page: Page, timeout = 10_000): Promise<void> {
  await expect(page.getByText(RT_RX.live).first()).toBeVisible({ timeout });
}

export interface SseEvent {
  type: string;
  data: string;
}

const EVENT_TYPES = [
  'ready',
  'task.created',
  'task.updated',
  'task.moved',
  'task.deleted',
  'task.comments_changed',
  'task.attachments_changed',
  'task.time_changed',
  'board.updated',
  'board.deleted',
];

/**
 * Abre um EventSource dentro da página (mesma sessão do navegador) e guarda os eventos
 * em window.__sse. Serve para conferir o protocolo sem depender da interface.
 */
export async function openProbe(page: Page, boardId: string): Promise<void> {
  await page.evaluate(
    ({ url, types }) => {
      const w = window as unknown as { __sse: { type: string; data: string }[]; __sseErrors: number; __es?: EventSource };
      w.__sse = [];
      w.__sseErrors = 0;
      const es = new EventSource(url);
      for (const type of types) es.addEventListener(type, (e) => w.__sse.push({ type, data: (e as MessageEvent).data }));
      es.onerror = () => {
        w.__sseErrors++;
      };
      w.__es = es;
    },
    { url: `/api/boards/${boardId}/events`, types: EVENT_TYPES },
  );
  await expect.poll(() => probeTypes(page), { timeout: LIVE_TIMEOUT, message: 'event: ready não chegou' }).toContain('ready');
}

export async function probeEvents(page: Page): Promise<SseEvent[]> {
  return page.evaluate(() => (window as unknown as { __sse?: SseEvent[] }).__sse ?? []);
}

export async function probeTypes(page: Page): Promise<string[]> {
  return (await probeEvents(page)).map((e) => e.type);
}

export async function closeProbe(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __es?: EventSource }).__es?.close());
}

/** Conta navegações do frame principal (para provar "sem recarregar"). */
export function countNavigations(page: Page): () => number {
  let count = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) count++;
  });
  return () => count;
}
