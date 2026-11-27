import type { Order, Table } from '@prisma/client';

/** Adds `_id` alias for frontend compatibility with Mongoose-style responses. */
export function withMongoId<T extends { id: string }>(record: T): T & { _id: string } {
  return { ...record, _id: record.id };
}

export function withMongoIds<T extends { id: string }>(records: T[]): Array<T & { _id: string }> {
  return records.map(withMongoId);
}

/** Formats an order with `_id` and Mongoose-compatible populated `tableId`. */
export function serializeOrder(
  order: Order & { table?: Pick<Table, 'id' | 'label'> & Partial<Pick<Table, 'floor'>> | null },
) {
  const { table, ...rest } = order;
  return {
    ...rest,
    _id: order.id,
    tableId: table
      ? { _id: table.id, id: table.id, label: table.label, ...(table.floor !== undefined ? { floor: table.floor } : {}) }
      : order.tableId,
  };
}

export function isValidObjectId(value: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(value);
}

export function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '');
}
