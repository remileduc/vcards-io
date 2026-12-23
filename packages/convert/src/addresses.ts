// ADR, and the GEO and TZ that say where an address is: RFC 9555 2.6.1 and 2.8.

import {
	type Address,
	type AddressComponent,
	type AddressComponentKind,
	type AddressContext,
	tokenizer,
} from "@vcards-io/jscontact";
import { excerpt, parseUtcOffset, type UtcOffset, type VProperty } from "@vcards-io/vcard";
import type { ConvertContext, Handler } from "./context.js";
import { CONTEXT_OF_TYPE, defined, flags, nonEmpty, ParamReader, readPref } from "./params.js";
import {
	type Components,
	componentsFrom,
	componentsOf,
	holdsText,
	isPronunciationOf,
	paramsOf,
	position,
	pronunciationOf,
	type Shape,
	type Slot,
} from "./phonetics.js";
import { geoUri, stringOf } from "./values.js";

/** The kind of each component of ADR, in the order of RFC 9554 2.1. */
export const ADDRESS_KINDS = [
	"postOfficeBox",
	"apartment",
	"name",
	"locality",
	"region",
	"postcode",
	"country",
	"room",
	"apartment",
	"floor",
	"number",
	"name",
	"building",
	"block",
	"subdistrict",
	"district",
	"landmark",
	"direction",
] as const satisfies readonly AddressComponentKind[];

/**
 * The components RFC 9554 added, under the one of RFC 6350 they say in detail (RFC 9555
 * table 2): the extended address and the street are not read when theirs say all of them.
 */
export const DETAILS_OF: ReadonlyMap<number, readonly number[]> = new Map([
	[1, [7, 8, 9, 12]],
	[2, [10, 11, 13, 14, 15, 16, 17]],
]);

/** The components of RFC 6350, which give the order: the details stand where theirs stood. */
const LEGACY_COUNT = 7;

/** A run of letters or of digits: what a component says, however it is joined to the next. */
const WORD = /\p{L}+|\p{N}+/gu;

function wordsOf(items: readonly string[]): string[] {
	return items.flatMap((item) => item.match(WORD) ?? []);
}

/** Whether the details of a component of RFC 6350 are set and say every word it has. */
function isDetailed(values: Components, legacy: number): boolean {
	const details = (DETAILS_OF.get(legacy) ?? []).flatMap((i) => values[i] ?? []);
	if (!holdsText(details)) return false;
	const detailWords = new Set(wordsOf(details));
	return wordsOf(values[legacy] ?? []).every((word) => detailWords.has(word));
}

function readAddress(values: Components): Slot<AddressComponentKind>[] {
	const slots: Slot<AddressComponentKind>[] = [];
	for (let legacy = 0; legacy < LEGACY_COUNT; legacy++) {
		const details = DETAILS_OF.get(legacy) ?? [];
		// A component that says more than its details is read beside them: said twice, not lost.
		const read = isDetailed(values, legacy) ? details : [legacy, ...details];
		for (const i of read) {
			const kind = ADDRESS_KINDS[i];
			for (const [j, value] of (values[i] ?? []).entries()) {
				if (kind !== undefined && value !== "")
					slots.push({ kind, value, at: position(i, j) });
			}
		}
	}
	return slots;
}

const ADDRESS: Shape<AddressComponentKind> = { count: ADDRESS_KINDS.length, read: readAddress };

/** Says which component is not read for its details: RFC 9554 2.1 has it say the same again. */
function reportDropped(p: VProperty, values: Components, ctx: ConvertContext): void {
	for (const legacy of DETAILS_OF.keys()) {
		const dropped = values[legacy] ?? [];
		if (!isDetailed(values, legacy) || !holdsText(dropped)) continue;
		const message = `Component ${legacy + 1} of ADR dropped with its value ${excerpt(dropped.join(","))}: the components RFC 9554 added say it in detail`;
		ctx.info("component-dropped", message, p);
	}
}

export const ADDRESS_CONTEXT_OF_TYPE: ReadonlyMap<string, AddressContext> = new Map<
	string,
	AddressContext
>([...CONTEXT_OF_TYPE, ["billing", "billing"], ["delivery", "delivery"]]);

function readAddressContexts(params: ParamReader): Address["contexts"] {
	return flags(
		params.takeEach("TYPE", (type) => ADDRESS_CONTEXT_OF_TYPE.get(type.toLowerCase())),
	);
}

/** RFC 8605: two letters, in the capitals ISO 3166-1 writes them in. */
export function countryCode(value: string): string | undefined {
	return /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : undefined;
}

// A name of the IANA Time Zone Database by its shape: the database itself is the runtime's,
// and a file must not convert one way in a browser and another in the next.
export const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/;

/**
 * RFC 9555 2.8.2: an offset of whole hours from -12 to +14 is a zone of the `Etc` area, whose
 * names count the hours the other way; any other offset names no zone.
 */
function zoneOfOffset({ sign, hours, minutes }: UtcOffset): string | undefined {
	if (minutes !== 0 || hours > (sign === 1 ? 14 : 12)) return undefined;
	if (hours === 0) return "Etc/UTC";
	return `Etc/GMT${sign === 1 ? "-" : "+"}${hours}`;
}

