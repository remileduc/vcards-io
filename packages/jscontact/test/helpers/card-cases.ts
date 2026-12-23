import * as fc from "fast-check";
import { expect } from "vitest";
import { renameIds } from "../../src/ids.js";
import { type Card, type Change, jsonEqual, jsonPointer, validateCard } from "../../src/index.js";
import { memberPaths } from "./arbitraries.js";
import { COLLECTIONS, fixtureCards, mapOf, pointer } from "./id-cases.js";

/** A Card of the properties given, for the tests that write theirs by hand. */
export const card = (properties: Partial<Card> = {}): Card => ({
	"@type": "Card",
	version: "2.0",
	...properties,
});

/** An Id map of the values, each under the Id of its place: `tel1`, `tel2`... */
export const numbered = <T>(prefix: string, values: readonly T[]): Record<string, T> =>
	Object.fromEntries(values.map((value, at) => [`${prefix}${at + 1}`, value]));

/** Each change as one line, where the values do not matter. */
export const told = (changes: Change[]): string[] => changes.map(({ op, path }) => `${op} ${path}`);

export function frozen<T>(value: T): T {
	if (typeof value === "object" && value !== null) Object.values(value).forEach(frozen);
	return Object.freeze(value);
}

/** Every object and array a value holds, itself included. */
export function containers(value: unknown): object[] {
	if (typeof value !== "object" || value === null) return [];
	return [value, ...Object.values(value).flatMap(containers)];
}

const idsOf = (card: Card): string[][] =>
	COLLECTIONS.map((collection) => Object.keys(mapOf(card, collection) ?? {}));

/**
 * A copy of the Card written another way: each Id map listed as `orders` says, each entry under
 * the Id `names` gives it, collection by collection.
 */
function rewritten(card: Card, orders: string[][], names: string[][]): Card {
	const copy = structuredClone(card);
	for (const [index, collection] of COLLECTIONS.entries()) {
		const map = mapOf(copy, collection);
		const ids = Object.keys(map ?? {});
		if (map === undefined) continue;
		const entries = (orders[index] ?? []).map((id) => [id, map[id]] as const);
		for (const id of ids) delete map[id];
		for (const [id, entry] of entries) map[id] = entry;
		const renamed = new Map(ids.map((id, at) => [id, names[index]?.[at] ?? id]));
		expect(renameIds(copy, collection, renamed)).toBe(true);
	}
	return copy;
}

/** The copy that changes the most: maps listed backwards, each entry with the Id of the next. */
export function rotated(card: Card): Card {
	const ids = idsOf(card);
	return rewritten(
		card,
		ids.map((map) => map.toReversed()),
		ids.map((map) => [...map.slice(1), ...map.slice(0, 1)]),
	);
}

/** Any such copy: the Ids of a map dealt again among its entries, some replaced by new ones. */
export function anyRewriting(card: Card): fc.Arbitrary<Card> {
	const plans = idsOf(card).map((ids) => {
		const dealt = fc.shuffledSubarray(ids, { minLength: ids.length });
		const isNew = fc.array(fc.boolean(), { minLength: ids.length, maxLength: ids.length });
		return fc.record({
			order: dealt,
			names: fc
				.tuple(dealt, isNew)
				.map(([own, flags]) => own.map((id, at) => (flags[at] ? `new-${at}` : id))),
		});
	});
	return fc.tuple(...plans).map((maps) =>
		rewritten(
			card,
			maps.map(({ order }) => order),
			maps.map(({ names }) => names),
		),
	);
}

/** Two entries of one map that nothing tells apart: which one a patch is about is not known. */
export function hasTwins(card: Card): boolean {
	return COLLECTIONS.some((collection) => {
		const entries = Object.values(mapOf(card, collection) ?? {});
		return entries.some((entry, at) => entries.slice(0, at).some((o) => jsonEqual(o, entry)));
	});
}

// An `@type` the schema implies may go without a change, and no Card has another version.
const editable = (card: Card): string[][] =>
	memberPaths(card).filter((tokens) => tokens.at(-1) !== "@type" && tokens[0] !== "version");

/** The member replaced by another value of its type; false for what has no other. */
function replace(card: Card, path: string): boolean {
	const value = jsonPointer.get(card, path);
	if (typeof value === "string") return jsonPointer.set(card, path, `${value}~`);
	if (typeof value === "number") return jsonPointer.set(card, path, value + 1);
	return typeof value === "boolean" && jsonPointer.set(card, path, !value);
}

