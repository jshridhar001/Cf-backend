import { buildFarmerSeedReportRow } from "@/features/farmers/farmer-report.js";
import { formatDecimal, parseDecimal } from "@/features/seed-dispatch/quantity.js";

/**
 * Pure builders for the farmer-wise master report.
 *
 * The service loads flat rows with bulk queries; everything below groups, sorts and
 * summarises them in memory so the behaviour can be tested without a database.
 */

// --- Source rows (flat, as loaded by the service) ---

export type MasterFarmerRow = {
  id: string;
  name: string;
  accountNumber: string;
  mobileNumber: string;
  status: string;
  accountType: string;
  stationId: string;
  stationName: string;
  villageName: string | null;
  districtName: string | null;
  familyId: string | null;
  familyName: string | null;
};

export type MasterContractRow = {
  id: string;
  farmerId: string;
  contractDate: Date;
  requisitionDate: Date | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  varietyId: string;
  varietyName: string;
  expectedSizeId: string | null;
  expectedSizeName: string | null;
  expectedSeedBagsPerAcre: number | null;
  requestedBags: number | null;
  requestedAcres: string | null;
  fulfilledBags: number;
  fulfilledAcres: string;
  remarks: string | null;
};

export type MasterRequisitionRow = {
  id: string;
  contractId: string;
  farmerId: string;
  deliveryDate: Date;
  bags: number | null;
  acres: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  approvedAt: Date | null;
  rejectedAt: Date | null;
  rejectionRemarks: string | null;
};

export type MasterDispatchStopRow = {
  stopId: string;
  dispatchId: string;
  contractId: string;
  requisitionId: string | null;
  farmerId: string;
  dispatchDate: Date | null;
  /** Raw DB value; `NULL` means the dispatch was voided. */
  dispatchStatus: "IN_TRANSIT" | "DELIVERED" | "NULL";
  receiveStatus: "PENDING" | "RECEIVED";
  receivedAt: Date | null;
  truckNumber: string;
  toLocation: string;
};

export type MasterDispatchSizeLineRow = {
  stopId: string;
  facilityName: string;
  sizeId: string;
  sizeName: string;
  seedBagsPerAcre: number | null;
  generationName: string;
  bags: number;
};

export type MasterFieldRow = {
  id: string;
  farmerId: string;
  name: string;
  acres: string;
  geoLocation: string | null;
  assignedOfficerId: string;
  assignedOfficerName: string;
};

export type MasterPlantationRow = {
  id: string;
  fieldId: string;
  contractId: string | null;
  varietyName: string;
  sizeName: string;
  bagCount: number;
  acresPlanted: string;
  startDate: string;
  endDate: string | null;
  remarks: string | null;
  mediaUrls: string[] | null;
};

export type MasterTaskRow = {
  id: string;
  fieldId: string;
  plantationId: string;
  activityType: string;
  status: string;
  dueDate: string;
  startDate: string;
  endDate: string;
  completedAt: Date | null;
};

export type MasterIrrigationRow = {
  id: string;
  fieldId: string;
  cycleNumber: number;
  startDate: string;
  endDate: string;
  remarks: string | null;
};

export type MasterRougingRow = {
  id: string;
  fieldId: string;
  startDate: string;
  endDate: string;
  virusInfectedPlantsRemoved: string | null;
  offVarietyTypeRemoval: string | null;
  remarks: string | null;
};

export type MasterDehaulmingRow = {
  id: string;
  fieldId: string;
  startDate: string;
  endDate: string;
  remarks: string | null;
};

export type MasterStripTestRow = {
  id: string;
  fieldId: string;
  groupId: string;
  groupName: string;
  type: string;
  startDate: string;
  endDate: string;
  stripLength: string;
  stripWidth: string;
  numberOfPlants: number;
  stemsPerPlant: number | null;
  remarks: string | null;
};

export type MasterStripTestTuberRow = {
  stripTestId: string;
  tuberSizeName: string;
  quantity: number;
  weightKg: string;
};

export type MasterFieldVisitRow = {
  id: string;
  fieldId: string;
  startDate: string;
  endDate: string;
  observations: string;
  mediaUrls: string[] | null;
  createdByName: string | null;
};

