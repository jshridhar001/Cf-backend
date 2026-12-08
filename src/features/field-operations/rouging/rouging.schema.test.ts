import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRougingBodySchema } from "@/features/field-operations/rouging/rouging.schema.js";

const fieldId = "11111111-1111-4111-8111-111111111111";

describe("createRougingBodySchema", () => {
  it("accepts a valid rouging create body", () => {
    const parsed = createRougingBodySchema.parse({
      fieldId,
      startDate: "2026-11-01",
      endDate: "2026-11-03",
      virusInfectedPlantsRemoved: 1.5,
    });
    assert.equal(parsed.virusInfectedPlantsRemoved, "1.500");
  });

  it("rejects end date before start date", () => {
    assert.equal(
      createRougingBodySchema.safeParse({
        fieldId,
        startDate: "2026-11-03",
        endDate: "2026-11-01",
      }).success,
      false,
    );
  });
});
