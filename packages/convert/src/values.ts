import type { UTCDateTime } from "@vcards-io/jscontact";
import { assertDateAndOrTimeInRange, type DateAndOrTime, type VProperty } from "@vcards-io/vcard";
import type { ConvertContext } from "./context.js";

export type StringKind = "text" | "uri" | "language-tag";

/** The value of a property when it is of one of `kinds` and holds something: no entry is empty. */
export function stringOf(p: VProperty, ...kinds: StringKind[]): string | undefined {
	const { value } = p;
	if (value.kind !== "text" && value.kind !== "uri" && value.kind !== "language-tag") {
		return undefined;
	}
	return kinds.includes(value.kind) && value.value !== "" ? value.value : undefined;
}

/** Whether a property holds no value at all, as the `N:;;;;` a phone writes for a company. */
export function isEmptyValue(p: VProperty): boolean {
	const { value } = p;
	switch (value.kind) {
		case "text":
		case "uri":
		case "language-tag":
			return value.value === "";
		case "text-list":
			return value.values.every((item) => item === "");
		case "structured":
			return value.components.every((component) => component.every((item) => item === ""));
		case "unknown":
			return value.raw === "";
		default:
			return false;
	}
}

/** The values of a list that hold something. */
export function listOf(p: VProperty): string[] {
	return p.value.kind === "text-list" ? p.value.values.filter((value) => value !== "") : [];
}

/** A `geo:` URI that says something, the one form the `coordinates` of an Address have. */
export function geoUri(value: string): string | undefined {
	return /^geo:./i.test(value) ? value : undefined;
}

const MINUTE = 60_000;

/**
 * The instant a date and time names, undefined without a full date or out of the four digits
 * of a year: no zone is UTC, no time midnight. Throws a RangeError for a field out of range.
 */
export function utcOf(value: DateAndOrTime): UTCDateTime | undefined {
	const { year, month, day, hour, minute = 0, second = 0, zone } = value;
	if (year === undefined || month === undefined || day === undefined) return undefined;
	// A Date would roll a 30th of February over into March without a word.
	assertDateAndOrTimeInRange(value);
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
	return date.toISOString().replace(/\.\d+Z$/, "Z");
}

/** `utcOf` for a value of the Card: what the value does not say is said with a warning. */
export function utcDateTime(
	value: DateAndOrTime,
	what: string,
	source: VProperty,
	ctx: ConvertContext,
): UTCDateTime | undefined {
	const utc = utcOf(value);
	if (utc === undefined) return undefined;
	if (value.hour === undefined) {
		ctx.warn("utc-assumed", `${what} is a date without a time: read as midnight UTC`, source);
	} else if (value.zone === undefined) {
		ctx.warn("utc-assumed", `${what} has no time zone: read as UTC`, source);
	}
	return utc;
}
