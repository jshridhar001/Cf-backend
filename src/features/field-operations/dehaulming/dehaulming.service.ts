import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/index.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { farmerFields } from "@/db/schema/fields.js";
import {
  type ActivityListScope,
  resolveScopedFieldIds,
} from "@/features/field-operations/assigned-fields.js";
import type {
  CreateDehaulmingBody,
  UpdateDehaulmingBody,
} from "@/features/field-operations/dehaulming/dehaulming.schema.js";
import { createdByWith, fieldEntryWith } from "@/features/field-operations/field-entry.js";
import {
  completeOpenFieldTask,
  reschedulePostDehaulmingFieldTasks,
} from "@/features/field-operations/field-task/field-task.service.js";

const INVALID_FIELD = "Invalid field.";

export class DehaulmingWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DehaulmingWriteError";
  }
}

const dehaulmingColumns = {
  fieldId: false,
  createdById: false,
} as const;

const dehaulmingWith = {
  field: fieldEntryWith,
  createdBy: createdByWith,
} as const;

async function findField(id: string) {
  const [row] = await db
    .select({ id: farmerFields.id })
    .from(farmerFields)
    .where(eq(farmerFields.id, id))
    .limit(1);
  return row;
}

async function assertDehaulmingRules(input: {
  fieldId: string;
  startDate: string;
  endDate: string;
}) {
  if (input.endDate < input.startDate) {
    throw new DehaulmingWriteError("End date cannot be before the start date.");
  }

  const field = await findField(input.fieldId);
  if (!field) {
    throw new DehaulmingWriteError(INVALID_FIELD);
  }
}

export const dehaulmingsService = {
  async getAllDehaulmings(options: ActivityListScope = {}) {
    const fieldIds = await resolveScopedFieldIds(options);
    if (fieldIds === null) return [];

    return await db.query.fieldDehaulmings.findMany({
      where: fieldIds ? inArray(fieldDehaulmings.fieldId, fieldIds) : undefined,
      orderBy: [asc(fieldDehaulmings.startDate), asc(fieldDehaulmings.createdAt)],
      columns: dehaulmingColumns,
      with: dehaulmingWith,
    });
  },

  async getDehaulmingById(id: string) {
    return await db.query.fieldDehaulmings.findFirst({
      where: eq(fieldDehaulmings.id, id),
      columns: dehaulmingColumns,
      with: dehaulmingWith,
    });
  },

  async createDehaulming(data: CreateDehaulmingBody, createdById: string) {
    await assertDehaulmingRules({
      fieldId: data.fieldId,
      startDate: data.startDate,
      endDate: data.endDate,
    });

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(fieldDehaulmings)
        .values({
          fieldId: data.fieldId,
          startDate: data.startDate,
          endDate: data.endDate,
          mediaUrls: data.mediaUrls ?? null,
          remarks: data.remarks ?? null,
          createdById,
        })
        .returning({ id: fieldDehaulmings.id });

      await completeOpenFieldTask(tx, {
        fieldId: data.fieldId,
        activityType: "DEHAULMING",
        completedDehaulmingId: created.id,
      });

      await reschedulePostDehaulmingFieldTasks(tx, {
        fieldId: data.fieldId,
        dehaulmingEndDate: data.endDate,
      });

      return created.id;
    });

    return await this.getDehaulmingById(createdId);
  },

  async updateDehaulming(id: string, data: UpdateDehaulmingBody) {
    const existing = await db.query.fieldDehaulmings.findFirst({
      where: eq(fieldDehaulmings.id, id),
    });

    if (!existing) {
      return undefined;
    }

    const fieldId = data.fieldId ?? existing.fieldId;
    const startDate = data.startDate ?? existing.startDate;
    const endDate = data.endDate ?? existing.endDate;
    const datesChanged =
      startDate !== existing.startDate ||
      endDate !== existing.endDate ||
      fieldId !== existing.fieldId;

    await assertDehaulmingRules({
      fieldId,
      startDate,
      endDate,
    });

    const updatedId = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(fieldDehaulmings)
        .set(data)
        .where(eq(fieldDehaulmings.id, id))
        .returning({ id: fieldDehaulmings.id });

      if (!updated) {
        return undefined;
      }

      if (datesChanged) {
        await reschedulePostDehaulmingFieldTasks(tx, {
          fieldId,
          dehaulmingEndDate: endDate,
        });
      }

      return updated.id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await this.getDehaulmingById(updatedId);
  },

  async deleteDehaulming(id: string) {
    const [deleted] = await db
      .delete(fieldDehaulmings)
      .where(eq(fieldDehaulmings.id, id))
      .returning({ id: fieldDehaulmings.id });
    return deleted;
  },
};
