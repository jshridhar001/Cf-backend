import type { ExtractTablesWithRelations } from "drizzle-orm";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import { db } from "@/db/index.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import type * as schema from "@/db/schema/index.js";
import { getDailyReport } from "@/features/field-operations/field-task/daily-report.service.js";
import type {
  DailyReportQuery,
  ListFieldTaskQuery,
} from "@/features/field-operations/field-task/field-task.schema.js";
import {
  getPlantingBasedOffset,
  postDehaulmingWindows,
  shiftActivityWindow,
} from "@/features/field-operations/field-task/task-offsets.js";

type DbExecutor = PgTransaction<
  PostgresJsQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

const OPEN_TASK_STATUSES = ["PENDING", "IN_PROGRESS"] as const;

const PLANTING_BASED_STEPS = [
  { activityType: "ROUGING", name: "Rouging" },
  { activityType: "STRIP_TEST_PRE_DEHAULMING", name: "Strip test pre-dehaulming" },
  { activityType: "DEHAULMING", name: "Dehaulming" },
] as const satisfies ReadonlyArray<{
  activityType: "ROUGING" | "STRIP_TEST_PRE_DEHAULMING" | "DEHAULMING";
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
};

type CompleteFieldTaskInput = {
  fieldId: string;
} & (
  | { activityType: "ROUGING"; completedRougingId: string }
  | { activityType: "DEHAULMING"; completedDehaulmingId: string }
  | {
      activityType: "STRIP_TEST_PRE_DEHAULMING" | "STRIP_TEST_POST_DEHAULMING";
      completedStripTestId: string;
    }
);

function completionColumns(input: CompleteFieldTaskInput) {
  if (input.activityType === "ROUGING") {
    return { completedRougingId: input.completedRougingId };
  }

  if (input.activityType === "DEHAULMING") {
    return { completedDehaulmingId: input.completedDehaulmingId };
  }

  return { completedStripTestId: input.completedStripTestId };
}

function plantingWindow(
  activity: (typeof PLANTING_BASED_STEPS)[number]["activityType"],
  plantationStartDate: string,
  plantationEndDate: string | null,
) {
  return shiftActivityWindow(
    plantationStartDate,
    plantationEndDate,
    getPlantingBasedOffset(activity, plantationStartDate),
  );
}

function windowForPostStep(
  activity: (typeof POST_DEHAULMING_STEPS)[number]["activityType"],
  dehaulmingEndDate: string,
) {
  const { postStrip, harvest } = postDehaulmingWindows(dehaulmingEndDate);
  return activity === "STRIP_TEST_POST_DEHAULMING" ? postStrip : harvest;
}

export async function scheduleFieldTasks(tx: DbExecutor, input: ScheduleFieldTasksInput) {
  let previousTaskId: string | null = null;
  let plannedDehaulmingDue: string | null = null;

  for (const step of PLANTING_BASED_STEPS) {
    const window = plantingWindow(
      step.activityType,
      input.plantationStartDate,
      input.plantationEndDate,
    );
    if (step.activityType === "DEHAULMING") {
      plannedDehaulmingDue = window.dueDate;
    }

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

  if (!plannedDehaulmingDue) {
    throw new Error("Planned dehaulming due date was not computed.");
  }

  for (const step of POST_DEHAULMING_STEPS) {
    const window = windowForPostStep(step.activityType, plannedDehaulmingDue);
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
}

export async function rescheduleFieldTasks(tx: DbExecutor, input: RescheduleFieldTasksInput) {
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
        ),
      );
  }

  const [completedDehaulming] = await tx
    .select({ id: fieldTasks.id })
    .from(fieldTasks)
    .where(
      and(
        eq(fieldTasks.plantationId, input.plantationId),
        eq(fieldTasks.activityType, "DEHAULMING"),
        eq(fieldTasks.status, "DONE"),
      ),
    )
    .limit(1);

  if (completedDehaulming) {
    return;
  }

  const dehaulmingDue = plantingWindow(
    "DEHAULMING",
    input.plantationStartDate,
    input.plantationEndDate,
  ).dueDate;

  for (const step of POST_DEHAULMING_STEPS) {
    const window = windowForPostStep(step.activityType, dehaulmingDue);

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
        ),
      );
  }
}

type ReschedulePostDehaulmingInput = {
  fieldId: string;
  dehaulmingEndDate: string;
  plantationId?: string;
};

export async function reschedulePostDehaulmingFieldTasks(
  tx: DbExecutor,
  input: ReschedulePostDehaulmingInput,
) {
  for (const step of POST_DEHAULMING_STEPS) {
    const window = windowForPostStep(step.activityType, input.dehaulmingEndDate);
    const filters = [
      eq(fieldTasks.fieldId, input.fieldId),
      eq(fieldTasks.activityType, step.activityType),
      inArray(fieldTasks.status, [...OPEN_TASK_STATUSES]),
    ];
    if (input.plantationId) {
      filters.push(eq(fieldTasks.plantationId, input.plantationId));
    }

    await tx
      .update(fieldTasks)
      .set({
        startDate: window.startDate,
        endDate: window.endDate,
        dueDate: window.dueDate,
      })
      .where(and(...filters));
  }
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
};
