import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { canonical } from "../src/align.js";
import {
	type AmbiguousCard,
	type Card,
	type CardPair,
	cardDisplayName,
	diffCardSets,
	diffCards,
	MATCH_EVIDENCE,
	type MatchEvidence,
	type MatchResult,
	matchCardSets,
} from "../src/index.js";
import { anyEdit, card, isEditable, numbered } from "./helpers/card-cases.js";
import { readFixtureSets } from "./helpers/fixtures.js";
import { fixtureCards } from "./helpers/id-cases.js";

/** Every index of each set is in one list, once; the pairs are in the order of A. */
function expectPartition(result: MatchResult, a: readonly Card[], b: readonly Card[]): void {
	const listed = (side: "a" | "b", only: number[]): number[] =>
		[
			...result.pairs.map((pair) => pair[side]),
			...only,
			...result.ambiguous.filter((each) => each.side === side).map((each) => each.card),
		].sort((x, y) => x - y);
	expect(listed("a", result.onlyA)).toEqual([...a.keys()]);
	expect(listed("b", result.onlyB)).toEqual([...b.keys()]);
	expect(result.pairs.map((pair) => pair.a)).toEqual(
		result.pairs.map((pair) => pair.a).sort((x, y) => x - y),
	);
}

/** The same result read from the other set. */
function mirrored({ pairs, onlyA, onlyB, ambiguous }: MatchResult): MatchResult {
	const swapped = (side: "a" | "b"): AmbiguousCard[] =>
		ambiguous
			.filter((each) => each.side !== side)
			.map((each): AmbiguousCard => ({ ...each, side }));
	return {
		pairs: pairs.map(({ a, b, by }) => ({ a: b, b: a, by })).sort((x, y) => x.a - y.a),
		onlyA: onlyB,
		onlyB: onlyA,
		ambiguous: [...swapped("a"), ...swapped("b")],
	};
}

// The matching written the plain way, each card against each, over cards it reads itself.

interface Seen {
	index: number;
	card: Card;
	uid: string | undefined;
	name: string;
	ids: ReadonlySet<string>;
}

function seen(cards: readonly Card[]): Seen[] {
	return cards.map((each, index) => {
		const phones = Object.values(each.phones ?? {})
			.map(({ number }) => number.replace("tel:", "").replace(/[ -]/g, ""))
			.filter((number) => /\d/.test(number));
		const emails = Object.values(each.emails ?? {})
			.map(({ address }) => address.trim().toLowerCase())
			.filter((address) => address !== "");
		return {
			index,
			card: each,
			uid: each.uid,
			name: (each.name?.full ?? "").trim().toLowerCase(),
			ids: new Set([...phones.map((key) => `p${key}`), ...emails.map((key) => `e${key}`)]),
		};
	});
}

const shares = (x: Seen, y: Seen): boolean => [...x.ids].some((id) => y.ids.has(id));
const hasName = (x: Seen, y: Seen): boolean => x.name !== "" && x.name === y.name;
const EVIDENCE: Record<MatchEvidence, (x: Seen, y: Seen) => boolean> = {
	uid: (x, y) => x.uid !== undefined && x.uid !== "" && x.uid === y.uid,
	exact: (x, y) =>
		(x.name !== "" || x.ids.size > 0) &&
		x.name === y.name &&
		x.ids.size === y.ids.size &&
		[...x.ids].every((id) => y.ids.has(id)),
	"name+id": (x, y) => hasName(x, y) && shares(x, y),
	name: hasName,
	id: shares,
};

function expectedMatch(a: readonly Card[], b: readonly Card[]): MatchResult {
	let left = { a: seen(a), b: seen(b) };
	const pairs: CardPair[] = [];
	for (const by of MATCH_EVIDENCE) {
		const is = EVIDENCE[by];
		const found: [Seen, Seen][] = [];
		if (by === "exact") {
			const free = new Set(left.b);
			const isEqual = (x: Seen, y: Seen) =>
				diffCards(x.card, y.card, { ignore: ["/uid", "/updated"] }).length === 0;
			for (const rule of [(x: Seen, y: Seen) => is(x, y) && isEqual(x, y), is]) {
				const waiting = left.a.filter((x) => !found.some(([paired]) => paired === x));
				for (const x of waiting) {
					const y = [...free].find((candidate) => rule(x, candidate));
					if (y === undefined) continue;
					found.push([x, y]);
					free.delete(y);
				}
			}
		} else {
			for (const x of left.a) {
				const [y, ...others] = left.b.filter((candidate) => is(x, candidate));
				if (y === undefined || others.length > 0) continue;
				if (left.a.filter((candidate) => is(candidate, y)).length === 1) found.push([x, y]);
			}
		}
		for (const [x, y] of found) pairs.push({ a: x.index, b: y.index, by });
		left = {
			a: left.a.filter((x) => !found.some(([paired]) => paired === x)),
			b: left.b.filter((y) => !found.some(([, paired]) => paired === y)),
		};
	}
	const result: MatchResult = {
		pairs: pairs.sort((x, y) => x.a - y.a),
		onlyA: [],
		onlyB: [],
		ambiguous: [],
	};
	for (const side of ["a", "b"] as const) {
		const others = side === "a" ? left.b : left.a;
		for (const x of left[side]) {
			const by = MATCH_EVIDENCE.find((each) => others.some((y) => EVIDENCE[each](x, y)));
			if (by === undefined) {
				(side === "a" ? result.onlyA : result.onlyB).push(x.index);
				continue;
			}
			const candidates = others.filter((y) => EVIDENCE[by](x, y)).map((y) => y.index);
			result.ambiguous.push({ side, card: x.index, by, candidates, more: 0 });
		}
	}
	return result;
}

