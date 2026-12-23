// One object of a Card while its emitter writes it, the mirror of what a handler does with a
// property: what the emitter takes is written or said, and what is left has no place.

import { BUILTIN_LABEL, type JSContactObject, jsonPointer } from "@vcards-io/jscontact";
import { excerpt, type VValue } from "@vcards-io/vcard";
import { LABEL_KEYS } from "../context.js";
import { builtinWord, MAX_LABEL_COPIES } from "../groups.js";
import { isCustomType } from "../params.js";
import { builtinForm, type ExportContext, hasText, LABEL, type Place } from "./context.js";
import { ParamWriter } from "./params.js";

/** What Android writes before a custom type, and the word it writes for its own type Other. */
const CUSTOM_TYPE_PREFIX = "X-";
const OTHER_TYPE = "x-other";

/** The longest INDEX the import reads: nine digits. */
const MAX_INDEX = 999_999_999;

export class Source<T extends JSContactObject> {
	/** The parameters of the property the object is written as. */
	readonly params: ParamWriter;
	private readonly taken = new Set<string>(["@type", "vCardParams"]);
	private labelled: { text: string; path: string; isRead: boolean } | undefined;
	private holdsLabel = false;
	private hasTypeLabel = false;
	/** Whether the import reads a label on the line of the object: an entry of a map that has one. */
	private readonly readsLabel: boolean;
	/** Whether the object kept the word Android writes for its type Other, before any rewrite. */
	private readonly keptOtherType: boolean;

	constructor(
		readonly object: T,
		/** The JSON Pointer of the object in its Card. */
		readonly path: string,
		readonly ctx: ExportContext,
	) {
		this.params = new ParamWriter(object.vCardParams);
		const [collection = "", id, ...deeper] = jsonPointer.parse(path) ?? [];
		this.readsLabel =
			id !== undefined && deeper.length === 0 && Object.hasOwn(LABEL_KEYS, collection);
		const isOther = (word: string) => word.toLowerCase() === OTHER_TYPE;
		this.keptOtherType = this.params.keptValues("TYPE")?.some(isOther) === true;
	}

	/** The JSON Pointer of a member of the object. */
	at(member: string): string {
		return `${this.path}/${jsonPointer.escape(member)}`;
	}

	/** A member the emitter answers for from here on: it writes it, or says why not. */
	take<K extends keyof T & string>(member: K): T[K] {
		this.taken.add(member);
		return this.object[member];
	}

	/** A text that says something; an empty one is said and is none. */
	text<K extends keyof T & string>(member: K): string | undefined {
		const text: unknown = this.take(member);
		if (typeof text !== "string") return undefined;
		return hasText(text, this.at(member), this.ctx) ? text : undefined;
	}

	/**
	 * The text an entry is made of. Without one the entry is left out whole, which is said of
	 * the entry: the import makes none of an empty value.
	 */
	required<K extends keyof T & string>(member: K): string | undefined {
		const text: unknown = this.take(member);
		if (typeof text === "string" && text !== "") return text;
		const message = `An entry without ${member} is not written`;
		this.ctx.report("info", "not-exported", message, this.path);
		return undefined;
	}

	/** Says that the object is left out for a value of it that cannot be written. */
	refuse(why: string): void {
		this.ctx.report("error", "not-exported", `The entry is not written: ${why}`, this.path);
	}

	/** The words a set is written as; a key `wordOf` has no word for is said to have no place. */
	words<K extends keyof T & string>(
		member: K,
		wordOf: (key: string) => string | undefined,
	): string[] {
		const words: string[] = [];
		for (const key of Object.keys(this.take(member) ?? {})) {
			const word = wordOf(key);
			if (word !== undefined) words.push(word);
			else this.noPlace(`${this.at(member)}/${jsonPointer.escape(key)}`, excerpt(key));
		}
		return words;
	}

	/** `contexts` as words of TYPE. */
	contexts(this: Source<{ contexts?: object }>, typeOf: ReadonlyMap<string, string>): void {
		this.params.addTypes(this.words("contexts", (context) => typeOf.get(context)));
	}

	/** `pref` as PREF, which counts from 1 to 100. */
	pref(this: Source<{ pref?: number }>): void {
		this.params.set("PREF", this.count("pref", 100));
	}

	/** `pref` as the one mark vCard 3.0 has, for the most preferred: any other rank has no place. */
	mostPreferred(this: Source<{ pref?: number }>): void {
		const pref = this.take("pref");
		if (pref === 1) this.params.set("PREF", "1");
		else if (pref !== undefined) {
			this.noPlace(this.at("pref"), `The rank ${excerpt(String(pref))} of a preference`);
		}
	}

