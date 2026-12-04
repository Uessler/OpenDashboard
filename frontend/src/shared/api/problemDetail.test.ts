import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/locales/i18n';
import { ApiError, translateApiError } from './problemDetail';

describe('translateApiError', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  it('translates HTTP ApiProblem status and validation field errors in pt-BR', () => {
    const error = new ApiError(400, {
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
      status: 403,
      title: 'Forbidden',
      errors: [{ field: 'role', code: 'UnknownRule', message: 'Role cannot be changed' }],
    });

    const translated = translateApiError(error, i18n.t);
    expect(translated.message).toBe('You do not have permission to perform this action.');
    expect(translated.fieldErrors.role).toBe('Role cannot be changed');
  });

  it('translates 409 conflict and network errors', async () => {
    await i18n.changeLanguage('en');

    const conflict = translateApiError(new ApiError(409, { status: 409 }), i18n.t);
    expect(conflict.message).toContain('updated by someone else');

    const network = translateApiError(new TypeError('Failed to fetch'), i18n.t);
    expect(network.message).toContain('Could not reach the server');
  });
});
