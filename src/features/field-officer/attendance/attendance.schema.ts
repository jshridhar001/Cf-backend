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

const fieldIdsSchema = z.array(z.string().uuid("Invalid field ID"));

const remarksSchema = z.string().trim().max(2000, "Remarks must be at most 2000 characters");

const locationSchema = z
  .string()
  .trim()
  .min(1, "Location is required")
  .max(500, "Location must be at most 500 characters");

const kmsTravelledSchema = z.coerce
  .number()
  .nonnegative("Kms travelled cannot be negative")
  .transform((value) => value.toFixed(2));

export const createAttendanceBodySchema = z
  .object({
    officerId: z.string().min(1, "Invalid officer ID").optional(),
    attendanceDate: calendarDateSchema,
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    startingLocation: locationSchema,
    endingLocation: locationSchema,
    kmsTravelled: kmsTravelledSchema,
    remarks: remarksSchema.nullable().optional(),
    fieldIds: fieldIdsSchema.default([]),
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
    startingLocation: locationSchema.optional(),
    endingLocation: locationSchema.optional(),
    kmsTravelled: kmsTravelledSchema.optional(),
    remarks: remarksSchema.nullable().optional(),
    fieldIds: fieldIdsSchema.optional(),
  })
  .refine(
    (value) =>
      value.attendanceDate !== undefined ||
      value.startTime !== undefined ||
      value.endTime !== undefined ||
      value.startingLocation !== undefined ||
      value.endingLocation !== undefined ||
      value.kmsTravelled !== undefined ||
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
