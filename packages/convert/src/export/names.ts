// The Name of a Card back to its properties, FN and N: `names.ts` read the other way.

import { type Card, jsonPointer, type Name } from "@vcards-io/jscontact";
import { excerpt, type VParams, type VProperty } from "@vcards-io/vcard";
import { NAME_KINDS, PHONETIC_LINES, REPEATED_IN, scriptOf } from "../names.js";
import { type Emitter, type ExportContext, hasText, property } from "./context.js";
import { sortAsParam, sortKey, trimEnd } from "./entries.js";
import {
	type Layout,
	placeComponents,
	saysAgain,
	structured,
	sweepPhonetics,
	writeComponents,
} from "./phonetics.js";
import { Source } from "./source.js";

const FULL = "/name/full";

/**
 * `FN` is `name.full`. Without one it is what `derive` makes of the Card, said in the file
 * when `isMarked` (`DERIVED=TRUE`, which 4.0 has) and by an issue when not.
 */
function writeFullName(
	card: Card,
	ctx: ExportContext,
	derive: (card: Card) => string | undefined,
	isMarked: boolean,
): void {
	const full = card.name?.full;
	if (hasText(full, FULL, ctx)) {
		ctx.add("FN", FULL, property("FN", { kind: "text", value: full }));
		return;
	}
	const derived = derive(card) ?? "";
	const params: VParams = new Map();
	if (isMarked) params.set("DERIVED", ["TRUE"]);
	else if (derived !== "") {
		const message = `FN is made of the rest of the Card, ${excerpt(derived)}: the file reads back with it as the full name`;
		ctx.report("info", "export-altered", message, FULL);
	}
	// Both versions want an FN, and a phone with no name to show reads an empty one as none.
	ctx.add("FN", FULL, property("FN", { kind: "text", value: derived }, params));
}

/**
 * The X-PHONETIC lines of a Name, by the kind each says: the `phonetic` of the given name, of
 * the second one and of the surname. Takes `phoneticScript`, which the import reads off them.
 */
function phoneticLines(source: Source<Name>): VProperty[] {
	const { ctx } = source;
	const components = (source.object.components ?? []).filter(({ value }) => value !== "");
	const script = source.take("phoneticScript");
	const lines: VProperty[] = [];
	for (const [name, kind] of PHONETIC_LINES) {
		const said = components.filter((component) => component.kind === kind);
		const spoken = said.flatMap(({ phonetic = "" }) => (phonetic === "" ? [] : [phonetic]));
		if (spoken.length === 0) continue;
		// Of the one value N has for its kind: the values of a kind are written as one.
		lines.push(property(name, { kind: "text", value: spoken.join(" ") }));
	}
	sweepPhonetics(source, (kind) => [...PHONETIC_LINES.values()].some((said) => said === kind));
	const texts = lines.map(({ value }) => (value.kind === "text" ? value.value : ""));
	const read = scriptOf(texts.join(" "));
	if (lines.length === 0) {
		if (script !== undefined) ctx.noPlace("The phonetic script", source.at("phoneticScript"));
	} else if (read === undefined) {
		const message =
			"The pronunciation is written as a phone reads it, and reads back in vCardProps: its lines say no one script";
		ctx.report("warning", "export-altered", message, source.at("components"));
		if (script !== undefined) ctx.noPlace("The phonetic script", source.at("phoneticScript"));
	} else if (script !== undefined && script !== read) {
		const message = `The phonetic script ${excerpt(script)} reads back as ${read}, the script of the letters`;
		ctx.report("info", "export-altered", message, source.at("phoneticScript"));
	}
	return lines;
}

/**
 * FN and N as a phone reads them: both always, N in the five components of vCard 3.0, each
 * of one value, and the pronunciation in the X-PHONETIC lines. A sort key has no place: AOSP
 * reads it as one.
 */
export function phoneName(derive: (card: Card) => string | undefined): Emitter {
	return {
		members: ["name"],
		emit(card, ctx) {
			writeFullName(card, ctx, derive, false);
			const source = new Source<Name>(card.name ?? {}, "/name", ctx);
			source.take("full");
			const { values } = placeComponents(source, NAME);
			if (values.slice(LEGACY_COUNT).some((items) => items.length > 0)) {
				const message =
					"A secondary surname reads back as a surname, and a generation as a credential: vCard 3.0 has five components";
				ctx.report("warning", "export-altered", message, source.at("components"));
			}
			const listed = saidAgain(values).slice(0, LEGACY_COUNT);
			if (listed.some((items) => items.length > 1)) {
				const message =
					"The values of one component of the name are written as one, a space between them: a phone holds one text for each, and shows a list with its comma";
				ctx.report("warning", "export-altered", message, source.at("components"));
			}
			const written = listed.map((items) => (items.length > 1 ? [items.join(" ")] : items));
			const lines = phoneticLines(source);
			// Written for no component too: 3.0 wants an N, and an empty one names nobody.
			source.file("N", "N", structured(written));
			for (const line of lines) ctx.add("N", source.at("components"), line);
		},
	};
}

