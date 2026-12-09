/**
 * Remove all Kufri Jyoti variety data from the CF system.
 *
 * Default: dry-run (counts only).
 * Apply:   NODE_ENV=production pnpm db:cleanup:kufri-jyoti -- --confirm
 *          (or omit NODE_ENV=production to hit DATABASE_URL_DEV)
 *
 * Optional: --variety "Kufri Jyoti"  (exact match, case-insensitive; default)
 */
import "dotenv/config";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, queryClient } from "@/db/index.js";
import { coldStorageGatePasses } from "@/db/schema/cold-storage-gate-pass.js";
import { facilityStocks } from "@/db/schema/facility-stock.js";
import { farmerStockBalances } from "@/db/schema/farmer-stock.js";
import { facilities, seedSizes, varieties } from "@/db/schema/masters.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import {
  dispatches,
  dispatchRequisitionSizeLines,
  dispatchRequisitions,
} from "@/db/schema/seed-dispatch.js";
import { seedRequisitions } from "@/db/schema/seed-requisition.js";
import { stockTransferLines, stockTransfers } from "@/db/schema/stock-transfer.js";

const confirm = process.argv.includes("--confirm");

function readVarietyNameArg(): string {
  const idx = process.argv.indexOf("--variety");
  if (idx >= 0 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim();
  }
  return "Kufri Jyoti";
}

async function countWhere<T extends { id: unknown }>(
  label: string,
  rows: Promise<T[]>,
): Promise<{ label: string; count: number; ids: string[] }> {
  const list = await rows;
  return {
    label,
    count: list.length,
    ids: list.map((row) => String(row.id)),
  };
}

