// Which card of one backup is which card of the other: ordered passes, strongest evidence first,
// each one `Map` from a key to the cards that hold it. docs/plan.md, "Match, diff, merge".

import { RECORD } from "./align.js";
import { canonical } from "./canonical.js";
import { type Change, type DiffOptions, diffCards } from "./diff.js";
import { nameLine } from "./display-name.js";
import { emailKey, type Pairing, pairFirst, phoneKey, textKey, tokenizer } from "./keys.js";
import type { Shape } from "./schema.js";
import type { Card } from "./types.js";

/** What says two cards are one contact, strongest first: the passes, in their order. */
export const MATCH_EVIDENCE = ["uid", "exact", "name+id", "name", "id"] as const;
export type MatchEvidence = (typeof MATCH_EVIDENCE)[number];

/** The evidence two contacts may share: a pair made by it is not replaced or merged unasked. */
export const WEAK_EVIDENCE: readonly MatchEvidence[] = ["name", "id"];

export interface CardPair {
	/** Index in the first set. */
	a: number;
	/** Index in the second set. */
	b: number;
	/** What made the pair. One of `WEAK_EVIDENCE` is weak: ask before replacing or merging. */
	by: MatchEvidence;
}

/**
 * Cards that may be one another, each with a candidate or more in the group and none outside
 * it: never paired, the caller asks. Not every card of `a` is a candidate of every one of `b`.
 */
export interface AmbiguousGroup {
	/** Indexes in the first set, in its order: one at least. */
	a: number[];
	/** Indexes in the second set, in its order: one at least. */
	b: number[];
}

/** Every index of each set is in exactly one of `pairs`, its `only` list and a group. */
export interface MatchResult {
	/** In the order of the first set. */
	pairs: CardPair[];
	onlyA: number[];
	onlyB: number[];
	/** In the order of the first card of A each group has. */
	ambiguous: AmbiguousGroup[];
}

export interface CardPairDiff extends CardPair {
	/** `diffCards` of the two cards: none when they differ by nothing it tells. */
	changes: Change[];
}

export interface CardSetDiff extends Omit<MatchResult, "pairs"> {
	pairs: CardPairDiff[];
}

/** Several cards of a side hold the key: no pass asks which. */
const SEVERAL = -1;
const CARD: Shape = { object: ["Card"] };
const SIDES = ["a", "b"] as const;

type Side = (typeof SIDES)[number];
type Sides<T> = Readonly<Record<Side, T>>;
type Pair = [a: number, b: number];
type Tokenizer = (text: string) => string;

/** A card with its index in its set, and what it is known by: tokens, "" where it has none. */
interface Keyed {
	index: number;
	card: Card;
	uid: string;
	name: string;
	/** Its phones and emails, each once, sorted. */
	ids: readonly string[];
	/** The name and every id as one token. */
	exact: string;
}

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
	return { index, card, uid: token(card.uid ?? ""), name, ids, exact };
}

/** The table of docs/plan.md, "Matching cards": the keys of a card in each pass. */
const PASS_KEYS: Readonly<Record<MatchEvidence, (card: Keyed) => readonly string[]>> = {
	uid: ({ uid }) => (uid === "" ? [] : [uid]),
	exact: ({ exact }) => (exact === "" ? [] : [exact]),
	"name+id": ({ name, ids }) => (name === "" ? [] : ids.map((id) => `${name} ${id}`)),
	name: ({ name }) => (name === "" ? [] : [name]),
	id: ({ ids }) => ids,
};

/** Who holds each key of a pass, among the cards of one side: the one card, or `SEVERAL`. */
function holdersOf(by: MatchEvidence, cards: readonly Keyed[]): Map<string, number> {
	const holders = new Map<string, number>();
	for (const card of cards) {
		for (const key of PASS_KEYS[by](card)) {
			holders.set(key, holders.has(key) ? SEVERAL : card.index);
		}
	}
	return holders;
}

