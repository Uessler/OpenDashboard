import { type FormEvent, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '@/features/auth/api/authApi';
import type { Label, Status } from '@/features/boards/api/boardsApi';
import { getLabelColorStyle } from '@/features/boards/lib/labelColors';
import { PRIORITY_VALUES } from '@/features/boards/lib/priorityMeta';
import {
  CreateTaskHooksSection,
  type DraftHookItem,
} from '@/features/hooks/components/CreateTaskHooksSection';
import {
  type HookDraft,
  toHookInput,
  validateHookDraft,
} from '@/features/hooks/lib/hookDraft';
import type { Member } from '@/features/teams/api/teamsApi';
import { translateApiError } from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label as FormLabel } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import {
  type TaskCreateRequest,
  type TaskPriority,
  useCreateTask,
} from '../api/tasksApi';

const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 20_000;
const UNASSIGNED_SENTINEL = '__unassigned__';

interface CreateTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string;
  teamId?: string;
  statuses: Status[];
  labels: Label[];
  members: Member[];
  defaultStatusId?: string;
}

function CreateTaskForm({
  boardId,
  teamId,
  statuses,
  labels,
  members,
  defaultStatusId,
  onClose,
}: Omit<CreateTaskDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const { t } = useTranslation();
  const titleId = useId();
  const descId = useId();
  const dueDateId = useId();
  const nextHookKeyRef = useRef(0);
  const { data: currentUser } = useCurrentUser();
  const createTask = useCreateTask(boardId, teamId);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [statusId, setStatusId] = useState(defaultStatusId ?? statuses[0]?.id ?? '');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [assigneeId, setAssigneeId] = useState<string>(UNASSIGNED_SENTINEL);
  const [dueDate, setDueDate] = useState('');
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [hooksExpanded, setHooksExpanded] = useState(false);
  const [hookItems, setHookItems] = useState<DraftHookItem[]>([]);
  const [hookErrors, setHookErrors] = useState<Record<string, string | null>>({});
  const [clientError, setClientError] = useState<string | null>(null);

  const apiError = createTask.error ? translateApiError(createTask.error, t) : null;
  const titleError = clientError ?? apiError?.fieldErrors.title;

  function toggleLabel(labelId: string) {
    setSelectedLabelIds((prev) =>
      prev.includes(labelId) ? prev.filter((id) => id !== labelId) : [...prev, labelId],
    );
  }

  function handleAddHook(draft: HookDraft) {
    nextHookKeyRef.current += 1;
    const key = `draft-${nextHookKeyRef.current}`;
    setHookItems((prev) => [...prev, { key, draft }]);
  }

  function handleUpdateHook(key: string, next: HookDraft) {
    setHookItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, draft: next } : item)),
    );
    setHookErrors((prev) => (prev[key] ? { ...prev, [key]: null } : prev));
  }

  function handleRemoveHook(key: string) {
    setHookItems((prev) => prev.filter((item) => item.key !== key));
    setHookErrors((prev) => {
      if (!(key in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setClientError(t('tasks.fields.validationTitleRequired'));
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setClientError(
        t('tasks.fields.validationTitleMaxLength', { max: MAX_TITLE_LENGTH }),
      );
      return;
    }

    const nextHookErrors: Record<string, string | null> = {};
    let hasInvalidHook = false;
    for (const item of hookItems) {
      const error = validateHookDraft(item.draft, t);
      if (error) {
        nextHookErrors[item.key] = error;
        hasInvalidHook = true;
      }
    }

    if (hasInvalidHook) {
      setHookErrors(nextHookErrors);
      setHooksExpanded(true);
      return;
    }

    setClientError(null);
    setHookErrors({});

    const payload: TaskCreateRequest = {
      title: trimmedTitle,
      priority,
      ...(statusId ? { statusId } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(assigneeId !== UNASSIGNED_SENTINEL ? { assigneeId } : {}),
      ...(dueDate ? { dueDate } : {}),
      ...(selectedLabelIds.length > 0 ? { labelIds: selectedLabelIds } : {}),
      ...(hookItems.length > 0
        ? { hooks: hookItems.map((item) => toHookInput(item.draft)) }
        : {}),
    };

    createTask.mutate(payload, {
      onSuccess: () => {
        onClose();
      },
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>{t('tasks.createModal.title')}</DialogTitle>
        <DialogDescription>{t('tasks.createModal.description')}</DialogDescription>
      </DialogHeader>

      {apiError && !apiError.fieldErrors.title && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
        >
          {apiError.message}
        </div>
      )}

      <div className="space-y-1.5">
        <FormLabel htmlFor={titleId}>{t('tasks.fields.title')}</FormLabel>
        <Input
          id={titleId}
          name="title"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            if (clientError) setClientError(null);
          }}
          maxLength={MAX_TITLE_LENGTH}
          placeholder={t('tasks.fields.titlePlaceholder')}
          aria-invalid={Boolean(titleError)}
          disabled={createTask.isPending}
          autoFocus
        />
        {titleError && <p className="text-destructive text-xs">{titleError}</p>}
      </div>

      <div className="space-y-1.5">
        <FormLabel htmlFor={descId}>{t('tasks.fields.description')}</FormLabel>
        <Textarea
          id={descId}
          name="description"
          rows={3}
          maxLength={MAX_DESCRIPTION_LENGTH}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={t('tasks.fields.descriptionPlaceholder')}
          disabled={createTask.isPending}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <FormLabel>{t('tasks.fields.status')}</FormLabel>
          <Select
            value={statusId}
            onValueChange={setStatusId}
            disabled={createTask.isPending}
          >
            <SelectTrigger aria-label={t('tasks.fields.status')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statuses.map((status) => (
                <SelectItem key={status.id} value={status.id}>
                  {status.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <FormLabel>{t('tasks.fields.priority')}</FormLabel>
          <Select
            value={priority}
            onValueChange={(value) => setPriority(value as TaskPriority)}
            disabled={createTask.isPending}
          >
            <SelectTrigger aria-label={t('tasks.fields.priority')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITY_VALUES.map((item) => (
                <SelectItem key={item} value={item}>
                  {t(`tasks.priorities.${item}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <FormLabel>{t('tasks.fields.assignee')}</FormLabel>
          <Select
            value={assigneeId}
            onValueChange={setAssigneeId}
            disabled={createTask.isPending}
          >
            <SelectTrigger aria-label={t('tasks.fields.assignee')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED_SENTINEL}>
                {t('tasks.fields.unassigned')}
              </SelectItem>
              {members.map((member) => (
                <SelectItem key={member.userId} value={member.userId}>
                  {member.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <FormLabel htmlFor={dueDateId}>{t('tasks.fields.dueDate')}</FormLabel>
          <Input
            id={dueDateId}
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
            disabled={createTask.isPending}
          />
        </div>
      </div>

      {labels.length > 0 && (
        <div className="space-y-2">
          <FormLabel>{t('tasks.fields.labels')}</FormLabel>
          <div className="flex flex-wrap gap-1.5">
            {labels.map((label) => {
              const selected = selectedLabelIds.includes(label.id);
              const style = getLabelColorStyle(label.color);
              return (
                <button
                  key={label.id}
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  disabled={createTask.isPending}
                  onClick={() => toggleLabel(label.id)}
                  className={cn(
                    'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all focus-visible:ring-2 focus-visible:outline-none',
                    selected
                      ? cn(style.pill, 'ring-primary/40 ring-1')
                      : 'border-border bg-card text-muted-foreground hover:bg-muted',
                  )}
                >
                  <span
                    className={cn('h-1.5 w-1.5 rounded-full', style.dot)}
                    aria-hidden="true"
                  />
                  <span>{label.name}</span>
                  {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <CreateTaskHooksSection
        expanded={hooksExpanded}
        onExpandedChange={setHooksExpanded}
        items={hookItems}
        itemErrors={hookErrors}
        statuses={statuses}
        members={members}
        currentUserId={currentUser?.id}
        disabled={createTask.isPending}
        onAdd={handleAddHook}
        onUpdate={handleUpdateHook}
        onRemove={handleRemoveHook}
      />

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={createTask.isPending}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={createTask.isPending}>
          {createTask.isPending ? t('common.creating') : t('tasks.createModal.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CreateTaskDialog({
  open,
  onOpenChange,
  ...props
}: CreateTaskDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-lg overflow-y-auto"
        closeLabel={t('common.close')}
      >
        {open && <CreateTaskForm {...props} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
