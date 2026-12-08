import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlantationBodySchema } from "@/features/field-operations/plantation/plantation.schema.js";

const fieldId = "11111111-1111-4111-8111-111111111111";
const varietyId = "22222222-2222-4222-8222-222222222222";
const sizeId = "33333333-3333-4333-8333-333333333333";

const valid = {
  fieldId,
  varietyId,
  sizeId,
  bagCount: 10,
  acresPlanted: 1.5,
  startDate: "2026-11-01",
  endDate: "2026-11-05",
};

describe("createPlantationBodySchema", () => {
  it("accepts a valid plantation create body", () => {
    const parsed = createPlantationBodySchema.parse(valid);
    assert.equal(parsed.acresPlanted, "1.50");
    assert.equal(parsed.bagCount, 10);
  });

  it("rejects end date before start date", () => {
    assert.equal(
      createPlantationBodySchema.safeParse({
        ...valid,
        endDate: "2026-10-31",
      }).success,
      false,
    );
  });

  it("rejects missing ids and zero bags", () => {
    assert.equal(
      createPlantationBodySchema.safeParse({
        ...valid,
        varietyId: "bad",
        bagCount: 0,
      }).success,
      false,
    );
  });
});
