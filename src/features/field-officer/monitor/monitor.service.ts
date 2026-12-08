import { and, count, countDistinct, eq, gte, inArray, max, sum } from "drizzle-orm";
import { db } from "@/db/index.js";
import { user } from "@/db/schema/access-control.js";
import { fieldDehaulmings } from "@/db/schema/dehaulming.js";
import { fieldOfficerAttendances } from "@/db/schema/field-officer-attendance.js";
import { fieldTasks } from "@/db/schema/field-task.js";
import { fieldVisits } from "@/db/schema/field-visit.js";
import { farmerFields } from "@/db/schema/fields.js";
import { fieldIrrigations } from "@/db/schema/irrigation.js";
import { fieldPlantations } from "@/db/schema/plantation.js";
import { fieldRougings } from "@/db/schema/rouging.js";
import { fieldStripTests } from "@/db/schema/strip-test.js";
import { toAcres, toCount, ZERO_ACRES } from "@/features/field-officer/activity-aggregates.js";
import type { MonitorRosterOfficer } from "@/features/field-officer/monitor/monitor.schema.js";

const OPEN_TASK_STATUSES = ["PENDING", "IN_PROGRESS"] as const;
const RECENT_ENTRY_DAYS = 7;

function emptyOfficer(officer: {
  id: string;
  name: string;
  email: string;
  banned: boolean | null;
}): MonitorRosterOfficer {
  return {
    id: officer.id,
    name: officer.name,
    email: officer.email,
    banned: officer.banned,
    farmerCount: 0,
    fieldCount: 0,
    fieldAcres: ZERO_ACRES,
    openTaskCount: 0,
    lastAttendanceDate: null,
    recentEntryCount: 0,
  };
}

async function countRecentEntriesByOfficer(
  officerIds: string[],
  since: Date,
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (officerIds.length === 0) return map;

  const tables = [
    fieldPlantations,
    fieldIrrigations,
    fieldRougings,
    fieldDehaulmings,
    fieldStripTests,
    fieldVisits,
  ] as const;

  const results = await Promise.all(
    tables.map((table) =>
      db
        .select({
          officerId: table.createdById,
          total: count(),
        })
        .from(table)
        .where(and(inArray(table.createdById, officerIds), gte(table.createdAt, since)))
        .groupBy(table.createdById),
    ),
  );

  for (const rows of results) {
    for (const row of rows) {
      if (!row.officerId) continue;
      map.set(row.officerId, (map.get(row.officerId) ?? 0) + toCount(row.total));
    }
  }

  return map;
}

export const fieldOfficerMonitorService = {
  async listRoster(): Promise<MonitorRosterOfficer[]> {
    const officers = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: user.banned,
      })
      .from(user)
      .where(eq(user.role, "FIELD_OFFICER"))
      .orderBy(user.name);

    if (officers.length === 0) return [];

    const byId = new Map(officers.map((officer) => [officer.id, emptyOfficer(officer)]));
    const officerIds = officers.map((officer) => officer.id);

    const [fieldRows, taskRows, attendanceRows] = await Promise.all([
      db
        .select({
          officerId: farmerFields.assignedOfficerId,
          fieldCount: count(),
          farmerCount: countDistinct(farmerFields.farmerId),
          acres: sum(farmerFields.acres),
        })
        .from(farmerFields)
        .where(inArray(farmerFields.assignedOfficerId, officerIds))
        .groupBy(farmerFields.assignedOfficerId),
      db
        .select({
          officerId: fieldTasks.assignedOfficerId,
          total: count(),
        })
        .from(fieldTasks)
        .where(
          and(
            inArray(fieldTasks.assignedOfficerId, officerIds),
            inArray(fieldTasks.status, [...OPEN_TASK_STATUSES]),
          ),
        )
        .groupBy(fieldTasks.assignedOfficerId),
      db
        .select({
          officerId: fieldOfficerAttendances.officerId,
          lastAttendanceDate: max(fieldOfficerAttendances.attendanceDate),
        })
        .from(fieldOfficerAttendances)
        .where(inArray(fieldOfficerAttendances.officerId, officerIds))
        .groupBy(fieldOfficerAttendances.officerId),
    ]);

    for (const row of fieldRows) {
      const officer = byId.get(row.officerId);
      if (!officer) continue;
      officer.fieldCount = toCount(row.fieldCount);
      officer.farmerCount = toCount(row.farmerCount);
      officer.fieldAcres = toAcres(row.acres);
    }

    for (const row of taskRows) {
      const officer = byId.get(row.officerId);
      if (!officer) continue;
      officer.openTaskCount = toCount(row.total);
    }

    for (const row of attendanceRows) {
      const officer = byId.get(row.officerId);
      if (!officer) continue;
      officer.lastAttendanceDate = row.lastAttendanceDate ?? null;
    }

    const since = new Date();
    since.setUTCDate(since.getUTCDate() - RECENT_ENTRY_DAYS);
    const recentEntries = await countRecentEntriesByOfficer(officerIds, since);

    for (const [officerId, total] of recentEntries) {
      const officer = byId.get(officerId);
      if (!officer) continue;
      officer.recentEntryCount = total;
    }

    return [...byId.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  },

  async getOfficerProfile(officerId: string) {
    const [officer] = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: user.banned,
        role: user.role,
      })
      .from(user)
      .where(and(eq(user.id, officerId), eq(user.role, "FIELD_OFFICER")))
      .limit(1);

    return officer ?? null;
  },
};
