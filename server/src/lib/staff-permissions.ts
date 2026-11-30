import type { NextFunction, Request, Response } from 'express';
import { prisma } from './prisma.js';

export const ALL_MODULE_PERMISSIONS = [
  'Overview',
  'Floor',
  'Kitchen',
  'Orders',
  'Menu',
  'Inventory',
  'Billing',
  'Team',
  'Reports',
  'Website',
] as const;

export type ModulePermission = (typeof ALL_MODULE_PERMISSIONS)[number];

export function defaultPermissionsForRole(role: string): ModulePermission[] {
  if (['hotel-superadmin', 'hotel-admin', 'admin'].includes(role)) {
    return [...ALL_MODULE_PERMISSIONS];
  }
  if (role === 'manager') {
    return ['Overview', 'Floor', 'Kitchen', 'Orders', 'Menu', 'Inventory', 'Billing', 'Team', 'Reports'];
  }
  if (role === 'kitchen') {
    return ['Overview', 'Kitchen', 'Orders', 'Inventory'];
  }
  return ['Overview', 'Floor', 'Orders', 'Billing', 'Team'];
}

export function sanitizePermissions(list: unknown): ModulePermission[] {
  if (!Array.isArray(list)) return [];
  const valid = new Set<string>(ALL_MODULE_PERMISSIONS);
  return [...new Set(list.map((v) => String(v)).filter((v): v is ModulePermission => valid.has(v)))];
}

export async function getStaffPermissionsMap(restaurantId: string): Promise<Map<string, ModulePermission[]>> {
  const map = new Map<string, ModulePermission[]>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Staff',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { permissions: 1 },
    })) as { cursor?: { firstBatch?: Array<{ _id?: { $oid?: string }; permissions?: unknown }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id && Array.isArray(doc.permissions) && doc.permissions.length > 0) {
        map.set(id, sanitizePermissions(doc.permissions));
      }
    }
  } catch {
    // ignore
  }
  return map;
}

export async function getStaffPermissions(staffId: string, role: string): Promise<ModulePermission[]> {
  if (['hotel-superadmin', 'admin'].includes(role)) {
    return [...ALL_MODULE_PERMISSIONS];
  }
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Staff',
      filter: { _id: { $oid: staffId } },
      projection: { permissions: 1 },
      limit: 1,
    })) as { cursor?: { firstBatch?: Array<{ permissions?: unknown }> } };
    const stored = raw?.cursor?.firstBatch?.[0]?.permissions;
    if (Array.isArray(stored) && stored.length > 0) {
      const clean = sanitizePermissions(stored);
      if (clean.length > 0) return clean;
    }
  } catch {
    // ignore
  }
  return defaultPermissionsForRole(role);
}

export async function saveStaffPermissions(staffId: string, permissions: ModulePermission[]): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Staff',
    updates: [
      {
        q: { _id: { $oid: staffId } },
        u: { $set: { permissions } },
      },
    ],
  });
}

export interface StaffAssignment {
  assignedFloors: string[];
  assignedTableIds: string[];
}

export async function getStaffAssignmentsMap(restaurantId: string): Promise<Map<string, StaffAssignment>> {
  const map = new Map<string, StaffAssignment>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Staff',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { assignedFloors: 1, assignedTableIds: 1 },
    })) as {
      cursor?: {
        firstBatch?: Array<{ _id?: { $oid?: string }; assignedFloors?: unknown; assignedTableIds?: unknown }>;
      };
    };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id) {
        map.set(id, {
          assignedFloors: Array.isArray(doc.assignedFloors)
            ? doc.assignedFloors.map((f) => String(f).trim()).filter(Boolean)
            : [],
          assignedTableIds: Array.isArray(doc.assignedTableIds)
            ? doc.assignedTableIds.map((t) => String(t).trim()).filter(Boolean)
            : [],
        });
      }
    }
  } catch {
    // ignore
  }
  return map;
}

export async function getStaffAssignment(staffId: string): Promise<StaffAssignment> {
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Staff',
      filter: { _id: { $oid: staffId } },
      projection: { assignedFloors: 1, assignedTableIds: 1 },
      limit: 1,
    })) as { cursor?: { firstBatch?: Array<{ assignedFloors?: unknown; assignedTableIds?: unknown }> } };
    const doc = raw?.cursor?.firstBatch?.[0];
    return {
      assignedFloors: Array.isArray(doc?.assignedFloors)
        ? doc.assignedFloors.map((f) => String(f).trim()).filter(Boolean)
        : [],
      assignedTableIds: Array.isArray(doc?.assignedTableIds)
        ? doc.assignedTableIds.map((t) => String(t).trim()).filter(Boolean)
        : [],
    };
  } catch {
    return { assignedFloors: [], assignedTableIds: [] };
  }
}

export async function saveStaffAssignments(
  staffId: string,
  assignedFloors: string[],
  assignedTableIds: string[],
): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Staff',
    updates: [
      {
        q: { _id: { $oid: staffId } },
        u: { $set: { assignedFloors, assignedTableIds } },
      },
    ],
  });
}

/** Resolves active staff IDs assigned to a table directly or via its floor; returns [] if unassigned (fallback to all). */
export async function resolveAssignedStaffIdsForTable(
  restaurantId: string,
  tableId: string,
  floor: string,
): Promise<string[]> {
  const [activeStaff, assignMap] = await Promise.all([
    prisma.staff.findMany({
      where: { restaurantId, active: true },
      select: { id: true },
    }),
    getStaffAssignmentsMap(restaurantId),
  ]);
  const floorLower = floor.trim().toLowerCase();
  const matched: string[] = [];
  for (const s of activeStaff) {
    const a = assignMap.get(s.id);
    if (!a) continue;
    const hasTable = a.assignedTableIds.includes(tableId);
    const hasFloor = a.assignedFloors.some((f) => f.toLowerCase() === floorLower);
    if (hasTable || hasFloor) matched.push(s.id);
  }
  return matched;
}

export function requireModulePermission(module: ModulePermission) {
  return requireAnyModulePermission([module]);
}

export function requireAnyModulePermission(modules: ModulePermission[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.auth) return res.status(401).json({ error: 'Unauthorized' });
      if (['hotel-superadmin', 'admin'].includes(req.auth.role)) return next();
      const perms = await getStaffPermissions(req.auth.id, req.auth.role);
      if (!modules.some((m) => perms.includes(m))) {
        return res.status(403).json({ error: `Access to ${modules[0]} is not enabled for your account.` });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
