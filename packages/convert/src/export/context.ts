import {
	BUILTIN_LABEL,
	type Card,
	jsonPointer,
	VENDOR_LABEL,
	type VendorExtension,
} from "@vcards-io/jscontact";
import {
	APPLE_BUILTIN_LABEL,
	appleBuiltinLabel,
	excerpt,
	groupAllocator,
	IssueCollector,
	type IssueSeverity,
	serializeVCards,
	TEXT_FAMILY,
	type VCard,
	type VParams,
	type VProperty,
	type VValue,
} from "@vcards-io/vcard";
import { HANDLERS } from "../handlers.js";
import type { ConvertIssueCode } from "../issue-codes.js";
import type { ConvertCode, ConvertIssue } from "../issues.js";
import { GROUP } from "../jcard.js";
import { MAX_KEY_LENGTH } from "../keys.js";
import { isDerived } from "../params.js";

/**
 * The canonical readable order of a card (docs/plan.md, "Human-readable output rules"). A
 * place holds its property and what goes with it: a TITLE after its ORG, a label after its TEL.
 */
export const PLACES = [
	"FN",
	"N",
	"NICKNAME",
	"GRAMGENDER",
	"ORG",
	"TEL",
	"EMAIL",
	"ADR",
	"URL",
	"IMPP",
	"LANG",
	"CALURI",
	"BDAY",
	"RELATED",
	"EXPERTISE",
	"NOTE",
	"CATEGORIES",
	"KIND",
	"MEMBER",
	"LANGUAGE",
	"SOURCE",
	"UID",
	"CREATED",
	"REV",
	"PRODID",
	"X",
	"KEY",
	"LOGO",
	"SOUND",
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

/**
 * What a property is to its group: in the one its object kept in `vCardParams`, one more of
 * the group, or none of it to the import (the label an emitter adds, a line the writer refuses).
 */
export type Tie = "kept" | "member" | "none";

interface Filed {
	readonly path: string;
	readonly property: VProperty;
	readonly tie: Tie;
}

/** What the emitters of one Card share: its properties by place, its groups, its issues. */
export class ExportContext {
	private readonly filed = new Map<Place, Filed[]>();
	// Same cap as the import: a Card of a million odd entries must not cost a million messages.
	private readonly collector = new IssueCollector<ConvertCode>();
	private allocate: (() => string) | undefined;
	private altIds: Set<string> | undefined;
	private lastAltId = 0;
	private leftOut = false;
	private readonly read = new Set<string>();
	private readonly sets = new Set<string>();
	private groupLabels: Map<string, string | null> | undefined;
	private keptLabels: Set<string> | undefined;
	private readonly lent = new Map<string, string | null>();
	// Groups `canLabel` accepts and those of `newGroup`: none is longer than a key.
	private readonly labelled = new Set<string>();

	constructor(
		private readonly source: Card,
		/** The name of the profile, for a message. */
		readonly profile: string,
		/** What the caller writes as PRODID in the place of the Card's own. */
		readonly prodId?: string,
		/** The version the file is written in. */
		readonly version: "3.0" | "4.0" = "4.0",
	) {}

	/** Whether the writer leaves a property out: a name no line can hold, a BEGIN, and the like. */
	isRefused(property: VProperty): boolean {
		const card: VCard = { version: "4.0", properties: [property] };
		const { issues } = serializeVCards([card], { version: this.version });
		return issues.some((issue) => issue.severity === "error");
	}

	get issues(): ConvertIssue[] {
		return this.collector.issues;
	}

	/**
	 * Files a property at its place; `path` is the JSON Pointer of what it was made from, and
	 * `tie` what the property is to its group.
	 */
	add(place: Place, path: string, property: VProperty, tie: Tie = "member"): void {
		// The import skips a derived property: it is read as nothing, and stands for none.
		const isRead = !isDerived(property);
		for (const what of isRead ? rewrites(property.value) : []) {
			const message = `${excerpt(property.name)} holds ${what}: it reads back otherwise`;
			this.report("warning", "export-altered", message, path);
		}
		// Only the names that have a handler are kept: the name of a kept entry is input, and
		// a long one is not asked for either, which V8 pays for as for a key.
		const isNamed = property.name.length <= MAX_KEY_LENGTH;
		if (isRead && isNamed && HANDLERS.has(property.name)) this.read.add(property.name);
		const run = this.filed.get(place);
		if (run === undefined) this.filed.set(place, [{ path, property, tie }]);
		else run.push({ path, property, tie });
	}

	/** Whether a property of that name is filed that an import reads: a derived one is skipped. */
	holds(name: string): boolean {
		return this.read.has(name);
	}

	/** The pointers of the properties of one name filed at a place so far, in their order. */
	pathsOf(place: Place, name: string): string[] {
		return (this.filed.get(place) ?? []).flatMap(({ path, property }) =>
			property.name === name ? [path] : [],
		);
	}

	/** Leaves the whole Card out of the file, which is said of the Card: no emitter runs after. */
	leaveOut(why: string): void {
		this.leftOut = true;
		this.report("warning", "not-exported", `The card is not written: ${why}`, "");
	}

	get isLeftOut(): boolean {
		return this.leftOut;
	}

	/** An `itemN` group that no property of the Card names and that was not given before. */
	newGroup(): string {
		// Indexed once, by the first property that needs a group: most cards need none.
		this.allocate ??= groupAllocator(keptValues(this.source, GROUP));
		return this.allocate();
	}

	/** An ALTID that no property of the Card has and that was not given before. */
	newAltId(): string {
		// As the groups: only the values this could give are kept, so none is a long key.
		this.altIds ??= new Set(
			keptValues(this.source, ALTID).filter((value) => /^\d{1,9}$/.test(value)),
		);
		do this.lastAltId++;
		while (this.altIds.has(String(this.lastAltId)));
		return String(this.lastAltId);
	}

	/**
	 * Notes the ALTID an object gives its property; false when another object gave it to a
	 * property of that name. The two would be one set, and the second be kept as it is.
	 */
	takeAltId(name: string, altId: string): boolean {
		// An ALTID over the length of a key is not compared.
		if (altId.length > MAX_KEY_LENGTH) return true;
		const key = `${name} ${altId}`;
		const isFirst = !this.sets.has(key);
		this.sets.add(key);
		return isFirst;
	}

	/**
	 * Whether a group the Card names can hold an X-ABLabel of that text: the import gives the
	 * label of a group to all it holds, and to none beside a `vCardProps` entry.
	 */
	canLabel(group: string, label: string): boolean {
		this.groupLabels ??= labelsByGroup(this.source);
		return group.length <= MAX_KEY_LENGTH && this.groupLabels.get(group) === label;
	}

	/** Whether a group the Card names holds an X-ABLabel kept as it came: it bars a word of TYPE. */
	hasKeptLabel(group: string): boolean {
		this.keptLabels ??= new Set(
			(this.source.vCardProps ?? []).flatMap(([name, params]) => {
				const group = name.toLowerCase() === "x-ablabel" ? sole(params, GROUP) : undefined;
				return group !== undefined && group.length <= MAX_KEY_LENGTH ? [group] : [];
			}),
		);
		return group.length <= MAX_KEY_LENGTH && this.keptLabels.has(group);
	}

	/**
	 * Gives an ALTID to the first property of a name that has none, so that it stands first in
	 * the set of a kept one; false when no property of the Card has that name.
	 */
	lendAltId(name: string, altId: string): boolean {
		// Asked once for a name: a card of many kept members is not searched for each.
		if (!this.lent.has(name)) {
			const isOwn = ({ path, property }: Filed) =>
				property.name === name && !path.startsWith(KEPT) && !property.params.has("ALTID");
			const own = [...this.filed.values()].flat().find(isOwn);
			own?.property.params.set("ALTID", [altId]);
			this.lent.set(name, own === undefined ? null : altId);
		}
		return this.lent.get(name) === altId;
	}

	/** Notes that a group has its X-ABLabel; true the first time, when it is to be written. */
	takeLabel(group: string): boolean {
		const isFirst = !this.labelled.has(group);
		this.labelled.add(group);
		return isFirst;
	}

	/** The properties filed, place after place, in the order each place was given them. */
	close(): Emitted {
		const filed = PLACES.flatMap((place) => this.filed.get(place) ?? []);
		this.reportUntied(filed);
		return {
			properties: filed.map(({ property }) => property),
			paths: filed.map(({ path }) => path),
		};
	}

	/**
	 * The import keeps no name of a group of one property, nor of titles with their one
	 * organization, which it links: the group an object kept is then said to be lost.
	 */
	private reportUntied(filed: readonly Filed[]): void {
		const stats = new Map<string, { size: number; organizations: number; titles: number }>();
		// A group over the length of a key is not counted, and not said.
		const groupOf = ({ property: { group }, tie }: Filed) =>
			tie !== "none" && group !== null && group.length <= MAX_KEY_LENGTH ? group : undefined;
		for (const entry of filed) {
			const group = groupOf(entry);
			if (group === undefined) continue;
			const stat = stats.get(group) ?? { size: 0, organizations: 0, titles: 0 };
			stats.set(group, stat);
			stat.size++;
			// A property kept as it came is read by no handler: it is one more of the group.
			if (entry.path.startsWith(KEPT)) continue;
			if (entry.property.name === "ORG") stat.organizations++;
			if (TITLES.has(entry.property.name)) stat.titles++;
		}
		for (const entry of filed) {
			const { path, property, tie } = entry;
			const group = groupOf(entry);
			const stat = group === undefined ? undefined : stats.get(group);
			const related =
				stat?.size === 1 && path.startsWith(KEPT) && this.secondRelated(property);
			if (typeof related === "string") {
				// The import kept it for the tie of its group, which was to a value of the Card.
				const message = `The vCardProps entry RELATED reads back as one more line of its relation, which takes its kinds: its group ${excerpt(property.group ?? "")} ties nothing now`;
				this.report("info", "export-altered", message, path);
				this.report("info", "export-altered", message, related);
			}
			if (stat === undefined || path.startsWith(KEPT)) continue;
			const isLinked = stat.organizations === 1 && stat.titles === stat.size - 1;
			const isTied = stat.size > 1 && !isLinked;
			if (tie === "kept" && !isTied) {
				const message = `The group ${excerpt(property.group ?? "")} is not written back: it ties nothing a link does not say`;
				this.report("info", "not-exported", message, `${path}/vCardParams/group`);
			} else if (tie === "member" && isTied && TITLES.has(property.name)) {
				// A title is in the group of its organization, with what else that group holds.
				const message = `${property.name} reads back with the group of its organization, ${excerpt(property.group ?? "")}`;
				this.report("info", "export-altered", message, path);
			}
		}
	}

	/** The pointer of the Relation a kept RELATED is one more line of; undefined for any other. */
	private secondRelated({ name, params, value }: VProperty): string | undefined {
		if (name !== "RELATED" || (value.kind !== "text" && value.kind !== "uri")) return undefined;
		// A line that says more than its kinds is kept as it is again: nothing changes.
		if ([...params.keys()].some((key) => key !== "TYPE" && key !== "VALUE")) return undefined;
		if (!Object.hasOwn(this.source.relatedTo ?? {}, value.value)) return undefined;
		return `/relatedTo/${jsonPointer.escape(value.value)}`;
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

const ALTID = "altid";

/** The property that says the label of its group, as Apple writes it. */
export const LABEL = "X-ABLabel";

const TITLES: ReadonlySet<string> = new Set(["TITLE", "ROLE"]);

/** Where the pointer of a `vCardProps` entry starts. */
const KEPT = "/vCardProps/";

type Members = Record<string, unknown>;

/**
 * The parameters a Card keeps: those of each `vCardProps` entry, then the `vCardParams` of
 * each object with the object that holds them.
 */
function* keptParams(card: Card): Generator<[params: Members, holder?: Members]> {
	for (const [, params] of card.vCardProps ?? []) if (isObject(params)) yield [params];
	// A stack, not a recursion: the depth of a Card is the input's.
	const pending: object[] = [card];
	for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
		const { vCardParams } = value as { vCardParams?: unknown };
		if (!Array.isArray(value) && isObject(vCardParams)) yield [vCardParams, value as Members];
		for (const member of Object.values(value)) if (isObject(member)) pending.push(member);
	}
}

/** The value of a parameter that has one, lowercased as the writer lowercases a group. */
function sole(params: Members, key: string): string | undefined {
	// A list of one is that one.
	const [value, ...others] = [params[key]].flat();
	return typeof value === "string" && others.length === 0 ? value.toLowerCase() : undefined;
}

/** Every value a Card keeps of one parameter: its groups, its ALTIDs. */
function keptValues(card: Card, key: string): string[] {
	return [...keptParams(card)].flatMap(([params]) => sole(params, key) ?? []);
}

/**
 * The label each group of a Card can be written with: the one every object in it holds. Null
 * when they hold several or one holds none, and when a `vCardProps` entry is in the group.
 */
function labelsByGroup(card: Card): Map<string, string | null> {
	const labels = new Map<string, string | null>();
	for (const [params, holder] of keptParams(card)) {
		const group = sole(params, GROUP);
		// A group over the length of a key is not indexed, and so carries no label.
		if (group === undefined || group.length > MAX_KEY_LENGTH) continue;
		const { label = holder?.[VENDOR_LABEL] } = holder ?? {};
		// As the X-ABLabel says it: a word of Apple's list in Apple's form.
		const held = typeof label === "string" ? (builtinForm(holder, label) ?? label) : null;
		labels.set(group, labels.has(group) && labels.get(group) !== held ? null : held);
	}
	return labels;
}

/**
 * A label in the form Apple writes a word of its own list in, when the object says the label
 * is that word; undefined for a label someone typed, and for a word the form cannot give back.
 */
export function builtinForm(holder: object | undefined, label: string): string | undefined {
	const { [BUILTIN_LABEL]: word }: { [BUILTIN_LABEL]?: unknown } = holder ?? {};
	if (word !== label) return undefined;
	const form = appleBuiltinLabel(label);
	// A form is read to the end of its line: a word that holds a line break is not one.
	return APPLE_BUILTIN_LABEL.test(form) ? form : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
