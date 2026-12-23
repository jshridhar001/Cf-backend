import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findOverlappingTuberSizes } from "@/features/field-operations/strip-test/tuber-size-overlap.js";

describe("findOverlappingTuberSizes", () => {
  it("rejects Below 50 with the ranges it covers", () => {
    assert.deepEqual(findOverlappingTuberSizes(["Below 50", "Below 40"]), ["Below 50", "Below 40"]);
    assert.deepEqual(findOverlappingTuberSizes(["Above 50", "40-50", "Below 50"]), [
      "40-50",
      "Below 50",
    ]);
  });

  it("allows either complete set of sizes", () => {
    assert.deepEqual(findOverlappingTuberSizes(["Below 50", "Above 50"]), null);
    assert.deepEqual(findOverlappingTuberSizes(["Below 40", "40-50", "Above 50"]), null);
  });

  it("reads spacing, case and units, and ignores names without a range", () => {
    assert.deepEqual(findOverlappingTuberSizes([" below 50 mm", "40 – 50mm"]), [
      " below 50 mm",
      "40 – 50mm",
    ]);
    assert.deepEqual(findOverlappingTuberSizes(["Below 50", "Seed"]), null);
  });
});
