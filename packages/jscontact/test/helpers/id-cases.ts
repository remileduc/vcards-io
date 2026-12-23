import * as fc from "fast-check";
import {
	type Card,
	ID_PREFIXES,
	type IdCollection,
	jsonPointer,
	type PatchObject,
} from "../../src/index.js";
import { readFixtureCards } from "./fixtures.js";

export type Tree = Record<string, unknown>;

export const COLLECTIONS = Object.keys(ID_PREFIXES) as IdCollection[];
export const LANGUAGES = ["fr", "ja"];
/** An Id no fixture has: the one of the entry a patch adds. */
const ADDED = "added-0";

export const pathOf = (collection: IdCollection): string[] =>
	collection === "pronouns" ? ["speakToAs", "pronouns"] : [collection];
export const pointer = (tokens: string[]): string =>
	tokens.map((token) => `/${jsonPointer.escape(token)}`).join("");
export function mapOf(card: unknown, collection: IdCollection): Tree | undefined {
	const map = jsonPointer.get(card, pointer(pathOf(collection)));
	return typeof map === "object" && map !== null && !Array.isArray(map)
		? (map as Tree)
		: undefined;
}

/** A fixture Card that has an entry, the map and the Id of one, and localizations made for it. */
export interface Case {
	card: Card;
	collection: IdCollection;
	id: string;
}

/** What no tracked fixture has: two organizations, titles that name each, pronouns. */
export const TWO_ORGANIZATIONS: Card = {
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

export const fixtureCards = readFixtureCards();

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

export const entriesOf = (card: Card): { collection: IdCollection; id: string }[] =>
	COLLECTIONS.flatMap((collection) =>
		Object.keys(mapOf(card, collection) ?? {}).map((id) => ({ collection, id })),
	);

export const fixtureCase: fc.Arbitrary<Case> = fc
	.oneof(
		{
			weight: 2,
			arbitrary: fc.constantFrom(...fixtureCards.filter((c) => entriesOf(c).length > 0)),
		},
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
