import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { fieldVisits } from "@/db/schema/field-visit.js";
import { farmerFields } from "@/db/schema/fields.js";
import { fieldIrrigations } from "@/db/schema/irrigation.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { fieldRougings } from "@/db/schema/rouging.js";
import { fieldStripTestGroups, type fieldStripTests } from "@/db/schema/strip-test.js";
import { createdByWith } from "@/features/field-operations/field-entry.js";
import { reassignOpenFieldTasks } from "@/features/field-operations/field-task/field-task.service.js";
import type {
  CreateFieldBody,
  UpdateFieldBody,
} from "@/features/field-operations/fields/fields.schema.js";

const idAndName = { id: true, name: true } as const;

const fieldWith = {
  farmer: {
    columns: {
      id: true,
      name: true,
      accountNumber: true,
    },
    with: {
      station: { columns: idAndName },
    },
  },
  assignedOfficer: {
    columns: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  },
} as const;

const createdByColumns = { createdById: false } as const;

const plantationColumns = {
  varietyId: false,
  sizeId: false,
  contractId: false,
  createdById: false,
} as const;

const plantationWith = {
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

const createdByOnly = {
  createdBy: createdByWith,
} as const;

const stripTestGroupWith = {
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

function groupByFieldId<T extends { fieldId: string }>(rows: T[]) {
  const grouped = new Map<string, Array<Omit<T, "fieldId">>>();

  for (const row of rows) {
    const { fieldId, ...entry } = row;
    const entries = grouped.get(fieldId) ?? [];
    entries.push(entry);
    grouped.set(fieldId, entries);
  }

  return grouped;
}

function entriesFor<T>(grouped: Map<string, T[]>, fieldId: string) {
  return grouped.get(fieldId) ?? [];
}

export const fieldsService = {
  async getAllFields() {
    return await db.query.farmerFields.findMany({
      orderBy: [desc(farmerFields.createdAt)],
      with: fieldWith,
    });
  },

  async getFieldMaster() {
    const [fields, plantations, irrigations, dehaulmings, rougings, stripTestGroups, visits] =
      await Promise.all([
        db.query.farmerFields.findMany({
          orderBy: [desc(farmerFields.createdAt)],
          with: fieldWith,
        }),
        db.query.fieldPlantations.findMany({
          orderBy: [desc(fieldPlantations.startDate), desc(fieldPlantations.createdAt)],
          columns: plantationColumns,
          with: plantationWith,
        }),
        db.query.fieldIrrigations.findMany({
          orderBy: [asc(fieldIrrigations.cycleNumber), asc(fieldIrrigations.createdAt)],
          columns: createdByColumns,
          with: createdByOnly,
        }),
        db.query.fieldDehaulmings.findMany({
          orderBy: [asc(fieldDehaulmings.startDate), asc(fieldDehaulmings.createdAt)],
          columns: createdByColumns,
          with: createdByOnly,
        }),
        db.query.fieldRougings.findMany({
          orderBy: [asc(fieldRougings.startDate), asc(fieldRougings.createdAt)],
          columns: createdByColumns,
          with: createdByOnly,
        }),
        db.query.fieldStripTestGroups.findMany({
          orderBy: [desc(fieldStripTestGroups.createdAt)],
          columns: createdByColumns,
          with: stripTestGroupWith,
        }),
        db.query.fieldVisits.findMany({
          orderBy: [asc(fieldVisits.startDate), asc(fieldVisits.createdAt)],
          columns: createdByColumns,
          with: createdByOnly,
        }),
      ]);

    const plantationsByField = groupByFieldId(plantations);
    const irrigationsByField = groupByFieldId(irrigations);
    const dehaulmingsByField = groupByFieldId(dehaulmings);
    const rougingsByField = groupByFieldId(rougings);
    const stripTestGroupsByField = groupByFieldId(stripTestGroups);
    const fieldVisitsByField = groupByFieldId(visits);

    return fields.map((field) => ({
      ...field,
      plantations: entriesFor(plantationsByField, field.id),
      irrigations: entriesFor(irrigationsByField, field.id),
      dehaulmings: entriesFor(dehaulmingsByField, field.id),
      rougings: entriesFor(rougingsByField, field.id),
      stripTestGroups: entriesFor(stripTestGroupsByField, field.id),
      fieldVisits: entriesFor(fieldVisitsByField, field.id),
    }));
  },

  async getFieldById(id: string) {
    return await db.query.farmerFields.findFirst({
      where: eq(farmerFields.id, id),
      with: fieldWith,
    });
  },

  async createField(data: CreateFieldBody) {
    const [created] = await db.insert(farmerFields).values(data).returning({ id: farmerFields.id });
    return await this.getFieldById(created.id);
  },

  async updateField(id: string, data: UpdateFieldBody) {
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(farmerFields)
        .set(data)
        .where(eq(farmerFields.id, id))
        .returning({ id: farmerFields.id });

      if (row && data.assignedOfficerId) {
        await reassignOpenFieldTasks(tx, {
          fieldIds: [row.id],
          assignedOfficerId: data.assignedOfficerId,
        });
      }
      return row;
    });

    if (!updated) {
      return undefined;
    }

    return await this.getFieldById(updated.id);
  },

  /** Reassigns all of a farmer's fields and their open tasks. */
  async assignFarmerOfficer(farmerId: string, assignedOfficerId: string) {
    return await db.transaction(async (tx) => {
      const fields = await tx
        .update(farmerFields)
        .set({ assignedOfficerId })
        .where(eq(farmerFields.farmerId, farmerId))
        .returning({ id: farmerFields.id });

      const taskCount = await reassignOpenFieldTasks(tx, {
        fieldIds: fields.map((field) => field.id),
        assignedOfficerId,
      });
      return { fieldCount: fields.length, taskCount };
    });
  },

  async deleteField(id: string) {
    const [deleted] = await db
      .delete(farmerFields)
      .where(eq(farmerFields.id, id))
      .returning({ id: farmerFields.id });
    return deleted;
  },
};
