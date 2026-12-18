import { type Card, componentsName, displayLine, nameLine } from "@vcards-io/jscontact";
import { HANDLERS } from "../handlers.js";
import { addresses } from "./addresses.js";
import {
	androidAddresses,
	androidAnniversaries,
	androidEmails,
	androidKind,
	androidLinks,
	androidNicknames,
	androidOnlineServices,
	androidPhones,
	androidRelatedTo,
} from "./android.js";
import { anniversaries } from "./anniversaries.js";
import { created, keywords, kind, language, members, prodId, uid, updated } from "./card-values.js";
import type { Emitter } from "./context.js";
import {
	calendars,
	cryptoKeys,
	directories,
	emails,
	links,
	media,
	nicknames,
	notes,
	onlineServices,
	organizations,
	personalInfo,
	phones,
	preferredLanguages,
	relatedTo,
	schedulingAddresses,
	speakToAs,
} from "./entries.js";
import { keptProperties } from "./jcard.js";
import { fullName, name, phoneName } from "./names.js";
import { phoneMedia, phoneNotes, phoneOrganizations } from "./phone.js";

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

/** What `apple` writes so far: its own emitters come with checkpoint 4. */
function phone(derive: (card: Card) => string | undefined): Profile {
	return {
		version: "3.0",
		emitters: [
			fullName(derive),
			keywords,
			uid,
			updated,
			prodId,
			keptProperties("3.0", pending("FN", "CATEGORIES", "UID", "REV", "PRODID")),
		],
	};
}

export const PROFILES: Readonly<Record<ExportProfile, Profile>> = {
	android: {
		version: "3.0",
		emitters: [
			// First: a Card it leaves out whole is written by no other.
			androidKind,
			// AOSP stores an FN as the name of the contact: none is made of an organization.
			phoneName((card) => componentsName(card.name).trim()),
			androidNicknames,
			phoneOrganizations,
			androidPhones,
			androidEmails,
			androidAddresses,
			androidLinks,
			androidOnlineServices,
			androidAnniversaries,
			androidRelatedTo,
			phoneNotes,
			keywords,
			uid,
			updated,
			prodId,
			phoneMedia,
			keptProperties("3.0", new Set()),
		],
	},
	// Apple itself writes the organization as the FN of a company.
	apple: phone(nameLine),
	rfc: {
		version: "4.0",
		emitters: [
			// What a contact list would show, and nothing where it would show a placeholder.
			name(displayLine),
			nicknames,
			speakToAs,
			organizations,
			phones,
			emails,
			addresses,
			links,
			onlineServices,
			preferredLanguages,
			calendars,
			schedulingAddresses,
			anniversaries,
			relatedTo,
			personalInfo,
			notes,
			keywords,
			kind,
			members,
			language,
			directories,
			uid,
			created,
			updated,
			prodId,
			cryptoKeys,
			media,
			keptProperties("4.0", new Set()),
		],
	},
};
