import { eq } from "drizzle-orm";
import { db } from "@/db/index.js";
import { farmerFields } from "@/db/schema/fields.js";
import {
  emptyOfficerSummary,
  getOfficerActivitySummary,
} from "@/features/field-officer/activity-aggregates.js";

export const fieldSummaryService = {
  async getSummaryForOfficer(officerId: string) {
    const fields = await db
      .select({ id: farmerFields.id })
      .from(farmerFields)
      .where(eq(farmerFields.assignedOfficerId, officerId));

    const fieldIds = fields.map((field) => field.id);
    if (fieldIds.length === 0) {
      return emptyOfficerSummary(0);
    }

    return await getOfficerActivitySummary(fieldIds);
  },
};
