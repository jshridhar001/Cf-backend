/**
 * Recount open roguing tasks from the first planting date (Dec 2026 advisory:
 * Oct 30 days, 1–10 Nov 35, after 10 Nov 40) and correct three planting end dates
 * that were entered as December instead of November.
 *
 * Default: dry run (all changes rolled back, report only).
 * Apply:   NODE_ENV=production pnpm db:fix:roguing-due-dates -- --confirm
 *          (or omit NODE_ENV=production to hit DATABASE_URL_DEV)
 */
import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { db, queryClient } from "@/db/index.js";
import { user } from "@/db/schema/access-control.js";
import { farmers } from "@/db/schema/farmer.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import { farmerFields } from "@/db/schema/fields.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { rescheduleFieldTasks } from "@/features/field-operations/field-task/field-task.service.js";
import {
  plantingWindow,
  resolveTaskScheduleDays,
} from "@/features/field-operations/field-task/task-offsets.js";
import { refreshTaskScheduleOverrides } from "@/features/field-operations/field-task/task-schedule-settings.js";

const confirm = process.argv.includes("--confirm");

const OPEN_STATUSES = ["PENDING", "IN_PROGRESS"] as const;

const EXPECTED_ROGUING_DAYS = {
  ROUGING_OCT: 30,
  ROUGING_NOV_1_10: 35,
  ROUGING_NOV_11_18: 40,
  ROUGING_NOV_19_PLUS: 40,
} as const;

const END_DATE_CORRECTIONS = [
  {
    label: "Harcharan 1 (B-101, 24.37 ac)",
    fieldId: "32e2994f-3d38-43fe-81b0-0f8f6729b44f",
    wrongEndDate: "2026-12-24",
    correctEndDate: "2026-11-24",
  },
  {
    label: "Harcharan 4 (B-101, 0.56 ac)",
    fieldId: "f107ae3c-f4ac-4010-93a7-73ddc2d2271b",
    wrongEndDate: "2026-12-24",
    correctEndDate: "2026-11-24",
  },
  {
    label: "Surinder 1 (Santana, 6.09 ac)",
    fieldId: "f92b240a-88d6-46b1-ab1f-788a184e1ef0",
    wrongEndDate: "2026-12-07",
    correctEndDate: "2026-11-07",
  },
] as const;

