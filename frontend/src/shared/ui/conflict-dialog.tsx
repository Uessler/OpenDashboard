import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from './button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog';

export interface ConflictDialogProps {
  open: boolean;
  attemptedValue: string;
  description?: string;
  isReloading?: boolean;
  onReload: () => void;
  onCancel: () => void;
}

export function ConflictDialog({
  open,
  attemptedValue,
  description,
  isReloading = false,
  onReload,
  onCancel,
}: ConflictDialogProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const valueBoxRef = useRef<HTMLDivElement | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  function selectValueForManualCopy() {
    if (typeof window === 'undefined' || !valueBoxRef.current) {
      return;
    }
    const selection = window.getSelection();
    if (!selection) {
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(valueBoxRef.current);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function handleCopy() {
    setCopyFailed(false);
    if (!navigator.clipboard?.writeText) {
      setCopied(false);
      setCopyFailed(true);
      selectValueForManualCopy();
      return;
    }
    try {
      await navigator.clipboard.writeText(attemptedValue);
      setCopied(true);
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      selectValueForManualCopy();
    }
  }

  function resetCopyFeedback() {
    setCopied(false);
    setCopyFailed(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          resetCopyFeedback();
          onCancel();
        }
      }}
    >
      <DialogContent className="sm:max-w-md" closeLabel={t('common.close')}>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <DialogTitle>{t('conflict.dialog.title')}</DialogTitle>
          </div>
          <DialogDescription>
            {description ?? t('conflict.dialog.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">
              {t('conflict.dialog.attemptedValueLabel')}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2 text-xs"
              onClick={() => void handleCopy()}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>{t('conflict.dialog.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('conflict.dialog.copyButton')}</span>
                </>
              )}
            </Button>
          </div>
          <div
            ref={valueBoxRef}
            className="border-border bg-muted/40 text-foreground max-h-48 overflow-y-auto rounded-md border px-3 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap"
          >
            {attemptedValue}
          </div>
          {copyFailed && (
            <p role="status" className="text-muted-foreground text-xs">
              {t('conflict.dialog.copyFailed')}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              resetCopyFeedback();
              onCancel();
            }}
            disabled={isReloading}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              resetCopyFeedback();
              onReload();
            }}
            disabled={isReloading}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('conflict.dialog.reloadButton')}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
