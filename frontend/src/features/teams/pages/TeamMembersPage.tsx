import { useState } from 'react';
import { LogOut, Trash2, UserMinus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { formatShortDate } from '@/shared/lib/formatDate';
import { getInitials } from '@/shared/lib/initials';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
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
  type Invitation,
  type Member,
  type TeamRole,
  useCreateInvitation,
  useRemoveTeamMember,
  useRevokeInvitation,
  useTeam,
  useTeamInvitations,
  useTeamMembers,
  useUpdateMemberRole,
} from '../api/teamsApi';
import { ConfirmActionDialog } from '../components/ConfirmActionDialog';
import { InviteMemberForm } from '../components/InviteMemberForm';
import { RoleBadge } from '../components/RoleBadge';

const ALL_ROLES: TeamRole[] = ['OWNER', 'ADMIN', 'MEMBER'];

export function TeamMembersPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { teamId } = useParams<{ teamId: string }>();

  const { data: currentUser } = useCurrentUser();
  const {
    data: team,
    isPending: isTeamPending,
    isError: isTeamError,
    error: teamError,
    refetch: refetchTeam,
    isFetching: isRefetchingTeam,
  } = useTeam(teamId);

  const canManageInvitations = team?.myRole === 'OWNER' || team?.myRole === 'ADMIN';
  const canInviteOwner = team?.myRole === 'OWNER';
  const canChangeRoles = team?.myRole === 'OWNER';

  const {
    data: members,
    isPending: isMembersPending,
    isError: isMembersError,
    error: membersError,
    refetch: refetchMembers,
  } = useTeamMembers(team?.id);

  const {
    data: invitations,
    isPending: isInvitationsPending,
    isError: isInvitationsError,
    error: invitationsError,
    refetch: refetchInvitations,
    isFetching: isRefetchingInvitations,
  } = useTeamInvitations(team?.id, Boolean(canManageInvitations));

  const resolvedTeamId = team?.id ?? teamId ?? '';
  const createInvitation = useCreateInvitation(resolvedTeamId);
  const updateMemberRole = useUpdateMemberRole(resolvedTeamId);
  const removeMember = useRemoveTeamMember(resolvedTeamId);
  const revokeInvitation = useRevokeInvitation(resolvedTeamId);

  const [lastInvitedEmail, setLastInvitedEmail] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null);
  const [removeDialogError, setRemoveDialogError] = useState<string | null>(null);
  const [invitationToRevoke, setInvitationToRevoke] = useState<Invitation | null>(null);
  const [revokeDialogError, setRevokeDialogError] = useState<string | null>(null);

  if (isTeamPending) {
    return (
      <div className="space-y-8">
        <div className="space-y-2.5">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  if (isTeamError || !team) {
    if (teamError instanceof ApiError && teamError.status === 404) {
      return (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-base font-semibold">
                {t('teams.overview.notFoundTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('teams.overview.notFoundDescription')}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/">{t('teams.overview.backToTeams')}</Link>
            </Button>
          </CardContent>
        </Card>
      );
    }

    const translated = translateApiError(teamError, t);
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center" role="alert">
          <p className="text-muted-foreground text-sm">{translated.message}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refetchTeam()}
            disabled={isRefetchingTeam}
          >
            {t('common.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  function canRemoveOtherMember(target: Member): boolean {
    if (!team) {
      return false;
    }
    if (team.myRole === 'OWNER') {
      return true;
    }
    if (team.myRole === 'ADMIN') {
      return target.role === 'MEMBER';
    }
    return false;
  }

  function handleRoleChange(member: Member, nextRole: TeamRole) {
    if (member.role === nextRole) {
      return;
    }
    setRoleError(null);
    updateMemberRole.mutate(
      { userId: member.userId, role: nextRole },
      {
        onError: (err) => {
          setRoleError(translateApiError(err, t).message);
        },
      },
    );
  }

  function handleConfirmRemoveMember() {
    if (!memberToRemove) {
      return;
    }
    const isSelf = memberToRemove.userId === currentUser?.id;
    setRemoveDialogError(null);

    removeMember.mutate(
      { userId: memberToRemove.userId, isSelf },
      {
        onSuccess: () => {
          setMemberToRemove(null);
          if (isSelf) {
            void navigate('/', { replace: true });
          }
        },
        onError: (err) => {
          setRemoveDialogError(translateApiError(err, t).message);
        },
      },
    );
  }

  function handleConfirmRevokeInvitation() {
    if (!invitationToRevoke) {
      return;
    }
    setRevokeDialogError(null);

    revokeInvitation.mutate(invitationToRevoke.id, {
      onSuccess: () => {
        setInvitationToRevoke(null);
      },
      onError: (err) => {
        setRevokeDialogError(translateApiError(err, t).message);
      },
    });
  }

  const isRemovingSelf =
    Boolean(memberToRemove) && memberToRemove?.userId === currentUser?.id;
  const pendingInvitations = (invitations ?? []).filter(
    (invitation) => invitation.status === 'PENDING',
  );

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-foreground text-3xl font-semibold tracking-tight">
          {t('teams.members.title')}
        </h1>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t('teams.members.subtitle', { teamName: team.name })}
        </p>
      </div>

      {canManageInvitations && (
        <InviteMemberForm
          canInviteOwner={canInviteOwner}
          isPending={createInvitation.isPending}
          error={createInvitation.error}
          successEmail={lastInvitedEmail}
          onResetFeedback={() => {
            if (lastInvitedEmail) {
              setLastInvitedEmail(null);
            }
            if (createInvitation.error) {
              createInvitation.reset();
            }
          }}
          onSubmit={(payload, onFormSuccess) => {
            setLastInvitedEmail(null);
            createInvitation.mutate(payload, {
              onSuccess: (created) => {
                setLastInvitedEmail(created.email);
                onFormSuccess();
              },
            });
          }}
        />
      )}

      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <CardTitle>{t('teams.members.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {roleError && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {roleError}
            </div>
          )}

          {isMembersPending ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : isMembersError ? (
            <div
              className="flex flex-col items-center gap-3 py-6 text-center"
              role="alert"
            >
              <p className="text-muted-foreground text-sm">
                {translateApiError(membersError, t).message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetchMembers()}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('teams.members.table.member')}</TableHead>
                  <TableHead>{t('teams.members.table.role')}</TableHead>
                  <TableHead className="hidden sm:table-cell">
                    {t('teams.members.table.joinedAt')}
                  </TableHead>
                  <TableHead className="text-right">
                    {t('teams.members.table.actions')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(members ?? []).map((member) => {
                  const isSelf = member.userId === currentUser?.id;
                  const canRemove = !isSelf && canRemoveOtherMember(member);

                  return (
                    <TableRow key={member.userId}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            {member.avatarUrl ? (
                              <AvatarImage
                                src={member.avatarUrl}
                                alt={t('auth.menu.avatarAlt', { name: member.name })}
                                referrerPolicy="no-referrer"
                              />
                            ) : null}
                            <AvatarFallback>{getInitials(member.name)}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-foreground truncate font-medium">
                                {member.name}
                              </span>
                              {isSelf && (
                                <Badge variant="secondary">
                                  {t('teams.members.table.youBadge')}
                                </Badge>
                              )}
                            </div>
                            <p className="text-muted-foreground truncate text-xs">
                              {member.email}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        {canChangeRoles ? (
                          <Select
                            value={member.role}
                            onValueChange={(value) =>
                              handleRoleChange(member, value as TeamRole)
                            }
                            disabled={updateMemberRole.isPending}
                          >
                            <SelectTrigger
                              className="h-8 w-32 text-xs"
                              aria-label={t('teams.members.roleSelectLabel', {
                                name: member.name,
                              })}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ALL_ROLES.map((roleOption) => (
                                <SelectItem key={roleOption} value={roleOption}>
                                  {t(`teams.roles.${roleOption}`)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <RoleBadge role={member.role} />
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden text-xs sm:table-cell">
                        {formatShortDate(member.joinedAt, i18n.language)}
                      </TableCell>
                      <TableCell className="text-right">
                        {isSelf ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              setRemoveDialogError(null);
                              setMemberToRemove(member);
                            }}
                          >
                            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t('teams.members.leaveButton')}</span>
                          </Button>
                        ) : canRemove ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              setRemoveDialogError(null);
                              setMemberToRemove(member);
                            }}
                          >
                            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t('teams.members.removeButton')}</span>
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canManageInvitations && (
        <Card className="overflow-hidden">
          <CardHeader className="pb-3">
            <CardTitle>{t('teams.members.invitations.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            {isInvitationsPending ? (
              <Skeleton className="h-16 w-full" />
            ) : isInvitationsError ? (
              <div
                className="flex flex-col items-center gap-3 py-6 text-center"
                role="alert"
              >
                <p className="text-muted-foreground text-sm">
                  {translateApiError(invitationsError, t).message}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isRefetchingInvitations}
                  onClick={() => void refetchInvitations()}
                >
                  {t('common.retry')}
                </Button>
              </div>
            ) : pendingInvitations.length === 0 ? (
              <p className="text-muted-foreground py-4 text-sm">
                {t('teams.members.invitations.empty')}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t('teams.members.invitations.email')}</TableHead>
                    <TableHead>{t('teams.members.invitations.role')}</TableHead>
                    <TableHead className="hidden sm:table-cell">
                      {t('teams.members.invitations.expiresAt')}
                    </TableHead>
                    <TableHead className="text-right">
                      {t('teams.members.invitations.actions')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingInvitations.map((invitation) => (
                    <TableRow key={invitation.id}>
                      <TableCell className="text-foreground font-medium">
                        {invitation.email}
                      </TableCell>
                      <TableCell>
                        <RoleBadge role={invitation.role} />
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden text-xs sm:table-cell">
                        {formatShortDate(invitation.expiresAt, i18n.language)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => {
                            setRevokeDialogError(null);
                            setInvitationToRevoke(invitation);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('teams.members.invitations.revokeButton')}</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <ConfirmActionDialog
        open={Boolean(memberToRemove)}
        onOpenChange={(open) => {
          if (!open) {
            setMemberToRemove(null);
            setRemoveDialogError(null);
          }
        }}
        title={
          isRemovingSelf
            ? t('teams.members.leaveDialog.title')
            : t('teams.members.removeDialog.title')
        }
        description={
          isRemovingSelf
            ? t('teams.members.leaveDialog.description', { teamName: team.name })
            : t('teams.members.removeDialog.description', {
                name: memberToRemove?.name ?? '',
                teamName: team.name,
              })
        }
        confirmLabel={
          isRemovingSelf
            ? t('teams.members.leaveDialog.confirm')
            : t('teams.members.removeDialog.confirm')
        }
        isPending={removeMember.isPending}
        errorMessage={removeDialogError}
        onConfirm={handleConfirmRemoveMember}
      />

      <ConfirmActionDialog
        open={Boolean(invitationToRevoke)}
        onOpenChange={(open) => {
          if (!open) {
            setInvitationToRevoke(null);
            setRevokeDialogError(null);
          }
        }}
        title={t('teams.members.invitations.revokeDialog.title')}
        description={t('teams.members.invitations.revokeDialog.description', {
          email: invitationToRevoke?.email ?? '',
        })}
        confirmLabel={t('teams.members.invitations.revokeDialog.confirm')}
        isPending={revokeInvitation.isPending}
        errorMessage={revokeDialogError}
        onConfirm={handleConfirmRevokeInvitation}
      />
    </div>
  );
}

export default TeamMembersPage;
