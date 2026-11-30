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