/** Valid Cards of the few names, numbers and addresses given, so that the cards of a set meet. */
function cardOf(names: string[], numbers: string[], addresses: string[]): fc.Arbitrary<Card> {
	return fc
		.record(
			{
				uid: fc.constantFrom("u1", "u2", ""),
				name: fc.constantFrom(...names).map((full) => ({ full })),
				phones: fc
					.subarray(numbers)
					.map((kept) => kept.map((number) => ({ number })))
					.map((phones) => numbered("tel", phones)),
				emails: fc
					.subarray(addresses)
					.map((kept) => kept.map((address) => ({ address })))
					.map((emails) => numbered("email", emails)),
				notes: fc.constant({ note1: { note: "x" } }),
			},
			{ requiredKeys: [] },
		)
		.map((properties) => card(properties));
}

const smallCard = cardOf(
	["Ann", " ann", "Bob"],
	["1", "tel:1", "2", "2-2", "x"],
	["a@x", "A@X ", "b@x", " "],
);
const smallSet = fc.array(smallCard, { maxLength: 7 });
/** Sets where a card has more than ten candidates: many names over two numbers and an address. */
const crowd = fc.array(
	cardOf(["Ann", "Bob", "Cy", "Di", "Eve", "Flo", "Gus", "Hal"], ["1", "2"], ["a@x"]),
	{ minLength: 10, maxLength: 24 },
);

describe("two sets of small Cards that share names, numbers and addresses", () => {
	test("are matched as the passes say, read each card against each", () => {
		fc.assert(
			fc.property(smallSet, smallSet, (a, b) => {
				const text = JSON.stringify([a, b]);
				const result = matchCardSets(a, b);
				expect(result).toEqual(expectedMatch(a, b));
				expectPartition(result, a, b);
				expect(JSON.stringify([a, b])).toBe(text);
			}),
			{ numRuns: 3000 },
		);
	});

	test("more of them: the first ten candidates are listed, `more` is the rest at least", () => {
		fc.assert(
			fc.property(crowd, crowd, (a, b) => {
				const result = matchCardSets(a, b);
				const expected = expectedMatch(a, b);
				expectPartition(result, a, b);
				expect({ ...result, ambiguous: [] }).toEqual({ ...expected, ambiguous: [] });
				expect(result.ambiguous.map(({ more, ...told }) => told)).toEqual(
					expected.ambiguous.map(({ more, candidates, ...told }) => ({
						...told,
						candidates: candidates.slice(0, 10),
					})),
				);
				for (const [at, { side, candidates, more }] of result.ambiguous.entries()) {
					const all = expected.ambiguous[at]?.candidates ?? [];
					const others = side === "a" ? b.length : a.length;
					const paired = result.pairs.length;
					expect(more).toBeGreaterThanOrEqual(all.length - candidates.length);
					expect(more).toBeLessThanOrEqual(others - paired - candidates.length);
					// Exact when no key is held by more than ten cards: all of them are listed.
					if (all.length <= 10) expect(more).toBe(0);
				}
			}),
			{ numRuns: 1000 },
		);
	});

	test("are matched the same from either side", () => {
		fc.assert(
			fc.property(fc.oneof(smallSet, crowd), fc.oneof(smallSet, crowd), (a, b) => {
				expect(matchCardSets(b, a)).toEqual(mirrored(matchCardSets(a, b)));
			}),
			{ numRuns: 2000 },
		);
	});

	test("are diffed pair by pair: the match, each pair with the changes of `diffCards`", () => {
		fc.assert(
			fc.property(smallSet, smallSet, (a, b) => {
				const { pairs, ...rest } = diffCardSets(a, b, { ignore: [] });
				const match = matchCardSets(a, b);
				expect({ ...rest, pairs: pairs.map(({ changes, ...pair }) => pair) }).toEqual(
					match,
				);
				for (const pair of pairs) {
					const changes = diffCards(a[pair.a] as Card, b[pair.b] as Card, { ignore: [] });
					expect(pair.changes).toEqual(changes);
				}
			}),
			{ numRuns: 1000 },
		);
	});
});

