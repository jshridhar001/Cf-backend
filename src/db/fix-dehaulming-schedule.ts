/**
 * Removes automatic dehaulming dates (Dec 2026 advisory: the officer enters dehaulming).
 *
 * - Open dehaulming, post-dehaulming strip test and harvest tasks are removed where no
 *   dehaulming is recorded, and recalculated where one is.
 * - Open pre-dehaulming strip tests are recounted from the first planting date.
 *
 * Default: dry run (all changes rolled back, report only).
 * Apply:   NODE_ENV=production pnpm db:fix:dehaulming-schedule -- --confirm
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
import { syncDehaulmingTasks } from "@/features/field-operations/field-task/field-task.service.js";
import {
  plantingWindow,
  resolveTaskScheduleDays,
  TASK_SCHEDULE_KEYS,
} from "@/features/field-operations/field-task/task-offsets.js";
import { refreshTaskScheduleOverrides } from "@/features/field-operations/field-task/task-schedule-settings.js";

const confirm = process.argv.includes("--confirm");

const OPEN_STATUSES = ["PENDING", "IN_PROGRESS"] as const;

class DryRunRollback extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

async function taskSnapshot(tx: Tx) {
  return await tx
    .select({
      id: fieldTasks.id,
      fieldId: fieldTasks.fieldId,
      activityType: fieldTasks.activityType,
      status: fieldTasks.status,
      dueDate: fieldTasks.dueDate,
      startDate: fieldTasks.startDate,
      endDate: fieldTasks.endDate,
      officer: user.name,
      farmer: farmers.name,
      field: farmerFields.name,
      plantedFrom: fieldPlantations.startDate,
      plantedTo: fieldPlantations.endDate,
    })
    .from(fieldTasks)
    .innerJoin(fieldPlantations, eq(fieldPlantations.id, fieldTasks.plantationId))
    .innerJoin(farmerFields, eq(farmerFields.id, fieldTasks.fieldId))
    .innerJoin(farmers, eq(farmers.id, farmerFields.farmerId))
    .innerJoin(user, eq(user.id, fieldTasks.assignedOfficerId));
}

type Snapshot = Awaited<ReturnType<typeof taskSnapshot>>;

function countByActivity(rows: Snapshot) {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const key = `${row.activityType} ${row.status}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function overdueStripTests(rows: Snapshot, today: string) {
  return rows.filter(
    (row) =>
      row.activityType === "STRIP_TEST_PRE_DEHAULMING" &&
      row.status === "PENDING" &&
      row.dueDate < today,
  ).length;
}

async function recountPreStripTests(tx: Tx, rows: Snapshot) {
  for (const row of rows) {
    const isOpen = row.status === "PENDING" || row.status === "IN_PROGRESS";
    if (row.activityType !== "STRIP_TEST_PRE_DEHAULMING" || !isOpen) {
      continue;
    }
    const window = plantingWindow("STRIP_TEST_PRE_DEHAULMING", row.plantedFrom, row.plantedTo);
    if (
      window.dueDate === row.dueDate &&
      window.startDate === row.startDate &&
      window.endDate === row.endDate
    ) {
      continue;
    }
    await tx
      .update(fieldTasks)
      .set(window)
      .where(and(eq(fieldTasks.id, row.id), inArray(fieldTasks.status, [...OPEN_STATUSES])));
  }
}

function describeChanges(before: Snapshot, after: Snapshot) {
  const beforeById = new Map(before.map((row) => [row.id, row]));
  const afterById = new Map(after.map((row) => [row.id, row]));
  const describe = (row: Snapshot[number], oldDue: string, newDue: string) => ({
    officer: row.officer,
    farmer: row.farmer,
    field: row.field,
    activity: row.activityType,
    planted: `${row.plantedFrom}..${row.plantedTo ?? row.plantedFrom}`,
    oldDue,
    newDue,
  });

  const changes = before.flatMap((row) => {
    const next = afterById.get(row.id);
    if (!next) return [describe(row, row.dueDate, "removed")];
    if (next.dueDate === row.dueDate && next.status === row.status) return [];
    return [describe(row, row.dueDate, `${next.dueDate} ${next.status}`)];
  });
  const created = after
    .filter((row) => !beforeById.has(row.id))
    .map((row) => describe(row, "new", `${row.dueDate} ${row.status}`));
  return [...changes, ...created].sort(
    (a, b) =>
      a.officer.localeCompare(b.officer) ||
      a.farmer.localeCompare(b.farmer) ||
      a.field.localeCompare(b.field),
  );
}

async function fixDehaulmingSchedule() {
  const isProduction = process.env.NODE_ENV === "production";
  const databaseUrl = isProduction ? process.env.DATABASE_URL : process.env.DATABASE_URL_DEV;
  const databaseHost = new URL(databaseUrl ?? "").hostname;
  const today = todayInIndia();

  console.log(
    `Target: ${isProduction ? "PRODUCTION" : "DEV"} host=${databaseHost || "unknown"} mode=${confirm ? "CONFIRM (writes)" : "DRY RUN (rolled back)"} today=${today}`,
  );

  await refreshTaskScheduleOverrides();
  console.log(
    "Days in use:",
    Object.fromEntries(TASK_SCHEDULE_KEYS.map((key) => [key, resolveTaskScheduleDays(key)])),
  );

  try {
    await db.transaction(async (tx) => {
      const before = await taskSnapshot(tx);

      await recountPreStripTests(tx, before);
      for (const fieldId of new Set(before.map((row) => row.fieldId))) {
        await syncDehaulmingTasks(tx, fieldId);
      }

      const after = await taskSnapshot(tx);
      const changes = describeChanges(before, after);
      console.table(changes);
      console.log(
        JSON.stringify(
          {
            changes: changes.length,
            tasksBefore: countByActivity(before),
            tasksAfter: countByActivity(after),
            overduePreStripTestsBefore: overdueStripTests(before, today),
            overduePreStripTestsAfter: overdueStripTests(after, today),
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

fixDehaulmingSchedule()
  .then(async () => {
    await queryClient.end({ timeout: 5 });
  })
  .catch(async (error) => {
    console.error(error);
    await queryClient.end({ timeout: 5 });
    process.exit(1);
  });
