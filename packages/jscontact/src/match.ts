// Which card of one backup is which card of the other: ordered passes, strongest evidence first,
// each one `Map` from a key to the cards that hold it. docs/plan.md, "Match, diff, merge".

import { canonical } from "./align.js";
import { type Change, type DiffOptions, diffCards } from "./diff.js";
import { nameLine } from "./display-name.js";
import { emailKey, phoneKey, textKey, tokenizer } from "./keys.js";
import type { Shape } from "./schema.js";
import type { Card } from "./types.js";

/** What says two cards are one contact, strongest first: the passes, in their order. */
export const MATCH_EVIDENCE = ["uid", "exact", "name+id", "name", "id"] as const;
export type MatchEvidence = (typeof MATCH_EVIDENCE)[number];

export interface CardPair {
	/** Index in the first set. */
	a: number;
	/** Index in the second set. */
	b: number;
	/** What made the pair. `name` and `id` are weak: ask before replacing or merging. */
	by: MatchEvidence;
}

/** A card several cards of the other set may be: never paired, the caller asks. */
export interface AmbiguousCard {
	side: "a" | "b";
	/** Index in the set of `side`. */
	card: number;
	/** The strongest evidence that has candidates for it among the cards left unpaired. */
	by: MatchEvidence;
	/** Indexes in the other set: the first ten in its order. */
	candidates: number[];
	/** The candidates not listed: at most that many where a number has over ten holders. */
	more: number;
}

/** Every index of each set is in exactly one of `pairs`, its `only` list and `ambiguous`. */
export interface MatchResult {
	/** In the order of the first set. */
	pairs: CardPair[];
	onlyA: number[];
	onlyB: number[];
	ambiguous: AmbiguousCard[];
}

export interface CardPairDiff extends CardPair {
	/** `diffCards` of the two cards: none when they differ by nothing it tells. */
	changes: Change[];
}

export interface CardSetDiff extends Omit<MatchResult, "pairs"> {
	pairs: CardPairDiff[];
}

const MAX_CANDIDATES = 10;
const CARD: Shape = { object: ["Card"] };
const SIDES = ["a", "b"] as const;

type Side = (typeof SIDES)[number];
type Sides<T> = Readonly<Record<Side, T>>;
type Pair = [a: number, b: number];
type Tokenizer = (text: string) => string;

/** A card by its index in its set, and what it is known by: tokens, "" where it has none. */
interface Keyed {
	index: number;
	uid: string;
	name: string;
	/** Its phones and emails, each once, sorted. */
	ids: readonly string[];
	/** The name and every id as one token. */
	exact: string;
}

/** The cards of one side that hold a key: the one card, or the first ten of several. */
type Holders = number | { listed: number[]; count: number };

const other = (side: Side): Side => (side === "a" ? "b" : "a");

const tagged = (scheme: string, keys: readonly string[]): string[] =>
	keys.filter((key) => key !== "").map((key) => `${scheme}:${key}`);

function keyed(card: Card, index: number, tokenOf: Tokenizer): Keyed {
	const token = (text: string): string => (text === "" ? "" : tokenOf(text));
	const name = token(textKey(nameLine(card)));
	const phones = Object.values(card.phones ?? {}).map(({ number }) => phoneKey(number));
	const emails = Object.values(card.emails ?? {}).map(({ address }) => emailKey(address));
	// The scheme keeps a number and an address of the same text apart.
	const texts = [...tagged("tel", phones), ...tagged("mailto", emails)];
	const ids = [...new Set(texts.map(tokenOf))].sort();
	const hasKey = name !== "" || ids.length > 0;
	// Tokens are digits, so a space parts them; a card without a name starts with one.
	const exact = hasKey ? tokenOf([name, ...ids].join(" ")) : "";
	return { index, uid: token(card.uid ?? ""), name, ids, exact };
}

/** The table of docs/plan.md, "Matching cards": the keys of a card in each pass. */
const PASS_KEYS: Readonly<Record<MatchEvidence, (card: Keyed) => readonly string[]>> = {
	uid: ({ uid }) => (uid === "" ? [] : [uid]),
	exact: ({ exact }) => (exact === "" ? [] : [exact]),
	"name+id": ({ name, ids }) => (name === "" ? [] : ids.map((id) => `${name} ${id}`)),
	name: ({ name }) => (name === "" ? [] : [name]),
	id: ({ ids }) => ids,
};

