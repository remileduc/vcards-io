import {
	type Address,
	type Card,
	type Id,
	type JSContactObject,
	type Pronouns,
	VENDOR_LABEL,
} from "@vcards-io/jscontact";
import {
	type GroupIndex,
	groupIndex,
	IssueCollector,
	type IssueSeverity,
	propertyId,
	type VCard,
	type VProperty,
} from "@vcards-io/vcard";
import type { Location } from "./addresses.js";
import { AlternativeSets } from "./alternatives.js";
import { GroupLinks, type LabelKey, type Labelled } from "./groups.js";
import type { ConvertIssueCode } from "./issue-codes.js";
import type { ConvertCode, ConvertIssue } from "./issues.js";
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

/** What the handlers of one card share: the Card being built, its Ids, its groups, its issues. */
export class ConvertContext {
	readonly card: Card = { "@type": "Card", version: "2.0" };
	/** The groups of the source card, indexed once: a handler never scans the card for one. */
	readonly groups: GroupIndex;
	/** What the properties of each group became, linked once every property is read. */
	readonly links: GroupLinks;
	/** Its ALTID sets: the one property of each that is read. */
	readonly alternatives: AlternativeSets;
	/** The Address each ADR became, and the GEO and TZ read: they join once every ADR is known. */
	readonly addressOf = new Map<VProperty, Address>();
	readonly locations: Location[] = [];
	private readonly picked = new Map<string, Map<unknown, VProperty | undefined>>();
	// Same cap as the parser: a card of a million odd lines must not cost a million messages.
	private readonly collector = new IssueCollector<ConvertCode>();
	private readonly counters = new Map<IdCollection, number>();

	constructor(private readonly source: VCard) {
		this.groups = groupIndex(source);
		this.links = new GroupLinks(this.groups);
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
		this.links.addMember(params.source, { object: entry, collection, id, labelKey });
		return id;
	}

	/** Gives an object that is no entry of an Id map what `file` gives one. */
	attach<T extends JSContactObject>(object: T, params: ParamReader, labelKey?: LabelKey): T {
		this.finish(object, params, labelKey);
		this.links.addMember(params.source, { object, labelKey });
		return object;
	}

	private finish(object: Labelled, params: ParamReader, labelKey?: LabelKey): void {
		// An X-ABLabel wins over a word of TYPE: with one in the group, the word stays where it is.
		const isLabelled = this.links.hasLabel(params.source);
		if (labelKey !== undefined && !isLabelled && object[labelKey] === undefined) {
			const label = params.takeLabel();
			if (label !== undefined) object[labelKey] = label;
		}
		const kept = params.write(this);
		if (Object.keys(kept).length > 0) object.vCardParams = kept;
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
