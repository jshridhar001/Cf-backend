import type { FastifyReply, FastifyRequest } from "fastify";
import type {
  CreateSeedContractBody,
  SeedContractIdParam,
  UpdateSeedContractBody,
} from "@/features/seed-contracts/seed-contracts.schema.js";
import {
  ContractRequisitionConflictError,
  InvalidExpectedSizeError,
  seedContractsService,
} from "@/features/seed-contracts/seed-contracts.service.js";
import { isForeignKeyViolation } from "@/lib/postgres-errors.js";

export async function getAllSeedContracts(_request: FastifyRequest, reply: FastifyReply) {
  const data = await seedContractsService.getAllSeedContracts();
  return reply.send({ success: true, data });
}

export async function getSeedContractById(
  request: FastifyRequest<{ Params: SeedContractIdParam }>,
  reply: FastifyReply,
) {
  const data = await seedContractsService.getSeedContractById(request.params.id);

  if (!data) {
    return reply.code(404).send({
      success: false,
      error: { code: "NOT_FOUND", message: "Seed contract not found" },
    });
  }

  return reply.send({ success: true, data });
}

export async function createSeedContract(
  request: FastifyRequest<{ Body: CreateSeedContractBody }>,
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
    const data = await seedContractsService.createSeedContract(request.body, createdById);
    return reply.code(201).send({ success: true, data });
  } catch (error) {
    if (error instanceof InvalidExpectedSizeError) {
      return reply.code(400).send({
        success: false,
        error: { code: "BAD_REQUEST", message: error.message },
      });
    }
    if (isForeignKeyViolation(error)) {
      return reply.code(400).send({
        success: false,
        error: { code: "BAD_REQUEST", message: "Invalid farmer, variety, or seed size" },
      });
    }
    throw error;
  }
}

export async function updateSeedContract(
  request: FastifyRequest<{ Params: SeedContractIdParam; Body: UpdateSeedContractBody }>,
  reply: FastifyReply,
) {
  try {
    const data = await seedContractsService.updateSeedContract(request.params.id, request.body);

    if (!data) {
      return reply.code(404).send({
        success: false,
        error: { code: "NOT_FOUND", message: "Seed contract not found" },
      });
    }

    return reply.send({ success: true, data });
  } catch (error) {
    if (error instanceof ContractRequisitionConflictError) {
      return reply.code(409).send({
        success: false,
        error: { code: "CONFLICT", message: error.message },
      });
    }
    if (error instanceof InvalidExpectedSizeError) {
      return reply.code(400).send({
        success: false,
        error: { code: "BAD_REQUEST", message: error.message },
      });
    }
    if (isForeignKeyViolation(error)) {
      return reply.code(400).send({
        success: false,
        error: { code: "BAD_REQUEST", message: "Invalid farmer, variety, or seed size" },
      });
    }
    throw error;
  }
}

export async function deleteSeedContract(
  request: FastifyRequest<{ Params: SeedContractIdParam }>,
  reply: FastifyReply,
) {
  try {
    const deleted = await seedContractsService.deleteSeedContract(request.params.id);

    if (!deleted) {
      return reply.code(404).send({
        success: false,
        error: { code: "NOT_FOUND", message: "Seed contract not found" },
      });
    }

    return reply.send({ success: true, message: "Seed contract deleted successfully." });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return reply.code(409).send({
        success: false,
        error: {
          code: "CONFLICT",
          message: "Seed contract is linked to a dispatch or plantation and cannot be deleted",
        },
      });
    }
    throw error;
  }
}

export async function deleteAllSeedContracts(_request: FastifyRequest, reply: FastifyReply) {
  try {
    await seedContractsService.deleteAllSeedContracts();
    return reply.send({ success: true, message: "All seed contracts deleted permanently." });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return reply.code(409).send({
        success: false,
        error: {
          code: "CONFLICT",
          message: "A seed contract is linked to a dispatch or plantation and cannot be deleted",
        },
      });
    }
    throw error;
  }
}
