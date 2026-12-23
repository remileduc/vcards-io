import { componentsName, displayLine, nameLine } from "@vcards-io/jscontact";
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
import {
	appleAddresses,
	appleAnniversaries,
	appleEmails,
	appleHeldOnce,
	appleKind,
	appleLinks,
	appleMembers,
	appleNicknames,
	appleOnlineServices,
	applePhones,
	appleRelatedTo,
	PHOTO_PARAMS,
} from "./apple.js";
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
import { name, phoneName } from "./names.js";
import { phoneMedia, phoneNotes, phoneOrganizations } from "./phone.js";

/** The profiles, the first target first. */
export const EXPORT_PROFILES = ["android", "apple", "rfc"] as const;
export type ExportProfile = (typeof EXPORT_PROFILES)[number];

/** The version its file is written in, and an emitter per part of a Card it writes. */
export interface Profile {
	readonly version: "3.0" | "4.0";
	readonly emitters: readonly Emitter[];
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
			phoneMedia(),
			keptProperties("3.0"),
		],
	},
	apple: {
		version: "3.0",
		emitters: [
			appleKind,
			// Apple itself writes the organization as the FN of a company.
			phoneName(nameLine),
			appleNicknames,
			phoneOrganizations,
			applePhones,
			appleEmails,
			appleAddresses,
			appleLinks,
			appleOnlineServices,
			appleAnniversaries,
			appleRelatedTo,
			phoneNotes,
			keywords,
			appleMembers,
			uid,
			updated,
			prodId,
			phoneMedia(PHOTO_PARAMS),
			// After the lines it counts, before those kept as they came.
			appleHeldOnce,
			keptProperties("3.0", PHOTO_PARAMS),
		],
	},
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
			keptProperties("4.0"),
		],
	},
};

/**
 * The version the file of each profile is written in: what a caller of `jscontactToVCard`
 * gives `serializeVCards`, the vCard it gets being of 4.0 semantics whatever the profile.
 */
export const PROFILE_VERSIONS: Readonly<Record<ExportProfile, Profile["version"]>> = {
	android: PROFILES.android.version,
	apple: PROFILES.apple.version,
	rfc: PROFILES.rfc.version,
};
