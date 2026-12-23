import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/index.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { farmerFields } from "@/db/schema/fields.js";
import { fieldStripTests } from "@/db/schema/strip-test.js";
import {
  type ActivityListScope,
  resolveScopedFieldIds,
} from "@/features/field-operations/assigned-fields.js";
import type {
  CreateDehaulmingBody,
  UpdateDehaulmingBody,
} from "@/features/field-operations/dehaulming/dehaulming.schema.js";
import { createdByWith, fieldEntryWith } from "@/features/field-operations/field-entry.js";
import { syncDehaulmingTasks } from "@/features/field-operations/field-task/field-task.service.js";
import { curingSchedule, isSameCrop } from "@/features/field-operations/field-task/task-offsets.js";
import { refreshTaskScheduleOverrides } from "@/features/field-operations/field-task/task-schedule-settings.js";

const INVALID_FIELD = "Invalid field.";
const STRIP_TEST_REQUIRED = "Record the pre-dehaulming strip test before entering dehaulming.";
const BEFORE_STRIP_TEST = "Dehaulming cannot start before the pre-dehaulming strip test.";
const FIELD_CHANGE = "A dehaulming cannot be moved to another field.";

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

  const stripTests = await db
    .select({ startDate: fieldStripTests.startDate })
    .from(fieldStripTests)
    .where(
      and(eq(fieldStripTests.fieldId, input.fieldId), eq(fieldStripTests.type, "PRE_DEHAULMING")),
    );
  if (stripTests.some((strip) => isSameCrop(strip.startDate, input.startDate))) {
    return;
  }
  throw new DehaulmingWriteError(
    stripTests.some((strip) => strip.startDate > input.startDate)
      ? BEFORE_STRIP_TEST
      : STRIP_TEST_REQUIRED,
  );
}

function withCuring<T extends { endDate: string }>(dehaulming: T) {
  return { ...dehaulming, ...curingSchedule(dehaulming.endDate) };
}

export const dehaulmingsService = {
  async getAllDehaulmings(options: ActivityListScope = {}) {
    const fieldIds = await resolveScopedFieldIds(options);
    if (fieldIds === null) return [];

    await refreshTaskScheduleOverrides();
    const rows = await db.query.fieldDehaulmings.findMany({
      where: fieldIds ? inArray(fieldDehaulmings.fieldId, fieldIds) : undefined,
      orderBy: [asc(fieldDehaulmings.startDate), asc(fieldDehaulmings.createdAt)],
      columns: dehaulmingColumns,
      with: dehaulmingWith,
    });
    return rows.map(withCuring);
  },

  async getDehaulmingById(id: string) {
    await refreshTaskScheduleOverrides();
    const row = await db.query.fieldDehaulmings.findFirst({
      where: eq(fieldDehaulmings.id, id),
      columns: dehaulmingColumns,
      with: dehaulmingWith,
    });
    return row ? withCuring(row) : undefined;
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

      await syncDehaulmingTasks(tx, data.fieldId);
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

    if (data.fieldId !== undefined && data.fieldId !== existing.fieldId) {
      throw new DehaulmingWriteError(FIELD_CHANGE);
    }

    const { fieldId } = existing;
    const startDate = data.startDate ?? existing.startDate;
    const endDate = data.endDate ?? existing.endDate;
    const datesChanged = startDate !== existing.startDate || endDate !== existing.endDate;

    if (datesChanged) {
      await assertDehaulmingRules({ fieldId, startDate, endDate });
    }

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
        await syncDehaulmingTasks(tx, fieldId);
      }

      return updated.id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await this.getDehaulmingById(updatedId);
  },

  async deleteDehaulming(id: string) {
    return await db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(fieldDehaulmings)
        .where(eq(fieldDehaulmings.id, id))
        .returning({ id: fieldDehaulmings.id, fieldId: fieldDehaulmings.fieldId });
      if (!deleted) {
        return undefined;
      }

      await syncDehaulmingTasks(tx, deleted.fieldId);
      return { id: deleted.id };
    });
  },
};
