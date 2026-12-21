import { z } from "zod";
import { TASK_SCHEDULE_KEYS } from "@/features/field-operations/field-task/task-offsets.js";

const taskScheduleKeySchema = z.enum(TASK_SCHEDULE_KEYS as [string, ...string[]]);

export const updateTaskScheduleBodySchema = z.object({
  values: z
    .array(
      z.object({
        key: taskScheduleKeySchema,
        days: z.coerce
          .number()
          .int("Days must be a whole number")
          .positive("Days must be greater than 0")
          .max(365, "Days must be 365 or less"),
      }),
    )
    .min(1, "Provide at least one value."),
});

export type UpdateTaskScheduleBody = z.infer<typeof updateTaskScheduleBodySchema>;