export type MasterReportSource = {
  farmers: MasterFarmerRow[];
  contracts: MasterContractRow[];
  requisitions: MasterRequisitionRow[];
  dispatchStops: MasterDispatchStopRow[];
  dispatchSizeLines: MasterDispatchSizeLineRow[];
  fields: MasterFieldRow[];
  plantations: MasterPlantationRow[];
  tasks: MasterTaskRow[];
  irrigations: MasterIrrigationRow[];
  rougings: MasterRougingRow[];
  dehaulmings: MasterDehaulmingRow[];
  stripTests: MasterStripTestRow[];
  stripTestTubers: MasterStripTestTuberRow[];
  fieldVisits: MasterFieldVisitRow[];
};

// --- Output ---

export type MasterReportStep =
  | "PLANTATION"
  | "IRRIGATION"
  | "ROUGING"
  | "DEHAULMING"
  | "STRIP_TEST"
  | "FIELD_VISIT";

export type MasterReportTimelineEntry = {
  date: string;
  endDate: string | null;
  step: MasterReportStep;
  refId: string;
};

export type MasterReportDispatchStatus = "IN_TRANSIT" | "DELIVERED" | "VOID";

export type MasterReportFarmerEntry = ReturnType<typeof buildFarmerEntry>;

export type MasterReport = {
  generatedAt: string;
  totals: {
    farmers: number;
    contracts: number;
    requisitions: number;
    dispatches: number;
    fields: number;
    plantations: number;
    fieldVisits: number;
  };
  farmers: MasterReportFarmerEntry[];
};

// --- Helpers ---

const STEP_ORDER: Record<MasterReportStep, number> = {
  PLANTATION: 0,
  IRRIGATION: 1,
  ROUGING: 2,
  DEHAULMING: 3,
  STRIP_TEST: 4,
  FIELD_VISIT: 5,
};

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Null dates sort last. ISO strings and YYYY-MM-DD strings both sort lexicographically. */
function compareNullableDate(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return compareText(left, right);
}

