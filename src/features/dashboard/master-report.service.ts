import { eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { user as officers } from "@/db/schema/access-control.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { farmerFamilies, farmers } from "@/db/schema/farmer.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import { fieldVisits } from "@/db/schema/field-visit.js";
import { farmerFields } from "@/db/schema/fields.js";
import { fieldIrrigations } from "@/db/schema/irrigation.js";
import {
  districts,
  facilities,
  generations,
  seedSizes,
  stations,
  tuberSizes,
  varieties,
  villages,
} from "@/db/schema/masters.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { fieldRougings } from "@/db/schema/rouging.js";
import { seedContracts } from "@/db/schema/seed-contract.js";
import {
  dispatches,
  dispatchRequisitionSizeLines,
  dispatchRequisitions,
} from "@/db/schema/seed-dispatch.js";
import { seedRequisitions } from "@/db/schema/seed-requisition.js";
import {
  fieldStripTestGroups,
  fieldStripTests,
  fieldStripTestTubers,
} from "@/db/schema/strip-test.js";
import { buildMasterReport, type MasterReport } from "@/features/dashboard/master-report.js";

/**
 * Loads every table the master report needs with one bulk query each (no per-farmer queries)
 * and hands the flat rows to the pure builder, which groups and sorts them.
 */
export async function getMasterReport(): Promise<MasterReport> {
  // Run in batches of <= 5 so we stay well below the postgres.js pool size (10)
  // and avoid pipelining onto a busy connection against Supabase's transaction pooler (port 6543).
  const [farmerRows, contractRows, requisitionRows, dispatchStopRows, dispatchSizeLineRows] =
    await Promise.all([
      db
        .select({
          id: farmers.id,
          name: farmers.name,
          accountNumber: farmers.accountNumber,
          mobileNumber: farmers.mobileNumber,
          status: farmers.status,
          accountType: farmers.accountType,
          stationId: stations.id,
          stationName: stations.name,
          villageName: villages.name,
          districtName: districts.name,
          familyId: farmerFamilies.id,
          familyName: farmerFamilies.name,
        })
        .from(farmers)
        .innerJoin(stations, eq(farmers.stationId, stations.id))
        .leftJoin(villages, eq(farmers.villageId, villages.id))
        .leftJoin(districts, eq(farmers.districtId, districts.id))
        .leftJoin(farmerFamilies, eq(farmers.familyId, farmerFamilies.id)),

      db
        .select({
          id: seedContracts.id,
          farmerId: seedContracts.farmerId,
          contractDate: seedContracts.contractDate,
          requisitionDate: seedContracts.requisitionDate,
          status: seedContracts.status,
          varietyId: varieties.id,
          varietyName: varieties.name,
          expectedSizeId: seedSizes.id,
          expectedSizeName: seedSizes.name,
          expectedSeedBagsPerAcre: seedSizes.seedBagsPerAcre,
          requestedBags: seedContracts.requestedBags,
          requestedAcres: seedContracts.requestedAcres,
          fulfilledBags: seedContracts.fulfilledBags,
          fulfilledAcres: seedContracts.fulfilledAcres,
          remarks: seedContracts.remarks,
        })
        .from(seedContracts)
        .innerJoin(varieties, eq(seedContracts.varietyId, varieties.id))
        .leftJoin(seedSizes, eq(seedContracts.expectedSizeId, seedSizes.id)),

      db
        .select({
          id: seedRequisitions.id,
          contractId: seedRequisitions.contractId,
          farmerId: seedContracts.farmerId,
          deliveryDate: seedRequisitions.deliveryDate,
          bags: seedRequisitions.bags,
          acres: seedRequisitions.acres,
          status: seedRequisitions.status,
          approvedAt: seedRequisitions.approvedAt,
          rejectedAt: seedRequisitions.rejectedAt,
          rejectionRemarks: seedRequisitions.rejectionRemarks,
        })
        .from(seedRequisitions)
        .innerJoin(seedContracts, eq(seedRequisitions.contractId, seedContracts.id)),

      db
        .select({
          stopId: dispatchRequisitions.id,
          dispatchId: dispatches.id,
          contractId: dispatchRequisitions.contractId,
          requisitionId: dispatchRequisitions.requisitionId,
          farmerId: seedContracts.farmerId,
          dispatchDate: dispatches.dispatchDate,
          dispatchStatus: dispatches.status,
          receiveStatus: dispatchRequisitions.status,
          receivedAt: dispatchRequisitions.receivedAt,
          truckNumber: dispatches.truckNumber,
          toLocation: dispatches.toLocation,
        })
        .from(dispatchRequisitions)
        .innerJoin(dispatches, eq(dispatchRequisitions.dispatchId, dispatches.id))
        .innerJoin(seedContracts, eq(dispatchRequisitions.contractId, seedContracts.id)),

      db
        .select({
          stopId: dispatchRequisitionSizeLines.dispatchRequisitionId,
          facilityName: facilities.name,
          sizeId: seedSizes.id,
          sizeName: seedSizes.name,
          seedBagsPerAcre: seedSizes.seedBagsPerAcre,
          generationName: generations.name,
          bags: dispatchRequisitionSizeLines.bagQuantity,
        })
        .from(dispatchRequisitionSizeLines)
        .innerJoin(facilities, eq(dispatchRequisitionSizeLines.facilityId, facilities.id))
        .innerJoin(seedSizes, eq(dispatchRequisitionSizeLines.sizeId, seedSizes.id))
        .innerJoin(generations, eq(dispatchRequisitionSizeLines.generationId, generations.id)),
    ]);

  const [fieldRows, plantationRows, taskRows, irrigationRows, rougingRows] = await Promise.all([
    db
      .select({
        id: farmerFields.id,
        farmerId: farmerFields.farmerId,
        name: farmerFields.name,
        acres: farmerFields.acres,
        geoLocation: farmerFields.geoLocation,
        assignedOfficerId: farmerFields.assignedOfficerId,
        assignedOfficerName: officers.name,
      })
      .from(farmerFields)
      .innerJoin(officers, eq(farmerFields.assignedOfficerId, officers.id)),

    db
      .select({
        id: fieldPlantations.id,
        fieldId: fieldPlantations.fieldId,
        contractId: fieldPlantations.contractId,
        varietyName: varieties.name,
        sizeName: seedSizes.name,
        bagCount: fieldPlantations.bagCount,
        acresPlanted: fieldPlantations.acresPlanted,
        startDate: fieldPlantations.startDate,
        endDate: fieldPlantations.endDate,
        remarks: fieldPlantations.remarks,
        mediaUrls: fieldPlantations.mediaUrls,
      })
      .from(fieldPlantations)
      .innerJoin(varieties, eq(fieldPlantations.varietyId, varieties.id))
      .innerJoin(seedSizes, eq(fieldPlantations.sizeId, seedSizes.id)),

    db
      .select({
        id: fieldTasks.id,
        fieldId: fieldTasks.fieldId,
        plantationId: fieldTasks.plantationId,
        activityType: fieldTasks.activityType,
        status: fieldTasks.status,
        dueDate: fieldTasks.dueDate,
        startDate: fieldTasks.startDate,
        endDate: fieldTasks.endDate,
        completedAt: fieldTasks.completedAt,
      })
      .from(fieldTasks),

    db
      .select({
        id: fieldIrrigations.id,
        fieldId: fieldIrrigations.fieldId,
        cycleNumber: fieldIrrigations.cycleNumber,
        startDate: fieldIrrigations.startDate,
        endDate: fieldIrrigations.endDate,
        remarks: fieldIrrigations.remarks,
      })
      .from(fieldIrrigations),

    db
      .select({
        id: fieldRougings.id,
        fieldId: fieldRougings.fieldId,
        startDate: fieldRougings.startDate,
        endDate: fieldRougings.endDate,
        virusInfectedPlantsRemoved: fieldRougings.virusInfectedPlantsRemoved,
        offVarietyTypeRemoval: fieldRougings.offVarietyTypeRemoval,
        remarks: fieldRougings.remarks,
      })
      .from(fieldRougings),
  ]);

  const [dehaulmingRows, stripTestRows, stripTestTuberRows, fieldVisitRows] = await Promise.all([
    db
      .select({
        id: fieldDehaulmings.id,
        fieldId: fieldDehaulmings.fieldId,
        startDate: fieldDehaulmings.startDate,
        endDate: fieldDehaulmings.endDate,
        remarks: fieldDehaulmings.remarks,
      })
      .from(fieldDehaulmings),

    db
      .select({
        id: fieldStripTests.id,
        fieldId: fieldStripTests.fieldId,
        groupId: fieldStripTests.groupId,
        groupName: fieldStripTestGroups.name,
        type: fieldStripTests.type,
        startDate: fieldStripTests.startDate,
        endDate: fieldStripTests.endDate,
        stripLength: fieldStripTests.stripLength,
        stripWidth: fieldStripTests.stripWidth,
        numberOfPlants: fieldStripTests.numberOfPlants,
        stemsPerPlant: fieldStripTests.stemsPerPlant,
        remarks: fieldStripTests.remarks,
      })
      .from(fieldStripTests)
      .innerJoin(fieldStripTestGroups, eq(fieldStripTests.groupId, fieldStripTestGroups.id)),

    db
      .select({
        stripTestId: fieldStripTestTubers.stripTestId,
        tuberSizeName: tuberSizes.name,
        quantity: fieldStripTestTubers.quantity,
        weightKg: fieldStripTestTubers.weightKg,
      })
      .from(fieldStripTestTubers)
      .innerJoin(tuberSizes, eq(fieldStripTestTubers.tuberSizeId, tuberSizes.id)),

    db
      .select({
        id: fieldVisits.id,
        fieldId: fieldVisits.fieldId,
        startDate: fieldVisits.startDate,
        endDate: fieldVisits.endDate,
        observations: fieldVisits.observations,
        mediaUrls: fieldVisits.mediaUrls,
        createdByName: officers.name,
      })
      .from(fieldVisits)
      .leftJoin(officers, eq(fieldVisits.createdById, officers.id)),
  ]);

  return buildMasterReport({
    farmers: farmerRows,
    contracts: contractRows,
    requisitions: requisitionRows,
    dispatchStops: dispatchStopRows,
    dispatchSizeLines: dispatchSizeLineRows,
    fields: fieldRows,
    plantations: plantationRows,
    tasks: taskRows,
    irrigations: irrigationRows,
    rougings: rougingRows,
    dehaulmings: dehaulmingRows,
    stripTests: stripTestRows,
    stripTestTubers: stripTestTuberRows,
    fieldVisits: fieldVisitRows,
  });
}
