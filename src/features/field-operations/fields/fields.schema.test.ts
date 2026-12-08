import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createFieldBodySchema,
  updateFieldBodySchema,
} from "@/features/field-operations/fields/fields.schema.js";

const farmerId = "11111111-1111-4111-8111-111111111111";
const officerId = "22222222-2222-4222-8222-222222222222";

describe("createFieldBodySchema", () => {
  it("accepts a valid create payload", () => {
    const parsed = createFieldBodySchema.parse({
      farmerId,
      name: "North plot",
      acres: 2.5,
      assignedOfficerId: officerId,
    });
    assert.equal(parsed.acres, "2.500");
    assert.equal(parsed.name, "North plot");
  });

  it("rejects missing name and non-positive acres", () => {
    assert.equal(
      createFieldBodySchema.safeParse({
        farmerId,
        name: " ",
        acres: 0,
        assignedOfficerId: officerId,
      }).success,
      false,
    );
  });

  it("rejects invalid farmer id", () => {
    assert.equal(
      createFieldBodySchema.safeParse({
        farmerId: "not-a-uuid",
        name: "Plot",
        acres: 1,
        assignedOfficerId: officerId,
      }).success,
      false,
    );
  });
});

describe("updateFieldBodySchema", () => {
  it("requires at least one field", () => {
    assert.equal(updateFieldBodySchema.safeParse({}).success, false);
  });

  it("accepts a partial update", () => {
    const parsed = updateFieldBodySchema.parse({ name: "Updated" });
    assert.equal(parsed.name, "Updated");
  });
});
