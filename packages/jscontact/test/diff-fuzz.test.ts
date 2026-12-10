import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { alignCards } from "../src/align.js";
import { renameIds } from "../src/ids.js";
import {
	type Card,
	type Change,
	diffCards,
	jsonEqual,
	jsonPointer,
	validateCard,
} from "../src/index.js";
import { assertHarmless, memberPaths } from "./helpers/arbitraries.js";
import {
	COLLECTIONS,
	fixtureCards,
	fixtureCase,
	mapOf,
	pathOf,
	pointer,
	TWO_ORGANIZATIONS,
} from "./helpers/id-cases.js";

/** Every change, `updated` included. */
const ALL = { ignore: [] };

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
function rotated(card: Card): Card {
	const ids = idsOf(card);
	return rewritten(
		card,
		ids.map((map) => map.toReversed()),
		ids.map((map) => [...map.slice(1), ...map.slice(0, 1)]),
	);
}

/** Any such copy: the Ids of a map dealt again among its entries, some replaced by new ones. */
function anyRewriting(card: Card): fc.Arbitrary<Card> {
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
function hasTwins(card: Card): boolean {
	return COLLECTIONS.some((collection) => {
		const entries = Object.values(mapOf(card, collection) ?? {});
		return entries.some((entry, at) => entries.slice(0, at).some((o) => jsonEqual(o, entry)));
	});
}

const counted = (changes: Change[], op: Change["op"]): number =>
	changes.filter((change) => change.op === op).length;

describe("a fixture Card against itself written another way", () => {
	test("the fixtures are there", () => {
		expect(fixtureCards.length).toBeGreaterThan(40);
	});

	test("no fixture Card differs from itself", () => {
		for (const card of fixtureCards) expect(diffCards(card, card, ALL)).toEqual([]);
	});

	test("nor from a copy with its maps listed backwards and every Id given to another entry", () => {
		for (const card of [...fixtureCards, TWO_ORGANIZATIONS]) {
			const copy = rotated(card);
			expect(diffCards(card, copy, ALL)).toEqual([]);
			expect(diffCards(copy, card, ALL)).toEqual([]);
		}
	});

	test("the copy does change the Ids: the fixtures have maps of several entries", () => {
		const moved = fixtureCards.filter((card) => !jsonEqual(card, rotated(card)));
		expect(moved.length).toBeGreaterThan(20);
	});

	test("nor from any such copy, the localization patches following their entries", () => {
		const cases = fixtureCase
			.filter(({ card }) => !hasTwins(card))
			.chain(({ card }) => anyRewriting(card).map((copy) => ({ card, copy })));
		fc.assert(
			fc.property(cases, ({ card, copy }) => {
				expect(diffCards(card, copy, ALL)).toEqual([]);
				expect(diffCards(copy, card, ALL)).toEqual([]);
			}),
			{ numRuns: 500 },
		);
	});
});

describe("a fixture Card against a copy with one edit", () => {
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

	const edits = fc
		.constantFrom(...fixtureCards.filter((card) => editable(card).length > 0))
		.chain((card) =>
			fc.record({
				card: fc.constant(card),
				path: fc.constantFrom(...editable(card)).map(pointer),
				isRemoval: fc.boolean(),
			}),
		)
		.map(({ card, path, isRemoval }) => {
			const edited = structuredClone(card);
			const removed = jsonPointer.get(edited, path);
			const isDone = isRemoval ? jsonPointer.remove(edited, path) : replace(edited, path);
			// An empty map or object is the same as none: taking one out is no change.
			const isNothing = isRemoval && jsonEqual(removed, {});
			return { card, edited, path, isEdit: isDone && !isNothing };
		})
		.filter(({ edited, isEdit }) => isEdit && validateCard(edited).card !== null)
		.chain(({ card, edited, path }) =>
			anyRewriting(edited).map((copy) => ({ card, copy, path })),
		);

	test("the edit is told, each change with the value of the Card it points into", () => {
		fc.assert(
			fc.property(edits, ({ card, copy }) => {
				const changes = diffCards(card, copy, ALL);
				expect(changes.length).toBeGreaterThan(0);
				const aligned = alignCards(card, copy);
				for (const { path, op, before, after } of changes) {
					if (op !== "add") expect(jsonPointer.get(card, path)).toBe(before);
					// What only B has is placed in the merged Card: for a vCardProps entry, after A's.
					const isPlaced = op === "add" && path.startsWith("/vCardProps/");
					if (op !== "remove" && !isPlaced) {
						expect(jsonPointer.get(aligned, path)).toEqual(after);
					}
				}
				expect(new Set(changes.map(({ path }) => path)).size).toBe(changes.length);
			}),
			{ numRuns: 1000 },
		);
	});

	test("read the other way, what was added is removed and what was replaced still is", () => {
		fc.assert(
			fc.property(edits, ({ card, copy }) => {
				const there = diffCards(card, copy, ALL);
				const back = diffCards(copy, card, ALL);
				expect(counted(back, "remove")).toBe(counted(there, "add"));
				expect(counted(back, "add")).toBe(counted(there, "remove"));
				expect(counted(back, "replace")).toBe(counted(there, "replace"));
			}),
			{ numRuns: 1000 },
		);
	});

	test("a string of an entry replaced or taken out is one change, or the entry removed and added", () => {
		// Not an organization: one that is another takes a new Id, which its Titles then say.
		const maps = COLLECTIONS.filter((collection) => collection !== "organizations").map(
			(collection) => `${pointer(pathOf(collection))}/`,
		);
		const scalar = edits.filter(({ card, path }) => {
			const map = maps.find((prefix) => path.startsWith(prefix));
			const isMember = map !== undefined && path.slice(map.length).split("/").length === 2;
			return isMember && typeof jsonPointer.get(card, path) === "string";
		});
		fc.assert(
			fc.property(scalar, ({ card, copy }) => {
				const changes = diffCards(card, copy, ALL);
				expect([1, 2]).toContain(changes.length);
				if (changes.length === 2) {
					expect(changes.map(({ op }) => op).sort()).toEqual(["add", "remove"]);
				}
			}),
			{ numRuns: 300 },
		);
	});
});

describe("valid Cards whose Ids are the names a prototype answers to", () => {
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
	const hostileCard: fc.Arbitrary<Card> = fc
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

	test("the Ids of B are always renamed, nothing throws or reaches a prototype", () => {
		assertHarmless(
			fc.property(hostileCard, hostileCard, (a, b) => {
				expect(validateCard(a).issues).toEqual([]);
				expect(validateCard(b).issues).toEqual([]);
				const text = JSON.stringify([a, b]);
				for (const { path, op, before } of diffCards(a, b, ALL)) {
					if (op !== "add") expect(jsonPointer.get(a, path)).toBe(before);
				}
				expect(JSON.stringify([a, b])).toBe(text);
				const aligned = alignCards(a, b);
				for (const collection of COLLECTIONS) {
					const ids = mapOf(aligned, collection) ?? {};
					expect(Object.getPrototypeOf(ids)).toBe(Object.prototype);
					expect(Object.keys(ids)).toHaveLength(
						Object.keys(mapOf(b, collection) ?? {}).length,
					);
				}
			}),
			2000,
		);
	});

	test("such a Card does not differ from itself, whatever its patches and Titles name", () => {
		assertHarmless(
			fc.property(hostileCard, (card) => {
				expect(diffCards(card, structuredClone(card), ALL)).toEqual([]);
			}),
			1000,
		);
	});
});
