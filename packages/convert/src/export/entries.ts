// The entries of the maps of a Card back to their properties: `entries.ts` read the other way.

import {
	type Card,
	GRAMMATICAL_GENDERS,
	isListed,
	jsonPointer,
	NICKNAME_KIND,
	NICKNAME_KINDS,
	type OnlineService,
	type Organization,
	PERSONAL_INFO_LEVELS,
	RELATION_TYPES,
	type Resource,
	type Title,
	VENDOR_LABEL,
	VENDOR_PREFIX,
	VENDOR_RELATIONS,
} from "@vcards-io/jscontact";
import {
	excerpt,
	formatTimestamp,
	LANGUAGE_TAG,
	NICKNAME_KIND_PARAM,
	type VValue,
} from "@vcards-io/vcard";
import type { Entries } from "../context.js";
import { EXPERTISE_LEVELS, FEATURE_OF_TYPE } from "../entries.js";
import { CONTEXT_OF_TYPE, sortKeys } from "../params.js";
import { builtinForm, type Emitter, type ExportContext, type Place } from "./context.js";
import { Source } from "./source.js";
import { isKey, isUri, utcTimestamp } from "./values.js";

/** A table of the import read backwards: of two words for one value, the first is written. */
export function inverse<Word extends string, Value extends string>(
	table: ReadonlyMap<Word, Value>,
): ReadonlyMap<string, Word> {
	return new Map([...table].toReversed().map(([word, value]) => [value, word]));
}

export const TYPE_OF_CONTEXT = inverse(CONTEXT_OF_TYPE);
export const TYPE_OF_FEATURE = inverse(FEATURE_OF_TYPE);
const WORD_OF_LEVEL = inverse(EXPERTISE_LEVELS);

/** The maps of a Card whose entries are written one by one. */
type Collection = Exclude<keyof Entries, "pronouns">;

/** The emitter of a map of the Card: `write` files each entry, or says why not. */
export function entries<C extends Collection>(
	member: C,
	write: (source: Source<Entries[C]>) => void,
): Emitter {
	return {
		members: [member],
		emit(card, ctx) {
			// One map of the Card, as its key says: the type cannot follow a key that varies.
			const map = (card[member] ?? {}) as Record<string, Entries[C]>;
			for (const [id, entry] of Object.entries(map)) {
				write(new Source(entry, `/${member}/${jsonPointer.escape(id)}`, ctx));
			}
		},
	};
}

export const text = (value: string): VValue => ({ kind: "text", value });
export const uri = (value: string): VValue => ({ kind: "uri", value });

export const nicknames = entries("nicknames", (source) => {
	const name = source.required("name");
	if (name === undefined) return;
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	const kind = source.take(NICKNAME_KIND);
	if (isListed(NICKNAME_KINDS, kind)) source.params.set(NICKNAME_KIND_PARAM, kind);
	else if (kind !== undefined) {
		source.ctx.noPlace(`The kind ${excerpt(String(kind))}`, source.at(NICKNAME_KIND));
	}
	source.label(VENDOR_LABEL);
	// One per line: each has its own parameters, and a list is one text to AOSP.
	source.file("NICKNAME", "NICKNAME", { kind: "text-list", values: [name] });
});

export const emails = entries("emails", (source) => {
	const address = source.required("address");
	if (address === undefined) return;
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	source.label("label");
	source.file("EMAIL", "EMAIL", text(address));
});

export const phones = entries("phones", (source) => {
	const number = source.required("number");
	if (number === undefined) return;
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	source.params.addTypes(source.words("features", (feature) => TYPE_OF_FEATURE.get(feature)));
	source.label("label");
	// As held: a `tel:` URI is one in the file too, which the writer says with VALUE.
	source.file("TEL", "TEL", isUri(number) ? uri(number) : text(number));
});

export const IMPP = "impp";

/**
 * Whether the import drops the label of an account for saying its service again, as Apple's
 * files do. Not one written in Apple's form, which the normaliser compares with no service.
 */
