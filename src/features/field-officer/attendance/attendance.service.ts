import { and, asc, eq, gte, inArray, lte, type SQL } from "drizzle-orm";
import { db } from "@/db/index.js";
import { user } from "@/db/schema/access-control.js";
import {
  fieldOfficerAttendanceFields,
  fieldOfficerAttendances,
} from "@/db/schema/field-officer-attendance.js";
import { farmerFields } from "@/db/schema/fields.js";
import type {
  CreateAttendanceBody,
  ListAttendanceQuery,
  UpdateAttendanceBody,
} from "@/features/field-officer/attendance/attendance.schema.js";
import { fieldEntryWith } from "@/features/field-operations/field-entry.js";

const INVALID_FIELD = "One or more selected fields are invalid.";
const INVALID_OFFICER = "Invalid field officer.";
const DUPLICATE_ATTENDANCE = "Attendance already exists for this officer on that date.";

export class AttendanceWriteError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "AttendanceWriteError";
    this.statusCode = statusCode;
  }
}

export class AttendanceForbiddenError extends Error {
  constructor(message = "You do not have permission to access this attendance record.") {
    super(message);
    this.name = "AttendanceForbiddenError";
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const attendanceColumns = {
  officerId: false,
} as const;

const attendanceWith = {
  officer: {
    columns: {
      id: true,
      name: true,
      email: true,
    },
  },
  visitedFields: {
    columns: {
      id: true,
      attendanceId: false,
      fieldId: false,
    },
    with: {
      field: fieldEntryWith,
    },
  },
} as const;

function combineFilters(filters: SQL[]): SQL | undefined {
  if (filters.length === 0) return undefined;
  if (filters.length === 1) return filters[0];
  return and(...filters);
}

async function assertFieldsExist(tx: Tx, fieldIds: string[]) {
  const uniqueIds = [...new Set(fieldIds)];
  if (uniqueIds.length === 0) return;

  const rows = await tx
    .select({ id: farmerFields.id })
    .from(farmerFields)
    .where(inArray(farmerFields.id, uniqueIds));

  if (rows.length !== uniqueIds.length) {
    throw new AttendanceWriteError(INVALID_FIELD);
  }
}

async function assertOfficerExists(tx: Tx, officerId: string) {
  const [officer] = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.id, officerId))
    .limit(1);

  if (!officer || officer.role !== "FIELD_OFFICER") {
    throw new AttendanceWriteError(INVALID_OFFICER);
  }
}

async function insertVisitedFields(tx: Tx, attendanceId: string, fieldIds: string[]) {
  const uniqueIds = [...new Set(fieldIds)];
  if (uniqueIds.length === 0) return;

  await tx.insert(fieldOfficerAttendanceFields).values(
    uniqueIds.map((fieldId) => ({
      attendanceId,
      fieldId,
    })),
  );
}

function mapAttendance(row: NonNullable<Awaited<ReturnType<typeof getAttendanceByIdRaw>>>) {
  return {
    id: row.id,
    attendanceDate: row.attendanceDate,
    startTime: row.startTime,
    endTime: row.endTime,
    startingLocation: row.startingLocation,
    endingLocation: row.endingLocation,
    kmsTravelled: row.kmsTravelled,
    remarks: row.remarks,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    officer: row.officer,
    fields: row.visitedFields.map((item) => item.field),
  };
}

async function getAttendanceByIdRaw(id: string) {
  return await db.query.fieldOfficerAttendances.findFirst({
    where: eq(fieldOfficerAttendances.id, id),
    columns: attendanceColumns,
    with: attendanceWith,
  });
}

