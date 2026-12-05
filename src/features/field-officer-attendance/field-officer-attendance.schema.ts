import { z } from "zod";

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

const fieldIdsSchema = z
  .array(z.string().uuid("Invalid field ID"))
  .min(1, "Select at least one field");

const remarksSchema = z.string().trim().max(2000, "Remarks must be at most 2000 characters");

export const createAttendanceBodySchema = z
  .object({
    officerId: z.string().min(1, "Invalid officer ID").optional(),
    attendanceDate: calendarDateSchema,
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    remarks: remarksSchema.nullable().optional(),
    fieldIds: fieldIdsSchema,
  })
  .refine((value) => value.endTime >= value.startTime, {
    message: "End time cannot be before the start time.",
    path: ["endTime"],
  });

export const updateAttendanceBodySchema = z
  .object({
    attendanceDate: calendarDateSchema.optional(),
    startTime: z.coerce.date().optional(),
    endTime: z.coerce.date().optional(),
    remarks: remarksSchema.nullable().optional(),
    fieldIds: fieldIdsSchema.optional(),
  })
  .refine(
    (value) =>
      value.attendanceDate !== undefined ||
      value.startTime !== undefined ||
      value.endTime !== undefined ||
      value.remarks !== undefined ||
      value.fieldIds !== undefined,
    "At least one field is required.",
  )
  .superRefine((value, ctx) => {
    if (value.startTime !== undefined && value.endTime !== undefined) {
      if (value.endTime < value.startTime) {
        ctx.addIssue({
          code: "custom",
          message: "End time cannot be before the start time.",
          path: ["endTime"],
        });
      }
    }
  });

export const attendanceIdParamSchema = z.object({
  id: z.string().uuid("Invalid attendance ID"),
});

export const listAttendanceQuerySchema = z.object({
  officerId: z.string().min(1, "Invalid officer ID").optional(),
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
});

export type CreateAttendanceBody = z.infer<typeof createAttendanceBodySchema>;
export type UpdateAttendanceBody = z.infer<typeof updateAttendanceBodySchema>;
export type AttendanceIdParam = z.infer<typeof attendanceIdParamSchema>;
export type ListAttendanceQuery = z.infer<typeof listAttendanceQuerySchema>;
