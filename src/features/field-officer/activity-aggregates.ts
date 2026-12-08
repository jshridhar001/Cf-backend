import { and, count, eq, inArray, sum } from "drizzle-orm";
import { db } from "@/db/index.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { fieldVisits } from "@/db/schema/field-visit.js";
import { farmerFields } from "@/db/schema/fields.js";
import { fieldIrrigations } from "@/db/schema/irrigation.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { fieldRougings } from "@/db/schema/rouging.js";
import { fieldStripTests } from "@/db/schema/strip-test.js";

export const ZERO_ACRES = "0.000";

export type CountOnlyActivity = { count: number };
export type PlantationActivity = { count: number; acres: string };

export type FieldActivity = {
  plantation: PlantationActivity;
  irrigation: CountOnlyActivity;
  rouging: CountOnlyActivity;
  dehaulming: CountOnlyActivity;
  stripTest: CountOnlyActivity;
  fieldVisit: CountOnlyActivity;
};

export type OfficerActivitySummary = {
  fieldCount: number;
  fieldAcres: string;
  plantation: PlantationActivity;
  irrigation: CountOnlyActivity;
  rouging: CountOnlyActivity;
  dehaulming: CountOnlyActivity;
  stripTestPre: CountOnlyActivity;
  stripTestPost: CountOnlyActivity;
  fieldVisit: CountOnlyActivity;
};

export function toCount(value: number | string | null | undefined) {
  if (value == null) return 0;
  return typeof value === "number" ? value : Number(value);
}

export function toAcres(value: string | null | undefined) {
  if (value == null) return ZERO_ACRES;
  const parsed = Number(value);
  if (Number.isNaN(parsed)) return ZERO_ACRES;
  return parsed.toFixed(3);
}

export function emptyFieldActivity(): FieldActivity {
  return {
    plantation: { count: 0, acres: ZERO_ACRES },
    irrigation: { count: 0 },
    rouging: { count: 0 },
    dehaulming: { count: 0 },
    stripTest: { count: 0 },
    fieldVisit: { count: 0 },
  };
}

export function emptyOfficerSummary(fieldCount = 0): OfficerActivitySummary {
  return {
    fieldCount,
    fieldAcres: ZERO_ACRES,
    plantation: { count: 0, acres: ZERO_ACRES },
    irrigation: { count: 0 },
    rouging: { count: 0 },
    dehaulming: { count: 0 },
    stripTestPre: { count: 0 },
    stripTestPost: { count: 0 },
    fieldVisit: { count: 0 },
  };
}

export async function getOfficerActivitySummary(
  fieldIds: string[],
): Promise<OfficerActivitySummary> {
  const fieldCount = fieldIds.length;
  if (fieldCount === 0) {
    return emptyOfficerSummary(0);
  }

  const [fieldAcresRow] = await db
    .select({ acres: sum(farmerFields.acres) })
    .from(farmerFields)
    .where(inArray(farmerFields.id, fieldIds));

  const [plantationRow] = await db
    .select({
      total: count(),
      acres: sum(fieldPlantations.acresPlanted),
    })
    .from(fieldPlantations)
    .where(inArray(fieldPlantations.fieldId, fieldIds));

  const [irrigationRow] = await db
    .select({ total: count() })
    .from(fieldIrrigations)
    .where(inArray(fieldIrrigations.fieldId, fieldIds));

  const [rougingRow] = await db
    .select({ total: count() })
    .from(fieldRougings)
    .where(inArray(fieldRougings.fieldId, fieldIds));

  const [dehaulmingRow] = await db
    .select({ total: count() })
    .from(fieldDehaulmings)
    .where(inArray(fieldDehaulmings.fieldId, fieldIds));

  const [stripTestPreRow] = await db
    .select({ total: count() })
    .from(fieldStripTests)
    .where(
      and(inArray(fieldStripTests.fieldId, fieldIds), eq(fieldStripTests.type, "PRE_DEHAULMING")),
    );

  const [stripTestPostRow] = await db
    .select({ total: count() })
    .from(fieldStripTests)
    .where(
      and(inArray(fieldStripTests.fieldId, fieldIds), eq(fieldStripTests.type, "POST_DEHAULMING")),
    );

  const [fieldVisitRow] = await db
    .select({ total: count() })
    .from(fieldVisits)
    .where(inArray(fieldVisits.fieldId, fieldIds));

  return {
    fieldCount,
    fieldAcres: toAcres(fieldAcresRow?.acres),
    plantation: {
      count: toCount(plantationRow?.total),
      acres: toAcres(plantationRow?.acres),
    },
    irrigation: { count: toCount(irrigationRow?.total) },
    rouging: { count: toCount(rougingRow?.total) },
    dehaulming: { count: toCount(dehaulmingRow?.total) },
    stripTestPre: { count: toCount(stripTestPreRow?.total) },
    stripTestPost: { count: toCount(stripTestPostRow?.total) },
    fieldVisit: { count: toCount(fieldVisitRow?.total) },
  };
}

