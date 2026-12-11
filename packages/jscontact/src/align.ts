// How the entries of two Cards are paired, and the copy of the second that takes the Ids of the
// first: what diffCards and mergeCards share. docs/plan.md, "Match, diff, merge".

import { ID_PREFIXES, type IdCollection, idMapOf, idsInUse, renameIds } from "./ids.js";
import { cloneJson, isRecord } from "./json.js";
import { emailKey, phoneKey, textKey, tokenizer } from "./keys.js";
import { isMap } from "./normalize.js";
import { type ObjectType, PROPERTIES, type Shape, typeOf } from "./schema.js";
import type { Card, Id, Pronouns } from "./types.js";
import { VENDOR_LABEL } from "./vendor.js";

type ObjectTypes = readonly [ObjectType, ...ObjectType[]];

/** A JSON value as one string, the keys of every object sorted. */
function plain(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map((item) => plain(item)).join(",")}]`;
	if (!isRecord(value)) return JSON.stringify(value);
	const members = Object.keys(value)
		.sort()
		.map((key) => `${JSON.stringify(key)}:${plain(value[key])}`);
	return `{${members.join(",")}}`;
}

/** A property that holds a map or an object: one with nothing in it is the same as none. */
function holdsMembers(shape: Shape | undefined): boolean {
	return isMap(shape) || (typeof shape === "object" && "object" in shape);
}

function canonicalObject(value: unknown, types: ObjectTypes): string {
	if (!isRecord(value)) return plain(value);
	const shapes = PROPERTIES[typeOf(value, types)];
	const members: string[] = [];
	for (const name of Object.keys(value).sort()) {
		// An `@type` that repeats what the schema says is none.
		if (name === "@type" && value[name] === types[0]) continue;
		const shape = Object.hasOwn(shapes, name) ? shapes[name] : undefined;
		const text = canonical(value[name], shape);
		if (!(holdsMembers(shape) && text === "{}")) {
			members.push(`${JSON.stringify(name)}:${text}`);
		}
	}
	return `{${members.join(",")}}`;
}

/**
 * One string per value of a valid Card. Two values have the same one when nothing tells them
 * apart but the order of their keys, an `@type` the schema implies, an empty map or object.
 */
export function canonical(value: unknown, shape?: Shape): string {
	const isShaped = typeof shape === "object";
	if (isShaped && "object" in shape) return canonicalObject(value, shape.object);
	if (isShaped && "list" in shape && Array.isArray(value)) {
		return `[${value.map((item) => canonicalObject(item, [shape.list])).join(",")}]`;
	}
	if (isShaped && "map" in shape && isRecord(value)) {
		const entries = Object.keys(value)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${canonicalObject(value[key], [shape.map])}`);
		return `{${entries.join(",")}}`;
	}
	return plain(value);
}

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
	addresses: ({ components = [], full }) => {
		const values = components
			.filter(({ kind }) => kind !== "separator")
			.map(({ value }) => textKey(value))
			.filter((value) => value !== "");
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
	const pairs = new Map<Id, Id>();
	if (Object.keys(a).length === 0 || Object.keys(b).length === 0) return pairs;
	const shape = entryShape(collection);
	const identity = IDENTITIES[collection] as Identity<unknown>;
	const paired = new Set<Id>();
	for (const keyOf of [(entry: unknown) => canonical(entry, shape), identity]) {
		// A note or a picture may be long: no `Map` is keyed by it (`tokenizer`).
		const tokenOf = tokenizer();
		const keyed = (map: IdMap, isPaired: (id: Id) => boolean): [Id, string][] =>
			Object.entries(map).flatMap(([id, entry]): [Id, string][] => {
				const key = isPaired(id) ? undefined : keyOf(entry);
				return key === undefined ? [] : [[id, tokenOf(key)]];
			});
		// Last first: `pop` then gives the entries of one key in map order, at no cost.
		const waiting = Map.groupBy(keyed(b, (id) => pairs.has(id)).reverse(), ([, key]) => key);
		for (const [id, key] of keyed(a, (id) => paired.has(id))) {
			const [match] = waiting.get(key)?.pop() ?? [];
			if (match === undefined) continue;
			pairs.set(match, id);
			paired.add(id);
		}
	}
	return pairs;
}

/**
 * The Id each Id in use in `b` takes: the one of the entry of `a` it is paired with, else its
 * own while that binds it to nothing of `a`, else the next of a counter that never goes back.
 */
function alignedIds(a: Card, b: Card, collection: IdCollection): Map<Id, Id> {
	const entriesA = idMapOf(a, collection) ?? {};
	const entriesB = idMapOf(b, collection) ?? {};
	const ids = pairEntries(entriesA, entriesB, collection);
	const usedA = idsInUse(a, collection);
	const usedB = idsInUse(b, collection);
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
		// A whole map at once: an Id at a time cannot swap two.
		if (!renameIds(copy, collection, alignedIds(a, copy, collection))) {
			throw new Error(`alignCards: the Ids of ${collection} cannot be those of a valid Card`);
		}
	}
	return copy;
}
