// BDAY, DEATHDATE and ANNIVERSARY, with the BIRTHPLACE and DEATHPLACE of the first two:
// RFC 9555 2.5.1. And X-ABDATE, the date of a phone that is none of those.

import {
	type Address,
	ANNIVERSARY_OTHER,
	type Anniversary,
	type AnniversaryKind,
	type PartialDate,
	type Timestamp,
} from "@vcards-io/jscontact";
import { assertDateAndOrTimeInRange, type VProperty } from "@vcards-io/vcard";
import type { ConvertContext, Handler } from "./context.js";
import { defined, ParamReader, soleParam } from "./params.js";
import { geoUri, stringOf, utcOf } from "./values.js";

/** The one calendar a PartialDate counts in, whatever `calendarScale` says (RFC 9553 2.8.1). */
const GREGORIAN = "gregorian";

interface DateRead {
	date: PartialDate | Timestamp;
	/** The value has a time that is no part of the date read. */
	isTimeLost: boolean;
}

/**
 * The date of an anniversary: a point in time when the value names one, else the date it has.
 * Undefined for a month, a day or a time alone, a text, and a date counted in another calendar.
 * Throws a RangeError for a field out of range, which the parser never makes.
 */
function readDate(p: VProperty): DateRead | undefined {
	if (p.value.kind !== "date-and-or-time" && p.value.kind !== "timestamp") return undefined;
	const isCounted = p.params.has("CALSCALE");
	if (isCounted && soleParam(p, "CALSCALE")?.toLowerCase() !== GREGORIAN) return undefined;
	const value = p.value.value;
	assertDateAndOrTimeInRange(value);
	const { year, month, day, hour, minute, second, zone } = value;
	const isDate = day === undefined ? year !== undefined : month !== undefined;
	if (!isDate) return undefined;
	const utc = hour !== undefined && zone !== undefined ? utcOf(value) : undefined;
	// A birthday is the day written: a point in time that reads as another day in UTC is not kept.
	if (utc !== undefined && new Date(utc).getUTCDate() === day) {
		return { date: { "@type": "Timestamp", utc }, isTimeLost: false };
	}
	const hasTime = hour !== undefined || minute !== undefined || second !== undefined;
	return { date: defined({ year, month, day }), isTimeLost: hasTime };
}

/** A text is the address in full, a `geo:` URI its coordinates; any other URI is no place. */
function readPlace(p: VProperty): Address | undefined {
	const full = stringOf(p, "text");
	if (full !== undefined) return { full };
	const coordinates = geoUri(stringOf(p, "uri") ?? "");
	return coordinates === undefined ? undefined : { coordinates };
}

function firstDate(candidates: VProperty[]): VProperty | undefined {
	return candidates.find((p) => readDate(p) !== undefined);
}

function firstPlace(candidates: VProperty[]): VProperty | undefined {
	return candidates.find((p) => readPlace(p) !== undefined);
}

/** The place of a date: it goes with the first date of its kind, as an Address of its own. */
function placeFor(
	p: VProperty,
	placeName: string | undefined,
	ctx: ConvertContext,
): Address | undefined {
	if (placeName === undefined || p !== ctx.pick(p.name, firstDate)) return undefined;
	const source = ctx.pick(placeName, firstPlace);
	const place = source === undefined ? undefined : readPlace(source);
	if (source === undefined || place === undefined) return undefined;
	return ctx.attach(place, new ParamReader(source));
}

/** Every date is an entry, in file order: vCard has one of each kind, a Card any number. */
function anniversary(
	kind: AnniversaryKind | typeof ANNIVERSARY_OTHER,
	placeName?: string,
): Handler {
	return (p, ctx) => {
		const read = readDate(p);
		if (read === undefined) return false;
		const params = new ParamReader(p);
		const { date } = read;
		// A point in time has no calendar: beside one, CALSCALE stays a parameter.
		if (date["@type"] !== "Timestamp" && params.take("CALSCALE", () => true) === true) {
			date.calendarScale = GREGORIAN;
		}
		if (read.isTimeLost) {
			const message = `The time of ${p.name} dropped: it is kept only with a whole date and a time zone, on the same day in UTC`;
			ctx.warn("time-dropped", message, p);
		}
		const place = placeFor(p, placeName, ctx);
		const entry: Anniversary = { kind, date, ...defined({ place }) };
		ctx.file("anniversaries", entry, params);
		return true;
	};
}

/** A place is read by the date it is the place of: without that date it is kept as it is. */
function placeOf(dateName: string): Handler {
	return (p, ctx) =>
		p === ctx.pick(p.name, firstPlace) && ctx.pick(dateName, firstDate) !== undefined;
}

export const ANNIVERSARY_HANDLERS: readonly (readonly [string, Handler])[] = [
	["BDAY", anniversary("birth", "BIRTHPLACE")],
	["BIRTHPLACE", placeOf("BDAY")],
	["DEATHDATE", anniversary("death", "DEATHPLACE")],
	["DEATHPLACE", placeOf("DEATHDATE")],
	["ANNIVERSARY", anniversary("wedding")],
	// Apple's own, and what the normaliser makes of an Android "other" or custom event.
	["X-ABDATE", anniversary(ANNIVERSARY_OTHER)],
];
