import type { ExtractTablesWithRelations } from "drizzle-orm";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import { db } from "@/db/index.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import { farmerFields } from "@/db/schema/fields.js";
import type * as schema from "@/db/schema/index.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { fieldStripTests } from "@/db/schema/strip-test.js";
import { getDailyReport } from "@/features/field-operations/field-task/daily-report.service.js";
import type {
  DailyReportQuery,
  ListFieldTaskQuery,
  UpdateFieldTaskBody,
} from "@/features/field-operations/field-task/field-task.schema.js";
import {
  addCalendarDays,
  calendarDaysBetween,
  curingSchedule,
  isSameCrop,
  plantingWindow,
} from "@/features/field-operations/field-task/task-offsets.js";
import { refreshTaskScheduleOverrides } from "@/features/field-operations/field-task/task-schedule-settings.js";

type DbExecutor = PgTransaction<
  PostgresJsQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

const OPEN_TASK_STATUSES = ["PENDING", "IN_PROGRESS"] as const;

const PLANTING_BASED_STEPS = [
  { activityType: "ROUGING", name: "Rouging" },
  { activityType: "STRIP_TEST_PRE_DEHAULMING", name: "Strip test pre-dehaulming" },
] as const satisfies ReadonlyArray<{
  activityType: "ROUGING" | "STRIP_TEST_PRE_DEHAULMING";
  name: string;
}>;

const POST_DEHAULMING_STEPS = [
  { activityType: "STRIP_TEST_POST_DEHAULMING", name: "Strip test post-dehaulming" },
  { activityType: "HARVESTING_ADVISORY", name: "Harvesting advisory" },
] as const satisfies ReadonlyArray<{
  activityType: "STRIP_TEST_POST_DEHAULMING" | "HARVESTING_ADVISORY";
  name: string;
}>;

const idAndName = { id: true, name: true } as const;

const fieldTaskWith = {
  field: {
    columns: {
      id: true,
      name: true,
      acres: true,
      farmerId: true,
    },
    with: {
      farmer: {
        columns: idAndName,
        with: {
          station: { columns: idAndName },
          family: { columns: idAndName },
        },
      },
    },
  },
  plantation: {
    columns: {
      id: true,
      startDate: true,
      endDate: true,
    },
  },
  assignedOfficer: {
    columns: {
      id: true,
      name: true,
      email: true,
    },
  },
} as const;

type ScheduleFieldTasksInput = {
  fieldId: string;
  plantationId: string;
  plantationStartDate: string;
  plantationEndDate: string | null;
  assignedOfficerId: string;
};

type RescheduleFieldTasksInput = {
  plantationId: string;
  plantationStartDate: string;
  plantationEndDate: string | null;
  /** Leave DONE and CANCELLED tasks untouched. */
  onlyOpen?: boolean;
};

type CompleteFieldTaskInput = {
  fieldId: string;
} & (
  | { activityType: "ROUGING"; completedRougingId: string }
  | {
      activityType: "STRIP_TEST_PRE_DEHAULMING" | "STRIP_TEST_POST_DEHAULMING";
      completedStripTestId: string;
    }
);

function completionColumns(input: CompleteFieldTaskInput) {
  if (input.activityType === "ROUGING") {
    return { completedRougingId: input.completedRougingId };
  }

  return { completedStripTestId: input.completedStripTestId };
}

/**
 * Creates the planting-based tasks. Dehaulming and later tasks are only created once an
 * officer records the actual dehaulming (see `syncDehaulmingTasks`).
 */
export async function scheduleFieldTasks(tx: DbExecutor, input: ScheduleFieldTasksInput) {
  await refreshTaskScheduleOverrides();
  let previousTaskId: string | null = null;

  for (const step of PLANTING_BASED_STEPS) {
    const window = plantingWindow(
      step.activityType,
      input.plantationStartDate,
      input.plantationEndDate,
    );
    const dependencies = previousTaskId ? [previousTaskId] : null;

    const inserted: { id: string }[] = await tx
      .insert(fieldTasks)
      .values({
        fieldId: input.fieldId,
        plantationId: input.plantationId,
        assignedOfficerId: input.assignedOfficerId,
        activityType: step.activityType,
        status: "PENDING",
        dueDate: window.dueDate,
        name: step.name,
        type: "TASK",
        startDate: window.startDate,
        endDate: window.endDate,
        progress: 0,
        dependencies,
      })
      .returning({ id: fieldTasks.id });

    const createdId = inserted[0]?.id;
    if (!createdId) {
      throw new Error("Field task was not created.");
    }

    previousTaskId = createdId;
  }

  // Planting may be entered after dehaulming was already recorded.
  await syncDehaulmingTasks(tx, input.fieldId);
}

