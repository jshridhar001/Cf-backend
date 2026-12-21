import { sql } from "drizzle-orm";
import { db } from "@/db/index.js";
import { taskScheduleSettings } from "@/db/schema/task-schedule-setting.js";
import { applyTaskScheduleToOpenTasks } from "@/features/field-operations/field-task/field-task.service.js";
import {
  resolveTaskScheduleDays,
  setTaskScheduleOverrides,
  TASK_SCHEDULE_DEFAULTS,
  TASK_SCHEDULE_KEYS,
  TASK_SCHEDULE_LABELS,
  type TaskScheduleKey,
} from "@/features/field-operations/field-task/task-offsets.js";
import { readTaskScheduleSettings } from "@/features/field-operations/field-task/task-schedule-settings.js";
import type { UpdateTaskScheduleBody } from "@/features/master/task-schedule/task-schedule.schema.js";

export const taskScheduleService = {
  async getTaskSchedule() {
    setTaskScheduleOverrides(await readTaskScheduleSettings());
    return TASK_SCHEDULE_KEYS.map((key) => ({
      key,
      label: TASK_SCHEDULE_LABELS[key],
      days: resolveTaskScheduleDays(key),
      defaultDays: TASK_SCHEDULE_DEFAULTS[key],
    }));
  },

  async updateTaskSchedule(body: UpdateTaskScheduleBody) {
    await db
      .insert(taskScheduleSettings)
      .values(body.values.map((value) => ({ key: value.key as TaskScheduleKey, days: value.days })))
      .onConflictDoUpdate({
        target: taskScheduleSettings.key,
        set: { days: sql`excluded.days`, updatedAt: new Date() },
      });
    return await this.getTaskSchedule();
  },

  async applyToOpenTasks() {
    return await applyTaskScheduleToOpenTasks();
  },
};
