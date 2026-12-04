import type { Address, Card, Id, JSContactObject, Pronouns, Title } from "@vcards-io/jscontact";
import {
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
import { isDerived, type ParamReader } from "./params.js";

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

/** An object made of a property of a group and, for an entry of an Id map, where it is. */
interface GroupMember {
	readonly object: JSContactObject;
	readonly collection?: IdCollection;
	readonly id?: Id;
}

/** What the properties of one group became, for `closeGroups` to link once all are read. */
interface GroupRecord {
	/** Its properties that are in the Card, as objects or in `vCardProps`. */
	readonly sources: Set<VProperty>;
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

	/** Files an entry under the next Id of its map, with the parameters no handler read. */
	file<C extends IdCollection>(collection: C, entry: Entries[C], params: ParamReader): Id {
		const id = this.nextId(collection);
		this.mapOf(collection)[id] = entry;
		this.keepParams(entry, params);
		this.countInGroup(params.source)?.members.push({ object: entry, collection, id });
		return id;
	}

	/** Gives an object that is no entry of an Id map what `file` gives one. */
	attach<T extends JSContactObject>(object: T, params: ParamReader): T {
		this.keepParams(object, params);
		this.countInGroup(params.source)?.members.push({ object });
		return object;
	}

	/** Notes that a property is in the Card: its group, if it has one, counts it. */
	countInGroup(source: VProperty): GroupRecord | undefined {
		if (source.group === null) return undefined;
		let record = this.byGroup.get(source.group);
		if (record === undefined) {
			record = { sources: new Set(), members: [] };
			this.byGroup.set(source.group, record);
		}
		record.sources.add(source);
		return record;
	}

	/** Whether the group of a property holds another one in the file, a label included. */
	isTied(p: VProperty): boolean {
		const group = p.group === null ? undefined : this.groups.get(p.group);
		return group !== undefined && (group.members.length > 1 || group.label !== undefined);
	}

	private keepParams(object: JSContactObject, params: ParamReader): void {
		const kept = params.write(this);
		if (Object.keys(kept).length > 0) object.vCardParams = kept;
	}

	/**
	 * Once every property is read: a title joins the one organization of its group (RFC 9555
	 * 2.9.6), and the objects of a group that still ties properties together keep its name.
	 */
	closeGroups(): void {
		for (const [name, group] of this.byGroup) {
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
