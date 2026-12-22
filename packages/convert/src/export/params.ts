import type { VCardParams } from "@vcards-io/jscontact";
import type { VParams } from "@vcards-io/vcard";
import { GROUP } from "../jcard.js";

/** `vCardParams`, or the parameters of a jCard property, as the model holds them. */
export interface ModelParams {
	/** What jCard keeps under `group`; null without one. */
	group: string | null;
	params: VParams;
}

/**
 * Parameters as jCard writes them, back to those of a property: names in capitals, each with
 * the list of its values, and the group apart. No name is checked: the writer does that.
 */
export function fromJCardParams(source: VCardParams): ModelParams {
	const params: VParams = new Map();
	let group: string | null = null;
	for (const [key, value] of Object.entries(source)) {
		const values = typeof value === "string" ? [value] : value;
		if (key === GROUP) {
			// A list is no group: joined, it is a name the writer refuses, and says.
			group = values.join(",").toLowerCase();
			continue;
		}
		const name = key.toUpperCase();
		const held = params.get(name);
		if (held === undefined) params.set(name, [...values]);
		// `type` and `TYPE` of a Card written by hand are one parameter.
		else for (const item of values) held.push(item);
	}
	return { group, params };
}

const TYPE = "TYPE";

/**
 * The parameters of one property while its emitter writes them, `ParamReader` the other way:
 * those the emitter sets come first, then what the object kept in `vCardParams`.
 */
export class ParamWriter {
	/** The group of the property: the one the object kept, until its emitter gives another. */
	group: string | null;
	/** The group the object kept in `vCardParams`. */
	readonly keptGroup: string | null;
	private readonly kept: VParams;
	private readonly own: VParams = new Map();

	constructor(private readonly source: VCardParams = {}) {
		({ group: this.group, params: this.kept } = fromJCardParams(source));
		this.keptGroup = this.group;
	}

	/** The value the object kept of a parameter, when it has exactly one. */
	keptValue(name: string): string | undefined {
		const [only, ...others] = this.kept.get(name) ?? [];
		return others.length === 0 ? only : undefined;
	}

	/** The values the object kept of a parameter. */
	keptValues(name: string): readonly string[] | undefined {
		return this.kept.get(name);
	}

	/** Leaves out a parameter the object kept: the emitter says why. */
	drop(name: string): void {
		this.kept.delete(name);
	}

	/** Leaves out every parameter the object kept but those named; false when it drops none. */
	keepOnly(names: ReadonlySet<string>): boolean {
		const dropped = [...this.kept.keys()].filter((name) => !names.has(name));
		for (const name of dropped) this.kept.delete(name);
		return dropped.length > 0;
	}

	/** Every word of TYPE so far: those of the emitter, then those the object kept. */
	get types(): readonly string[] {
		return [...(this.own.get(TYPE) ?? []), ...(this.kept.get(TYPE) ?? [])];
	}

	/** Writes each word of TYPE the object kept as `rewrite` gives it, and none for undefined. */
	mapKeptTypes(rewrite: (word: string) => string | undefined): void {
		const words = (this.kept.get(TYPE) ?? []).flatMap((word) => rewrite(word) ?? []);
		if (words.length > 0) this.kept.set(TYPE, words);
		else this.kept.delete(TYPE);
	}

	/** Sets a parameter of the emitter's own; nothing for no value. */
	set(name: string, ...values: readonly (string | undefined)[]): void {
		const said = values.filter((value) => value !== undefined);
		if (said.length > 0) this.own.set(name, said);
	}

	/** Words of TYPE: those of the emitter stand before the ones the object kept. */
	addTypes(words: readonly string[]): void {
		if (words.length > 0) this.own.set(TYPE, [...(this.own.get(TYPE) ?? []), ...words]);
	}

	/** The keys of `vCardParams` that give way to a parameter the emitter sets itself. */
	get overridden(): string[] {
		return Object.keys(this.source).filter((key) => {
			const name = key.toUpperCase();
			return name !== TYPE && key !== GROUP && this.own.has(name);
		});
	}

	/** The parameters as the model holds them. */
	build(): VParams {
		const params: VParams = new Map(this.own);
		for (const [name, values] of this.kept) {
			if (name === TYPE) params.set(TYPE, [...(params.get(TYPE) ?? []), ...values]);
			else if (!params.has(name)) params.set(name, values);
		}
		return params;
	}
}
