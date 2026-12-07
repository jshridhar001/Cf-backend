import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db/index.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import { dispatches, dispatchRequisitions } from "@/db/schema/seed-dispatch.js";
import { seedRequisitions } from "@/db/schema/seed-requisition.js";
import {
  recomputeContractStatus,
  seedContractColumns,
  seedContractEmbed,
} from "@/features/seed-contracts/seed-contracts.service.js";
import type {
  CreateSeedRequisitionBody,
  DecideSeedRequisitionBody,
  ListSeedRequisitionsQuery,
  UpdateSeedRequisitionBody,
} from "@/features/seed-requisitions/seed-requisitions.schema.js";
import { isUniqueViolation } from "@/lib/postgres-errors.js";

export class ActiveDispatchError extends Error {
  constructor() {
    super("A seed requisition on an active dispatch cannot be changed or removed.");
    this.name = "ActiveDispatchError";
  }
}

export class SeedRequisitionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedRequisitionValidationError";
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const seedRequisitionColumns = {
  contractId: false,
  createdById: false,
} as const;

const seedRequisitionWith = {
  contract: {
    columns: seedContractColumns,
    with: seedContractEmbed,
  },
  createdBy: {
    columns: { id: true, name: true, email: true },
  },
} as const;

async function assertContractCapacity(
  tx: Tx,
  contract: {
    id: string;
    requestedBags: number | null;
    requestedAcres: string | null;
  },
  incoming: { bags?: number | undefined; acres?: string | undefined },
  excludeRequisitionId?: string,
) {
  const contractHasBags = contract.requestedBags != null;
  const incomingHasBags = incoming.bags !== undefined;

  if (incomingHasBags !== contractHasBags) {
    throw new SeedRequisitionValidationError(
      contractHasBags
        ? "Requisition must use bags when the seed contract is in bags"
        : "Requisition must use acres when the seed contract is in acres",
    );
  }

  const existing = await tx
    .select({
      id: seedRequisitions.id,
      bags: seedRequisitions.bags,
      acres: seedRequisitions.acres,
      status: seedRequisitions.status,
    })
    .from(seedRequisitions)
    .where(
      excludeRequisitionId
        ? and(
            eq(seedRequisitions.contractId, contract.id),
            ne(seedRequisitions.id, excludeRequisitionId),
          )
        : eq(seedRequisitions.contractId, contract.id),
    );

  const scheduled = existing
    .filter((line) => line.status !== "REJECTED")
    .reduce((sum, line) => sum + (contractHasBags ? (line.bags ?? 0) : Number(line.acres ?? 0)), 0);

  const nextQty = contractHasBags ? (incoming.bags ?? 0) : Number(incoming.acres ?? 0);
  const contractTotal = contractHasBags
    ? (contract.requestedBags ?? 0)
    : Number(contract.requestedAcres ?? 0);

  if (scheduled + nextQty > contractTotal + 0.001) {
    throw new SeedRequisitionValidationError(
      "Scheduled quantity cannot exceed the seed contract total",
    );
  }
}

