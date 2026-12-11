// Ids and uids. An Id is never random: the same input gives the same Card, see
// docs/decisions.md, "Ids are deterministic".

import { define, escapeToken, isRecord } from "./json.js";
import { parse } from "./pointer.js";
import type { Card, Id } from "./types.js";

const ID = /^[A-Za-z0-9_-]{1,255}$/;

/** Whether a string is an Id: 1 to 255 characters of `A-Za-z0-9`, `-` and `_` (section 1.4.1). */
export function isId(value: string): boolean {
	return ID.test(value);
}

// Short enough that the number never takes the Id past its 255 characters. No digit first:
// an object lists its digit-only keys in numeric order, before the others.
const ID_PREFIX = /^[A-Za-z_-][A-Za-z0-9_-]{0,199}$/;

/** The smallest unused `<prefix><n>` of a map, counting from 1: `p1`, `p2`, as RFC 9553 writes. */
export function nextId(map: Readonly<Record<string, unknown>> | undefined, prefix: string): Id {
	if (!ID_PREFIX.test(prefix)) {
		throw new RangeError(`nextId: ${JSON.stringify(prefix)} cannot start an Id`);
	}
	let n = 1;
	while (map !== undefined && Object.hasOwn(map, `${prefix}${n}`)) n++;
	return `${prefix}${n}`;
}

/**
 * The Id maps of a Card, each with the prefix of the Ids generated for it: `tel1`, `tel2`.
 * `pronouns` is the one of `speakToAs`. An Id says nothing of its map: never read one back.
 */
export const ID_PREFIXES = {
	addresses: "adr",
	anniversaries: "date",
	calendars: "cal",
	cryptoKeys: "key",
	directories: "dir",
	emails: "email",
	links: "link",
	media: "media",
	nicknames: "nick",
	notes: "note",
	onlineServices: "os",
	organizations: "org",
	personalInfo: "info",
	phones: "tel",
	preferredLanguages: "lang",
	pronouns: "pron",
	schedulingAddresses: "sched",
	titles: "title",
} as const;
export type IdCollection = keyof typeof ID_PREFIXES;

/** A place that holds a value: a key of a record. */
type Slot = [parent: Record<string, unknown>, key: string];

/** A patch at or under an entry: the tokens of its key say the Id right after the map. */
interface PatchPath {
	patch: Record<string, unknown>;
	key: string;
	id: Id;
	tokens: string[];
}

/** Every place of a Card that says an Id of one collection. */
interface IdSites {
	/** How many tokens lead from the Card to the Id map. */
	depth: number;
	/** The Id map of the Card itself. */
	own: Record<string, unknown> | undefined;
	/** That map and each one a localization writes whole; a set, were one object held twice. */
	maps: Set<Record<string, unknown>>;
	/** Each value that is an Id of the collection, in the Card or written by a patch. */
	references: Slot[];
	patchPaths: PatchPath[];
	patches: Set<Record<string, unknown>>;
}

const ANY = "*";

/** Where an Id is held as a value, by the map it names. */
const REFERENCES: Partial<Record<IdCollection, readonly string[]>> = {
	organizations: ["titles", ANY, "organizationId"],
};

const held = ([parent, key]: Slot): unknown => parent[key];

/** The places `pattern` leads to from the value of `slot`: the slot itself for no pattern. */
function descend(slot: Slot, pattern: readonly string[]): Slot[] {
	let slots = [slot];
	for (const token of pattern) {
		slots = slots.flatMap((from) => {
			const record = held(from);
			if (!isRecord(record)) return [];
			const keys = token === ANY ? Object.keys(record) : [token];
			return keys
				.filter((key) => Object.hasOwn(record, key))
				.map((key): Slot => [record, key]);
		});
	}
	return slots;
}

/** The same in what a patch at `tokens` writes: nothing when it writes elsewhere or deeper. */
function written(slot: Slot, tokens: readonly string[], pattern: readonly string[]): Slot[] {
	const isOnPattern = tokens.every((token, i) => pattern[i] === ANY || pattern[i] === token);
	return isOnPattern ? descend(slot, pattern.slice(tokens.length)) : [];
}

function patchObjects(card: Card): Set<Record<string, unknown>> {
	const localizations: unknown = isRecord(card) ? card.localizations : undefined;
	return new Set(isRecord(localizations) ? Object.values(localizations).filter(isRecord) : []);
}

/** Undefined for what is no Id map: a caller may have read `collection` off a path. */
function findSites(card: Card, collection: IdCollection): IdSites | undefined {
	if (!Object.hasOwn(ID_PREFIXES, collection)) return undefined;
	const path = collection === "pronouns" ? ["speakToAs", "pronouns"] : [collection];
	const reference = REFERENCES[collection];
	const root: Slot = [{ card }, "card"];
	const own = descend(root, path).map(held).find(isRecord);
	const maps = new Set(own === undefined ? [] : [own]);
	const references = reference === undefined ? [] : descend(root, reference);
	const patchPaths: PatchPath[] = [];
	const patches = patchObjects(card);
	const heads = [path[0], reference?.[0]].filter((head) => head !== undefined);
	for (const patch of patches) {
		for (const key of Object.keys(patch)) {
			// Parsing is the cost of a Card of many patches: no other key can say an Id.
			if (!heads.some((head) => key.startsWith(head))) continue;
			const tokens = parse(`/${key}`);
			if (tokens === undefined) continue;
			for (const map of written([patch, key], tokens, path).map(held)) {
				if (isRecord(map)) maps.add(map);
			}
			// Not spread into `push`: a patch may write more Titles than a call takes arguments.
			for (const slot of written([patch, key], tokens, reference ?? []))
				references.push(slot);
			const id = tokens[path.length];
			if (id !== undefined && path.every((token, i) => tokens[i] === token)) {
				patchPaths.push({ patch, key, id, tokens });
			}
		}
	}
	return { depth: path.length, own, maps, references, patchPaths, patches };
}

