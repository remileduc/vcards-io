import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { renameIds } from "../src/ids.js";
import {
	type Card,
	ID_PREFIXES,
	type IdCollection,
	jsonEqual,
	jsonPointer,
	localize,
	type PatchObject,
	removeEntry,
	renameId,
} from "../src/index.js";
import { assertHarmless, hostileTree } from "./helpers/arbitraries.js";
import { readFixtureCards } from "./helpers/fixtures.js";

type Tree = Record<string, unknown>;

const COLLECTIONS = Object.keys(ID_PREFIXES) as IdCollection[];
const LANGUAGES = ["fr", "ja"];
/** Ids no fixture has: one to rename to, one for the entry a patch adds. */
const FRESH = "fresh-0";
const ADDED = "added-0";

const pathOf = (collection: IdCollection): string[] =>
	collection === "pronouns" ? ["speakToAs", "pronouns"] : [collection];
const pointer = (tokens: string[]): string =>
	tokens.map((token) => `/${jsonPointer.escape(token)}`).join("");
function mapOf(card: unknown, collection: IdCollection): Tree | undefined {
	const map = jsonPointer.get(card, pointer(pathOf(collection)));
	return typeof map === "object" && map !== null && !Array.isArray(map)
		? (map as Tree)
		: undefined;
}

/** The titles of a value, whatever they are: only the Id each may hold is read. */
const titlesOf = (card: unknown): { organizationId?: unknown }[] =>
	Object.values(mapOf(card, "titles") ?? {}).filter(
		(title) => typeof title === "object" && title !== null,
	) as {
		organizationId?: unknown;
	}[];

/** A fixture Card that has an entry, the map and the Id of one, and localizations made for it. */
interface Case {
	card: Card;
	collection: IdCollection;
	id: string;
}

/** What no tracked fixture has: two organizations, titles that name each, pronouns. */
const TWO_ORGANIZATIONS: Card = {
	"@type": "Card",
	version: "2.0",
	organizations: { org1: { name: "ACME" }, org2: { name: "Other" } },
	speakToAs: { pronouns: { pron1: { pronouns: "they/them" }, pron2: { pronouns: "xe/xir" } } },
	titles: {
		title1: { name: "Writer", organizationId: "org1" },
		title2: { name: "Reader", organizationId: "org2" },
		title3: { name: "Walker" },
	},
};

const cards = readFixtureCards();

/** Paths a patch may write so that it meets the entry: its map, itself, what names it. */
function patchPaths(card: Card, collection: IdCollection, id: string): string[][] {
	const path = pathOf(collection);
	const members = (at: string[]): string[][] =>
		Object.keys((jsonPointer.get(card, pointer(at)) as Tree | undefined) ?? {}).map((key) => [
			...at,
			key,
		]);
	const entries = [[...path, id], ...members(path).slice(0, 3)];
	const titles = collection === "organizations" ? members(["titles"]).slice(0, 4) : [];
	return [
		path,
		// The map of the pronouns is written with `speakToAs` too.
		path.slice(0, 1),
		...entries,
		...entries.flatMap(members),
		[...path, ADDED],
		...(collection === "organizations" ? [["titles"]] : []),
		...titles,
		...titles.map((title) => [...title, "organizationId"]),
	];
}

/** A PatchObject over some of the paths: no path inside another, as section 1.4.3 asks. */
function patchFor(card: Card, collection: IdCollection, id: string): fc.Arbitrary<PatchObject> {
	const written = fc.record({
		tokens: fc.constantFrom(...patchPaths(card, collection, id)),
		// What the Card has there, nothing, or where an Id goes the one under test or another.
		value: fc.constantFrom("same", "null", "id", "other"),
	});
	const other = Object.keys(mapOf(card, collection) ?? {}).find((key) => key !== id) ?? id;
	return fc.array(written, { maxLength: 6 }).map((patches) => {
		const kept: string[][] = [];
		const patch: PatchObject = {};
		for (const { tokens, value } of patches) {
			const isInside = (a: string[], b: string[]) => a.every((token, i) => b[i] === token);
			if (kept.some((other) => isInside(other, tokens) || isInside(tokens, other))) continue;
			kept.push(tokens);
			const current = structuredClone(jsonPointer.get(card, pointer(tokens)));
			const fallback = tokens.at(-1) === ADDED ? { added: true } : null;
			const written = value === "null" ? null : (current ?? fallback);
			const ids = new Map([
				["id", id],
				["other", other],
			]);
			const named = tokens.at(-1) === "organizationId" ? ids.get(value) : undefined;
			patch[pointer(tokens).slice(1)] = named ?? written;
		}
		return patch;
	});
}

const entriesOf = (card: Card): { collection: IdCollection; id: string }[] =>
	COLLECTIONS.flatMap((collection) =>
		Object.keys(mapOf(card, collection) ?? {}).map((id) => ({ collection, id })),
	);

