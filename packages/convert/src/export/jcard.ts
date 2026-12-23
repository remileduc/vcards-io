// A `vCardProps` entry back to a property: `jcard.ts` read the other way.

import type { JCardProp, JCardValue } from "@vcards-io/jscontact";
import {
	excerpt,
	nearestValueKind,
	parseDateAndOrTime,
	parseTimestamp,
	parseUtcOffset,
	TEXT_FAMILY,
	type VCardVersion,
	type VProperty,
	type VValue,
} from "@vcards-io/vcard";
import { MAX_KEY_LENGTH } from "../keys.js";
import { PHONETIC_LINES } from "../names.js";
import { isNoName, vcardToJSContact } from "../to-jscontact.js";
import type { Emitter, ExportContext, Place } from "./context.js";
import { fromJCardParams } from "./params.js";

/**
 * The property a jCard entry holds, undefined when its values are not those of its type. The
 * name and the parameters are as held: the writer leaves out a property no line can hold.
 */
export function fromJCardProp([name, jCardParams, type, ...values]: JCardProp):
	| VProperty
	| undefined {
	const value = type === "text" ? textValue(values) : singleValue(type, values);
	if (value === undefined) return undefined;
	const { group, params } = fromJCardParams(jCardParams);
	// The writer derives VALUE from a typed value, and copies the one of a text it writes raw.
	params.delete("VALUE");
	if (value.kind === "unknown" && type !== "unknown") params.set("VALUE", [type]);
	return { group, name: name.toUpperCase(), params, value };
}

/** RFC 7095 3.3: a list is several values, a structured value one array of texts and lists. */
function textValue(values: readonly JCardValue[]): VValue | undefined {
	const [only, ...others] = values;
	if (others.length === 0 && Array.isArray(only)) {
		const components = only.map((component) =>
			typeof component === "string" ? [component] : component,
		);
		return components.every(isTextList) ? { kind: "structured", components } : undefined;
	}
	if (!isTextList(values)) return undefined;
	const [text] = values;
	if (others.length === 0 && text !== undefined) return { kind: "text", value: text };
	return { kind: "text-list", values: [...values] };
}

function isTextList(values: unknown): values is string[] {
	return Array.isArray(values) && values.every((value) => typeof value === "string");
}

/** A value of any type but text: the model has lists of texts only. */
function singleValue(type: string, [only, ...others]: readonly JCardValue[]): VValue | undefined {
	if (others.length > 0) return undefined;
	if (typeof only === "number") {
		return type === "integer" || type === "float" ? { kind: type, value: only } : undefined;
	}
	if (typeof only === "boolean") {
		return type === "boolean" ? { kind: type, value: only } : undefined;
	}
	if (typeof only !== "string") return undefined;
	switch (type) {
		case "uri":
		case "language-tag":
			return { kind: type, value: only };
		case "date-and-or-time": {
			const value = parseDateAndOrTime(only);
			if (value !== null) return { kind: type, value, raw: only };
			break;
		}
		case "timestamp": {
			const value = parseTimestamp(only);
			if (value !== null) return { kind: type, value, raw: only };
			break;
		}
		case "utc-offset": {
			const value = parseUtcOffset(only);
			if (value !== null) return { kind: type, value };
			break;
		}
	}
	// What the reader could not type, under the type its VALUE stated: written byte for byte.
	return { kind: "unknown", raw: only };
}

/**
 * Whether a reader of `version` gives a value back in the shape the Card holds. A text, a list
 * and a structured value are one type to VALUE: the registry alone tells them apart.
 */
function readsBack({ name, value }: VProperty, version: VCardVersion): boolean {
	const known = nearestValueKind(name, version);
	// 3.0 has no word for a timestamp: `date-time` is one only where the registry says so.
	if (value.kind === "timestamp") return version === "4.0" || known === "timestamp";
	if (!TEXT_FAMILY.has(value.kind)) return true;
	const read = known !== undefined && TEXT_FAMILY.has(known) ? known : "text";
	// A list of one value and a text are the same line, and the same entry read again.
	return value.kind === read || (value.kind === "text" && read === "text-list");
}

const RELATED = "RELATED";
const PHOTO = "PHOTO";

/**
 * What AOSP makes of a kept line that the Card does not say: it takes the last FN and the last
 * N of a card, and reads a sort key as how the name is pronounced.
 */
const MISREAD_BY_A_PHONE: ReadonlyMap<string, string> = new Map([
	["FN", "the name of the contact"],
	["N", "the name of the contact"],
	["SORT-STRING", "the pronunciation of the name"],
]);

/** The properties that hold a picture, a sound or a key: a kept one goes last with them. */
const LAST: ReadonlyMap<string, Place> = new Map([
	["KEY", "KEY"],
	["LOGO", "LOGO"],
	["SOUND", "SOUND"],
	["PHOTO", "PHOTO"],
]);

/**
 * Whether the name of a kept entry is asked of a table: none holds one that long, and V8
 * pays for a long text it is asked for as for one it keeps.
 */
const isAsked = (name: string) => name.length <= MAX_KEY_LENGTH;

/** The properties the Card holds one value of: the first of a file is read, a later one kept. */
const SINGLE: ReadonlySet<string> = new Set([
	...["UID", "KIND", "PRODID", "CREATED", "REV", "LANGUAGE", "FN", "GRAMGENDER", "N"],
]);

/**
 * Whether the reader of `version` makes a typed value of any text under a property: a URI or
 * a text, where a date or a number is typed only when it reads as one.
 */
