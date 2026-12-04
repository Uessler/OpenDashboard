import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/locales/i18n';
import { ApiError, translateApiError } from './problemDetail';

describe('translateApiError', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  it('translates HTTP ApiProblem status and validation field errors in pt-BR', () => {
    const error = new ApiError(400, {
      code: 'validation.failed',
      status: 400,
      title: 'Bad Request',
      errors: [
        { field: 'email', code: 'Email', message: 'must be a well-formed email' },
        { field: 'name', code: 'NotBlank', message: 'must not be blank' },
      ],
    });

    const translated = translateApiError(error, i18n.t);
    expect(translated.message).toBe(
      'Alguns dados informados são inválidos. Revise os campos e tente novamente.',
    );
    expect(translated.fieldErrors.email).toBe('Informe um endereço de e-mail válido.');
    expect(translated.fieldErrors.name).toBe('Este campo é obrigatório.');
  });

  it('translates HTTP statuses in active language and falls back to server field message', async () => {
    await i18n.changeLanguage('en');

    const error = new ApiError(403, {
      code: 'access.denied',
      status: 403,
      title: 'Forbidden',
      errors: [{ field: 'role', code: 'UnknownRule', message: 'Role cannot be changed' }],
    });

    const translated = translateApiError(error, i18n.t);
    expect(translated.message).toBe('You do not have permission to perform this action.');
    expect(translated.fieldErrors.role).toBe('Role cannot be changed');
  });

  it('translates Phase 1 and core backend ApiProblem codes in pt-BR and en', async () => {
    const codes = [
      { code: 'auth.csrf_invalid', status: 403 },
      { code: 'auth.forbidden', status: 403 },
      { code: 'auth.unauthenticated', status: 401 },
      { code: 'internal.error', status: 500 },
      { code: 'request.validation_failed', status: 400 },
      { code: 'resource.not_found', status: 404 },
      { code: 'resource.version_conflict', status: 409 },
      { code: 'team.last_owner', status: 409 },
      { code: 'team.already_member', status: 409 },
      { code: 'invitation.email_mismatch', status: 403 },
      { code: 'invitation.gone', status: 410 },
      { code: 'invitation.rate_limited', status: 429 },
      { code: 'task.invalid_parent', status: 400 },
      { code: 'comment.version_conflict', status: 409 },
      { code: 'attachment.too_large', status: 413 },
      { code: 'attachment.empty', status: 400 },
      { code: 'attachment.limit_reached', status: 409 },
      { code: 'hook.forbidden', status: 403 },
      { code: 'hook.target_status_required', status: 400 },
      { code: 'hook.invalid_status', status: 400 },
      { code: 'hook.recipient_not_member', status: 400 },
      { code: 'hook.limit_reached', status: 409 },
      { code: 'hook.version_conflict', status: 409 },
    ];

    for (const locale of ['pt-BR', 'en'] as const) {
      await i18n.changeLanguage(locale);
      for (const item of codes) {
        const error = new ApiError(item.status, {
          code: item.code,
          status: item.status,
        });
        const translated = translateApiError(error, i18n.t);
        expect(translated.code).toBe(item.code);
        expect(translated.message).toBe(i18n.t(`errors.codes.${item.code}`));
        expect(translated.message).not.toContain(item.code);
      }

      const csrfError = translateApiError(
        new ApiError(403, { code: 'auth.csrf_invalid', status: 403 }),
        i18n.t,
      );
      expect(csrfError.message).not.toBe(i18n.t('errors.http.403'));
    }
  });

  it('translates 409 conflict and network errors', async () => {
    await i18n.changeLanguage('en');

    const conflict = translateApiError(
      new ApiError(409, { code: 'conflict.version', status: 409 }),
      i18n.t,
    );
    expect(conflict.message).toContain('updated by someone else');

    const network = translateApiError(new TypeError('Failed to fetch'), i18n.t);
    expect(network.message).toContain('Could not reach the server');
  });
});