export async function getActivityByFieldId(
  fieldIds: string[],
): Promise<Map<string, FieldActivity>> {
  const map = new Map<string, FieldActivity>();
  for (const fieldId of fieldIds) {
    map.set(fieldId, emptyFieldActivity());
  }

  if (fieldIds.length === 0) {
    return map;
  }

  const plantationRows = await db
    .select({
      fieldId: fieldPlantations.fieldId,
      total: count(),
      acres: sum(fieldPlantations.acresPlanted),
    })
    .from(fieldPlantations)
    .where(inArray(fieldPlantations.fieldId, fieldIds))
    .groupBy(fieldPlantations.fieldId);

  for (const row of plantationRows) {
    const activity = map.get(row.fieldId) ?? emptyFieldActivity();
    activity.plantation = {
      count: toCount(row.total),
      acres: toAcres(row.acres),
    };
    map.set(row.fieldId, activity);
  }

  const irrigationRows = await db
    .select({
      fieldId: fieldIrrigations.fieldId,
      total: count(),
    })
    .from(fieldIrrigations)
    .where(inArray(fieldIrrigations.fieldId, fieldIds))
    .groupBy(fieldIrrigations.fieldId);

  for (const row of irrigationRows) {
    const activity = map.get(row.fieldId) ?? emptyFieldActivity();
    activity.irrigation = { count: toCount(row.total) };
    map.set(row.fieldId, activity);
  }

  const rougingRows = await db
    .select({
      fieldId: fieldRougings.fieldId,
      total: count(),
    })
    .from(fieldRougings)
    .where(inArray(fieldRougings.fieldId, fieldIds))
    .groupBy(fieldRougings.fieldId);

  for (const row of rougingRows) {
    const activity = map.get(row.fieldId) ?? emptyFieldActivity();
    activity.rouging = { count: toCount(row.total) };
    map.set(row.fieldId, activity);
  }

  const dehaulmingRows = await db
    .select({
      fieldId: fieldDehaulmings.fieldId,
      total: count(),
    })
    .from(fieldDehaulmings)
    .where(inArray(fieldDehaulmings.fieldId, fieldIds))
    .groupBy(fieldDehaulmings.fieldId);

  for (const row of dehaulmingRows) {
    const activity = map.get(row.fieldId) ?? emptyFieldActivity();
    activity.dehaulming = { count: toCount(row.total) };
    map.set(row.fieldId, activity);
  }

  const stripTestRows = await db
    .select({
      fieldId: fieldStripTests.fieldId,
      total: count(),
    })
    .from(fieldStripTests)
    .where(inArray(fieldStripTests.fieldId, fieldIds))
    .groupBy(fieldStripTests.fieldId);

  for (const row of stripTestRows) {
    const activity = map.get(row.fieldId) ?? emptyFieldActivity();
    activity.stripTest = { count: toCount(row.total) };
    map.set(row.fieldId, activity);
  }

  const fieldVisitRows = await db
    .select({
      fieldId: fieldVisits.fieldId,
      total: count(),
    })
    .from(fieldVisits)
    .where(inArray(fieldVisits.fieldId, fieldIds))
    .groupBy(fieldVisits.fieldId);

  for (const row of fieldVisitRows) {
    const activity = map.get(row.fieldId) ?? emptyFieldActivity();
    activity.fieldVisit = { count: toCount(row.total) };
    map.set(row.fieldId, activity);
  }

  return map;
}