const fixtureCase: fc.Arbitrary<Case> = fc
	.oneof(
		{ weight: 2, arbitrary: fc.constantFrom(...cards.filter((c) => entriesOf(c).length > 0)) },
		{ weight: 1, arbitrary: fc.constant(TWO_ORGANIZATIONS) },
	)
	.chain((card) => fc.constantFrom(...entriesOf(card)).map((entry) => ({ card, ...entry })))
	.chain(({ card, collection, id }) =>
		fc
			.dictionary(fc.constantFrom(...LANGUAGES), patchFor(card, collection, id))
			// A copy each time: the tests change the Card, and shrinking makes it again.
			.map((localizations) => ({
				card: structuredClone({ ...card, localizations }),
				collection,
				id,
			})),
	);

/** The Card as it reads in each of its languages, and with none. */
function views(card: Card): unknown[] {
	// For a language it has no patch for, `localize` answers the Card as it is, patches included.
	const { localizations = {}, ...base } = card;
	return [
		base,
		...Object.keys(localizations).map((language) => {
			const { card: localized, issues } = localize(card, language);
			expect(issues).toEqual([]);
			return localized;
		}),
	];
}

/** What a rename is in a Card that has no patch, written the plain way: the oracle. */
function renamedPlainly(
	view: unknown,
	collection: IdCollection,
	ids: Map<string, string>,
): unknown {
	const copy = structuredClone(view);
	const map = mapOf(copy, collection);
	if (map !== undefined) {
		const entries = Object.entries(map).map(([id, entry]) => [ids.get(id) ?? id, entry]);
		jsonPointer.set(copy, pointer(pathOf(collection)), Object.fromEntries(entries));
	}
	for (const title of titlesOf(copy)) {
		const named = ids.get(title.organizationId as string);
		if (collection === "organizations" && named !== undefined) title.organizationId = named;
	}
	return copy;
}

function removedPlainly(view: unknown, collection: IdCollection, id: string): unknown {
	const copy = structuredClone(view);
	delete mapOf(copy, collection)?.[id];
	for (const title of titlesOf(copy)) {
		if (collection === "organizations" && title.organizationId === id)
			delete title.organizationId;
	}
	return copy;
}

describe("the Ids of the fixture Cards, with localizations made for them", () => {
	test("the fixtures have Cards with entries, and titles that name an organization", () => {
		expect(cards.length).toBeGreaterThan(40);
		const named = cards.flatMap((card) => Object.values(card.titles ?? {}));
		expect(named.some((title) => title.organizationId !== undefined)).toBe(true);
	});

	test("a rename there and back changes nothing, the order of the keys included", () => {
		fc.assert(
			fc.property(fixtureCase, ({ card, collection, id }) => {
				const before = JSON.stringify(card);
				expect(renameId(card, collection, id, FRESH)).toBe(true);
				expect(JSON.stringify(card)).not.toBe(before);
				expect(renameId(card, collection, FRESH, id)).toBe(true);
				expect(JSON.stringify(card)).toBe(before);
			}),
			{ numRuns: 500 },
		);
	});

	test("a renamed Card reads in every language as the Card it was, renamed", () => {
		fc.assert(
			fc.property(fixtureCase, ({ card, collection, id }) => {
				const ids = new Map([[id, FRESH]]);
				const expected = views(card).map((view) => renamedPlainly(view, collection, ids));
				expect(renameId(card, collection, id, FRESH)).toBe(true);
				expect(views(card)).toEqual(expected);
				expect(Object.keys(mapOf(card, collection) ?? {})).toContain(FRESH);
			}),
			{ numRuns: 500 },
		);
	});

	test("so does a Card whose first and last entries swapped their Ids, and twice is never", () => {
		fc.assert(
			fc.property(fixtureCase, ({ card, collection, id }) => {
				const all = Object.keys(mapOf(card, collection) ?? {});
				const other = all.at(all[0] === id ? -1 : 0) ?? id;
				const swap = new Map([
					[id, other],
					[other, id],
				]);
				const before = JSON.stringify(card);
				const expected = views(card).map((view) => renamedPlainly(view, collection, swap));
				expect(renameIds(card, collection, swap)).toBe(true);
				expect(views(card)).toEqual(expected);
				expect(renameIds(card, collection, swap)).toBe(true);
				expect(JSON.stringify(card)).toBe(before);
			}),
			{ numRuns: 500 },
		);
	});

	test("after removeEntry nothing names the Id, in any language", () => {
		fc.assert(
			fc.property(fixtureCase, ({ card, collection, id }) => {
				const expected = views(card).map((view) => removedPlainly(view, collection, id));
				expect(removeEntry(card, collection, id)).toBe(true);
				expect(views(card)).toEqual(expected);
				const entry = `${pointer(pathOf(collection)).slice(1)}/${id}`;
				for (const patch of Object.values(card.localizations ?? {})) {
					for (const [key, value] of Object.entries(patch)) {
						expect(key === entry || key.startsWith(`${entry}/`), key).toBe(false);
						if (collection !== "organizations") continue;
						expect(JSON.stringify(value) ?? "").not.toContain(
							`"organizationId":"${id}"`,
						);
						if (key.endsWith("/organizationId")) expect(value).not.toBe(id);
					}
				}
			}),
			{ numRuns: 500 },
		);
	});
});

