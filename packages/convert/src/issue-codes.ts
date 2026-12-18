/**
 * Codes the converter raises, on top of the lists of @vcards-io/vcard it never adds to: those
 * of `vcardToJSContact`, then the two of `jscontactToVCard`.
 */
export const CONVERT_ISSUE_CODES = [
	"begin-end-dropped",
	"parameter-dropped",
	"derived-skipped",
	"empty-name-dropped",
	"not-converted",
	"utc-assumed",
	"time-dropped",
	"component-dropped",
	"card-truncated",
	"card-invalid",
	"not-exported",
	"export-altered",
] as const;
export type ConvertIssueCode = (typeof CONVERT_ISSUE_CODES)[number];
