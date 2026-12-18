// What N and ADR share on the way back: components placed by kind in a structured value, and
// the second property of an ALTID set that says how they are pronounced (`phonetics.ts`).

import { isListed, jsonPointer, PHONETIC_SYSTEMS } from "@vcards-io/jscontact";
import { excerpt, type VParams, type VValue } from "@vcards-io/vcard";
import { MAX_KEY_LENGTH } from "../keys.js";
import type { Source } from "./source.js";

/** A component of a Name or of an Address. */
interface Component {
	kind: string;
	value: string;
	phonetic?: string;
}

/** Where the components of a property go: which one holds each kind, in what order they are read. */
export interface Layout {
	readonly count: number;
	readonly indexOf: ReadonlyMap<string, number>;
	/** The components in the order the import reads them: the order its components come back in. */
	readonly readOrder: readonly number[];
}

/** The components of an object as a structured value holds them. */
export interface Placed {
	/** The values, a list per component of the property. */
	values: string[][];
	/** The pronunciation of each value, at its place; `""` for none. */
	spoken: string[][];
	hasPhonetic: boolean;
	/** How many components have no place: a separator, a kind vCard has not, an empty value. */
	unplaced: number;
	/** Whether the import gives the components back in another order than the Card has them. */
	isReordered: boolean;
}

export function place(components: readonly Component[], layout: Layout): Placed {
	const values: string[][] = Array.from({ length: layout.count }, () => []);
	const spoken: string[][] = Array.from({ length: layout.count }, () => []);
	const rankOf = new Map(layout.readOrder.map((index, rank) => [index, rank]));
	const placed: Placed = { values, spoken, hasPhonetic: false, unplaced: 0, isReordered: false };
	let lastRank = -1;
	for (const { kind, value, phonetic = "" } of components) {
		const index = layout.indexOf.get(kind);
		if (index === undefined || value === "") {
			placed.unplaced++;
			continue;
		}
		values[index]?.push(value);
		spoken[index]?.push(phonetic);
		if (phonetic !== "") placed.hasPhonetic = true;
		const rank = rankOf.get(index) ?? -1;
		if (rank < lastRank) placed.isReordered = true;
		lastRank = rank;
	}
	return placed;
}

/**
 * Whether a value of one component is also one of another, where the import reads the first
 * as the second said again and skips it. A text over the length of a key is not compared.
 */
export function saysAgain(values: readonly string[], others: readonly string[]): boolean {
	const short = new Set(others.filter((value) => value.length <= MAX_KEY_LENGTH));
	return values.some((value) => value.length <= MAX_KEY_LENGTH && short.has(value));
}

export function structured(components: readonly (readonly string[])[]): VValue {
	return { kind: "structured", components: components.map((items) => [...items]) };
}

/**
 * The parameters of the property that says the pronunciation, or why it cannot be written.
 * Takes `phoneticSystem` and `phoneticScript`: what the property cannot say of them is said.
 */
export function pronunciationParams(
	source: Source<{ phoneticSystem?: string; phoneticScript?: string }>,
	hasPhonetic: boolean,
): VParams | undefined {
	const system = source.take("phoneticSystem");
	const script = source.text("phoneticScript");
	const isKnown = isListed(PHONETIC_SYSTEMS, system);
	const params: VParams = new Map();
	// `script` is the word of RFC 9554 for a pronunciation of no system it lists.
	if (isKnown) params.set("PHONETIC", [system]);
	else if (script !== undefined) params.set("PHONETIC", ["script"]);
	if (script !== undefined) params.set("SCRIPT", [script]);
	const isSaid = hasPhonetic && params.size > 0;
	if (system !== undefined && !(isKnown && isSaid)) {
		source.ctx.noPlace("The phonetic system", source.at("phoneticSystem"));
	}
	if (script !== undefined && !isSaid) {
		source.ctx.noPlace("The phonetic script", source.at("phoneticScript"));
	}
	return isSaid ? params : undefined;
}

const COMPONENT_MEMBERS: ReadonlySet<string> = new Set(["@type", "kind", "value", "phonetic"]);

/** Says what a component holds besides its kind, its value and its pronunciation: no place. */
export function sweepComponents(
	source: Source<{ components?: readonly object[] }>,
	components: readonly object[],
): void {
	for (const [index, component] of components.entries()) {
		for (const [member, value] of Object.entries(component)) {
			const isEmpty = member === "vCardParams" && Object.keys(value ?? {}).length === 0;
			if (COMPONENT_MEMBERS.has(member) || isEmpty) continue;
			const path = `${source.at("components")}/${index}/${jsonPointer.escape(member)}`;
			source.ctx.noPlace(excerpt(member), path);
		}
	}
}

/** Takes the components of a Name or of an Address, places them, and says what has no place. */
export function placeComponents(
	source: Source<{ components?: readonly Component[]; isOrdered?: boolean }>,
	layout: Layout,
): Placed {
	const { ctx } = source;
	const components = source.take("components") ?? [];
	const path = source.at("components");
	const placed = place(components, layout);
	sweepComponents(source, components);
	if (placed.unplaced > 0) {
		const message = `${placed.unplaced} of the components are not written: the property has no place for a separator, an empty value or a kind vCard has not`;
		ctx.report("info", "not-exported", message, path);
	}
	// Where no order is stated there is none to lose: the diff reads such a list as a set.
	if (placed.isReordered && source.object.isOrdered === true) {
		const message =
			"The components read back in the order of the property, not in that of the Card";
		ctx.report("info", "export-altered", message, path);
	}
	return placed;
}

/**
 * Says that the pronunciation of a component has no place, for each one `isSaid` does not
 * hold: a phone has a line for three kinds of a name, and none for an address.
 */
export function sweepPhonetics(
	source: Source<{ components?: readonly Component[] }>,
	isSaid: (kind: string) => boolean = () => false,
): void {
	for (const [index, { kind, phonetic = "" }] of (source.object.components ?? []).entries()) {
		if (phonetic === "" || isSaid(kind)) continue;
		const path = `${source.at("components")}/${index}/phonetic`;
		source.ctx.noPlace(`The pronunciation of a component of kind ${excerpt(kind)}`, path);
	}
}

/** What the components of an object are written as, and what is said of them on the way. */
export interface Written {
	placed: Placed;
	/** The parameters of the property of the pronunciation, its ALTID first; undefined for none. */
	spoken: VParams | undefined;
}

/**
 * Places the components of a Name or of an Address and says what the property cannot hold of
 * them. With a pronunciation, the object takes a new ALTID that ties the two properties.
 */
export function writeComponents(
	source: Source<{
		components?: readonly Component[];
		isOrdered?: boolean;
		phoneticSystem?: string;
		phoneticScript?: string;
	}>,
	layout: Layout,
): Written {
	const { ctx } = source;
	const path = source.at("components");
	const placed = placeComponents(source, layout);
	const params = pronunciationParams(source, placed.hasPhonetic);
	if (placed.hasPhonetic && params === undefined) {
		const message =
			"The pronunciation of the components is not written: nothing says its system or its script";
		ctx.report("error", "not-exported", message, path);
	}
	if (params === undefined) return { placed, spoken: undefined };
	// Never the ALTID the object kept: what else of the Card has it would make the set no pair.
	const altId = ctx.newAltId();
	source.params.set("ALTID", altId);
	return { placed, spoken: new Map([["ALTID", [altId]], ...params]) };
}