export function repeatsService(account: OnlineService, service: string | undefined): boolean {
	const { label } = account;
	if (label === undefined || builtinForm(account, label) !== undefined) return false;
	return label.trim().toLowerCase() === service?.toLowerCase();
}

export const onlineServices = entries("onlineServices", (source: Source<OnlineService>) => {
	const address = source.text("uri");
	const user = source.text("user");
	if (address === undefined && user === undefined) {
		source.refuse("it has no uri and no user");
		return;
	}
	const service = source.text("service");
	source.params.set("SERVICE-TYPE", service);
	// IMPP holds a URI; a user name alone is the text of a SOCIALPROFILE.
	const isImpp = source.object.vCardName === IMPP && address !== undefined;
	if (isImpp) source.take("vCardName");
	if (address !== undefined) source.params.set("USERNAME", user);
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	if (isImpp && repeatsService(source.object, service)) {
		const message = `The label ${excerpt(source.take("label") ?? "")} is not written: the import drops a label that says the service of an IMPP again`;
		source.ctx.report("warning", "export-altered", message, source.at("label"));
	} else {
		source.label("label");
	}
	const value = address === undefined ? text(user ?? "") : uri(address);
	source.file("IMPP", isImpp ? "IMPP" : "SOCIALPROFILE", value);
});

export const preferredLanguages = entries("preferredLanguages", (source) => {
	const language = source.required("language");
	if (language === undefined) return;
	if (!LANGUAGE_TAG.test(language)) {
		source.refuse(`${excerpt(language)} is no language tag`);
		return;
	}
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	source.file("LANG", "LANG", { kind: "language-tag", value: language });
});

/** What every resource has: a URI, its media type, and the parameters most entries share. */
function resource(source: Source<Resource>, place: Place, name: string): void {
	const address = source.required("uri");
	if (address === undefined) return;
	source.params.set("MEDIATYPE", source.text("mediaType"));
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	source.label("label");
	source.file(place, name, uri(address));
}

/**
 * The emitter of resources whose kind says the property: one of a kind that has none is left
 * out, vCard having no property to tell it from another.
 */
function resources(
	member: "calendars" | "directories" | "media",
	names: ReadonlyMap<string, readonly [Place, string]>,
): Emitter {
	return entries(member, (source: Source<Resource & { listAs?: number }>) => {
		const kind = source.take("kind") ?? "";
		const [place, name] = names.get(kind) ?? [];
		if (place === undefined || name === undefined) {
			source.ctx.noPlace(`An entry of kind ${excerpt(kind)}`, source.path);
			return;
		}
		// INDEX orders the directories only (RFC 9555 2.3.10).
		if (member === "directories") source.index();
		resource(source, place, name);
	});
}

export const calendars = resources(
	"calendars",
	new Map([
		["calendar", ["CALURI", "CALURI"]],
		["freeBusy", ["CALURI", "FBURL"]],
	]),
);

export const directories = resources(
	"directories",
	new Map([
		["entry", ["SOURCE", "SOURCE"]],
		["directory", ["SOURCE", "ORG-DIRECTORY"]],
	]),
);

// Each kind has its place: the pictures go last, a line of base64 hiding what follows it.
export const media = resources(
	"media",
	new Map([
		["logo", ["LOGO", "LOGO"]],
		["sound", ["SOUND", "SOUND"]],
		["photo", ["PHOTO", "PHOTO"]],
	]),
);

/** A link is one whatever its kind: of a kind vCard has not, the kind alone has no place. */
export const links = entries("links", (source) => {
	const isContact = source.object.kind === "contact";
	if (isContact) source.take("kind");
	resource(source, "URL", isContact ? "CONTACT-URI" : "URL");
});

export const cryptoKeys = entries("cryptoKeys", (source) => resource(source, "KEY", "KEY"));

