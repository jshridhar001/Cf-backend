import { type asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { seedSizes } from "@/db/schema/masters.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import { seedRequisitions } from "@/db/schema/seed-requisition.js";
import type {
  CreateSeedContractBody,
  UpdateSeedContractBody,
} from "@/features/seed-contracts/seed-contracts.schema.js";

export class InvalidExpectedSizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidExpectedSizeError";
  }
}

export class ContractRequisitionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractRequisitionConflictError";
  }
}

type ContractStatus = "PENDING" | "APPROVED" | "REJECTED";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function rollupStatus(statuses: ContractStatus[]): ContractStatus {
  if (statuses.length === 0 || statuses.includes("PENDING")) return "PENDING";
  if (statuses.includes("APPROVED")) return "APPROVED";
  return "REJECTED";
}

export async function recomputeContractStatus(tx: Tx, contractId: string) {
  const lines = await tx
    .select({ status: seedRequisitions.status })
    .from(seedRequisitions)
    .where(eq(seedRequisitions.contractId, contractId));

  await tx
    .update(seedContracts)
    .set({ status: rollupStatus(lines.map((line) => line.status)) })
    .where(eq(seedContracts.id, contractId));
}

async function assertExpectedSize(tx: Tx, sizeId: string | null | undefined, varietyId: string) {
  if (!sizeId) return;

  const [size] = await tx
    .select({ id: seedSizes.id, varietyId: seedSizes.varietyId })
    .from(seedSizes)
    .where(eq(seedSizes.id, sizeId))
    .limit(1);

  if (!size) {
    throw new InvalidExpectedSizeError("Invalid seed size");
  }

  if (size.varietyId && size.varietyId !== varietyId) {
    throw new InvalidExpectedSizeError("Seed size does not belong to this variety.");
  }
}

// Populated relations replace the raw foreign key ids in the response.
// Requisitions import this embed so a nested contract does not load its own lines.
export const seedContractColumns = {
  farmerId: false,
  varietyId: false,
  expectedSizeId: false,
  createdById: false,
} as const;

export const seedContractEmbed = {
  farmer: {
    columns: { id: true, name: true },
    with: {
      station: {
        columns: { id: true, name: true },
      },
      family: {
        columns: { id: true, name: true },
      },
    },
  },
  variety: {
    columns: { id: true, name: true },
  },
  expectedSize: {
    columns: { id: true, name: true },
  },
  createdBy: {
    columns: { id: true, name: true, email: true },
  },
} as const;

const seedContractWith = {
  ...seedContractEmbed,
  requisitions: {
    columns: {
      createdById: false,
    },
    orderBy: (
      requisitions: { deliveryDate: typeof seedRequisitions.deliveryDate },
      operators: { asc: typeof asc },
    ) => [operators.asc(requisitions.deliveryDate)],
    with: {
      createdBy: {
        columns: { id: true, name: true, email: true },
      },
    },
  },
} as const;

