import { useTranslation } from 'react-i18next';
import { Badge } from '@/shared/ui/badge';
import type { TeamRole } from '../api/teamsApi';

interface RoleBadgeProps {
  role: TeamRole;
}

const ROLE_VARIANT = {
  OWNER: 'accent',
  ADMIN: 'secondary',
  MEMBER: 'outline',
} as const;

export function RoleBadge({ role }: RoleBadgeProps) {
  const { t } = useTranslation();

  return <Badge variant={ROLE_VARIANT[role]}>{t(`teams.roles.${role}`)}</Badge>;
}
