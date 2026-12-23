import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/index.js";
import { farmerFields } from "@/db/schema/fields.js";
import { seedSizes, varieties } from "@/db/schema/masters.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import {
  type ActivityListScope,
  resolveScopedFieldIds,
} from "@/features/field-operations/assigned-fields.js";
import { createdByWith, fieldEntryWith } from "@/features/field-operations/field-entry.js";
import {
  rescheduleFieldTasks,
  scheduleFieldTasks,
  syncDehaulmingTasks,
} from "@/features/field-operations/field-task/field-task.service.js";
import type {
  CreatePlantationBody,
  UpdatePlantationBody,
} from "@/features/field-operations/plantation/plantation.schema.js";

const INVALID_REFERENCE = "Invalid field, variety, seed size, or seed contract.";

export class PlantationWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlantationWriteError";
  }
}

const idAndName = { id: true, name: true } as const;

const plantationColumns = {
  fieldId: false,
  varietyId: false,
  sizeId: false,
  contractId: false,
  createdById: false,
} as const;

const plantationWith = {
  field: fieldEntryWith,
  variety: { columns: idAndName },
  size: { columns: idAndName },
  contract: {
    columns: {
      id: true,
      status: true,
    },
  },
  createdBy: createdByWith,
} as const;

type PlantationRulesInput = {
  fieldId: string;
  varietyId: string;
  sizeId: string;
  acresPlanted: string;
  startDate: string;
  endDate: string | null;
  contractId: string | null;
};

async function findField(id: string) {
  const [row] = await db
    .select({
      id: farmerFields.id,
      farmerId: farmerFields.farmerId,
      acres: farmerFields.acres,
      assignedOfficerId: farmerFields.assignedOfficerId,
    })
    .from(farmerFields)
    .where(eq(farmerFields.id, id))
    .limit(1);
  return row;
}

async function findVariety(id: string) {
  const [row] = await db
    .select({ id: varieties.id })
    .from(varieties)
    .where(eq(varieties.id, id))
    .limit(1);
  return row;
}

async function findSeedSize(id: string) {
  const [row] = await db
    .select({ id: seedSizes.id, varietyId: seedSizes.varietyId })
    .from(seedSizes)
    .where(eq(seedSizes.id, id))
    .limit(1);
  return row;
}

async function findContract(id: string) {
  const [row] = await db
    .select({
      id: seedContracts.id,
      farmerId: seedContracts.farmerId,
      varietyId: seedContracts.varietyId,
    })
    .from(seedContracts)
    .where(eq(seedContracts.id, id))
    .limit(1);
  return row;
}

async function assertPlantationRules(input: PlantationRulesInput) {
  if (input.endDate != null && input.endDate < input.startDate) {
    throw new PlantationWriteError("End date cannot be before the start date.");
  }

  const [field, variety, size, contract] = await Promise.all([
    findField(input.fieldId),
    findVariety(input.varietyId),
    findSeedSize(input.sizeId),
    input.contractId ? findContract(input.contractId) : Promise.resolve(undefined),
  ]);

  if (!field || !variety || !size || (input.contractId && !contract)) {
    throw new PlantationWriteError(INVALID_REFERENCE);
  }

  if (Number(input.acresPlanted) > Number(field.acres)) {
    throw new PlantationWriteError("Planted acres cannot exceed the field acres.");
  }

  if (size.varietyId && size.varietyId !== input.varietyId) {
    throw new PlantationWriteError("Seed size does not belong to this variety.");
  }

  if (contract && contract.farmerId !== field.farmerId) {
    throw new PlantationWriteError("Seed contract does not belong to this field's farmer.");
  }

  if (contract && contract.varietyId !== input.varietyId) {
    throw new PlantationWriteError("Seed contract variety does not match the plantation variety.");
  }

  return field;
}

export const plantationsService = {
  async getAllPlantations(options: ActivityListScope = {}) {
    const fieldIds = await resolveScopedFieldIds(options);
    if (fieldIds === null) return [];

    return await db.query.fieldPlantations.findMany({
      where: fieldIds ? inArray(fieldPlantations.fieldId, fieldIds) : undefined,
      orderBy: [desc(fieldPlantations.startDate), desc(fieldPlantations.createdAt)],
      columns: plantationColumns,
      with: plantationWith,
    });
  },

  async getPlantationById(id: string) {
    return await db.query.fieldPlantations.findFirst({
      where: eq(fieldPlantations.id, id),
      columns: plantationColumns,
      with: plantationWith,
    });
  },

  async createPlantation(data: CreatePlantationBody, createdById: string) {
    const endDate = data.endDate ?? null;
    const contractId = data.contractId ?? null;

    const field = await assertPlantationRules({
      fieldId: data.fieldId,
      varietyId: data.varietyId,
      sizeId: data.sizeId,
      acresPlanted: data.acresPlanted,
      startDate: data.startDate,
      endDate,
      contractId,
    });

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(fieldPlantations)
        .values({
          fieldId: data.fieldId,
          varietyId: data.varietyId,
          sizeId: data.sizeId,
          bagCount: data.bagCount,
          acresPlanted: data.acresPlanted,
          startDate: data.startDate,
          endDate,
          contractId,
          mediaUrls: data.mediaUrls ?? null,
          remarks: data.remarks ?? null,
          createdById,
        })
        .returning({ id: fieldPlantations.id });

      await scheduleFieldTasks(tx, {
        fieldId: data.fieldId,
        plantationId: created.id,
        plantationStartDate: data.startDate,
        plantationEndDate: endDate,
        assignedOfficerId: field.assignedOfficerId,
      });

      return created.id;
    });

    return await this.getPlantationById(createdId);
  },

  async updatePlantation(id: string, data: UpdatePlantationBody) {
    const existing = await db.query.fieldPlantations.findFirst({
      where: eq(fieldPlantations.id, id),
    });

    if (!existing) {
      return undefined;
    }

    const startDate = data.startDate ?? existing.startDate;
    const endDate = data.endDate === undefined ? existing.endDate : data.endDate;
    const datesChanged = startDate !== existing.startDate || endDate !== existing.endDate;
    const contractId = data.contractId === undefined ? existing.contractId : data.contractId;

    await assertPlantationRules({
      fieldId: data.fieldId ?? existing.fieldId,
      varietyId: data.varietyId ?? existing.varietyId,
      sizeId: data.sizeId ?? existing.sizeId,
      acresPlanted: data.acresPlanted ?? existing.acresPlanted,
      startDate,
      endDate,
      contractId,
    });

    const updatedId = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(fieldPlantations)
        .set(data)
        .where(eq(fieldPlantations.id, id))
        .returning({ id: fieldPlantations.id });

      if (!updated) {
        return undefined;
      }

      if (datesChanged) {
        await rescheduleFieldTasks(tx, {
          plantationId: id,
          plantationStartDate: startDate,
          plantationEndDate: endDate,
        });
        await syncDehaulmingTasks(tx, data.fieldId ?? existing.fieldId);
      }

      return updated.id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await this.getPlantationById(updatedId);
  },

  async deletePlantation(id: string) {
    const [deleted] = await db
      .delete(fieldPlantations)
      .where(eq(fieldPlantations.id, id))
      .returning({ id: fieldPlantations.id });
    return deleted;
  },
};
