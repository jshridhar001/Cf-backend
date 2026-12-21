import { db } from "@/db/index.js";
import { taskScheduleSettings } from "@/db/schema/task-schedule-setting.js";
import {
  setTaskScheduleOverrides,
  TASK_SCHEDULE_KEYS,
  type TaskScheduleKey,
} from "@/features/field-operations/field-task/task-offsets.js";
import { isUndefinedTable } from "@/lib/postgres-errors.js";

function isTaskScheduleKey(key: string): key is TaskScheduleKey {
  return (TASK_SCHEDULE_KEYS as string[]).includes(key);
}

export async function readTaskScheduleSettings() {
  try {
    const rows = await db.select().from(taskScheduleSettings);
    const values: Partial<Record<TaskScheduleKey, number>> = {};
    for (const row of rows) {
      if (isTaskScheduleKey(row.key)) {
        values[row.key] = row.days;
      }
    }
    return values;
  } catch (error) {
    // Before migration 0045 runs, scheduling keeps using env vars and defaults.
    if (isUndefinedTable(error)) {
      return {};
    }
    throw error;
  }
}

/**
 * Loads saved offsets into `task-offsets`. Reads through `db`, not the caller's
 * transaction, so a failed read never aborts that transaction.
 */
export async function refreshTaskScheduleOverrides() {
  setTaskScheduleOverrides(await readTaskScheduleSettings());
}
