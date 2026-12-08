import type { FastifyReply, FastifyRequest } from "fastify";
import type {
  CreateSeedRequisitionBody,
  DecideSeedRequisitionBody,
  ListSeedRequisitionsQuery,
  SeedRequisitionIdParam,
  UpdateSeedRequisitionBody,
} from "@/features/seed-requisitions/seed-requisitions.schema.js";
import {
  ActiveDispatchError,
  SeedRequisitionValidationError,
  seedRequisitionsService,
} from "@/features/seed-requisitions/seed-requisitions.service.js";
import { isForeignKeyViolation } from "@/lib/postgres-errors.js";

export async function getAllSeedRequisitions(
  request: FastifyRequest<{ Querystring: ListSeedRequisitionsQuery }>,
  reply: FastifyReply,
) {
  const data = await seedRequisitionsService.getAllSeedRequisitions(request.query);
  return reply.send({ success: true, data });
}

export async function getSeedRequisitionById(
  request: FastifyRequest<{ Params: SeedRequisitionIdParam }>,
  reply: FastifyReply,
) {
  const data = await seedRequisitionsService.getSeedRequisitionById(request.params.id);

  if (!data) {
    return reply.code(404).send({
      success: false,
      error: { code: "NOT_FOUND", message: "Seed requisition not found" },
    });
  }

  return reply.send({ success: true, data });
}

export async function createSeedRequisition(
  request: FastifyRequest<{ Body: CreateSeedRequisitionBody }>,
  reply: FastifyReply,
) {
  const createdById = request.user?.id;
  if (!createdById) {
    return reply.code(401).send({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });
  }

  try {
    const result = await seedRequisitionsService.createSeedRequisition(request.body, createdById);

    if (result.error === "contract_not_found") {
      return reply.code(404).send({
        success: false,
        error: { code: "NOT_FOUND", message: "Seed contract not found" },
      });
    }

    if (result.error === "date_taken") {
      return reply.code(409).send({
        success: false,
        error: {
          code: "CONFLICT",
          message: "A seed requisition is already scheduled on that date for this contract",
        },
      });
    }

    return reply.code(201).send({ success: true, data: result.data });
  } catch (error) {
    if (error instanceof SeedRequisitionValidationError) {
      return reply.code(400).send({
        success: false,
        error: { code: "BAD_REQUEST", message: error.message },
      });
    }
    throw error;
  }
}

export async function updateSeedRequisition(
  request: FastifyRequest<{ Params: SeedRequisitionIdParam; Body: UpdateSeedRequisitionBody }>,
  reply: FastifyReply,
) {
  try {
    const result = await seedRequisitionsService.updateSeedRequisition(
      request.params.id,
      request.body,
    );

    if (result.error === "not_found") {
      return reply.code(404).send({
        success: false,
        error: { code: "NOT_FOUND", message: "Seed requisition not found" },
      });
    }

    if (result.error === "date_taken") {
      return reply.code(409).send({
        success: false,
        error: {
          code: "CONFLICT",
          message: "Another seed requisition is already scheduled on that date for this contract",
        },
      });
    }

    return reply.send({ success: true, data: result.data });
  } catch (error) {
    if (error instanceof ActiveDispatchError) {
      return reply.code(409).send({
        success: false,
        error: { code: "CONFLICT", message: error.message },
      });
    }
    if (error instanceof SeedRequisitionValidationError) {
      return reply.code(400).send({
        success: false,
        error: { code: "BAD_REQUEST", message: error.message },
      });
    }
    throw error;
  }
}

export async function decideSeedRequisition(
  request: FastifyRequest<{ Params: SeedRequisitionIdParam; Body: DecideSeedRequisitionBody }>,
  reply: FastifyReply,
) {
  const decidedById = request.user?.id;
  if (!decidedById) {
    return reply.code(401).send({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });
  }

  const result = await seedRequisitionsService.decideSeedRequisition(
    request.params.id,
    request.body,
    decidedById,
  );

  if (result.error === "not_found") {
    return reply.code(404).send({
      success: false,
      error: { code: "NOT_FOUND", message: "Seed requisition not found" },
    });
  }

  if (result.error === "not_pending") {
    return reply.code(409).send({
      success: false,
      error: {
        code: "CONFLICT",
        message: "Only a pending seed requisition can be approved or rejected",
      },
    });
  }

  if (result.error === "date_taken") {
    return reply.code(409).send({
      success: false,
      error: {
        code: "CONFLICT",
        message: "Another seed requisition is already scheduled on that date for this contract",
      },
    });
  }

  return reply.send({ success: true, data: result.data });
}

export async function deleteSeedRequisition(
  request: FastifyRequest<{ Params: SeedRequisitionIdParam }>,
  reply: FastifyReply,
) {
  try {
    const deleted = await seedRequisitionsService.deleteSeedRequisition(request.params.id);

    if (!deleted) {
      return reply.code(404).send({
        success: false,
        error: { code: "NOT_FOUND", message: "Seed requisition not found" },
      });
    }

    return reply.send({ success: true, message: "Seed requisition deleted successfully." });
  } catch (error) {
    if (error instanceof ActiveDispatchError) {
      return reply.code(409).send({
        success: false,
        error: { code: "CONFLICT", message: error.message },
      });
    }
    if (isForeignKeyViolation(error)) {
      return reply.code(409).send({
        success: false,
        error: {
          code: "CONFLICT",
          message: "Seed requisition is linked to a dispatch and cannot be deleted",
        },
      });
    }
    throw error;
  }
}
