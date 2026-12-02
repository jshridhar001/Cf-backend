import { z } from "zod";

const optionalDate = z.coerce.date().optional();

function optionalContractUrl() {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value == null) return value;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((value) => {
      if (value == null) return true;
      try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    }, "Enter a valid contract URL.");
}

const requestedBagsSchema = z.number().int().positive("Requested bags must be greater than 0");

const requestedAcresSchema = z.coerce
  .number()
  .positive("Requested acres must be greater than 0")
  .transform((value) => value.toFixed(2));

const updateRequestedBagsSchema = z
  .number()
  .int()
  .nonnegative("Requested bags must be 0 or greater");

const updateRequestedAcresSchema = z.coerce
  .number()
  .nonnegative("Requested acres must be 0 or greater")
  .transform((value) => value.toFixed(2));

function seedContractBodySchema(
  requestedBags: z.ZodType<number | undefined>,
  requestedAcres: z.ZodType<string | undefined>,
) {
  return z
    .object({
      farmerId: z.string().uuid("Invalid farmer ID"),
      varietyId: z.string().uuid("Invalid variety ID"),
      expectedSizeId: z.string().uuid("Invalid seed size ID").nullish(),
      requestedBags,
      requestedAcres,
      contractDate: z.coerce.date(),
      requisitionDate: optionalDate,
      remarks: z.string().trim().min(1).optional(),
      engContractUrl: optionalContractUrl(),
      hindiContractUrl: optionalContractUrl(),
    })
    .superRefine((data, ctx) => {
      const hasBags = data.requestedBags !== undefined;
      const hasAcres = data.requestedAcres !== undefined;
      if (hasBags === hasAcres) {
        ctx.addIssue({
          code: "custom",
          message: "Send exactly one of requestedBags or requestedAcres",
        });
      }
    });
}

export const createSeedContractBodySchema = seedContractBodySchema(
  requestedBagsSchema.optional(),
  requestedAcresSchema.optional(),
);

export const updateSeedContractBodySchema = seedContractBodySchema(
  updateRequestedBagsSchema.optional(),
  updateRequestedAcresSchema.optional(),
);

export const seedContractIdParamSchema = z.object({
  id: z.string().uuid("Invalid seed contract ID"),
});

export type CreateSeedContractBody = z.infer<typeof createSeedContractBodySchema>;
export type UpdateSeedContractBody = z.infer<typeof updateSeedContractBodySchema>;
export type SeedContractIdParam = z.infer<typeof seedContractIdParamSchema>;