/** Renames the keys of a record in place, each staying where it stands among the others. */
function rekey(record: Record<string, unknown>, renamed: (key: string) => string): void {
	const entries = Object.entries(record);
	if (entries.every(([key]) => renamed(key) === key)) return;
	for (const [key] of entries) delete record[key];
	// Not assignments: an own `__proto__` key has to stay data.
	for (const [key, value] of entries) define(record, renamed(key), value);
}

/** The Ids the places found say, those of the entries of the Card first, in map order. */
function saidIds(sites: IdSites, named: readonly unknown[]): Set<Id> {
	const ids = new Set([...sites.maps].flatMap((map) => Object.keys(map)));
	for (const { id } of sites.patchPaths) ids.add(id);
	// A reference to no entry is in use too: an entry given its Id would be bound to it.
	for (const id of named) {
		if (typeof id === "string") ids.add(id);
	}
	return ids;
}

/** The Id map of a collection, which a Card may not have. */
export function idMapOf(
	card: Card,
	collection: IdCollection,
): Readonly<Record<Id, unknown>> | undefined {
	return collection === "pronouns" ? card.speakToAs?.pronouns : card[collection];
}

/**
 * Every Id of a collection in use in a Card: those of its entries first, in map order, then the
 * ones only a localization patch or an `organizationId` names.
 */
export function idsInUse(card: Card, collection: IdCollection): Set<Id> {
	const sites = findSites(card, collection);
	return sites === undefined ? new Set() : saidIds(sites, sites.references.map(held));
}

function renameSites(sites: IdSites, ids: ReadonlyMap<Id, Id>): boolean {
	const renamed = (id: string): string => ids.get(id) ?? id;
	// Read before any is written: a Title the Card holds twice is found twice, renamed once.
	const named = sites.references.map(held);
	const taken = new Set<Id>();
	for (const id of saidIds(sites, named)) {
		const to = renamed(id);
		if (to !== id && (!isId(to) || to === "__proto__")) return false;
		if (taken.has(to)) return false;
		taken.add(to);
	}

	for (const map of sites.maps) rekey(map, renamed);
	for (const [index, [parent, key]] of sites.references.entries()) {
		const id = named[index];
		if (typeof id === "string") parent[key] = renamed(id);
	}
	for (const [patch, paths] of Map.groupBy(sites.patchPaths, ({ patch }) => patch)) {
		const keys = new Map(
			paths.map(({ key, id, tokens }) => [
				key,
				tokens.with(sites.depth, renamed(id)).map(escapeToken).join("/"),
			]),
		);
		rekey(patch, (key) => keys.get(key) ?? key);
	}
	return true;
}

/**
 * Gives entries of one Id map other Ids, all at once: two entries can so swap theirs. `ids`
 * says the new Id of each entry renamed. False, with nothing changed, as `renameId`.
 */
export function renameIds(card: Card, collection: IdCollection, ids: ReadonlyMap<Id, Id>): boolean {
	const sites = findSites(card, collection);
	return sites !== undefined && renameSites(sites, ids);
}

/**
 * Gives an entry another Id in place, with what names it: `organizationId`, localization patches.
 * False, nothing changed, when no entry is `from` or `to` is no Id, `__proto__` or in use.
 */
export function renameId(card: Card, collection: IdCollection, from: Id, to: Id): boolean {
	const sites = findSites(card, collection);
	if (sites?.own === undefined || !Object.hasOwn(sites.own, from)) return false;
	return from !== to && renameSites(sites, new Map([[from, to]]));
}

/**
 * Deletes an entry of an Id map in place, with what names it: each `organizationId` that says
 * its Id and the localization patches at or under it. False when the map has no such entry.
 */
export function removeEntry(card: Card, collection: IdCollection, id: Id): boolean {
	const sites = findSites(card, collection);
	if (sites?.own === undefined || !Object.hasOwn(sites.own, id)) return false;
	for (const map of sites.maps) delete map[id];
	for (const [parent, key] of sites.references) {
		if (parent[key] !== id) continue;
		// A patch that is the reference removes it: without it the language reads the Card's.
		if (sites.patches.has(parent)) parent[key] = null;
		else delete parent[key];
	}
	for (const { patch, key, id: named } of sites.patchPaths) {
		if (named === id) delete patch[key];
	}
	return true;
}

/** A new `urn:uuid:` uid. Only the app calls it: a library never invents a uid (RFC 9982). */
export function newUid(): string {
	return `urn:uuid:${crypto.randomUUID()}`;
}