export async function rescheduleFieldTasks(tx: DbExecutor, input: RescheduleFieldTasksInput) {
  await refreshTaskScheduleOverrides();
  const statusFilter = input.onlyOpen ? [inArray(fieldTasks.status, [...OPEN_TASK_STATUSES])] : [];

  for (const step of PLANTING_BASED_STEPS) {
    const window = plantingWindow(
      step.activityType,
      input.plantationStartDate,
      input.plantationEndDate,
    );

    await tx
      .update(fieldTasks)
      .set({
        startDate: window.startDate,
        endDate: window.endDate,
        dueDate: window.dueDate,
      })
      .where(
        and(
          eq(fieldTasks.plantationId, input.plantationId),
          eq(fieldTasks.activityType, step.activityType),
          ...statusFilter,
        ),
      );
  }
}

/**
 * Brings the dehaulming, post-dehaulming strip test and harvest tasks in line with the
 * dehaulming recorded on a field. Without a recorded dehaulming these tasks do not exist.
 * Completed post-dehaulming tasks are never changed.
 */
export async function syncDehaulmingTasks(tx: DbExecutor, fieldId: string) {
  await refreshTaskScheduleOverrides();

  // Lock the field so concurrent saves cannot create the same tasks twice.
  const [field] = await tx
    .select({ assignedOfficerId: farmerFields.assignedOfficerId })
    .from(farmerFields)
    .where(eq(farmerFields.id, fieldId))
    .limit(1)
    .for("update");
  if (!field) {
    return;
  }

  const plantations = await tx
    .select({ id: fieldPlantations.id, startDate: fieldPlantations.startDate })
    .from(fieldPlantations)
    .where(eq(fieldPlantations.fieldId, fieldId));
  const dehaulmings = await tx
    .select({
      id: fieldDehaulmings.id,
      startDate: fieldDehaulmings.startDate,
      endDate: fieldDehaulmings.endDate,
    })
    .from(fieldDehaulmings)
    .where(eq(fieldDehaulmings.fieldId, fieldId))
    .orderBy(asc(fieldDehaulmings.endDate), asc(fieldDehaulmings.createdAt));
  const postStripTests = await tx
    .select({ id: fieldStripTests.id, startDate: fieldStripTests.startDate })
    .from(fieldStripTests)
    .where(and(eq(fieldStripTests.fieldId, fieldId), eq(fieldStripTests.type, "POST_DEHAULMING")))
    .orderBy(asc(fieldStripTests.startDate), asc(fieldStripTests.createdAt));

  for (const plantation of plantations) {
    const dehaulming = dehaulmings
      .filter((row) => isSameCrop(plantation.startDate, row.startDate))
      .at(-1);

    if (!dehaulming) {
      await tx
        .delete(fieldTasks)
        .where(
          and(
            eq(fieldTasks.plantationId, plantation.id),
            eq(fieldTasks.activityType, "DEHAULMING"),
          ),
        );
      await tx.delete(fieldTasks).where(
        and(
          eq(fieldTasks.plantationId, plantation.id),
          inArray(
            fieldTasks.activityType,
            POST_DEHAULMING_STEPS.map((step) => step.activityType),
          ),
          inArray(fieldTasks.status, [...OPEN_TASK_STATUSES]),
        ),
      );
      continue;
    }

    const existing = await tx
      .select({
        id: fieldTasks.id,
        activityType: fieldTasks.activityType,
        status: fieldTasks.status,
        completedAt: fieldTasks.completedAt,
      })
      .from(fieldTasks)
      .where(eq(fieldTasks.plantationId, plantation.id));
    const byActivity = new Map(existing.map((task) => [task.activityType, task]));

    const dehaulmingTask = byActivity.get("DEHAULMING");
    const dehaulmingValues = {
      status: "DONE" as const,
      progress: 100,
      startDate: dehaulming.startDate,
      endDate: dehaulming.endDate,
      dueDate: dehaulming.endDate,
      completedDehaulmingId: dehaulming.id,
      completedAt: dehaulmingTask?.completedAt ?? new Date(),
    };
    let previousTaskId = dehaulmingTask?.id;
    if (dehaulmingTask) {
      await tx.update(fieldTasks).set(dehaulmingValues).where(eq(fieldTasks.id, dehaulmingTask.id));
    } else {
      const preStripTaskId = byActivity.get("STRIP_TEST_PRE_DEHAULMING")?.id;
      const [created] = await tx
        .insert(fieldTasks)
        .values({
          ...dehaulmingValues,
          fieldId,
          plantationId: plantation.id,
          assignedOfficerId: field.assignedOfficerId,
          activityType: "DEHAULMING",
          name: "Dehaulming",
          type: "TASK",
          dependencies: preStripTaskId ? [preStripTaskId] : null,
        })
        .returning({ id: fieldTasks.id });
      previousTaskId = created.id;
    }

    const { earliestHarvestDate } = curingSchedule(dehaulming.endDate);
    const postStripTest = postStripTests.find(
      (row) =>
        row.startDate >= dehaulming.endDate && isSameCrop(plantation.startDate, row.startDate),
    );

    for (const step of POST_DEHAULMING_STEPS) {
      const task = byActivity.get(step.activityType);
      const isOpen = !task || task.status === "PENDING" || task.status === "IN_PROGRESS";
      if (!isOpen) {
        previousTaskId = task.id;
        continue;
      }

      const values = {
        startDate: earliestHarvestDate,
        endDate: earliestHarvestDate,
        dueDate: earliestHarvestDate,
        // The strip test may have been entered before the dehaulming was.
        ...(step.activityType === "STRIP_TEST_POST_DEHAULMING" && postStripTest
          ? {
              status: "DONE" as const,
              progress: 100,
              completedAt: new Date(),
              completedStripTestId: postStripTest.id,
            }
          : {}),
      };
      if (task) {
        await tx.update(fieldTasks).set(values).where(eq(fieldTasks.id, task.id));
        previousTaskId = task.id;
        continue;
      }

      const [created] = await tx
        .insert(fieldTasks)
        .values({
          ...values,
          fieldId,
          plantationId: plantation.id,
          assignedOfficerId: field.assignedOfficerId,
          activityType: step.activityType,
          name: step.name,
          type: "TASK",
          dependencies: previousTaskId ? [previousTaskId] : null,
        })
        .returning({ id: fieldTasks.id });
      previousTaskId = created.id;
    }
  }
}

