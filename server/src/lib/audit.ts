import { prisma } from './prisma.js';

export interface AuditEntry {
  restaurantId: string;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
}

/** Records a sensitive workspace action in the AuditLog collection. */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        restaurantId: entry.restaurantId,
        actorId: entry.actorId ?? null,
        actorName: entry.actorName,
        actorRole: entry.actorRole,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? '',
        details: entry.details ?? '',
      },
    });
  } catch (error) {
    console.error('Audit log write failed:', error instanceof Error ? error.message : error);
  }
}
