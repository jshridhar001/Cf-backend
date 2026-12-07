import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db/index.js";
import { facilities, generations, seedSizes } from "@/db/schema/masters.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import {
  dispatches,
  dispatchRequisitionSizeLines,
  dispatchRequisitions,
} from "@/db/schema/seed-dispatch.js";
import { seedRequisitions } from "@/db/schema/seed-requisition.js";
import {
  seedContractColumns,
  seedContractEmbed,
} from "@/features/seed-contracts/seed-contracts.service.js";
import {
  acresFromBags,
  assertAcresLinesWithinMaxBags,
  formatDecimal,
  getRemainingAcres,
  getRemainingBags,
  isAcresBasedRequisition,
  parseDecimal,
  roundDecimal,
  sumAcresFromBagLines,
} from "@/features/seed-dispatch/quantity.js";
import type {
  CreateDispatchBody,
  UpdateDispatchBody,
  UpdateDispatchStatusBody,
} from "@/features/seed-dispatch/seed-dispatch.schema.js";
import { debitFarmerStockFromLot } from "@/features/seed-dispatch/stock-balance.js";

const idAndName = { id: true, name: true } as const;

const dispatchColumns = {
  createdById: false,
} as const;

const dispatchWith = {
  createdBy: {
    columns: { id: true, name: true, email: true },
  },
  dispatchRequisitions: {
    columns: {
      dispatchId: false,
      contractId: false,
      requisitionId: false,
    },
    with: {
      contract: {
        columns: seedContractColumns,
        with: seedContractEmbed,
      },
      requisition: {
        columns: { contractId: false, createdById: false },
        with: {
          createdBy: {
            columns: { id: true, name: true, email: true },
          },
        },
      },
      sizeLines: {
        columns: {
          dispatchRequisitionId: false,
          facilityId: false,
          sizeId: false,
          generationId: false,
        },
        with: {
          facility: { columns: idAndName },
          size: { columns: idAndName },
          generation: { columns: idAndName },
        },
      },
    },
  },
} as const;

type DispatchErrorCode =
  | "invalid_requisition"
  | "not_approved"
  | "quantity_exceeded"
  | "invalid_size"
  | "invalid_reference"
  | "not_found"
  | "already_null"
  | "invalid_transition"
  | "stock_debit_failed"
  | "not_editable"
  | "invalid_weight";

class DispatchFlowError extends Error {
  constructor(
    readonly code: DispatchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DispatchFlowError";
  }
}

function quantityRow(requisition: {
  requestedAcres: string | null;
  requestedBags: number | null;
  fulfilledBags: number | null;
  fulfilledAcres: string | null;
}) {
  return {
    acres: requisition.requestedAcres,
    seedBagsInitialQuantity:
      requisition.requestedBags != null ? String(requisition.requestedBags) : null,
    fulfilledQuantity: String(requisition.fulfilledBags ?? 0),
    fulfilledAcres: String(requisition.fulfilledAcres ?? 0),
  };
}

type DeliveryUsage = { bags: number; acres: number };

function emptyUsage(): DeliveryUsage {
  return { bags: 0, acres: 0 };
}

function asQuantityError(error: unknown): DispatchFlowError | null {
  if (!(error instanceof Error)) return null;
  if (error.message.includes("bags-per-acre")) {
    return new DispatchFlowError("invalid_size", error.message);
  }
  if (error.message.includes("exceeds remaining")) {
    return new DispatchFlowError("quantity_exceeded", error.message);
  }
  return null;
}

function resolvedNetWeight(gross: string | null, tare: string | null): string | undefined {
  if (gross == null || tare == null) return undefined;

  const grossCents = Math.round(Number.parseFloat(gross) * 100);
  const tareCents = Math.round(Number.parseFloat(tare) * 100);
  if (!Number.isFinite(grossCents) || !Number.isFinite(tareCents) || grossCents < tareCents) {
    throw new DispatchFlowError("invalid_weight", "Gross weight cannot be less than tare weight");
  }

  return ((grossCents - tareCents) / 100).toFixed(2);
}

