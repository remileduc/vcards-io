// Two Cards that are one contact made into one: the union of what both hold, A first, and a
// conflict for each single value they do not agree on. docs/plan.md, "Match, diff, merge".

import { alignCards, RECORD } from "./align.js";
import { canonical, canonicalMember } from "./canonical.js";
import { type Change, diffSingle } from "./diff.js";
import type { CardIssue } from "./issues.js";
import { cloneJson, define, escapeToken, isRecord, member } from "./json.js";
import { pairFirst } from "./keys.js";
import {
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
import { validateCard } from "./validate.js";

export interface MergeOptions {
	/** The side a conflict keeps, `"a"` by default. */
	prefer?: "a" | "b";
}

export interface MergeResult {
	/** The merged Card, which shares nothing with `a` or `b`; null when the validator refuses it. */
	card: Card | null;
	/** Each value they disagree on, a `replace` from `a` to `b`: `card` has the preferred one. */
	conflicts: Change[];
	/** The errors of the validator when `card` is null, none otherwise. */
	issues: CardIssue[];
}

type Node = Record<string, unknown>;
type Side = Readonly<Node>;

interface Merge {
	preferred: "a" | "b";
	conflicts: Change[];
}

/**
 * One Card of two that are the same contact, both valid and neither changed. Entries, sets and
 * maps are united, those of `a` first; a value that differs is kept from one side and told.
 */
export function mergeCards(a: Card, b: Card, opts: MergeOptions = {}): MergeResult {
	const { prefer = "a" } = opts;
	if (prefer !== "a" && prefer !== "b") {
		throw new RangeError(`mergeCards: prefer is "a" or "b", not ${String(prefer)}`);
	}
	const merge: Merge = { preferred: prefer, conflicts: [] };
	// A copy of B no one else holds: what the merged Card takes from it needs no other copy.
	const theirs: Node = { ...alignCards(a, b) };
	// The record is A's, B's where A has none, never a conflict.
	for (const name of RECORD) {
		if (Object.hasOwn(a, name)) delete theirs[name];
	}
	const merged: Node = { ...cloneJson(a) };
	mergeObject(merged, theirs, ["Card"], "", merge);
	// Two Cards under the cap of the validator can make one over it, which no backup reads back.
	const { card, issues } = validateCard(merged);
	return { card, conflicts: merge.conflicts, issues };
}

/** Member by member into `ours`, the copy of an object of A that `theirs` of B goes with. */
function mergeObject(
	ours: Node,
	theirs: Side,
	types: ObjectTypes,
	path: string,
	merge: Merge,
): void {
	const shapes = PROPERTIES[typeOf(ours, types)];
	for (const name of heldNames(shapes, ours, theirs)) {
		const value = member(theirs, name);
		const at = `${path}/${escapeToken(name)}`;
		if (value === undefined || isImpliedType(name, value, types)) {
			// Nothing to take: B has none, or an `@type` that repeats what the schema says.
		} else if (!Object.hasOwn(ours, name)) {
			define(ours, name, value);
		} else {
			mergeValue(ours, name, value, shapeOf(shapes, name), at, merge);
		}
	}
}

/** Whether two objects of one type, a Name or an Address, both have `components` that differ. */
function isSplit(mine: Side, theirs: Side, types: ObjectTypes): boolean {
	const { components } = PROPERTIES[typeOf(mine, types)];
	const [ours, other] = [member(mine, "components"), member(theirs, "components")];
	if (components === undefined || ours === undefined || other === undefined) return false;
	// Read as the diff reads them: a set where neither side states an order, a list otherwise.
	if (!isUnordered(mine, "components") || !isUnordered(theirs, "components")) {
		return canonical(ours, components) !== canonical(other, components);
	}
	return (
		canonicalMember(mine, "components", types) !== canonicalMember(theirs, "components", types)
	);
}

/** A property both sides hold, `ours` having the one of A: united or one value, by the table. */
function mergeValue(
	ours: Node,
	name: string,
	theirs: unknown,
	shape: Shape | undefined,
	path: string,
	merge: Merge,
): void {
	const mine = ours[name];
	const isObject = typeof shape === "object" && "object" in shape;
	if (shape === "jCardProps" && Array.isArray(mine) && Array.isArray(theirs)) {
		mergeProps(mine, theirs);
	} else if (isMap(shape) && isRecord(mine) && isRecord(theirs)) {
		const isOfObjects = typeof shape === "object" && "map" in shape;
		mergeMap(mine, theirs, isOfObjects ? [shape.map] : undefined, path, merge);
	} else if (
		isObject &&
		isRecord(mine) &&
		isRecord(theirs) &&
		!isSplit(mine, theirs, shape.object)
	) {
		mergeObject(mine, theirs, shape.object, path, merge);
	} else if (name === "components" && shape !== undefined) {
		// Those of a Name or an Address, which `isSplit` let through: they hold the same.
	} else if (canonical(mine, shape) !== canonical(theirs, shape)) {
		// A list is one value, and so is a split Name: half of each side is a name nobody wrote.
		settle(ours, name, theirs, path, merge);
	}
}

/**
 * Key by key: what both have in the order of A, then what only B has in the order of B. The
 * members are entries of `types`, or single values when it is undefined.
 */
function mergeMap(
	ours: Node,
	theirs: Side,
	types: ObjectTypes | undefined,
	path: string,
	merge: Merge,
): void {
	for (const key of Object.keys(ours)) {
		const [mine, value] = [ours[key], member(theirs, key)];
		const at = `${path}/${escapeToken(key)}`;
		const isEntry = types !== undefined && isRecord(mine) && isRecord(value);
		if (isEntry && !isSplit(mine, value, types)) {
			mergeObject(mine, value, types, at, merge);
		} else if (value !== undefined) {
			// An Address whose components differ is one value, as a Name is.
			settle(ours, key, value, at, merge);
		}
	}
	for (const key of Object.keys(theirs)) {
		if (!Object.hasOwn(ours, key)) define(ours, key, theirs[key]);
	}
}

/** `vCardProps` as a multiset: an entry of B is added unless one of A, not yet counted, equals it. */
function mergeProps(ours: unknown[], theirs: readonly unknown[]): void {
	const { onlyB } = pairFirst(ours, theirs, (entry) => canonical(entry));
	for (const entry of onlyB) ours.push(entry);
}

/** `ours` keeps the value of the side preferred; the change from A to B, when one, is a conflict. */
function settle(ours: Node, name: string, theirs: unknown, path: string, merge: Merge): void {
	const mine = member(ours, name);
	const kept = merge.preferred === "a" ? mine : theirs;
	// A copy, of A's too: both values are told, and the merged Card must hold neither.
	if (kept === undefined) delete ours[name];
	else define(ours, name, cloneJson(kept));
	diffSingle(mine, theirs, path, merge.conflicts);
}
