// N, the components of the name of the Card: RFC 9555 2.5.5. FN gives its `full` (card-values.ts).
// And the X-PHONETIC lines of the phones, which say how some of the components are pronounced.

import type { Name, NameComponent, NameComponentKind } from "@vcards-io/jscontact";
import type { VProperty } from "@vcards-io/vcard";
import type { ConvertContext, Handler } from "./context.js";
import { defined, loseParams, ParamReader, sortKeys } from "./params.js";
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
import { stringOf } from "./values.js";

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

/** The lines both phones say a pronunciation in, and the kind of the component each is of. */
export const PHONETIC_LINES: ReadonlyMap<string, NameComponentKind> = new Map([
	["X-PHONETIC-FIRST-NAME", "given"],
	["X-PHONETIC-MIDDLE-NAME", "given2"],
	["X-PHONETIC-LAST-NAME", "surname"],
]);

// ISO 15924 codes, Japanese first. The extended property: the long vowel mark of a kana name
// is of script Common. A code the engine does not know throws here, and none is from the input.
const SCRIPTS = [
	"Kana",
	"Hira",
	"Hang",
	"Bopo",
	"Latn",
	"Cyrl",
	"Grek",
	"Arab",
	"Hebr",
	"Deva",
	"Thai",
	"Hani",
].map((code) => [code, new RegExp(`^[\\p{Script_Extensions=${code}}\\P{L}]*$`, "u")] as const);

/** The one script every letter of a text is of; undefined for none of the list and for no letter. */
export function scriptOf(text: string): string | undefined {
	if (!/\p{L}/u.test(text)) return undefined;
	return SCRIPTS.find(([, holds]) => holds.test(text))?.[0];
}

/** What the X-PHONETIC lines of a card say of its name: read together, or not at all. */
export interface PhoneticNames {
	readonly lines: ReadonlySet<VProperty>;
	readonly spoken: ReadonlyMap<string, string>;
	readonly script: string;
}

const saidOf = (candidates: VProperty[]) =>
	candidates.filter((p) => stringOf(p, "text") !== undefined);
const firstSaid = (candidates: VProperty[]) => saidOf(candidates)[0];
const soleSaid = (candidates: VProperty[]) => {
	const [only, ...others] = saidOf(candidates);
	return others.length === 0 ? only : undefined;
};

/**
 * Each line is the pronunciation of the one component of its kind in the name the Card takes.
 * Undefined when one has no such component or several, or says nothing sure of its script.
 */
function readPhoneticNames(ctx: ConvertContext): PhoneticNames | undefined {
	const base = ctx.pick("N", pickName);
	// A name that says its pronunciation the way of RFC 9554 keeps that one.
	if (base === undefined || pronunciationOf(base, NAME, ctx) !== undefined) return undefined;
	const kinds = (slotsOf(base, NAME) ?? []).map((slot) => slot.kind);
	const lines = new Set<VProperty>();
	const spoken = new Map<string, string>();
	for (const [property, kind] of PHONETIC_LINES) {
		const line = ctx.pick(property, soleSaid);
		if (line === undefined) {
			// Two lines of one name: which one is meant is a guess.
			if (ctx.pick(property, firstSaid) !== undefined) return undefined;
			continue;
		}
		if (kinds.filter((held) => held === kind).length !== 1) return undefined;
		lines.add(line);
		spoken.set(kind, stringOf(line, "text") ?? "");
	}
	const script = scriptOf([...spoken.values()].join(" "));
	return script === undefined ? undefined : { lines, spoken, script };
}

const phoneticName: Handler = (p, ctx) => {
	if (ctx.phoneticNames === undefined) ctx.phoneticNames = readPhoneticNames(ctx) ?? null;
	if (ctx.phoneticNames?.lines.has(p) !== true) return false;
	loseParams(new ParamReader(p), ctx);
	return true;
};

/** Once every property is read: the pronunciations join the components N made. */
export function joinPhoneticNames(ctx: ConvertContext): void {
	const { name } = ctx.card;
	if (ctx.phoneticNames == null || name?.components === undefined) return;
	for (const component of name.components) {
		const phonetic = ctx.phoneticNames.spoken.get(component.kind);
		if (phonetic !== undefined) component.phonetic = phonetic;
	}
	name.phoneticScript = ctx.phoneticNames.script;
}

export const NAME_HANDLERS: readonly (readonly [string, Handler])[] = [
	["N", name],
	...[...PHONETIC_LINES.keys()].map((property): [string, Handler] => [property, phoneticName]),
];
