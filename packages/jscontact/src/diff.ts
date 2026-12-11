// The changes from one Card to another, their entries paired by content and not by Id: read
// off the property table as the validator reads it. docs/plan.md, "Match, diff, merge".

import { alignCards, canonical } from "./align.js";
import { escapeToken, isRecord, jsonEqual, member } from "./json.js";
import { tokenizer } from "./keys.js";
import { isMap } from "./normalize.js";
import { type ObjectType, PROPERTIES, type Shape, typeOf } from "./schema.js";
import type { Card } from "./types.js";

export interface Change {
	/** JSON Pointer from the root of the Card: into A, or for what only B has into their merge. */
	path: string;
	op: "add" | "remove" | "replace";
	/** The value of A: itself in a diff, a copy in a conflict of a merge; an `add` has none. */
	before?: unknown;
	/** The value of B, in a copy of B that has the Ids of A; a `remove` has none. */
	after?: unknown;
}

export interface DiffOptions {
	/** JSON Pointers into A: a change at or under one is left out. `["/updated"]` by default. */
	ignore?: readonly string[];
}

const DEFAULT_IGNORE: readonly string[] = ["/updated"];

export type ObjectTypes = readonly [ObjectType, ...ObjectType[]];
type Side = Readonly<Record<string, unknown>>;

/**
 * What `b` adds to, removes from and replaces in `a`, both valid Cards and neither changed. An
 * entry of an Id map is compared with the one of the same content, whatever the Id of each.
 */
export function diffCards(a: Card, b: Card, opts: DiffOptions = {}): Change[] {
	const changes: Change[] = [];
	diffEntry(a, alignCards(a, b), ["Card"], "", changes);
	const ignored = new Set(opts.ignore ?? DEFAULT_IGNORE);
	return changes.filter(({ path }) => !isIgnored(path, ignored));
}

function isIgnored(path: string, ignored: ReadonlySet<string>): boolean {
	for (let end = path.indexOf("/", 1); end !== -1; end = path.indexOf("/", end + 1)) {
		if (ignored.has(path.slice(0, end))) return true;
	}
	return ignored.has(path) || ignored.has("");
}

/** What a property holds on each side, `undefined` for the side that has none. */
function diffValue(
	a: unknown,
	b: unknown,
	shape: Shape | undefined,
	path: string,
	changes: Change[],
): void {
	// No map, no object and no `vCardProps` are empty ones: the other is told by its members.
	const [mapA, mapB] = [a ?? {}, b ?? {}];
	const [listA, listB] = [a ?? [], b ?? []];
	const isObject = typeof shape === "object" && "object" in shape;
	const isList = typeof shape === "object" && "list" in shape;
	if (shape === "jCardProps" && Array.isArray(listA) && Array.isArray(listB)) {
		diffProps(listA, listB, path, changes);
	} else if (isMap(shape) && isRecord(mapA) && isRecord(mapB)) {
		const isOfObjects = typeof shape === "object" && "map" in shape;
		diffMap(mapA, mapB, isOfObjects ? [shape.map] : undefined, path, changes);
	} else if (isObject && isRecord(mapA) && isRecord(mapB)) {
		diffObject(mapA, mapB, shape.object, path, changes);
	} else if (isList && Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
		for (const [index, item] of a.entries()) {
			diffEntry(item, b[index], [shape.list], `${path}/${index}`, changes);
		}
	} else {
		diffSingle(a, b, path, changes);
	}
}

/** One value against another: the change that tells them apart, when one does. */
export function diffSingle(a: unknown, b: unknown, path: string, changes: Change[]): void {
	if (jsonEqual(a, b)) return;
	if (a === undefined) changes.push({ path, op: "add", after: b });
	else if (b === undefined) changes.push({ path, op: "remove", before: a });
	else changes.push({ path, op: "replace", before: a, after: b });
}

/** An entry of a map, an element of a list: by member, or one change when a side has none. */
function diffEntry(
	a: unknown,
	b: unknown,
	types: ObjectTypes,
	path: string,
	changes: Change[],
): void {
	if (isRecord(a) && isRecord(b)) diffObject(a, b, types, path, changes);
	else diffSingle(a, b, path, changes);
}

/** The properties two objects hold: those of the table in its order, then the others by name. */
export function heldNames(shapes: Readonly<Record<string, Shape>>, a: Side, b: Side): string[] {
	const isHeld = (name: string) => Object.hasOwn(a, name) || Object.hasOwn(b, name);
	const unknown = [...new Set([...Object.keys(a), ...Object.keys(b)])]
		.filter((name) => !Object.hasOwn(shapes, name))
		.sort();
	return [...Object.keys(shapes).filter(isHeld), ...unknown];
}

/** Member by member, in the order of `heldNames`. */
function diffObject(a: Side, b: Side, types: ObjectTypes, path: string, changes: Change[]): void {
	// One type for both: entries are paired with their date, the one object of several types.
	const shapes = PROPERTIES[typeOf(a, types)];
	for (const name of heldNames(shapes, a, b)) {
		// An `@type` that repeats what the schema says is none.
		const read = (side: Side): unknown => {
			const value = member(side, name);
			return name === "@type" && value === types[0] ? undefined : value;
		};
		const shape = Object.hasOwn(shapes, name) ? shapes[name] : undefined;
		diffValue(read(a), read(b), shape, `${path}/${escapeToken(name)}`, changes);
	}
}

/**
 * Key by key, the keys of A in their order and then those only B has. The members are entries
 * of `types`, or values when it is undefined.
 */
function diffMap(
	a: Side,
	b: Side,
	types: ObjectTypes | undefined,
	path: string,
	changes: Change[],
): void {
	const onlyB = Object.keys(b).filter((key) => !Object.hasOwn(a, key));
	for (const key of [...Object.keys(a), ...onlyB]) {
		const at = `${path}/${escapeToken(key)}`;
		if (types === undefined) diffSingle(member(a, key), member(b, key), at, changes);
		else diffEntry(member(a, key), member(b, key), types, at, changes);
	}
}

export function tally(keys: readonly string[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
	return counts;
}

/** Takes one of `key` out of the tally; false when none is left. */
export function take(counts: Map<string, number>, key: string): boolean {
	const count = counts.get(key) ?? 0;
	if (count > 0) counts.set(key, count - 1);
	return count > 0;
}

/** `vCardProps` as a multiset: an entry is there or not, equal ones going first with first. */
function diffProps(
	a: readonly unknown[],
	b: readonly unknown[],
	path: string,
	changes: Change[],
): void {
	// An entry may be long: no `Map` is keyed by it (`tokenizer`).
	const tokenOf = tokenizer();
	const keysA = a.map((entry) => tokenOf(canonical(entry)));
	const keysB = b.map((entry) => tokenOf(canonical(entry)));
	const inB = tally(keysB);
	for (const [index, key] of keysA.entries()) {
		if (!take(inB, key))
			changes.push({ path: `${path}/${index}`, op: "remove", before: a[index] });
	}
	// What only B has goes after the entries of A: where a merge adds it.
	const inA = tally(keysA);
	let place = a.length;
	for (const [index, key] of keysB.entries()) {
		if (take(inA, key)) continue;
		changes.push({ path: `${path}/${place}`, op: "add", after: b[index] });
		place += 1;
	}
}
