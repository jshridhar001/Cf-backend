import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addCalendarDays,
  getHarvestCuringOffset,
  getPlantingBasedOffset,
  getPostStripOffset,
  postDehaulmingWindows,
  roguingWindow,
  setTaskScheduleOverrides,
  shiftActivityWindow,
} from "@/features/field-operations/field-task/task-offsets.js";

describe("roguingWindow", () => {
  it("is due offset days after the first planting date", () => {
    assert.deepEqual(roguingWindow("2026-11-06", "2026-11-07"), {
      startDate: "2026-12-11",
      endDate: "2026-12-12",
      dueDate: "2026-12-11",
    });
    assert.equal(roguingWindow("2026-10-20", "2026-10-25").dueDate, "2026-11-19");
    assert.equal(roguingWindow("2026-11-20", "2026-11-24").dueDate, "2026-12-30");
    assert.equal(roguingWindow("2026-12-01", null).dueDate, "2027-01-10");
  });
});

describe("shiftActivityWindow", () => {
  it("shifts the whole plantation window by an independent offset", () => {
    assert.deepEqual(shiftActivityWindow("2026-11-03", "2026-11-05", 4), {
      startDate: "2026-11-07",
      endDate: "2026-11-09",
      dueDate: "2026-11-09",
    });
    assert.deepEqual(shiftActivityWindow("2026-11-03", "2026-11-05", 8), {
      startDate: "2026-11-11",
      endDate: "2026-11-13",
      dueDate: "2026-11-13",
    });
  });

  it("uses a one-day window when the plantation has no end date", () => {
    assert.deepEqual(shiftActivityWindow("2026-11-03", null, 4), {
      startDate: "2026-11-07",
      endDate: "2026-11-07",
      dueDate: "2026-11-07",
    });
  });
});

describe("getPlantingBasedOffset", () => {
  it("maps roguing offsets by planting window", () => {
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-10-15"), 30);
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-11-01"), 35);
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-11-10"), 35);
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-11-11"), 40);
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-11-18"), 40);
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-11-19"), 40);
    assert.equal(getPlantingBasedOffset("ROUGING", "2026-12-01"), 40);
  });

  it("uses 55 days for pre-strip and dehaulming before 19 Nov", () => {
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-10-20"), 55);
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-11-18"), 55);
    assert.equal(getPlantingBasedOffset("DEHAULMING", "2026-10-20"), 55);
    assert.equal(getPlantingBasedOffset("DEHAULMING", "2026-11-18"), 55);
  });

  it("uses 60 days for pre-strip and dehaulming from 19 Nov onwards", () => {
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-11-19"), 60);
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-12-05"), 60);
    assert.equal(getPlantingBasedOffset("DEHAULMING", "2026-11-19"), 60);
    assert.equal(getPlantingBasedOffset("DEHAULMING", "2026-12-05"), 60);
  });
});

describe("getHarvestCuringOffset", () => {
  it("uses 42 days for dehaulming from 1 Dec through 15 Jan", () => {
    assert.equal(getHarvestCuringOffset("2026-12-01"), 42);
    assert.equal(getHarvestCuringOffset("2026-12-31"), 42);
    assert.equal(getHarvestCuringOffset("2027-01-01"), 42);
    assert.equal(getHarvestCuringOffset("2027-01-15"), 42);
  });

  it("uses 35 days for dehaulming from 16–31 Jan", () => {
    assert.equal(getHarvestCuringOffset("2027-01-16"), 35);
    assert.equal(getHarvestCuringOffset("2027-01-31"), 35);
  });

  it("uses 27 days for February dehaulming including after the 10th", () => {
    assert.equal(getHarvestCuringOffset("2027-02-01"), 27);
    assert.equal(getHarvestCuringOffset("2027-02-10"), 27);
    assert.equal(getHarvestCuringOffset("2027-02-15"), 27);
    assert.equal(getHarvestCuringOffset("2027-03-01"), 27);
  });
});

describe("getPostStripOffset", () => {
  it("uses the configured lead days when that falls before harvest", () => {
    const dehaulmingEnd = "2027-01-01";
    const harvestDue = addCalendarDays(dehaulmingEnd, 42);
    assert.equal(getPostStripOffset(dehaulmingEnd, harvestDue), 14);
  });

  it("clamps to one day before harvest when lead days would reach or pass harvest", () => {
    const dehaulmingEnd = "2027-02-01";
    const harvestDue = addCalendarDays(dehaulmingEnd, 5);
    // Default lead is 14, which would land after harvest due (+5) → clamp to 4
    assert.equal(getPostStripOffset(dehaulmingEnd, harvestDue), 4);
    assert.equal(addCalendarDays(dehaulmingEnd, 4) < harvestDue, true);
  });
});

describe("setTaskScheduleOverrides", () => {
  it("uses saved offsets over defaults and ignores invalid values", () => {
    setTaskScheduleOverrides({ ROUGING_OCT: 33, HARVEST_FEB: 0 });
    try {
      assert.equal(getPlantingBasedOffset("ROUGING", "2026-10-15"), 33);
      assert.equal(getPlantingBasedOffset("ROUGING", "2026-11-01"), 35);
      assert.equal(getHarvestCuringOffset("2027-02-01"), 27);
    } finally {
      setTaskScheduleOverrides({});
    }
  });
});

describe("postDehaulmingWindows", () => {
  it("schedules post-strip before harvest advisory from dehaulming end", () => {
    const { postStrip, harvest } = postDehaulmingWindows("2026-12-10");
    assert.equal(harvest.dueDate, "2027-01-21"); // +42
    assert.equal(postStrip.dueDate, "2026-12-24"); // +14
    assert.equal(postStrip.dueDate < harvest.dueDate, true);
  });
});
