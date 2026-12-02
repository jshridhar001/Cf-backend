import { z } from "zod";

const bagsSchema = z.number().int().positive("Bags must be greater than 0");

const acresSchema = z.coerce
  .number()
  .positive("Acres must be greater than 0")
  .transform((value) => value.toFixed(2));

const quantityRefinement = (
  line: { bags?: number | undefined; acres?: string | undefined },
  ctx: z.RefinementCtx,
) => {
  if ((line.bags !== undefined) === (line.acres !== undefined)) {
    ctx.addIssue({
      code: "custom",
      message: "Send exactly one of bags or acres",
    });
  }
};

export const listSeedRequisitionsQuerySchema = z.object({
  contractId: z.string().uuid("Invalid seed contract ID").optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

export const seedRequisitionIdParamSchema = z.object({
  id: z.string().uuid("Invalid seed requisition ID"),
});

export const createSeedRequisitionBodySchema = z
  .object({
    contractId: z.string().uuid("Invalid seed contract ID"),
    deliveryDate: z.coerce.date(),
    bags: bagsSchema.optional(),
    acres: acresSchema.optional(),
  })
  .superRefine(quantityRefinement);

export const updateSeedRequisitionBodySchema = z
  .object({
    deliveryDate: z.coerce.date(),
    bags: bagsSchema.optional(),
    acres: acresSchema.optional(),
  })
  .superRefine(quantityRefinement);

export const decideSeedRequisitionBodySchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("APPROVED"),
    deliveryDate: z.coerce.date().optional(),
  }),
  z.object({
    decision: z.literal("REJECTED"),
    rejectionRemarks: z.string().trim().min(1, "Rejection reason must be provided"),
  }),
]);

export type ListSeedRequisitionsQuery = z.infer<typeof listSeedRequisitionsQuerySchema>;
export type SeedRequisitionIdParam = z.infer<typeof seedRequisitionIdParamSchema>;
export type CreateSeedRequisitionBody = z.infer<typeof createSeedRequisitionBodySchema>;
export type UpdateSeedRequisitionBody = z.infer<typeof updateSeedRequisitionBodySchema>;
export type DecideSeedRequisitionBody = z.infer<typeof decideSeedRequisitionBodySchema>;
