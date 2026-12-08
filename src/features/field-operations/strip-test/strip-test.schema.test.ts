import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStripTestGroupBodySchema } from "@/features/field-operations/strip-test/strip-test.schema.js";

const fieldId = "11111111-1111-4111-8111-111111111111";
const tuberSizeId = "22222222-2222-4222-8222-222222222222";

function strip(overrides: Record<string, unknown> = {}) {
  return {
    fieldId,
    startDate: "2026-11-01",
    endDate: "2026-11-02",
    type: "PRE_DEHAULMING",
    stripLength: 10,
    stripWidth: 1,
    numberOfPlants: 20,
    tuberRecords: [
      {
        tuberSizeId,
        quantity: 5,
        weightKg: 1.5,
      },
    ],
    ...overrides,
  };
}

describe("createStripTestGroupBodySchema", () => {
  it("accepts a valid strip test group", () => {
    const parsed = createStripTestGroupBodySchema.parse({
      fieldId,
      name: "Round 1",
      stripTests: [strip()],
    });
    assert.equal(parsed.name, "Round 1");
    assert.equal(parsed.stripTests.length, 1);
  });

  it("rejects empty name and mismatched strip field", () => {
    assert.equal(
      createStripTestGroupBodySchema.safeParse({
        fieldId,
        name: " ",
        stripTests: [strip()],
      }).success,
      false,
    );
    assert.equal(
      createStripTestGroupBodySchema.safeParse({
        fieldId,
        name: "Round 1",
        stripTests: [strip({ fieldId: "33333333-3333-4333-8333-333333333333" })],
      }).success,
      false,
    );
  });

  it("rejects duplicate tuber sizes", () => {
    assert.equal(
      createStripTestGroupBodySchema.safeParse({
        fieldId,
        name: "Round 1",
        stripTests: [
          strip({
            tuberRecords: [
              { tuberSizeId, quantity: 1, weightKg: 1 },
              { tuberSizeId, quantity: 2, weightKg: 2 },
            ],
          }),
        ],
      }).success,
      false,
    );
  });
});
