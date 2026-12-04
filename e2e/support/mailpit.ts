import { expect, request, type APIRequestContext } from '@playwright/test';

/**
 * Leitura dos e-mails capturados pelo Mailpit (docker compose).
 * API: https://mailpit.axllent.org/docs/api-v1/
 */
const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';

interface MailpitSummary {
  ID: string;
  To: { Address: string }[];
  Subject: string;
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

async function mailpit(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: MAILPIT_URL });
}

/** Espera chegar um e-mail para `to` e devolve a mensagem completa. */
export async function waitForMessageTo(to: string, timeoutMs = 20_000): Promise<MailpitMessage> {
  const api = await mailpit();
  try {
    let found: MailpitSummary | undefined;
    await expect
      .poll(
        async () => {
          const res = await api.get('/api/v1/search', { params: { query: `to:"${to}"` } });
          if (!res.ok()) return undefined;
          const body = (await res.json()) as { messages: MailpitSummary[] };
          found = body.messages[0];
          return found?.ID;
        },
        { message: `nenhum e-mail para ${to} chegou ao Mailpit`, timeout: timeoutMs, intervals: [250, 500, 1000] },
      )
      .toBeTruthy();

    const res = await api.get(`/api/v1/message/${found!.ID}`);
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as MailpitMessage;
  } finally {
    await api.dispose();
  }
}

/** Extrai o caminho `/invite/{token}` do corpo do e-mail de convite. */
export function invitePathFrom(message: MailpitMessage): string {
  const source = `${message.Text}\n${message.HTML}`;
  const match = /\/invite\/([A-Za-z0-9_-]{20,})/.exec(source);
  expect(match, `e-mail "${message.Subject}" sem link /invite/{token}`).not.toBeNull();
  return `/invite/${match![1]}`;
}

/** Remove do Mailpit as mensagens enviadas para os endereços dados. */
export async function deleteMessagesTo(addresses: string[]): Promise<void> {
  const api = await mailpit();
  try {
    for (const address of addresses) {
      await api.delete('/api/v1/search', { params: { query: `to:"${address}"` } });
    }
  } finally {
    await api.dispose();
  }
}
