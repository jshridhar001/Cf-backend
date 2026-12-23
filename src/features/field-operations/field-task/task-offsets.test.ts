import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  curingSchedule,
  getHarvestCuringOffset,
  getPlantingBasedOffset,
  isSameCrop,
  plantingWindow,
  setTaskScheduleOverrides,
  TASK_SCHEDULE_KEYS,
} from "@/features/field-operations/field-task/task-offsets.js";

describe("plantingWindow", () => {
  it("makes roguing due offset days after the first planting date", () => {
    assert.deepEqual(plantingWindow("ROUGING", "2026-11-06", "2026-11-07"), {
      startDate: "2026-12-11",
      endDate: "2026-12-12",
      dueDate: "2026-12-11",
    });
    assert.equal(plantingWindow("ROUGING", "2026-10-20", "2026-10-25").dueDate, "2026-11-19");
    assert.equal(plantingWindow("ROUGING", "2026-11-20", "2026-11-24").dueDate, "2026-12-30");
    assert.equal(plantingWindow("ROUGING", "2026-12-01", null).dueDate, "2027-01-10");
  });

  it("makes the pre-dehaulming strip test due from the first planting date", () => {
    assert.deepEqual(plantingWindow("STRIP_TEST_PRE_DEHAULMING", "2026-11-05", "2026-11-08"), {
      startDate: "2026-12-30",
      endDate: "2027-01-02",
      dueDate: "2026-12-30",
    });
    // Planting that crosses 19 Nov keeps the offset of its first day.
    assert.equal(
      plantingWindow("STRIP_TEST_PRE_DEHAULMING", "2026-11-18", "2026-11-21").dueDate,
      "2027-01-12",
    );
    assert.equal(
      plantingWindow("STRIP_TEST_PRE_DEHAULMING", "2026-11-19", null).dueDate,
      "2027-01-18",
    );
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

  it("uses 55 days for the pre-dehaulming strip test before 19 Nov", () => {
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-10-20"), 55);
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-11-18"), 55);
  });

  it("uses 60 days for the pre-dehaulming strip test from 19 Nov onwards", () => {
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-11-19"), 60);
    assert.equal(getPlantingBasedOffset("STRIP_TEST_PRE_DEHAULMING", "2026-12-05"), 60);
  });
});

describe("getHarvestCuringOffset", () => {
  it("uses 42 days for dehaulming from 1 Dec through 15 Jan", () => {
    assert.equal(getHarvestCuringOffset("2026-12-01"), 42);
    assert.equal(getHarvestCuringOffset("2026-12-31"), 42);
    assert.equal(getHarvestCuringOffset("2027-01-01"), 42);
    assert.equal(getHarvestCuringOffset("2027-01-15"), 42);
  });

  it("uses 42 days when dehaulming is earlier than December", () => {
    assert.equal(getHarvestCuringOffset("2026-11-30"), 42);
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

describe("curingSchedule", () => {
  it("counts curing from the last dehaulming day", () => {
    assert.deepEqual(curingSchedule("2027-01-02"), {
      curingDays: 42,
      earliestHarvestDate: "2027-02-13",
    });
    assert.equal(curingSchedule("2027-01-15").earliestHarvestDate, "2027-02-26");
    assert.equal(curingSchedule("2027-01-16").earliestHarvestDate, "2027-02-20");
    assert.equal(curingSchedule("2027-01-31").earliestHarvestDate, "2027-03-07");
    assert.equal(curingSchedule("2027-02-01").earliestHarvestDate, "2027-02-28");
  });
});

describe("isSameCrop", () => {
  it("ignores activities before planting or from another season", () => {
    assert.equal(isSameCrop("2026-11-05", "2027-01-02"), true);
    assert.equal(isSameCrop("2026-11-05", "2026-11-04"), false);
    assert.equal(isSameCrop("2025-11-05", "2027-01-02"), false);
  });
});

describe("TASK_SCHEDULE_KEYS", () => {
  it("has no automatic dehaulming offset", () => {
    assert.equal(
      TASK_SCHEDULE_KEYS.some((key) => key.startsWith("DEHAULMING")),
      false,
    );
  });
});
