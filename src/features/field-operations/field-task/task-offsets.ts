export type PlantingBasedActivity = "ROUGING" | "STRIP_TEST_PRE_DEHAULMING";

export const TASK_SCHEDULE_DEFAULTS = {
  ROUGING_OCT: 30,
  ROUGING_NOV_1_10: 35,
  ROUGING_NOV_11_18: 40,
  ROUGING_NOV_19_PLUS: 40,
  STRIP_PRE_BEFORE_NOV_19: 55,
  STRIP_PRE_FROM_NOV_19: 60,
  HARVEST_DEC_1_JAN_15: 42,
  HARVEST_JAN_16_31: 35,
  HARVEST_FEB: 27,
} as const;

export type TaskScheduleKey = keyof typeof TASK_SCHEDULE_DEFAULTS;

export const TASK_SCHEDULE_KEYS = Object.keys(TASK_SCHEDULE_DEFAULTS) as TaskScheduleKey[];

export const TASK_SCHEDULE_LABELS: Record<TaskScheduleKey, string> = {
  ROUGING_OCT: "Roguing: planted in October",
  ROUGING_NOV_1_10: "Roguing: planted 1–10 Nov",
  ROUGING_NOV_11_18: "Roguing: planted 11–18 Nov",
  ROUGING_NOV_19_PLUS: "Roguing: planted 19 Nov onwards",
  STRIP_PRE_BEFORE_NOV_19: "Strip test before dehaulming: planted before 19 Nov",
  STRIP_PRE_FROM_NOV_19: "Strip test before dehaulming: planted 19 Nov onwards",
  HARVEST_DEC_1_JAN_15: "Strip test after dehaulming (curing): dehaulmed 1 Dec – 15 Jan",
  HARVEST_JAN_16_31: "Strip test after dehaulming (curing): dehaulmed 16–31 Jan",
  HARVEST_FEB: "Strip test after dehaulming (curing): dehaulmed February onwards",
};

const DEFAULTS = TASK_SCHEDULE_DEFAULTS;

let overrides: Partial<Record<TaskScheduleKey, number>> = {};

/** Values saved in the Task Schedule master. They win over env vars and defaults. */
export function setTaskScheduleOverrides(values: Partial<Record<TaskScheduleKey, number>>) {
  overrides = { ...values };
}

const ENV = {
  ROUGING_OCT: "ROUGING_OFFSET_OCT_DAYS",
  ROUGING_NOV_1_10: "ROUGING_OFFSET_NOV_1_10_DAYS",
  ROUGING_NOV_11_18: "ROUGING_OFFSET_NOV_11_18_DAYS",
  ROUGING_NOV_19_PLUS: "ROUGING_OFFSET_NOV_19_PLUS_DAYS",
  STRIP_PRE_BEFORE_NOV_19: "STRIP_PRE_OFFSET_BEFORE_NOV_19_DAYS",
  STRIP_PRE_FROM_NOV_19: "STRIP_PRE_OFFSET_FROM_NOV_19_DAYS",
  HARVEST_DEC_1_JAN_15: "HARVEST_CURING_DEC_1_JAN_15_DAYS",
  HARVEST_JAN_16_31: "HARVEST_CURING_JAN_16_31_DAYS",
  HARVEST_FEB: "HARVEST_CURING_FEB_DAYS",
} as const satisfies Record<TaskScheduleKey, string>;

function readPositiveInteger(name: string, fallback: number) {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

/** Saved value first, then the env var, then the built-in default. */
export function resolveTaskScheduleDays(key: TaskScheduleKey) {
  const saved = overrides[key];
  if (saved !== undefined && Number.isInteger(saved) && saved > 0) {
    return saved;
  }
  return readPositiveInteger(ENV[key], DEFAULTS[key]);
}

function parseIsoDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return { year, month, day };
}

/** Month-day as MMDD number for year-agnostic window checks. */
function monthDayOrdinal(isoDate: string) {
  const { month, day } = parseIsoDate(isoDate);
  return month * 100 + day;
}