// Each backup on disk, then all of them as one set: no tracked file has more than six cards.
const fixtureSets = [...readFixtureSets(), fixtureCards];

const texts = new WeakMap<Card, string>();
/**
 * The Card as one string, without its `uid` and `updated` as twins are compared, read once:
 * a Card left as it was is the same object in both sets.
 */
function textOf(each: Card): string {
	const { uid, updated, ...content } = each;
	const text = texts.get(each) ?? canonical(content, { object: ["Card"] });
	texts.set(each, text);
	return text;
}

/** What stands for a card in the second set: itself edited, nothing, itself twice. */
type Edit = (each: Card) => Card[];
const numbersChanged: Edit = (each) => [
	{
		...each,
		phones: Object.fromEntries(
			Object.entries(each.phones ?? {}).map(([id, phone]) => [
				id,
				{ ...phone, number: `${phone.number}0` },
			]),
		),
	},
];
const EDITS: readonly Edit[] = [
	() => [],
	(each) => [each, structuredClone(each)],
	(each) => [{ ...each, name: { full: "Somebody Else" } }],
	(each) => [{ ...each, phones: { ...each.phones, added: { number: "+99 000 111" } } }],
	(each) => [{ ...each, emails: { ...each.emails, added: { address: "new@example.com" } } }],
	numbersChanged,
];

interface EditedSet {
	a: Card[];
	b: Card[];
	/** The index in `a` of the card each card of `b` was copied from. */
	from: number[];
}

/** A backup and a copy of it with one edit to one card, listed in another order. */
const editedSet: fc.Arbitrary<EditedSet> = fc
	.constantFrom(...fixtureSets)
	.chain((a) =>
		fc.constantFrom(...a.keys()).chain((index) => {
			const chosen = a[index] as Card;
			const whole = fc.constantFrom(...EDITS).map((edit) => edit(chosen));
			const member = anyEdit(chosen).map(({ edited }) => [edited]);
			const copies = isEditable(chosen) ? fc.oneof(whole, member) : whole;
			return copies.map((copy) => ({ a, index, copy }));
		}),
	)
	.chain(({ a, index, copy }) => {
		const copies = a.flatMap((each, origin) =>
			(origin === index ? copy : [each]).map((kept) => ({ card: kept, origin })),
		);
		return fc.shuffledSubarray(copies, { minLength: copies.length }).map((listed) => ({
			a,
			b: listed.map((each) => each.card),
			from: listed.map((each) => each.origin),
		}));
	});

describe("a fixture backup against itself", () => {
	test("every card that has a key goes with itself or an equal Card, by `exact` or `uid`", () => {
		for (const set of fixtureSets) {
			const result = diffCardSets(set, set, { ignore: [] });
			expectPartition(result, set, set);
			for (const { a, b, by, changes } of result.pairs) {
				expect(["uid", "exact"]).toContain(by);
				expect(textOf(set[b] as Card)).toBe(textOf(set[a] as Card));
				expect(changes).toEqual([]);
			}
			// What is left has no name, number or address: nothing to be known by.
			const paired = new Set(result.pairs.map((pair) => pair.a));
			const left = set.filter((_, index) => !paired.has(index));
			expect(left.map(cardDisplayName).filter((line) => line !== "(no name)")).toEqual([]);
			expect(result.ambiguous.filter(({ by }) => by !== "uid")).toEqual([]);
		}
	});
});

describe("a fixture backup and a copy of it with one edit, listed in another order", () => {
	test("a card goes with the one it was copied from, with a Card equal to it, or with none", () => {
		fc.assert(
			fc.property(editedSet, ({ a, b, from }) => {
				const result = matchCardSets(a, b);
				expectPartition(result, a, b);
				for (const pair of result.pairs) {
					const [paired, copy] = [a[pair.a] as Card, b[pair.b] as Card];
					const origin = a[from[pair.b] as number] as Card;
					// Two equal Cards of the copy may each stand for the other.
					const isTwin = b.some(
						(other, at) => from[at] === pair.a && textOf(other) === textOf(copy),
					);
					expect(textOf(paired) === textOf(origin) || isTwin).toBe(true);
				}
			}),
			{ numRuns: 500 },
		);
	});
});
