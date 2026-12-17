// How the entries of two Cards are paired, and the copy of the second that takes the Ids of the
// first: what diffCards and mergeCards share. docs/plan.md, "Match, diff, merge".

import { canonical } from "./canonical.js";
import { ID_PREFIXES, type IdCollection, idMapOf, idsInUse, renameIds } from "./ids.js";
import { cloneJson } from "./json.js";
import { emailKey, pairFirst, phoneKey, textKey } from "./keys.js";
import { PROPERTIES, type Shape } from "./schema.js";
import type { Card, Id, Pronouns } from "./types.js";
import { VENDOR_LABEL } from "./vendor.js";

/** The record of the Card, not of the contact: what a store and a file of one contact differ by. */
export const RECORD: readonly string[] = ["version", "uid", "created", "updated", "prodId"];

/** What says two entries are one thing written differently; undefined when nothing does. */
type Identity<Entry> = (entry: Entry) => string | undefined;

type Entry<C extends IdCollection> = C extends "pronouns"
	? Pronouns
	: NonNullable<Card[Exclude<C, "pronouns">]>[Id];

const parts = (...values: string[]): string => JSON.stringify(values);
const orNone = (key: string): string | undefined => (key === "" ? undefined : key);
const byUri: Identity<{ uri?: string }> = ({ uri = "" }) => (uri.trim() === "" ? undefined : uri);

const { date: DATE } = PROPERTIES.Anniversary;

/** The identity of an entry of each Id map: the table of docs/plan.md, "Aligning the entries". */
const IDENTITIES: { readonly [C in IdCollection]: Identity<Entry<C>> } = {
	addresses: ({ components = [], full, isOrdered }) => {
		const values = components
			.filter(({ kind }) => kind !== "separator")
			.map(({ value }) => textKey(value))
			.filter((value) => value !== "");
		// As the diff reads them: a set, where the Address states no order.
		if (isOrdered !== true) values.sort();
		if (values.length > 0) return parts("components", ...values);
		return textKey(full) === "" ? undefined : parts("full", textKey(full));
	},
	anniversaries: (anniversary) =>
		parts(
			anniversary.kind,
			textKey(anniversary[VENDOR_LABEL]),
			canonical(anniversary.date, DATE),
		),
	calendars: byUri,
	cryptoKeys: byUri,
	directories: byUri,
	emails: ({ address }) => orNone(emailKey(address)),
	links: byUri,
	media: byUri,
	nicknames: ({ name }) => orNone(textKey(name)),
	notes: ({ note }) => orNone(textKey(note)),
	onlineServices: ({ uri = "", service, user }) => {
		if (uri.trim() !== "") return parts("uri", uri);
		const named = parts("user", textKey(service), textKey(user));
		return named === parts("user", "", "") ? undefined : named;
	},
	organizations: ({ name, units = [] }) => {
		if (textKey(name) !== "") return parts("name", textKey(name));
		const names = units.map((unit) => textKey(unit.name));
		return names.some((unit) => unit !== "") ? parts("units", ...names) : undefined;
	},
	personalInfo: ({ kind, value }) =>
		textKey(value) === "" ? undefined : parts(kind, textKey(value)),
	phones: ({ number }) => orNone(phoneKey(number)),
	preferredLanguages: ({ language }) => orNone(language.trim().toLowerCase()),
	pronouns: ({ pronouns }) => orNone(textKey(pronouns)),
	schedulingAddresses: byUri,
	titles: ({ name, kind = "title" }) =>
		textKey(name) === "" ? undefined : parts(textKey(name), kind),
};

/** What the property table says an entry of the Id map is. */
function entryShape(collection: IdCollection): Shape | undefined {
	const holder = collection === "pronouns" ? PROPERTIES.SpeakToAs : PROPERTIES.Card;
	const shape = holder[collection];
	return typeof shape === "object" && "map" in shape ? { object: [shape.map] } : undefined;
}

type IdMap = Readonly<Record<Id, unknown>>;

/**
 * The entry of `a` each entry of `b` goes with, by their Ids. Two steps, each one to one and in
 * map order: entries of equal value, then of the same identity. Never by Id: it is a position.
 */
function pairEntries(a: IdMap, b: IdMap, collection: IdCollection): Map<Id, Id> {
	const ids = new Map<Id, Id>();
	const shape = entryShape(collection);
	const identity = IDENTITIES[collection] as Identity<unknown>;
	let left: { a: readonly [Id, unknown][]; b: readonly [Id, unknown][] } = {
		a: Object.entries(a),
		b: Object.entries(b),
	};
	for (const keyOf of [(entry: unknown) => canonical(entry, shape), identity]) {
		const { pairs, onlyA, onlyB } = pairFirst(left.a, left.b, ([, entry]) => keyOf(entry));
		for (const [[id], [match]] of pairs) ids.set(match, id);
		left = { a: onlyA, b: onlyB };
	}
	return ids;
}

/**
 * The Id each Id in use in `b` takes: the one of the entry of `a` it is paired with, else its
 * own while that binds it to nothing of `a`, else the next of a counter that never goes back.
 */
function alignedIds(a: Card, b: Card, collection: IdCollection): Map<Id, Id> {
	const usedB = idsInUse(b, collection);
	// Most maps of a contact are empty: where B says no Id, A is not read at all.
	if (usedB.size === 0) return new Map();
	const entriesA = idMapOf(a, collection) ?? {};
	const entriesB = idMapOf(b, collection) ?? {};
	const ids = pairEntries(entriesA, entriesB, collection);
	const usedA = idsInUse(a, collection);
	let count = 0;
	const next = (): Id => {
		let id: Id;
		do {
			count += 1;
			id = `${ID_PREFIXES[collection]}${count}`;
		} while (usedA.has(id) || usedB.has(id));
		return id;
	};
	for (const id of usedB) {
		if (ids.has(id)) continue;
		// An entry must not be what a patch or a Title of A names; an Id that only a patch or
		// a Title of B names must not be an entry of A. Two such Ids bind nothing: both stay.
		const isBound = Object.hasOwn(entriesB, id) ? usedA.has(id) : Object.hasOwn(entriesA, id);
		ids.set(id, isBound ? next() : id);
	}
	return ids;
}

// A Title names its organization: two titles are of equal value only once B says the Id of A.
const COLLECTIONS: readonly IdCollection[] = [
	"organizations",
	...(Object.keys(ID_PREFIXES) as IdCollection[]).filter((name) => name !== "organizations"),
];

/**
 * A copy of `b` whose entries have the Ids of the entries of `a` they are paired with, what
 * names them following: an entry of it and one of `a` have one Id when, only when, they pair.
 */
export function alignCards(a: Card, b: Card): Card {
	const copy = cloneJson(b);
	for (const collection of COLLECTIONS) {
		const ids = alignedIds(a, copy, collection);
		// A whole map at once: an Id at a time cannot swap two.
		if (ids.size > 0 && !renameIds(copy, collection, ids)) {
			throw new Error(`alignCards: the Ids of ${collection} cannot be those of a valid Card`);
		}
	}
	return copy;
}
