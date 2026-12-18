import type { Context, Contexts, VCardParams } from "@vcards-io/jscontact";
import { excerpt, SKYPE_NUMBER_TYPE, type VParams, type VProperty } from "@vcards-io/vcard";
import type { ConvertContext } from "./context.js";
import { isKeptParam, toJCardParams } from "./jcard.js";

/**
 * The parameters of one property while its handler reads them: what it takes is gone, and
 * what is left when it is done is kept in `vCardParams`. VALUE is never among them.
 */
export class ParamReader {
	private readonly left: VParams;
	private written: VCardParams | undefined;
	private label: string | undefined;

	constructor(readonly source: VProperty) {
		this.left = new Map(source.params);
		this.left.delete("VALUE");
	}

	/** The parameters no handler took. */
	get rest(): ReadonlyMap<string, readonly string[]> {
		return this.left;
	}

	/**
	 * The parameters no handler took that the Card can keep. What a handler decides by what a
	 * line says besides, it decides by these: a file written back has no other.
	 */
	get kept(): (readonly string[])[] {
		return [...this.left].filter(([name]) => isKeptParam(name)).map(([, values]) => values);
	}

	/**
	 * The parameters no handler took, as `vCardParams` holds them: a copy for each object made
	 * of the property, and one warning for a name that cannot be kept, however many they are.
	 */
	write(ctx: ConvertContext): VCardParams {
		this.written ??= toJCardParams(this.left, this.source, ctx);
		// Not structuredClone: it copies each string, and a long value would weigh once per object.
		const copies = Object.entries(this.written).map(([name, value]) => [
			name,
			typeof value === "string" ? value : [...value],
		]);
		return Object.fromEntries(copies);
	}

	/** Takes a parameter of one value that `read` makes something of; any other is left. */
	take<T>(name: string, read: (value: string) => T | undefined): T | undefined {
		return this.takeList(name, ([only, ...others]) =>
			only === undefined || others.length > 0 ? undefined : read(only),
		);
	}

	/** Takes a parameter whole when `read` makes something of its values together. */
	takeList<T>(name: string, read: (values: readonly string[]) => T | undefined): T | undefined {
		const values = this.left.get(name);
		const result = values === undefined ? undefined : read(values);
		if (result !== undefined) this.left.delete(name);
		return result;
	}

	/**
	 * Takes the custom label Android writes as `TYPE=X-<label>`, prefix removed as AOSP removes
	 * it: the first such word, the same for each object made of the property.
	 */
	takeLabel(): string | undefined {
		if (this.label !== undefined) return this.label;
		let isTaken = false;
		[this.label] = this.takeEach("TYPE", (type) => {
			if (isTaken || !isCustomType(type)) return undefined;
			isTaken = true;
			return type.slice(CUSTOM_TYPE_PREFIX.length);
		});
		return this.label;
	}

	/** Takes the values of a parameter that `read` makes something of, and leaves the others. */
	takeEach<T>(name: string, read: (value: string) => T | undefined): T[] {
		const taken: T[] = [];
		const kept: string[] = [];
		for (const value of this.left.get(name) ?? []) {
			const result = read(value);
			if (result === undefined) kept.push(value);
			else taken.push(result);
		}
		if (kept.length > 0) this.left.set(name, kept);
		else this.left.delete(name);
		return taken;
	}
}

const CUSTOM_TYPE_PREFIX = "x-";

/** A word a user wrote: the prefix alone is none, nor is the normaliser's own for a Skype number. */
export function isCustomType(type: string): boolean {
	const word = type.toLowerCase();
	if (word === CUSTOM_TYPE_PREFIX || word === SKYPE_NUMBER_TYPE) return false;
	return word.startsWith(CUSTOM_TYPE_PREFIX);
}

/** The value of a parameter that has exactly one. */
export function soleParam(p: VProperty, name: string): string | undefined {
	const [only, ...others] = p.params.get(name) ?? [];
	return others.length === 0 ? only : undefined;
}

/** Whether a property says it is derived from the others: RFC 9555 2.3.7 lets it go unread. */
export function isDerived(p: VProperty): boolean {
	return soleParam(p, "DERIVED")?.toLowerCase() === "true";
}

/** Says which parameters are lost, and the group, when the Card has no object to keep them in. */
export function loseParams(params: ParamReader, ctx: ConvertContext): void {
	const p = params.source;
	if (ctx.links.isTied(p)) {
		const message = `Group ${excerpt(p.group ?? "")} of ${p.name} dropped: the Card holds the value of ${p.name} and no group of it`;
		ctx.info("parameter-dropped", message, p);
	}
	for (const [name, values] of params.rest) {
		const message = `Parameter ${excerpt(name)} dropped with its value ${excerpt(values.join(","))}: the Card holds the value of ${p.name} and no parameter of it`;
		ctx.info("parameter-dropped", message, p);
	}
}

/**
 * SORT-AS is one list whatever its quoting: an item per component of its property, in their
 * order. The space after a comma is no part of a key (a 3.0 `SORT-STRING:Harten, Rene`).
 */
export function sortKeys(values: readonly string[]): string[] {
	return values.flatMap((value) => value.split(",").map((key) => key.trim()));
}

/** An object without its undefined properties: what is absent is absent, not `undefined`. */
export function defined<T extends object>(
	object: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
	const entries = Object.entries(object).filter(([, value]) => value !== undefined);
	return Object.fromEntries(entries) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

/** A set as JSContact writes one, undefined when it has no key. */
export function flags<Key extends string>(keys: readonly Key[]): { [K in Key]?: true } | undefined {
	if (keys.length === 0) return undefined;
	return Object.fromEntries(keys.map((key) => [key, true])) as { [K in Key]?: true };
}

export function nonEmpty(value: string): string | undefined {
	return value === "" ? undefined : value;
}

/** A position in a list, from 1: `INDEX`. */
export function positiveInteger(value: string): number | undefined {
	return /^[1-9]\d{0,8}$/.test(value) ? Number(value) : undefined;
}

export const CONTEXT_OF_TYPE: ReadonlyMap<string, Context> = new Map([
	["home", "private"],
	["work", "work"],
]);

/** `contexts` from the `home` and `work` of TYPE; its other words stay in the parameter. */
export function readContexts(params: ParamReader): Contexts | undefined {
	return flags(params.takeEach("TYPE", (type) => CONTEXT_OF_TYPE.get(type.toLowerCase())));
}

/** `pref` from a PREF of 1 to 100; any other is no preference of JSContact and stays. */
export function readPref(params: ParamReader): number | undefined {
	return params.take("PREF", (value) => {
		const pref = /^\d{1,3}$/.test(value) ? Number(value) : 0;
		return pref >= 1 && pref <= 100 ? pref : undefined;
	});
}

/** The two properties most entries share, each when its parameter gives it. */
export function readContextsAndPref(params: ParamReader): { contexts?: Contexts; pref?: number } {
	return defined({ contexts: readContexts(params), pref: readPref(params) });
}