export const schedulingAddresses = entries("schedulingAddresses", (source) => {
	const address = source.required("uri");
	if (address === undefined) return;
	source.pref();
	source.contexts(TYPE_OF_CONTEXT);
	source.label("label");
	source.file("CALURI", "CALADRURI", uri(address));
});

export const notes = entries("notes", (source) => {
	const note = source.required("note");
	if (note === undefined) return;
	const created = source.take("created");
	if (created !== undefined) {
		const value = utcTimestamp(created, "CREATED", source.at("created"), source.ctx);
		if (value !== undefined) source.params.set("CREATED", formatTimestamp(value));
	}
	const author = source.take("author");
	if (author !== undefined) {
		const by = new Source(author, source.at("author"), source.ctx);
		source.params.set("AUTHOR-NAME", by.text("name"));
		source.params.set("AUTHOR", by.text("uri"));
		by.end();
	}
	source.file("NOTE", "NOTE", text(note));
});

const PERSONAL_INFO: ReadonlyMap<string, string> = new Map([
	["expertise", "EXPERTISE"],
	["hobby", "HOBBY"],
	["interest", "INTEREST"],
]);

export const personalInfo = entries("personalInfo", (source) => {
	const kind = source.take("kind");
	const name = PERSONAL_INFO.get(kind);
	if (name === undefined) {
		source.ctx.noPlace(`An entry of kind ${excerpt(kind)}`, source.path);
		return;
	}
	const value = source.required("value");
	if (value === undefined) return;
	const level = source.take("level");
	if (isListed(PERSONAL_INFO_LEVELS, level)) {
		// RFC 6715 has words of its own for the level of an expertise.
		source.params.set("LEVEL", kind === "expertise" ? WORD_OF_LEVEL.get(level) : level);
	} else if (level !== undefined) {
		source.ctx.noPlace(`The level ${excerpt(level)}`, source.at("level"));
	}
	source.index();
	source.label("label");
	source.file("EXPERTISE", name, text(value));
});

/** The word of TYPE a kind of relation is written as: `x-mother` for one of the phones. */
export function typeOfRelation(kind: string): string | undefined {
	if (isListed(RELATION_TYPES, kind)) return kind;
	const name = kind.startsWith(VENDOR_PREFIX) ? kind.slice(VENDOR_PREFIX.length) : undefined;
	return isListed(VENDOR_RELATIONS, name) ? `x-${name}` : undefined;
}

export const relatedTo: Emitter = {
	members: ["relatedTo"],
	emit(card, ctx) {
		for (const [key, relation] of Object.entries(card.relatedTo ?? {})) {
			const source = new Source(relation, `/relatedTo/${jsonPointer.escape(key)}`, ctx);
			if (!isKey(key, source.path, ctx)) continue;
			source.params.addTypes(source.words("relation", typeOfRelation));
			source.label(VENDOR_LABEL);
			// The Card keeps no VALUE: a key that has a scheme names a card, any other a person.
			source.file("RELATED", "RELATED", isUri(key) ? uri(key) : text(key));
		}
	},
};

export const speakToAs: Emitter = {
	members: ["speakToAs"],
	emit(card, ctx) {
		if (card.speakToAs === undefined) return;
		const source = new Source(card.speakToAs, "/speakToAs", ctx);
		const pronouns = Object.entries(source.take("pronouns") ?? {});
		const gender = source.take("grammaticalGender");
		// GRAMGENDER is the line of the object: without one its parameters have no place.
		if (isListed(GRAMMATICAL_GENDERS, gender)) {
			source.file("GRAMGENDER", "GRAMGENDER", text(gender));
		} else {
			if (gender !== undefined) {
				ctx.noPlace(`The gender ${excerpt(gender)}`, source.at("grammaticalGender"));
			}
			source.end();
		}
		for (const [id, entry] of pronouns) {
			const said = new Source(entry, `/speakToAs/pronouns/${jsonPointer.escape(id)}`, ctx);
			const value = said.required("pronouns");
			if (value === undefined) continue;
			said.pref();
			said.contexts(TYPE_OF_CONTEXT);
			said.file("GRAMGENDER", "PRONOUNS", text(value));
		}
	},
};

