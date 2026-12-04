import { type ChangeEvent, type DragEvent, useRef, useState } from 'react';
import { Download, Paperclip, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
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

interface TaskAttachmentsSectionProps {
  taskId: string;
  boardId: string;
  currentUserId?: string;
  myRole?: TeamRole;
}

export function TaskAttachmentsSection({
  taskId,
  boardId,
  currentUserId,
  myRole,
}: TaskAttachmentsSectionProps) {
  const { t, i18n } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<Attachment | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const {
    data: attachments,
    isPending,
    isError,
    error,
    refetch,
  } = useTaskAttachments(taskId);
  const uploadAttachment = useUploadAttachment(boardId, taskId);
  const deleteAttachment = useDeleteAttachment(boardId, taskId);

  const list = attachments ?? [];

  function canDeleteAttachment(attachment: Attachment): boolean {
    return Boolean(
      currentUserId === attachment.uploader.id ||
      myRole === 'OWNER' ||
      myRole === 'ADMIN',
    );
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
        <p className="text-muted-foreground/80 text-[11px]">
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
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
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
        <ul className="divide-border/60 border-border divide-y rounded-lg border">
          {list.map((attachment) => {
            const downloadUrl = getAttachmentDownloadUrl(attachment.id);
            const canDelete = canDeleteAttachment(attachment);

            return (
              <li
                key={attachment.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Paperclip
                    className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <a
                      href={downloadUrl}
                      download={attachment.fileName}
                      className="text-foreground hover:text-primary focus-visible:ring-ring block truncate rounded-sm text-xs font-medium focus-visible:ring-2 focus-visible:outline-none"
                    >
                      {attachment.fileName}
                    </a>
                    <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-[11px]">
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
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    asChild
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-foreground h-7 w-7"
                  >
                    <a
                      href={downloadUrl}
                      download={attachment.fileName}
                      aria-label={t('tasks.attachments.downloadLabel', {
                        fileName: attachment.fileName,
                      })}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                  {canDelete && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive h-7 w-7"
                      aria-label={t('tasks.attachments.deleteLabel', {
                        fileName: attachment.fileName,
                      })}
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(attachment);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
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