function typesAnyText(name: string, version: VCardVersion): boolean {
	const known = nearestValueKind(name, version);
	return known === "uri" || (known !== undefined && TEXT_FAMILY.has(known));
}

/**
 * The properties whose values the Card holds as one set, with no parameter of theirs: the
 * base of an ALTID set loses its ALTID, and the member kept beside it would be read alone.
 */
const SETS: ReadonlySet<string> = new Set(["CATEGORIES", "MEMBER"]);

/** The ALTID of a kept member of such a set; undefined for any other property. */
function setOf(kept: VProperty): string | undefined {
	const [altId, ...others] = kept.params.get("ALTID") ?? [];
	const isSet = isAsked(kept.name) && SETS.has(kept.name);
	return isSet && others.length === 0 ? altId : undefined;
}

/**
 * Whether the import would read a kept property as the Card's own value: one of `SINGLE` that
 * a handler takes, in a file where no property of its name is read before it.
 */
function isReadAsOwn(kept: VProperty, ctx: ExportContext): boolean {
	if (!isAsked(kept.name) || !SINGLE.has(kept.name) || ctx.holds(kept.name)) return false;
	const alone = vcardToJSContact({ version: "4.0", properties: [kept] });
	return alone.card.vCardProps === undefined;
}

/**
 * Writes `vCardProps` back, where the canonical order puts the `X-` properties. With
 * `photoParams`, a kept PHOTO of any other parameter is left out: iOS hides its card.
 */
export function keptProperties(version: "3.0" | "4.0", photoParams?: ReadonlySet<string>): Emitter {
	return {
		members: ["vCardProps"],
		emit(card, ctx) {
			for (const [index, entry] of (card.vCardProps ?? []).entries()) {
				const path = `/vCardProps/${index}`;
				const kept = fromJCardProp(entry);
				if (kept === undefined) {
					const message = `The vCardProps entry ${excerpt(entry[0])} is not written: its value is none of type ${excerpt(entry[2])} in jCard`;
					ctx.report("error", "not-exported", message, path);
					continue;
				}
				if (isNoName(kept)) {
					// No import keeps one: a Card written by hand.
					const message = `The vCardProps entry ${kept.name} is not written: an empty one names nobody, and the import reads none`;
					ctx.report("info", "not-exported", message, path);
					continue;
				}
				const isNamed = isAsked(kept.name);
				const misread =
					version === "3.0" && isNamed ? MISREAD_BY_A_PHONE.get(kept.name) : undefined;
				// A second line of a pronunciation the name says: the import would read neither.
				const isSaidTwice =
					isNamed && PHONETIC_LINES.has(kept.name) && ctx.holds(kept.name);
				if (misread !== undefined || (version === "3.0" && isSaidTwice)) {
					const why = misread ?? "the pronunciation of the name, which the Card says";
					const message = `The vCardProps entry ${kept.name} is not written: a phone would take it for ${why}`;
					ctx.report("info", "not-exported", message, path);
					continue;
				}
				if (version === "3.0" && kept.name === RELATED) {
					// A second relation to one name, which the Card keeps as its line: no row is made.
					const message =
						"The vCardProps entry RELATED is written as it came, and no phone reads a RELATED: the relation does not reach it";
					ctx.report("warning", "export-altered", message, path);
				}
				if (version === "3.0" && kept.params.has("ALTID")) {
					// 3.0 has no ALTID: a phone would show the other language as one more value.
					const message = `The vCardProps entry ${excerpt(kept.name)} is not written: it is one of an ALTID set, which vCard 3.0 has not`;
					ctx.report("info", "not-exported", message, path);
					continue;
				}
				// A text the reader of another version could not type, which this one would: as a
				// URI, a handler would read it. Said to be a text, it stays where it is.
				const isRetyped =
					kept.value.kind === "unknown" &&
					!kept.params.has("VALUE") &&
					typesAnyText(kept.name, version);
				if (isRetyped) kept.params.set("VALUE", ["text"]);
				const isUnknown = (name: string) => photoParams?.has(name) === false;
				if (kept.name === PHOTO && [...kept.params.keys()].some(isUnknown)) {
					const what = "A vCardProps entry PHOTO of a parameter the phone does not write";
					ctx.noPlace(what, path);
					continue;
				}
				if (isRetyped || !readsBack(kept, version)) {
					// No file gives such an entry: a Card written by hand, or by another tool.
					const message = `${excerpt(kept.name)} is written as held, in a shape or a type its reader takes for another: it reads back otherwise`;
					ctx.report("info", "export-altered", message, path);
				}
				if (isReadAsOwn(kept, ctx)) {
					// A Card edited to have none of its own, or written by hand: no import makes it.
					const message = `The vCardProps entry ${kept.name} reads back as a value of the Card, which has none of its own`;
					ctx.report("info", "export-altered", message, path);
				}
				// The property of the Card takes the ALTID back, and is the base of the set again.
				const altId = setOf(kept);
				if (altId !== undefined && !ctx.lendAltId(kept.name, altId)) {
					const message = `The vCardProps entry ${kept.name} reads back as a value of the Card: nothing of the Card stands first in its ALTID set`;
					ctx.report("info", "export-altered", message, path);
				}
				// A line the writer leaves out ties nothing: asked of the few that are in a group.
				const tie = kept.group !== null && ctx.isRefused(kept) ? "none" : "member";
				// After those of the Card, so that the first of an ALTID set is still the first.
				ctx.add((isNamed ? LAST.get(kept.name) : undefined) ?? "X", path, kept, tie);
			}
		},
	};
}
