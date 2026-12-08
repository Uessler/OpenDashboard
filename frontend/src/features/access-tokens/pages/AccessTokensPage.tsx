import { type FormEvent, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { translateApiError } from '@/shared/api/problemDetail';
import { formatDateTime, formatShortDate } from '@/shared/lib/formatDate';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/shared/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/table';
import {
  type AccessToken,
  type CreatedAccessToken,
  type CreateAccessTokenRequest,
  useAccessTokens,
  useCreateAccessToken,
  useRevokeAccessToken,
} from '../api/accessTokensApi';
import {
  buildClaudeCodeCommand,
  buildMcpJsonConfig,
  resolveMcpUrl,
} from '../lib/mcpSnippets';

type ExpirationOption = '30' | '90' | '365' | 'never';
type CopyTargetKey = 'token' | 'claude' | 'json';

const MAX_TOKEN_NAME_LENGTH = 80;

function parseExpiresInDays(
  option: ExpirationOption,
): CreateAccessTokenRequest['expiresInDays'] {
  switch (option) {
    case '30':
      return 30;
    case '90':
      return 90;
    case '365':
      return 365;
    case 'never':
      return null;
  }
}

export function AccessTokensPage() {
  const { t, i18n } = useTranslation();
  const {
    data: tokens,
    isPending: isTokensPending,
    isError: isTokensError,
    error: tokensError,
    refetch: refetchTokens,
    isFetching: isRefetchingTokens,
  } = useAccessTokens();
  const createToken = useCreateAccessToken();
  const revokeToken = useRevokeAccessToken();

  const [name, setName] = useState('');
  const [expiration, setExpiration] = useState<ExpirationOption>('90');
  const [nameValidationError, setNameValidationError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<CreatedAccessToken | null>(null);
  const [tokenToRevoke, setTokenToRevoke] = useState<AccessToken | null>(null);
  const [revokeDialogError, setRevokeDialogError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<CopyTargetKey | null>(null);
  const [copyErrorKey, setCopyErrorKey] = useState<CopyTargetKey | null>(null);

  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTokensHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const revokeButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lastRevokeTriggerIdRef = useRef<string | null>(null);
  const revokedOnCloseRef = useRef(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (createdToken) {
      tokenInputRef.current?.focus();
    }
  }, [createdToken]);

  const mcpUrl = resolveMcpUrl();
  const snippetToken =
    createdToken?.token ?? t('accessTokens.instructions.tokenPlaceholder');
  const claudeCommand = buildClaudeCodeCommand(mcpUrl, snippetToken);
  const mcpJsonConfig = buildMcpJsonConfig(mcpUrl, snippetToken);

  const translatedCreateError = createToken.error
    ? translateApiError(createToken.error, t)
    : null;
  const nameErrorMessage = nameValidationError ?? translatedCreateError?.fieldErrors.name;

  async function handleCopy(key: CopyTargetKey, value: string) {
    setCopyErrorKey(null);
    if (!navigator.clipboard?.writeText) {
      setCopiedKey(null);
      setCopyErrorKey(key);
      if (key === 'token') {
        tokenInputRef.current?.select();
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      setCopiedKey(null);
      setCopyErrorKey(key);
      if (key === 'token') {
        tokenInputRef.current?.select();
      }
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();

    if (!trimmedName) {
      setNameValidationError(t('accessTokens.create.validationNameRequired'));
      return;
    }
    if (trimmedName.length > MAX_TOKEN_NAME_LENGTH) {
      setNameValidationError(
        t('accessTokens.create.validationNameMaxLength', { max: MAX_TOKEN_NAME_LENGTH }),
      );
      return;
    }

    setNameValidationError(null);
    createToken.mutate(
      {
        name: trimmedName,
        expiresInDays: parseExpiresInDays(expiration),
      },
      {
        onSuccess: (created) => {
          setCreatedToken(created);
          createToken.reset();
          setName('');
          setExpiration('90');
          setCopiedKey(null);
          setCopyErrorKey(null);
        },
      },
    );
  }

  function handleConfirmRevoke() {
    if (!tokenToRevoke) {
      return;
    }
    const targetId = tokenToRevoke.id;
    setRevokeDialogError(null);

    revokeToken.mutate(targetId, {
      onSuccess: () => {
        revokedOnCloseRef.current = true;
        setTokenToRevoke(null);
        setCreatedToken((current) => (current?.id === targetId ? null : current));
      },
      onError: (err) => {
        setRevokeDialogError(translateApiError(err, t).message);
      },
    });
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-foreground text-3xl font-semibold tracking-tight">
          {t('accessTokens.title')}
        </h1>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t('accessTokens.subtitle')}
        </p>
      </div>

      {createdToken && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className="h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <h2 className="text-base leading-none font-semibold tracking-tight text-amber-950">
                  {t('accessTokens.created.title', { name: createdToken.name })}
                </h2>
              </div>
              <CardDescription role="status" className="text-amber-900">
                {t('accessTokens.created.warning')}
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-amber-900 hover:bg-amber-200/60 hover:text-amber-950"
              onClick={() => setCreatedToken(null)}
              aria-label={t('common.dismiss')}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <div className="space-y-1.5">
              <Label htmlFor="created-access-token" className="text-amber-950">
                {t('accessTokens.created.tokenLabel')}
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="created-access-token"
                  ref={tokenInputRef}
                  readOnly
                  value={createdToken.token}
                  className="bg-card font-mono text-xs"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="bg-card shrink-0"
                  onClick={() => void handleCopy('token', createdToken.token)}
                >
                  {copiedKey === 'token' ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                      <span>{t('accessTokens.copy.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>{t('accessTokens.copy.button')}</span>
                    </>
                  )}
                  <span className="sr-only">
                    {t('accessTokens.copy.tokenTargetSuffix')}
                  </span>
                </Button>
              </div>
            </div>
            {copyErrorKey === 'token' && (
              <p role="status" className="text-xs text-amber-950">
                {t('accessTokens.copy.failed')}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <h2 className="text-base leading-none font-semibold tracking-tight">
            {t('accessTokens.create.title')}
          </h2>
          <CardDescription>{t('accessTokens.create.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_14rem]">
              <div className="space-y-1.5">
                <Label htmlFor="access-token-name">
                  {t('accessTokens.create.nameLabel')}
                </Label>
                <Input
                  id="access-token-name"
                  type="text"
                  maxLength={MAX_TOKEN_NAME_LENGTH}
                  value={name}
                  placeholder={t('accessTokens.create.namePlaceholder')}
                  aria-invalid={Boolean(nameErrorMessage)}
                  aria-describedby={
                    nameErrorMessage ? 'access-token-name-error' : undefined
                  }
                  onChange={(event) => {
                    setName(event.target.value);
                    if (nameValidationError) {
                      setNameValidationError(null);
                    }
                    if (createToken.error) {
                      createToken.reset();
                    }
                  }}
                />
                {nameErrorMessage && (
                  <p
                    id="access-token-name-error"
                    role="alert"
                    className="text-destructive text-xs"
                  >
                    {nameErrorMessage}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="access-token-expiration">
                  {t('accessTokens.create.expirationLabel')}
                </Label>
                <Select
                  value={expiration}
                  onValueChange={(value) => setExpiration(value as ExpirationOption)}
                >
                  <SelectTrigger id="access-token-expiration">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">
                      {t('accessTokens.create.expirationOptions.30')}
                    </SelectItem>
                    <SelectItem value="90">
                      {t('accessTokens.create.expirationOptions.90')}
                    </SelectItem>
                    <SelectItem value="365">
                      {t('accessTokens.create.expirationOptions.365')}
                    </SelectItem>
                    <SelectItem value="never">
                      {t('accessTokens.create.expirationOptions.never')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {translatedCreateError && !translatedCreateError.fieldErrors.name && (
              <div
                role="alert"
                className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
              >
                {translatedCreateError.message}
              </div>
            )}

            <div className="flex justify-end sm:justify-start">
              <Button type="submit" disabled={createToken.isPending}>
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>
                  {createToken.isPending
                    ? t('accessTokens.create.submitting')
                    : t('accessTokens.create.submit')}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2
            ref={activeTokensHeadingRef}
            tabIndex={-1}
            className="text-base leading-none font-semibold tracking-tight focus:outline-none"
          >
            {t('accessTokens.list.title')}
          </h2>
          <CardDescription>{t('accessTokens.list.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          {isTokensPending ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : isTokensError ? (
            <div
              className="flex flex-col items-center gap-3 py-6 text-center"
              role="alert"
            >
              <p className="text-muted-foreground text-sm">
                {translateApiError(tokensError, t).message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRefetchingTokens}
                onClick={() => void refetchTokens()}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : !tokens || tokens.length === 0 ? (
            <p className="text-muted-foreground py-4 text-sm">
              {t('accessTokens.list.empty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-2.5 sm:px-4">
                    {t('accessTokens.list.columns.name')}
                  </TableHead>
                  <TableHead className="hidden sm:table-cell">
                    {t('accessTokens.list.columns.prefix')}
                  </TableHead>
                  <TableHead className="hidden sm:table-cell">
                    {t('accessTokens.list.columns.createdAt')}
                  </TableHead>
                  <TableHead className="px-2.5 sm:px-4">
                    {t('accessTokens.list.columns.lastUsedAt')}
                  </TableHead>
                  <TableHead className="px-2.5 sm:px-4">
                    {t('accessTokens.list.columns.expiresAt')}
                  </TableHead>
                  <TableHead className="px-2.5 text-right sm:px-4">
                    {t('accessTokens.list.columns.actions')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.map((token) => (
                  <TableRow key={token.id}>
                    <TableCell className="text-foreground px-2.5 font-medium sm:px-4">
                      {token.name}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      <code className="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono text-xs">
                        {token.prefix}
                      </code>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap sm:table-cell">
                      {formatShortDate(token.createdAt, i18n.language)}
                    </TableCell>
                    <TableCell className="text-muted-foreground px-2.5 text-xs whitespace-nowrap sm:px-4">
                      {token.lastUsedAt
                        ? formatDateTime(token.lastUsedAt, i18n.language)
                        : t('accessTokens.list.neverUsed')}
                    </TableCell>
                    <TableCell className="text-muted-foreground px-2.5 text-xs whitespace-nowrap sm:px-4">
                      {token.expiresAt
                        ? formatShortDate(token.expiresAt, i18n.language)
                        : t('accessTokens.list.noExpiration')}
                    </TableCell>
                    <TableCell className="px-2.5 text-right whitespace-nowrap sm:px-4">
                      <Button
                        ref={(element) => {
                          if (element) {
                            revokeButtonRefs.current.set(token.id, element);
                          } else {
                            revokeButtonRefs.current.delete(token.id);
                          }
                        }}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive px-2 sm:px-3"
                        onClick={() => {
                          lastRevokeTriggerIdRef.current = token.id;
                          revokedOnCloseRef.current = false;
                          setRevokeDialogError(null);
                          setTokenToRevoke(token);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('accessTokens.list.revokeButton')}</span>
                        <span className="sr-only">
                          {t('accessTokens.list.revokeTargetSuffix', {
                            name: token.name,
                          })}
                        </span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-base leading-none font-semibold tracking-tight">
            {t('accessTokens.instructions.title')}
          </h2>
          <CardDescription>
            {createdToken
              ? t('accessTokens.instructions.descriptionWithToken')
              : t('accessTokens.instructions.descriptionPlaceholder')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-foreground text-sm font-medium">
                {t('accessTokens.instructions.claudeCodeTitle')}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2.5 text-xs"
                onClick={() => void handleCopy('claude', claudeCommand)}
              >
                {copiedKey === 'claude' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    <span>{t('accessTokens.copy.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('accessTokens.copy.button')}</span>
                  </>
                )}
                <span className="sr-only">
                  {t('accessTokens.copy.claudeTargetSuffix')}
                </span>
              </Button>
            </div>
            <pre className="border-border bg-muted/40 text-foreground max-w-full overflow-x-auto rounded-md border p-3 font-mono text-xs leading-relaxed">
              <code>{claudeCommand}</code>
            </pre>
            {copyErrorKey === 'claude' && (
              <p role="status" className="text-muted-foreground text-xs">
                {t('accessTokens.copy.failed')}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-foreground text-sm font-medium">
                {t('accessTokens.instructions.jsonTitle')}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2.5 text-xs"
                onClick={() => void handleCopy('json', mcpJsonConfig)}
              >
                {copiedKey === 'json' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    <span>{t('accessTokens.copy.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('accessTokens.copy.button')}</span>
                  </>
                )}
                <span className="sr-only">{t('accessTokens.copy.jsonTargetSuffix')}</span>
              </Button>
            </div>
            <pre className="border-border bg-muted/40 text-foreground max-w-full overflow-x-auto rounded-md border p-3 font-mono text-xs leading-relaxed">
              <code>{mcpJsonConfig}</code>
            </pre>
            {copyErrorKey === 'json' && (
              <p role="status" className="text-muted-foreground text-xs">
                {t('accessTokens.copy.failed')}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(tokenToRevoke)}
        onOpenChange={(open) => {
          if (!open && !revokeToken.isPending) {
            setTokenToRevoke(null);
            setRevokeDialogError(null);
          }
        }}
      >
        <DialogContent
          role="alertdialog"
          closeLabel={t('common.close')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const triggerId = lastRevokeTriggerIdRef.current;
            const triggerButton =
              !revokedOnCloseRef.current && triggerId
                ? revokeButtonRefs.current.get(triggerId)
                : undefined;
            if (triggerButton && triggerButton.isConnected) {
              triggerButton.focus();
            } else {
              activeTokensHeadingRef.current?.focus();
            }
            lastRevokeTriggerIdRef.current = null;
            revokedOnCloseRef.current = false;
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('accessTokens.revokeDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('accessTokens.revokeDialog.description', {
                name: tokenToRevoke?.name ?? '',
              })}
            </DialogDescription>
          </DialogHeader>

          {revokeDialogError && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {revokeDialogError}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setTokenToRevoke(null);
                setRevokeDialogError(null);
              }}
              disabled={revokeToken.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmRevoke}
              disabled={revokeToken.isPending}
            >
              {revokeToken.isPending
                ? t('accessTokens.revokeDialog.revoking')
                : t('accessTokens.revokeDialog.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default AccessTokensPage;
