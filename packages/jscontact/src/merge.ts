// Two Cards that are one contact made into one: the union of what both hold, A first, and a
// conflict for each single value they do not agree on. docs/plan.md, "Match, diff, merge".

import { alignCards, canonical } from "./align.js";
import { type Change, diffSingle, heldNames, type ObjectTypes, take, tally } from "./diff.js";
import type { CardIssue } from "./issues.js";
import { cloneJson, define, escapeToken, isRecord, member } from "./json.js";
import { tokenizer } from "./keys.js";
import { isMap } from "./normalize.js";
import { PROPERTIES, type Shape, typeOf } from "./schema.js";
import type { Card } from "./types.js";
import { validateCard } from "./validate.js";

export interface MergeOptions {
	/** The side a conflict keeps, `"a"` by default. `"newer"`: the later `updated`, A without one. */
	prefer?: "a" | "b" | "newer";
}

export interface MergeResult {
	/** The merged Card, which shares nothing with `a` or `b`; null when the validator refuses it. */
	card: Card | null;
	/** Each value the two disagree on, as a change from `a` to `b`: `card` has `preferred`'s. */
	conflicts: Change[];
	preferred: "a" | "b";
	/** The errors of the validator when `card` is null, none otherwise. */
	issues: CardIssue[];
}

/** The record of the Card, not of the contact: A's, B's where A has none, never a conflict. */
const RECORD: readonly string[] = ["version", "uid", "created", "updated", "prodId"];

/** What says how `components` are read: settled with them when they are a conflict. */
const DESCRIBERS: readonly string[] = [
	"isOrdered",
	"defaultSeparator",
	"phoneticScript",
	"phoneticSystem",
];

/** What says the components of a Name another way: settled with them too, each as one value. */
const NAME_DESCRIBERS: readonly string[] = [...DESCRIBERS, "full", "sortAs"];

/** No value, or a map with nothing in it: the same to the diff. */
const isNone = (value: unknown): boolean =>
	value === undefined || (isRecord(value) && Object.keys(value).length === 0);

/** A UTCDateTime, or one with an offset: the only `updated` that `"newer"` reads as a date. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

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
	const merge: Merge = { preferred: preferredSide(a, b, opts.prefer), conflicts: [] };
	// A copy of B no one else holds: what the merged Card takes from it needs no other copy.
	const theirs: Node = { ...alignCards(a, b) };
	for (const name of RECORD) {
		if (Object.hasOwn(a, name)) delete theirs[name];
	}
	const merged: Node = { ...cloneJson(a) };
	mergeObject(merged, theirs, ["Card"], "", merge);
	// Two Cards under the cap of the validator can make one over it, which no backup reads back.
	const { card, issues } = validateCard(merged);
	return { card, conflicts: merge.conflicts, preferred: merge.preferred, issues };
}

function preferredSide(a: Card, b: Card, prefer: MergeOptions["prefer"] = "a"): "a" | "b" {
	if (prefer === "a" || prefer === "b") return prefer;
	if (prefer !== "newer") {
		throw new RangeError(`mergeCards: prefer is "a", "b" or "newer", not ${String(prefer)}`);
	}
	// Missing or not a date is NaN, later than nothing. `Date.parse` alone reads "backup 2030".
	const instant = (updated = ""): number =>
		DATE_TIME.test(updated) ? Date.parse(updated) : Number.NaN;
	return instant(b.updated) > instant(a.updated) ? "b" : "a";
}

/** Member by member into `ours`, the copy of an object of A that `theirs` of B goes with. */
function mergeObject(
	ours: Node,
	theirs: Side,
	types: ObjectTypes,
	path: string,
	merge: Merge,
): void {
	const type = typeOf(ours, types);
	const shapes = PROPERTIES[type];
	// Two addresses that pair have the same components: the `full` of either says them.
	const describers = type === "Name" ? NAME_DESCRIBERS : DESCRIBERS;
	const { components } = shapes;
	const [mine, other] = [member(ours, "components"), member(theirs, "components")];
	const isSplit =
		components !== undefined &&
		mine !== undefined &&
		other !== undefined &&
		canonical(mine, components) !== canonical(other, components);
	for (const name of heldNames(shapes, ours, theirs)) {
		const value = member(theirs, name);
		const at = `${path}/${escapeToken(name)}`;
		if (isSplit && describers.includes(name) && !(isNone(ours[name]) && isNone(value))) {
			// Components read by what describes those of the other side are a name nobody wrote.
			settle(ours, name, value, at, merge);
		} else if (value === undefined || (name === "@type" && value === types[0])) {
			// Nothing to take: B has none, or an `@type` that repeats what the schema says.
		} else if (!Object.hasOwn(ours, name)) {
			define(ours, name, value);
		} else {
			const shape = Object.hasOwn(shapes, name) ? shapes[name] : undefined;
			mergeValue(ours, name, value, shape, at, merge);
		}
	}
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
	} else if (isObject && isRecord(mine) && isRecord(theirs)) {
		mergeObject(mine, theirs, shape.object, path, merge);
	} else if (canonical(mine, shape) !== canonical(theirs, shape)) {
		// A list too: half the components of each side are a name nobody wrote.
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
		if (types !== undefined && isRecord(mine) && isRecord(value)) {
			mergeObject(mine, value, types, at, merge);
		} else if (value !== undefined) {
			settle(ours, key, value, at, merge);
		}
	}
	for (const key of Object.keys(theirs)) {
		if (!Object.hasOwn(ours, key)) define(ours, key, theirs[key]);
	}
}

/** `vCardProps` as a multiset: an entry of B is added unless one of A, not yet counted, equals it. */
function mergeProps(ours: unknown[], theirs: readonly unknown[]): void {
	const tokenOf = tokenizer();
	const inA = tally(ours.map((entry) => tokenOf(canonical(entry))));
	for (const entry of theirs) {
		if (!take(inA, tokenOf(canonical(entry)))) ours.push(entry);
	}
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
