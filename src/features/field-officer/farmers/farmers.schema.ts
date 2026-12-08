import { z } from "zod";

export const listOfficerFarmersQuerySchema = z.object({
  officerId: z.string().min(1, "Invalid officer ID").optional(),
});

export type ListOfficerFarmersQuery = z.infer<typeof listOfficerFarmersQuerySchema>;
