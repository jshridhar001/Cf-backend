import { relations, sql } from "drizzle-orm";
import {
  check,
  date,
  decimal,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "@/db/schema/access-control.js";
import { farmerFields } from "@/db/schema/fields.js";

export const fieldOfficerAttendances = pgTable(
  "field_officer_attendance",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    officerId: text("officer_id")
      .notNull()
      .references(() => user.id),

    attendanceDate: date("attendance_date", { mode: "string" }).notNull(),

    startTime: timestamp("start_time").notNull(),

    endTime: timestamp("end_time").notNull(),

    startingLocation: text("starting_location").notNull(),

    endingLocation: text("ending_location").notNull(),

    kmsTravelled: decimal("kms_travelled", { precision: 10, scale: 2 }).notNull(),

    remarks: text("remarks"),

    createdAt: timestamp("created_at").defaultNow().notNull(),

    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    unique("unique_officer_attendance_date").on(t.officerId, t.attendanceDate),
    index("field_officer_attendance_officer_date_idx").on(t.officerId, t.attendanceDate),
    check("field_officer_attendance_end_on_or_after_start", sql`${t.endTime} >= ${t.startTime}`),
    check("field_officer_attendance_kms_nonnegative", sql`${t.kmsTravelled} >= 0`),
  ],
);

export const fieldOfficerAttendanceFields = pgTable(
  "field_officer_attendance_field",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    attendanceId: uuid("attendance_id")
      .notNull()
      .references(() => fieldOfficerAttendances.id, { onDelete: "cascade" }),

    fieldId: uuid("field_id")
      .notNull()
      .references(() => farmerFields.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("unique_attendance_field").on(t.attendanceId, t.fieldId),
    index("field_officer_attendance_field_attendance_idx").on(t.attendanceId),
    index("field_officer_attendance_field_field_idx").on(t.fieldId),
  ],
);

export const fieldOfficerAttendancesRelations = relations(
  fieldOfficerAttendances,
  ({ one, many }) => ({
    officer: one(user, {
      fields: [fieldOfficerAttendances.officerId],
      references: [user.id],
    }),
    visitedFields: many(fieldOfficerAttendanceFields),
  }),
);

export const fieldOfficerAttendanceFieldsRelations = relations(
  fieldOfficerAttendanceFields,
  ({ one }) => ({
    attendance: one(fieldOfficerAttendances, {
      fields: [fieldOfficerAttendanceFields.attendanceId],
      references: [fieldOfficerAttendances.id],
    }),
    field: one(farmerFields, {
      fields: [fieldOfficerAttendanceFields.fieldId],
      references: [farmerFields.id],
    }),
  }),
);