describe("renameId and removeEntry on arbitrary input", () => {
	// Among them `a b`, which is no Id: an entry so named stays, and nothing is renamed to it.
	const NAMES = ["a", "b", "a b", "1", "__proto__", "constructor", "toString", "length"];
	const name = fc.constantFrom(...NAMES);
	const map = fc.oneof(
		{ weight: 4, arbitrary: fc.dictionary(name, hostileTree, { maxKeys: 4 }) },
		{ weight: 1, arbitrary: hostileTree },
	);
	const patchKey = fc.oneof(
		fc.constantFrom("phones", "organizations", "titles", "speakToAs", "speakToAs/pronouns"),
		fc
			.tuple(fc.constantFrom("phones", "organizations", "titles", "speakToAs/pronouns"), name)
			.map((tokens) => tokens.join("/")),
		fc.tuple(name, name).map(([title, last]) => `titles/${title}/${last}`),
		name.map((title) => `titles/${title}/organizationId`),
		fc.string(),
	);
	const value = fc.oneof(map, name, fc.record({ pronouns: map, organizationId: name }));
	const hostileCard = fc.oneof(
		{
			weight: 9,
			arbitrary: fc.record(
				{
					phones: map,
					organizations: map,
					titles: fc.dictionary(name, fc.record({ organizationId: name }), {
						maxKeys: 3,
					}),
					speakToAs: fc.record({ pronouns: map }),
					localizations: fc.oneof(
						{
							weight: 9,
							arbitrary: fc.dictionary(
								fc.constantFrom(...LANGUAGES),
								fc.oneof(
									{
										weight: 9,
										arbitrary: fc.dictionary(patchKey, value, { maxKeys: 5 }),
									},
									{ weight: 1, arbitrary: hostileTree },
								),
							),
						},
						{ weight: 1, arbitrary: hostileTree },
					),
				},
				{ requiredKeys: [] },
			),
		},
		{ weight: 1, arbitrary: hostileTree },
	);
	const collection = fc.constantFrom<IdCollection>(
		"phones",
		"organizations",
		"pronouns",
		"titles",
	);
	// JSON.parse makes an own `__proto__` key where fast-check would set a prototype.
	const parsed = hostileCard.map((card) => JSON.parse(JSON.stringify(card)) as Card);

	test("nothing throws or reaches a prototype, and false leaves the value as it was", () => {
		assertHarmless(
			fc.property(parsed, collection, name, name, (card, at, from, to) => {
				const before = JSON.stringify(card);
				const had = Object.hasOwn(mapOf(card, at) ?? {}, to);
				if (renameId(card, at, from, to)) {
					const ids = mapOf(card, at) ?? {};
					expect(to).not.toBe("__proto__");
					expect(to).not.toBe("a b");
					expect(had).toBe(false);
					expect(Object.hasOwn(ids, to)).toBe(true);
					expect(Object.hasOwn(ids, from)).toBe(false);
					expect(Object.getPrototypeOf(ids)).toBe(Object.prototype);
					// An own key that is no Id can be renamed away, and nothing is renamed to it.
					const isUsable = from !== "__proto__" && from !== "a b";
					expect(renameId(card, at, to, from)).toBe(isUsable);
					// The order is not held here: an object lists an Id of digits before the others.
					if (isUsable) expect(jsonEqual(card, JSON.parse(before))).toBe(true);
				} else {
					expect(JSON.stringify(card)).toBe(before);
				}
			}),
			3000,
		);
	});

	test("nor does a rename of several Ids, nor a removal", () => {
		assertHarmless(
			fc.property(
				parsed,
				collection,
				fc.dictionary(name, name),
				name,
				(card, at, ids, id) => {
					const before = JSON.stringify(card);
					if (!renameIds(card, at, new Map(Object.entries(ids)))) {
						expect(JSON.stringify(card)).toBe(before);
					}
					const removed = removeEntry(card, at, id);
					expect(Object.hasOwn(mapOf(card, at) ?? {}, id)).toBe(false);
					if (!removed) return;
					for (const title of titlesOf(card)) {
						if (at === "organizations") {
							expect(title.organizationId).not.toBe(id);
						}
					}
				},
			),
			3000,
		);
	});
});
