import { type asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/index.js";
import { farmerFields } from "@/db/schema/fields.js";
import { tuberSizes } from "@/db/schema/masters.js";
import {
  fieldStripTestGroups,
  fieldStripTests,
  fieldStripTestTubers,
} from "@/db/schema/strip-test.js";
import {
  type ActivityListScope,
  resolveScopedFieldIds,
} from "@/features/field-operations/assigned-fields.js";
import { createdByWith, fieldEntryWith } from "@/features/field-operations/field-entry.js";
import { completeOpenFieldTask } from "@/features/field-operations/field-task/field-task.service.js";
import type {
  CreateStripTestGroupBody,
  StripTest,
  StripTestType,
} from "@/features/field-operations/strip-test/strip-test.schema.js";
import { findOverlappingTuberSizes } from "@/features/field-operations/strip-test/tuber-size-overlap.js";

const INVALID_FIELD = "Invalid field.";
const INVALID_TUBER_SIZE = "Invalid tuber size.";

export class StripTestWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StripTestWriteError";
  }
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const idAndName = { id: true, name: true } as const;

const stripTestGroupColumns = {
  fieldId: false,
  createdById: false,
} as const;

const stripTestGroupWith = {
  field: fieldEntryWith,
  createdBy: createdByWith,
  stripTests: {
    orderBy: (
      strips: {
        startDate: typeof fieldStripTests.startDate;
        createdAt: typeof fieldStripTests.createdAt;
      },
      operators: { asc: typeof asc },
    ) => [operators.asc(strips.startDate), operators.asc(strips.createdAt)],
    columns: {
      groupId: false,
      fieldId: false,
      createdById: false,
    },
    with: {
      createdBy: createdByWith,
      tuberRecords: {
        columns: {
          stripTestId: false,
          tuberSizeId: false,
        },
        with: {
          tuberSize: { columns: idAndName },
        },
      },
    },
  },
} as const;

function tuberSizeIds(stripTests: StripTest[]) {
  return [
    ...new Set(stripTests.flatMap((strip) => strip.tuberRecords.map((row) => row.tuberSizeId))),
  ];
}

function assertNoOverlappingSizes(stripTests: StripTest[], names: Map<string, string>) {
  for (const [index, strip] of stripTests.entries()) {
    const overlap = findOverlappingTuberSizes(
      strip.tuberRecords.map((record) => names.get(record.tuberSizeId) ?? ""),
    );
    if (overlap) {
      throw new StripTestWriteError(
        `Strip ${index + 1}: "${overlap[0]}" and "${overlap[1]}" overlap, so tubers would be counted twice. Use only one of them.`,
      );
    }
  }
}

async function assertReferences(tx: Transaction, fieldId: string, stripTests: StripTest[]) {
  const sizeIds = tuberSizeIds(stripTests);
  const [field] = await tx
    .select({ id: farmerFields.id })
    .from(farmerFields)
    .where(eq(farmerFields.id, fieldId))
    .limit(1);

  if (!field) {
    throw new StripTestWriteError(INVALID_FIELD);
  }

  if (sizeIds.length === 0) {
    return;
  }

  const sizes = await tx
    .select({ id: tuberSizes.id, name: tuberSizes.name })
    .from(tuberSizes)
    .where(inArray(tuberSizes.id, sizeIds));

  if (sizes.length !== sizeIds.length) {
    throw new StripTestWriteError(INVALID_TUBER_SIZE);
  }

  assertNoOverlappingSizes(stripTests, new Map(sizes.map((size) => [size.id, size.name])));
}