/**
 * Recomputes open task dates from the current offsets. Tasks after dehaulming only
 * follow a recorded dehaulming, never a planned one.
 */
export async function applyTaskScheduleToOpenTasks() {
  const plantations = await db
    .selectDistinct({
      plantationId: fieldPlantations.id,
      fieldId: fieldPlantations.fieldId,
      startDate: fieldPlantations.startDate,
      endDate: fieldPlantations.endDate,
    })
    .from(fieldTasks)
    .innerJoin(fieldPlantations, eq(fieldPlantations.id, fieldTasks.plantationId))
    .where(inArray(fieldTasks.status, [...OPEN_TASK_STATUSES]));

  await db.transaction(async (tx) => {
    for (const plantation of plantations) {
      await rescheduleFieldTasks(tx, {
        plantationId: plantation.plantationId,
        plantationStartDate: plantation.startDate,
        plantationEndDate: plantation.endDate,
        onlyOpen: true,
      });
    }

    // Fields without a recorded dehaulming have no later tasks to move.
    const openFieldIds = new Set(plantations.map((plantation) => plantation.fieldId));
    const dehaulmedFields = await tx
      .selectDistinct({ fieldId: fieldDehaulmings.fieldId })
      .from(fieldDehaulmings);
    for (const { fieldId } of dehaulmedFields) {
      if (openFieldIds.has(fieldId)) {
        await syncDehaulmingTasks(tx, fieldId);
      }
    }
  });

  return { plantations: plantations.length };
}

/** Moves every open task on these fields to the new officer. */
export async function reassignOpenFieldTasks(
  tx: DbExecutor,
  input: { fieldIds: string[]; assignedOfficerId: string },
) {
  if (input.fieldIds.length === 0) {
    return 0;
  }

  const updated = await tx
    .update(fieldTasks)
    .set({ assignedOfficerId: input.assignedOfficerId })
    .where(
      and(
        inArray(fieldTasks.fieldId, input.fieldIds),
        inArray(fieldTasks.status, [...OPEN_TASK_STATUSES]),
      ),
    )
    .returning({ id: fieldTasks.id });
  return updated.length;
}

