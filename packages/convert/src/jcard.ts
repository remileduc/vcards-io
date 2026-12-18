// The jCard form (RFC 7095) of a property that has no JSContact mapping: what `vCardProps` holds.

import type { JCardProp, JCardValue, VCardParams } from "@vcards-io/jscontact";
import {
	buildDataUri,
	type DateAndOrTime,
	excerpt,
	formatDateAndOrTime,
	formatTimestamp,
	formatUtcOffset,
	type VProperty,
} from "@vcards-io/vcard";
import type { ConvertContext } from "./context.js";
import { isUnsafeKey, MAX_KEY_LENGTH } from "./keys.js";

const EXTENDED = { extended: true };

/** The parameter jCard keeps the group of a property under (RFC 7095 3.3.1.2). */
export const GROUP = "group";

/** Keeps a property whole in `vCardProps`: nothing a file holds is lost for want of a mapping. */
export function keepInVCardProps(p: VProperty, ctx: ConvertContext): void {
	const kept = toJCardProp(p, ctx);
	ctx.card.vCardProps ??= [];
	ctx.card.vCardProps.push(kept);
	ctx.links.addKept(p, kept);
}

/** Throws a RangeError for a date or an offset out of its range, which the parser never makes. */
function toJCardProp(p: VProperty, ctx: ConvertContext): JCardProp {
	const params = toJCardParams(p.params, p, ctx);
	if (p.group !== null) params[GROUP] = p.group;
	const [type, value, ...values] = typedValues(p);
	return [p.name.toLowerCase(), params, type, value, ...values];
}

/**
 * Parameters of a property as jCard writes them: lowercase names, a list only for several
 * values. VALUE is left out, the type of the jCard property says it.
 */
export function toJCardParams(
	source: ReadonlyMap<string, readonly string[]>,
	p: VProperty,
	ctx: ConvertContext,
): VCardParams {
	const params: VCardParams = {};
	for (const [name, values] of source) {
		const key = name.toLowerCase();
		if (key === "value") continue;
		const refusal = refused(key);
		if (refusal !== undefined) {
			const message = `Parameter ${excerpt(name)} dropped with its value ${excerpt(values.join(","))}: ${refusal}`;
			ctx.warn("parameter-dropped", message, p);
			continue;
		}
		const [only, ...others] = values;
		params[key] = only !== undefined && others.length === 0 ? only : [...values];
	}
	return params;
}

/** Whether `vCardParams` can hold a parameter of that name: one it cannot is dropped, and said. */
export function isKeptParam(name: string): boolean {
	return refused(name.toLowerCase()) === undefined;
}

/** Why a parameter cannot be kept under its name; undefined when it can. */
function refused(key: string): string | undefined {
	// Kept, it would be read back as the group of the property.
	if (key === GROUP) return "jCard keeps the group of the property under that name";
	if (!isUnsafeKey(key)) return undefined;
	return `a Card keeps no key named __proto__ or longer than ${MAX_KEY_LENGTH} characters in a path`;
}

function typedValues(p: VProperty): [type: string, value: JCardValue, ...values: JCardValue[]] {
	const { value } = p;
	switch (value.kind) {
		case "text":
		case "uri":
		case "language-tag":
		case "integer":
		case "float":
		case "boolean":
			return [value.kind, value.value];
		case "text-list": {
			const [first = "", ...others] = value.values;
			return ["text", first, ...others];
		}
		case "structured":
			return ["text", value.components.map(component)];
		case "date-and-or-time":
			return [value.kind, dateText(value.value)];
		case "timestamp":
			return [value.kind, formatTimestamp(value.value, EXTENDED)];
		case "utc-offset":
			return [value.kind, formatUtcOffset(value.value, EXTENDED)];
		case "binary":
			// 4.0 has no inline binary: the form the normaliser gives one, for a card that skipped it.
			return ["uri", buildDataUri(value.data, value.mediaType)];
		case "unknown": {
			// Unprocessed text, escapes kept: typing it as text would escape it twice on the way back.
			const stated = p.params.get("VALUE")?.[0]?.toLowerCase();
			return [stated === undefined || stated === "text" ? "unknown" : stated, value.raw];
		}
	}
}

/** A component of a structured value: its text, a list when it has several, `""` when empty. */
function component(values: readonly string[]): JCardValue {
	const [only = "", ...others] = values;
	return others.length === 0 ? only : [...values];
}

/** Extended ISO form; a time alone takes the `T` RFC 7095 3.5.6 asks for. */
function dateText(value: DateAndOrTime): string {
	const text = formatDateAndOrTime(value, EXTENDED);
	const hasDate =
		value.year !== undefined || value.month !== undefined || value.day !== undefined;
	return hasDate || text.startsWith("T") ? text : `T${text}`;
}
