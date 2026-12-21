import { z } from "zod";

export const taskActivityTypeSchema = z.enum([
  "ROUGING",
  "STRIP_TEST_PRE_DEHAULMING",
  "DEHAULMING",
  "STRIP_TEST_POST_DEHAULMING",
  "HARVESTING_ADVISORY",
]);

export const taskStatusSchema = z.enum(["PENDING", "IN_PROGRESS", "DONE", "CANCELLED"]);

export const fieldTaskIdParamSchema = z.object({
  id: z.string().uuid("Invalid field task ID"),
});

export const fieldTaskOfficerParamSchema = z.object({
  assignedOfficerId: z.string().trim().min(1, "Invalid officer ID"),
});

export const listFieldTaskQuerySchema = z.object({
  fieldId: z.string().uuid("Invalid field ID").optional(),
  plantationId: z.string().uuid("Invalid plantation ID").optional(),
  assignedOfficerId: z.string().trim().min(1, "Invalid officer ID").optional(),
  status: taskStatusSchema.optional(),
  activityType: taskActivityTypeSchema.optional(),
});

const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date as YYYY-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Enter a valid date");

const timezoneSchema = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "Enter a valid IANA timezone");

export const DEFAULT_REPORT_TIMEZONE = "Asia/Kolkata";

export const dailyReportDateBasisSchema = z.enum(["createdAt", "activityDate"]);

export const dailyReportQuerySchema = z
  .object({
    startDate: calendarDateSchema.optional(),
    endDate: calendarDateSchema.optional(),
    dateBasis: dailyReportDateBasisSchema.default("createdAt"),
    timezone: timezoneSchema.default(DEFAULT_REPORT_TIMEZONE),
    officerId: z.string().trim().min(1, "Invalid officer ID").optional(),
  })
  .refine(
    (value) => !value.startDate || !value.endDate || value.endDate >= value.startDate,
    "End date cannot be before the start date.",
  );

export const updateFieldTaskBodySchema = z
  .object({
    dueDate: calendarDateSchema.optional(),
    assignedOfficerId: z.string().trim().min(1, "Invalid officer ID").optional(),
  })
  .refine(
    (value) => value.dueDate !== undefined || value.assignedOfficerId !== undefined,
    "Provide a due date or an officer.",
  );

export type TaskActivityType = z.infer<typeof taskActivityTypeSchema>;
export type UpdateFieldTaskBody = z.infer<typeof updateFieldTaskBodySchema>;
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type FieldTaskIdParam = z.infer<typeof fieldTaskIdParamSchema>;
export type FieldTaskOfficerParam = z.infer<typeof fieldTaskOfficerParamSchema>;
export type ListFieldTaskQuery = z.infer<typeof listFieldTaskQuerySchema>;
export type DailyReportDateBasis = z.infer<typeof dailyReportDateBasisSchema>;
export type DailyReportQuery = z.infer<typeof dailyReportQuerySchema>;
