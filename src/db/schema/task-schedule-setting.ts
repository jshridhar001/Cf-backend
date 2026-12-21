import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Day offsets used to schedule field tasks, keyed by `TaskScheduleKey`. */
export const taskScheduleSettings = pgTable(
  "task_schedule_setting",
  {
    key: text("key").primaryKey(),
    days: integer("days").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [check("task_schedule_setting_days_positive", sql`${t.days} > 0`)],
);