async function cleanupKufriJyoti() {
  const varietyName = readVarietyNameArg();
  const isProduction = process.env.NODE_ENV === "production";
  const databaseUrl = isProduction ? process.env.DATABASE_URL : process.env.DATABASE_URL_DEV;
  const databaseName = new URL(databaseUrl ?? "").pathname.replace(/^\//, "");

  console.log(
    `Target: ${isProduction ? "PRODUCTION" : "DEV"} db=${databaseName || "unknown"} mode=${confirm ? "CONFIRM (writes)" : "DRY RUN"} variety=${JSON.stringify(varietyName)}`,
  );

  const similar = await db
    .select({ id: varieties.id, name: varieties.name })
    .from(varieties)
    .where(sql`${varieties.name} ILIKE ${"%jyoti%"}`);

  console.log("Varieties matching '*jyoti*':", similar);

  const [variety] = await db
    .select({ id: varieties.id, name: varieties.name })
    .from(varieties)
    .where(sql`lower(${varieties.name}) = ${varietyName.toLowerCase()}`)
    .limit(1);

  if (!variety) {
    throw new Error(
      `Variety not found for exact name ${JSON.stringify(varietyName)}. See %jyoti% matches above.`,
    );
  }

  console.log(`Resolved variety: id=${variety.id} name=${variety.name}`);

  const sizeRows = await db
    .select({ id: seedSizes.id, name: seedSizes.name })
    .from(seedSizes)
    .where(eq(seedSizes.varietyId, variety.id));
  const sizeIds = sizeRows.map((row) => row.id);

  const contractRows = await db
    .select({ id: seedContracts.id })
    .from(seedContracts)
    .where(eq(seedContracts.varietyId, variety.id));
  const contractIds = contractRows.map((row) => row.id);

  const requisitionRows =
    contractIds.length > 0
      ? await db
          .select({ id: seedRequisitions.id })
          .from(seedRequisitions)
          .where(inArray(seedRequisitions.contractId, contractIds))
      : [];
  const requisitionIds = requisitionRows.map((row) => row.id);

  const dispatchStopRows =
    contractIds.length > 0
      ? await db
          .select({
            id: dispatchRequisitions.id,
            dispatchId: dispatchRequisitions.dispatchId,
          })
          .from(dispatchRequisitions)
          .where(inArray(dispatchRequisitions.contractId, contractIds))
      : [];
  const dispatchStopIds = dispatchStopRows.map((row) => row.id);
  const affectedDispatchIds = [...new Set(dispatchStopRows.map((row) => row.dispatchId))];

  const sizeLineRows =
    dispatchStopIds.length > 0
      ? await db
          .select({
            id: dispatchRequisitionSizeLines.id,
            facilityId: dispatchRequisitionSizeLines.facilityId,
            bagQuantity: dispatchRequisitionSizeLines.bagQuantity,
            dispatchStatus: dispatches.status,
          })
          .from(dispatchRequisitionSizeLines)
          .innerJoin(
            dispatchRequisitions,
            eq(dispatchRequisitionSizeLines.dispatchRequisitionId, dispatchRequisitions.id),
          )
          .innerJoin(dispatches, eq(dispatchRequisitions.dispatchId, dispatches.id))
          .where(inArray(dispatchRequisitionSizeLines.dispatchRequisitionId, dispatchStopIds))
      : [];

  const facilityBagDeltas = new Map<string, number>();
  for (const line of sizeLineRows) {
    if (line.dispatchStatus === "NULL") continue;
    facilityBagDeltas.set(
      line.facilityId,
      (facilityBagDeltas.get(line.facilityId) ?? 0) + line.bagQuantity,
    );
  }

  const emptyDispatchIds: string[] = [];
  for (const dispatchId of affectedDispatchIds) {
    const remaining = await db
      .select({ id: dispatchRequisitions.id })
      .from(dispatchRequisitions)
      .where(
        and(
          eq(dispatchRequisitions.dispatchId, dispatchId),
          dispatchStopIds.length > 0
            ? notInArray(dispatchRequisitions.id, dispatchStopIds)
            : sql`true`,
        ),
      )
      .limit(1);
    if (remaining.length === 0) {
      emptyDispatchIds.push(dispatchId);
    }
  }

  const transferLineRows = await db
    .select({
      id: stockTransferLines.id,
      stockTransferId: stockTransferLines.stockTransferId,
    })
    .from(stockTransferLines)
    .where(eq(stockTransferLines.varietyId, variety.id));
  const transferLineIds = transferLineRows.map((row) => row.id);
  const affectedTransferIds = [...new Set(transferLineRows.map((row) => row.stockTransferId))];

  const emptyTransferIds: string[] = [];
  for (const transferId of affectedTransferIds) {
    const remaining = await db
      .select({ id: stockTransferLines.id })
      .from(stockTransferLines)
      .where(
        and(
          eq(stockTransferLines.stockTransferId, transferId),
          transferLineIds.length > 0
            ? notInArray(stockTransferLines.id, transferLineIds)
            : sql`true`,
        ),
      )
      .limit(1);
    if (remaining.length === 0) {
      emptyTransferIds.push(transferId);
    }
  }

  const summary = {
    variety: variety.name,
    varietyId: variety.id,
    seedSizes: sizeRows.length,
    seedContracts: contractIds.length,
    seedRequisitions: requisitionIds.length,
    dispatchStops: dispatchStopIds.length,
    dispatchSizeLines: sizeLineRows.length,
    dispatchesToDeleteWhenEmpty: emptyDispatchIds.length,
    mixedDispatchesLeftIntact: affectedDispatchIds.length - emptyDispatchIds.length,
    facilityBagDecrements: Object.fromEntries(facilityBagDeltas),
    fieldPlantations: (
      await countWhere(
        "plantations",
        db
          .select({ id: fieldPlantations.id })
          .from(fieldPlantations)
          .where(eq(fieldPlantations.varietyId, variety.id)),
      )
    ).count,
    stockTransferLines: transferLineIds.length,
    stockTransfersToDeleteWhenEmpty: emptyTransferIds.length,
    farmerStockBalances: (
      await countWhere(
        "farmerStock",
        db
          .select({ id: farmerStockBalances.id })
          .from(farmerStockBalances)
          .where(eq(farmerStockBalances.varietyId, variety.id)),
      )
    ).count,
    facilityStocks: (
      await countWhere(
        "facilityStock",
        db
          .select({ id: facilityStocks.id })
          .from(facilityStocks)
          .where(eq(facilityStocks.varietyId, variety.id)),
      )
    ).count,
    coldStorageGatePasses: (
      await countWhere(
        "gatePasses",
        db
          .select({ id: coldStorageGatePasses.id })
          .from(coldStorageGatePasses)
          .where(eq(coldStorageGatePasses.varietyId, variety.id)),
      )
    ).count,
  };

  console.log(JSON.stringify(summary, null, 2));

  if (!confirm) {
    console.log("Dry run only. Re-run with --confirm to apply deletes.");
    return;
  }

  await db.transaction(async (tx) => {
    // 1) Dispatch size lines + stops for Jyoti contracts
    if (dispatchStopIds.length > 0) {
      await tx
        .delete(dispatchRequisitionSizeLines)
        .where(inArray(dispatchRequisitionSizeLines.dispatchRequisitionId, dispatchStopIds));
      await tx
        .delete(dispatchRequisitions)
        .where(inArray(dispatchRequisitions.id, dispatchStopIds));
    }

    // 2) Decrement facility counters for non-NULL dispatches
    for (const [facilityId, bags] of facilityBagDeltas) {
      await tx
        .update(facilities)
        .set({
          totalBagsDispatched: sql`greatest(0, ${facilities.totalBagsDispatched} - ${bags})`,
        })
        .where(eq(facilities.id, facilityId));
    }

    // 3) Delete dispatches that only had Jyoti stops
    if (emptyDispatchIds.length > 0) {
      await tx.delete(dispatches).where(inArray(dispatches.id, emptyDispatchIds));
    }

    // 4) Stock transfer lines (and empty parents)
    if (transferLineIds.length > 0) {
      await tx.delete(stockTransferLines).where(inArray(stockTransferLines.id, transferLineIds));
    }
    if (emptyTransferIds.length > 0) {
      await tx.delete(stockTransfers).where(inArray(stockTransfers.id, emptyTransferIds));
    }

    // 5) Plantations for this variety / its sizes (must go before contracts: ON DELETE restrict)
    await tx.delete(fieldPlantations).where(eq(fieldPlantations.varietyId, variety.id));
    if (sizeIds.length > 0) {
      await tx.delete(fieldPlantations).where(inArray(fieldPlantations.sizeId, sizeIds));
      // Edge case: size lines on non-Jyoti stops that somehow used Jyoti sizes
      await tx
        .delete(dispatchRequisitionSizeLines)
        .where(inArray(dispatchRequisitionSizeLines.sizeId, sizeIds));
    }

    // 6) Requisitions then contracts
    if (contractIds.length > 0) {
      await tx.delete(seedRequisitions).where(inArray(seedRequisitions.contractId, contractIds));
      await tx.delete(seedContracts).where(inArray(seedContracts.id, contractIds));
    }

    // 7) Stock balances / gate passes
    await tx.delete(farmerStockBalances).where(eq(farmerStockBalances.varietyId, variety.id));
    await tx.delete(facilityStocks).where(eq(facilityStocks.varietyId, variety.id));
    await tx.delete(coldStorageGatePasses).where(eq(coldStorageGatePasses.varietyId, variety.id));
    if (sizeIds.length > 0) {
      await tx.delete(farmerStockBalances).where(inArray(farmerStockBalances.sizeId, sizeIds));
      await tx.delete(facilityStocks).where(inArray(facilityStocks.sizeId, sizeIds));
      await tx.delete(coldStorageGatePasses).where(inArray(coldStorageGatePasses.sizeId, sizeIds));
      await tx.delete(stockTransferLines).where(inArray(stockTransferLines.sizeId, sizeIds));
    }

    // 8) Seed sizes then variety master
    if (sizeIds.length > 0) {
      await tx
        .update(seedContracts)
        .set({ expectedSizeId: null })
        .where(inArray(seedContracts.expectedSizeId, sizeIds));

      await tx.delete(seedSizes).where(inArray(seedSizes.id, sizeIds));
    }

    await tx.delete(varieties).where(eq(varieties.id, variety.id));
  });

  const leftover = await db
    .select({ id: varieties.id, name: varieties.name })
    .from(varieties)
    .where(sql`lower(${varieties.name}) = ${varietyName.toLowerCase()}`)
    .limit(1);

  if (leftover.length > 0) {
    throw new Error(`Variety still present after cleanup: ${leftover[0].id}`);
  }

  const leftoverContracts = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(seedContracts)
    .where(eq(seedContracts.varietyId, variety.id));

  console.log(
    JSON.stringify(
      {
        deleted: true,
        leftoverContracts: leftoverContracts[0]?.count ?? 0,
        remainingJyotiLike: await db
          .select({ id: varieties.id, name: varieties.name })
          .from(varieties)
          .where(sql`${varieties.name} ILIKE ${"%jyoti%"}`),
      },
      null,
      2,
    ),
  );

  console.log("Kufri Jyoti cleanup complete.");
}

cleanupKufriJyoti()
  .then(async () => {
    await queryClient.end({ timeout: 5 });
  })
  .catch(async (error) => {
    console.error(error);
    await queryClient.end({ timeout: 5 });
    process.exit(1);
  });