/** FN alone, for a phone until its N is written: what a Name holds besides `full` is said. */
export function fullName(derive: (card: Card) => string | undefined): Emitter {
	return {
		members: ["name"],
		emit(card, ctx) {
			for (const member of Object.keys(card.name ?? {})) {
				if (member === "full" || member === "@type") continue;
				const path = `/name/${jsonPointer.escape(member)}`;
				ctx.noPlace(`${excerpt(member)} of the name`, path);
			}
			writeFullName(card, ctx, derive, false);
		},
	};
}

const NAME: Layout = {
	count: NAME_KINDS.length,
	indexOf: new Map(NAME_KINDS.map((kind, index) => [kind, index])),
	readOrder: NAME_KINDS.map((_, index) => index),
};

/** The components N has in RFC 6350: the secondary surname and the generation came after. */
const LEGACY_COUNT = 5;

/**
 * SORT-AS from `sortAs`, each key at the position its kind has in N. A key of a kind N has
 * not, or of no component that is written, is said: the import would read none of the keys.
 */
function sortAsOf(
	source: Source<Name>,
	values: readonly (readonly string[])[],
): string | undefined {
	const keys = NAME_KINDS.map(() => "");
	for (const [kind, key] of Object.entries(source.take("sortAs") ?? {})) {
		const index = NAME.indexOf.get(kind);
		const path = `${source.at("sortAs")}/${jsonPointer.escape(kind)}`;
		if (index === undefined) {
			source.ctx.noPlace(`The sort key of ${excerpt(kind)}`, path);
		} else if ((values[index]?.length ?? 0) === 0) {
			const message = `The sort key of ${kind} is not written: the name has no such component`;
			source.ctx.report("error", "not-exported", message, path);
		} else {
			keys[index] = sortKey(key ?? "", path, source.ctx) ?? "";
		}
	}
	return sortAsParam(keys);
}

/** A copy of the values where a component is said again in another, as RFC 9554 2.2 asks. */
function saidAgain(values: readonly (readonly string[])[]): string[][] {
	const said = values.map((items) => [...items]);
	for (const [index, again] of REPEATED_IN) said[index]?.push(...(values[again] ?? []));
	return said;
}

/** N and, with a pronunciation, the second N of its ALTID set; nothing for no component. */
function writeComponentsOf(source: Source<Name>): void {
	const { ctx } = source;
	const { placed, spoken } = writeComponents(source, NAME);
	const { values } = placed;
	source.params.set("SORT-AS", sortAsOf(source, values));
	const said = (items: readonly string[] = []) => items.filter((item) => item !== "");
	const isSaidTwice = [...REPEATED_IN].some(
		([index, again]) =>
			saysAgain(said(values[index]), said(values[again])) ||
			saysAgain(said(placed.spoken[index]), said(placed.spoken[again])),
	);
	if (isSaidTwice) {
		// A secondary surname is said among the surnames too: the import reads one of the two.
		const message =
			"A surname that is also a secondary surname, or a credential that is also a generation, reads back once";
		ctx.report("warning", "export-altered", message, source.at("components"));
	}
	if (values.every((items) => items.length === 0)) {
		source.end();
		return;
	}
	// Five components, as RFC 6350 has them, unless the name holds one RFC 9554 added.
	const isLong = values.slice(LEGACY_COUNT).some((items) => items.length > 0);
	const count = isLong ? NAME.count : LEGACY_COUNT;
	source.file("N", "N", structured(saidAgain(values).slice(0, count)));
	if (spoken === undefined) return;
	const value = structured(placed.spoken.map(trimEnd).slice(0, count));
	ctx.add("N", source.at("components"), { group: null, name: "N", params: spoken, value });
}

/** FN and N: the whole Name, as `rfc` writes it. */
export function name(derive: (card: Card) => string | undefined): Emitter {
	return {
		members: ["name"],
		emit(card, ctx) {
			writeFullName(card, ctx, derive, true);
			if (card.name === undefined) return;
			const source = new Source(card.name, "/name", ctx);
			source.take("full");
			writeComponentsOf(source);
		},
	};
}
