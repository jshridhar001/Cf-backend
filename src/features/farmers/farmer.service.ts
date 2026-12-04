import { and, asc, eq, ne, type SQL, sum } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/index.js";
import { farmerFamilies, farmers } from "@/db/schema/farmer.js";
import { farmerStockBalances } from "@/db/schema/farmer-stock.js";
import {
  districts,
  generations,
  pincodes,
  policeStations,
  postOffices,
  seedSizes,
  states,
  stations,
  varieties,
  villages,
} from "@/db/schema/masters.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import {
  dispatches,
  dispatchRequisitionSizeLines,
  dispatchRequisitions,
} from "@/db/schema/seed-dispatch.js";
import type { CreateFarmerBody, FarmerReportQuery } from "@/features/farmers/farmer.schema.js";
import { buildFarmerSeedReportRow } from "@/features/farmers/farmer-report.js";

const expectedSeedSizes = alias(seedSizes, "expected_seed_size");

const idAndName = { id: true, name: true } as const;

const farmerAddressWith = {
  family: true,
  state: true,
  district: true,
  station: true,
  policeStation: true,
  pincode: true,
  postOffice: true,
  village: true,
} as const;

type FarmerFamilyLink = {
  familyId: string | null;
  accountType: "INDIVIDUAL" | "FAMILY_PRIMARY" | "FAMILY_MEMBER";
};

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function toFarmerValues(data: CreateFarmerBody, familyId: string | null) {
  const columns = { ...data };
  delete columns.familyName;
  delete columns.familyAccountNumber;
  delete columns.familyId;
  return { ...columns, familyId };
}

async function resolveFamilyId(
  tx: DbTransaction,
  data: CreateFarmerBody,
  existing?: FarmerFamilyLink,
) {
  if (!data.accountType) {
    return existing?.familyId ?? null;
  }

  if (data.accountType === "INDIVIDUAL") {
    return null;
  }

  if (data.accountType === "FAMILY_MEMBER") {
    return data.familyId ?? null;
  }

  const name = data.familyName?.trim() ?? "";
  const accountNumber = data.familyAccountNumber?.trim() ?? "";
  const reuseFamilyId =
    existing?.accountType === "FAMILY_PRIMARY" && existing.familyId ? existing.familyId : null;

  if (reuseFamilyId) {
    await tx
      .update(farmerFamilies)
      .set({ name, accountNumber, stationId: data.stationId })
      .where(eq(farmerFamilies.id, reuseFamilyId));
    return reuseFamilyId;
  }

  const [created] = await tx
    .insert(farmerFamilies)
    .values({ name, accountNumber, stationId: data.stationId })
    .returning({ id: farmerFamilies.id });

  return created.id;
}