/** A time zone given as text: its name, or an offset, which RFC 6350 let TZ write untyped. */
export function zoneOfText(text: string): string | undefined {
	if (ZONE_NAME.test(text)) return text;
	const offset = parseUtcOffset(text);
	return offset === null ? undefined : zoneOfOffset(offset);
}

function zoneOf(p: VProperty): string | undefined {
	if (p.value.kind === "utc-offset") return zoneOfOffset(p.value.value);
	// A name where 2.1 and 3.0 want an offset, which their reader could not type: no name has
	// an escape, so the raw text is the name.
	if (p.value.kind === "unknown" && ZONE_NAME.test(p.value.raw)) return p.value.raw;
	const text = stringOf(p, "text");
	return text === undefined ? undefined : zoneOfText(text);
}

const address: Handler = (p, ctx) => {
	const values = componentsOf(p, ADDRESS);
	if (values === undefined) return false;
	// A pronunciation is no address: it is read with the ADR it is of, or not at all.
	if (p.params.has("PHONETIC")) {
		const base = ctx.alternatives.baseOf(p);
		if (base === undefined || !isPronunciationOf(base, p, ADDRESS, ctx)) return false;
		reportDropped(p, values, ctx);
		return true;
	}
	const pronunciation = pronunciationOf(p, ADDRESS, ctx);
	const components: AddressComponent[] = componentsFrom(readAddress(values), pronunciation);
	const params = paramsOf(p, pronunciation, ctx);
	const where = defined({
		components: components.length > 0 ? components : undefined,
		countryCode: params.take("CC", countryCode),
		coordinates: params.take("GEO", geoUri),
		timeZone: params.take("TZ", zoneOfText),
		full: params.take("LABEL", nonEmpty),
	});
	// RFC 9553 2.5.1.1: an Address says where, one way or another. A TYPE alone says nothing.
	if (Object.keys(where).length === 0) return false;
	const entry: Address = {
		...where,
		...defined({
			contexts: readAddressContexts(params),
			pref: readPref(params),
			phoneticSystem: pronunciation?.phoneticSystem,
			phoneticScript: pronunciation?.phoneticScript,
		}),
	};
	reportDropped(p, values, ctx);
	ctx.file("addresses", entry, params);
	ctx.addressOf.set(p, entry);
	return true;
};

/** A GEO or a TZ that was read: the member of an Address it gives, the Address still to find. */
export interface Location {
	readonly source: VProperty;
	readonly member: "coordinates" | "timeZone";
	readonly value: string;
}

/** GEO and TZ wait for `joinLocations`: the ADR they go with may follow them in the card. */
function location(
	member: "coordinates" | "timeZone",
	read: (p: VProperty) => string | undefined,
): Handler {
	return (p, ctx) => {
		const value = read(p);
		if (value === undefined) return false;
		ctx.locations.push({ source: p, member, value });
		return true;
	};
}

/**
 * Once every property is read, each GEO and TZ joins an Address (RFC 9555 2.8.3): that of the
 * ADR of its group, else the first one a GEO or a TZ of its group made, else one of its own.
 */
export function joinLocations(ctx: ConvertContext): void {
	// A group is input, and may be long: the Maps are keyed by its token.
	const tokenOf = tokenizer();
	const keyOf = (p: VProperty) => (p.group === null ? null : tokenOf(p.group));
	const made = [...ctx.addressOf];
	const loose = made.filter(([adr]) => adr.group === null);
	const byGroup = new Map<string | null, Address>();
	const [only, ...others] = loose.length > 0 ? loose : made;
	if (only !== undefined && others.length === 0) byGroup.set(null, only[1]);
	for (const [adr, address] of made) {
		const key = keyOf(adr);
		if (key !== null && !byGroup.has(key)) byGroup.set(key, address);
	}
	const ownByGroup = new Map<string | null, Address>();
	for (const { source, member, value } of ctx.locations) {
		const params = new ParamReader(source);
		const contexts = readAddressContexts(params);
		const pref = readPref(params);
		const accepts = (address: Address | undefined): address is Address =>
			address !== undefined &&
			// Not said yet, or said the same: a GEO or TZ parameter left unread says another.
			(address[member] ?? value) === value &&
			!Object.hasOwn(address.vCardParams ?? {}, source.name.toLowerCase()) &&
			// One more member of the Address, when it already says all the rest of the line.
			params.rest.size === 0 &&
			(pref === undefined || pref === address.pref) &&
			Object.keys(contexts ?? {}).every((key) => Object.hasOwn(address.contexts ?? {}, key));
		const key = keyOf(source);
		const target = [byGroup.get(key), ownByGroup.get(key)].find(accepts);
		if (target !== undefined) {
			target[member] = value;
			continue;
		}
		const created: Address = { [member]: value, ...defined({ contexts, pref }) };
		ctx.file("addresses", created, params);
		if (!ownByGroup.has(key)) ownByGroup.set(key, created);
	}
}

export const ADDRESS_HANDLERS: readonly (readonly [string, Handler])[] = [
	["ADR", address],
	["GEO", location("coordinates", (p) => geoUri(stringOf(p, "uri") ?? ""))],
	["TZ", location("timeZone", zoneOf)],
];
