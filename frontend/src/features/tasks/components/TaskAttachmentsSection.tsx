import {
  type ChangeEvent,
  type DragEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Download,
  File,
  FileCode,
  FileText,
  Image as ImageIcon,
  Music,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import type { TeamRole } from '@/features/teams/api/teamsApi';
import { ConfirmActionDialog } from '@/features/teams/components/ConfirmActionDialog';
import { translateApiError } from '@/shared/api/problemDetail';
import { formatDateTime } from '@/shared/lib/formatDate';
import { formatFileSize, MAX_ATTACHMENT_SIZE_BYTES } from '@/shared/lib/formatFileSize';
import { formatRelativeTime } from '@/shared/lib/formatRelativeTime';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  type Attachment,
  getAttachmentDownloadUrl,
  useDeleteAttachment,
  useTaskAttachments,
  useUploadAttachment,
} from '../api/tasksApi';
import {
  type AttachmentPreviewKind,
  getAttachmentExtensionLabel,
  getAttachmentPreviewKind,
} from '../lib/attachmentPreview';

const LazyAttachmentViewer = lazy(() => import('./AttachmentViewer'));

interface TaskAttachmentsSectionProps {
  taskId: string;
  boardId: string;
  teamId?: string;
  currentUserId?: string;
  myRole?: TeamRole;
}

