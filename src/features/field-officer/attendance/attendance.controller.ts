import type { FastifyReply, FastifyRequest } from "fastify";
import type {
  AttendanceIdParam,
  CreateAttendanceBody,
  ListAttendanceQuery,
  UpdateAttendanceBody,
} from "@/features/field-officer/attendance/attendance.schema.js";
import {
  AttendanceForbiddenError,
  AttendanceWriteError,
  attendanceService,
  DUPLICATE_ATTENDANCE,
} from "@/features/field-officer/attendance/attendance.service.js";
import { isAdminViewer, requireUser } from "@/features/field-officer/officer-scope.js";
import {
  isForeignKeyViolation,
  isUniqueViolation,
  postgresConstraint,
} from "@/lib/postgres-errors.js";

const INVALID_REFERENCE = "Invalid field or officer.";

function sendAttendanceWriteError(error: unknown, reply: FastifyReply) {
  if (error instanceof AttendanceWriteError) {
    return reply.status(error.statusCode).send({ success: false, error: error.message });
  }
  if (error instanceof AttendanceForbiddenError) {
    return reply.status(403).send({ success: false, error: error.message });
  }
  if (isUniqueViolation(error)) {
    const constraint = postgresConstraint(error);
    if (constraint === "unique_officer_attendance_date") {
      return reply.status(409).send({ success: false, error: DUPLICATE_ATTENDANCE });
    }
    return reply.status(409).send({ success: false, error: "Attendance conflict." });
  }
  if (isForeignKeyViolation(error)) {
    return reply.status(400).send({ success: false, error: INVALID_REFERENCE });
  }
  throw error;
}

async function assertCanAccessRecord(
  attendanceId: string,
  actor: { id: string; role: string | null | undefined },
) {
  if (isAdminViewer(actor.role)) {
    return;
  }

  const officerId = await attendanceService.getAttendanceOfficerId(attendanceId);
  if (!officerId) {
    return;
  }
  if (officerId !== actor.id) {
    throw new AttendanceForbiddenError();
  }
}

export async function getAllAttendances(
  request: FastifyRequest<{ Querystring: ListAttendanceQuery }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  // Head office may filter by officer; field officers always see only their own rows.
  const scopeOfficerId = isAdminViewer(actor.role) ? request.query.officerId : actor.id;
  const query = isAdminViewer(actor.role)
    ? request.query
    : { ...request.query, officerId: undefined };

  const data = await attendanceService.listAttendances(query, scopeOfficerId);
  return reply.send({ success: true, data });
}

export async function getAttendanceById(
  request: FastifyRequest<{ Params: AttendanceIdParam }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  try {
    await assertCanAccessRecord(request.params.id, actor);
  } catch (error) {
    return sendAttendanceWriteError(error, reply);
  }

  const data = await attendanceService.getAttendanceById(request.params.id);

  if (!data) {
    return reply.status(404).send({ success: false, error: "Attendance record not found." });
  }

  return reply.send({ success: true, data });
}

export async function createAttendance(
  request: FastifyRequest<{ Body: CreateAttendanceBody }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  const requestedOfficerId = request.body.officerId;
  let officerId = actor.id;

  if (isAdminViewer(actor.role)) {
    officerId = requestedOfficerId ?? actor.id;
  } else if (actor.role !== "FIELD_OFFICER") {
    return reply.status(403).send({
      success: false,
      error: "Only field officers can log attendance.",
    });
  } else if (requestedOfficerId && requestedOfficerId !== actor.id) {
    return reply.status(403).send({
      success: false,
      error: "You can only create attendance for yourself.",
    });
  }

  try {
    const attendance = await attendanceService.createAttendance(request.body, officerId);
    return reply.status(201).send({ success: true, data: attendance });
  } catch (error) {
    return sendAttendanceWriteError(error, reply);
  }
}

export async function updateAttendance(
  request: FastifyRequest<{ Params: AttendanceIdParam; Body: UpdateAttendanceBody }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  try {
    await assertCanAccessRecord(request.params.id, actor);
    const attendance = await attendanceService.updateAttendance(request.params.id, request.body);

    if (!attendance) {
      return reply.status(404).send({ success: false, error: "Attendance record not found." });
    }

    return reply.send({ success: true, data: attendance });
  } catch (error) {
    return sendAttendanceWriteError(error, reply);
  }
}

export async function deleteAttendance(
  request: FastifyRequest<{ Params: AttendanceIdParam }>,
  reply: FastifyReply,
) {
  const actor = requireUser(request, reply);
  if (!actor) return;

  try {
    await assertCanAccessRecord(request.params.id, actor);
  } catch (error) {
    return sendAttendanceWriteError(error, reply);
  }

  const existing = await attendanceService.getAttendanceById(request.params.id);
  if (!existing) {
    return reply.status(404).send({ success: false, error: "Attendance record not found." });
  }

  const deleted = await attendanceService.deleteAttendance(request.params.id);

  if (!deleted) {
    return reply.status(404).send({ success: false, error: "Attendance record not found." });
  }

  return reply.send({ success: true, message: "Attendance deleted successfully." });
}
