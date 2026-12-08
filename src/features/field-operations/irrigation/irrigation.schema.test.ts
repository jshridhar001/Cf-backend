import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createIrrigationBodySchema } from "@/features/field-operations/irrigation/irrigation.schema.js";

const fieldId = "11111111-1111-4111-8111-111111111111";

describe("createIrrigationBodySchema", () => {
  it("accepts a valid irrigation create body", () => {
    const parsed = createIrrigationBodySchema.parse({
      fieldId,
      cycleNumber: 1,
      startDate: "2026-11-01",
      endDate: "2026-11-02",
    });
    assert.equal(parsed.cycleNumber, 1);
  });

  it("rejects end before start and zero cycle", () => {
    assert.equal(
      createIrrigationBodySchema.safeParse({
        fieldId,
        cycleNumber: 0,
        startDate: "2026-11-01",
        endDate: "2026-11-02",
      }).success,
      false,
    );
    assert.equal(
      createIrrigationBodySchema.safeParse({
        fieldId,
        cycleNumber: 1,
        startDate: "2026-11-02",
        endDate: "2026-11-01",
      }).success,
      false,
    );
  });
});