const TITLE_NAMES: ReadonlyMap<string, string> = new Map([
	["title", "TITLE"],
	["role", "ROLE"],
]);

/** A list without the empty texts that end it. */
export function trimEnd(items: readonly string[]): string[] {
	return items.slice(0, items.findLastIndex((item) => item !== "") + 1);
}

/**
 * A sort key as SORT-AS gives it back: the import splits the parameter at each comma and
 * trims what it finds, so a key that has one, or a space at an end, is said and left out.
 */
export function sortKey(key: string, path: string, ctx: ExportContext): string | undefined {
	if (key !== "" && key === key.trim() && !key.includes(",")) return key;
	const message = `The sort key ${excerpt(key)} is not written: SORT-AS holds no empty key, no comma and no space at an end`;
	ctx.report("error", "not-exported", message, path);
	return undefined;
}

/**
 * SORT-AS, a key per component: one value, as RFC 6350 prints it, the writer leaving an
 * empty value of a list out and so moving the keys after it.
 */
export function sortAsParam(keys: readonly string[]): string | undefined {
	const said = trimEnd(keys);
	return said.length === 0 ? undefined : said.join(",");
}

/**
 * The name and the sort key of an organization or of a unit, as a component of ORG. An empty
 * name is said by `sayEmpty`, a unit telling it at the list; the key is taken with `hasKeys`.
 */
function orgPart(
	source: Source<{ name?: string; sortAs?: string }>,
	sayEmpty: boolean,
	hasKeys: boolean,
): { name: string; key: string } {
	const name = (sayEmpty ? source.text("name") : source.take("name")) ?? "";
	const sortAs = hasKeys ? source.take("sortAs") : undefined;
	if (sortAs === undefined) return { name, key: "" };
	const key = name === "" ? undefined : sortKey(sortAs, source.at("sortAs"), source.ctx);
	if (name === "") source.notWritten("sortAs", "The sort key", "it is the key of no name");
	return { name, key: key ?? "" };
}

/**
 * The value of ORG, undefined when it names nothing. With `hasKeys` its sort keys are set as
 * SORT-AS; a phone, which reads one as a pronunciation, gets none.
 */
export function organizationValue(
	source: Source<Organization>,
	hasKeys = true,
): VValue | undefined {
	const units = (source.take("units") ?? []).map((unit, index) => {
		const held = new Source(unit, `${source.at("units")}/${index}`, source.ctx);
		const part = orgPart(held, false, hasKeys);
		held.end();
		return part;
	});
	// The import reads a unit by its name: one without a name would move those after it.
	const parts = [orgPart(source, true, hasKeys), ...units.filter((unit) => unit.name !== "")];
	if (parts.length <= units.length) {
		const message = "A unit of no name is not written";
		source.ctx.report("info", "not-exported", message, source.at("units"));
	}
	if (parts.every((part) => part.name === "")) return undefined;
	const value: VValue = { kind: "structured", components: parts.map((part) => [part.name]) };
	if (!hasKeys) return value;
	source.params.set("SORT-AS", sortAsParam(parts.map((part) => part.key)));
	// Keys the import could not read, for one of a component that had no name: that one is
	// not written, so the keys would now be read, each against the component before its own.
	const kept = sortKeys(source.params.keptValues("SORT-AS") ?? []);
	const isRead = kept.every((key, index) => key === "" || (parts[index]?.name ?? "") !== "");
	if (kept.some((key) => key !== "") && isRead) {
		source.params.drop("SORT-AS");
		const message =
			"The parameter SORT-AS of vCardParams is not written: its keys are those of other components than the file has";
		source.ctx.report("info", "not-exported", message, `${source.at("vCardParams")}/sort-as`);
	}
	return value;
}

