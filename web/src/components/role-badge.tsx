import { ROLE_INFO } from '@shared/engine/constants.ts';
import type { Role } from '@shared/engine/types.ts';
import { Badge, type BadgeVariant } from '@/components/ui/badge.tsx';

const VARIANT: Record<(typeof ROLE_INFO)[Role]['kind'], BadgeVariant> = { wolf: 'wolf', god: 'god', villager: 'villager' };

export function RoleBadge({ role }: { role: Role }) {
  return <Badge variant={VARIANT[ROLE_INFO[role].kind]}>{ROLE_INFO[role].name}</Badge>;
}
