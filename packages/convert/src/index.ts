/**
 * @vcards-io/convert: RFC 9555 conversion between vCard and JSContact,
 * with the android / apple / rfc export profiles (milestone 5, being
 * built). See docs/plan.md, "Package 3".
 */
export const VERSION = "0.1.0";

export { type ExportResult, exportVCards } from "./export/export.js";
export { EXPORT_PROFILES, type ExportProfile } from "./export/profiles.js";
export { type ExportOptions, jscontactToVCard } from "./export/to-vcard.js";
export { type ImportResult, importVCards } from "./import.js";
export { CONVERT_ISSUE_CODES, type ConvertIssueCode } from "./issue-codes.js";
export type { ConvertIssue } from "./issues.js";
export { type ConvertResult, vcardToJSContact } from "./to-jscontact.js";
