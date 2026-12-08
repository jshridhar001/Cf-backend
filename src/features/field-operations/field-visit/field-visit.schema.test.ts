import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFieldVisitBodySchema } from "@/features/field-operations/field-visit/field-visit.schema.js";

const fieldId = "11111111-1111-4111-8111-111111111111";

describe("createFieldVisitBodySchema", () => {
  it("accepts a valid field visit create body", () => {
    const parsed = createFieldVisitBodySchema.parse({
      fieldId,
      startDate: "2026-11-01",
      endDate: "2026-11-01",
      observations: "Crop looks healthy",
    });
    assert.equal(parsed.observations, "Crop looks healthy");
  });

  it("rejects empty observations and end before start", () => {
    assert.equal(
      createFieldVisitBodySchema.safeParse({
        fieldId,
        startDate: "2026-11-01",
        endDate: "2026-11-01",
        observations: "   ",
      }).success,
      false,
    );
    assert.equal(
      createFieldVisitBodySchema.safeParse({
        fieldId,
        startDate: "2026-11-02",
        endDate: "2026-11-01",
        observations: "Notes",
      }).success,
      false,
    );
  });
});