/** Who holds each key of a pass, among the cards of one side: counted, not listed past ten. */
function holdersOf(by: MatchEvidence, cards: readonly Keyed[]): Map<string, Holders> {
	const holders = new Map<string, Holders>();
	for (const card of cards) {
		for (const key of PASS_KEYS[by](card)) {
			const held = holders.get(key);
			if (held === undefined) {
				holders.set(key, card.index);
			} else if (typeof held === "number") {
				holders.set(key, { listed: [held, card.index], count: 2 });
			} else {
				if (held.listed.length < MAX_CANDIDATES) held.listed.push(card.index);
				held.count += 1;
			}
		}
	}
	return holders;
}

/** The one card that holds a key of these; undefined when none does or several do. */
function soleCandidate(
	keys: readonly string[],
	holders: ReadonlyMap<string, Holders>,
): number | undefined {
	let sole: number | undefined;
	for (const key of keys) {
		const held = holders.get(key);
		if (held === undefined) continue;
		if (typeof held !== "number" || (sole !== undefined && sole !== held)) return undefined;
		sole = held;
	}
	return sole;
}

/** The pairs of a pass: two cards that are each the other's one candidate in it. */
function solePairs(by: MatchEvidence, left: Sides<readonly Keyed[]>): Pair[] {
	const holders = { a: holdersOf(by, left.a), b: holdersOf(by, left.b) };
	const candidateOfB = new Map(
		left.b.map((card) => [card.index, soleCandidate(PASS_KEYS[by](card), holders.a)]),
	);
	return left.a.flatMap((card): Pair[] => {
		const candidate = soleCandidate(PASS_KEYS[by](card), holders.b);
		const isMutual = candidate !== undefined && candidateOfB.get(candidate) === card.index;
		return isMutual ? [[card.index, candidate]] : [];
	});
}

/** First with first, as many as both lists have. */
function zip(a: readonly number[], b: readonly number[]): Pair[] {
	return a.flatMap((card, at): Pair[] => {
		const match = b[at];
		return match === undefined ? [] : [[card, match]];
	});
}

/** The Card as one string, without what a store and a file of one contact differ by. */
function twinText(card: Card): string {
	const { uid, updated, ...content } = card;
	return canonical(content, CARD);
}

/**
 * The pairs of the cards of one `exact` key. Several on a side are one contact imported twice:
 * as many pairs as both sides have, each card first with an equal Card, in input order.
 */
function twinPairs(
	a: readonly number[],
	b: readonly number[],
	cards: Sides<readonly Card[]>,
): Pair[] {
	// One card a side at most: no Card, pictures included, has to be read whole.
	if (a.length <= 1 && b.length <= 1) return zip(a, b);
	const tokenOf = tokenizer();
	const text = (side: Side, card: number): string => tokenOf(twinText(cards[side][card] as Card));
	// Last first: `pop` then gives the cards of one text in input order, at no cost.
	const waiting = Map.groupBy(b.toReversed(), (card) => text("b", card));
	const equal = a.flatMap((card): Pair[] => {
		const match = waiting.get(text("a", card))?.pop();
		return match === undefined ? [] : [[card, match]];
	});
	const pairedA = new Set(equal.map(([card]) => card));
	const pairedB = new Set(equal.map(([, card]) => card));
	return [
		...equal,
		...zip(
			a.filter((card) => !pairedA.has(card)),
			b.filter((card) => !pairedB.has(card)),
		),
	];
}

/** The pairs of the `exact` pass: key by key, twins included. */
function exactPairs(left: Sides<readonly Keyed[]>, cards: Sides<readonly Card[]>): Pair[] {
	const byKey = (side: readonly Keyed[]): Map<string, number[]> => {
		const groups = new Map<string, number[]>();
		for (const { index, exact } of side) {
			if (exact === "") continue;
			const group = groups.get(exact) ?? [];
			groups.set(exact, group);
			group.push(index);
		}
		return groups;
	};
	const inB = byKey(left.b);
	return [...byKey(left.a)].flatMap(([key, a]) => {
		const b = inB.get(key);
		return b === undefined ? [] : twinPairs(a, b, cards);
	});
}

