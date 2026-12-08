import { eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { farmerFields } from "@/db/schema/fields.js";
import { isAdminViewer } from "@/features/field-officer/officer-scope.js";

/** Field IDs assigned to an officer (same scope as FO dashboard KPIs). */
export async function assignedFieldIdsForOfficer(officerId: string): Promise<string[]> {
  const fields = await db
    .select({ id: farmerFields.id })
    .from(farmerFields)
    .where(eq(farmerFields.assignedOfficerId, officerId));
  return fields.map((field) => field.id);
}

/**
 * Head office sees all rows (`undefined` scope).
 * Field officers are forced to their own assigned fields.
 */
export function listScopeOfficerId(actor: {
  id: string;
  role: string | null | undefined;
}): string | undefined {
  if (isAdminViewer(actor.role)) return undefined;
  return actor.id;
}

/**
 * Resolve the fieldId filter for a list query under optional officer scope.
 * Returns `null` when the officer has no matching fields (caller should return []).
 * Returns `undefined` when there is no field filter (all rows).
 */
export type ActivityListScope = {
  fieldId?: string | undefined;
  assignedOfficerId?: string | undefined;
};

export async function resolveScopedFieldIds(
  options: ActivityListScope,
): Promise<string[] | null | undefined> {
  if (!options.assignedOfficerId) {
    return options.fieldId ? [options.fieldId] : undefined;
  }

  const assignedIds = await assignedFieldIdsForOfficer(options.assignedOfficerId);
  if (assignedIds.length === 0) return null;

  if (options.fieldId) {
    return assignedIds.includes(options.fieldId) ? [options.fieldId] : null;
  }

  return assignedIds;
}