function isBeforeNov19(isoDate: string) {
  const { month, day } = parseIsoDate(isoDate);
  if (month < 11) {
    return true;
  }
  if (month > 11) {
    return false;
  }
  return day < 19;
}

function roguingOffsetForPlanting(plantationStartDate: string) {
  const { month, day } = parseIsoDate(plantationStartDate);

  if (month === 10) {
    return resolveTaskScheduleDays("ROUGING_OCT");
  }

  if (month === 11 && day >= 1 && day <= 10) {
    return resolveTaskScheduleDays("ROUGING_NOV_1_10");
  }

  if (month === 11 && day >= 11 && day <= 18) {
    return resolveTaskScheduleDays("ROUGING_NOV_11_18");
  }

  // Nov 19 onwards (including December+ plantings)
  return resolveTaskScheduleDays("ROUGING_NOV_19_PLUS");
}

export function getPlantingBasedOffset(
  activity: PlantingBasedActivity,
  plantationStartDate: string,
) {
  if (activity === "ROUGING") {
    return roguingOffsetForPlanting(plantationStartDate);
  }

  return isBeforeNov19(plantationStartDate)
    ? resolveTaskScheduleDays("STRIP_PRE_BEFORE_NOV_19")
    : resolveTaskScheduleDays("STRIP_PRE_FROM_NOV_19");
}

/**
 * Curing days after the actual dehaulming end date.
 * Windows: up to Jan 15 → 42; Jan 16–31 → 35; Feb onwards → 27.
 */
export function getHarvestCuringOffset(dehaulmingEndDate: string) {
  const ordinal = monthDayOrdinal(dehaulmingEndDate);

  // Oct 1 (1001) through Jan 15 (115). Dehaulming before December is unusually
  // early, so it gets the longest curing period.
  if (ordinal >= 1001 || ordinal <= 115) {
    return resolveTaskScheduleDays("HARVEST_DEC_1_JAN_15");
  }

  // Jan 16–31
  if (ordinal <= 131) {
    return resolveTaskScheduleDays("HARVEST_JAN_16_31");
  }

  return resolveTaskScheduleDays("HARVEST_FEB");
}

/** Whole calendar days from `from` to `to` (to - from). */
export function calendarDaysBetween(fromIso: string, toIso: string) {
  const from = parseIsoDate(fromIso);
  const to = parseIsoDate(toIso);
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

/** Planting-based tasks are due a fixed number of days after the first planting date. */
export function plantingWindow(
  activity: PlantingBasedActivity,
  plantationStartDate: string,
  plantationEndDate: string | null,
) {
  const offsetDays = getPlantingBasedOffset(activity, plantationStartDate);
  const startDate = addCalendarDays(plantationStartDate, offsetDays);
  const endDate = addCalendarDays(plantationEndDate ?? plantationStartDate, offsetDays);
  return { startDate, endDate, dueDate: startDate };
}

export function addCalendarDays(isoDate: string, days: number) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);

  const nextYear = date.getUTCFullYear();
  const nextMonth = String(date.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getUTCDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

/**
 * Curing runs from the last dehaulming day. The post-dehaulming strip test and the
 * earliest harvest both fall on the day curing ends.
 */
export function curingSchedule(dehaulmingEndDate: string) {
  const curingDays = getHarvestCuringOffset(dehaulmingEndDate);
  return { curingDays, earliestHarvestDate: addCalendarDays(dehaulmingEndDate, curingDays) };
}

/** Longest gap between planting and dehaulming that still counts as the same crop. */
const MAX_CROP_DAYS = 180;

/** Whether an activity on a field belongs to the crop planted on `plantationStartDate`. */
export function isSameCrop(plantationStartDate: string, activityDate: string) {
  const days = calendarDaysBetween(plantationStartDate, activityDate);
  return days >= 0 && days <= MAX_CROP_DAYS;
}
