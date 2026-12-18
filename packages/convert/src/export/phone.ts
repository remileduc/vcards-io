// What the two phone profiles write the same way (docs/plan.md, the table of the profiles):
// the organizations with their titles, the notes and the photos. The name is in `names.ts`.

import { jsonPointer, type Title } from "@vcards-io/jscontact";
import { excerpt, parseDataUri } from "@vcards-io/vcard";
import type { Emitter } from "./context.js";
import { entries, organizationValue, text, uri } from "./entries.js";
import { Source } from "./source.js";

const TITLE = "title";

/** Writes a title as a TITLE; false when it has no name, which is said. */
function writeTitle(source: Source<Title>): boolean {
	const name = source.required("name");
	if (name === undefined) return false;
	source.take("kind");
	source.take("organizationId");
	source.file("ORG", "TITLE", text(name));
	return true;
}

/**
 * ORG, each followed by the first TITLE that names it, and in no group: a phone gives a title
 * to the first organization that has none, and the import to the one organization of a card.
 */
export const phoneOrganizations: Emitter = {
	members: ["organizations", "titles"],
	emit(card, ctx) {
		// By the organization each names, `""` for none: an Id is short, a key like another.
		const titles = new Map<string, Source<Title>[]>();
		for (const [id, title] of Object.entries(card.titles ?? {})) {
			const source = new Source(title, `/titles/${jsonPointer.escape(id)}`, ctx);
			const kind = title.kind ?? TITLE;
			if (kind !== TITLE) {
				ctx.noPlace(`A title of kind ${excerpt(kind)}`, source.path);
				continue;
			}
			const held = titles.get(title.organizationId ?? "");
			if (held === undefined) titles.set(title.organizationId ?? "", [source]);
			else held.push(source);
		}
		const loose = titles.get("") ?? [];
		titles.delete("");
		const later: Source<Title>[] = [];
		const written: Source<Title>[] = [];
		let organizations = 0;
		// Those a title names go first: a phone gives a title to the first that has none.
		const all = Object.entries(card.organizations ?? {});
		const titled = all.filter(([id]) => titles.has(id));
		for (const [id, organization] of [...titled, ...all.filter(([id]) => !titles.has(id))]) {
			const path = `/organizations/${jsonPointer.escape(id)}`;
			const source = new Source(organization, path, ctx);
			const value = organizationValue(source, false);
			if (value === undefined) {
				source.refuse("it names no organization and no unit");
				continue;
			}
			if (value.kind === "structured" && value.components.length > 2) {
				const message = "A phone holds one department: it shows the units as one";
				ctx.report("warning", "export-altered", message, source.at("units"));
			}
			source.file("ORG", "ORG", value);
			organizations++;
			const [first, ...others] = titles.get(id) ?? [];
			titles.delete(id);
			if (first !== undefined && writeTitle(first)) written.push(first);
			later.push(...others);
		}
		const orphans = [...titles.values()].flat();
		for (const source of orphans) {
			const why = "it names no organization the file has";
			source.notWritten("organizationId", "The organization of the title", why);
		}
		const alone = [...loose, ...orphans].filter(writeTitle);
		written.push(...later.filter(writeTitle));
		// The import links one title to one organization, and no other: the order says the rest
		// to the phone alone.
		const isLinked = organizations === 1 && written.length + alone.length === 1;
		for (const source of isLinked ? alone : []) {
			const message = "TITLE reads back as held in the one organization of the Card";
			ctx.report("info", "export-altered", message, source.path);
		}
		for (const source of isLinked ? [] : written) {
			const message =
				"The organization of TITLE is not written: a phone tells it by the order of the lines, which reads back for one title of one organization only";
			ctx.report("info", "not-exported", message, source.at("organizationId"));
		}
	},
};

export const phoneNotes = entries("notes", (source) => {
	const note = source.required("note");
	if (note !== undefined) source.file("NOTE", "NOTE", text(note));
});

const PHOTO = "photo";

/**
 * PHOTO as inline base64, the writer decoding its `data:` URI: a phone fetches no picture, and
 * AOSP would show a logo as one more photo of the contact.
 */
export const phoneMedia = entries("media", (source) => {
	const { kind, uri: address, mediaType } = source.object;
	if (kind !== PHOTO) {
		source.ctx.noPlace(`An entry of kind ${excerpt(kind)}`, source.path);
		return;
	}
	const parsed = parseDataUri(address);
	if (parsed === null) {
		source.ctx.noPlace(
			"A photo that is no data: URI, which a phone does not fetch,",
			source.path,
		);
		return;
	}
	source.take("kind");
	source.take("uri");
	// The type of the data is in the URI; said beside it, the same type says nothing more.
	if (parsed.mediaType === undefined) source.params.set("MEDIATYPE", source.text("mediaType"));
	else if (mediaType === parsed.mediaType) source.take("mediaType");
	source.mostPreferred();
	source.file("PHOTO", "PHOTO", uri(address));
});