	/** `listAs` as INDEX. */
	index(this: Source<{ listAs?: number }>): void {
		this.params.set("INDEX", this.count("listAs", MAX_INDEX));
	}

	/** A whole number from 1 to `max` as a parameter writes it; any other is said. */
	private count<K extends keyof T & string>(member: K, max: number): string | undefined {
		const value: unknown = this.take(member);
		if (value === undefined) return undefined;
		if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max) {
			return String(value);
		}
		const message = `${member} ${excerpt(String(value))} is not written: vCard counts it from 1 to ${max}`;
		this.ctx.report("error", "not-exported", message, this.at(member));
		return undefined;
	}

	/**
	 * Takes the label of the object, to be written as the X-ABLabel of its group, in Apple's
	 * form when the object says it is a word of Apple's list. One the import would read as
	 * another, or not at all, is left out and said.
	 */
	label<K extends keyof T & string>(member: K): void {
		this.holdsLabel = true;
		const label = this.text(member);
		if (label === undefined) return;
		const form = builtinForm(this.object, label);
		const refusal = labelRefusal(label, form);
		if (refusal !== undefined) {
			this.notWritten(member, `The label ${excerpt(label)}`, refusal);
			return;
		}
		// Taken with the form alone: beside a label it does not say, the word has no place.
		if (form !== undefined) this.taken.add(BUILTIN_LABEL);
		this.labelled = { text: form ?? label, path: this.at(member), isRead: true };
	}

	/** Whether the line has a label to be written as the X-ABLabel of its group. */
	get hasLabel(): boolean {
		return this.labelled !== undefined;
	}

	/**
	 * Gives the line an X-ABLabel that is no label of the object: a word of Apple's own list,
	 * the service of an account. `path` is the pointer of the value that says it; `isRead`
	 * whether the import gives the text back as a label, where it drops a word of its tables.
	 */
	labelAs(text: string, path: string, isRead = false): void {
		this.holdsLabel = true;
		this.labelled = { text, path, isRead };
	}

	/**
	 * Takes the label of the object, to be written as a word of TYPE, `X-<label>`: how Android
	 * says a custom type. Returns the word; undefined when none is written, one no word can
	 * hold being said.
	 */
	typeLabel<K extends keyof T & string>(member: K, name: string): string | undefined {
		this.holdsLabel = true;
		const label = this.text(member);
		if (label === undefined) return undefined;
		if (!isTypeWord(label)) {
			const why =
				"a word of TYPE is not blank, and holds no comma, quote or control character";
			this.notWritten(member, `The label ${excerpt(label)}`, why);
			return undefined;
		}
		const word = `${CUSTOM_TYPE_PREFIX}${label}`;
		if (!isLabelWord(word, name)) {
			// `X-Other` is the type Other of an ADR, `X-Skype` the word of a Skype number.
			const message = `The label ${excerpt(label)} reads back as a word of TYPE and no label`;
			this.ctx.report("info", "export-altered", message, this.at(member));
		}
		if (
			this.params
				.keptValues("TYPE")
				?.some((kept) => kept.toLowerCase() === word.toLowerCase())
		) {
			// The writer writes a word of TYPE once: the kept one does not come back.
			const message = `The word ${excerpt(word)} of TYPE says the label again: it is written once`;
			const path = `${this.at("vCardParams")}/type`;
			this.ctx.report("info", "export-altered", message, path);
		}
		this.params.addTypes([word]);
		this.hasTypeLabel = true;
		return word;
	}

	/** Says that a member which has a place cannot be written, and why. */
	notWritten(member: string, what: string, why: string): void {
		this.ctx.report("error", "not-exported", `${what} is not written: ${why}`, this.at(member));
	}

	private noPlace(path: string, what: string): void {
		this.ctx.noPlace(what, path);
	}

	/**
	 * Files the property the object is written as, with its parameters, its group and its
	 * label, then says what the emitter did not take. Returns the group, null without one.
	 */
	file(place: Place, name: string, value: VValue): string | null {
		const { ctx, params, labelled } = this;
		if (labelled !== undefined) {
			const kept = params.group;
			const canHold = kept !== null && ctx.canLabel(kept, labelled.text);
			const group = canHold ? kept : ctx.newGroup();
			if (kept !== null && !canHold) {
				// The label is what a phone shows: it is kept, and the tie of the group is not.
				const message = `The group ${excerpt(kept)} is not written: its X-ABLabel would be the label of all it holds`;
				ctx.report("info", "not-exported", message, `${this.at("vCardParams")}/group`);
			}
			params.group = group;
		}
		const altId = params.keptValue("ALTID");
		if (altId !== undefined && !ctx.takeAltId(name, altId)) {
			// Two Nicknames of one line each kept its ALTID: written one per line, they would be
			// a set, and the second be read as the first said again.
			params.drop("ALTID");
			const message = `The ALTID ${excerpt(altId)} is not written: another ${name} of the Card has it`;
			ctx.report("info", "not-exported", message, `${this.at("vCardParams")}/altid`);
		}
		for (const key of params.overridden) {
			const message = `The parameter ${excerpt(key)} of vCardParams is not written: the Card says it itself`;
			ctx.report(
				"info",
				"not-exported",
				message,
				`${this.at("vCardParams")}/${jsonPointer.escape(key)}`,
			);
		}
		const { group } = params;
		// Of the words the object kept: a handler reads its own first, `x-mother` as a relation.
		const kept = params.keptValues("TYPE");
		const isLabelled = group !== null && ctx.hasKeptLabel(group);
		const hasLabel = labelled?.isRead === true || this.hasTypeLabel;
		const isLabel = (type: string) => isLabelWord(type, name);
		// The import reads one on that line whether or not the profile has a place for a label.
		const readsLabel = this.holdsLabel || this.readsLabel;
		const word = readsLabel && !hasLabel && !isLabelled && kept?.find(isLabel);
		if (typeof word === "string") {
			// What Android writes for a custom label: without an X-ABLabel, the import reads it so.
			const message = `The word ${excerpt(word)} of TYPE reads back as the label of the entry`;
			ctx.report("info", "export-altered", message, this.path);
		}
		if (name === "ADR" && this.keptOtherType) {
			// Kept by an Address a GEO or a TZ made, or written by hand: the normaliser rewrites it.
			const message =
				"The word X-OTHER of TYPE reads back as the word other: on an ADR it is a type";
			ctx.report("info", "export-altered", message, `${this.at("vCardParams")}/type`);
		}
		const tie = group !== null && group === params.keptGroup ? "kept" : "member";
		const property = { group, name, params: params.build(), value };
		ctx.add(place, this.path, property, tie);
		// Asked of the writer for a labelled line only: a label left alone would be kept as it is.
		const isLabelDue = labelled !== undefined && group !== null && !ctx.isRefused(property);
		// Taken by a line that is written: the group of a refused one is still to be labelled.
		if (isLabelDue && ctx.takeLabel(group)) {
			const text: VValue = { kind: "text", value: labelled.text };
			const label = { group, name: LABEL, params: new Map(), value: text };
			// Read with what it labels: it is no member of the group to the import.
			ctx.add(place, labelled.path, label, "none");
		}
		this.end(true);
		return group;
	}

	/**
	 * Says each member the emitter did not take: a vendor property, or one the profile has no
	 * place for. And the parameters, when no property was written to hold them.
	 */
	end(isWritten = false): void {
		const { vCardParams } = this.object;
		if (!isWritten && vCardParams !== undefined && Object.keys(vCardParams).length > 0) {
			this.noPlace(this.at("vCardParams"), "vCardParams");
		}
		for (const member of Object.keys(this.object)) {
			if (!this.taken.has(member)) this.noPlace(this.at(member), excerpt(member));
		}
	}
}

/** Whether a word of TYPE can hold a text in a 3.0 file: the writer has no escape for one. */
export function isTypeWord(text: string): boolean {
	return text.trim() !== "" && !/[,"\p{Cc}]/u.test(text);
}

/** Whether the import reads a word of TYPE as a label: on an ADR, `X-OTHER` is the type Other. */
function isLabelWord(word: string, name: string): boolean {
	return isCustomType(word) && !(name === "ADR" && word.toLowerCase() === OTHER_TYPE);
}

/**
 * Why the import would not give a label back as it is; undefined when it would. `form` is
 * the label as Apple writes a word of its list, when that is how it is written.
 */
function labelRefusal(label: string, form: string | undefined): string | undefined {
	if (label.trim() === "") return "it is blank";
	// A typed text in Apple's form: `_$!<>!$_` alone holds no word, and is read as it is.
	if (form === undefined && builtinWord(label) !== undefined) {
		return "the import reads it as a word of Apple's own list";
	}
	if ((form ?? label).length > MAX_LABEL_COPIES) {
		return `the import reads no label over ${MAX_LABEL_COPIES} characters`;
	}
	return undefined;
}
