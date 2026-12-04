import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDailyReport,
  type DailyReportItem,
  type ReportActivityType,
} from "@/features/field-operations/field-task/daily-report.js";
import { dailyReportQuerySchema } from "@/features/field-operations/field-task/field-task.schema.js";

const alice = { id: "u1", name: "Alice", email: "alice@example.com" };
const bob = { id: "u2", name: "Bob", email: "bob@example.com" };

function item(
  officer: typeof alice,
  reportDate: string,
  activityType: ReportActivityType,
  id: string,
  createdAt = `${reportDate}T05:00:00.000Z`,
): DailyReportItem {
  return {
    officer,
    reportDate,
    entry: {
      id,
      activityType,
      activityDate: reportDate,
      createdAt,
      field: { id: "f1", name: "North", acres: "1.000" },
      farmer: null,
      details: {},
    },
  };
}

describe("buildDailyReport", () => {
  it("groups entries per officer per day with counts and totals", () => {
    const { rows, totals } = buildDailyReport([
      item(alice, "2026-12-03", "PLANTATION", "a"),
      item(alice, "2026-12-03", "IRRIGATION", "b"),
      item(alice, "2026-12-03", "IRRIGATION", "c"),
      item(alice, "2026-12-02", "FIELD_VISIT", "d"),
      item(bob, "2026-12-03", "STRIP_TEST", "e"),
    ]);

    assert.deepEqual(
      rows.map((row) => row.rowId),
      ["u1_2026-12-03", "u2_2026-12-03", "u1_2026-12-02"],
    );
    assert.deepEqual(rows[0].counts, {
      plantation: 1,
      irrigation: 2,
      rouging: 0,
      dehaulming: 0,
      stripTest: 0,
      fieldVisit: 0,
      total: 3,
    });
    assert.equal(rows[0].entries.length, 3);
    assert.equal(totals.total, 5);
    assert.equal(totals.irrigation, 2);
    assert.equal(totals.stripTest, 1);
    assert.equal(totals.fieldVisit, 1);
  });

  it("orders entries within a row newest first", () => {
    const { rows } = buildDailyReport([
      item(alice, "2026-12-03", "ROUGING", "early", "2026-12-03T01:00:00.000Z"),
      item(alice, "2026-12-03", "DEHAULMING", "late", "2026-12-03T09:00:00.000Z"),
    ]);
    assert.deepEqual(
      rows[0].entries.map((entry) => entry.id),
      ["late", "early"],
    );
  });

  it("returns empty rows and zero totals when there are no entries", () => {
    const { rows, totals } = buildDailyReport([]);
    assert.deepEqual(rows, []);
    assert.equal(totals.total, 0);
  });
});

describe("dailyReportQuerySchema", () => {
  it("defaults to createdAt basis, Asia/Kolkata and no date bounds", () => {
    const parsed = dailyReportQuerySchema.parse({});
    assert.equal(parsed.dateBasis, "createdAt");
    assert.equal(parsed.timezone, "Asia/Kolkata");
    assert.equal(parsed.startDate, undefined);
    assert.equal(parsed.endDate, undefined);
  });

  it("rejects an end date before the start date", () => {
    assert.equal(
      dailyReportQuerySchema.safeParse({ startDate: "2026-12-05", endDate: "2026-12-01" }).success,
      false,
    );
  });

  it("rejects invalid dates and timezones", () => {
    assert.equal(dailyReportQuerySchema.safeParse({ startDate: "2026-02-31" }).success, false);
    assert.equal(dailyReportQuerySchema.safeParse({ timezone: "Mars/Base" }).success, false);
  });
});