export const seedContractsService = {
  async getAllSeedContracts() {
    return await db.query.seedContracts.findMany({
      orderBy: [desc(seedContracts.createdAt)],
      columns: seedContractColumns,
      with: seedContractWith,
    });
  },

  async getSeedContractById(id: string) {
    return await db.query.seedContracts.findFirst({
      where: eq(seedContracts.id, id),
      columns: seedContractColumns,
      with: seedContractWith,
    });
  },

  async updateContractUrl(id: string, field: "engContractUrl" | "hindiContractUrl", url: string) {
    const [updated] = await db
      .update(seedContracts)
      .set({ [field]: url })
      .where(eq(seedContracts.id, id))
      .returning({ id: seedContracts.id });

    if (!updated) {
      return undefined;
    }

    return await db.query.seedContracts.findFirst({
      where: eq(seedContracts.id, updated.id),
      columns: seedContractColumns,
      with: seedContractWith,
    });
  },

  async createSeedContract(data: CreateSeedContractBody, createdById: string) {
    const createdId = await db.transaction(async (tx) => {
      await assertExpectedSize(tx, data.expectedSizeId, data.varietyId);

      const [created] = await tx
        .insert(seedContracts)
        .values({
          farmerId: data.farmerId,
          varietyId: data.varietyId,
          expectedSizeId: data.expectedSizeId ?? null,
          requestedBags: data.requestedBags ?? null,
          requestedAcres: data.requestedAcres ?? null,
          contractDate: data.contractDate,
          requisitionDate: data.requisitionDate,
          remarks: data.remarks,
          ...(data.engContractUrl !== undefined ? { engContractUrl: data.engContractUrl } : {}),
          ...(data.hindiContractUrl !== undefined
            ? { hindiContractUrl: data.hindiContractUrl }
            : {}),
          createdById,
        })
        .returning({ id: seedContracts.id });

      return created.id;
    });

    return await db.query.seedContracts.findFirst({
      where: eq(seedContracts.id, createdId),
      columns: seedContractColumns,
      with: seedContractWith,
    });
  },

  async updateSeedContract(id: string, data: UpdateSeedContractBody) {
    const updatedId = await db.transaction(async (tx) => {
      await assertExpectedSize(tx, data.expectedSizeId, data.varietyId);

      const existingRequisitions = await tx
        .select({
          bags: seedRequisitions.bags,
          acres: seedRequisitions.acres,
          status: seedRequisitions.status,
        })
        .from(seedRequisitions)
        .where(eq(seedRequisitions.contractId, id));

      const activeRequisitions = existingRequisitions.filter((r) => r.status !== "REJECTED");
      const hasBags = data.requestedBags !== undefined;

      for (const req of activeRequisitions) {
        const reqHasBags = req.bags != null;
        if (reqHasBags !== hasBags) {
          throw new ContractRequisitionConflictError(
            "Cannot switch contract quantity unit while active seed requisitions exist.",
          );
        }
      }

      if (activeRequisitions.length > 0) {
        const scheduledTotal = activeRequisitions.reduce(
          (sum, req) => sum + (hasBags ? (req.bags ?? 0) : Number(req.acres ?? 0)),
          0,
        );
        const nextTotal = hasBags ? (data.requestedBags ?? 0) : Number(data.requestedAcres ?? 0);
        if (scheduledTotal > nextTotal + 0.001) {
          throw new ContractRequisitionConflictError(
            "Contract total cannot be less than the quantity already scheduled in seed requisitions.",
          );
        }
      }

      const [updated] = await tx
        .update(seedContracts)
        .set({
          farmerId: data.farmerId,
          varietyId: data.varietyId,
          expectedSizeId: data.expectedSizeId ?? null,
          requestedBags: data.requestedBags ?? null,
          requestedAcres: data.requestedAcres ?? null,
          contractDate: data.contractDate,
          requisitionDate: data.requisitionDate ?? null,
          remarks: data.remarks ?? null,
          ...(data.engContractUrl !== undefined ? { engContractUrl: data.engContractUrl } : {}),
          ...(data.hindiContractUrl !== undefined
            ? { hindiContractUrl: data.hindiContractUrl }
            : {}),
        })
        .where(eq(seedContracts.id, id))
        .returning({ id: seedContracts.id });

      if (!updated) {
        return undefined;
      }

      return updated.id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await db.query.seedContracts.findFirst({
      where: eq(seedContracts.id, updatedId),
      columns: seedContractColumns,
      with: seedContractWith,
    });
  },

  async deleteSeedContract(id: string) {
    const [deleted] = await db
      .delete(seedContracts)
      .where(eq(seedContracts.id, id))
      .returning({ id: seedContracts.id });

    return deleted;
  },

  async deleteAllSeedContracts() {
    return await db.delete(seedContracts).returning({ id: seedContracts.id });
  },
};
