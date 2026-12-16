import { type Card, cardDisplayName, componentsName, nameLine } from "@vcards-io/jscontact";
import { HANDLERS } from "../handlers.js";
import { created, keywords, kind, language, members, prodId, uid, updated } from "./card-values.js";
import type { Emitter } from "./context.js";
import { keptProperties } from "./jcard.js";
import { fullName } from "./names.js";

/** The profiles, the first target first. */
export const EXPORT_PROFILES = ["android", "apple", "rfc"] as const;
export type ExportProfile = (typeof EXPORT_PROFILES)[number];

/** The version its file is written in, and an emitter per part of a Card it writes. */
export interface Profile {
	readonly version: "3.0" | "4.0";
	readonly emitters: readonly Emitter[];
}

/** The properties that have a handler and, in a profile that writes `written` only, no emitter yet. */
function pending(...written: string[]): ReadonlySet<string> {
	return new Set([...HANDLERS.keys()].filter((name) => !written.includes(name)));
}

/** What a phone profile writes so far: the phone's own emitters come with checkpoints 3 and 4. */
function phone(derive: (card: Card) => string | undefined): Profile {
	return {
		version: "3.0",
		emitters: [
			fullName(derive, false),
			keywords,
			uid,
			updated,
			prodId,
			keptProperties("3.0", pending("FN", "CATEGORIES", "UID", "REV", "PRODID")),
		],
	};
}

export const PROFILES: Readonly<Record<ExportProfile, Profile>> = {
	// AOSP stores an FN as the name of the contact: none is made of an organization or a number.
	android: phone((card) => componentsName(card.name).trim()),
	// Apple itself writes the organization as the FN of a company.
	apple: phone(nameLine),
	rfc: {
		version: "4.0",
		emitters: [
			fullName(cardDisplayName, true),
			keywords,
			kind,
			members,
			language,
			uid,
			created,
			updated,
			prodId,
			keptProperties(
				"4.0",
				pending(
					"FN",
					"CATEGORIES",
					"KIND",
					"MEMBER",
					"LANGUAGE",
					"UID",
					"CREATED",
					"REV",
					"PRODID",
				),
			),
		],
	},
};