export const seedRequisitionsService = {
  async getAllSeedRequisitions(query: ListSeedRequisitionsQuery = {}) {
    const conditions = [];
    if (query.contractId) {
      conditions.push(eq(seedRequisitions.contractId, query.contractId));
    }
    if (query.status) {
      conditions.push(eq(seedRequisitions.status, query.status));
    }

    return await db.query.seedRequisitions.findMany({
      where: conditions.length > 0 ? and(...conditions) : undefined,
      orderBy: [asc(seedRequisitions.deliveryDate), desc(seedRequisitions.createdAt)],
      columns: seedRequisitionColumns,
      with: seedRequisitionWith,
    });
  },

  async getSeedRequisitionById(id: string) {
    return await db.query.seedRequisitions.findFirst({
      where: eq(seedRequisitions.id, id),
      columns: seedRequisitionColumns,
      with: seedRequisitionWith,
    });
  },

  async createSeedRequisition(data: CreateSeedRequisitionBody, createdById: string) {
    try {
      const createdId = await db.transaction(async (tx) => {
        const [contract] = await tx
          .select({
            id: seedContracts.id,
            requestedBags: seedContracts.requestedBags,
            requestedAcres: seedContracts.requestedAcres,
          })
          .from(seedContracts)
          .where(eq(seedContracts.id, data.contractId))
          .limit(1);

        if (!contract) {
          return { error: "contract_not_found" as const };
        }

        await assertContractCapacity(tx, contract, data);

        const [created] = await tx
          .insert(seedRequisitions)
          .values({
            contractId: data.contractId,
            deliveryDate: data.deliveryDate,
            bags: data.bags ?? null,
            acres: data.acres ?? null,
            createdById,
          })
          .returning({ id: seedRequisitions.id });

        await recomputeContractStatus(tx, contract.id);
        return { error: null, id: created.id };
      });

      if (createdId.error) {
        return { error: createdId.error };
      }

      const record = await db.query.seedRequisitions.findFirst({
        where: eq(seedRequisitions.id, createdId.id),
        columns: seedRequisitionColumns,
        with: seedRequisitionWith,
      });

      return { error: null, data: record };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { error: "date_taken" as const };
      }
      throw error;
    }
  },

  async updateSeedRequisition(id: string, data: UpdateSeedRequisitionBody) {
    try {
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({
            id: seedRequisitions.id,
            contractId: seedRequisitions.contractId,
          })
          .from(seedRequisitions)
          .where(eq(seedRequisitions.id, id))
          .limit(1);

        if (!existing) {
          return { error: "not_found" as const };
        }

        const linkedStops = await tx
          .select({ status: dispatches.status })
          .from(dispatchRequisitions)
          .innerJoin(dispatches, eq(dispatchRequisitions.dispatchId, dispatches.id))
          .where(eq(dispatchRequisitions.requisitionId, id));

        if (linkedStops.some((stop) => stop.status !== "NULL")) {
          throw new ActiveDispatchError();
        }

        const [contract] = await tx
          .select({
            id: seedContracts.id,
            requestedBags: seedContracts.requestedBags,
            requestedAcres: seedContracts.requestedAcres,
          })
          .from(seedContracts)
          .where(eq(seedContracts.id, existing.contractId))
          .limit(1);

        if (!contract) {
          return { error: "not_found" as const };
        }

        await assertContractCapacity(tx, contract, data, existing.id);

        await tx
          .update(seedRequisitions)
          .set({
            deliveryDate: data.deliveryDate,
            bags: data.bags ?? null,
            acres: data.acres ?? null,
          })
          .where(eq(seedRequisitions.id, existing.id));

        await recomputeContractStatus(tx, existing.contractId);
        return { error: null, id: existing.id };
      });

      if (result.error) {
        return { error: result.error };
      }

      const record = await db.query.seedRequisitions.findFirst({
        where: eq(seedRequisitions.id, result.id),
        columns: seedRequisitionColumns,
        with: seedRequisitionWith,
      });

      return { error: null, data: record };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { error: "date_taken" as const };
      }
      throw error;
    }
  },

  async decideSeedRequisition(id: string, body: DecideSeedRequisitionBody, decidedById: string) {
    const now = new Date();

    try {
      const result = await db.transaction(async (tx) => {
        const [line] = await tx
          .select({
            id: seedRequisitions.id,
            contractId: seedRequisitions.contractId,
            status: seedRequisitions.status,
          })
          .from(seedRequisitions)
          .where(eq(seedRequisitions.id, id))
          .limit(1);

        if (!line) {
          return { error: "not_found" as const };
        }

        if (line.status !== "PENDING") {
          return { error: "not_pending" as const };
        }

        await tx
          .update(seedRequisitions)
          .set(
            body.decision === "APPROVED"
              ? {
                  status: "APPROVED" as const,
                  ...(body.deliveryDate ? { deliveryDate: body.deliveryDate } : {}),
                  approvedById: decidedById,
                  approvedAt: now,
                  rejectedById: null,
                  rejectedAt: null,
                  rejectionRemarks: null,
                }
              : {
                  status: "REJECTED" as const,
                  rejectionRemarks: body.rejectionRemarks,
                  rejectedById: decidedById,
                  rejectedAt: now,
                  approvedById: null,
                  approvedAt: null,
                },
          )
          .where(eq(seedRequisitions.id, line.id));

        await recomputeContractStatus(tx, line.contractId);
        return { error: null, id: line.id };
      });

      if (result.error) {
        return { error: result.error };
      }

      const data = await db.query.seedRequisitions.findFirst({
        where: eq(seedRequisitions.id, result.id),
        columns: seedRequisitionColumns,
        with: seedRequisitionWith,
      });

      return { error: null, data };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { error: "date_taken" as const };
      }
      throw error;
    }
  },

  async deleteSeedRequisition(id: string) {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: seedRequisitions.id,
          contractId: seedRequisitions.contractId,
        })
        .from(seedRequisitions)
        .where(eq(seedRequisitions.id, id))
        .limit(1);

      if (!existing) {
        return undefined;
      }

      const linkedStops = await tx
        .select({ status: dispatches.status })
        .from(dispatchRequisitions)
        .innerJoin(dispatches, eq(dispatchRequisitions.dispatchId, dispatches.id))
        .where(eq(dispatchRequisitions.requisitionId, id));

      if (linkedStops.some((stop) => stop.status !== "NULL")) {
        throw new ActiveDispatchError();
      }

      if (linkedStops.length > 0) {
        await tx
          .update(dispatchRequisitions)
          .set({ requisitionId: null })
          .where(eq(dispatchRequisitions.requisitionId, id));
      }

      const [deleted] = await tx
        .delete(seedRequisitions)
        .where(eq(seedRequisitions.id, id))
        .returning({ id: seedRequisitions.id });

      await recomputeContractStatus(tx, existing.contractId);
      return deleted;
    });
  },
};