async function insertStrips(
  tx: Transaction,
  groupId: string,
  fieldId: string,
  createdById: string,
  stripTests: StripTest[],
) {
  const createdStrips: { id: string; type: StripTestType }[] = [];

  for (const strip of stripTests) {
    const [created] = await tx
      .insert(fieldStripTests)
      .values({
        groupId,
        fieldId,
        type: strip.type,
        startDate: strip.startDate,
        endDate: strip.endDate,
        stripLength: strip.stripLength,
        stripWidth: strip.stripWidth,
        numberOfPlants: strip.numberOfPlants,
        stemsPerPlant: strip.stemsPerPlant ?? null,
        mediaUrls: strip.mediaUrls ?? null,
        remarks: strip.remarks ?? null,
        createdById,
      })
      .returning({ id: fieldStripTests.id });

    await tx.insert(fieldStripTestTubers).values(
      strip.tuberRecords.map((record) => ({
        stripTestId: created.id,
        tuberSizeId: record.tuberSizeId,
        quantity: record.quantity,
        weightKg: record.weightKg,
      })),
    );

    createdStrips.push({ id: created.id, type: strip.type });
  }

  return createdStrips;
}

async function completeStripTestTasks(
  tx: Transaction,
  fieldId: string,
  strips: { id: string; type: StripTestType }[],
) {
  const completedTypes = new Set<StripTestType>();

  for (const strip of strips) {
    if (completedTypes.has(strip.type)) {
      continue;
    }

    completedTypes.add(strip.type);
    await completeOpenFieldTask(tx, {
      fieldId,
      activityType:
        strip.type === "PRE_DEHAULMING"
          ? "STRIP_TEST_PRE_DEHAULMING"
          : "STRIP_TEST_POST_DEHAULMING",
      completedStripTestId: strip.id,
    });
  }
}

export const stripTestGroupsService = {
  async getAllStripTestGroups(options: ActivityListScope = {}) {
    const fieldIds = await resolveScopedFieldIds(options);
    if (fieldIds === null) return [];

    return await db.query.fieldStripTestGroups.findMany({
      where: fieldIds ? inArray(fieldStripTestGroups.fieldId, fieldIds) : undefined,
      orderBy: [desc(fieldStripTestGroups.createdAt)],
      columns: stripTestGroupColumns,
      with: stripTestGroupWith,
    });
  },

  async getStripTestGroupById(id: string) {
    return await db.query.fieldStripTestGroups.findFirst({
      where: eq(fieldStripTestGroups.id, id),
      columns: stripTestGroupColumns,
      with: stripTestGroupWith,
    });
  },

  async createStripTestGroup(data: CreateStripTestGroupBody, createdById: string) {
    const groupId = await db.transaction(async (tx) => {
      await assertReferences(tx, data.fieldId, data.stripTests);

      const [created] = await tx
        .insert(fieldStripTestGroups)
        .values({
          fieldId: data.fieldId,
          name: data.name,
          createdById,
        })
        .returning({ id: fieldStripTestGroups.id });

      const strips = await insertStrips(tx, created.id, data.fieldId, createdById, data.stripTests);
      await completeStripTestTasks(tx, data.fieldId, strips);
      return created.id;
    });

    return await this.getStripTestGroupById(groupId);
  },

  async updateStripTestGroup(id: string, data: CreateStripTestGroupBody, createdById: string) {
    const updatedId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: fieldStripTestGroups.id })
        .from(fieldStripTestGroups)
        .where(eq(fieldStripTestGroups.id, id))
        .limit(1);

      if (!existing) {
        return undefined;
      }

      await assertReferences(tx, data.fieldId, data.stripTests);

      await tx.delete(fieldStripTests).where(eq(fieldStripTests.groupId, id));

      await tx
        .update(fieldStripTestGroups)
        .set({
          fieldId: data.fieldId,
          name: data.name,
        })
        .where(eq(fieldStripTestGroups.id, id));

      await insertStrips(tx, id, data.fieldId, createdById, data.stripTests);
      return id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await this.getStripTestGroupById(updatedId);
  },

  async deleteStripTestGroup(id: string) {
    const [deleted] = await db
      .delete(fieldStripTestGroups)
      .where(eq(fieldStripTestGroups.id, id))
      .returning({ id: fieldStripTestGroups.id });
    return deleted;
  },
};
