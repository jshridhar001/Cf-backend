import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDehaulmingBodySchema } from "@/features/field-operations/dehaulming/dehaulming.schema.js";

const fieldId = "11111111-1111-4111-8111-111111111111";

describe("createDehaulmingBodySchema", () => {
  it("accepts a valid dehaulming create body", () => {
    const parsed = createDehaulmingBodySchema.parse({
      fieldId,
      startDate: "2026-12-01",
      endDate: "2026-12-02",
    });
    assert.equal(parsed.fieldId, fieldId);
  });

  it("rejects end date before start date", () => {
    assert.equal(
      createDehaulmingBodySchema.safeParse({
        fieldId,
        startDate: "2026-12-02",
        endDate: "2026-12-01",
      }).success,
      false,
    );
  });
});
