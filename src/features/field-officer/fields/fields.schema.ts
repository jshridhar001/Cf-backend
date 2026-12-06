import { z } from "zod";

export const listOfficerFieldsQuerySchema = z.object({
  officerId: z.string().min(1, "Invalid officer ID").optional(),
});

export type ListOfficerFieldsQuery = z.infer<typeof listOfficerFieldsQuerySchema>;