export async function completeOpenFieldTask(tx: DbExecutor, input: CompleteFieldTaskInput) {
  const [open] = await tx
    .select({ id: fieldTasks.id })
    .from(fieldTasks)
    .where(
      and(
        eq(fieldTasks.fieldId, input.fieldId),
        eq(fieldTasks.activityType, input.activityType),
        inArray(fieldTasks.status, [...OPEN_TASK_STATUSES]),
      ),
    )
    .orderBy(asc(fieldTasks.dueDate), asc(fieldTasks.createdAt))
    .limit(1)
    .for("update");

  if (!open) {
    return;
  }

  await tx
    .update(fieldTasks)
    .set({
      status: "DONE",
      progress: 100,
      completedAt: new Date(),
      ...completionColumns(input),
    })
    .where(and(eq(fieldTasks.id, open.id), inArray(fieldTasks.status, [...OPEN_TASK_STATUSES])));
}

export const fieldTasksService = {
  async getAllFieldTasks(query: ListFieldTaskQuery) {
    return await db.query.fieldTasks.findMany({
      where: (task, operators) => {
        const filters = [];
        if (query.fieldId) {
          filters.push(operators.eq(task.fieldId, query.fieldId));
        }
        if (query.plantationId) {
          filters.push(operators.eq(task.plantationId, query.plantationId));
        }
        if (query.assignedOfficerId) {
          filters.push(operators.eq(task.assignedOfficerId, query.assignedOfficerId));
        }
        if (query.status) {
          filters.push(operators.eq(task.status, query.status));
        }
        if (query.activityType) {
          filters.push(operators.eq(task.activityType, query.activityType));
        }
        return filters.length > 0 ? operators.and(...filters) : undefined;
      },
      orderBy: [asc(fieldTasks.dueDate), asc(fieldTasks.createdAt)],
      with: fieldTaskWith,
    });
  },

  async getFieldTasksByOfficer(assignedOfficerId: string) {
    return await this.getAllFieldTasks({ assignedOfficerId });
  },

  async getDailyReport(query: DailyReportQuery) {
    return await getDailyReport(query);
  },

  async getFieldTaskById(id: string) {
    return await db.query.fieldTasks.findFirst({
      where: eq(fieldTasks.id, id),
      with: fieldTaskWith,
    });
  },

  /** Moving the due date shifts the whole start–end window by the same number of days. */
  async updateFieldTask(id: string, body: UpdateFieldTaskBody): Promise<UpdateFieldTaskResult> {
    const outcome = await db.transaction(async (tx) => {
      const [task] = await tx
        .select({
          status: fieldTasks.status,
          dueDate: fieldTasks.dueDate,
          startDate: fieldTasks.startDate,
          endDate: fieldTasks.endDate,
        })
        .from(fieldTasks)
        .where(eq(fieldTasks.id, id))
        .limit(1)
        .for("update");

      if (!task) {
        return "not_found" as const;
      }
      if (!OPEN_TASK_STATUSES.includes(task.status as (typeof OPEN_TASK_STATUSES)[number])) {
        return "closed" as const;
      }

      const shift = body.dueDate ? calendarDaysBetween(task.dueDate, body.dueDate) : 0;
      await tx
        .update(fieldTasks)
        .set({
          ...(body.dueDate
            ? {
                dueDate: body.dueDate,
                startDate: addCalendarDays(task.startDate, shift),
                endDate: addCalendarDays(task.endDate, shift),
              }
            : {}),
          ...(body.assignedOfficerId ? { assignedOfficerId: body.assignedOfficerId } : {}),
        })
        .where(eq(fieldTasks.id, id));
      return "updated" as const;
    });

    if (outcome !== "updated") {
      return { status: outcome };
    }
    const task = await this.getFieldTaskById(id);
    return task ? { status: "updated", task } : { status: "not_found" };
  },
};

type UpdateFieldTaskResult =
  | { status: "not_found" }
  | { status: "closed" }
  | {
      status: "updated";
      task: NonNullable<Awaited<ReturnType<typeof fieldTasksService.getFieldTaskById>>>;
    };
