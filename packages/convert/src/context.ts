import {
	type Address,
	type Card,
	type Id,
	type JCardProp,
	type JSContactObject,
	type Pronouns,
	type Title,
	VENDOR_LABEL,
} from "@vcards-io/jscontact";
import {
	APPLE_BUILTIN_LABEL,
	type GroupIndex,
	groupIndex,
	IssueCollector,
	type IssueSeverity,
	propertyId,
	type VCard,
	type VProperty,
} from "@vcards-io/vcard";
import { AlternativeSets } from "./alternatives.js";
import type { ConvertIssueCode } from "./issue-codes.js";
import type { ConvertCode, ConvertIssue } from "./issues.js";
import { GROUP } from "./jcard.js";
import { isDerived, nonEmpty, ParamReader } from "./params.js";
import { stringOf } from "./values.js";

/** The Id maps of a Card, each with the prefix of the Ids generated for it: `tel1`, `tel2`. */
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

/** The entry each Id map holds. */
export type Entries = {
	[C in Exclude<IdCollection, "pronouns">]: NonNullable<Card[C]>[Id];
} & { pronouns: Pronouns };

/** Where an object keeps the label of the phone: RFC 9553's own, or the project's without one. */
export type LabelKey = "label" | typeof VENDOR_LABEL;
type Labelled = JSContactObject & { [K in LabelKey]?: string };

/** Most characters a label may cost, written on each object of its group: no label is as long. */
const MAX_LABEL_COPIES = 100_000;

/** The entries that hold a label; an Organization, a Title, a Note and the like have none. */
const LABEL_KEYS: { readonly [C in IdCollection]?: LabelKey } = {
	addresses: VENDOR_LABEL,
	anniversaries: VENDOR_LABEL,
	calendars: "label",
	cryptoKeys: "label",
	directories: "label",
	emails: "label",
	links: "label",
	media: "label",
	nicknames: VENDOR_LABEL,
	onlineServices: "label",
	personalInfo: "label",
	phones: "label",
	schedulingAddresses: "label",
};

/** An object made of a property of a group and, for an entry of an Id map, where it is. */
interface GroupMember {
	readonly object: Labelled;
	readonly collection?: IdCollection;
	readonly id?: Id;
	/** Undefined for an object that holds no label. */
	readonly labelKey: LabelKey | undefined;
}

/** What the properties of one group became, for `closeGroups` to link once all are read. */
interface GroupRecord {
	/** Its properties that are in the Card, as objects or in `vCardProps`. */
	readonly sources: Set<VProperty>;
	/** Those kept in `vCardProps`, each with its entry there. */
	readonly kept: Map<VProperty, JCardProp>;
	/** The objects made of them: those that can name the group in `vCardParams`. */
	readonly members: GroupMember[];
}

/** A GEO or a TZ that was read: the member of an Address it gives, the Address still to find. */
export interface Location {
	readonly source: VProperty;
	readonly member: "coordinates" | "timeZone";
	readonly value: string;
}

/** What the handlers of one card share: the Card being built, its Ids, its groups, its issues. */
export class ConvertContext {
	readonly card: Card = { "@type": "Card", version: "2.0" };
	/** The groups of the source card, indexed once: a handler never scans the card for one. */
	readonly groups: GroupIndex;
	/** Its ALTID sets: the one property of each that is read. */
	readonly alternatives: AlternativeSets;
	/** The Address each ADR became, and the GEO and TZ read: they join once every ADR is known. */
	readonly addressOf = new Map<VProperty, Address>();
	readonly locations: Location[] = [];
	/** The groups as converted so far, by name. */
	private readonly byGroup = new Map<string, GroupRecord>();
	private readonly picked = new Map<string, Map<unknown, VProperty | undefined>>();
	// Same cap as the parser: a card of a million odd lines must not cost a million messages.
	private readonly collector = new IssueCollector<ConvertCode>();
	private readonly counters = new Map<IdCollection, number>();

	constructor(private readonly source: VCard) {
		this.groups = groupIndex(source);
		this.alternatives = new AlternativeSets(source);
	}

	get issues(): ConvertIssue[] {
		return this.collector.issues;
	}

	/** The next Id of a collection. The counter only moves forward: no scan, no Id used twice. */
	nextId(collection: IdCollection): Id {
		const n = (this.counters.get(collection) ?? 0) + 1;
		this.counters.set(collection, n);
		return `${ID_PREFIXES[collection]}${n}`;
	}

	/**
	 * The one property of a name a handler looks for, chosen once by each `choose` among those
	 * that are read: it may come later in the card.
	 */
	pick(
		name: string,
		choose: (candidates: VProperty[]) => VProperty | undefined,
	): VProperty | undefined {
		let choices = this.picked.get(name);
		if (choices === undefined) {
			choices = new Map();
			this.picked.set(name, choices);
		}
		if (!choices.has(choose)) {
			const candidates = this.source.properties.filter(
				(p) => p.name === name && !isDerived(p) && !this.alternatives.isAlternative(p),
			);
			choices.set(choose, choose(candidates));
		}
		return choices.get(choose);
	}

	/**
	 * Files an entry under the next Id of its map, with its label when a word of TYPE is one
	 * and the parameters no handler read.
	 */
	file<C extends IdCollection>(collection: C, entry: Entries[C], params: ParamReader): Id {
		const id = this.nextId(collection);
		this.mapOf(collection)[id] = entry;
		const labelKey = LABEL_KEYS[collection];
		this.finish(entry, params, labelKey);
		this.countInGroup(params.source)?.members.push({ object: entry, collection, id, labelKey });
		return id;
	}