class DryRunRollback extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function addDays(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function openTaskSnapshot(tx: Tx) {
  return await tx
    .select({
      id: fieldTasks.id,
      plantationId: fieldTasks.plantationId,
      activityType: fieldTasks.activityType,
      dueDate: fieldTasks.dueDate,
      startDate: fieldTasks.startDate,
      endDate: fieldTasks.endDate,
      officer: user.name,
      farmer: farmers.name,
      field: farmerFields.name,
      acres: farmerFields.acres,
      plantedFrom: fieldPlantations.startDate,
      plantedTo: fieldPlantations.endDate,
    })
    .from(fieldTasks)
    .innerJoin(fieldPlantations, eq(fieldPlantations.id, fieldTasks.plantationId))
    .innerJoin(farmerFields, eq(farmerFields.id, fieldTasks.fieldId))
    .innerJoin(farmers, eq(farmers.id, farmerFields.farmerId))
    .innerJoin(user, eq(user.id, fieldTasks.assignedOfficerId))
    .where(inArray(fieldTasks.status, [...OPEN_STATUSES]));
}

type Snapshot = Awaited<ReturnType<typeof openTaskSnapshot>>;

function roguingSummary(rows: Snapshot, today: string) {
  const weekEnd = addDays(today, 7);
  const byOfficer = new Map<string, { fields: number; acres: number }>();
  let overdue = 0;
  let overdueAcres = 0;
  let dueThisWeek = 0;
  let dueThisWeekAcres = 0;

  for (const row of rows) {
    if (row.activityType !== "ROUGING") {
      continue;
    }
    const acres = Number(row.acres);
    if (row.dueDate < today) {
      overdue += 1;
      overdueAcres += acres;
      const entry = byOfficer.get(row.officer) ?? { fields: 0, acres: 0 };
      entry.fields += 1;
      entry.acres += acres;
      byOfficer.set(row.officer, entry);
    } else if (row.dueDate <= weekEnd) {
      dueThisWeek += 1;
      dueThisWeekAcres += acres;
    }
  }

  return {
    overdue: `${overdue} fields (${overdueAcres.toFixed(1)} ac)`,
    dueNext7Days: `${dueThisWeek} fields (${dueThisWeekAcres.toFixed(1)} ac)`,
    overdueByOfficer: Object.fromEntries(
      [...byOfficer.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([officer, v]) => [officer, `${v.fields} fields (${v.acres.toFixed(1)} ac)`]),
    ),
  };
}

async function assertRoguingDays() {
  await refreshTaskScheduleOverrides();
  for (const [key, expected] of Object.entries(EXPECTED_ROGUING_DAYS)) {
    const actual = resolveTaskScheduleDays(key as keyof typeof EXPECTED_ROGUING_DAYS);
    if (actual !== expected) {
      throw new Error(`${key} resolves to ${actual} days, expected ${expected}. Aborting.`);
    }
  }
  console.log("Roguing days resolved: Oct 30, 1–10 Nov 35, 11–18 Nov 40, 19 Nov+ 40");
}

async function fixRoguingDueDates() {
  const isProduction = process.env.NODE_ENV === "production";
  const databaseUrl = isProduction ? process.env.DATABASE_URL : process.env.DATABASE_URL_DEV;
  const databaseHost = new URL(databaseUrl ?? "").hostname;
  const today = todayInIndia();

  console.log(
    `Target: ${isProduction ? "PRODUCTION" : "DEV"} host=${databaseHost || "unknown"} mode=${confirm ? "CONFIRM (writes)" : "DRY RUN (rolled back)"} today=${today}`,
  );

  await assertRoguingDays();

  try {
    await db.transaction(async (tx) => {
      const before = await openTaskSnapshot(tx);

      // 1) Correct the three wrong planting end dates and recount their open tasks.
      const correctedPlantationIds: string[] = [];
      for (const correction of END_DATE_CORRECTIONS) {
        const matches = await tx
          .select({
            id: fieldPlantations.id,
            startDate: fieldPlantations.startDate,
            endDate: fieldPlantations.endDate,
          })
          .from(fieldPlantations)
          .where(
            and(
              eq(fieldPlantations.fieldId, correction.fieldId),
              eq(fieldPlantations.endDate, correction.wrongEndDate),
            ),
          );

        if (matches.length === 0) {
          console.log(
            `${correction.label}: end date is no longer ${correction.wrongEndDate}, skipped`,
          );
          continue;
        }
        if (matches.length > 1) {
          throw new Error(`${correction.label}: ${matches.length} plantations matched. Aborting.`);
        }

        const plantation = matches[0];
        await tx
          .update(fieldPlantations)
          .set({ endDate: correction.correctEndDate })
          .where(eq(fieldPlantations.id, plantation.id));
        await rescheduleFieldTasks(tx, {
          plantationId: plantation.id,
          plantationStartDate: plantation.startDate,
          plantationEndDate: correction.correctEndDate,
          onlyOpen: true,
        });
        correctedPlantationIds.push(plantation.id);
        console.log(
          `${correction.label}: end date ${correction.wrongEndDate} -> ${correction.correctEndDate} (planted from ${plantation.startDate})`,
        );
      }

      // 2) Recount every other open roguing task from the first planting date.
      const openRoguing = before.filter(
        (row) =>
          row.activityType === "ROUGING" && !correctedPlantationIds.includes(row.plantationId),
      );
      for (const row of openRoguing) {
        const window = plantingWindow("ROUGING", row.plantedFrom, row.plantedTo);
        if (
          window.dueDate === row.dueDate &&
          window.startDate === row.startDate &&
          window.endDate === row.endDate
        ) {
          continue;
        }
        await tx
          .update(fieldTasks)
          .set({ startDate: window.startDate, endDate: window.endDate, dueDate: window.dueDate })
          .where(and(eq(fieldTasks.id, row.id), inArray(fieldTasks.status, [...OPEN_STATUSES])));
      }

      // 3) Report.
      const after = await openTaskSnapshot(tx);
      const afterById = new Map(after.map((row) => [row.id, row]));
      const changes = before
        .map((row) => ({ row, next: afterById.get(row.id) }))
        .filter(({ row, next }) => next && next.dueDate !== row.dueDate)
        .map(({ row, next }) => ({
          officer: row.officer,
          farmer: row.farmer,
          field: row.field,
          acres: Number(row.acres),
          activity: row.activityType,
          planted: `${row.plantedFrom}..${next?.plantedTo ?? row.plantedTo ?? row.plantedFrom}`,
          oldDue: row.dueDate,
          newDue: next?.dueDate,
        }))
        .sort((a, b) => a.officer.localeCompare(b.officer) || a.farmer.localeCompare(b.farmer));

      console.table(changes);
      console.log(
        JSON.stringify(
          {
            openRoguingTasks: before.filter((row) => row.activityType === "ROUGING").length,
            tasksWithNewDueDate: changes.length,
            roguingBefore: roguingSummary(before, today),
            roguingAfter: roguingSummary(after, today),
          },
          null,
          2,
        ),
      );

      if (!confirm) {
        throw new DryRunRollback();
      }
    });
    console.log("Committed.");
  } catch (error) {
    if (error instanceof DryRunRollback) {
      console.log("Dry run: all changes rolled back. Re-run with -- --confirm to apply.");
      return;
    }
    throw error;
  }
}

fixRoguingDueDates()
  .then(async () => {
    await queryClient.end({ timeout: 5 });
  })
  .catch(async (error) => {
    console.error(error);
    await queryClient.end({ timeout: 5 });
    process.exit(1);
  });
