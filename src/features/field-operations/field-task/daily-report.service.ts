import { and, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db/index.js";
import { createdByWith, fieldEntryWith } from "@/features/field-operations/field-entry.js";
import {
  buildDailyReport,
  type DailyReportItem,
  type ReportActivityType,
  type ReportEntry,
} from "@/features/field-operations/field-task/daily-report.js";
import type { DailyReportQuery } from "@/features/field-operations/field-task/field-task.schema.js";

type ReportTable = {
  createdAt: AnyPgColumn;
  startDate: AnyPgColumn;
  createdById: AnyPgColumn;
};

type NamedRef = { id: string; name: string };

type BaseRow = {
  id: string;
  createdAt: Date;
  reportDate: string;
  createdBy: { id: string; name: string; email: string };
  field: {
    id: string;
    name: string;
    acres: string;
    farmer: NamedRef & { station: NamedRef | null; family: NamedRef | null };
  };
};

/**
 * Calendar day an entry is reported under. The same expression drives both the
 * date filter and the bucket, so a row can never be filtered into one day and
 * grouped under another.
 */
function reportDateExpr(table: ReportTable, query: DailyReportQuery): SQL<string> {
  if (query.dateBasis === "activityDate") {
    return sql<string>`${table.startDate}::text`;
  }
  return sql<string>`((${table.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE ${query.timezone})::date::text`;
}

function reportFilters(table: ReportTable, query: DailyReportQuery) {
  const expr = reportDateExpr(table, query);
  const filters: SQL[] = [];
  if (query.startDate) {
    filters.push(sql`${expr} >= ${query.startDate}`);
  }
  if (query.endDate) {
    filters.push(sql`${expr} <= ${query.endDate}`);
  }
  if (query.officerId) {
    filters.push(sql`${table.createdById} = ${query.officerId}`);
  }
  return filters.length > 0 ? and(...filters) : undefined;
}

function toItem(
  activityType: ReportActivityType,
  row: BaseRow,
  activityDate: string,
  details: Record<string, unknown> = {},
): DailyReportItem {
  const { farmer, ...field } = row.field;
  const entry: ReportEntry = {
    id: row.id,
    activityType,
    activityDate,
    createdAt: row.createdAt.toISOString(),
    field,
    farmer,
    details,
  };
  return { officer: row.createdBy, reportDate: row.reportDate, entry };
}

const baseWith = { field: fieldEntryWith, createdBy: createdByWith } as const;

async function fetchItems(query: DailyReportQuery): Promise<DailyReportItem[]> {
  const extras = (table: ReportTable) => ({
    reportDate: reportDateExpr(table, query).as("report_date"),
  });

  const [plantations, irrigations, rougings, dehaulmings, stripTests, visits] = await Promise.all([
    db.query.fieldPlantations.findMany({
      columns: {
        id: true,
        createdAt: true,
        startDate: true,
        endDate: true,
        acresPlanted: true,
        bagCount: true,
      },
      extras,
      where: (t) => reportFilters(t, query),
      with: baseWith,
    }),
    db.query.fieldIrrigations.findMany({
      columns: { id: true, createdAt: true, startDate: true, endDate: true, cycleNumber: true },
      extras,
      where: (t) => reportFilters(t, query),
      with: baseWith,
    }),
    db.query.fieldRougings.findMany({
      columns: { id: true, createdAt: true, startDate: true, endDate: true },
      extras,
      where: (t) => reportFilters(t, query),
      with: baseWith,
    }),
    db.query.fieldDehaulmings.findMany({
      columns: { id: true, createdAt: true, startDate: true, endDate: true },
      extras,
      where: (t) => reportFilters(t, query),
      with: baseWith,
    }),
    db.query.fieldStripTests.findMany({
      columns: {
        id: true,
        createdAt: true,
        startDate: true,
        endDate: true,
        type: true,
        groupId: true,
      },
      extras,
      where: (t) => reportFilters(t, query),
      with: { ...baseWith, group: { columns: { id: true, name: true } } },
    }),
    db.query.fieldVisits.findMany({
      columns: { id: true, createdAt: true, startDate: true, endDate: true },
      extras,
      where: (t) => reportFilters(t, query),
      with: baseWith,
    }),
  ]);

  return [
    ...plantations.map((r) =>
      toItem("PLANTATION", r, r.startDate, {
        endDate: r.endDate,
        acresPlanted: r.acresPlanted,
        bagCount: r.bagCount,
      }),
    ),
    ...irrigations.map((r) =>
      toItem("IRRIGATION", r, r.startDate, { endDate: r.endDate, cycleNumber: r.cycleNumber }),
    ),
    ...rougings.map((r) => toItem("ROUGING", r, r.startDate, { endDate: r.endDate })),
    ...dehaulmings.map((r) => toItem("DEHAULMING", r, r.startDate, { endDate: r.endDate })),
    ...stripTests.map((r) =>
      toItem("STRIP_TEST", r, r.startDate, {
        endDate: r.endDate,
        type: r.type,
        group: r.group,
      }),
    ),
    ...visits.map((r) => toItem("FIELD_VISIT", r, r.startDate, { endDate: r.endDate })),
  ];
}

export async function getDailyReport(query: DailyReportQuery) {
  const items = await fetchItems(query);
  const { totals, rows } = buildDailyReport(items);

  return {
    filters: {
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
      dateBasis: query.dateBasis,
      timezone: query.timezone,
      officerId: query.officerId ?? null,
    },
    totals,
    rows,
  };
}