/** The one card that holds a key of these; undefined when none does or several do. */
function soleCandidate(
	keys: readonly string[],
	holders: ReadonlyMap<string, number>,
): number | undefined {
	let sole: number | undefined;
	for (const key of keys) {
		const held = holders.get(key);
		if (held === undefined) continue;
		if (held === SEVERAL || (sole !== undefined && sole !== held)) return undefined;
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
function zip<T>(a: readonly T[], b: readonly T[]): [T, T][] {
	return a.flatMap((item, at): [T, T][] => {
		const match = b[at];
		return match === undefined ? [] : [[item, match]];
	});
}

/** The Card as one string, without what a store and a file of one contact differ by. */
function twinText(card: Card): string {
	const content = Object.entries(card).filter(([name]) => !RECORD.includes(name));
	return canonical(Object.fromEntries(content), CARD);
}

/** The cards of two lists that are equal Cards, first with first, and those left of each. */
const pairEqual = (a: readonly Keyed[], b: readonly Keyed[]): Pairing<Keyed> =>
	pairFirst(a, b, ({ card }) => twinText(card));

/**
 * The pairs of the cards of one `exact` key. Several on a side are one contact imported twice:
 * as many pairs as both sides have, each card first with an equal Card, in input order.
 */
function twinPairs(a: readonly Keyed[], b: readonly Keyed[]): [Keyed, Keyed][] {
	// One card a side at most: no Card, pictures included, has to be read whole.
	if (a.length <= 1 && b.length <= 1) return zip(a, b);
	const { pairs, onlyA, onlyB } = pairEqual(a, b);
	return [...pairs, ...zip(onlyA, onlyB)];
}

/** The pairs of the `exact` pass: key by key, twins included. */
function exactPairs(left: Sides<readonly Keyed[]>): Pair[] {
	const inB = Map.groupBy(left.b, ({ exact }) => exact);
	return [...Map.groupBy(left.a, ({ exact }) => exact)]
		.flatMap(([key, a]) => {
			const b = inB.get(key) ?? [];
			// No key at all: an equal Card is all that says two such cards are one contact.
			return key === "" ? pairEqual(a, b).pairs : twinPairs(a, b);
		})
		.map(([a, b]): Pair => [a.index, b.index]);
}

/** Sets of cards that grow by joining two, each known by one card of it, its root. */
interface CardSets {
	join(x: Keyed, y: Keyed): void;
	rootOf(card: Keyed): Keyed;
}

function cardSets(): CardSets {
	const parents = new Map<Keyed, Keyed>();
	const rootOf = (card: Keyed): Keyed => {
		let root = card;
		for (let up = parents.get(root); up !== undefined; up = parents.get(root)) root = up;
		// Every card on the way now names the root: a chain is walked whole once.
		for (let at = card; at !== root; ) {
			const up = parents.get(at) ?? root;
			parents.set(at, root);
			at = up;
		}
		return root;
	};
	const join = (x: Keyed, y: Keyed): void => {
		const [from, to] = [rootOf(x), rootOf(y)];
		if (from !== to) parents.set(from, to);
	};
	return { join, rootOf };
}

/** The first card of one side that holds each key of a pass. */
function firstHolders(by: MatchEvidence, cards: readonly Keyed[]): Map<string, Keyed> {
	const first = new Map<string, Keyed>();
	for (const card of cards) {
		for (const key of PASS_KEYS[by](card)) {
			if (!first.has(key)) first.set(key, card);
		}
	}
	return first;
}

/**
 * The cards no pass paired. One is joined to its candidates, the cards left on the other side
 * that hold a key of it, in the strongest pass that has some: the sets so made are the groups.
 */
function unpaired(left: Sides<readonly Keyed[]>): Omit<MatchResult, "pairs"> {
	const sets = cardSets();
	const alone = { a: new Set(left.a), b: new Set(left.b) };
	for (const by of MATCH_EVIDENCE) {
		// One pass at a time: the holders of five passes at once are five times the memory.
		const first = { a: firstHolders(by, left.a), b: firstHolders(by, left.b) };
		// A key that a card still alone has, with its first holder on the side of the map.
		const sought = { a: new Map<string, Keyed>(), b: new Map<string, Keyed>() };
		for (const side of SIDES) {
			for (const card of alone[side]) {
				for (const key of PASS_KEYS[by](card)) {
					const holder = first[other(side)].get(key);
					if (holder === undefined) continue;
					sets.join(card, holder);
					sought[other(side)].set(key, holder);
					alone[side].delete(card);
				}
			}
		}
		// Every holder of such a key is a candidate: joined to the first, never each to each.
		for (const side of SIDES) {
			for (const card of left[side]) {
				for (const key of PASS_KEYS[by](card)) {
					const holder = sought[side].get(key);
					if (holder !== undefined) sets.join(card, holder);
				}
			}
		}
	}

	const groups = new Map<Keyed, AmbiguousGroup>();
	for (const side of SIDES) {
		for (const card of left[side]) {
			if (alone[side].has(card)) continue;
			const root = sets.rootOf(card);
			const group = groups.get(root) ?? { a: [], b: [] };
			groups.set(root, group);
			group[side].push(card.index);
		}
	}
	const indexes = (cards: ReadonlySet<Keyed>): number[] => [...cards].map(({ index }) => index);
	return { onlyA: indexes(alone.a), onlyB: indexes(alone.b), ambiguous: [...groups.values()] };
}

/**
 * Pairs the cards of two sets of valid Cards that are one contact, by `uid`, then by name,
 * phone numbers and email addresses. Cards that may be one another are a group, not paired.
 */
export function matchCardSets(a: readonly Card[], b: readonly Card[]): MatchResult {
	const tokenOf = tokenizer();
	let left: Sides<Keyed[]> = {
		a: a.map((card, index) => keyed(card, index, tokenOf)),
		b: b.map((card, index) => keyed(card, index, tokenOf)),
	};
	const pairs: CardPair[] = [];
	for (const by of MATCH_EVIDENCE) {
		const found = by === "exact" ? exactPairs(left) : solePairs(by, left);
		for (const [inA, inB] of found) pairs.push({ a: inA, b: inB, by });
		const pairedA = new Set(found.map(([card]) => card));
		const pairedB = new Set(found.map(([, card]) => card));
		left = {
			a: left.a.filter(({ index }) => !pairedA.has(index)),
			b: left.b.filter(({ index }) => !pairedB.has(index)),
		};
	}

	pairs.sort((x, y) => x.a - y.a);
	return { pairs, ...unpaired(left) };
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
