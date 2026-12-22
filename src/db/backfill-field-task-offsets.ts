import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { db, queryClient } from "@/db/index.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import {
  getPlantingBasedOffset,
  postDehaulmingWindows,
  roguingWindow,
  shiftActivityWindow,
} from "@/features/field-operations/field-task/task-offsets.js";

const OPEN_STATUSES = ["PENDING", "IN_PROGRESS"] as const;

const PLANTING_ACTIVITIES = ["ROUGING", "STRIP_TEST_PRE_DEHAULMING", "DEHAULMING"] as const;

type PlantingActivity = (typeof PLANTING_ACTIVITIES)[number];

function assertDevOnly() {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run backfill-field-task-offsets against production (NODE_ENV=production).",
    );
  }
}

function plantingWindow(
  activity: PlantingActivity,
  plantationStartDate: string,
  plantationEndDate: string | null,
) {
  if (activity === "ROUGING") {
    return roguingWindow(plantationStartDate, plantationEndDate);
  }
  return shiftActivityWindow(
    plantationStartDate,
    plantationEndDate,
    getPlantingBasedOffset(activity, plantationStartDate),
  );
}

async function backfillFieldTaskOffsets() {
  assertDevOnly();

  const databaseName = new URL(process.env.DATABASE_URL_DEV ?? "").pathname.replace(/^\//, "");
  console.log(`Backfilling open field_task dates on ${databaseName || "DEV"}...`);

  const plantations = await db
    .select({
      id: fieldPlantations.id,
      fieldId: fieldPlantations.fieldId,
      startDate: fieldPlantations.startDate,
      endDate: fieldPlantations.endDate,
    })
    .from(fieldPlantations);

  let plantationsScanned = 0;
  let tasksUpdated = 0;
  let harvestInserted = 0;

  for (const plantation of plantations) {
    plantationsScanned += 1;

    const tasks = await db
      .select({
        id: fieldTasks.id,
        activityType: fieldTasks.activityType,
        status: fieldTasks.status,
        assignedOfficerId: fieldTasks.assignedOfficerId,
        completedDehaulmingId: fieldTasks.completedDehaulmingId,
        startDate: fieldTasks.startDate,
        endDate: fieldTasks.endDate,
        dueDate: fieldTasks.dueDate,
      })
      .from(fieldTasks)
      .where(eq(fieldTasks.plantationId, plantation.id));

    const byActivity = new Map(tasks.map((task) => [task.activityType, task]));

    // 1) Planting-based open tasks
    for (const activity of PLANTING_ACTIVITIES) {
      const task = byActivity.get(activity);
      if (!task || !OPEN_STATUSES.includes(task.status as (typeof OPEN_STATUSES)[number])) {
        continue;
      }

      const window = plantingWindow(activity, plantation.startDate, plantation.endDate);
      if (
        task.startDate === window.startDate &&
        task.endDate === window.endDate &&
        task.dueDate === window.dueDate
      ) {
        continue;
      }

      await db
        .update(fieldTasks)
        .set({
          startDate: window.startDate,
          endDate: window.endDate,
          dueDate: window.dueDate,
        })
        .where(and(eq(fieldTasks.id, task.id), inArray(fieldTasks.status, [...OPEN_STATUSES])));
      tasksUpdated += 1;
    }

    // 2) Resolve dehaulming base date for post steps
    const dehaulmingTask = byActivity.get("DEHAULMING");
    let dehaulmingBase = plantingWindow(
      "DEHAULMING",
      plantation.startDate,
      plantation.endDate,
    ).dueDate;

    if (dehaulmingTask?.status === "DONE" && dehaulmingTask.completedDehaulmingId) {
      const [dehaulming] = await db
        .select({ endDate: fieldDehaulmings.endDate })
        .from(fieldDehaulmings)
        .where(eq(fieldDehaulmings.id, dehaulmingTask.completedDehaulmingId))
        .limit(1);
      if (dehaulming) {
        dehaulmingBase = dehaulming.endDate;
      }
    }

    const { postStrip, harvest } = postDehaulmingWindows(dehaulmingBase);

    // 3) Open post-strip
    const postStripTask = byActivity.get("STRIP_TEST_POST_DEHAULMING");
    if (
      postStripTask &&
      OPEN_STATUSES.includes(postStripTask.status as (typeof OPEN_STATUSES)[number])
    ) {
      if (
        postStripTask.startDate !== postStrip.startDate ||
        postStripTask.endDate !== postStrip.endDate ||
        postStripTask.dueDate !== postStrip.dueDate
      ) {
        await db
          .update(fieldTasks)
          .set({
            startDate: postStrip.startDate,
            endDate: postStrip.endDate,
            dueDate: postStrip.dueDate,
          })
          .where(
            and(
              eq(fieldTasks.id, postStripTask.id),
              inArray(fieldTasks.status, [...OPEN_STATUSES]),
            ),
          );
        tasksUpdated += 1;
      }
    }

    // 4) Harvest advisory — update open or insert missing
    const harvestTask = byActivity.get("HARVESTING_ADVISORY");
    if (
      harvestTask &&
      OPEN_STATUSES.includes(harvestTask.status as (typeof OPEN_STATUSES)[number])
    ) {
      if (
        harvestTask.startDate !== harvest.startDate ||
        harvestTask.endDate !== harvest.endDate ||
        harvestTask.dueDate !== harvest.dueDate
      ) {
        await db
          .update(fieldTasks)
          .set({
            startDate: harvest.startDate,
            endDate: harvest.endDate,
            dueDate: harvest.dueDate,
          })
          .where(
            and(eq(fieldTasks.id, harvestTask.id), inArray(fieldTasks.status, [...OPEN_STATUSES])),
          );
        tasksUpdated += 1;
      }
    } else if (!harvestTask) {
      const template =
        postStripTask ??
        dehaulmingTask ??
        byActivity.get("STRIP_TEST_PRE_DEHAULMING") ??
        byActivity.get("ROUGING") ??
        tasks[0];

      if (!template) {
        console.warn(`Skipping harvest insert for plantation ${plantation.id}: no sibling tasks`);
        continue;
      }

      await db.insert(fieldTasks).values({
        fieldId: plantation.fieldId,
        plantationId: plantation.id,
        assignedOfficerId: template.assignedOfficerId,
        activityType: "HARVESTING_ADVISORY",
        status: "PENDING",
        dueDate: harvest.dueDate,
        name: "Harvesting advisory",
        type: "TASK",
        startDate: harvest.startDate,
        endDate: harvest.endDate,
        progress: 0,
        dependencies: postStripTask ? [postStripTask.id] : null,
      });
      harvestInserted += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        plantationsScanned,
        tasksUpdated,
        harvestInserted,
      },
      null,
      2,
    ),
  );
}

backfillFieldTaskOffsets()
  .then(async () => {
    await queryClient.end({ timeout: 5 });
  })
  .catch(async (error) => {
    console.error(error);
    await queryClient.end({ timeout: 5 });
    process.exit(1);
  });
