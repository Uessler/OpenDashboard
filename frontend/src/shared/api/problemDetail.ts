import type { TFunction } from 'i18next';
import type { components } from './schema';

export type ApiProblem = components['schemas']['ApiProblem'];
export type FieldError = components['schemas']['FieldError'];

export class ApiError extends Error {
  readonly status: number;
  readonly problem?: ApiProblem;

  constructor(status: number, problem?: ApiProblem, message?: string) {
    super(message ?? problem?.detail ?? problem?.title ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
}

export function isApiProblem(value: unknown): value is ApiProblem {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' ||
    typeof candidate.status === 'number' ||
    typeof candidate.title === 'string' ||
    typeof candidate.detail === 'string' ||
    typeof candidate.type === 'string' ||
    Array.isArray(candidate.errors)
  );
}

export function getApiProblemCode(problem?: ApiProblem): string | null {
  if (!problem || typeof problem.code !== 'string') {
    return null;
  }
  const trimmed = problem.code.trim();
  return trimmed || null;
}

export function isVersionConflictError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status !== 409) {
      return false;
    }
    const code = getApiProblemCode(error.problem);
    return !code || code.endsWith('.version_conflict');
  }
  if (isApiProblem(error)) {
    const code = getApiProblemCode(error);
    return Boolean(code?.endsWith('.version_conflict'));
  }
  return false;
}

export interface TranslatedApiError {
  message: string;
  code: string | null;
  fieldErrors: Record<string, string>;
}

const KNOWN_HTTP_STATUSES = new Set([
  400, 401, 403, 404, 409, 410, 413, 422, 429, 500, 502, 503,
]);

export function translateApiProblem(
  problem: ApiProblem,
  t: TFunction,
  fallbackStatus?: number,
): TranslatedApiError {
  const fieldErrors: Record<string, string> = {};

  if (Array.isArray(problem.errors)) {
    for (const item of problem.errors) {
      if (!item.field) {
        continue;
      }
      const translatedValidation = item.code
        ? t(`errors.validation.${item.code}`, { defaultValue: '' })
        : '';
      fieldErrors[item.field] =
        translatedValidation || item.message || t('errors.validation.invalid');
    }
  }

  const code = getApiProblemCode(problem);
  if (code) {
    const translatedCode = t(`errors.codes.${code}`, { defaultValue: '' });
    if (translatedCode) {
      return { message: translatedCode, code, fieldErrors };
    }
  }

  const status = problem.status ?? fallbackStatus;
  if (typeof status === 'number' && KNOWN_HTTP_STATUSES.has(status)) {
    const statusKey = `errors.http.${status}`;
    const translatedStatus = t(statusKey, { defaultValue: '' });
    if (translatedStatus) {
      return { message: translatedStatus, code, fieldErrors };
    }
  }

  const message = problem.detail || problem.title || t('errors.unknown');
  return { message, code, fieldErrors };
}

export function translateApiError(error: unknown, t: TFunction): TranslatedApiError {
  if (error instanceof ApiError) {
    if (error.problem) {
      return translateApiProblem(error.problem, t, error.status);
    }
    if (KNOWN_HTTP_STATUSES.has(error.status)) {
      return {
        message: t(`errors.http.${error.status}`, {
          defaultValue: t('errors.unknown'),
        }),
        code: null,
        fieldErrors: {},
      };
    }
    return { message: t('errors.unknown'), code: null, fieldErrors: {} };
  }

  if (isApiProblem(error)) {
    return translateApiProblem(error, t);
  }

  if (error instanceof TypeError) {
    return { message: t('errors.network'), code: null, fieldErrors: {} };
  }

  return { message: t('errors.unknown'), code: null, fieldErrors: {} };
}
