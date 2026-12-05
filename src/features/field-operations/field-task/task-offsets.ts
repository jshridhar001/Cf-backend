type PlantingBasedActivity = "ROUGING" | "STRIP_TEST_PRE_DEHAULMING" | "DEHAULMING";

const DEFAULTS = {
  ROUGING_OCT: 30,
  ROUGING_NOV_1_10: 35,
  ROUGING_NOV_11_18: 40,
  ROUGING_NOV_19_PLUS: 40,
  STRIP_PRE_BEFORE_NOV_19: 55,
  STRIP_PRE_FROM_NOV_19: 60,
  DEHAULMING_BEFORE_NOV_19: 55,
  DEHAULMING_FROM_NOV_19: 60,
  STRIP_TEST_POST: 14,
  HARVEST_DEC_1_JAN_15: 42,
  HARVEST_JAN_16_31: 35,
  HARVEST_FEB: 27,
} as const;

const ENV = {
  ROUGING_OCT: "ROUGING_OFFSET_OCT_DAYS",
  ROUGING_NOV_1_10: "ROUGING_OFFSET_NOV_1_10_DAYS",
  ROUGING_NOV_11_18: "ROUGING_OFFSET_NOV_11_18_DAYS",
  ROUGING_NOV_19_PLUS: "ROUGING_OFFSET_NOV_19_PLUS_DAYS",
  STRIP_PRE_BEFORE_NOV_19: "STRIP_PRE_OFFSET_BEFORE_NOV_19_DAYS",
  STRIP_PRE_FROM_NOV_19: "STRIP_PRE_OFFSET_FROM_NOV_19_DAYS",
  DEHAULMING_BEFORE_NOV_19: "DEHAULMING_OFFSET_BEFORE_NOV_19_DAYS",
  DEHAULMING_FROM_NOV_19: "DEHAULMING_OFFSET_FROM_NOV_19_DAYS",
  STRIP_TEST_POST: "STRIP_TEST_POST_OFFSET_DAYS",
  HARVEST_DEC_1_JAN_15: "HARVEST_CURING_DEC_1_JAN_15_DAYS",
  HARVEST_JAN_16_31: "HARVEST_CURING_JAN_16_31_DAYS",
  HARVEST_FEB: "HARVEST_CURING_FEB_DAYS",
} as const;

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
    return readPositiveInteger(ENV.ROUGING_OCT, DEFAULTS.ROUGING_OCT);
  }

  if (month === 11 && day >= 1 && day <= 10) {
    return readPositiveInteger(ENV.ROUGING_NOV_1_10, DEFAULTS.ROUGING_NOV_1_10);
  }

  if (month === 11 && day >= 11 && day <= 18) {
    return readPositiveInteger(ENV.ROUGING_NOV_11_18, DEFAULTS.ROUGING_NOV_11_18);
  }

  // Nov 19 onwards (including December+ plantings)
  return readPositiveInteger(ENV.ROUGING_NOV_19_PLUS, DEFAULTS.ROUGING_NOV_19_PLUS);
}

function stripOrDehaulmingOffset(
  plantationStartDate: string,
  activity: "STRIP_PRE" | "DEHAULMING",
) {
  const beforeNov19 = isBeforeNov19(plantationStartDate);

  if (activity === "STRIP_PRE") {
    return beforeNov19
      ? readPositiveInteger(ENV.STRIP_PRE_BEFORE_NOV_19, DEFAULTS.STRIP_PRE_BEFORE_NOV_19)
      : readPositiveInteger(ENV.STRIP_PRE_FROM_NOV_19, DEFAULTS.STRIP_PRE_FROM_NOV_19);
  }

  return beforeNov19
    ? readPositiveInteger(ENV.DEHAULMING_BEFORE_NOV_19, DEFAULTS.DEHAULMING_BEFORE_NOV_19)
    : readPositiveInteger(ENV.DEHAULMING_FROM_NOV_19, DEFAULTS.DEHAULMING_FROM_NOV_19);
}

export function getPlantingBasedOffset(
  activity: PlantingBasedActivity,
  plantationStartDate: string,
) {
  if (activity === "ROUGING") {
    return roguingOffsetForPlanting(plantationStartDate);
  }

  if (activity === "STRIP_TEST_PRE_DEHAULMING") {
    return stripOrDehaulmingOffset(plantationStartDate, "STRIP_PRE");
  }

  return stripOrDehaulmingOffset(plantationStartDate, "DEHAULMING");
}

/**
 * Harvest curing days after actual (or planned) dehaulming end.
 * Windows: Dec 1–Jan 15 → 42; Jan 16–31 → 35; Feb+ → 27.
 */
export function getHarvestCuringOffset(dehaulmingEndDate: string) {
  const ordinal = monthDayOrdinal(dehaulmingEndDate);

  // Dec 1 (1201) through Dec 31, or Jan 1 (101) through Jan 15 (115)
  if (ordinal >= 1201 || ordinal <= 115) {
    return readPositiveInteger(ENV.HARVEST_DEC_1_JAN_15, DEFAULTS.HARVEST_DEC_1_JAN_15);
  }

  // Jan 16–31
  if (ordinal >= 116 && ordinal <= 131) {
    return readPositiveInteger(ENV.HARVEST_JAN_16_31, DEFAULTS.HARVEST_JAN_16_31);
  }

  // February and later (including after 10 Feb)
  return readPositiveInteger(ENV.HARVEST_FEB, DEFAULTS.HARVEST_FEB);
}

/**
 * Post-strip lead days from dehaulming end, clamped so due is at least 1 day before harvest.
 */
export function getPostStripOffset(dehaulmingEndDate: string, harvestDueDate: string) {
  const requested = readPositiveInteger(ENV.STRIP_TEST_POST, DEFAULTS.STRIP_TEST_POST);
  const candidateDue = addCalendarDays(dehaulmingEndDate, requested);

  if (candidateDue < harvestDueDate) {
    return requested;
  }

  // Clamp to the day before harvest; if harvest is same day as dehaulming, use 0 is invalid —
  // fall back to 1 day after dehaulming only when harvest is at least 2 days out.
  const maxOffset = calendarDaysBetween(dehaulmingEndDate, harvestDueDate) - 1;
  return Math.max(1, maxOffset);
}

/** Whole calendar days from `from` to `to` (to - from). */
export function calendarDaysBetween(fromIso: string, toIso: string) {
  const from = parseIsoDate(fromIso);
  const to = parseIsoDate(toIso);
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

export function shiftActivityWindow(
  plantationStartDate: string,
  plantationEndDate: string | null,
  offsetDays: number,
) {
  const windowEnd = plantationEndDate ?? plantationStartDate;
  const startDate = addCalendarDays(plantationStartDate, offsetDays);
  const endDate = addCalendarDays(windowEnd, offsetDays);
  return { startDate, endDate, dueDate: endDate };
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

/** Build post-dehaulming windows from an actual or planned dehaulming end date. */
export function postDehaulmingWindows(dehaulmingEndDate: string) {
  const harvestOffset = getHarvestCuringOffset(dehaulmingEndDate);
  const harvest = shiftActivityWindow(dehaulmingEndDate, null, harvestOffset);
  const postStripOffset = getPostStripOffset(dehaulmingEndDate, harvest.dueDate);
  const postStrip = shiftActivityWindow(dehaulmingEndDate, null, postStripOffset);
  return { postStrip, harvest };
}
