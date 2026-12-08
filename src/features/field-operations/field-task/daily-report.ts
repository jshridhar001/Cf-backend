export const REPORT_ACTIVITY_TYPES = [
  "PLANTATION",
  "IRRIGATION",
  "ROUGING",
  "DEHAULMING",
  "STRIP_TEST",
  "FIELD_VISIT",
] as const;

export type ReportActivityType = (typeof REPORT_ACTIVITY_TYPES)[number];

const COUNT_KEY = {
  PLANTATION: "plantation",
  IRRIGATION: "irrigation",
  ROUGING: "rouging",
  DEHAULMING: "dehaulming",
  STRIP_TEST: "stripTest",
  FIELD_VISIT: "fieldVisit",
} as const satisfies Record<ReportActivityType, string>;

export type ReportCounts = Record<(typeof COUNT_KEY)[ReportActivityType] | "total", number>;

export type ReportOfficer = { id: string; name: string; email: string };

type NamedRef = { id: string; name: string };

export type ReportEntry = {
  id: string;
  activityType: ReportActivityType;
  activityDate: string;
  createdAt: string;
  field: { id: string; name: string; acres: string };
  farmer: (NamedRef & { station: NamedRef | null; family: NamedRef | null }) | null;
  details: Record<string, unknown>;
};

/** One entry as produced by the service, before grouping. */
export type DailyReportItem = {
  officer: ReportOfficer;
  /** Calendar day (YYYY-MM-DD) the entry is bucketed into. */
  reportDate: string;
  entry: ReportEntry;
};

export type DailyReportRow = {
  rowId: string;
  date: string;
  officer: ReportOfficer;
  counts: ReportCounts;
  entries: ReportEntry[];
};

export function emptyCounts(): ReportCounts {
  return {
    plantation: 0,
    irrigation: 0,
    rouging: 0,
    dehaulming: 0,
    stripTest: 0,
    fieldVisit: 0,
    total: 0,
  };
}

function addToCounts(counts: ReportCounts, activityType: ReportActivityType) {
  counts[COUNT_KEY[activityType]] += 1;
  counts.total += 1;
}

export function buildDailyReport(items: DailyReportItem[]) {
  const totals = emptyCounts();
  const rowsById = new Map<string, DailyReportRow>();

  for (const item of items) {
    const rowId = `${item.officer.id}_${item.reportDate}`;
    let row = rowsById.get(rowId);
    if (!row) {
      row = {
        rowId,
        date: item.reportDate,
        officer: item.officer,
        counts: emptyCounts(),
        entries: [],
      };
      rowsById.set(rowId, row);
    }

    row.entries.push(item.entry);
    addToCounts(row.counts, item.entry.activityType);
    addToCounts(totals, item.entry.activityType);
  }

  const rows = [...rowsById.values()];
  for (const row of rows) {
    row.entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.officer.name.localeCompare(b.officer.name));

  return { totals, rows };
}
