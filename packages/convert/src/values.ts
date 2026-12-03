import type { UTCDateTime } from "@vcards-io/jscontact";
import { type DateAndOrTime, formatDateAndOrTime, type VProperty } from "@vcards-io/vcard";
import type { ConvertContext } from "./context.js";

type StringKind = "text" | "uri" | "language-tag";

/** The value of a property when it is of one of `kinds` and holds something: no entry is empty. */
export function stringOf(p: VProperty, ...kinds: StringKind[]): string | undefined {
	const { value } = p;
	if (value.kind !== "text" && value.kind !== "uri" && value.kind !== "language-tag") {
		return undefined;
	}
	return kinds.includes(value.kind) && value.value !== "" ? value.value : undefined;
}

/** The values of a list that hold something. */
export function listOf(p: VProperty): string[] {
	return p.value.kind === "text-list" ? p.value.values.filter((value) => value !== "") : [];
}

const MINUTE = 60_000;

/**
 * A date and time as a UTCDateTime, undefined without a full date: what the value does not
 * say is read as UTC, or as midnight, with a warning. Throws a RangeError for a field out of range.
 */
export function utcDateTime(
	value: DateAndOrTime,
	what: string,
	source: VProperty,
	ctx: ConvertContext,
): UTCDateTime | undefined {
	const { year, month, day, hour, minute = 0, second = 0, zone } = value;
	if (year === undefined || month === undefined || day === undefined) return undefined;
	// For its check alone: a Date would roll a 30th of February over into March without a word.
	formatDateAndOrTime(value);
	// Not Date.UTC, which reads a year under 100 as one of the 1900s.
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	date.setUTCHours(hour ?? 0, minute, second);
	if (zone !== undefined && zone !== "utc") {
		date.setTime(date.getTime() - zone.sign * (zone.hours * 60 + zone.minutes) * MINUTE);
	}
	// The offset may have taken it out of the four digits a UTCDateTime has for the year.
	const utcYear = date.getUTCFullYear();
	if (!(utcYear >= 0 && utcYear <= 9999)) return undefined;
	if (hour === undefined) {
		ctx.warn("utc-assumed", `${what} is a date without a time: read as midnight UTC`, source);
	} else if (zone === undefined) {
		ctx.warn("utc-assumed", `${what} has no time zone: read as UTC`, source);
	}
	return date.toISOString().replace(/\.\d+Z$/, "Z");
}
