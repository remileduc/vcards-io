// The string two values of a Card share when the diff tells no change between them: what
// entries, `vCardProps` and whole Cards are compared by. docs/plan.md, "Match, diff, merge".

import { isRecord } from "./json.js";
import {
	isImpliedType,
	isMap,
	type ObjectTypes,
	PROPERTIES,
	type Shape,
	shapeOf,
	typeOf,
} from "./schema.js";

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
		if (isImpliedType(name, value[name], types)) continue;
		const shape = shapeOf(shapes, name);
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
