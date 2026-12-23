// The groups of a card as its properties are converted: what each became, linked once all are read.

import {
	BUILTIN_LABEL,
	type Card,
	type Id,
	type IdCollection,
	type JCardProp,
	type JSContactObject,
	type Title,
	tokenizer,
	type VENDOR_LABEL,
} from "@vcards-io/jscontact";
import { APPLE_BUILTIN_LABEL, type GroupIndex, type VProperty } from "@vcards-io/vcard";
import { GROUP } from "./jcard.js";
import { stringOf } from "./values.js";

/** Where an object keeps the label of the phone: RFC 9553's own, or the project's without one. */
export type LabelKey = "label" | typeof VENDOR_LABEL;
export type Labelled = JSContactObject & { [K in LabelKey]?: string } & {
	[BUILTIN_LABEL]?: string;
};

/** Most characters a label may cost, written on each object of its group: no label is as long. */
export const MAX_LABEL_COPIES = 100_000;

/** An object made of a property of a group and, for an entry of an Id map, where it is. */
export interface GroupMember {
	readonly object: Labelled;
	readonly collection?: IdCollection;
	readonly id?: Id;
	/** Undefined for an object that holds no label. */
	readonly labelKey: LabelKey | undefined;
}

/** What the properties of one group became, for `close` to link once all are read. */
interface GroupRecord {
	readonly name: string;
	/** Its properties that are in the Card, as objects or in `vCardProps`. */
	readonly sources: Set<VProperty>;
	/** Those kept in `vCardProps`, each with its entry there. */
	readonly kept: Map<VProperty, JCardProp>;
	/** The objects made of them: those that can name the group in `vCardParams`. */
	readonly members: GroupMember[];
}

/** The groups of one card as converted so far, over the index of what the file holds of them. */
export class GroupLinks {
	// A group is input, and may be long: its record is filed under its token.
	private readonly tokenOf = tokenizer();
	private readonly byGroup = new Map<string, GroupRecord>();

	constructor(private readonly index: GroupIndex) {}

	/** Notes that a property is in the Card as an object. */
	addMember(source: VProperty, member: GroupMember): void {
		this.recordOf(source)?.members.push(member);
	}

	/** Notes that a property is in the Card as `kept`, in `vCardProps`. */
	addKept(source: VProperty, kept: JCardProp): void {
		this.recordOf(source)?.kept.set(source, kept);
	}

	private recordOf(source: VProperty): GroupRecord | undefined {
		if (source.group === null) return undefined;
		const key = this.tokenOf(source.group);
		let record = this.byGroup.get(key);
		if (record === undefined) {
			record = { name: source.group, sources: new Set(), kept: new Map(), members: [] };
			this.byGroup.set(key, record);
		}
		record.sources.add(source);
		return record;
	}

	/** Whether the group of a property holds another one in the file, a label included. */
	isTied(p: VProperty): boolean {
		const group = p.group === null ? undefined : this.index.get(p.group);
		return group !== undefined && (group.members.length > 1 || group.label !== undefined);
	}

	/** Whether the group of a property has an X-ABLabel in the file, read in the end or not. */
	hasLabel(p: VProperty): boolean {
		return p.group !== null && this.index.get(p.group)?.label !== undefined;
	}

	/**
	 * The X-ABLabel of a group is the label of what its other properties became, when each is
	 * an object that holds a label and has none: else it stays in `vCardProps`, read by nobody.
	 */
	private readLabel(group: GroupRecord): JCardProp | undefined {
		const source = this.index.get(group.name)?.label;
		const kept = source === undefined ? undefined : group.kept.get(source);
		const text = source === undefined ? undefined : stringOf(source, "text");
		if (source === undefined || kept === undefined || text === undefined) return undefined;
		// What it says besides the label, or another property kept as it is, would lose its tie.
		// Said of the parameters that are kept: one that was refused is lost already, and said.
		const says = Object.keys(kept[1]).some((key) => key !== GROUP);
		if (group.kept.size > 1 || says) return undefined;
		const canTake = ({ object, labelKey }: GroupMember) =>
			labelKey !== undefined && object[labelKey] === undefined;
		if (group.members.length === 0 || !group.members.every(canTake)) return undefined;
		if (text.length * group.members.length > MAX_LABEL_COPIES) return undefined;
		// One of Apple's own list reads as the word it shows, and is said to be one: a phone
		// shows it in its language, and the file that gives it back says it in Apple's form.
		const word = builtinWord(text);
		for (const { object, labelKey } of group.members) {
			if (labelKey === undefined) continue;
			object[labelKey] = word ?? text;
			if (word !== undefined) object[BUILTIN_LABEL] = word;
		}
		group.sources.delete(source);
		return kept;
	}

	/**
	 * Once every property is read: a label joins the objects of its group, a title its one
	 * organization (RFC 9555 2.9.6), and the objects of a group that still ties keep its name.
	 */
	close(card: Card): void {
		const read = new Set<JCardProp>();
		for (const group of this.byGroup.values()) {
			const label = this.readLabel(group);
			if (label !== undefined) read.add(label);
			const titles = group.members.filter((member) => member.collection === "titles");
			const [organization, ...others] = group.members.filter(
				(member) => member.collection === "organizations",
			);
			const id = others.length === 0 ? organization?.id : undefined;
			if (id !== undefined)
				for (const { object } of titles) (object as Title).organizationId = id;
			// Titles and their organization: the link says all the group did.
			const isFullyLinked = id !== undefined && group.sources.size === titles.length + 1;
			if (isFullyLinked || group.sources.size < 2) continue;
			for (const { object } of group.members) {
				object.vCardParams ??= {};
				object.vCardParams[GROUP] = group.name;
			}
		}
		linkToOnlyOrganization(card);
		if (read.size === 0) return;
		const left = card.vCardProps?.filter((kept) => !read.has(kept)) ?? [];
		if (left.length > 0) card.vCardProps = left;
		else delete card.vCardProps;
	}
}

/** The word a label in Apple's form says; undefined for a text, and for a form of no word. */
export function builtinWord(label: string): string | undefined {
	const word = APPLE_BUILTIN_LABEL.exec(label)?.[1] ?? "";
	return word.trim() === "" ? undefined : word;
}

/**
 * A phone keeps the title in the row of the organization and writes the two without a group.
 * Not in a card that links one by a group: there a title without one has no organization.
 */
function linkToOnlyOrganization(card: Card): void {
	const [id, ...others] = Object.keys(card.organizations ?? {});
	const titles = Object.values(card.titles ?? {});
	if (id === undefined || others.length > 0) return;
	if (titles.some((title) => title.organizationId !== undefined)) return;
	// A row holds one title: a second is of another row, whose organization the card may not say.
	if (new Set(titles.map((title) => title.kind)).size < titles.length) return;
	for (const title of titles) title.organizationId = id;
}
