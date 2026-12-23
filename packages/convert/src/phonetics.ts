// What N and ADR share: a structured value read component by component, and the property of
// their ALTID set that says how to pronounce it (RFC 9554 4.6, RFC 9555 2.3.15).

import { isListed, PHONETIC_SYSTEMS, type PhoneticSystem } from "@vcards-io/jscontact";
import type { VProperty } from "@vcards-io/vcard";
import type { ConvertContext } from "./context.js";
import { defined, loseParams, nonEmpty, ParamReader, soleParam } from "./params.js";

export type Components = readonly (readonly string[])[];

/** A value of a structured property that is read: what it becomes and where it stood. */
export interface Slot<Kind extends string> {
	readonly kind: Kind;
	readonly value: string;
	/** `component/item`: a pronunciation is that of the value at the same position. */
	readonly at: string;
}

/** How a structured property is read: how many components it has, and which of their values. */
export interface Shape<Kind extends string> {
	readonly count: number;
	readonly read: (values: Components) => Slot<Kind>[];
}

/** Where a value stands in a structured value. */
export function position(component: number, item: number): string {
	return `${component}/${item}`;
}

export function holdsText(items: readonly string[]): boolean {
	return items.some((item) => item !== "");
}

/** The components a shape has, when the value is structured and holds nothing past them. */
export function componentsOf(p: VProperty, shape: Shape<string>): Components | undefined {
	if (p.value.kind !== "structured") return undefined;
	const { components } = p.value;
	if (components.slice(shape.count).some(holdsText)) return undefined;
	return components.slice(0, shape.count);
}

/** The values of a property that are read, in the order of the components they make. */
export function slotsOf<Kind extends string>(
	p: VProperty,
	shape: Shape<Kind>,
): Slot<Kind>[] | undefined {
	const values = componentsOf(p, shape);
	return values === undefined ? undefined : shape.read(values);
}

/** How the values of a property are pronounced, as its Name or its Address says it. */
export interface Pronunciation {
	readonly phoneticSystem?: PhoneticSystem;
	readonly phoneticScript?: string;
	/** The pronunciation of the value at each position. */
	readonly at: ReadonlyMap<string, string>;
}

/**
 * What the PHONETIC member of the ALTID set of `base` says of its values; undefined when there
 * is none, or one that cannot be read whole, which is then kept as it is.
 */
export function pronunciationOf(
	base: VProperty,
	shape: Shape<string>,
	ctx: ConvertContext,
): Pronunciation | undefined {
	const source = ctx.alternatives.pronunciationOf(base);
	const written = slotsOf(base, shape);
	const spoken = source === undefined ? undefined : slotsOf(source, shape);
	if (source === undefined || written === undefined || spoken === undefined) return undefined;
	const word = soleParam(source, "PHONETIC")?.toLowerCase();
	const phoneticSystem = isListed(PHONETIC_SYSTEMS, word) ? word : undefined;
	const phoneticScript = nonEmpty(soleParam(source, "SCRIPT") ?? "");
	// `script` names no system: SCRIPT must then say what the text is written in.
	if (phoneticSystem === undefined && (word !== "script" || phoneticScript === undefined)) {
		return undefined;
	}
	// The pronunciation of a value that is not read: merged, it would be lost in silence.
	const places = new Set(written.map((slot) => slot.at));
	if (spoken.length === 0 || !spoken.every((slot) => places.has(slot.at))) return undefined;
	const at = new Map(spoken.map((slot) => [slot.at, slot.value]));
	return { at, ...defined({ phoneticSystem, phoneticScript }) };
}

/**
 * The parameters of a base. Its ALTID is read when its set is the base and the pronunciation
 * read with it: the Card says the tie itself, as a link says the group of a title.
 */
export function paramsOf(
	base: VProperty,
	pronunciation: Pronunciation | undefined,
	ctx: ConvertContext,
): ParamReader {
	const params = new ParamReader(base);
	if (pronunciation !== undefined && ctx.alternatives.isPair(base))
		params.take("ALTID", nonEmpty);
	return params;
}

/** The components the values read make, each with its pronunciation when one is said. */
export function componentsFrom<Kind extends string>(
	slots: readonly Slot<Kind>[],
	pronunciation: Pronunciation | undefined,
): { kind: Kind; value: string; phonetic?: string }[] {
	return slots.map(({ kind, value, at }) => ({
		kind,
		value,
		...defined({ phonetic: pronunciation?.at.get(at) }),
	}));
}

/**
 * Whether `p` is read with `base`, as the pronunciation of it. What it says besides has no
 * place in the Card and is reported lost.
 */
export function isPronunciationOf(
	base: VProperty,
	p: VProperty,
	shape: Shape<string>,
	ctx: ConvertContext,
): boolean {
	// Asked first: reading the two values is not to be paid for every property of the name.
	if (ctx.alternatives.pronunciationOf(base) !== p) return false;
	if (pronunciationOf(base, shape, ctx) === undefined) return false;
	const params = new ParamReader(p);
	// What was read of it, and its ALTID, which is that of the base: the rest is lost.
	for (const name of ["ALTID", "PHONETIC", "SCRIPT"]) params.take(name, nonEmpty);
	loseParams(params, ctx);
	return true;
}
