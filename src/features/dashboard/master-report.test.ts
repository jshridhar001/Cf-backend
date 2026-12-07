import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMasterReport,
  type MasterContractRow,
  type MasterDispatchSizeLineRow,
  type MasterDispatchStopRow,
  type MasterFarmerRow,
  type MasterFieldRow,
  type MasterReportSource,
} from "@/features/dashboard/master-report.js";

const generatedAt = new Date("2026-06-01T00:00:00.000Z");

function farmer(id: string, name: string, accountNumber = id): MasterFarmerRow {
  return {
    id,
    name,
    accountNumber,
    mobileNumber: "9999999999",
    status: "ACTIVE",
    accountType: "FAMILY_PRIMARY",
    stationId: "station-1",
    stationName: "Station A",
    villageName: null,
    districtName: null,
    familyId: null,
    familyName: null,
  };
}

function contract(
  id: string,
  farmerId: string,
  overrides: Partial<MasterContractRow> = {},
): MasterContractRow {
  return {
    id,
    farmerId,
    contractDate: new Date("2026-01-15T00:00:00.000Z"),
    requisitionDate: null,
    status: "APPROVED",
    varietyId: "variety-1",
    varietyName: "Variety One",
    expectedSizeId: "size-forecast",
    expectedSizeName: "Forecast",
    expectedSeedBagsPerAcre: 8,
    requestedBags: 80,
    requestedAcres: null,
    fulfilledBags: 0,
    fulfilledAcres: "0",
    remarks: null,
    ...overrides,
  };
}

function stop(
  stopId: string,
  contractId: string,
  farmerId: string,
  overrides: Partial<MasterDispatchStopRow> = {},
): MasterDispatchStopRow {
  return {
    stopId,
    dispatchId: `dispatch-${stopId}`,
    contractId,
    requisitionId: null,
    farmerId,
    dispatchDate: new Date("2026-02-01T00:00:00.000Z"),
    dispatchStatus: "DELIVERED",
    receiveStatus: "RECEIVED",
    receivedAt: null,
    truckNumber: "TRUCK-1",
    toLocation: "Village",
    ...overrides,
  };
}

function sizeLine(
  stopId: string,
  bags: number,
  overrides: Partial<MasterDispatchSizeLineRow> = {},
): MasterDispatchSizeLineRow {
  return {
    stopId,
    facilityName: "Facility",
    sizeId: "size-a",
    sizeName: "Size A",
    seedBagsPerAcre: 8,
    generationName: "G1",
    bags,
    ...overrides,
  };
}

function field(id: string, farmerId: string, name: string, acres = "2"): MasterFieldRow {
  return {
    id,
    farmerId,
    name,
    acres,
    geoLocation: null,
    assignedOfficerId: "officer-1",
    assignedOfficerName: "Officer One",
  };
}

function emptySource(overrides: Partial<MasterReportSource> = {}): MasterReportSource {
  return {
    farmers: [],
    contracts: [],
    requisitions: [],
    dispatchStops: [],
    dispatchSizeLines: [],
    fields: [],
    plantations: [],
    tasks: [],
    irrigations: [],
    rougings: [],
    dehaulmings: [],
    stripTests: [],
    stripTestTubers: [],
    fieldVisits: [],
    ...overrides,
  };
}