export const farmersService = {
  async getAllFarmers() {
    return await db.query.farmers.findMany({
      orderBy: [asc(farmers.name)],
      with: {
        ...farmerAddressWith,
        seedContracts: {
          orderBy: (seedContracts, { desc }) => [desc(seedContracts.createdAt)],
          with: {
            variety: true,
            requisitions: {
              orderBy: (requisitions, { asc }) => [asc(requisitions.deliveryDate)],
            },
          },
        },
      },
    });
  },

  async getFarmerById(id: string) {
    const [farmer] = await findFarmersWithDetail(eq(farmers.id, id));
    if (!farmer) return null;
    return shapeFarmerDetail(farmer);
  },

  async getFamilyById(id: string) {
    const family = await db.query.farmerFamilies.findFirst({
      where: eq(farmerFamilies.id, id),
      with: { station: true },
    });

    if (!family) return null;

    const members = await findFarmersWithDetail(eq(farmers.familyId, id));
    return {
      ...family,
      members: members.map(shapeFarmerDetail).sort(compareFamilyMembers),
    };
  },

  async getFarmerStock(farmerId: string) {
    const [farmer] = await db
      .select({ id: farmers.id })
      .from(farmers)
      .where(eq(farmers.id, farmerId))
      .limit(1);

    if (!farmer) return null;

    return await db
      .select({
        id: farmerStockBalances.id,
        farmerId: farmerStockBalances.farmerId,
        varietyId: farmerStockBalances.varietyId,
        sizeId: farmerStockBalances.sizeId,
        generationId: farmerStockBalances.generationId,
        balance: farmerStockBalances.balance,
        createdAt: farmerStockBalances.createdAt,
        updatedAt: farmerStockBalances.updatedAt,
        variety: {
          id: varieties.id,
          name: varieties.name,
        },
        size: {
          id: seedSizes.id,
          name: seedSizes.name,
          seedBagsPerAcre: seedSizes.seedBagsPerAcre,
        },
        generation: {
          id: generations.id,
          name: generations.name,
        },
      })
      .from(farmerStockBalances)
      .innerJoin(varieties, eq(varieties.id, farmerStockBalances.varietyId))
      .innerJoin(seedSizes, eq(seedSizes.id, farmerStockBalances.sizeId))
      .innerJoin(generations, eq(generations.id, farmerStockBalances.generationId))
      .where(eq(farmerStockBalances.farmerId, farmerId))
      .orderBy(asc(varieties.name), asc(seedSizes.name), asc(generations.name));
  },

  async getFamilies() {
    return await db
      .select({
        id: farmerFamilies.id,
        name: farmerFamilies.name,
        accountNumber: farmerFamilies.accountNumber,
        stationId: farmerFamilies.stationId,
      })
      .from(farmerFamilies)
      .orderBy(asc(farmerFamilies.name));
  },

  async createFarmer(data: CreateFarmerBody) {
    const createdId = await db.transaction(async (tx) => {
      const familyId = await resolveFamilyId(tx, data);
      const [created] = await tx
        .insert(farmers)
        .values(toFarmerValues(data, familyId))
        .returning({ id: farmers.id });
      return created.id;
    });

    return await db.query.farmers.findFirst({
      where: eq(farmers.id, createdId),
      with: farmerAddressWith,
    });
  },

  async updateFarmer(id: string, data: CreateFarmerBody) {
    const updatedId = await db.transaction(async (tx) => {
      const existing = await tx.query.farmers.findFirst({
        where: eq(farmers.id, id),
        columns: { id: true, familyId: true, accountType: true },
      });

      if (!existing) {
        return undefined;
      }

      const familyId = await resolveFamilyId(tx, data, existing);
      await tx.update(farmers).set(toFarmerValues(data, familyId)).where(eq(farmers.id, id));
      return id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await db.query.farmers.findFirst({
      where: eq(farmers.id, updatedId),
      with: farmerAddressWith,
    });
  },

  async deleteFarmer(id: string) {
    const [deleted] = await db
      .delete(farmers)
      .where(eq(farmers.id, id))
      .returning({ id: farmers.id });
    return deleted;
  },

  async deleteAllFarmers() {
    return await db.delete(farmers).returning({ id: farmers.id });
  },

  async getAddressOptions() {
    const [
      stateRows,
      districtRows,
      stationRows,
      policeStationRows,
      pincodeRows,
      postOfficeRows,
      villageRows,
    ] = await Promise.all([
      db.select({ id: states.id, name: states.name }).from(states).orderBy(asc(states.name)),
      db
        .select({ id: districts.id, name: districts.name })
        .from(districts)
        .orderBy(asc(districts.name)),
      db
        .select({ id: stations.id, name: stations.name })
        .from(stations)
        .orderBy(asc(stations.name)),
      db
        .select({ id: policeStations.id, name: policeStations.name })
        .from(policeStations)
        .orderBy(asc(policeStations.name)),
      db
        .select({ id: pincodes.id, name: pincodes.name })
        .from(pincodes)
        .orderBy(asc(pincodes.name)),
      db
        .select({ id: postOffices.id, name: postOffices.name })
        .from(postOffices)
        .orderBy(asc(postOffices.name)),
      db
        .select({ id: villages.id, name: villages.name })
        .from(villages)
        .orderBy(asc(villages.name)),
    ]);

    return {
      states: stateRows,
      districts: districtRows,
      stations: stationRows,
      policeStations: policeStationRows,
      pincodes: pincodeRows,
      postOffices: postOfficeRows,
      villages: villageRows,
    };
  },

  async getSeedReport(query: FarmerReportQuery) {
    const conditions = reportConditions(query);
    const requisitionWhere = combineConditions(conditions);
    const sizeWhere = combineConditions([ne(dispatches.status, "NULL"), ...conditions]);

    const requisitionQuery = db
      .select({
        requisitionId: seedContracts.id,
        status: seedContracts.status,
        requisitionDate: seedContracts.requisitionDate,
        contractDate: seedContracts.contractDate,
        requestedBags: seedContracts.requestedBags,
        requestedAcres: seedContracts.requestedAcres,
        farmerId: farmers.id,
        farmerName: farmers.name,
        accountNumber: farmers.accountNumber,
        stationId: stations.id,
        stationName: stations.name,
        familyId: farmerFamilies.id,
        familyName: farmerFamilies.name,
        varietyId: varieties.id,
        varietyName: varieties.name,
        expectedSizeId: expectedSeedSizes.id,
        expectedSizeName: expectedSeedSizes.name,
        expectedSeedBagsPerAcre: expectedSeedSizes.seedBagsPerAcre,
      })
      .from(seedContracts)
      .innerJoin(farmers, eq(seedContracts.farmerId, farmers.id))
      .innerJoin(stations, eq(farmers.stationId, stations.id))
      .innerJoin(varieties, eq(seedContracts.varietyId, varieties.id))
      .leftJoin(farmerFamilies, eq(farmers.familyId, farmerFamilies.id))
      .leftJoin(expectedSeedSizes, eq(seedContracts.expectedSizeId, expectedSeedSizes.id));

    const filteredRequisitions = requisitionWhere
      ? requisitionQuery.where(requisitionWhere)
      : requisitionQuery;

    const sizeQuery = db
      .select({
        requisitionId: dispatchRequisitions.contractId,
        sizeId: seedSizes.id,
        sizeName: seedSizes.name,
        seedBagsPerAcre: seedSizes.seedBagsPerAcre,
        bags: sum(dispatchRequisitionSizeLines.bagQuantity),
      })
      .from(dispatchRequisitionSizeLines)
      .innerJoin(
        dispatchRequisitions,
        eq(dispatchRequisitionSizeLines.dispatchRequisitionId, dispatchRequisitions.id),
      )
      .innerJoin(dispatches, eq(dispatchRequisitions.dispatchId, dispatches.id))
      .innerJoin(seedSizes, eq(dispatchRequisitionSizeLines.sizeId, seedSizes.id))
      .innerJoin(seedContracts, eq(dispatchRequisitions.contractId, seedContracts.id))
      .innerJoin(farmers, eq(seedContracts.farmerId, farmers.id))
      .where(sizeWhere)
      .groupBy(
        dispatchRequisitions.contractId,
        seedSizes.id,
        seedSizes.name,
        seedSizes.seedBagsPerAcre,
      );

    const [requisitionRows, sizeRows] = await Promise.all([
      filteredRequisitions.orderBy(
        asc(farmers.name),
        asc(farmers.accountNumber),
        asc(varieties.name),
        asc(seedContracts.contractDate),
        asc(seedContracts.id),
      ),
      sizeQuery,
    ]);

    const sizesByRequisition = new Map<
      string,
      { sizeId: string; sizeName: string; seedBagsPerAcre: number | null; bags: number }[]
    >();
    for (const row of sizeRows) {
      const sizes = sizesByRequisition.get(row.requisitionId) ?? [];
      sizes.push({
        sizeId: row.sizeId,
        sizeName: row.sizeName,
        seedBagsPerAcre: row.seedBagsPerAcre,
        bags: bagCount(row.bags),
      });
      sizesByRequisition.set(row.requisitionId, sizes);
    }

    return requisitionRows.map((row) =>
      buildFarmerSeedReportRow(
        {
          requisitionId: row.requisitionId,
          status: row.status,
          requisitionDate: row.requisitionDate,
          contractDate: row.contractDate,
          farmer: {
            id: row.farmerId,
            name: row.farmerName,
            accountNumber: row.accountNumber,
            station: { id: row.stationId, name: row.stationName },
            family:
              row.familyId != null && row.familyName != null
                ? { id: row.familyId, name: row.familyName }
                : null,
          },
          variety: { id: row.varietyId, name: row.varietyName },
          expectedSize:
            row.expectedSizeId != null && row.expectedSizeName != null
              ? {
                  id: row.expectedSizeId,
                  name: row.expectedSizeName,
                  seedBagsPerAcre: row.expectedSeedBagsPerAcre,
                }
              : null,
          requestedBags: row.requestedBags,
          requestedAcres: row.requestedAcres,
        },
        sizesByRequisition.get(row.requisitionId) ?? [],
      ),
    );
  },
};

function reportConditions(query: FarmerReportQuery): SQL[] {
  const conditions: SQL[] = [];
  if (query.stationId) conditions.push(eq(farmers.stationId, query.stationId));
  if (query.farmerId) conditions.push(eq(seedContracts.farmerId, query.farmerId));
  if (query.varietyId) conditions.push(eq(seedContracts.varietyId, query.varietyId));
  if (query.status) conditions.push(eq(seedContracts.status, query.status));
  return conditions;
}

function combineConditions(conditions: SQL[]): SQL | undefined {
  const [first, ...rest] = conditions;
  if (!first) return undefined;
  return rest.reduce<SQL>((current, condition) => and(current, condition) ?? current, first);
}

async function findFarmersWithDetail(where: SQL) {
  return await db.query.farmers.findMany({
    where,
    orderBy: [asc(farmers.name)],
    with: {
      ...farmerAddressWith,
      seedContracts: {
        orderBy: (contracts, { desc }) => [desc(contracts.createdAt)],
        with: {
          variety: { columns: idAndName },
          expectedSize: { columns: { id: true, name: true, seedBagsPerAcre: true } },
          requisitions: {
            orderBy: (requisitions, { asc, desc }) => [
              asc(requisitions.deliveryDate),
              desc(requisitions.createdAt),
            ],
          },
          dispatchStops: {
            with: {
              dispatch: true,
              requisition: {
                columns: {
                  id: true,
                  deliveryDate: true,
                  status: true,
                  bags: true,
                  acres: true,
                },
              },
              sizeLines: {
                with: {
                  facility: { columns: idAndName },
                  size: { columns: { id: true, name: true, seedBagsPerAcre: true } },
                  generation: { columns: idAndName },
                },
              },
            },
          },
        },
      },
      fields: {
        orderBy: (fieldRows, { desc }) => [desc(fieldRows.createdAt)],
        with: {
          assignedOfficer: {
            columns: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      },
    },
  });
}

function shapeFarmerDetail(farmer: Awaited<ReturnType<typeof findFarmersWithDetail>>[number]) {
  const { seedContracts: loadedContracts, fields, ...profile } = farmer;
  const requisitions = loadedContracts
    .flatMap((contract) => contract.requisitions)
    .sort((left, right) => {
      const byDate = left.deliveryDate.getTime() - right.deliveryDate.getTime();
      if (byDate !== 0) return byDate;
      return right.createdAt.getTime() - left.createdAt.getTime();
    });

  type LoadedStop = (typeof loadedContracts)[number]["dispatchStops"][number];
  const stopsByDispatchId = new Map<string, Array<Omit<LoadedStop, "dispatch">>>();
  const dispatchById = new Map<string, LoadedStop["dispatch"]>();

  for (const contract of loadedContracts) {
    for (const stop of contract.dispatchStops) {
      const { dispatch, ...rest } = stop;
      const stops = stopsByDispatchId.get(dispatch.id) ?? [];
      stops.push(rest);
      stopsByDispatchId.set(dispatch.id, stops);
      dispatchById.set(dispatch.id, dispatch);
    }
  }

  const seedContracts = loadedContracts.map(
    ({ requisitions: _requisitions, dispatchStops: _dispatchStops, ...contract }) => contract,
  );

  return {
    ...profile,
    seedContracts,
    requisitions,
    dispatches: [...dispatchById.values()]
      .map((dispatch) => ({
        ...dispatch,
        stops: stopsByDispatchId.get(dispatch.id) ?? [],
      }))
      .sort(compareDispatches),
    fields,
  };
}

function compareFamilyMembers(
  left: { accountType: string; name: string },
  right: { accountType: string; name: string },
) {
  const rank = (accountType: string) => (accountType === "FAMILY_PRIMARY" ? 0 : 1);
  const byRole = rank(left.accountType) - rank(right.accountType);
  if (byRole !== 0) return byRole;
  return left.name.localeCompare(right.name);
}

function compareDispatches(
  left: { dispatchDate: Date | null; createdAt: Date },
  right: { dispatchDate: Date | null; createdAt: Date },
) {
  const leftDate = left.dispatchDate?.getTime();
  const rightDate = right.dispatchDate?.getTime();
  if (leftDate != null && rightDate != null && leftDate !== rightDate) return rightDate - leftDate;
  if (leftDate != null && rightDate == null) return -1;
  if (leftDate == null && rightDate != null) return 1;
  return right.createdAt.getTime() - left.createdAt.getTime();
}

function bagCount(value: string | null): number {
  if (value == null) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
