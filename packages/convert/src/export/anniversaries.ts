// The dates of a Card back to BDAY, DEATHDATE, ANNIVERSARY and X-ABDATE, with the places of
// the first two: `anniversaries.ts` read the other way.

import {
	type Address,
	ANNIVERSARY_OTHER,
	type Anniversary,
	jsonPointer,
	type PartialDate,
	type Timestamp,
	VENDOR_LABEL,
} from "@vcards-io/jscontact";
import { type DateAndOrTime, excerpt, formatDateAndOrTime, type VValue } from "@vcards-io/vcard";
import { geoUri } from "../values.js";
import type { Emitter, ExportContext } from "./context.js";
import { Source } from "./source.js";
import { utcTimestamp } from "./values.js";

/** The property of each kind and, for the two that have one, the property of its place. */
const PROPERTIES: ReadonlyMap<string, { name: string; place?: string }> = new Map([
	["birth", { name: "BDAY", place: "BIRTHPLACE" }],
	["death", { name: "DEATHDATE", place: "DEATHPLACE" }],
	["wedding", { name: "ANNIVERSARY" }],
	// The form the import reads: vCard has no date that is none of the three.
	[ANNIVERSARY_OTHER, { name: "X-ABDATE" }],
]);

const GREGORIAN = "gregorian";

/** The year Apple writes for a date that has none: the import reads it as no year. */
export const PLACEHOLDER_YEAR = 1604;

/** A date as the model holds it, with the text the writer would make of it. */
export function dateValue(value: DateAndOrTime): VValue | undefined {
	try {
		return { kind: "date-and-or-time", value, raw: formatDateAndOrTime(value) };
	} catch (error) {
		// A 30th of February, a year of five digits: the Card may hold what no calendar has.
		if (error instanceof RangeError) return undefined;
		throw error;
	}
}

/**
 * The date of a PartialDate, when it is one of the four shapes RFC 9553 gives it; `entry` is
 * its anniversary, when it is written as a line that can say the calendar.
 */
export function partialDate(
	source: Source<PartialDate>,
	entry?: Source<Anniversary>,
): VValue | undefined {
	const [year, month, day] = [source.take("year"), source.take("month"), source.take("day")];
	// A month alone, a day alone and a year with a day are no date: the import reads none.
	const isDate = day === undefined ? year !== undefined : month !== undefined;
	const value = isDate ? dateValue({ year, month, day } as DateAndOrTime) : undefined;
	const scale = source.take("calendarScale");
	if (scale === GREGORIAN && entry !== undefined) entry.params.set("CALSCALE", GREGORIAN);
	else if (scale !== undefined) {
		// The numbers are Gregorian whatever the calendar they were entered in.
		source.ctx.noPlace(`The calendar ${excerpt(scale)}`, source.at("calendarScale"));
	}
	return value;
}

/**
 * Whether the import reads the year of a date as none: Apple's placeholder, with a month. A
 * kept X-APPLE-OMIT-YEAR names another placeholder.
 */
export function isPlaceholderYear(value: VValue, entry: Source<Anniversary>): boolean {
	if (value.kind !== "date-and-or-time") return false;
	const omitted = entry.params.keptValue("X-APPLE-OMIT-YEAR");
	const placeholder = omitted === undefined ? PLACEHOLDER_YEAR : Number(omitted);
	return value.value.year === placeholder && value.value.month !== undefined;
}

function timestamp(source: Source<Timestamp>, name: string): VValue | undefined {
	const utc = source.take("utc");
	const value = utcTimestamp(utc, name, source.at("utc"), source.ctx);
	return value === undefined ? undefined : dateValue(value);
}

/** BIRTHPLACE or DEATHPLACE: the address in full, else its coordinates. */
function writePlace(place: Address, path: string, name: string, ctx: ExportContext): void {
	const source = new Source(place, path, ctx);
	const full = source.text("full");
	const coordinates = full === undefined ? source.text("coordinates") : undefined;
	const geo = coordinates === undefined ? undefined : geoUri(coordinates);
	if (full !== undefined) source.file("BDAY", name, { kind: "text", value: full });
	else if (geo !== undefined) source.file("BDAY", name, { kind: "uri", value: geo });
	else ctx.noPlace("A place that is no address in full and no geo: URI", path);
}

export const anniversaries: Emitter = {
	members: ["anniversaries"],
	emit(card, ctx) {
		const entries = Object.entries(card.anniversaries ?? {});
		// The import gives a place to the first date of its kind: the one that has it goes first.
		const leads = new Map<string, string>();
		for (const [id, { kind, place }] of entries) {
			const hasPlace = place !== undefined && PROPERTIES.get(kind)?.place !== undefined;
			if (hasPlace && !leads.has(kind)) leads.set(kind, id);
		}
		const isLead = ([id, { kind }]: [string, Anniversary]) => leads.get(kind) === id;
		const written = new Set<string>();
		for (const entry of [...entries.filter(isLead), ...entries.filter((e) => !isLead(e))]) {
			const [id, anniversary] = entry;
			const source = new Source(anniversary, `/anniversaries/${jsonPointer.escape(id)}`, ctx);
			const property = PROPERTIES.get(source.take("kind"));
			if (property === undefined) {
				ctx.noPlace(`A date of kind ${excerpt(anniversary.kind)}`, source.path);
				continue;
			}
			const { name } = property;
			const held = new Source(source.take("date"), source.at("date"), ctx);
			const value =
				held.object["@type"] === "Timestamp"
					? timestamp(held as Source<Timestamp>, name)
					: partialDate(held as Source<PartialDate>, source);
			if (value === undefined) {
				source.refuse("its date is one no calendar has");
				continue;
			}
			held.end();
			if (isPlaceholderYear(value, source)) {
				const message = `The year of ${name} reads back as no year: it is the one Apple writes for a date without one`;
				ctx.report("warning", "export-altered", message, source.path);
			}
			if (name !== "X-ABDATE" && written.has(name)) {
				const message = `A second ${name} is written: RFC 6350 has one, and a reader may take the first only`;
				ctx.report("warning", "export-altered", message, source.path);
			}
			written.add(name);
			const place = source.take("place");
			source.label(VENDOR_LABEL);
			source.file("BDAY", name, value);
			if (place === undefined) continue;
			if (isLead(entry) && property.place !== undefined) {
				writePlace(place, source.at("place"), property.place, ctx);
			} else {
				const which = property.place === undefined ? name : `a second ${name}`;
				ctx.noPlace(`The place of ${which}`, source.at("place"));
			}
		}
	},
};
