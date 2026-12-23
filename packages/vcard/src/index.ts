/**
 * @vcards-io/vcard: tolerant vCard 2.1 / 3.0 / 4.0 reader, 4.0 normaliser
 * and 3.0 / 4.0 writer. See docs/plan.md, "Package 1".
 */
export const VERSION = "0.1.0";

// Stable contract: a breaking change here is a semver major (README, "Exports").

export {
	COMMON_ISSUE_CODES,
	type CommonIssueCode,
	type IssueCode,
	PARSE_ISSUE_CODES,
	type ParseIssueCode,
	SERIALIZE_ISSUE_CODES,
	type SerializeIssueCode,
	UPGRADE_ISSUE_CODES,
	type UpgradeIssueCode,
} from "./issue-codes.js";
export { propertyId } from "./model.js";
export { parseVCards } from "./parse/parser.js";
export { decodeBase64, encodeBase64 } from "./text/base64.js";
export { caretDecode, caretEncode } from "./text/caret.js";
export { escapeText, splitEscaped, unescapeText } from "./text/escape.js";
export { type FoldOptions, foldLine } from "./text/fold.js";
export { decodeQuotedPrintable } from "./text/quoted-printable.js";
export type * from "./types.js";
export { type UpgradeResult, upgradeTo40 } from "./upgrade/upgrade.js";
export {
	type DateFormatOptions,
	formatDateAndOrTime,
	formatTimestamp,
	formatUtcOffset,
	parseDateAndOrTime,
	parseTimestamp,
	parseUtcOffset,
} from "./values/date.js";
export { guessImageType, type ImageType } from "./values/image.js";
export {
	buildDataUri,
	type DataUri,
	type GeoUri,
	parseDataUri,
	parseGeoUri,
	parseTelUri,
	type TelUri,
} from "./values/uri.js";
export { serializeVCards } from "./write/engine.js";

// For the sibling @vcards-io packages: these tables follow the registry and the importers,
// and may change in any release.

export { excerpt, IssueCollector } from "./issues.js";
export { LANGUAGE_TAG } from "./parse/properties.js";
export {
	type Cardinality,
	COMMON_PARAMS,
	defaultValueKind,
	isMediaProperty,
	nearestValueKind,
	PROPERTY_REGISTRY,
	type PropertySpec,
	TEXT_FAMILY,
	VALUE_TOKENS,
} from "./registry.js";
export { type Group, type GroupIndex, groupAllocator, groupIndex } from "./upgrade/context.js";
export {
	CUSTOM_RELATION_TYPE,
	RELATION_MAPPINGS,
	type RelationMapping,
	relationMappingForAndroid,
	relationMappingForLabel,
} from "./upgrade/relations.js";
export {
	ANDROID_EVENT_TYPES,
	ANDROID_MIME,
	ANDROID_NICKNAME_KINDS,
	APPLE_BUILTIN_LABEL,
	appleBuiltinLabel,
	handleToUri,
	LEGACY_IM,
	type LegacyIm,
	NICKNAME_KIND_PARAM,
	SKYPE_NUMBER_TYPE,
	SOCIAL_SERVICES,
	socialService,
} from "./upgrade/vendor.js";
export { assertDateAndOrTimeInRange } from "./values/date.js";
export {
	declaredMediaType,
	MEDIA_TYPE_NAMES,
	mediaTypeFromName,
	mediaTypeName,
} from "./values/media.js";
export { URI_SCHEME } from "./values/uri.js";
