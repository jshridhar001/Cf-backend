import { z } from "zod";

export const fieldSummaryQuerySchema = z.object({
  officerId: z.string().min(1, "Invalid officer ID").optional(),
});

export type FieldSummaryQuery = z.infer<typeof fieldSummaryQuerySchema>;
