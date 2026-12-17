// N, the components of the name of the Card: RFC 9555 2.5.5. FN gives its `full` (card-values.ts).

import type { Name, NameComponent, NameComponentKind } from "@vcards-io/jscontact";
import type { VProperty } from "@vcards-io/vcard";
import type { Handler } from "./context.js";
import { defined, sortKeys } from "./params.js";
import {
	type Components,
	componentsFrom,
	isPronunciationOf,
	paramsOf,
	position,
	pronunciationOf,
	type Shape,
	type Slot,
	slotsOf,
} from "./phonetics.js";

/** The kind of each component of N, in the order of RFC 9554 2.2. */
export const NAME_KINDS = [
	"surname",
	"given",
	"given2",
	"title",
	"credential",
	"surname2",
	"generation",
] as const satisfies readonly NameComponentKind[];

/**
 * RFC 9554 2.2: a secondary surname is written among the family names too, and a generation
 * among the suffixes, for the readers that know five components. It is read where it is said best.
 */
export const REPEATED_IN: ReadonlyMap<number, number> = new Map([
	[0, 5],
	[4, 6],
]);

function readName(values: Components): Slot<NameComponentKind>[] {
	const slots: Slot<NameComponentKind>[] = [];
	for (const [i, items] of values.entries()) {
		const kind = NAME_KINDS[i];
		const repeated = new Set(values[REPEATED_IN.get(i) ?? -1]);
		for (const [j, value] of items.entries()) {
			if (kind === undefined || value === "" || repeated.has(value)) continue;
			slots.push({ kind, value, at: position(i, j) });
		}
	}
	return slots;
}

const NAME: Shape<NameComponentKind> = { count: NAME_KINDS.length, read: readName };

function holdsName(p: VProperty): boolean {
	// A pronunciation is the name of nobody: it is read with the N it is of, or not at all.
	if (p.params.has("PHONETIC")) return false;
	return (slotsOf(p, NAME)?.length ?? 0) > 0;
}

/** A Card has one name: the first N that holds one. */
function pickName(candidates: VProperty[]): VProperty | undefined {
	return candidates.find(holdsName);
}

/** `sortAs` from the items of SORT-AS, each the key of the kind its position has in N. */
function sortAsOf(
	values: readonly string[],
	components: readonly NameComponent[],
): Name["sortAs"] | undefined {
	const kinds = new Set(components.map((component) => component.kind));
	const sortAs: NonNullable<Name["sortAs"]> = {};
	for (const [i, key] of sortKeys(values).entries()) {
		if (key === "") continue;
		const kind = NAME_KINDS[i];
		// Taken only when each key has a component of its kind: a key of nothing would be lost.
		if (kind === undefined || !kinds.has(kind)) return undefined;
		sortAs[kind] = key;
	}
	return Object.keys(sortAs).length > 0 ? sortAs : undefined;
}

const name: Handler = (p, ctx) => {
	const picked = ctx.pick("N", pickName);
	if (picked === undefined) return false;
	if (p !== picked) return isPronunciationOf(picked, p, NAME, ctx);
	const pronunciation = pronunciationOf(p, NAME, ctx);
	const components: NameComponent[] = componentsFrom(slotsOf(p, NAME) ?? [], pronunciation);
	const params = paramsOf(p, pronunciation, ctx);
	const sortAs = params.takeList("SORT-AS", (keys) => sortAsOf(keys, components));
	// FN may have made the Name already: `isOrdered` stays unset, JSCOMPS not being read.
	ctx.card.name ??= {};
	Object.assign(
		ctx.card.name,
		defined({
			components,
			sortAs,
			phoneticSystem: pronunciation?.phoneticSystem,
			phoneticScript: pronunciation?.phoneticScript,
		}),
	);
	ctx.attach(ctx.card.name, params);
	return true;
};

export const NAME_HANDLERS: readonly (readonly [string, Handler])[] = [["N", name]];
