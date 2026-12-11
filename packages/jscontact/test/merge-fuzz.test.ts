import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { alignCards } from "../src/align.js";
import {
	type Card,
	diffCards,
	jsonEqual,
	jsonPointer,
	type MergeResult,
	mergeCards,
	validateCard,
} from "../src/index.js";
import { assertHarmless, memberPaths } from "./helpers/arbitraries.js";
import {
	anyRewriting,
	containers,
	editedCase,
	hasTwins,
	hostileCard,
} from "./helpers/card-cases.js";
import {
	COLLECTIONS,
	fixtureCards,
	fixtureCase,
	mapOf,
	pointer,
	TWO_ORGANIZATIONS,
} from "./helpers/id-cases.js";

/** Every change, `updated` included. */
const ALL = { ignore: [] };
/** What a merge keeps from A whatever B says. */
const RECORD = ["version", "uid", "created", "updated", "prodId"];
const RECORD_PATHS = RECORD.map((name) => `/${name}`);

function mergedCard(result: MergeResult): Card {
	expect(result.issues).toEqual([]);
	if (result.card === null) throw new Error("mergeCards returned no Card");
	return result.card;
}

/** What a diff tells that is not an addition. */
const lost = (from: Card, to: Card, ignore: string[] = []): unknown[] =>
	diffCards(from, to, { ignore }).filter(({ op }) => op !== "add");

/** Whether a Title names an organization the Card does not have, as one edit may leave it. */
function namesNoOrganization(card: Card): boolean {
	const organizations = Object.keys(card.organizations ?? {});
	return Object.values(card.titles ?? {}).some(
		({ organizationId: id }) => id !== undefined && !organizations.includes(id),
	);
}

/** Whether `merged` has every member of `side` where `side` has it, but those under `skipped`. */
function expectHeld(side: Card, merged: Card, skipped: string[] = []): void {
	for (const tokens of memberPaths(side)) {
		if (skipped.includes(tokens[0] ?? "")) continue;
		const path = pointer(tokens);
		const value = jsonPointer.get(side, path);
		const held = jsonPointer.get(merged, path);
		if (typeof value === "object" && value !== null) expect(typeof held, path).toBe("object");
		else expect(held, path).toBe(value);
	}
}

/** What holds of any two valid Cards, whichever side is preferred. */
function expectMerged(a: Card, b: Card): { ours: Card; theirs: Card } {
	const text = JSON.stringify([a, b]);
	const [keepsA, keepsB] = [mergeCards(a, b), mergeCards(a, b, { prefer: "b" })];
	expect(JSON.stringify([a, b])).toBe(text);
	const [ours, theirs] = [mergedCard(keepsA), mergedCard(keepsB)];
	expect(validateCard(ours).issues).toEqual([]);
	expect(validateCard(theirs).issues).toEqual([]);
	expect(keepsB.conflicts).toEqual(keepsA.conflicts);
	const paths = keepsA.conflicts.map(({ path }) => path);
	expect(new Set(paths).size).toBe(paths.length);
	for (const { path, op, before, after } of keepsA.conflicts) {
		// The Card has the value of the side preferred; none when that side has none.
		expect(jsonPointer.get(ours, path), path).toEqual(before);
		expect(jsonPointer.get(theirs, path), path).toEqual(after);
		expect(op).toBe(before === undefined ? "add" : after === undefined ? "remove" : "replace");
	}
	for (const [merged, { conflicts }] of [[ours, keepsA] as const, [theirs, keepsB] as const]) {
		const held = new Set(containers(merged));
		for (const part of [a, b, conflicts].flatMap(containers))
			expect(held.has(part)).toBe(false);
	}
	// The two Cards differ by the conflicts and by nothing else: the rest is in both.
	const switched = structuredClone(ours);
	for (const { path, op, after } of keepsA.conflicts) {
		if (op === "remove") expect(jsonPointer.remove(switched, path), path).toBe(true);
		else expect(jsonPointer.set(switched, path, after), path).toBe(true);
	}
	expect(jsonEqual(switched, theirs)).toBe(true);
	// Nothing of the side preferred is lost; A keeps its record of the Card, B its other members.
	expectHeld(a, ours);
	expectHeld(
		a,
		theirs,
		Object.keys(a).filter((name) => !RECORD.includes(name)),
	);
	// B is read under the Ids of A; a `vCardProps` entry of B is not where it was.
	expectHeld(alignCards(a, b), theirs, [...RECORD, "vCardProps"]);
	return { ours, theirs };
}