export const attendanceService = {
  async listAttendances(query: ListAttendanceQuery, scopeOfficerId?: string) {
    const filters: SQL[] = [];

    if (scopeOfficerId) {
      filters.push(eq(fieldOfficerAttendances.officerId, scopeOfficerId));
    } else if (query.officerId) {
      filters.push(eq(fieldOfficerAttendances.officerId, query.officerId));
    }

    if (query.from) {
      filters.push(gte(fieldOfficerAttendances.attendanceDate, query.from));
    }
    if (query.to) {
      filters.push(lte(fieldOfficerAttendances.attendanceDate, query.to));
    }

    const rows = await db.query.fieldOfficerAttendances.findMany({
      where: combineFilters(filters),
      orderBy: [
        asc(fieldOfficerAttendances.attendanceDate),
        asc(fieldOfficerAttendances.createdAt),
      ],
      columns: attendanceColumns,
      with: attendanceWith,
    });

    return rows.map(mapAttendance);
  },

  async getAttendanceById(id: string) {
    const row = await getAttendanceByIdRaw(id);
    if (!row) return undefined;
    return mapAttendance(row);
  },

  async getAttendanceOfficerId(id: string) {
    const [row] = await db
      .select({ officerId: fieldOfficerAttendances.officerId })
      .from(fieldOfficerAttendances)
      .where(eq(fieldOfficerAttendances.id, id))
      .limit(1);
    return row?.officerId;
  },

  async createAttendance(data: CreateAttendanceBody, officerId: string) {
    if (data.endTime < data.startTime) {
      throw new AttendanceWriteError("End time cannot be before the start time.");
    }

    const createdId = await db.transaction(async (tx) => {
      await assertOfficerExists(tx, officerId);
      await assertFieldsExist(tx, data.fieldIds);

      const [created] = await tx
        .insert(fieldOfficerAttendances)
        .values({
          officerId,
          attendanceDate: data.attendanceDate,
          startTime: data.startTime,
          endTime: data.endTime,
          startingLocation: data.startingLocation,
          endingLocation: data.endingLocation,
          kmsTravelled: data.kmsTravelled,
          remarks: data.remarks ?? null,
        })
        .returning({ id: fieldOfficerAttendances.id });

      await insertVisitedFields(tx, created.id, data.fieldIds);
      return created.id;
    });

    return await this.getAttendanceById(createdId);
  },

  async updateAttendance(id: string, data: UpdateAttendanceBody) {
    const existing = await db.query.fieldOfficerAttendances.findFirst({
      where: eq(fieldOfficerAttendances.id, id),
    });

    if (!existing) {
      return undefined;
    }

    const nextStart = data.startTime ?? existing.startTime;
    const nextEnd = data.endTime ?? existing.endTime;

    if (nextEnd < nextStart) {
      throw new AttendanceWriteError("End time cannot be before the start time.");
    }

    const updatedId = await db.transaction(async (tx) => {
      if (data.fieldIds !== undefined) {
        await assertFieldsExist(tx, data.fieldIds);
      }

      const [updated] = await tx
        .update(fieldOfficerAttendances)
        .set({
          ...(data.attendanceDate !== undefined ? { attendanceDate: data.attendanceDate } : {}),
          ...(data.startTime !== undefined ? { startTime: nextStart } : {}),
          ...(data.endTime !== undefined ? { endTime: nextEnd } : {}),
          ...(data.startingLocation !== undefined
            ? { startingLocation: data.startingLocation }
            : {}),
          ...(data.endingLocation !== undefined ? { endingLocation: data.endingLocation } : {}),
          ...(data.kmsTravelled !== undefined ? { kmsTravelled: data.kmsTravelled } : {}),
          ...(data.remarks !== undefined ? { remarks: data.remarks } : {}),
        })
        .where(eq(fieldOfficerAttendances.id, id))
        .returning({ id: fieldOfficerAttendances.id });

      if (!updated) {
        return undefined;
      }

      if (data.fieldIds !== undefined) {
        await tx
          .delete(fieldOfficerAttendanceFields)
          .where(eq(fieldOfficerAttendanceFields.attendanceId, id));
        await insertVisitedFields(tx, id, data.fieldIds);
      }

      return updated.id;
    });

    if (!updatedId) {
      return undefined;
    }

    return await this.getAttendanceById(updatedId);
  },

  async deleteAttendance(id: string) {
    const [deleted] = await db
      .delete(fieldOfficerAttendances)
      .where(eq(fieldOfficerAttendances.id, id))
      .returning({ id: fieldOfficerAttendances.id });
    return deleted;
  },
};

export { DUPLICATE_ATTENDANCE };
