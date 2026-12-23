/**
 * @vcards-io/jscontact: JSContact 2.0 types, validator, pointer/patch
 * utilities, vendor extensions, the JSON backup, and the match, diff and
 * merge of Cards. See docs/plan.md, "Package 2".
 */
export const VERSION = "0.1.0";

export {
	DEFAULT_MAX_TEXT_LENGTH,
	type ParseCardsOptions,
	type ParseCardsResult,
	parseCards,
	serializeCards,
} from "./backup.js";
export { type Change, type DiffOptions, diffCards } from "./diff.js";
export { cardDisplayName, componentsName, displayLine, nameLine } from "./display-name.js";
export {
	ADDRESS_COMPONENT_KINDS,
	ADDRESS_CONTEXTS,
	type AddressComponentKind,
	type AddressContext,
	ANNIVERSARY_KINDS,
	type AnniversaryKind,
	CALENDAR_KINDS,
	CARD_KINDS,
	CARD_VERSIONS,
	type CalendarKind,
	type CardKind,
	type CardVersion,
	CONTEXTS,
	type Context,
	DIRECTORY_KINDS,
	type DirectoryKind,
	GRAMMATICAL_GENDERS,
	type GrammaticalGender,
	isListed,
	LINK_KINDS,
	type LinkKind,
	MEDIA_KINDS,
	type MediaKind,
	NAME_COMPONENT_KINDS,
	type NameComponentKind,
	PERSONAL_INFO_KINDS,
	PERSONAL_INFO_LEVELS,
	type PersonalInfoKind,
	type PersonalInfoLevel,
	PHONE_FEATURES,
	PHONETIC_SYSTEMS,
	type PhoneFeature,
	type PhoneticSystem,
	RELATION_TYPES,
	type RelationType,
	TITLE_KINDS,
	type TitleKind,
} from "./enums.js";
export {
	ID_PREFIXES,
	type IdCollection,
	isId,
	newUid,
	nextId,
	removeEntry,
	renameId,
} from "./ids.js";
export {
	BACKUP_ISSUE_CODES,
	type BackupIssueCode,
	type CardIssueCode,
	COMMON_ISSUE_CODES,
	type CommonIssueCode,
	PATCH_ISSUE_CODES,
	type PatchIssueCode,
	VALIDATION_ISSUE_CODES,
	type ValidationIssueCode,
} from "./issue-codes.js";
export type { CardIssue, CardIssueSeverity } from "./issues.js";
export { jsonEqual } from "./json.js";
export { tokenizer } from "./keys.js";
export {
	type AmbiguousGroup,
	type CardPair,
	type CardPairDiff,
	type CardSetDiff,
	diffCardSets,
	MATCH_EVIDENCE,
	type MatchEvidence,
	type MatchResult,
	matchCardSets,
	WEAK_EVIDENCE,
} from "./match.js";
export { type MergeOptions, type MergeResult, mergeCards } from "./merge.js";
export { normalizeCard } from "./normalize.js";
export { applyPatchObject, type LocalizeResult, localize, type PatchResult } from "./patch.js";
export * as jsonPointer from "./pointer.js";
export type * from "./types.js";
export { type ValidationResult, validateCard } from "./validate.js";
export {
	ANNIVERSARY_OTHER,
	BUILTIN_LABEL,
	FORMAT_STAMP,
	FORMAT_VERSION,
	NICKNAME_KIND,
	NICKNAME_KINDS,
	type NicknameKind,
	VENDOR_LABEL,
	VENDOR_PREFIX,
	VENDOR_RELATIONS,
	type VendorKey,
	type VendorRelation,
} from "./vendor.js";
