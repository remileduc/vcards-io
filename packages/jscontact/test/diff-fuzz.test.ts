import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { alignCards } from "../src/align.js";
import { type Change, diffCards, jsonEqual, jsonPointer, validateCard } from "../src/index.js";
import { assertHarmless } from "./helpers/arbitraries.js";
import {
	anyRewriting,
	editedCase as edits,
	hasTwins,
	hostileCard,
	rotated,
} from "./helpers/card-cases.js";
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

	test("nor from any such copy, the localization patches following their entries", async () => {
		const cases = fixtureCase
			.filter(({ card }) => !hasTwins(card))
			.chain(({ card }) => anyRewriting(card).map((copy) => ({ card, copy })));
		await fc.assert(
			fc.property(cases, ({ card, copy }) => {
				expect(diffCards(card, copy, ALL)).toEqual([]);
				expect(diffCards(copy, card, ALL)).toEqual([]);
			}),
			{ numRuns: 500 },
		);
	});
});

describe("a fixture Card against a copy with one edit", () => {
	test("the edit is told, each change with the value of the Card it points into", async () => {
		await fc.assert(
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

	test("read the other way, what was added is removed and what was replaced still is", async () => {
		await fc.assert(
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

	test("a string of an entry replaced or taken out is one change, or the entry removed and added", async () => {
		// Not an organization: one that is another takes a new Id, which its Titles then say.
		const maps = COLLECTIONS.filter((collection) => collection !== "organizations").map(
			(collection) => `${pointer(pathOf(collection))}/`,
		);
		const scalar = edits.filter(({ card, path }) => {
			const map = maps.find((prefix) => path.startsWith(prefix));
			const isMember = map !== undefined && path.slice(map.length).split("/").length === 2;
			return isMember && typeof jsonPointer.get(card, path) === "string";
		});
		await fc.assert(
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
	test("the Ids of B are always renamed, nothing throws or reaches a prototype", async () => {
		await assertHarmless(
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

	test("such a Card does not differ from itself, whatever its patches and Titles name", async () => {
		await assertHarmless(
			fc.property(hostileCard, (card) => {
				expect(diffCards(card, structuredClone(card), ALL)).toEqual([]);
			}),
			1000,
		);
	});
});
