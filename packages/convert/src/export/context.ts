import type { Card, VendorExtension } from "@vcards-io/jscontact";
import {
	excerpt,
	groupAllocator,
	IssueCollector,
	type IssueSeverity,
	TEXT_FAMILY,
	type VParams,
	type VProperty,
	type VValue,
} from "@vcards-io/vcard";
import type { ConvertIssueCode } from "../issue-codes.js";
import type { ConvertCode, ConvertIssue } from "../issues.js";
import { GROUP } from "../jcard.js";

/**
 * The canonical readable order of a card (docs/plan.md, "Human-readable output rules"). A
 * place holds its property and what goes with it: a TITLE after its ORG, a label after its TEL.
 */
export const PLACES = [
	"FN",
	"N",
	"NICKNAME",
	"ORG",
	"TEL",
	"EMAIL",
	"ADR",
	"URL",
	"IMPP",
	"BDAY",
	"RELATED",
	"NOTE",
	"CATEGORIES",
	"KIND",
	"MEMBER",
	"LANGUAGE",
	"UID",
	"CREATED",
	"REV",
	"PRODID",
	"X",
	"PHOTO",
] as const;
export type Place = (typeof PLACES)[number];

/** A member of a Card that RFC 9553 or RFC 9555 names. */
export type CardMember = Exclude<keyof Card, VendorExtension>;

/** Writes one part of a Card: the members it names are its own to write, or to report. */
export interface Emitter {
	readonly members: readonly CardMember[];
	emit(card: Card, ctx: ExportContext): void;
}

/** The properties of a card in their order, each with the JSON Pointer of what it was made from. */
export interface Emitted {
	properties: VProperty[];
	paths: string[];
}

interface Filed {
	readonly path: string;
	readonly property: VProperty;
}

/** What the emitters of one Card share: its properties by place, its groups, its issues. */
export class ExportContext {
	private readonly filed = new Map<Place, Filed[]>();
	// Same cap as the import: a Card of a million odd entries must not cost a million messages.
	private readonly collector = new IssueCollector<ConvertCode>();
	private allocate: (() => string) | undefined;
	private readonly writtenEmpty = new Set<string>();

	constructor(
		private readonly source: Card,
		/** The name of the profile, for a message. */
		readonly profile: string,
		/** What the caller writes as PRODID in the place of the Card's own. */
		readonly prodId?: string,
	) {}

	get issues(): ConvertIssue[] {
		return this.collector.issues;
	}

	/** Files a property at its place; `path` is the JSON Pointer of what it was made from. */
	add(place: Place, path: string, property: VProperty): void {
		for (const what of rewrites(property.value)) {
			const message = `${excerpt(property.name)} holds ${what}: it reads back otherwise`;
			this.report("warning", "export-altered", message, path);
		}
		const run = this.filed.get(place);
		if (run === undefined) this.filed.set(place, [{ path, property }]);
		else run.push({ path, property });
	}

	/** Notes that the profile itself wrote an empty property of that name, as a phone wants one. */
	wroteEmpty(name: string): void {
		this.writtenEmpty.add(name);
	}

	/** Whether one kept empty property of that name is the one the profile wrote: true once. */
	tookEmpty(name: string): boolean {
		return this.writtenEmpty.delete(name);
	}

	/** An `itemN` group that no property of the Card names and that was not given before. */
	newGroup(): string {
		// Indexed once, by the first property that needs a group: most cards need none.
		this.allocate ??= groupAllocator(namedGroups(this.source));
		return this.allocate();
	}

	/** The properties filed, place after place, in the order each place was given them. */
	close(): Emitted {
		const emitted: Emitted = { properties: [], paths: [] };
		for (const place of PLACES) {
			for (const { path, property } of this.filed.get(place) ?? []) {
				emitted.properties.push(property);
				emitted.paths.push(path);
			}
		}
		return emitted;
	}

	/** An issue about a value of the Card: `path` is the JSON Pointer of that value. */
	report(severity: IssueSeverity, code: ConvertIssueCode, message: string, path: string): void {
		const filed: ConvertIssue = { severity, code, message, path };
		this.collector.push(filed);
	}

	/** Says that a value is left out because the profile writes no property for it. */
	noPlace(what: string, path: string): void {
		const message = `${what} is not written: the ${this.profile} profile has no place for it`;
		this.report("info", "not-exported", message, path);
	}
}

/** The texts a value holds; a number or a date holds none. */
function textsOf(value: VValue): string[] {
	switch (value.kind) {
		case "text":
		case "uri":
		case "language-tag":
			return [value.value];
		case "text-list":
			return value.values;
		case "structured":
			return value.components.flat();
		case "unknown":
			return [value.raw];
		default:
			return [];
	}
}

/** What the writer changes in a value without a word of its own, so that it is said here. */
function rewrites(value: VValue): string[] {
	const texts = textsOf(value);
	const found: string[] = [];
	// A text has one line break, `\n`; a raw text gets those two characters and keeps them.
	if (value.kind === "unknown" && /[\r\n]/.test(value.raw)) {
		found.push("a line break in a text kept raw, written as the two characters \\n");
	} else if (TEXT_FAMILY.has(value.kind) && texts.some((text) => text.includes("\r"))) {
		found.push("a carriage return, which no vCard text has");
	}
	if (texts.some((text) => !text.isWellFormed())) {
		found.push("a lone surrogate, written as U+FFFD");
	}
	return found;
}

/** Whether a text says something; an empty one makes no property, which is said. */
export function hasText(
	text: string | undefined,
	path: string,
	ctx: ExportContext,
): text is string {
	if (text === "") ctx.report("info", "not-exported", "An empty text is not written", path);
	return text !== undefined && text !== "";
}

/** A property of no group; the parameters are the caller's own Map, or none. */
export function property(name: string, value: VValue, params: VParams = new Map()): VProperty {
	return { group: null, name, params, value };
}

/** Every group a Card names, on a `vCardProps` entry or in the `vCardParams` of an object. */
function namedGroups(card: Card): string[] {
	const groups: string[] = [];
	const note = (params: unknown) => {
		const group = isObject(params) ? params[GROUP] : undefined;
		// The writer lowercases a group, so `Item1` is `item1` in the file; a list of one is that one.
		const [name, ...others] = [group].flat();
		if (typeof name === "string" && others.length === 0) groups.push(name.toLowerCase());
	};
	for (const [, params] of card.vCardProps ?? []) note(params);
	// A stack, not a recursion: the depth of a Card is the input's.
	const pending: object[] = [card];
	for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
		if (!Array.isArray(value)) note((value as { vCardParams?: unknown }).vCardParams);
		for (const member of Object.values(value)) if (isObject(member)) pending.push(member);
	}
	return groups;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
