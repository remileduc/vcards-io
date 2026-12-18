// The changes from one Card to another, their entries paired by content and not by Id: read
// off the property table as the validator reads it. docs/plan.md, "Match, diff, merge".

import { alignCards, RECORD } from "./align.js";
import { canonical } from "./canonical.js";
import { escapeToken, isRecord, jsonEqual, member } from "./json.js";
import { pairFirst } from "./keys.js";
import {
	defaultsOf,
	heldNames,
	isImpliedType,
	isMap,
	isUnordered,
	type ObjectTypes,
	PROPERTIES,
	type Shape,
	shapeOf,
	typeOf,
} from "./schema.js";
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
	/** JSON Pointers into A: a change at or under one is left out. The record by default. */
	ignore?: readonly string[];
}

const DEFAULT_IGNORE: readonly string[] = RECORD.map((name) => `/${name}`);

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

/** Member by member, in the order of `heldNames`. */
function diffObject(a: Side, b: Side, types: ObjectTypes, path: string, changes: Change[]): void {
	// One type for both: entries are paired with their date, the one object of several types.
	const shapes = PROPERTIES[typeOf(a, types)];
	const defaults = defaultsOf(types);
	for (const name of heldNames(shapes, a, b)) {
		const read = (side: Side): unknown => {
			// A property left to its default says what the default says.
			const value = member(side, name) ?? member(defaults, name);
			return isImpliedType(name, value, types) ? undefined : value;
		};
		const shape = shapeOf(shapes, name);
		const isSet = isUnordered(a, name) && isUnordered(b, name);
		const [before, after] = isSet ? inOrderOf(read(a), read(b), shape) : [read(a), read(b)];
		diffValue(before, after, shape, `${path}/${escapeToken(name)}`, changes);
	}
}

/**
 * Two lists read as sets, the second in the order of the first: an item of B stands where
 * the equal item of A stands, first with first, and the others where a place is left.
 */
function inOrderOf(a: unknown, b: unknown, shape: Shape | undefined): [unknown, unknown] {
	const isList = typeof shape === "object" && "list" in shape;
	if (!isList || !Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return [a, b];
	const keyOf = ([, item]: readonly [number, unknown]) =>
		canonical(item, { object: [shape.list] });
	const { pairs, onlyA, onlyB } = pairFirst([...a.entries()], [...b.entries()], keyOf);
	const placed: unknown[] = [];
	for (const [[index], [, item]] of pairs) placed[index] = item;
	for (const [at, [index]] of onlyA.entries()) placed[index] = onlyB[at]?.[1];
	return [a, placed];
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

/** The property a `vCardProps` entry is of, whatever the case it is written in. */
function propertyOf([, entry]: readonly [number, unknown]): string | undefined {
	const name: unknown = Array.isArray(entry) ? entry[0] : undefined;
	return typeof name === "string" ? name.toLowerCase() : undefined;
}

/**
 * `vCardProps` as a multiset: equal entries go first with first. Of what is left, an entry of
 * each side of one property is that entry replaced, first with first too.
 */
function diffProps(
	a: readonly unknown[],
	b: readonly unknown[],
	path: string,
	changes: Change[],
): void {
	const unequal = pairFirst([...a.entries()], [...b.entries()], ([, entry]) => canonical(entry));
	// What only B has goes after the entries of A, where a merge adds it: a replaced one too.
	const placed = unequal.onlyB.map(([, after], place): [number, unknown] => [
		a.length + place,
		after,
	]);
	const { pairs, onlyB } = pairFirst(unequal.onlyA, placed, propertyOf);
	const replaced = new Map(pairs.map(([[index], [, after]]) => [index, after]));
	for (const [index, before] of unequal.onlyA) {
		const at = `${path}/${index}`;
		if (replaced.has(index)) {
			changes.push({ path: at, op: "replace", before, after: replaced.get(index) });
		} else {
			changes.push({ path: at, op: "remove", before });
		}
	}
	for (const [index, after] of onlyB)
		changes.push({ path: `${path}/${index}`, op: "add", after });
}
