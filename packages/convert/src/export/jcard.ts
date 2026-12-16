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
import { isEmptyValue } from "../values.js";
import type { Emitter } from "./context.js";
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

/**
 * Writes `vCardProps` back, where the canonical order puts the `X-` properties. A property
 * whose emitter is `pending` waits with it: read without the one the Card took, it takes its place.
 */
export function keptProperties(version: VCardVersion, pending: ReadonlySet<string>): Emitter {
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
				if (pending.has(kept.name)) {
					ctx.noPlace(`The vCardProps entry ${kept.name}`, path);
					continue;
				}
				// The empty FN of a phone, which the import kept: the profile has written it again.
				if (isEmptyValue(kept) && ctx.tookEmpty(kept.name)) continue;
				if (version === "3.0" && kept.params.has("ALTID")) {
					// 3.0 has no ALTID: a phone would show the other language as one more value.
					const message = `The vCardProps entry ${excerpt(kept.name)} is not written: it is one of an ALTID set, which vCard 3.0 has not`;
					ctx.report("info", "not-exported", message, path);
					continue;
				}
				if (!readsBack(kept, version)) {
					// No file gives such an entry: a Card written by hand, or by another tool.
					const message = `${excerpt(kept.name)} is written as held, in a shape or a type its reader takes for another: it reads back otherwise`;
					ctx.report("info", "export-altered", message, path);
				}
				ctx.add("X", path, kept);
			}
		},
	};
}