describe("two fixture Cards", () => {
	test("any two make a valid Card that has all of A, and all of B when B is preferred", () => {
		// Every pair once, in an order and with a preference that change from one to the next.
		for (const [i, first] of fixtureCards.entries()) {
			for (const [j, second] of fixtureCards.slice(i).entries()) {
				const [a, b] = j % 2 === 0 ? [first, second] : [second, first];
				const result = mergeCards(a, b, { prefer: i % 2 === 0 ? "a" : "b" });
				const card = mergedCard(result);
				if (result.preferred === "a") expect(lost(a, card)).toEqual([]);
				else expect(lost(b, card, RECORD_PATHS)).toEqual([]);
			}
		}
	}, 60_000);

	test("a Card with itself is that Card, keys in the same order", () => {
		for (const card of [...fixtureCards, TWO_ORGANIZATIONS]) {
			const result = mergeCards(card, structuredClone(card));
			expect(result).toEqual({ card, conflicts: [], preferred: "a", issues: [] });
			expect(JSON.stringify(result.card)).toBe(JSON.stringify(card));
		}
	});

	test("a Card with itself written another way is that Card, its patches following", () => {
		const cases = fixtureCase
			.filter(({ card }) => !hasTwins(card))
			.chain(({ card }) => anyRewriting(card).map((copy) => ({ card, copy })));
		fc.assert(
			fc.property(cases, ({ card, copy }) => {
				for (const prefer of ["a", "b"] as const) {
					const result = mergeCards(card, copy, { prefer });
					expect(result.conflicts).toEqual([]);
					expect(jsonEqual(result.card, card)).toBe(true);
				}
			}),
			{ numRuns: 500 },
		);
	});
});

describe("a fixture Card and a copy with one edit", () => {
	test("the merged Card is valid, holds the side preferred, and tells where the other differs", () => {
		fc.assert(
			fc.property(editedCase, ({ card, copy }) => {
				const { ours, theirs } = expectMerged(card, copy);
				expect(lost(card, ours)).toEqual([]);
				// The Id of no organization is not the one of A: a diff reads the new one as a change.
				if (!namesNoOrganization(copy))
					expect(lost(copy, theirs, RECORD_PATHS)).toEqual([]);
			}),
			{ numRuns: 1000 },
		);
	});

	test("merged again with either Card, it does not change", () => {
		fc.assert(
			fc.property(editedCase, fc.constantFrom("a", "b"), ({ card, copy }, prefer) => {
				const once = mergedCard(mergeCards(card, copy, { prefer }));
				for (const again of [card, copy]) {
					const twice = mergedCard(mergeCards(once, again));
					expect(diffCards(once, twice, ALL)).toEqual([]);
				}
			}),
			{ numRuns: 500 },
		);
	});
});

describe("valid Cards whose Ids are the names a prototype answers to", () => {
	test("any two are merged: nothing throws, is lost in silence or reaches a prototype", () => {
		assertHarmless(
			fc.property(hostileCard, hostileCard, (a, b) => {
				const { ours, theirs } = expectMerged(a, b);
				for (const merged of [ours, theirs]) {
					for (const collection of COLLECTIONS) {
						const ids = mapOf(merged, collection) ?? {};
						expect(Object.getPrototypeOf(ids)).toBe(Object.prototype);
					}
				}
			}),
			1000,
		);
	});

	test("such a Card with itself is that Card", () => {
		assertHarmless(
			fc.property(hostileCard, (card) => {
				const result = mergeCards(card, structuredClone(card));
				expect(result).toEqual({ card, conflicts: [], preferred: "a", issues: [] });
			}),
			1000,
		);
	});
});