/** Alphabetical, case- and accent-insensitive; ties broken by account number then id. */
export function compareFarmersAlphabetically(
  left: Pick<MasterFarmerRow, "id" | "name" | "accountNumber">,
  right: Pick<MasterFarmerRow, "id" | "name" | "accountNumber">,
): number {
  const byName = left.name
    .trim()
    .localeCompare(right.name.trim(), "en", { sensitivity: "base", numeric: true });
  if (byName !== 0) return byName;
  const byAccount = left.accountNumber.localeCompare(right.accountNumber, "en", { numeric: true });
  if (byAccount !== 0) return byAccount;
  return compareText(left.id, right.id);
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Sort by date ascending, then id, without mutating the input. */
function sortByDate<T extends { id: string }>(rows: T[], dateOf: (row: T) => string | null): T[] {
  return [...rows].sort(
    (left, right) =>
      compareNullableDate(dateOf(left), dateOf(right)) || compareText(left.id, right.id),
  );
}

function sumDecimals(values: (string | null)[]): string {
  return formatDecimal(values.reduce<number>((sum, value) => sum + parseDecimal(value), 0));
}

function dispatchStatusOf(status: MasterDispatchStopRow["dispatchStatus"]) {
  return status === "NULL" ? "VOID" : status;
}

// --- Per-farmer sections ---

function remainingToRequestForContract(
  contract: MasterContractRow,
  requisitions: MasterRequisitionRow[],
) {
  const live = requisitions.filter(
    (row) => row.contractId === contract.id && row.status !== "REJECTED",
  );
  const requisitionedBags = live.reduce((sum, row) => sum + (row.bags ?? 0), 0);
  const requisitionedAcres = live.reduce((sum, row) => sum + parseDecimal(row.acres), 0);

  return {
    remainingToRequestBags:
      contract.requestedBags == null
        ? null
        : Math.max(0, contract.requestedBags - requisitionedBags),
    remainingToRequestAcres:
      contract.requestedAcres == null
        ? null
        : formatDecimal(Math.max(0, parseDecimal(contract.requestedAcres) - requisitionedAcres)),
  };
}

function buildSeedContracted(
  farmerRow: MasterFarmerRow,
  contracts: MasterContractRow[],
  sizeLinesByStop: Map<string, MasterDispatchSizeLineRow[]>,
  stopsByContract: Map<string, MasterDispatchStopRow[]>,
  requisitions: MasterRequisitionRow[],
) {
  const sorted = sortByDate(contracts, (contract) => iso(contract.contractDate));

  return sorted.map((contract) => {
    // Voided dispatches never count toward what was dispatched.
    const sizes = (stopsByContract.get(contract.id) ?? [])
      .filter((stop) => stop.dispatchStatus !== "NULL")
      .flatMap((stop) => sizeLinesByStop.get(stop.stopId) ?? [])
      .map((line) => ({
        sizeId: line.sizeId,
        sizeName: line.sizeName,
        seedBagsPerAcre: line.seedBagsPerAcre,
        bags: line.bags,
      }));

    const quantities = buildFarmerSeedReportRow(
      {
        requisitionId: contract.id,
        status: contract.status,
        requisitionDate: contract.requisitionDate,
        contractDate: contract.contractDate,
        farmer: {
          id: farmerRow.id,
          name: farmerRow.name,
          accountNumber: farmerRow.accountNumber,
          station: { id: farmerRow.stationId, name: farmerRow.stationName },
          family:
            farmerRow.familyId != null && farmerRow.familyName != null
              ? { id: farmerRow.familyId, name: farmerRow.familyName }
              : null,
        },
        variety: { id: contract.varietyId, name: contract.varietyName },
        expectedSize:
          contract.expectedSizeId != null && contract.expectedSizeName != null
            ? {
                id: contract.expectedSizeId,
                name: contract.expectedSizeName,
                seedBagsPerAcre: contract.expectedSeedBagsPerAcre,
              }
            : null,
        requestedBags: contract.requestedBags,
        requestedAcres: contract.requestedAcres,
      },
      sizes,
    );

    const remainingToRequest = remainingToRequestForContract(contract, requisitions);

    return {
      contractId: contract.id,
      contractDate: contract.contractDate.toISOString(),
      requisitionDate: iso(contract.requisitionDate),
      variety: { id: contract.varietyId, name: contract.varietyName },
      expectedSize: quantities.expectedSize,
      status: contract.status,
      quantityUnit: quantities.quantityUnit,
      // Raw stored commitment — do not fill the other unit via expected-size conversion.
      requestedBags: contract.requestedBags,
      requestedAcres: contract.requestedAcres,
      fulfilledBags: contract.fulfilledBags,
      fulfilledAcres: contract.fulfilledAcres,
      dispatchedBags: quantities.dispatchedBags,
      dispatchedAcres: quantities.dispatchedAcres,
      remainingBags: quantities.remainingBags,
      remainingAcres: quantities.remainingAcres,
      remainingToRequestBags: remainingToRequest.remainingToRequestBags,
      remainingToRequestAcres: remainingToRequest.remainingToRequestAcres,
      dispatchedSizes: quantities.dispatchedSizes,
      remarks: contract.remarks,
    };
  });
}

function buildSeedRequisitions(requisitions: MasterRequisitionRow[]) {
  return sortByDate(requisitions, (requisition) => iso(requisition.deliveryDate)).map(
    (requisition) => ({
      requisitionId: requisition.id,
      contractId: requisition.contractId,
      deliveryDate: requisition.deliveryDate.toISOString(),
      bags: requisition.bags,
      acres: requisition.acres,
      status: requisition.status,
      approvedAt: iso(requisition.approvedAt),
      rejectedAt: iso(requisition.rejectedAt),
      rejectionRemarks: requisition.rejectionRemarks,
    }),
  );
}

function buildSeedDispatched(
  stops: MasterDispatchStopRow[],
  sizeLinesByStop: Map<string, MasterDispatchSizeLineRow[]>,
) {
  const sorted = [...stops].sort(
    (left, right) =>
      compareNullableDate(iso(left.dispatchDate), iso(right.dispatchDate)) ||
      compareText(left.stopId, right.stopId),
  );

  return sorted.map((stop) => {
    const sizeLines = [...(sizeLinesByStop.get(stop.stopId) ?? [])]
      .sort(
        (left, right) =>
          compareText(left.facilityName, right.facilityName) ||
          compareText(left.sizeName, right.sizeName) ||
          compareText(left.generationName, right.generationName),
      )
      .map((line) => ({
        facility: line.facilityName,
        size: line.sizeName,
        generation: line.generationName,
        bags: line.bags,
      }));

    return {
      dispatchId: stop.dispatchId,
      dispatchRequisitionId: stop.stopId,
      contractId: stop.contractId,
      requisitionId: stop.requisitionId,
      dispatchDate: iso(stop.dispatchDate),
      status: dispatchStatusOf(stop.dispatchStatus) as MasterReportDispatchStatus,
      receiveStatus: stop.receiveStatus,
      receivedAt: iso(stop.receivedAt),
      truckNumber: stop.truckNumber,
      toLocation: stop.toLocation,
      sizeLines,
      totalBags: sizeLines.reduce((sum, line) => sum + line.bags, 0),
    };
  });
}

type FieldSources = {
  plantationsByField: Map<string, MasterPlantationRow[]>;
  tasksByPlantation: Map<string, MasterTaskRow[]>;
  irrigationsByField: Map<string, MasterIrrigationRow[]>;
  rougingsByField: Map<string, MasterRougingRow[]>;
  dehaulmingsByField: Map<string, MasterDehaulmingRow[]>;
  stripTestsByField: Map<string, MasterStripTestRow[]>;
  tubersByStripTest: Map<string, MasterStripTestTuberRow[]>;
  visitsByField: Map<string, MasterFieldVisitRow[]>;
};

function buildField(field: MasterFieldRow, sources: FieldSources) {
  const plantationRows = sortByDate(
    sources.plantationsByField.get(field.id) ?? [],
    (row) => row.startDate,
  );
  const irrigationRows = sortByDate(
    sources.irrigationsByField.get(field.id) ?? [],
    (row) => row.startDate,
  );
  const rougingRows = sortByDate(
    sources.rougingsByField.get(field.id) ?? [],
    (row) => row.startDate,
  );
  const dehaulmingRows = sortByDate(
    sources.dehaulmingsByField.get(field.id) ?? [],
    (row) => row.startDate,
  );
  const stripTestRows = sortByDate(
    sources.stripTestsByField.get(field.id) ?? [],
    (row) => row.startDate,
  );
  const visitRows = sortByDate(sources.visitsByField.get(field.id) ?? [], (row) => row.startDate);

  const plantations = plantationRows.map((plantation) => ({
    plantationId: plantation.id,
    contractId: plantation.contractId,
    variety: plantation.varietyName,
    size: plantation.sizeName,
    bagCount: plantation.bagCount,
    acresPlanted: plantation.acresPlanted,
    startDate: plantation.startDate,
    endDate: plantation.endDate,
    remarks: plantation.remarks,
    mediaUrls: plantation.mediaUrls ?? [],
    scheduledTasks: sortByDate(
      sources.tasksByPlantation.get(plantation.id) ?? [],
      (task) => task.dueDate,
    ).map((task) => ({
      taskId: task.id,
      activityType: task.activityType,
      status: task.status,
      dueDate: task.dueDate,
      startDate: task.startDate,
      endDate: task.endDate,
      completedAt: iso(task.completedAt),
    })),
  }));

  const irrigations = irrigationRows.map((row) => ({
    irrigationId: row.id,
    cycleNumber: row.cycleNumber,
    startDate: row.startDate,
    endDate: row.endDate,
    remarks: row.remarks,
  }));

  const rougings = rougingRows.map((row) => ({
    rougingId: row.id,
    startDate: row.startDate,
    endDate: row.endDate,
    virusInfectedPlantsRemoved: row.virusInfectedPlantsRemoved,
    offVarietyTypeRemoval: row.offVarietyTypeRemoval,
    remarks: row.remarks,
  }));

  const dehaulmings = dehaulmingRows.map((row) => ({
    dehaulmingId: row.id,
    startDate: row.startDate,
    endDate: row.endDate,
    remarks: row.remarks,
  }));

  const stripTests = stripTestRows.map((row) => ({
    stripTestId: row.id,
    groupId: row.groupId,
    groupName: row.groupName,
    type: row.type,
    startDate: row.startDate,
    endDate: row.endDate,
    stripLength: row.stripLength,
    stripWidth: row.stripWidth,
    numberOfPlants: row.numberOfPlants,
    stemsPerPlant: row.stemsPerPlant,
    remarks: row.remarks,
    tubers: [...(sources.tubersByStripTest.get(row.id) ?? [])]
      .sort((left, right) => compareText(left.tuberSizeName, right.tuberSizeName))
      .map((tuber) => ({
        tuberSize: tuber.tuberSizeName,
        quantity: tuber.quantity,
        weightKg: tuber.weightKg,
      })),
  }));

  const fieldVisits = visitRows.map((row) => ({
    fieldVisitId: row.id,
    startDate: row.startDate,
    endDate: row.endDate,
    observations: row.observations,
    mediaUrls: row.mediaUrls ?? [],
    createdBy: row.createdByName,
  }));

  const timeline: MasterReportTimelineEntry[] = [
    ...plantations.map((row) => ({
      date: row.startDate,
      endDate: row.endDate,
      step: "PLANTATION" as const,
      refId: row.plantationId,
    })),
    ...irrigations.map((row) => ({
      date: row.startDate,
      endDate: row.endDate,
      step: "IRRIGATION" as const,
      refId: row.irrigationId,
    })),
    ...rougings.map((row) => ({
      date: row.startDate,
      endDate: row.endDate,
      step: "ROUGING" as const,
      refId: row.rougingId,
    })),
    ...dehaulmings.map((row) => ({
      date: row.startDate,
      endDate: row.endDate,
      step: "DEHAULMING" as const,
      refId: row.dehaulmingId,
    })),
    ...stripTests.map((row) => ({
      date: row.startDate,
      endDate: row.endDate,
      step: "STRIP_TEST" as const,
      refId: row.stripTestId,
    })),
    ...fieldVisits.map((row) => ({
      date: row.startDate,
      endDate: row.endDate,
      step: "FIELD_VISIT" as const,
      refId: row.fieldVisitId,
    })),
  ].sort(
    (left, right) =>
      compareText(left.date, right.date) ||
      STEP_ORDER[left.step] - STEP_ORDER[right.step] ||
      compareText(left.refId, right.refId),
  );

  return {
    fieldId: field.id,
    name: field.name,
    acres: field.acres,
    geoLocation: field.geoLocation,
    assignedOfficer: { id: field.assignedOfficerId, name: field.assignedOfficerName },
    plantations,
    irrigations,
    rougings,
    dehaulmings,
    stripTests,
    fieldVisits,
    timeline,
  };
}

type FarmerSources = {
  contractsByFarmer: Map<string, MasterContractRow[]>;
  requisitionsByFarmer: Map<string, MasterRequisitionRow[]>;
  stopsByFarmer: Map<string, MasterDispatchStopRow[]>;
  stopsByContract: Map<string, MasterDispatchStopRow[]>;
  sizeLinesByStop: Map<string, MasterDispatchSizeLineRow[]>;
  fieldsByFarmer: Map<string, MasterFieldRow[]>;
  fieldSources: FieldSources;
};

function buildFarmerEntry(farmerRow: MasterFarmerRow, sources: FarmerSources) {
  const requisitionRows = sources.requisitionsByFarmer.get(farmerRow.id) ?? [];
  const seedContracted = buildSeedContracted(
    farmerRow,
    sources.contractsByFarmer.get(farmerRow.id) ?? [],
    sources.sizeLinesByStop,
    sources.stopsByContract,
    requisitionRows,
  );
  const seedRequisitions = buildSeedRequisitions(requisitionRows);
  const seedDispatched = buildSeedDispatched(
    sources.stopsByFarmer.get(farmerRow.id) ?? [],
    sources.sizeLinesByStop,
  );

  const fieldRows = [...(sources.fieldsByFarmer.get(farmerRow.id) ?? [])].sort(
    (left, right) =>
      left.name.localeCompare(right.name, "en", { sensitivity: "base", numeric: true }) ||
      compareText(left.id, right.id),
  );
  const fields = fieldRows.map((field) => buildField(field, sources.fieldSources));

  // Requisitions that were rejected never became demand, so they are left out of the totals.
  const liveRequisitions = requisitionRows.filter((row) => row.status !== "REJECTED");

  const sumNullable = (values: (number | string | null)[]): number | null => {
    const known = values.filter((value): value is number | string => value != null);
    if (known.length === 0) return null;
    return known.reduce<number>((sum, value) => sum + parseDecimal(value), 0);
  };
  const nullableDecimal = (values: (string | null)[]) => {
    const total = sumNullable(values);
    return total == null ? null : formatDecimal(total);
  };

  // Remaining-to-dispatch summary uses each contract's native unit only so totals stay
  // comparable to raw contracted bags/acres (no bags↔acres fill-in).
  const remainingToDispatchBags = sumNullable(
    seedContracted.map((row) => (row.quantityUnit === "BAGS" ? row.remainingBags : null)),
  );
  const remainingToDispatchAcres = nullableDecimal(
    seedContracted.map((row) => (row.quantityUnit === "ACRES" ? row.remainingAcres : null)),
  );

  const summary = {
    contracts: seedContracted.length,
    // Raw stored commitment — same basis as the seed-contract overview.
    contractedBags: sumNullable(seedContracted.map((row) => row.requestedBags)),
    contractedAcres: nullableDecimal(seedContracted.map((row) => row.requestedAcres)),
    requisitionedBags: liveRequisitions.reduce((sum, row) => sum + (row.bags ?? 0), 0),
    requisitionedAcres: sumDecimals(liveRequisitions.map((row) => row.acres)),
    rejectedRequisitions: requisitionRows.length - liveRequisitions.length,
    dispatchedBags: seedDispatched
      .filter((row) => row.status !== "VOID")
      .reduce((sum, row) => sum + row.totalBags, 0),
    dispatchedAcres: nullableDecimal(seedContracted.map((row) => row.dispatchedAcres)),
    remainingBags: remainingToDispatchBags,
    remainingAcres: remainingToDispatchAcres,
    remainingToRequestBags: sumNullable(seedContracted.map((row) => row.remainingToRequestBags)),
    remainingToRequestAcres: nullableDecimal(
      seedContracted.map((row) => row.remainingToRequestAcres),
    ),
    totalFields: fields.length,
    totalAcres: sumDecimals(fields.map((field) => field.acres)),
    totalAcresPlanted: sumDecimals(
      fields.flatMap((field) => field.plantations.map((plantation) => plantation.acresPlanted)),
    ),
  };

  return {
    farmer: {
      id: farmerRow.id,
      name: farmerRow.name,
      accountNumber: farmerRow.accountNumber,
      mobileNumber: farmerRow.mobileNumber,
      status: farmerRow.status,
      accountType: farmerRow.accountType,
      station: { id: farmerRow.stationId, name: farmerRow.stationName },
      village: farmerRow.villageName,
      district: farmerRow.districtName,
      family:
        farmerRow.familyId != null && farmerRow.familyName != null
          ? { id: farmerRow.familyId, name: farmerRow.familyName }
          : null,
    },
    seedContracted,
    seedRequisitions,
    seedDispatched,
    summary,
    fields,
  };
}

// --- Entry point ---

export function buildMasterReport(
  source: MasterReportSource,
  generatedAt: Date = new Date(),
): MasterReport {
  const sources: FarmerSources = {
    contractsByFarmer: groupBy(source.contracts, (row) => row.farmerId),
    requisitionsByFarmer: groupBy(source.requisitions, (row) => row.farmerId),
    stopsByFarmer: groupBy(source.dispatchStops, (row) => row.farmerId),
    stopsByContract: groupBy(source.dispatchStops, (row) => row.contractId),
    sizeLinesByStop: groupBy(source.dispatchSizeLines, (row) => row.stopId),
    fieldsByFarmer: groupBy(source.fields, (row) => row.farmerId),
    fieldSources: {
      plantationsByField: groupBy(source.plantations, (row) => row.fieldId),
      tasksByPlantation: groupBy(source.tasks, (row) => row.plantationId),
      irrigationsByField: groupBy(source.irrigations, (row) => row.fieldId),
      rougingsByField: groupBy(source.rougings, (row) => row.fieldId),
      dehaulmingsByField: groupBy(source.dehaulmings, (row) => row.fieldId),
      stripTestsByField: groupBy(source.stripTests, (row) => row.fieldId),
      tubersByStripTest: groupBy(source.stripTestTubers, (row) => row.stripTestId),
      visitsByField: groupBy(source.fieldVisits, (row) => row.fieldId),
    },
  };

  const farmers = [...source.farmers]
    .sort(compareFarmersAlphabetically)
    .map((farmerRow) => buildFarmerEntry(farmerRow, sources));

  return {
    generatedAt: generatedAt.toISOString(),
    totals: {
      farmers: farmers.length,
      contracts: source.contracts.length,
      requisitions: source.requisitions.length,
      dispatches: source.dispatchStops.filter((stop) => stop.dispatchStatus !== "NULL").length,
      fields: source.fields.length,
      plantations: source.plantations.length,
      fieldVisits: source.fieldVisits.length,
    },
    farmers,
  };
}