	/** Gives an object that is no entry of an Id map what `file` gives one. */
	attach<T extends JSContactObject>(object: T, params: ParamReader, labelKey?: LabelKey): T {
		this.finish(object, params, labelKey);
		this.countInGroup(params.source)?.members.push({ object, labelKey });
		return object;
	}

	/** Notes that a property is in the Card, as `kept` in `vCardProps` or as an object. */
	countInGroup(source: VProperty, kept?: JCardProp): GroupRecord | undefined {
		if (source.group === null) return undefined;
		let record = this.byGroup.get(source.group);
		if (record === undefined) {
			record = { sources: new Set(), kept: new Map(), members: [] };
			this.byGroup.set(source.group, record);
		}
		record.sources.add(source);
		if (kept !== undefined) record.kept.set(source, kept);
		return record;
	}

	/** Whether the group of a property holds another one in the file, a label included. */
	isTied(p: VProperty): boolean {
		const group = p.group === null ? undefined : this.groups.get(p.group);
		return group !== undefined && (group.members.length > 1 || group.label !== undefined);
	}

	private finish(object: Labelled, params: ParamReader, labelKey?: LabelKey): void {
		const { group } = params.source;
		// An X-ABLabel wins over a word of TYPE: with one in the group, the word stays where it is.
		const isLabelled = group !== null && this.groups.get(group)?.label !== undefined;
		if (labelKey !== undefined && !isLabelled && object[labelKey] === undefined) {
			const label = params.takeLabel();
			if (label !== undefined) object[labelKey] = label;
		}
		const kept = params.write(this);
		if (Object.keys(kept).length > 0) object.vCardParams = kept;
	}

	/**
	 * The X-ABLabel of a group is the label of what its other properties became, when each is
	 * an object that holds a label and has none: else it stays in `vCardProps`, read by nobody.
	 */
	private readLabel(name: string, group: GroupRecord): JCardProp | undefined {
		const source = this.groups.get(name)?.label;
		const kept = source === undefined ? undefined : group.kept.get(source);
		const text = source === undefined ? undefined : stringOf(source, "text");
		if (source === undefined || kept === undefined || text === undefined) return undefined;
		// What it says besides the label, or another property kept as it is, would lose its tie.
		if (group.kept.size > 1 || new ParamReader(source).rest.size > 0) return undefined;
		const takes = ({ object, labelKey }: GroupMember) =>
			labelKey !== undefined && object[labelKey] === undefined;
		if (group.members.length === 0 || !group.members.every(takes)) return undefined;
		if (text.length * group.members.length > MAX_LABEL_COPIES) return undefined;
		// One of Apple's own list reads as the word it shows.
		const label = nonEmpty(APPLE_BUILTIN_LABEL.exec(text)?.[1] ?? "") ?? text;
		for (const { object, labelKey } of group.members) {
			if (labelKey !== undefined) object[labelKey] = label;
		}
		group.sources.delete(source);
		return kept;
	}

	/**
	 * Once every property is read: a label joins the objects of its group, a title its one
	 * organization (RFC 9555 2.9.6), and the objects of a group that still ties keep its name.
	 */
	closeGroups(): void {
		const read = new Set<JCardProp>();
		for (const [name, group] of this.byGroup) {
			const label = this.readLabel(name, group);
			if (label !== undefined) read.add(label);
			const titles = group.members.filter((member) => member.collection === "titles");
			const [organization, ...others] = group.members.filter(
				(member) => member.collection === "organizations",
			);
			const id = others.length === 0 ? organization?.id : undefined;
			if (id !== undefined)
				for (const { object } of titles) (object as Title).organizationId = id;
			// Titles and their organization: the link says all the group did.
			const isSaid = id !== undefined && group.sources.size === titles.length + 1;
			if (isSaid || group.sources.size < 2) continue;
			for (const { object } of group.members) {
				object.vCardParams ??= {};
				object.vCardParams[GROUP] = name;
			}
		}
		if (read.size === 0) return;
		const left = this.card.vCardProps?.filter((kept) => !read.has(kept)) ?? [];
		if (left.length > 0) this.card.vCardProps = left;
		else delete this.card.vCardProps;
	}

	private mapOf(collection: IdCollection): Record<Id, JSContactObject> {
		if (collection !== "pronouns") {
			this.card[collection] ??= {};
			return this.card[collection];
		}
		this.card.speakToAs ??= {};
		this.card.speakToAs.pronouns ??= {};
		return this.card.speakToAs.pronouns;
	}

	info(code: ConvertIssueCode, message: string, source: VProperty): void {
		this.collector.push(issue("info", code, message, source));
	}

	warn(code: ConvertIssueCode, message: string, source: VProperty): void {
		this.collector.push(issue("warning", code, message, source));
	}

	error(code: ConvertIssueCode, message: string, source: VProperty): void {
		this.collector.push(issue("error", code, message, source));
	}

	/** An issue about the Card and no line: `path` is a JSON Pointer into it. */
	report(severity: IssueSeverity, code: ConvertIssueCode, message: string, path: string): void {
		const filed = issue(severity, code, message);
		filed.path = path;
		this.collector.push(filed);
	}
}

/** Converts one property into the Card; false when it cannot, and the property is kept as it is. */
export type Handler = (p: VProperty, ctx: ConvertContext) => boolean;

/** `line` and `property` are those of the source property, as the normaliser names them. */
function issue(
	severity: IssueSeverity,
	code: ConvertIssueCode,
	message: string,
	source?: VProperty,
): ConvertIssue {
	const out: ConvertIssue = { severity, code, message };
	if (source?.line !== undefined) out.line = source.line;
	if (source !== undefined) out.property = propertyId(source);
	return out;
}