function readPreviewAttachmentId(state: unknown): string | null {
  if (!state || typeof state !== 'object') {
    return null;
  }
  const value = (state as Record<string, unknown>).attachmentPreview;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function buildStateRecord(state: unknown): Record<string, unknown> {
  if (!state || typeof state !== 'object') {
    return {};
  }
  return { ...(state as Record<string, unknown>) };
}

function AttachmentTypeGlyph({ kind }: { kind: AttachmentPreviewKind }) {
  switch (kind) {
    case 'pdf':
      return <FileText className="h-8 w-8 text-red-700/80" aria-hidden="true" />;
    case 'video':
      return (
        <span
          aria-hidden="true"
          className="bg-foreground/85 text-background flex h-10 w-10 items-center justify-center rounded-full"
        >
          <Play className="ml-0.5 h-5 w-5 fill-current" />
        </span>
      );
    case 'audio':
      return <Music className="text-primary h-8 w-8" aria-hidden="true" />;
    case 'text':
      return <FileCode className="text-muted-foreground h-8 w-8" aria-hidden="true" />;
    case 'image':
      return <ImageIcon className="text-muted-foreground h-8 w-8" aria-hidden="true" />;
    case 'none':
      return <File className="text-muted-foreground h-8 w-8" aria-hidden="true" />;
  }
}

export function TaskAttachmentsSection({
  taskId,
  boardId,
  teamId,
  currentUserId,
  myRole,
}: TaskAttachmentsSectionProps) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewTriggerRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lastOpenedAttachmentIdRef = useRef<string | null>(null);
  const isClosingViewerRef = useRef(false);
  const wasViewerOpenRef = useRef(false);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<Attachment | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(() => new Set());

  const {
    data: attachments,
    isPending,
    isError,
    error,
    refetch,
  } = useTaskAttachments(taskId);
  const uploadAttachment = useUploadAttachment(boardId, taskId, teamId);
  const deleteAttachment = useDeleteAttachment(boardId, taskId, teamId);

  const list = attachments ?? [];
  const activePreviewId = readPreviewAttachmentId(location.state);
  const activeAttachment = activePreviewId
    ? list.find((item) => item.id === activePreviewId)
    : undefined;
  const isViewerOpen = Boolean(activeAttachment);

  // Reset double-close guard whenever the router location updates.
  useEffect(() => {
    isClosingViewerRef.current = false;
  }, [location.key, activePreviewId]);

  // If the previewed attachment disappeared (e.g. deleted remotely), clear stale state without going back.
  useEffect(() => {
    if (
      attachments !== undefined &&
      activePreviewId &&
      !activeAttachment &&
      !isClosingViewerRef.current
    ) {
      const nextState = buildStateRecord(location.state);
      delete nextState.attachmentPreview;
      void navigate(
        {
          pathname: location.pathname,
          search: location.search,
          hash: location.hash,
        },
        {
          replace: true,
          state: Object.keys(nextState).length > 0 ? nextState : null,
        },
      );
    }
  }, [
    activeAttachment,
    activePreviewId,
    attachments,
    location.hash,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ]);

  // Restore focus to the attachment card button when the viewer closes.
  useEffect(() => {
    if (wasViewerOpenRef.current && !isViewerOpen) {
      const targetId = lastOpenedAttachmentIdRef.current;
      if (targetId) {
        previewTriggerRefs.current.get(targetId)?.focus({ preventScroll: true });
      }
    }
    wasViewerOpenRef.current = isViewerOpen;
  }, [isViewerOpen]);

  const handleOpenPreview = useCallback(
    (attachmentId: string) => {
      isClosingViewerRef.current = false;
      lastOpenedAttachmentIdRef.current = attachmentId;
      const nextState = {
        ...buildStateRecord(location.state),
        attachmentPreview: attachmentId,
      };
      void navigate(
        {
          pathname: location.pathname,
          search: location.search,
          hash: location.hash,
        },
        { state: nextState },
      );
    },
    [location.hash, location.pathname, location.search, location.state, navigate],
  );

  const handleSelectPreview = useCallback(
    (attachmentId: string) => {
      lastOpenedAttachmentIdRef.current = attachmentId;
      const nextState = {
        ...buildStateRecord(location.state),
        attachmentPreview: attachmentId,
      };
      void navigate(
        {
          pathname: location.pathname,
          search: location.search,
          hash: location.hash,
        },
        { replace: true, state: nextState },
      );
    },
    [location.hash, location.pathname, location.search, location.state, navigate],
  );

  const handleClosePreview = useCallback(() => {
    if (!isViewerOpen || isClosingViewerRef.current) {
      return;
    }
    isClosingViewerRef.current = true;
    void navigate(-1);
  }, [isViewerOpen, navigate]);

  function canDeleteAttachment(attachment: Attachment): boolean {
    return Boolean(
      currentUserId === attachment.uploader.id ||
      myRole === 'OWNER' ||
      myRole === 'ADMIN',
    );
  }

  function markImageFailed(attachmentId: string) {
    setFailedImageIds((prev) => {
      if (prev.has(attachmentId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(attachmentId);
      return next;
    });
  }

  async function processFiles(files: FileList | File[]) {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) {
      return;
    }
    setUploadErrors([]);
    const errors: string[] = [];

    for (const file of fileArray) {
      if (file.size === 0) {
        errors.push(
          t('tasks.attachments.fileError', {
            fileName: file.name,
            message: t('errors.codes.attachment.empty'),
          }),
        );
        continue;
      }
      if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
        errors.push(
          t('tasks.attachments.fileError', {
            fileName: file.name,
            message: t('errors.codes.attachment.too_large'),
          }),
        );
        continue;
      }
      try {
        await uploadAttachment.mutateAsync(file);
      } catch (err) {
        errors.push(
          t('tasks.attachments.fileError', {
            fileName: file.name,
            message: translateApiError(err, t).message,
          }),
        );
        break;
      }
    }

    if (errors.length > 0) {
      setUploadErrors(errors);
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) {
      void processFiles(event.target.files);
    }
    event.target.value = '';
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!isDraggingOver) {
      setIsDraggingOver(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsDraggingOver(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingOver(false);
    if (event.dataTransfer.files) {
      void processFiles(event.dataTransfer.files);
    }
  }

  return (
    <section aria-labelledby="task-attachments-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3
          id="task-attachments-heading"
          className="text-foreground text-sm font-semibold"
        >
          {t('tasks.attachments.title')}
        </h3>
        {list.length > 0 && (
          <span className="text-muted-foreground text-xs font-medium tabular-nums">
            {list.length}
          </span>
        )}
      </div>

      {/* Drag-and-drop zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'border-border bg-muted/25 flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-4 text-center transition-colors',
          isDraggingOver && 'border-primary bg-accent/30',
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="sr-only"
          aria-label={t('tasks.attachments.chooseFileButton')}
          onChange={handleFileInputChange}
          disabled={uploadAttachment.isPending}
        />
        <Upload className="text-muted-foreground h-4 w-4" aria-hidden="true" />
        <p className="text-muted-foreground text-xs">
          {uploadAttachment.isPending ? (
            <span>{t('tasks.attachments.uploading')}</span>
          ) : (
            <>
              <span>{t('tasks.attachments.dropzonePrompt')} </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-primary focus-visible:ring-ring cursor-pointer font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
              >
                {t('tasks.attachments.chooseFileButton')}
              </button>
            </>
          )}
        </p>
        <p className="text-muted-foreground text-[11px]">
          {t('tasks.attachments.maxSizeHint')}
        </p>
      </div>

      {uploadErrors.length > 0 && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive space-y-1 rounded-lg border px-3 py-2 text-xs"
        >
          {uploadErrors.map((message, index) => (
            <p key={`${index}-${message}`}>{message}</p>
          ))}
        </div>
      )}

      {isPending ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Skeleton className="h-44 w-full rounded-lg" />
          <Skeleton className="h-44 w-full rounded-lg" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="border-border flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
        >
          <span className="text-muted-foreground">
            {translateApiError(error, t).message}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : list.length === 0 ? (
        <p className="text-muted-foreground text-xs">{t('tasks.attachments.empty')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {list.map((attachment) => {
            const downloadUrl = getAttachmentDownloadUrl(attachment.id);
            const canDelete = canDeleteAttachment(attachment);
            const kind = getAttachmentPreviewKind(attachment);
            const extensionLabel = getAttachmentExtensionLabel(attachment);
            const showImageThumb = kind === 'image' && !failedImageIds.has(attachment.id);

            return (
              <li
                key={attachment.id}
                className="border-border bg-card flex min-w-0 flex-col overflow-hidden rounded-lg border"
              >
                <button
                  ref={(node) => {
                    if (node) {
                      previewTriggerRefs.current.set(attachment.id, node);
                    } else {
                      previewTriggerRefs.current.delete(attachment.id);
                    }
                  }}
                  type="button"
                  onClick={() => handleOpenPreview(attachment.id)}
                  className="group border-border/60 bg-muted/40 hover:bg-muted/70 focus-visible:ring-ring relative flex h-28 w-full cursor-pointer flex-col items-center justify-center gap-1.5 overflow-hidden border-b transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span className="sr-only">
                    {t('tasks.attachments.previewLabel', {
                      fileName: attachment.fileName,
                    })}
                  </span>

                  {showImageThumb ? (
                    <img
                      src={downloadUrl}
                      loading="lazy"
                      decoding="async"
                      alt=""
                      onError={() => markImageFailed(attachment.id)}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                    />
                  ) : (
                    <>
                      <AttachmentTypeGlyph kind={kind} />
                      {extensionLabel && (
                        <span
                          aria-hidden="true"
                          className="text-muted-foreground bg-card/80 border-border/80 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide uppercase"
                        >
                          {extensionLabel}
                        </span>
                      )}
                    </>
                  )}
                </button>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 p-2.5">
                  <div className="min-w-0 space-y-1">
                    <a
                      href={downloadUrl}
                      download={attachment.fileName}
                      title={attachment.fileName}
                      className="text-foreground hover:text-primary focus-visible:ring-ring block truncate rounded-sm text-xs font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      {attachment.fileName}
                    </a>
                    <p className="text-muted-foreground flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px]">
                      <span className="tabular-nums">
                        {formatFileSize(attachment.size, i18n.language)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        {t('tasks.attachments.uploadedBy', {
                          name: attachment.uploader.name,
                        })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <time
                        dateTime={attachment.createdAt}
                        title={formatDateTime(attachment.createdAt, i18n.language)}
                      >
                        {formatRelativeTime(attachment.createdAt, i18n.language)}
                      </time>
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    <Button
                      asChild
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-foreground h-9 w-9"
                    >
                      <a
                        href={downloadUrl}
                        download={attachment.fileName}
                        aria-label={t('tasks.attachments.downloadLabel', {
                          fileName: attachment.fileName,
                        })}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </a>
                    </Button>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive h-9 w-9"
                        aria-label={t('tasks.attachments.deleteLabel', {
                          fileName: attachment.fileName,
                        })}
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete(attachment);
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {isViewerOpen && activeAttachment && (
        <Suspense
          fallback={
            <div
              role="status"
              className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/95 text-zinc-100"
            >
              <div
                className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-100 motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span className="sr-only">{t('tasks.attachments.viewer.loading')}</span>
            </div>
          }
        >
          <LazyAttachmentViewer
            attachments={list}
            activeAttachmentId={activeAttachment.id}
            onSelectAttachment={handleSelectPreview}
            onClose={handleClosePreview}
          />
        </Suspense>
      )}

      <ConfirmActionDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
            setDeleteError(null);
          }
        }}
        title={t('tasks.attachments.deleteDialogTitle')}
        description={t('tasks.attachments.deleteDialogDescription', {
          fileName: pendingDelete?.fileName ?? '',
        })}
        confirmLabel={t('tasks.attachments.deleteConfirm')}
        isPending={deleteAttachment.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!pendingDelete) {
            return;
          }
          setDeleteError(null);
          deleteAttachment.mutate(pendingDelete.id, {
            onSuccess: () => {
              setPendingDelete(null);
            },
            onError: (err) => {
              setDeleteError(translateApiError(err, t).message);
            },
          });
        }}
      />
    </section>
  );
}