describe("buildMasterReport", () => {
  it("sorts farmers alphabetically, ignoring case, with deterministic tie-breaks", () => {
    const report = buildMasterReport(
      emptySource({
        farmers: [
          farmer("f-5", "zeenat"),
          farmer("f-3", "Bharat", "20"),
          farmer("f-1", "amit"),
          farmer("f-4", "Bharat", "3"),
          farmer("f-2", "Anil"),
        ],
      }),
      generatedAt,
    );

    assert.deepEqual(
      report.farmers.map((entry) => entry.farmer.id),
      ["f-1", "f-2", "f-4", "f-3", "f-5"],
    );
    assert.equal(report.totals.farmers, 5);
    assert.equal(report.generatedAt, generatedAt.toISOString());
  });

  it("keeps a farmer with no contracts or fields with empty sections and zeroed summary", () => {
    const report = buildMasterReport(emptySource({ farmers: [farmer("f-1", "Amit")] }));
    const entry = report.farmers[0];

    assert.ok(entry);
    assert.deepEqual(entry.seedContracted, []);
    assert.deepEqual(entry.seedRequisitions, []);
    assert.deepEqual(entry.seedDispatched, []);
    assert.deepEqual(entry.fields, []);
    assert.equal(entry.summary.contracts, 0);
    assert.equal(entry.summary.contractedBags, null);
    assert.equal(entry.summary.requisitionedBags, 0);
    assert.equal(entry.summary.dispatchedBags, 0);
    assert.equal(entry.summary.totalFields, 0);
    assert.equal(entry.summary.totalAcres, "0");
  });

  it("keeps a field with no activity and empty step arrays", () => {
    const report = buildMasterReport(
      emptySource({
        farmers: [farmer("f-1", "Amit")],
        fields: [field("field-1", "f-1", "North")],
      }),
    );
    const planted = report.farmers[0]?.fields[0];

    assert.ok(planted);
    assert.equal(planted.name, "North");
    assert.deepEqual(planted.plantations, []);
    assert.deepEqual(planted.irrigations, []);
    assert.deepEqual(planted.rougings, []);
    assert.deepEqual(planted.dehaulmings, []);
    assert.deepEqual(planted.stripTests, []);
    assert.deepEqual(planted.fieldVisits, []);
    assert.deepEqual(planted.timeline, []);
  });

  it("excludes voided dispatches from totals but still lists them", () => {
    const report = buildMasterReport(
      emptySource({
        farmers: [farmer("f-1", "Amit")],
        contracts: [contract("c-1", "f-1")],
        dispatchStops: [
          stop("s-1", "c-1", "f-1"),
          stop("s-void", "c-1", "f-1", {
            dispatchStatus: "NULL",
            dispatchDate: new Date("2026-03-01T00:00:00.000Z"),
          }),
        ],
        dispatchSizeLines: [sizeLine("s-1", 30), sizeLine("s-void", 50)],
      }),
    );
    const entry = report.farmers[0];

    assert.ok(entry);
    assert.deepEqual(
      entry.seedDispatched.map((row) => [row.dispatchRequisitionId, row.status, row.totalBags]),
      [
        ["s-1", "DELIVERED", 30],
        ["s-void", "VOID", 50],
      ],
    );
    assert.equal(entry.summary.dispatchedBags, 30);
    assert.equal(entry.seedContracted[0]?.dispatchedBags, 30);
    assert.equal(entry.seedContracted[0]?.remainingBags, 50);
    assert.equal(report.totals.dispatches, 1);
  });

  it("summarises contracted, requisitioned, dispatched and remaining quantities", () => {
    const report = buildMasterReport(
      emptySource({
        farmers: [farmer("f-1", "Amit")],
        contracts: [
          contract("c-1", "f-1", { requestedBags: 80 }),
          contract("c-2", "f-1", {
            requestedBags: null,
            requestedAcres: "5",
            contractDate: new Date("2026-02-15T00:00:00.000Z"),
          }),
        ],
        requisitions: [
          {
            id: "r-1",
            contractId: "c-1",
            farmerId: "f-1",
            deliveryDate: new Date("2026-02-01T00:00:00.000Z"),
            bags: 40,
            acres: null,
            status: "APPROVED",
            approvedAt: null,
            rejectedAt: null,
            rejectionRemarks: null,
          },
          {
            id: "r-2",
            contractId: "c-1",
            farmerId: "f-1",
            deliveryDate: new Date("2026-01-20T00:00:00.000Z"),
            bags: 10,
            acres: null,
            status: "REJECTED",
            approvedAt: null,
            rejectedAt: null,
            rejectionRemarks: "No stock",
          },
        ],
        dispatchStops: [stop("s-1", "c-1", "f-1")],
        dispatchSizeLines: [sizeLine("s-1", 16)],
      }),
    );
    const entry = report.farmers[0];

    assert.ok(entry);
    assert.deepEqual(
      entry.seedRequisitions.map((row) => row.requisitionId),
      ["r-2", "r-1"],
    );
    assert.equal(entry.summary.contracts, 2);
    // Raw stored commitment — bags contract 80 + acres contract 5 (no bags↔acres fill-in).
    assert.equal(entry.summary.contractedBags, 80);
    assert.equal(entry.summary.contractedAcres, "5");
    assert.equal(entry.seedContracted[0]?.requestedBags, 80);
    assert.equal(entry.seedContracted[0]?.requestedAcres, null);
    assert.equal(entry.seedContracted[1]?.requestedBags, null);
    assert.equal(entry.seedContracted[1]?.requestedAcres, "5");
    assert.equal(entry.summary.requisitionedBags, 40);
    assert.equal(entry.summary.rejectedRequisitions, 1);
    assert.equal(entry.summary.dispatchedBags, 16);
    assert.equal(entry.summary.dispatchedAcres, "2");
    // Native-unit remaining to dispatch: bags 80−16=64; acres contract untouched → 5.
    assert.equal(entry.summary.remainingBags, 64);
    assert.equal(entry.summary.remainingAcres, "5");
    // Remaining to request: bags 80−40=40 (rejected ignored); acres 5−0=5.
    assert.equal(entry.seedContracted[0]?.remainingToRequestBags, 40);
    assert.equal(entry.seedContracted[0]?.remainingToRequestAcres, null);
    assert.equal(entry.seedContracted[1]?.remainingToRequestBags, null);
    assert.equal(entry.seedContracted[1]?.remainingToRequestAcres, "5");
    assert.equal(entry.summary.remainingToRequestBags, 40);
    assert.equal(entry.summary.remainingToRequestAcres, "5");
  });

  it("orders each field timeline by date, then step, and includes field visits", () => {
    const report = buildMasterReport(
      emptySource({
        farmers: [farmer("f-1", "Amit")],
        fields: [field("field-1", "f-1", "North", "2.5"), field("field-2", "f-1", "East", "1.5")],
        plantations: [
          {
            id: "p-1",
            fieldId: "field-1",
            contractId: null,
            varietyName: "Variety One",
            sizeName: "Size A",
            bagCount: 20,
            acresPlanted: "2.5",
            startDate: "2026-03-01",
            endDate: null,
            remarks: null,
            mediaUrls: null,
          },
        ],
        tasks: [
          {
            id: "t-1",
            fieldId: "field-1",
            plantationId: "p-1",
            activityType: "ROUGING",
            status: "DONE",
            dueDate: "2026-03-05",
            startDate: "2026-03-05",
            endDate: "2026-03-05",
            completedAt: new Date("2026-03-06T00:00:00.000Z"),
          },
        ],
        irrigations: [
          {
            id: "i-2",
            fieldId: "field-1",
            cycleNumber: 2,
            startDate: "2026-03-20",
            endDate: "2026-03-20",
            remarks: null,
          },
          {
            id: "i-1",
            fieldId: "field-1",
            cycleNumber: 1,
            startDate: "2026-03-10",
            endDate: "2026-03-10",
            remarks: null,
          },
        ],
        rougings: [
          {
            id: "g-1",
            fieldId: "field-1",
            startDate: "2026-03-10",
            endDate: "2026-03-11",
            virusInfectedPlantsRemoved: "4",
            offVarietyTypeRemoval: null,
            remarks: null,
          },
        ],
        dehaulmings: [
          {
            id: "d-1",
            fieldId: "field-1",
            startDate: "2026-04-01",
            endDate: "2026-04-02",
            remarks: null,
          },
        ],
        stripTests: [
          {
            id: "st-1",
            fieldId: "field-1",
            groupId: "grp-1",
            groupName: "Group 1",
            type: "PRE_DEHAULMING",
            startDate: "2026-03-30",
            endDate: "2026-03-30",
            stripLength: "10",
            stripWidth: "1",
            numberOfPlants: 30,
            stemsPerPlant: null,
            remarks: null,
          },
        ],
        stripTestTubers: [
          { stripTestId: "st-1", tuberSizeName: "B", quantity: 2, weightKg: "0.5" },
          { stripTestId: "st-1", tuberSizeName: "A", quantity: 5, weightKg: "1.5" },
        ],
        fieldVisits: [
          {
            id: "v-1",
            fieldId: "field-1",
            startDate: "2026-03-10",
            endDate: "2026-03-10",
            observations: "Looks healthy",
            mediaUrls: null,
            createdByName: "Officer One",
          },
          {
            id: "v-other",
            fieldId: "field-2",
            startDate: "2026-03-02",
            endDate: "2026-03-02",
            observations: "Other field",
            mediaUrls: null,
            createdByName: null,
          },
        ],
      }),
    );
    const entry = report.farmers[0];

    assert.ok(entry);
    // Fields are ordered by name, so East comes before North.
    assert.deepEqual(
      entry.fields.map((row) => row.name),
      ["East", "North"],
    );

    const north = entry.fields[1];
    assert.ok(north);
    assert.deepEqual(
      north.timeline.map((row) => [row.date, row.step, row.refId]),
      [
        ["2026-03-01", "PLANTATION", "p-1"],
        ["2026-03-10", "IRRIGATION", "i-1"],
        ["2026-03-10", "ROUGING", "g-1"],
        ["2026-03-10", "FIELD_VISIT", "v-1"],
        ["2026-03-20", "IRRIGATION", "i-2"],
        ["2026-03-30", "STRIP_TEST", "st-1"],
        ["2026-04-01", "DEHAULMING", "d-1"],
      ],
    );
    assert.deepEqual(
      north.irrigations.map((row) => row.cycleNumber),
      [1, 2],
    );
    assert.deepEqual(north.plantations[0]?.mediaUrls, []);
    assert.equal(north.plantations[0]?.scheduledTasks[0]?.status, "DONE");
    assert.deepEqual(
      north.stripTests[0]?.tubers.map((row) => row.tuberSize),
      ["A", "B"],
    );
    assert.equal(north.fieldVisits[0]?.createdBy, "Officer One");
    assert.equal(entry.summary.totalFields, 2);
    assert.equal(entry.summary.totalAcres, "4");
    assert.equal(entry.summary.totalAcresPlanted, "2.5");

    // The other field's visit is not mixed into North.
    assert.equal(entry.fields[0]?.fieldVisits[0]?.fieldVisitId, "v-other");
    assert.equal(report.totals.fieldVisits, 2);
  });

  it("does not leak one farmer's data into another", () => {
    const report = buildMasterReport(
      emptySource({
        farmers: [farmer("f-2", "Bina"), farmer("f-1", "Amit")],
        contracts: [contract("c-1", "f-1")],
        fields: [field("field-1", "f-1", "North")],
      }),
    );

    assert.equal(report.farmers[0]?.farmer.name, "Amit");
    assert.equal(report.farmers[0]?.seedContracted.length, 1);
    assert.equal(report.farmers[0]?.fields.length, 1);
    assert.equal(report.farmers[1]?.seedContracted.length, 0);
    assert.equal(report.farmers[1]?.fields.length, 0);
  });
});
