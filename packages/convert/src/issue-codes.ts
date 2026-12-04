/** Codes `vcardToJSContact` raises, on top of the lists of @vcards-io/vcard it never adds to. */
export const CONVERT_ISSUE_CODES = [
	"begin-end-dropped",
	"parameter-dropped",
	"derived-skipped",
	"not-converted",
	"utc-assumed",
	"time-dropped",
	"component-dropped",
	"card-truncated",
	"card-invalid",
] as const;
export type ConvertIssueCode = (typeof CONVERT_ISSUE_CODES)[number];