/** A copy with the member replaced or removed; undefined when that is no change or no valid Card. */
function edit(card: Card, path: string, isRemoval: boolean): Card | undefined {
	const edited = structuredClone(card);
	const removed = jsonPointer.get(edited, path);
	const isDone = isRemoval ? jsonPointer.remove(edited, path) : replace(edited, path);
	// An empty map or object is the same as none: taking one out is no change. Nor is taking
	// out the kind of a Title that only says its default.
	const isDefault = removed === "title" && /^\/titles\/[^/]+\/kind$/.test(path);
	const isNothing = isRemoval && (jsonEqual(removed, {}) || isDefault);
	return isDone && !isNothing && validateCard(edited).card !== null ? edited : undefined;
}

/** Copies of the Card with one member replaced or removed: each valid, none the same Card. */
export function anyEdit(card: Card): fc.Arbitrary<{ edited: Card; path: string }> {
	return fc
		.record({ path: fc.constantFrom(...editable(card)).map(pointer), isRemoval: fc.boolean() })
		.map(({ path, isRemoval }) => ({ edited: edit(card, path, isRemoval), path }))
		.filter((each): each is { edited: Card; path: string } => each.edited !== undefined);
}

// A Card without one edit is left out: `anyEdit` would draw for it without end.
export const isEditable = (card: Card): boolean =>
	editable(card).some((tokens) =>
		[true, false].some((isRemoval) => edit(card, pointer(tokens), isRemoval) !== undefined),
	);

/** A fixture Card and a copy with one member replaced or removed, written another way. */
export const editedCase = fc
	.constantFrom(...fixtureCards.filter(isEditable))
	.chain((card) => anyEdit(card).map(({ edited, path }) => ({ card, edited, path })))
	.chain(({ card, edited, path }) => anyRewriting(edited).map((copy) => ({ card, copy, path })));

const NAMES = ["a", "b", "1", "tel1", "org1", "constructor", "toString", "valueOf", "length"];
const name = fc.constantFrom(...NAMES);
const map = <T>(entry: fc.Arbitrary<T>) => fc.dictionary(name, entry, { maxKeys: 4 });
const phone = fc.record(
	{ number: fc.constantFrom("1", "2", "x"), label: fc.constantFrom("l", "m") },
	{ requiredKeys: ["number"] },
);
// A name of "" has no identity.
const organization = fc.record({ name: fc.constantFrom("ACME", "Other", "") });
const title = fc.record(
	{ name: fc.constantFrom("Boss", "Writer"), organizationId: name },
	{ requiredKeys: ["name"] },
);
const pronouns = fc.record({ pronouns: fc.constantFrom("they", "xe") });
const maps = ["phones", "organizations", "titles", "speakToAs/pronouns"];
const patchKey = fc.oneof(
	fc.constantFrom(...maps, "speakToAs"),
	fc
		.tuple(fc.constantFrom(...maps), fc.oneof(name, fc.constant("__proto__")))
		.map((tokens) => tokens.join("/")),
	name.map((id) => `titles/${id}/organizationId`),
	fc.tuple(name, name).map(([id, last]) => `phones/${id}/${last}`),
);
const patchValue = fc.oneof(
	map(phone),
	map(title),
	phone,
	title,
	name,
	fc.record({ pronouns: map(pronouns) }),
	fc.constant(null),
);
/** A small valid Card whose Ids, patches and Titles meet: the same few names everywhere. */
export const hostileCard: fc.Arbitrary<Card> = fc
	.record(
		{
			phones: map(phone),
			organizations: map(organization),
			titles: map(title),
			speakToAs: fc.record({ pronouns: map(pronouns) }),
			keywords: fc.dictionary(name, fc.constant(true), { maxKeys: 3 }),
			localizations: fc.dictionary(
				fc.constantFrom("fr", "ja"),
				fc.dictionary(patchKey, patchValue, { maxKeys: 5 }),
			),
		},
		{ requiredKeys: [] },
	)
	// JSON.parse makes plain objects, where fast-check may make some without a prototype.
	.map((properties) =>
		JSON.parse(JSON.stringify({ "@type": "Card", version: "2.0", ...properties })),
	);