/** A title while the organizations are written: where it is to go is told by them. */
interface Held {
	readonly source: Source<Title>;
	/** TITLE or ROLE. */
	readonly name: string;
}

/** Writes a title, in `group` when it is given one; false when it is left out. */
function writeTitle({ source, name }: Held, group?: string): boolean {
	const value = source.required("name");
	if (value === undefined) return false;
	source.take("kind");
	source.take("organizationId");
	if (group !== undefined) source.params.group = group;
	source.file("ORG", name, text(value));
	return true;
}

/** The titles of a Card that have a property, by the organization each names; `""` for none. */
function titlesByOrganization(card: Card, ctx: ExportContext): Map<string, Held[]> {
	// An Id is short, as the validator has it: a key like another.
	const titles = new Map<string, Held[]>();
	for (const [id, title] of Object.entries(card.titles ?? {})) {
		const source = new Source(title, `/titles/${jsonPointer.escape(id)}`, ctx);
		const name = TITLE_NAMES.get(title.kind ?? "title");
		if (name === undefined) {
			ctx.noPlace(`A title of kind ${excerpt(title.kind ?? "")}`, source.path);
			continue;
		}
		const held = titles.get(title.organizationId ?? "");
		if (held === undefined) titles.set(title.organizationId ?? "", [{ source, name }]);
		else held.push({ source, name });
	}
	return titles;
}

/**
 * ORG, each followed by the titles that name it, in one group with it (RFC 9555 2.9.6). A
 * title that kept a group of its own stays in it: taken out, it would leave what that ties.
 */
export const organizations: Emitter = {
	members: ["organizations", "titles"],
	emit(card, ctx) {
		const titles = titlesByOrganization(card, ctx);
		const loose = titles.get("") ?? [];
		titles.delete("");
		/** The titles written beside the group of their organization: no line says their link. */
		const apart: Held[] = [];
		let organizations = 0;
		let grouped = 0;
		for (const [id, organization] of Object.entries(card.organizations ?? {})) {
			const path = `/organizations/${jsonPointer.escape(id)}`;
			const source = new Source(organization, path, ctx);
			const value = organizationValue(source);
			if (value === undefined) {
				source.refuse("it names no organization and no unit");
				continue;
			}
			source.contexts(TYPE_OF_CONTEXT);
			const held = titles.get(id) ?? [];
			titles.delete(id);
			const own = source.params.keptGroup;
			const isApart = ({ source: { params } }: Held) =>
				params.keptGroup !== null && params.keptGroup !== own;
			const [staying, joining] = [held.filter(isApart), held.filter((t) => !isApart(t))];
			if (joining.length > 0) source.params.group ??= ctx.newGroup();
			const group = source.file("ORG", "ORG", value) ?? undefined;
			organizations++;
			for (const title of joining) grouped += Number(writeTitle(title, group));
			apart.push(...staying.filter((title) => writeTitle(title)));
		}
		// What names an organization the file has not is written as a title of none.
		const orphans = [...titles.values()].flat();
		for (const { source } of orphans) {
			const why = "it names no organization the file has";
			source.notWritten("organizationId", "The organization of the title", why);
		}
		const alone = [...loose, ...orphans].filter((title) => writeTitle(title));
		const kinds = new Set([...alone, ...apart].map((title) => title.name));
		// What the import does for a phone: the titles of a card that links none by a group,
		// each of its own kind, are those of its one organization.
		const isLinked =
			organizations === 1 && grouped === 0 && kinds.size === alone.length + apart.length;
		for (const { source, name } of isLinked ? alone : []) {
			const message = `${name} reads back as held in the one organization of the Card`;
			ctx.report("info", "export-altered", message, source.path);
		}
		for (const { source, name } of isLinked ? [] : apart) {
			const message = `The organization of ${name} is not written: the title is in a group of its own, and not in that of its organization`;
			ctx.report("info", "not-exported", message, source.at("organizationId"));
		}
	},
};
