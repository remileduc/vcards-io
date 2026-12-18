// The addresses of a Card back to ADR, with where each is as its parameters: `addresses.ts`
// read the other way.

import { type Address, jsonPointer, VENDOR_LABEL } from "@vcards-io/jscontact";
import { excerpt } from "@vcards-io/vcard";
import {
	ADDRESS_CONTEXT_OF_TYPE,
	ADDRESS_KINDS,
	countryCode,
	DETAILS_OF,
	ZONE_NAME,
	zoneOfText,
} from "../addresses.js";
import { nonEmpty } from "../params.js";
import { geoUri } from "../values.js";
import type { Emitter } from "./context.js";
import { inverse, trimEnd } from "./entries.js";
import { type Layout, structured, writeComponents } from "./phonetics.js";
import { Source } from "./source.js";

export const TYPE_OF_ADDRESS_CONTEXT = inverse(ADDRESS_CONTEXT_OF_TYPE);

/** The components of RFC 6350, in the order of which the import reads the details of each. */
const LEGACY = [0, 1, 2, 3, 4, 5, 6];

export const ADDRESS: Layout = {
	count: ADDRESS_KINDS.length,
	// A kind RFC 9554 gave a component of its own goes there: the last index of its kind.
	indexOf: new Map(ADDRESS_KINDS.map((kind, index) => [kind, index])),
	readOrder: LEGACY.flatMap((legacy) => DETAILS_OF.get(legacy) ?? [legacy]),
};

/**
 * ADR as RFC 6350 has it: seven components, the extended address read as an apartment and the
 * street as a name. What an Address of those kinds alone is written in.
 */
export const SHORT: Layout = {
	count: LEGACY.length,
	indexOf: new Map(ADDRESS_KINDS.slice(0, LEGACY.length).map((kind, index) => [kind, index])),
	readOrder: LEGACY,
};

/** Whether an Address holds a component of a kind RFC 9554 added: it then takes its eighteen. */
export function hasDetails({ components = [] }: Address): boolean {
	return components.some(({ kind }) => ADDRESS.indexOf.has(kind) && !SHORT.indexOf.has(kind));
}

/**
 * The extended address and the street of RFC 6350, each made of its details (RFC 9554 2.1).
 * Joined by a space alone: a word the details have not would be read as one more component.
 */
export function withLegacy(values: readonly (readonly string[])[], address: Address): string[][] {
	const said = values.map((items) => [...items]);
	const { components = [], isOrdered } = address;
	for (const [legacy, details] of DETAILS_OF) {
		// An order the Card states is the one a reader of seven components is to show.
		const inCardOrder = components.filter(
			({ kind, value }) => value !== "" && details.includes(ADDRESS.indexOf.get(kind) ?? -1),
		);
		const words =
			isOrdered === true
				? inCardOrder.map(({ value }) => value)
				: details.flatMap((index) => values[index] ?? []);
		said[legacy] = words.length > 0 ? [words.join(" ")] : [];
	}
	return said;
}

/** The parameters that say where the address is; false when none does. */
function writeWhere(source: Source<Address>): boolean {
	const { params } = source;
	const full = source.text("full");
	if (full !== undefined && /\\n/i.test(full)) {
		// RFC 6350 prints the line breaks of a LABEL as `\n`, and the import reads them so.
		const message =
			"The full address holds the two characters \\n: they read back as a line break";
		source.ctx.report("warning", "export-altered", message, source.at("full"));
	}
	params.set("LABEL", full);
	const code = source.text("countryCode");
	const cc = code === undefined ? undefined : countryCode(code);
	if (code !== undefined && cc === undefined) {
		const why = "it is no two letters of ISO 3166-1";
		source.notWritten("countryCode", `The country code ${excerpt(code)}`, why);
	} else if (cc !== code) {
		const message = `The country code ${excerpt(code ?? "")} reads back in capitals`;
		source.ctx.report("info", "export-altered", message, source.at("countryCode"));
	}
	params.set("CC", cc);
	const coordinates = source.text("coordinates");
	const geo = coordinates === undefined ? undefined : geoUri(coordinates);
	if (coordinates !== undefined && geo === undefined) {
		source.notWritten("coordinates", `${excerpt(coordinates)}`, "it is no geo: URI");
	}
	params.set("GEO", geo);
	const zone = source.text("timeZone");
	const tz = zone !== undefined && ZONE_NAME.test(zone) ? zone : undefined;
	if (zone !== undefined && tz === undefined) {
		const why = "it has not the shape of a name of the IANA Time Zone Database";
		source.notWritten("timeZone", `The time zone ${excerpt(zone)}`, why);
	}
	params.set("TZ", tz);
	dropReadable(
		source,
		new Map([
			["LABEL", full],
			["CC", cc],
			["GEO", geo],
			["TZ", tz],
		]),
	);
	return [full, cc, geo, tz].some((value) => value !== undefined);
}

const PHONETIC = "PHONETIC";

/** What ADR makes of each parameter it reads; undefined for a value it leaves where it is. */
const READ: ReadonlyMap<string, (value: string) => unknown> = new Map<
	string,
	(value: string) => unknown
>([
	["LABEL", nonEmpty],
	["CC", countryCode],
	["GEO", geoUri],
	["TZ", zoneOfText],
	// With one, an ADR is how another is pronounced, and no address.
	[PHONETIC, (system) => system],
]);

/**
 * An Address made of a GEO or a TZ kept the parameters of that line: one an ADR would read
 * is left out, the Address saying no such thing. `written` is what the emitter says of each.
 */
function dropReadable(source: Source<Address>, written: ReadonlyMap<string, unknown>): void {
	for (const [name, read] of READ) {
		// ADR reads one value of each, and takes any PHONETIC for the sign of a pronunciation.
		const kept =
			name === PHONETIC ? source.params.keptValues(name)?.[0] : source.params.keptValue(name);
		if (written.get(name) !== undefined || kept === undefined || read(kept) === undefined) {
			continue;
		}
		source.params.drop(name);
		const message = `The parameter ${name} of vCardParams is not written: an ADR would say it of the address`;
		const path = `${source.at("vCardParams")}/${name.toLowerCase()}`;
		source.ctx.report("info", "not-exported", message, path);
	}
}

export const addresses: Emitter = {
	members: ["addresses"],
	emit(card, ctx) {
		for (const [id, address] of Object.entries(card.addresses ?? {})) {
			const source = new Source(address, `/addresses/${jsonPointer.escape(id)}`, ctx);
			source.pref();
			source.contexts(TYPE_OF_ADDRESS_CONTEXT);
			const isSomewhere = writeWhere(source);
			const isLong = hasDetails(address);
			const { placed, spoken } = writeComponents(source, isLong ? ADDRESS : SHORT);
			// RFC 9553 2.5.1.1: an Address says where. The import makes none of a TYPE alone.
			if (!isSomewhere && placed.values.every((items) => items.length === 0)) {
				source.refuse("nothing a vCard can hold says where it is");
				continue;
			}
			source.label(VENDOR_LABEL);
			const values = isLong ? withLegacy(placed.values, address) : placed.values;
			source.file("ADR", "ADR", structured(values));
			if (spoken === undefined) continue;
			const value = structured(placed.spoken.map(trimEnd));
			const path = source.at("components");
			ctx.add("ADR", path, { group: null, name: "ADR", params: spoken, value });
		}
	},
};