async function loadDispatch(id: string) {
  return await db.query.dispatches.findFirst({
    where: eq(dispatches.id, id),
    columns: dispatchColumns,
    with: dispatchWith,
  });
}

async function runDispatchFlow<T>(work: () => Promise<T>) {
  try {
    const data = await work();
    return { error: null, data } as const;
  } catch (error) {
    if (error instanceof DispatchFlowError) {
      return { error: error.code, message: error.message } as const;
    }
    throw error;
  }
}

export const seedDispatchesService = {
  async getAllDispatches() {
    return await db.query.dispatches.findMany({
      orderBy: [desc(dispatches.createdAt)],
      columns: dispatchColumns,
      with: dispatchWith,
    });
  },

  async getDispatchById(id: string) {
    return await loadDispatch(id);
  },

  async createDispatch(data: CreateDispatchBody, createdById: string) {
    return await runDispatchFlow(async () => {
      const createdId = await db.transaction(async (tx) => {
        const contractIds = [...new Set(data.requisitions.map((stop) => stop.contractId))];
        const requisitionIds = data.requisitions.map((stop) => stop.requisitionId);
        const sizeIds = [
          ...new Set(
            data.requisitions.flatMap((stop) => stop.sizeLines.map((line) => line.sizeId)),
          ),
        ];
        const facilityIds = [
          ...new Set(
            data.requisitions.flatMap((stop) => stop.sizeLines.map((line) => line.facilityId)),
          ),
        ];
        const generationIds = [
          ...new Set(
            data.requisitions.flatMap((stop) => stop.sizeLines.map((line) => line.generationId)),
          ),
        ];

        const contractRows = await tx
          .select()
          .from(seedContracts)
          .where(inArray(seedContracts.id, contractIds))
          .for("update");

        if (contractRows.length !== contractIds.length) {
          throw new DispatchFlowError("invalid_requisition", "Invalid seed contract");
        }

        const requisitionRows = await tx
          .select()
          .from(seedRequisitions)
          .where(inArray(seedRequisitions.id, requisitionIds))
          .for("update");
        if (requisitionRows.length !== requisitionIds.length) {
          throw new DispatchFlowError("invalid_requisition", "Invalid approved seed requisition");
        }

        const sizeRows =
          sizeIds.length > 0
            ? await tx.select().from(seedSizes).where(inArray(seedSizes.id, sizeIds))
            : [];
        if (sizeRows.length !== sizeIds.length) {
          throw new DispatchFlowError(
            "invalid_reference",
            "Invalid facility, seed size, or generation",
          );
        }

        const facilityRows =
          facilityIds.length > 0
            ? await tx
                .select({ id: facilities.id })
                .from(facilities)
                .where(inArray(facilities.id, facilityIds))
            : [];
        if (facilityRows.length !== facilityIds.length) {
          throw new DispatchFlowError(
            "invalid_reference",
            "Invalid facility, seed size, or generation",
          );
        }

        const generationRows =
          generationIds.length > 0
            ? await tx
                .select({ id: generations.id })
                .from(generations)
                .where(inArray(generations.id, generationIds))
            : [];
        if (generationRows.length !== generationIds.length) {
          throw new DispatchFlowError(
            "invalid_reference",
            "Invalid facility, seed size, or generation",
          );
        }

        const priorUsageRows = await tx
          .select({
            requisitionId: dispatchRequisitions.requisitionId,
            bagQuantity: dispatchRequisitionSizeLines.bagQuantity,
            bagsPerAcre: seedSizes.seedBagsPerAcre,
          })
          .from(dispatchRequisitionSizeLines)
          .innerJoin(
            dispatchRequisitions,
            eq(dispatchRequisitionSizeLines.dispatchRequisitionId, dispatchRequisitions.id),
          )
          .innerJoin(dispatches, eq(dispatchRequisitions.dispatchId, dispatches.id))
          .innerJoin(seedSizes, eq(dispatchRequisitionSizeLines.sizeId, seedSizes.id))
          .where(
            and(
              inArray(dispatchRequisitions.requisitionId, requisitionIds),
              ne(dispatches.status, "NULL"),
            ),
          );

        const usageByRequisition = new Map<string, DeliveryUsage>();
        for (const row of priorUsageRows) {
          if (!row.requisitionId) continue;
          const current = usageByRequisition.get(row.requisitionId) ?? emptyUsage();
          current.bags += row.bagQuantity;
          current.acres = roundDecimal(
            current.acres + acresFromBags(row.bagQuantity, row.bagsPerAcre ?? 0),
          );
          usageByRequisition.set(row.requisitionId, current);
        }

        const sizeById = new Map(sizeRows.map((row) => [row.id, row]));
        const contractById = new Map(contractRows.map((row) => [row.id, row]));
        const requisitionById = new Map(requisitionRows.map((row) => [row.id, row]));
        const facilityBagTotals = new Map<string, number>();

        for (const stop of data.requisitions) {
          const contract = contractById.get(stop.contractId);
          const requisition = requisitionById.get(stop.requisitionId);
          if (!contract || !requisition || requisition.contractId !== stop.contractId) {
            throw new DispatchFlowError("invalid_requisition", "Invalid approved seed requisition");
          }
          if (requisition.status !== "APPROVED") {
            throw new DispatchFlowError(
              "not_approved",
              "Only approved seed requisitions can be dispatched",
            );
          }

          const row = quantityRow(contract);
          const acresBased = isAcresBasedRequisition(row);
          const usage = usageByRequisition.get(stop.requisitionId) ?? emptyUsage();
          const bagLines = stop.sizeLines.map((line) => ({
            quantity: line.bagQuantity,
            bagsPerAcre: sizeById.get(line.sizeId)?.seedBagsPerAcre ?? 0,
          }));
          const bagTotal = stop.sizeLines.reduce((sum, line) => sum + line.bagQuantity, 0);
          const lotRemaining = acresBased
            ? Math.max(0, roundDecimal(parseDecimal(requisition.acres) - usage.acres))
            : Math.max(0, (requisition.bags ?? 0) - usage.bags);
          const contractRemaining = acresBased ? getRemainingAcres(row) : getRemainingBags(row);
          const cap = Math.min(lotRemaining, contractRemaining);

          if (acresBased) {
            try {
              assertAcresLinesWithinMaxBags(bagLines, cap);
            } catch (error) {
              const mapped = asQuantityError(error);
              if (mapped) throw mapped;
              throw error;
            }
          } else if (bagTotal > cap) {
            throw new DispatchFlowError(
              "quantity_exceeded",
              "Dispatch quantity exceeds the remaining quantity for this approved seed requisition.",
            );
          }

          const consumedAcres = acresBased ? sumAcresFromBagLines(bagLines) : 0;
          usageByRequisition.set(stop.requisitionId, {
            bags: usage.bags + bagTotal,
            acres: roundDecimal(usage.acres + consumedAcres),
          });
          contract.fulfilledBags = (contract.fulfilledBags ?? 0) + bagTotal;
          if (acresBased) {
            contract.fulfilledAcres = formatDecimal(
              parseDecimal(contract.fulfilledAcres) + consumedAcres,
            );
          }

          for (const line of stop.sizeLines) {
            facilityBagTotals.set(
              line.facilityId,
              (facilityBagTotals.get(line.facilityId) ?? 0) + line.bagQuantity,
            );
          }
        }

        const [created] = await tx
          .insert(dispatches)
          .values({
            toLocation: data.toLocation,
            truckNumber: data.truckNumber,
            status: "IN_TRANSIT",
            dispatchDate: data.dispatchDate ?? new Date(),
            driverMobile: data.driverMobile,
            manualGatePassNumber: data.manualGatePassNumber,
            weightSlipNumber: data.weightSlipNumber,
            grossWeight: data.grossWeight,
            tareWeight: data.tareWeight,
            netWeight: data.netWeight,
            remarks: data.remarks,
            createdById,
          })
          .returning({ id: dispatches.id });

        for (const stop of data.requisitions) {
          const contract = contractById.get(stop.contractId);
          if (!contract) {
            throw new DispatchFlowError("invalid_requisition", "Invalid seed contract");
          }

          const [insertedStop] = await tx
            .insert(dispatchRequisitions)
            .values({
              dispatchId: created.id,
              contractId: stop.contractId,
              requisitionId: stop.requisitionId,
              status: "PENDING",
            })
            .returning({ id: dispatchRequisitions.id });

          await tx.insert(dispatchRequisitionSizeLines).values(
            stop.sizeLines.map((line) => ({
              dispatchRequisitionId: insertedStop.id,
              facilityId: line.facilityId,
              sizeId: line.sizeId,
              generationId: line.generationId,
              bagQuantity: line.bagQuantity,
            })),
          );
        }

        for (const contract of contractById.values()) {
          await tx
            .update(seedContracts)
            .set({
              fulfilledBags: contract.fulfilledBags ?? 0,
              fulfilledAcres: contract.fulfilledAcres ?? "0",
            })
            .where(eq(seedContracts.id, contract.id));
        }

        for (const [facilityId, bags] of facilityBagTotals) {
          await tx
            .update(facilities)
            .set({
              totalBagsDispatched: sql`${facilities.totalBagsDispatched} + ${bags}`,
            })
            .where(eq(facilities.id, facilityId));
        }

        return created.id;
      });

      const created = await loadDispatch(createdId);
      if (!created) {
        throw new DispatchFlowError("not_found", "Seed dispatch not found");
      }
      return created;
    });
  },

  async markDispatchAsNull(dispatchId: string) {
    return await runDispatchFlow(async () => {
      await db.transaction(async (tx) => {
        const dispatch = await tx.query.dispatches.findFirst({
          where: eq(dispatches.id, dispatchId),
          with: {
            dispatchRequisitions: {
              with: {
                sizeLines: true,
                contract: true,
              },
            },
          },
        });

        if (!dispatch) {
          throw new DispatchFlowError("not_found", "Seed dispatch not found");
        }
        if (dispatch.status === "NULL") {
          throw new DispatchFlowError("already_null", "Dispatch is already nullified");
        }

        await tx
          .update(dispatches)
          .set({ status: "NULL", updatedAt: new Date() })
          .where(eq(dispatches.id, dispatchId));

        const sizeIds = [
          ...new Set(
            dispatch.dispatchRequisitions.flatMap((stop) =>
              stop.sizeLines.map((line) => line.sizeId),
            ),
          ),
        ];
        const sizeRows =
          sizeIds.length > 0
            ? await tx.select().from(seedSizes).where(inArray(seedSizes.id, sizeIds))
            : [];
        const sizeById = new Map(sizeRows.map((row) => [row.id, row]));
        const fulfilledByContract = new Map<string, { bags: number; acres: number }>();

        for (const stop of dispatch.dispatchRequisitions) {
          const contract = stop.contract;
          if (!contract) continue;

          if (stop.status === "RECEIVED") {
            try {
              await debitFarmerStockFromLot(tx, {
                dispatchRequisitionId: stop.id,
                farmerId: contract.farmerId,
                varietyId: contract.varietyId,
              });
            } catch (error) {
              if (error instanceof Error && error.message.includes("Stock debit")) {
                throw new DispatchFlowError("stock_debit_failed", error.message);
              }
              throw error;
            }
          }

          const bagTotal = stop.sizeLines.reduce((sum, line) => sum + line.bagQuantity, 0);
          const running = fulfilledByContract.get(contract.id) ?? {
            bags: contract.fulfilledBags ?? 0,
            acres: parseDecimal(contract.fulfilledAcres),
          };
          const nextFulfilledBags = Math.max(0, running.bags - bagTotal);
          const row = quantityRow(contract);
          const nextFulfilledAcres = isAcresBasedRequisition(row)
            ? Math.max(
                0,
                roundDecimal(
                  running.acres -
                    sumAcresFromBagLines(
                      stop.sizeLines.map((line) => ({
                        quantity: line.bagQuantity,
                        bagsPerAcre: sizeById.get(line.sizeId)?.seedBagsPerAcre ?? 0,
                      })),
                    ),
                ),
              )
            : running.acres;
          fulfilledByContract.set(contract.id, {
            bags: nextFulfilledBags,
            acres: nextFulfilledAcres,
          });

          await tx
            .update(seedContracts)
            .set({
              fulfilledBags: nextFulfilledBags,
              ...(isAcresBasedRequisition(row)
                ? { fulfilledAcres: formatDecimal(nextFulfilledAcres) }
                : {}),
            })
            .where(eq(seedContracts.id, contract.id));

          for (const line of stop.sizeLines) {
            await tx
              .update(facilities)
              .set({
                totalBagsDispatched: sql`greatest(0, ${facilities.totalBagsDispatched} - ${line.bagQuantity})`,
              })
              .where(eq(facilities.id, line.facilityId));
          }
        }
      });

      const updated = await loadDispatch(dispatchId);
      if (!updated) {
        throw new DispatchFlowError("not_found", "Seed dispatch not found");
      }
      return updated;
    });
  },

  async updateStatus(dispatchId: string, payload: UpdateDispatchStatusBody) {
    return await runDispatchFlow(async () => {
      const existing = await loadDispatch(dispatchId);
      if (!existing) {
        throw new DispatchFlowError("not_found", "Seed dispatch not found");
      }
      if (existing.status !== "IN_TRANSIT") {
        throw new DispatchFlowError(
          "invalid_transition",
          "Only in-transit dispatches can change status",
        );
      }

      await db
        .update(dispatches)
        .set({
          status: payload.status,
          ...(payload.remarks !== undefined ? { remarks: payload.remarks } : {}),
          updatedAt: new Date(),
        })
        .where(eq(dispatches.id, dispatchId));

      const updated = await loadDispatch(dispatchId);
      if (!updated) {
        throw new DispatchFlowError("not_found", "Seed dispatch not found");
      }
      return updated;
    });
  },

  async updateDispatch(dispatchId: string, payload: UpdateDispatchBody) {
    return await runDispatchFlow(async () => {
      const existing = await loadDispatch(dispatchId);
      if (!existing) {
        throw new DispatchFlowError("not_found", "Seed dispatch not found");
      }
      if (existing.status === "NULL") {
        throw new DispatchFlowError("not_editable", "A nullified dispatch cannot be edited");
      }

      const grossWeight = payload.grossWeight ?? existing.grossWeight;
      const tareWeight = payload.tareWeight ?? existing.tareWeight;
      const netWeight = resolvedNetWeight(grossWeight, tareWeight);

      await db
        .update(dispatches)
        .set({
          ...(payload.toLocation !== undefined ? { toLocation: payload.toLocation } : {}),
          ...(payload.truckNumber !== undefined ? { truckNumber: payload.truckNumber } : {}),
          ...(payload.dispatchDate !== undefined ? { dispatchDate: payload.dispatchDate } : {}),
          ...(payload.driverMobile !== undefined ? { driverMobile: payload.driverMobile } : {}),
          ...(payload.manualGatePassNumber !== undefined
            ? { manualGatePassNumber: payload.manualGatePassNumber }
            : {}),
          ...(payload.weightSlipNumber !== undefined
            ? { weightSlipNumber: payload.weightSlipNumber }
            : {}),
          ...(payload.grossWeight !== undefined ? { grossWeight: payload.grossWeight } : {}),
          ...(payload.tareWeight !== undefined ? { tareWeight: payload.tareWeight } : {}),
          ...(payload.remarks !== undefined ? { remarks: payload.remarks } : {}),
          ...(netWeight !== undefined ? { netWeight } : {}),
          updatedAt: new Date(),
        })
        .where(eq(dispatches.id, dispatchId));

      const updated = await loadDispatch(dispatchId);
      if (!updated) {
        throw new DispatchFlowError("not_found", "Seed dispatch not found");
      }
      return updated;
    });
  },
};