type Candidates = Pick<AmbiguousCard, "candidates" | "more">;

/** The first ten cards that hold a key of these, and how many more may; undefined when none. */
function candidatesOf(
	keys: readonly string[],
	holders: ReadonlyMap<string, Holders>,
): Candidates | undefined {
	const listed = new Set<number>();
	// Past the ten a key lists, its holders are a count: one that holds two keys counts twice.
	let unlisted = 0;
	for (const key of keys) {
		const held = holders.get(key);
		if (held === undefined) continue;
		if (typeof held === "number") {
			listed.add(held);
			continue;
		}
		for (const card of held.listed) listed.add(card);
		unlisted += held.count - held.listed.length;
	}
	if (listed.size === 0) return undefined;
	const candidates = [...listed].sort((x, y) => x - y).slice(0, MAX_CANDIDATES);
	return { candidates, more: listed.size - candidates.length + unlisted };
}

type Ambiguity = Pick<AmbiguousCard, "by" | "candidates" | "more">;

/** For each card left that has candidates among the others left: the strongest pass with some. */
function ambiguityOf(left: Sides<readonly Keyed[]>): Sides<Map<number, Ambiguity>> {
	const found = { a: new Map<number, Ambiguity>(), b: new Map<number, Ambiguity>() };
	for (const by of MATCH_EVIDENCE) {
		// One pass at a time: the holders of five passes at once are five times the memory.
		const holders = { a: holdersOf(by, left.a), b: holdersOf(by, left.b) };
		for (const side of SIDES) {
			const others = left[other(side)].length;
			for (const card of left[side]) {
				if (found[side].has(card.index)) continue;
				const some = candidatesOf(PASS_KEYS[by](card), holders[other(side)]);
				if (some === undefined) continue;
				// Never more than the cards there are, however many keys count one twice.
				const more = Math.min(some.more, others - some.candidates.length);
				found[side].set(card.index, { by, candidates: some.candidates, more });
			}
		}
	}
	return found;
}

/**
 * Pairs the cards of two sets of valid Cards that are one contact, by `uid`, then by name,
 * phone numbers and email addresses. A card with several candidates is `ambiguous`, not paired.
 */
export function matchCardSets(a: readonly Card[], b: readonly Card[]): MatchResult {
	const tokenOf = tokenizer();
	let left: Sides<Keyed[]> = {
		a: a.map((card, index) => keyed(card, index, tokenOf)),
		b: b.map((card, index) => keyed(card, index, tokenOf)),
	};
	const pairs: CardPair[] = [];
	for (const by of MATCH_EVIDENCE) {
		const found = by === "exact" ? exactPairs(left, { a, b }) : solePairs(by, left);
		for (const [inA, inB] of found) pairs.push({ a: inA, b: inB, by });
		const pairedA = new Set(found.map(([card]) => card));
		const pairedB = new Set(found.map(([, card]) => card));
		left = {
			a: left.a.filter(({ index }) => !pairedA.has(index)),
			b: left.b.filter(({ index }) => !pairedB.has(index)),
		};
	}

	const ambiguity = ambiguityOf(left);
	const only: Sides<number[]> = { a: [], b: [] };
	const ambiguous: AmbiguousCard[] = [];
	for (const side of SIDES) {
		for (const { index } of left[side]) {
			const found = ambiguity[side].get(index);
			if (found === undefined) only[side].push(index);
			else ambiguous.push({ side, card: index, ...found });
		}
	}
	pairs.sort((x, y) => x.a - y.a);
	return { pairs, onlyA: only.a, onlyB: only.b, ambiguous };
}

/** `matchCardSets`, each pair with what `diffCards` tells of its two cards. */
export function diffCardSets(
	a: readonly Card[],
	b: readonly Card[],
	opts: DiffOptions = {},
): CardSetDiff {
	const match = matchCardSets(a, b);
	const pairs = match.pairs.map((pair) => ({
		...pair,
		// The indexes of a pair are those of two cards: `matchCardSets` made them.
		changes: diffCards(a[pair.a] as Card, b[pair.b] as Card, opts),
	}));
	return { ...match, pairs };
}
