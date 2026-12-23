Decision log
============

One paragraph per decision; the entry of a checkpoint or a review holds
several. Newest at the bottom. Dates are the day the decision was taken.

2026-11-02 Restart from scratch
-------------------------------

The 2023 code (generic name/params/values model, no UI, several parser
bugs) is not reused. Only its shape is kept: strict TypeScript, no runtime
dependency in libraries, CI with a coverage gate, JSDoc on public API.

2026-11-02 Primary use case is phone backup and restore
-------------------------------------------------------

Android (AOSP `com.android.vcard` importer) first, Apple Contacts second.
Readers are tolerant. Writers emit what the device importers actually read,
through export profiles, not what the RFC says a conforming reader should
accept. See `interop.md`.

2026-11-02 JSContact 2.0 is the internal and persisted format
-------------------------------------------------------------

RFC 9553 as updated by RFC 9982: `version: "2.0"`, `uid` optional,
converters never synthesize a uid. Mapping follows RFC 9555 with its two
errata applied. The app assigns a `urn:uuid:` uid on import when a card has
none, because it needs a storage key and Android exports never carry one.

2026-11-02 Three libraries plus one app, pnpm workspace
-------------------------------------------------------

`@vcards-io/vcard` (parse 2.1/3.0/4.0, normalise to 4.0, write 3.0/4.0),
`@vcards-io/jscontact` (types, validator, pointer/patch, vendor values,
diff), `@vcards-io/convert` (RFC 9555 both ways plus export profiles),
`apps/web` (Vite + Lit). Libraries are built with plain `tsc` to ESM and
`.d.ts`; no bundler, so the TypeScript 7 native compiler has nothing to
plug into.

2026-11-02 vCard 3.0 is the primary export; 2.1 is never written
----------------------------------------------------------------

Android's Contacts app never uses its 4.0 parser and rejects `VERSION:4.0`.
Its 2.1 parser aborts the whole file on any parameter name it does not know
(`PREF=`, `LABEL=`, `SORT-AS=`), while its 3.0 parser keeps unknown
parameters. Apple imports 3.0 reliably and 4.0 badly. Hence profiles
`android` (3.0), `apple` (3.0) and `rfc` (4.0, lossless interchange).

2026-11-02 Exports are written for humans first
-----------------------------------------------

Raw UTF-8, never quoted-printable or `CHARSET`, minimal escaping, a fixed
readable property order with `PHOTO` last, folding only on lines over 75
octets and at a space when possible, pretty-printed JSON with a stable key
order. Deviations only where an importer forces them.

2026-11-02 Lit for the UI, IndexedDB for storage, Biome for lint and format
---------------------------------------------------------------------------

Lit 3 is the one UI dependency (standard custom elements underneath).
IndexedDB because base64 photos blow through the localStorage quota. Biome 2
replaces ESLint and Prettier; the price is weaker type-aware rules.

2026-11-02 Project vendor prefix for JSContact extensions
---------------------------------------------------------

RFC 9553 requires vendor values and properties to be prefixed with a domain
the vendor controls. The GitHub Pages host `remileduc.github.io` is used:
`remileduc.github.io:kind` on Nickname (maiden, short, initials, other,
custom) and vendor relation keys (mother, father, brother, sister,
domestic-partner, partner, assistant, manager, referred-by). Everything
else without a standard equivalent stays in `vCardProps`.

2026-11-02 Toolchain pins
-------------------------

Node 24 LTS (host install via apt), pnpm 12, TypeScript 7, Vite 8,
Vitest 5, Biome 2.6, Lit 3.3, Playwright for e2e from milestone 7. CI uses
`node-version: latest` on purpose, so that a new Node release that breaks the build shows up in CI early; `engines` still states the minimum.

2026-11-06 Encoding globals typed locally, libraries stay off lib.dom
---------------------------------------------------------------------

`TextEncoder`/`TextDecoder` are WHATWG Encoding globals available in every
browser and in Node, but TypeScript only types them in `lib.dom`. The
libraries keep `lib: ["ES2025"]` and declare the subset they use in
`packages/vcard/src/platform-globals.d.ts` (first named
`whatwg-encoding.d.ts`, renamed on 2026-11-09 when `structuredClone` joined
it), so an accidental `document` or `fetch` in library code still fails to
typecheck. The app keeps the DOM lib.

2026-11-06 Date values are partial-field objects, timestamps are complete
-------------------------------------------------------------------------

`DateAndOrTime` has every part optional; the `VValue` variant that carries
it keeps the original string in `raw` beside it. A date has no hour, a time
has no date part, a date-time has both, and both parts use the same form
(basic or extended), so a mixed `1985-0412` is rejected rather than silently
normalised. Formatters range-check every field and throw `RangeError`.
`Timestamp` (REV, CREATED) requires a full date-time and a date-only REV is
rejected by `parseTimestamp`, so the reader types it as date-and-or-time
with a warning instead of inventing a midnight (an `info` in 2.1/3.0, where
RFC 2426 explicitly allows a date-only REV, as its own example shows). Fractional seconds are
accepted and dropped. The Apple placeholder year 1604 and Android's
`--MM-DD` parse as written; rewriting them is the normaliser's job.

2026-11-06 TEL defaults to text in 4.0, common and specific params never overlap
-------------------------------------------------------------------------------

RFC 6350 6.4.1 keeps TEL as free-form text unless `VALUE=uri` is present,
for 3.0 compatibility, and that is what Android and Apple write; the registry
follows the RFC rather than the SHOULD. `COMMON_PARAMS` holds only the
parameters any property may carry (LANGUAGE, VALUE, PREF, ALTID, PID, TYPE,
plus CREATED, DERIVED, PROP-ID from RFC 9554); everything else, MEDIATYPE
included, lives on the property in `PropertySpec.params`, and a test keeps the
two tables disjoint so an allowed-parameter check is the plain union.

2026-11-06 Parser front end is internal and works on bytes end to end
----------------------------------------------------------------------

The byte reader, unfolder, content-line lexer and card grouper live in
`packages/vcard/src/parse/` and are not exported: the public surface is
`parseVCards` only, so the raw shapes can change without a breaking release.
Their tests import the modules directly, the one exception to "tests import
from `src/index.js`". Parameter values stay `Uint8Array` until the version
and charset are known; the lexer only decodes names (ASCII) and the few
tokens the unfolder needs (ENCODING, the property name for the AOSP N/ADR/ORG
join). Tolerances beyond the plan that fixtures forced: an unindented line
without `:` continues N/ADR/ORG with a warning (Google export) unless it
reads as a property header folded inside its parameter list (`NAME;` with a
`=` after it) as in the RFC 9554 examples (added 2026-11-08 when those
became fixtures; a first version looked at whether a fold followed instead,
which lost a Google break long enough to be folded itself), empty
parameters are silent because AOSP writes `TEL;:` for untyped phones, a
quoted-printable soft break followed by `BEGIN:`/`END:` is never joined so a
truncated value cannot eat a card delimiter, and `#` lines are comments.
Hostile-input review added two caps the plan did not have: issues are
limited to 1000 per code (`IssueCollector`), and the unfolder builds each
logical line in one growable buffer, so a million one-space continuation
lines cost a megabyte rather than a view per line. Fixture tests need
`node:fs`, so `@types/node` is a root dev dependency, but
`tsconfig.base.json` sets `"types": []` and only `test/env.d.ts` references
it: the build program (src alone) still rejects a `node:` import, keeping
the libraries browser-only by construction.

2026-11-06 The unfolder reads line headers through the lexer
------------------------------------------------------------

The unfolder needs the property name and `ENCODING` of the line being built
to apply the quoted-printable, base64 and N/ADR/ORG join rules, before the
lexer runs on the finished logical line. A first version kept its own
simplified header reader (toggle on every `"`, split on `;` and `,`), which
disagreed with the lexer on unbalanced quotes and on quoted values containing
`,QUOTED-PRINTABLE`, so a line could be joined or not on grounds the lexer
would then contradict. The unfolder now only locates the first unquoted `:`,
with a small state machine that applies the lexer's quote rule (a quote opens
only at a value start and must be followed by `,`, `;` or `:`; otherwise it
is plain text, and a quote still open when an unindented line arrives is
unbalanced), then hands the header bytes to `lexContentLine` with a discarded
issue sink and takes name and encoding from the result. The scan resumes
from where it stopped on every fold, and a re-read after a rejected quote is
bounded by that quote's span, so a hostile header folded a hundred thousand
times stays linear. Diagnostics for the header come from the real lexer
pass alone, hence the `discardIssues` sink, also used for the lines kept
verbatim inside a 2.1 AGENT.

2026-11-08 Value decoding follows the version's escaping, unknown stays raw
---------------------------------------------------------------------------

`parseVCards` types values in `parse/properties.ts` after the card's version
is known. vCard 2.1 text is kept exactly as written and only list splitting
unescapes `\\ \; \, \:`, which is what the AOSP 2.1 parser does; 3.0 and
4.0 use the lenient `unescapeText`. TYPE values are lowercased except `X-`
custom labels, whose case Android displays. A property missing from the
registry becomes `unknown` with its raw, still-escaped text, so the writer
can re-emit it byte for byte and JSContact `vCardProps` gets the RFC 9555
`unknown` type; a registry property used outside its versions (NICKNAME in
2.1, LABEL in 4.0) is read with the kind of its last version plus an `info`.
`VALUE=text` never flattens N, ADR or CATEGORIES. Inline binaries take their
media type from the magic bytes first, because exporters label every photo
JPEG, then `MEDIATYPE`, then the `TYPE` media name. A scalar that does not
parse (date, offset, number, boolean, language tag) is kept `unknown` with an
`invalid-value` warning; a non-gregorian `CALSCALE` (Apple's lunar
`X-ALTBDAY`) is not attempted and gets an `info`. Charset decoding is strict
(`fatal`) with a windows-1252 retry and warning, and `ignoreBOM` keeps a
U+FEFF inside a value. `CHARSET` only means something on bytes: when the
input was a string or UTF-16 the parser made the UTF-8 itself, so a legacy
`CHARSET=ISO-8859-1` (Outlook, Nokia) or a `defaultCharset` option would
only turn correct text into mojibake, and both are ignored with a
`charset-ignored` info; the same info covers `CHARSET` on a 4.0 line, which
RFC 6350 removed. `ENCODING=BASE64` is the value itself only for media
properties, `VALUE=binary` and unknown properties; for text kinds it is the
transfer encoding versit 2.1 made it, so `NOTE;ENCODING=BASE64;CHARSET=UTF-8`
decodes to text through its charset instead of becoming a blob. A
PHOTO/LOGO/SOUND/KEY without ENCODING in 2.1/3.0 is read as a URI when it
has a scheme (Thunderbird writes `PHOTO:http://`), with an `info`, otherwise
kept `unknown` with a warning. Lookup tables keyed by input (`VALUE`, `TYPE`
media names) are `Map`s, so `VALUE=constructor` finds nothing rather than
`Object`. Every fixture has a `.model.json` beside it, the parse result with
parameter maps as objects and binary data as base64, checked with Vitest's
`toMatchFileSnapshot` and rewritten by `vitest -u` for review in the diff.
The fuzz tests (`fast-check`) assert that no input, text or bytes, makes
`parseVCards` throw; the review of this checkpoint also found that spreading
a repeated parameter's values into `push` overflowed the stack on a line
with a few hundred thousand values, hence the plain loop.

2026-11-08 The versit 2.1 examples are fixtures too, and adjusted two defaults
------------------------------------------------------------------------------

vCard 2.1 has no RFC; the versit Consortium specification (the RTF linked
from the main README, converted to text for the extraction) provides the
examples in `fixtures/rfc/versit21-*.vcf`. Two readings changed because of
them: `SOUND` defaults to text in 2.1 (the spec's own example is
`SOUND:JON Q PUBLIK`, a pronunciation string; 3.0 keeps binary, 4.0 uri),
and the nested vCard inside an empty `AGENT:` is reported as an `info`
instead of a warning, since the spec documents exactly that form; the
Android importer rejects it, which is for the `android` profile to report.
The spec's hypothetical `X-DL` example nests vCards outside AGENT and is not
a fixture: no importer reads that, and the parser closes the outer card on
such a BEGIN by design.

2026-11-08 Review against the versit text: KEY, bare `B`, one-line AGENT
-------------------------------------------------------------------------

Reading the parser against the full versit 2.1 text found three places
where valid 2.1 input was read wrong. `KEY` defaults to text in 2.1
(section 2.7.1: "The default format is clear-text"; RFC 2426 3.7.2 made it
binary, RFC 6350 a URI), so a clear-text key no longer gets a
`binary-without-encoding` warning, while `KEY;ENCODING=BASE64` still
decodes to binary because the media check looks at every version's kind.
The bare-word promotion to `ENCODING` now follows the versit
`pencodingval` list exactly: `B` is RFC 2426 named-parameter syntax and
never a 2.1 bare word, and promoting it meant a stray `;B` base64-decoded a
phone number. The AGENT grammar is `"AGENT" [params] ":" vcard`, so
`AGENT:BEGIN:VCARD` with the nested card on the following lines is as valid
as the prose example with an empty `AGENT:`; the grouper now nests both
forms, keyed on the AGENT value being exactly `BEGIN:VCARD`, which the 3.0
escaped one-line form never is. Not changed, on purpose: `\;` inside a
parameter value (section 2.1.2) is not honoured, nested groups `A.B.TEL`
and `X-` names with characters outside `[A-Z0-9-]` are read but warned
about, and unfolding drops one whitespace byte where RFC 822 would keep it;
all three match what AOSP does with 2.1 input.

2026-11-09 Upgrade normaliser: shape-driven, canonical, quiet about what it keeps
--------------------------------------------------------------------------------

`upgradeTo40` clones the card (`structuredClone`, declared in
`platform-globals.d.ts` beside the encoding globals) and runs standard, vendor
and finishing rules in place; rules match the shape of a property, not the
card's version, so a 4.0 card with legacy shapes is normalised too and a
second pass is a no-op that reports nothing, which the fixture and fuzz tests
assert. Three things go beyond the plan's tables. First, vCard 2.1 text is
unescaped at upgrade time (`\\ \; \, \:`, exactly AOSP's set: `\n` is not
in it, so a Windows path such as `C:\new` survives): the parser keeps 2.1
text as written for losslessness, but a 4.0 model holding `a\;b` would be
re-escaped by the writer to `a\\;b`, a different value. Second, the `VALUE`
parameter is made canonical: absent when the value kind is the property's
4.0 default, set from the kind otherwise, so `TZ:-0500` gets
`VALUE=utc-offset`, a bare-UUID `UID` gets `VALUE=text` (a `urn:uuid:` one
becomes a URI), a date-only `REV` gets `VALUE=date-and-or-time`, and two
cards with the same meaning have the same model whatever their writer
spelled; the writer only has to emit the parameter when present. Third, the
issue policy: an `info` per semantic rewrite, a `warning` when malformed
input stops a rule (non-numeric GEO, unknown Android type number, orphan
X-ABLabel), and silence for what is kept on purpose, for CHARSET/ENCODING
(already consumed by the parser) and for N/ADR padding. Smaller choices:
`_$!<Main>!$_` maps to TYPE `main`, the word Apple itself writes as
`type=MAIN`, not `main-number`; Google's `RELATIVE`, `REFERRED_BY` and
`DOMESTIC_PARTNER` labels join the relation table; an Android custom
relation's label is emitted as an `itemN.X-ABLabel` in a fresh group so the
converter has one label mechanism; an X-ABLabel repeating the IMPP
SERVICE-TYPE is dropped; a label whose group holds only raw `X-` properties
(an X-ABDATE "Other") stays with them; `X-GENDER` words are mapped beside
`X-WAB-GENDER`; a 2.1 `VALUE=CONTENT-ID:<id>` becomes `cid:id`. Groups are
never renamed or removed. The TYPE media-name table moved from the parser to
`values/media.ts` so both stages share it, and a declared `MEDIATYPE` or a
`TYPE` with a slash now has to match the RFC 2045 type/subtype shape before
it is believed. The cold review of this checkpoint found four things worth
recording: per-label scans made a 20 000-row card quadratic (rules now build
one group index and drop in one pass; a test bounds the time), duplicate
VERSION lines survived (one `VERSION:4.0` is kept), the Google 8th-component
rule fired on genuine RFC 9554 addresses (3.0 cards only now), and the issue
list was unbounded (same cap as the parser).

2026-11-09 Writer: syntax tables only, semantics stay in the profiles
----------------------------------------------------------------------

`serializeVCards` is an engine plus one syntax table per version
(`write/v30.ts`, `write/v40.ts`); the engine formats values, derives the
`VALUE` parameter, assembles, validates and folds lines, and the table says
what its version can carry. Properties are written in model order: the
canonical readable order is the job of whoever builds the card (`convert`
emitters, M5), so a parse-and-write round trip stays lossless. The `VALUE`
parameter is derived from the kind against the target version's default
rather than copied from the model, so output is canonical whatever the
caller declared; a redundant `VALUE=uri` read from a 4.0 card is therefore
not written back, which the round-trip tests ignore because the kind is
still compared. The 3.0 table is deliberately strict about parameters: only
what RFC 2426 defines plus `CALSCALE` (Apple writes `X-ALTBDAY;CALSCALE=
chinese` in 3.0 and the date is garbage without it) and `X-` names, because
iOS hides a card whose PHOTO carries a 4.0 parameter and AOSP ignores
unknown names anyway; `MEDIATYPE` on a media property is turned back into
the legacy `TYPE=JPEG` word, the inverse of the normaliser's rule, and N and
ADR are cut or padded to 5 and 7 components since RFC 9554 says the extra
ones repeat what the first ones hold. Every `PREF=n` becomes a last
`TYPE=PREF`, and a `TYPE=pref` still in the model is moved there too:
which properties carry PREF when targeting 3.0 is the profile's call, and
last is where Apple writes it (a re-read card then writes the same text).
A `binary` value gets no `VALUE` on a media or unknown property (ENCODING
says it) but `VALUE=binary` on a text property such as NOTE, where readers
take base64 as a transfer encoding. The writer has no issue channel: the profiles own
the loss report, and the writer throws `SerializeError` only for what a
version cannot express (binary in 4.0, a quote or control character in a
3.0 parameter, a date shape without a form, an invalid name, `BEGIN`/`END`
as a property, a line break escaping cannot absorb). A missing FN is not an
error here: three versit 2.1 fixture cards have none and `convert` always
builds one. Parameter values that start or end with whitespace are quoted
because readers trim unquoted ones. Two things the tolerant parser keeps
cannot be written and must be dropped by the layer building a card for
export: a property whose name the parser flagged invalid (Google's
`\NARBITRARY_STRING`) and a bare `END:` line kept as a property
(DAVdroid). Found by the round-trip tests and fixed on the way: the
parser's `http\://` repair stripped one backslash where Google's export had
two, so the repair now removes the whole run (one fixture snapshot
changed). The cold review of this checkpoint found: the engine uppercased
names on output while every table lookup was case-sensitive, so a
hand-built lowercase `charset` key leaked into 4.0 output and lowercase
`type`/`pref` keys bypassed the 3.0 table (names, groups and parameter
keys are now normalised once, before the tables see the property);
`foldAt` and `version` were not validated at runtime (both are now
`RangeError`s and the table lookup is a Map so `"constructor"` finds
nothing); binary on a text property re-read as
mojibake; and 3.0 time-only values carried the RFC 6350 `T` prefix, which
RFC 2426 does not have (a bare extended time is written now; truncated
forms, which only 4.0 defines, keep the prefix). Lone surrogates are
replaced by U+FFFD once per line, which is what every UTF-8 encoder does
anyway, so folded and unfolded lines agree. Parameters with no non-empty
value are skipped, as readers would.

2026-11-09 Line endings are always CRLF, no option
--------------------------------------------------

The plan's `SerializeOptions` carried a `lineEnding` of CRLF or LF for a
human-readable archive on Unix. RFC 2426 §2.1 and RFC 6350 §3.2 both
define a content line as ending in CRLF, the phones expect it, and a
runtime option that can inject text at the end of every line is surface
the layers above would have to validate. The option is removed from
`serializeVCards` and from `foldLine`: nothing in the package can produce
anything but CRLF. Both AOSP and Apple read LF files anyway, so a user who
converts the file afterwards loses nothing.

2026-11-09 Writer reports what 3.0 drops, and only PREF=1 becomes TYPE=PREF
---------------------------------------------------------------------------

The first writer checkpoint gave the writer no issue channel and left the
loss report to the profiles, but the 3.0 table is where the losses are
decided (`PARAMS_30`, `COMPONENTS_30`, the PREF collapse), and a profile
re-implementing those tables to describe them would drift from them. The
review of that checkpoint also found that any `PREF=n`, the least preferred
included, became `TYPE=PREF`, which marked every ranked number as preferred
on the phone, and that a parsed 4.0 card with a caret-encoded newline in an
`X-` parameter made the 3.0 writer abort a whole export for one odd
parameter in one contact. So `serializeVCards` now returns `{ text, issues
}` like the parser and the normaliser, with the card index on each issue
(`Issue.card`), and the 3.0 table reports every loss as a `warning`:
`param-not-in-30` (names it has no form for), `param-value-not-in-30` (a
quote or control character RFC 2426 cannot escape, the value is dropped
rather than the export refused), `pref-not-in-30` (any rank but 1, which is
the only one `TYPE=PREF` can say) and `components-not-in-30` (a non-empty N
or ADR component beyond 5 or 7; padding and empty tails are lossless and
silent). `SerializeError` is left for what no version can write, and a
`TYPE` value holding a comma joined that list because readers split a
quoted `TYPE` on commas in every version, so quoting it would re-read as a
different model. Two more canonicalisations came out of the same review:
the derived `VALUE` parameter is always written first, whether or not the
model declared one, so two exports of one contact never differ by parameter
order; and the writer validates names with the lexer's `NAME_RE` and floats
with the parser's `FLOAT`, so reader and writer cannot disagree on either
grammar.

2026-11-09 Blank lines between cards are an opt-in writer option
----------------------------------------------------------------

The plan ruled out blank lines between cards because Apple's reader is
unverified on anything between `END:VCARD` and the next `BEGIN:VCARD`.
They do make a long export much easier to scan, which is the point of
the human-readable output, so `serializeVCards` takes
`blankLinesBetweenCards` (an integer 0 to 9, `RangeError` otherwise,
default 0) and writes that many empty CRLF lines between consecutive
cards, never before the first or after the last. The default stays 0 for
the reason the plan gave. AOSP's `readBeginVCard` skips blank lines in
every version, so the `android` profile may turn it on; the `apple`
profile must not; the `rfc` profile stays at 0 because neither RFC 2426
nor RFC 6350 has a blank line between entities in its grammar. Our own
parser drops empty physical lines before it looks for a property, so the
spaced output re-reads to the same cards with no issue.

2026-11-11 Public API of the vcard package settled before 0.1.0
---------------------------------------------------------------

Everything exported becomes a semver promise once 0.1.0 ships, so seven
things changed while they still could. `Issue.code` is the `IssueCode` union
built from four exported `as const` lists (`COMMON_ISSUE_CODES` for
`issues-truncated`, then one per stage: parse, upgrade, serialize); every
stage reports through helpers that accept only its own list, so a typo no
longer compiles, a test checks that every listed code is raised by a helper
call in its own stage's sources and in no other stage's, and the app can map
codes to translated text with a `Record<IssueCode, string>` instead of
showing the English `message`. That table is the reason a new code is a
major release: a complete `Record` stops compiling when the union grows.
`Issue` takes the code type as a parameter defaulting to `IssueCode`, so
`@vcards-io/convert` returns the same shape with its own list added and
never has to touch this package's lists. Two rewrites that shared
`legacy-im-to-impp` without producing an IMPP got their own codes,
`legacy-im-to-socialprofile` (X-TWITTER) and `legacy-im-to-tel`
(X-SKYPE-PSTNNUMBER). Parse issues now carry `card`, the index in
`ParseResult.cards`: it is assigned at the end by line range (each card
knows the line that closed it) rather than where the issue is raised,
because the line stage runs before cards exist and an over-long line it
drops never reaches the grouper; issues outside a card and whole-input ones
(BOM, size cap) have none. A nested BEGIN line is the one line in two
ranges, so the grouper sets the index itself on what it reports there:
`nested-begin` under the card it closed, `version-missing` under the card it
opened. For the same reason `qp-soft-break-dangling` is reported on the line
holding the `=` and not on the delimiter after it, which may open another
card or follow a line outside any card. The `utc-offset` value nests its
fields as `{ kind, value: UtcOffset }` like the two date kinds, which
removes the structural-typing accident the writer relied on; a value in the
old flat shape, or any value without the fields of its kind, is a
`SerializeError` naming the card and the property (the writer rethrows the
`TypeError`). `encodeQuotedPrintable` left the package for
`packages/vcard/test/helpers/`: it only ever built 2.1 test input and the
project never writes QP. `unfoldLines` is gone: it was a plain RFC 6350
unfolder nothing used, and it disagreed with the parser's tolerant one (no
QP soft breaks, no unindented base64), so a consumer running it on a 2.1
file got different lines than `parseVCards`. VERSION is no longer a
property: `card.version` is the only copy, the grouper consumes VERSION
lines (an unknown or a second one is still a `version-unknown` /
`version-duplicate` warning, since the line is dropped), `upgradeTo40` sets
the field, and the writer treats a VERSION property in a hand-built model as
a `SerializeError` like BEGIN and END instead of skipping it, because
writing it would give the card two VERSION lines. So that a model which went
through the normaliser can always be written, `upgradeTo40` drops such a
property with an `info` (`version-dropped`, which no longer means a
collapsed duplicate). The export path does not run the normaliser, so
`jscontactToVCard` must refuse BEGIN, END and VERSION entries of
`vCardProps` itself (docs/plan.md, profiles). The `VERSION` entry of
`PROPERTY_REGISTRY` went too: the registry describes what `properties` can
hold, and its cardinality of exactly one would fail every card. The price,
accepted: the VERSION line number is lost, an unknown `VERSION:5.0` line is
not kept anywhere, and a group or parameters on the VERSION line are dropped
with an `info` (`version-extras-dropped`).
Finally the README states which exports are the stable contract (pipeline,
model types, issue codes, text and value helpers) and which exist for the
sibling packages with no stability promise (`PROPERTY_REGISTRY` and its
lookups, `COMMON_PARAMS`, `TEXT_FAMILY`, `VALUE_TOKENS`, the media word
tables, `declaredMediaType`, the relation table, `URI_SCHEME`).

2026-11-17 Pre-release cleanup: shared modules, `propertyId`, floats in plain digits
-----------------------------------------------------------------------------------

The three stages (`parse/`, `upgrade/`, `write/`) no longer import from one
another: what they share lives in `issues.ts` (sink, capped collector,
`excerpt`) and `model.ts` (`NAME_RE`, `propertyId`, parameter helpers), and
value syntax stays in `values/`. `propertyId` joins the stable contract
because `Issue.property` already exposes its `group.NAME` form and a
consumer needs the same function to match an issue to a property. The float
sentence of the 2026-11-09 writer review is superseded: validating
`String(number)` with the parser's `FLOAT` made the writer throw on values
the reader accepts without an issue (`0.0000001` is `1e-7` as a number), so
one odd property aborted an export. `values/number.ts` now holds the pair:
`parseFloatValue` rejects text that overflows a double (kept as `unknown`,
`invalid-value`), `formatFloatValue` writes plain digits whatever the
magnitude, and only NaN and the infinities are a `SerializeError`. The
reader takes a property's fallback kind from `nearestValueKind`, the
function the writer and the normaliser use, so the three cannot disagree on
it; the `property-not-in-version` message no longer names the version it
was read as. The registry check "is this kind the property's default" is
one predicate, `sameValueKind`, and the normaliser's legacy IM table is
keyed by the registry's `LegacyImProperty` type, so a name the registry
lacks does not compile. The parse stage's severity helpers live in
`parse/report.ts`, so only one module is called `issues.ts`. Writer
warnings carry the id of the property as the caller wrote it, like
`SerializeError`, not of the canonical copy: it is what `propertyId`
returns for the caller's own object.

2026-11-17 Publish hygiene: no source maps, per-package coverage gate
---------------------------------------------------------------------

The libraries no longer emit `.js.map` or `.d.ts.map`. `files` ships `dist`
without `src`, so the maps pointed at files a consumer does not have, and
they were half of the tarball; the output is unminified ES2025, close
enough to the source to debug as is. The app is unaffected: it resolves the
libraries from `src` and Vite writes its own maps. Each library gets a
`prepack` that cleans and rebuilds, so a publish cannot ship a stale or
leftover file, and `publishConfig.access: public`, which a scoped package
needs on its first publish. The 80 % coverage gate now also applies to each
package's `src/**`, so a well-covered library cannot mask a weak one.
Vitest matches the coverage include and exclude from the repo root in a
full run but from the project root under `--project`, where the
root-anchored include matched no file, reported 0/0 and passed; both are
now listed in the two forms, anchored so that a nested checkout is not
swept in. A threshold glob that matches no file passes silently, so the
config throws when a source root does not exist; the `apps/web` gate has
nothing to measure until the app has modules outside the Lit shell. Each
package's `VERSION` constant is checked against its `package.json` by a
test.

2026-11-18 README badges: coverage served from Pages
----------------------------------------------------

The README shows the CI status with GitHub's own workflow badge and the
line coverage with a Shields endpoint badge. `pages.yml` runs the tests
with coverage, then writes `coverage.json` (label, floored percentage,
colour by threshold) into the deployed site with `jq`. No coverage service,
third-party action or write token is involved, and the workflows stay
read-only. The tests run a second time in the deploy rather than reusing
the CI artifact, so a manual deploy publishes the badge too. The colour
scale starts at yellow: under 80 % the gate fails and nothing deploys.

2026-11-18 M3 in three checkpoints, tested against `@sdxc/jscontact`
-------------------------------------------------------------------

`@vcards-io/jscontact` is built like the vcard package: three checkpoints
(types and vendor; pointer, patch and utilities; validator and API freeze),
one session each, a cold review agent at the end, then a stop for review
and commit. `@sdxc/jscontact` is the only JSContact implementation on npm
and is not taken as a runtime dependency: it peer-depends on the `remix`
framework for its validation, was first published on 2026-10-25 by one
maintainer, and its README promises no compatibility between releases. It
is MIT and a useful second opinion, so it is a dev dependency of the
jscontact package alone (not of the root), pinned to an exact release,
and used only by differential tests (`remix` is not listed: pnpm installs
a missing peer by itself, `autoInstallPeers` being on by default): both
implementations must agree on accept or reject and on the result of a
patch, and each intended divergence is listed with its reason. The price,
accepted: about 90 packages in the lockfile for one test oracle, some of
them native build tools; none of it is shipped, and `src` never imports
it. `jmapio/jscontact-tests`, which the plan hoped to use as a corpus, is
a Python harness with no data and is dropped.

2026-11-18 The validator stays hand-written
-------------------------------------------

RFC 9553 ships no JSON Schema and no CDDL; the one JSON Schema found for
JSContact is GPL-3.0 and older than RFC 9982. Writing our own schema and
running it through a validator was considered (`ajv` compiles with
`new Function`, which the app's CSP forbids, so it would also need a
build-time step; `@cfworker/json-schema` interprets), and so was a
TypeScript schema library (`valibot`). None of them carries severities,
our issue codes or the cross-field rules (a localization patch that must
resolve inside its Card, `sortAs` keys against the name components, case
variants of known names), which would stay hand-written beside the first
runtime dependency of a library. The validator is therefore a table per
object type read by a small checker of our own; a JSON Schema document can
be generated from those tables later if one is worth publishing.

2026-11-18 Platform globals shared at the root, relation table renamed
----------------------------------------------------------------------

Two changes to the vcard package, made with the first M3 checkpoint while
nothing is published. `platform-globals.d.ts` was only in vcard's own
`include`, so a sibling package importing vcard from source failed to
typecheck (`TextDecoder`, `structuredClone` not found); it would have
stopped `convert`. The published package was never affected: built and
typechecked from a consumer with no DOM lib and `skipLibCheck` off, it
passes. The file moves to the repository root, gains `crypto` for
`newUid`, and every library tsconfig lists it; the app keeps the DOM lib
instead. And vcard's `RELATION_TYPES` / `RelationType` become
`RELATION_MAPPINGS` / `RelationMapping`: RFC 9553 has a relation enum,
which jscontact exports under the RFC's name like every other enum, and
`convert` imports both packages.

2026-11-18 Ids are deterministic
--------------------------------

The plan had `newId()` return ten random characters. Android exports carry
no `PROP-ID`, so every import of the same file would have produced
different Ids: unstable fixture snapshots, a JSON export full of noise, and
a diff that sees every phone as removed and added. `nextId(map, prefix)`
returns the smallest unused `<prefix><n>` instead (`p1`, `p2`, the form the
RFC 9553 examples use), and the converter numbers entries in property
order. Ids are then stable for one file but still not comparable between
two backups (removing the first phone shifts the rest), which is why the
diff matches map entries by content before it looks at their Id.

2026-11-18 The validator reports issues with severities
-------------------------------------------------------

The plan's `validateCard` answered valid or not with a list of errors. It
now returns `{ card, issues }` in the shape the vcard stages use: an
`as const` code list, a JSON Pointer `path`, a cap per code, and three
severities. An `error` is what would make our own code misread the value;
what RFC 9553 calls invalid but can be kept and written back untouched (an
unknown property, an unknown enum value, a case variant, the reserved
`extra`) is a `warning`, because the readers of this project are tolerant
and a backup edited by hand must not be refused for a typo. The package
declares its own `CardIssue` type: it does not depend on
`@vcards-io/vcard`, and `convert` wraps one into the other. JSON is hostile
input like a `.vcf`: depth and size caps are issues, pointer and patch code
walks own properties only and never assigns `__proto__`.

2026-11-18 Match, diff and merge move to a milestone 4.5
--------------------------------------------------------

The diff was the library half of M8, after the app. It moves to a new
milestone between the two converter milestones and gains card matching and
merge. After M4, because matching cards and entries has to be tuned on real
converted cards, which do not exist before; before M5, because a
structured diff makes the round-trip tests readable; before M6, because the
import dialog needs matching for its duplicate policy, where "merge" joins
"replace / keep both / skip". The merge is two-way, two backups having no
common ancestor: map entries and sets are unioned, a single-valued field
that differs is a conflict resolved by a `prefer` option and always
reported, and a card with several candidates is never merged on its own.

2026-11-18 Dev tooling is declared once, in the root
----------------------------------------------------

Each sub-package listed `typescript` and `vitest` beside the root, while
`fast-check`, `@types/node`, Biome, `publint` and `attw` were only in the
root and used from below anyway: pnpm puts the workspace root's
`node_modules/.bin` on the `PATH` of every package script, and Node finds
an import in a parent `node_modules`. The mix had no rule behind it, so
there is one now: what several packages share is declared in the root
`package.json` alone, and a package declares only what it alone uses
(`vite` in the app, `@sdxc/jscontact` in jscontact). One
version per tool with nothing to keep in sync, and published manifests
that list no dev tooling. The price is that a package folder cannot be
installed on its own (`--filter`, `--ignore-workspace`); it could not
before either, since the Vitest config, the lint config and half the test
imports live in the root, and a plain `pnpm install` run anywhere in the
workspace installs everything.

2026-11-18 Each library carries its own copy of the licence
-----------------------------------------------------------

npm always packs a `LICENSE` file, but only one found in the package
folder: the three libraries had none, so their tarballs would have shipped
the `"license": "MIT"` field without the text the MIT licence requires to
accompany copies. `packages/*/LICENSE` are plain copies of the root file.
The app is not published and has none.

2026-11-18 JSContact types refuse what a literal can get wrong, no more
-----------------------------------------------------------------------

The interfaces follow RFC 9553 section by section, in a `types.ts` without
runtime code; the enumerated values are `as const` lists in `enums.ts`, in
the order of the RFC text, so that a dropdown built from one reads well.
An enumerated property is typed `Kind | VendorExtension`, the second being
the `domain:name` pattern, so a vendor value is accepted everywhere and a
miscased or invented word does not compile. A set is typed as a map to
`true`, not to `boolean`: the RFC demands `true` for members, relation
types, phone features, keywords and address contexts, says nothing for the
other contexts, and `false` would only be a second way to leave a key out.
The "at least one of" and other cross-field rules are not encoded as
unions: they would turn every edit of a draft in the UI into a type
puzzle, and the validator checks them on real data anyway. Two places go
beyond the RFC's letter. `Timestamp` requires its `@type`, which the RFC
does too when the default type of the property is another one, and that
makes `Anniversary.date` narrow. And `Nickname` declares
`remileduc.github.io:kind` with its five values: the property is ours, so
the converter and the UI read it typed, and the validator may check it.
The vendor relation names are kept bare (`mother`) because `convert` joins
them with `x-` on one side and the vendor prefix on the other.

2026-11-18 JSContact fixtures are cut from the RFC text, one Card per rule
--------------------------------------------------------------------------

`fixtures/jscontact/` holds three kinds of files. The figures of RFC 9553
were cut from the RFC text by a script and wrapped into complete Cards
(`@type` and `version` "2.0" added where the figure is a fragment), with
two misprints corrected and one figure left out, as `fixtures/README.md`
lists. The registry tables of its section 3 were extracted the same way;
they are a second transcription of the property names and enum values,
independent of the prose the types were written from, and the tests
compare the two. Four rows of Table 2 that contradict the sections were
corrected in the file. Third, one small Card per requirement, invalid or
to be accepted, written by hand: RFC 9553 prints no invalid example. The
checklist the validator will be written from is a document,
`docs/jscontact-constraints.md`, whose rows carry the names of these
Cards; a test compares the two word for word, because a checklist that
drifts from its fixtures is worse than none. The figures also exist as
TypeScript literals in the jscontact tests: a JSON import widens every
string, so only a literal lets the compiler check them against `Card`,
and a test asserts both copies are equal. The oracle (`@sdxc/jscontact`)
accepts every figure and every Card of the valid file, and accepts 64 of
the 161 invalid ones (unknown enum values, `extra`, patches, URI and
language syntax): the list of intended divergences checkpoint 3 has to
write starts there.

2026-11-18 convert typechecks from the repository root
------------------------------------------------------

The ADR on platform globals names one obstacle to a package importing a
sibling from source; the first test of `convert` that imports both
libraries found a second. `tsc` refuses a source file outside `rootDir`
even with `noEmit`, and the sibling's `src/index.ts` is outside
`packages/convert`. Its `tsconfig.json` (typecheck only) now has
`rootDir: "../.."`; the build config keeps `src` and resolves siblings
through their `dist` declarations, which `rootDir` does not concern. The
vcard and jscontact configs keep `rootDir: "."` on purpose: neither may
import a sibling, and this makes the compiler say so. With the wider
`rootDir` the compiler no longer stops `convert` from importing a file
inside a sibling, so a Biome `noRestrictedImports` pattern does: a sibling
is imported by its package name only.

2026-11-19 The registry fixture follows the live IANA registry
--------------------------------------------------------------

`fixtures/jscontact/rfc9553-registry.json` was cut from the text of RFC
9553, which is frozen, while the registry it prints is not. Compared with
the registry at iana.org (last updated 2026-09-22), the versions, the 38
types, every property with its type and contexts, and the 17 enum tables
are identical, and the four slips of Table 2 are in the live registry too.
One thing the RFC text could not show: RFC 9610 (JMAP for Contacts)
reserved `id` and `addressBookIds` in a Card and `blobId` in a Media.
Section 1.7.3 makes an object with a reserved property invalid, so the
fixture lists them, the checklist has a Card for each, and the validator
will report them as it does `extra`: a warning, the property kept. That is
the realistic case of a Card copied out of a JMAP server. The comparison
was made by hand with a throwaway script; it is not a test, since the
project's tests run offline.

2026-11-20 Ids are allocated in two passes and their references follow them
---------------------------------------------------------------------------

A review of the plan found four holes around deterministic Ids, all of the
same kind: an Id is also a name other things point at
(`Title.organizationId`, the paths of localization patches, a JSPROP
pointer). The converter reserved a `PROP-ID` only when it met it, so a
generated `p1` could take the Id a later `TEL;PROP-ID=p1` states and send
a patch to the wrong phone; it now reserves every valid `PROP-ID` of a
collection first, then numbers the rest from a counter, which is also
linear where a `nextId` call per property was quadratic on hostile input.
The merge re-keyed a colliding Id of the second backup without touching
what referenced it; it now renames B's Ids through `renameId` before
copying, for collisions and for entries paired by content alike. Deleting
an entry left its references dangling, and `nextId`, giving the smallest
free number, handed the freed Id to the next entry added; the fix is
`removeEntry`, which removes the references with the entry, not another
numbering: "highest plus one" reuses the Id of the last entry just the
same and only hides the dangling reference. Last, `prefer: 'newer'` had
no answer when a Card has no `updated`, which is every Android export: it
then behaves as `'a'`.


2026-11-20 An enum value outside its list stays a warning
---------------------------------------------------------

The same review argued that an unknown enum value must be an `error`,
since `validateCard` returns the input typed as `Card` and the unions do
not list the value. Kept as a `warning`. RFC 9553 section 1.9 lets a
minor version register new enum values without readers changing, so a
Card written next year must load, and a backup edited by hand must not be
refused for one word. The types already make the safe reading the only
one that compiles: every enumerated property is `Kind | VendorExtension`,
so no `switch` is exhaustive and no `Record<Kind, …>` lookup is total
without a branch for what is not listed. The rule is that this branch
tests membership (`isListed`) and not the presence of a colon; an unknown
word then goes where a vendor value goes, kept, shown as written, and
reported by a profile that cannot export it.


2026-11-20 The oracle is outside Dependabot's group; the root needs Node 24.3
-----------------------------------------------------------------------------

Two costs of `@sdxc/jscontact` the first ADR missed. Dependabot grouped
every npm update under one pattern, so the monthly pull request would
have bumped the pinned oracle with the rest: either its changed verdicts
fail the differential tests and hold every other update back, or it is
merged unread and its new tree runs in the job that builds the Pages
artifact. It is now ignored there and bumped by hand. And its `remix`
peer requires Node 24.3, above the 24 the repository declared: the
private root `package.json` now says `>=24.3`, the published libraries
keep `>=24` since no dependency of theirs asks for more. Both entries go
away with the oracle if it is dropped after milestone 3.

2026-11-22 A PatchObject is checked where it lands, on a copy that cannot overflow
----------------------------------------------------------------------------------

`applyPatchObject` checks the three conditions of RFC 9553 section 1.4.3
it can check alone, with the pointer syntax: that an array member is
replaced and neither added nor removed, that the parents exist, that no
pointer is the prefix of another (the pointers are sorted token by token,
where a prefix is followed directly by what it starts). It reports every
invalid patch, not the first, and returns `null` as soon as there is one.
The fourth condition, a value valid for its property, needs the
validator: the checkpoint 3 validator runs on the Card `localize`
returns, so a patch setting `name/full` to 5 applies here. Four choices
go past the RFC's letter. `-` is refused as an array index only: in an
object it is a name, and a valid Id. A last token `__proto__` is refused
(`patch-prototype-key`) and no `__proto__` key is ever assigned, while an
own `__proto__` key already in the data is copied as data. A target that
is no object or array has its own code: the fuzz test found that `null`
with an empty patch came back as "null, no issue", and the review found
the same of `localize` on a Card that is no object. And a value of
`undefined` is refused (`patch-value-undefined`): no file holds one, but
code building a patch can, and the result was no longer JSON. Only the
value of a patch is looked at, not what is inside it. The copy is not
`structuredClone`: Node 24 answers a 200 000-deep array, which
`JSON.parse` accepts, with a `RangeError`, so the copy, `equal` and the
walks are loops. Against `@sdxc/jscontact` the generated and fixture cases
agree. The divergences, each a case of the differential test: it refuses
every `-`, defines `__proto__`, patches a target that is no object (or
throws on it), reads a patch that is no object (a string is applied
character by character, `null` throws), and applies a localization that
patches `localizations` itself.

2026-11-22 localize returns the Card itself when it has nothing to apply
------------------------------------------------------------------------

Section 2.7.1 says "stop" when a Card has no patch for the language and
leaves setting `language` optional. `localize` then returns the Card it
was given, not a copy and with its `localizations`: copying to say
"nothing changed" costs a whole Card per row of a list, and the oracle
does the same. With a patch, the result is a copy without `localizations`
whose `language` is the tag as the Card writes it, even when the patch
sets `language` too: the text is now in that language. Tags match without
case and exactly: `fr` does not answer for `fr-CA`, the RFC asking for "a
key for that language tag", and a fallback chain is the caller's choice.

2026-11-22 The display name follows Android's DisplayNameSources
----------------------------------------------------------------

The plan had `cardDisplayName` fall back from the name to the
organization, the first email, the first phone, "as AOSP does". AOSP does
otherwise: `ContactsContract.DisplayNameSources` ranks the structured name
(40), the phonetic name (37), the nickname (35), the organization (30),
the phone (20) and the email (10), read in
`aosp-mirror/platform_frameworks_base` on 2026-11-22. The function now
follows that order, the phonetic name left out (a JSContact component has
no phonetic without a value), since its only purpose is a list that reads
like the phone's. For an organization Android takes the company, else the
job title, never the department (`updateRawContactDisplayName` in the
ContactsProvider's `ContactsDatabaseHelper`): hence the name of an
Organization, then a Title of kind `title`, and no unit; `ROLE` is not
imported by Android at all. Among several nicknames, phones or emails the
lowest `pref` wins. Components in no stated order are read in Western
order by kind; Android picks an order by script for CJK names, which is
not done: a phone export carries `FN`, so `name.full` is there.

2026-11-22 normalizeCard reads a property table; maps keep their order
----------------------------------------------------------------------

"Stable key order" needs to tell a property from a map key (an Id may be
`name` or `kind`), and "strip empty maps" a map from an object that may be
empty (`relatedTo: { uid: {} }` is a relation, a vendor value of `{}`
must be kept). Both need the type of each object, so `schema.ts` lists
the properties of the 28 object types in the order RFC 9553 defines them,
with the shape of each value; a test compares it with the registry
fixture, and the validator of checkpoint 3 extends it instead of writing
a second table. The export order is that table, with two additions:
properties this version does not know follow by name, and a Card's
`media` goes last, as PHOTO does in a `.vcf`, a picture being one very
long line. Map entries, sets and arrays keep their order: an Id map is in
the order the phone listed its phones, and `p10` sorted before `p2` reads
worse than no sorting. The cold review found that stripping an empty map
broke a localization patch landing in it (`titles: {}` with a patch on
`titles/t1`): a Card that has patches keeps all its empty maps, a blunt
rule preferred to following every pointer for a case no phone produces.
Leaving out an empty map reports no issue: it holds nothing, so there is
nothing changed or lost to show. Localization patches are copied as
written; their values are data for another object and ordering them
would need the table walked along each pointer, for a feature no phone
export uses.

2026-11-22 The validator checks the types, not RFC conformance
--------------------------------------------------------------

Decided before checkpoint 3 was started. JSContact is this project's
internal model, not an input format of its own: a Card comes from our
converter, from our editor or from a backup we wrote, and what the user
brings is vCard. `validateCard` therefore answers one question, the same
for its three callers (the converter on its result, the editor on Save,
the JSON reader): would our code misread this value? It is the runtime
form of `types.ts`: the JSON type of every known property, the mandatory
ones, `@type`, `version`, sets holding `true`, the Id alphabet, the shape
of `vCardProps`, `vCardParams` and `localizations`, and the caps against
hostile input. Every issue is an `error`. Everything else the RFC calls
invalid (unknown and miscased names, enum values, reserved names, formats,
ranges, calendar validity, every rule between properties) is accepted,
kept and written back. The reason is the backup: a strict reader would
also refuse what a hand, another tool or an older version of this one
wrote slightly wrong, for a rule nothing here depends on. Formats and
ranges belong to who can act on them: the converter reports the vCard
value it cannot read, the editor's field checks stop new ones, an export
profile reports what the phone will not take. Patches are not applied by
the validator either, so a broken translation does not cost the contact:
`localize` reports it, and its caller validates the Card it returns.
`docs/jscontact-constraints.md` stays as the record of every RFC rule,
with a `Checked` column that a test will hold the validator to. This
narrows the plan of 2026-11-18 and replaces two things in it: the
`warning` tier of the validator, so the entry of 2026-11-20 on enum values
now reads "kept, and not reported" (its reasoning stands), and the
agreement with `@sdxc/jscontact` on accept or reject, which is dropped:
the oracle answers what the RFC calls valid, and stays for patches and
localizations. The price: `validateCard` on the converter's output no
longer catches a converter writing an impossible date or an empty Name;
the converter's own tests must. If the package is ever meant as a
general JSContact library for Cards from anywhere, full validation with
severities is the feature to add back, and the checklist is its work list.

2026-11-22 JSON Schema with ajv was tried and not taken
-------------------------------------------------------

With the narrower validator, a hand-written JSON Schema run by `ajv` was
looked at again, the rule on dependencies being a limit and not a ban: a
well-known, stable library is acceptable where it fits the workflow.
Measured on `ajv` 8.20.0 with a small JSContact-like schema: compiling at
runtime is out, since `ajv` builds its validators with `new Function` and
the app's CSP (`default-src 'self'`, no `unsafe-eval`) forbids it, which
would pass in Vitest and in `pnpm dev` and fail only on the deployed
site. Its standalone build works as a dev-time step: the output is one ES
module without `eval` and without imports, and it validated the sample
Cards. Two keywords break that: `minLength` and `uniqueItems` make the
"ESM" output `require` helpers from `ajv/dist/runtime`, which no browser
resolves (`pattern` replaces the first). The cost would be a generator
script, a generated module checked into `src` (the workspace resolves the
libraries from source, without a build), about 30 KB of code for five
object types, and messages by keyword (three for one empty Name: two
`required`, one `anyOf`). Not taken, for a reason that has nothing to do
with `ajv`: `schema.ts` already lists every object type and its
properties, tested against the registry, and what is left to check is a
JSON type and a mandatory flag per property, a short walk over that
table. A JSON Schema would be a third description of the same shapes
beside `types.ts` and `schema.ts`, and about ten rows of the checklist
cannot be written in one anyway (a patch resolving in its Card,
neighbours in an array, registries that `Intl` knows). To reopen if a
JSON Schema document becomes something to publish, in which case it is
generated from the table, or if full RFC validation comes back.

2026-11-22 A JSON backup says which format wrote it
---------------------------------------------------

Each Card of a JSON backup carries `remileduc.github.io:formatVersion`, a
positive integer that starts at 1 and is raised only when what we write
changes shape, not with each release. It answers "what if an earlier
version exported something wrong": the reader runs the migrations from
the stamped format to the current one, each a function from one format
to the next and written when the first change happens, then the one
current validator. Keeping an old validator per format was the other
idea and was dropped: accepting an old file does not make the converter
and the UI of today read it, a migration does. A vendor property and not
`prodId`: `prodId` holds the phone's `PRODID` after an import, and a
product name with a version would make migrations follow releases. A
property of each Card and not a wrapper around the array: the file stays
a list of Cards another tool reads. It is written by `stringifyCards`
and removed by `parseJSContact`, so it is a property of the file: a Card
in memory or in the store never has it, and no export profile reports it
as a vendor property it cannot write. A Card without a stamp is read as
the current format, one stamped by a later version is validated as it
stands with a `warning`, and the stamp never replaces validation. It has
to be there from the first release, which is why it is decided now and
implemented with the reader and the writer in checkpoint 3. How the
store migrates its own Cards is left to M6, with the same functions.

2026-11-22 What the validator and the backup reader settled on the way
----------------------------------------------------------------------

Choices of checkpoint 3 the plan left open. The mandatory properties are
a list beside the property table (`MANDATORY` in `schema.ts`), not a flag
in it: Calendar, CryptoKey, Directory, Link and Media share one list of
properties and differ on whether `kind` is required. The Nickname kind of
this project is in the table, so it is checked as a string and
`normalizeCard` writes it after `pref`: `types.ts` declares it, and it is
read as any enumerated property is. The caps and `__proto__` are looked
for in the whole value before the types are, vendor values and patches
included, because what makes a deep value dangerous is not our reading
of it but `JSON.stringify` and `structuredClone` later on; 64 levels is
eight times what the types need, and 100 000 members is a group Card of
that many contacts, far past any phone. The same pass refuses what is
no JSON value, wherever it is (`value-not-json`): `undefined`, a hole in
an array, `NaN`, an infinity, a bigint, a function. The review of the
checkpoint found why it has to: `1e999` is valid JSON text that
`JSON.parse` reads as `Infinity`, the export wrote it back as `null`,
and the next import refused the jCard property and with it the contact;
a hole made the walk over the types throw. For `undefined` in a known
property the reason is the one `exactOptionalPropertyTypes` has at
compile time: the store keeps it and the JSON export drops it, so two
copies of one Card stop being equal. Such a value ends the validation
before the types, so it is reported once. Objects that are no plain
ones (a Date, a Map) are not told apart: only code of ours could put
one in a Card. A `vCardProps` entry that is
wrong gets one issue for the entry, not one per part: nobody repairs a
jCard property by hand. `parseJSContact` changes nothing it is given
(the app may hand it a value it still shows), so a stamped or "1.0" Card
comes back as a copy one level deep, and the issues of a file share one
cap per code: a file of a million `null` gives a thousand issues and a
warning. A member name written twice in the JSON text is not detected:
`JSON.parse` keeps the last, and finding it would take a parser of our
own for a file no tool of ours writes. No migration code exists at
format 1, only the stamp check and the place they will run from:
machinery for a format 2 nobody has designed would be a guess. And
`stringifyCards` ends the text with a line feed, as a text file does.

2026-11-22 What the review of the backup reader changed, and what it left
-------------------------------------------------------------------------

Four findings of the review of checkpoint 3 were fixed, with other
tools' files in mind more than hostile ones. `parseJSContact` returns
`refused`, the count of the Cards it left out: a file where every Card
has the same fault, which is what a tool writing something we refuse
produces, passes the cap of 1000 issues per code and the Cards after it
were named nowhere. A count and not the indexes: it says what the UI
has to say and cannot grow with the input. The cap on the text became
an option (`maxTextLength`, 64 Mi by default) since `stringifyCards` has
none and a store filled by two imports can write more than one import
may read; the app picks the cap for its own backups, the writer stays a
function that returns text. A byte order mark before the text is
skipped: an editor adds one and `JSON.parse` refuses it. And a member
name is capped at 1024 code units (`MAX_KEY_LENGTH`), reported as
`card-too-large` and not under a code of its own: the path of every
issue under a name repeats it, so one name of 30 MB gave a thousand
paths of 30 MB each. Left as they are, being what only code can build
or what costs more than it is worth: no cap on the number of
candidates (a 64 Mi text of `[0,0,...]` takes seconds, not memory),
bytes given in place of text, a mandatory property that is not
enumerable, a getter that throws, and the `issues-truncated` warning
that shows twice when one Card alone passes the cap of a code.

2026-11-23 Review of the vcard package: the writer reports, the reader caps and warns
-------------------------------------------------------------------------------------

A review of package 1 before M4 found seven things. They were fixed with
files written by other tools in mind more than hostile ones, and the
choices are these. The writer no longer throws on a model:
`TEL;a_b=1:3`, a group `it_em`, a quoted-printable `=0D=0A` in an `X-`
value and a control character the normaliser itself moved into `SORT-AS`
all parsed and upgraded without an issue and then aborted the export of
every card. A
property no line can hold is now left out and reported as an `error`
(`property-not-written`), which supersedes the `SerializeError` sentences
of 2026-11-09 and 2026-11-17: the class is internal and no longer
exported, only bad options throw (`RangeError`), and `convert` needs no
validator of its own for `vCardProps`. Two of those cases keep their
property instead: a real line break in a raw `unknown` value is written
as `\n` (only decoded quoted-printable puts one there), and the 4.0 table
drops a parameter value with a control character with a warning
(`param-value-not-in-40`) as the 3.0 table already did, because losing an
N for its SORT-AS is worse than losing the SORT-AS. An odd parameter or
group name still costs the whole property: dropping only the parameter
was considered and left out as code for names no known tool writes. The
3.0 table writes `UID` as text and a plain `geo:` URI as `GEO:lat;lon`,
the inverse of the normaliser like inline media, so 3.0 → upgrade → 3.0
no longer gains `VALUE=uri`; `SORT-AS` is still dropped with a warning,
since a `SORT-STRING` line is a property to add and that is a profile's
choice. The reader gets a third cap, `maxContentLines` (500 000 unfolded
lines, an option): a line costs about a kilobyte of model whatever its
length, 4 MiB of `A:` lines took 1.1 GB and 24 MiB ran out of heap. Past
the cap nothing is parsed, like `maxInputBytes`, rather than a card
passing as complete when it was cut; 500 000 is some 50 000 contacts.
Three silent damages are reported or repaired: a BOM right before a card
delimiter (two files joined into one) is stripped instead of hiding the
BEGIN; an indented line with nothing to continue is still read as a line
of its own, as AOSP does, but with a warning (`orphan-continuation`);
and CHARSET applies to quoted-printable and base64 values of text input
too, since what they decode to is bytes whatever the file was (Shift_JIS
came out as mojibake split on a `\` that was half a character). The
escaped-colon repair used a regex that was quadratic on a run of
backslashes; a lookbehind makes it linear. On Apple input a legacy IM
line (`X-AIM`) is dropped, with the label it alone carried, when an IMPP
of the card holds the same account (`legacy-im-duplicate`): iOS writes
MSN, AIM, Yahoo, ICQ and Jabber both ways. The match is on service and
handle, or on scheme when the IMPP names no service, never on the URI
alone, because Apple writes ICQ as `aim:` and an AIM and an ICQ account
may share a handle. The `_$!<Other>!$_` label becomes `TYPE=other`, the
form Apple's own `type=OTHER` on TEL and ADR already had, instead of
being dropped; whether a profile writes it back is its call. Last, the
normaliser was quadratic inside one group (20 000 `item1.TEL` with
labels took 33 s) and across LABEL lines sharing a TYPE set: a group's
members, label and first ADR are now indexed once. Apple writes one
label per group; a group with several non-empty ones has none
interpreted and all stay as written. Reading only the first was tried
and broke idempotence: the first is consumed, so a second pass reads the
next. That shape is hostile only, but the plan promised linear time and
the fix was smaller than the caveat.

A second review of the same change, same day, with the same yardstick.
Fixed: the label rule above; a dropped legacy IM line now leaves its
TYPE and PREF on the IMPP that stays and the `legacy-im-duplicate` info
names the label dropped with it; the 3.0 `GEO:lat;lon` takes its digits
from the `geo:` URI rather than from the parsed numbers (`37.380` came
back as `37.38`); a line of spaces and tabs gets no
`orphan-continuation` on top of the lexer's `invalid-line`; the names
and TYPE values quoted by `property-not-written` go through `excerpt`.
Left as is, because no exporting tool writes the shape and the fix is
more code than the caveat: a BOM in the middle of a line (two BOM files
joined when the first has no final newline), a control character in one
value of a multi-valued `SORT-AS` shifting the others, a raw `unknown`
value with a backslash right before a real line break, the warnings a
property filed before it was left out, and a `cards` array holding
something that is not a card, which is a `TypeError`: "never throws on
a model" means the properties of a card.

2026-11-23 Review of the jscontact package: seven findings, by the same yardstick
---------------------------------------------------------------------------------

Most input is written by other tools, so a finding was fixed when the
fix is a few lines and left when only code or a hostile file gets there.
Fixed: `LocalizeResult.card` is typed `Record<string, unknown> | null`,
no longer `Card | null`, since a patch a valid Card carries can set any
value anywhere and `cardDisplayName` threw on the result; the type now
sends the caller through `validateCard`, which the contract already
asked for. `cardDisplayName` reads separators alone as no name (it showed
`-`) and no `pref` as the least preferred whatever the other numbers
are (a `pref` of 500, which the validator does not range-check, ranked
below none). `nextId` refuses a prefix that is empty or starts with a
digit: an object lists digit-only keys in numeric order, before the
others. `stringifyCards` writes version "2.0", so a "1.0" Card built in
code is written as the reader would have returned it. `maxTextLength`
takes `Infinity` for no cap, and `DEFAULT_MAX_TEXT_LENGTH` is exported.
"Structured diff" is gone from the descriptions until M4.5 writes it.

Two reverse what the entry of 2026-11-22 left. Bytes given in place of
text are decoded as UTF-8 (strictly: bytes that are not UTF-8 are
`json-syntax`) and capped by their length first: read as a Card, a
`Uint8Array` of 32 MB cost 1.4 GB before `card-too-large`, and passing
what `file.arrayBuffer()` returned is a mistake the `unknown` parameter
invites. And the cap on a member name (`MAX_KEY_LENGTH`) became a cap on
the JSON Pointer to a member (`MAX_PATH_LENGTH`, still 1024, still
`card-too-large`): 64 levels of names of 1024 gave paths of 65 kB, and a
thousand issues per code under them 61 MB from 68 kB of JSON. A path of
a real Card stays under 300.

Left: `nextId` still scans from 1, so filling a map through it is
quadratic (5 000 Ids, about a second); it serves the editor and the
merge, one entry at a time, and the converter has its own allocator.
`validateCard` given a typed array directly, or a Card holding one, still
walks its indexes: only code can build that, `JSON.parse` cannot.

2026-11-24 Review of the staged jscontact fixes: three more, by the same yardstick
----------------------------------------------------------------------------------

Same yardstick. Fixed, each in a line or two: `validateCard` compares
the length of a member name with `MAX_PATH_LENGTH` before it escapes
it (the path cap of 2026-11-23 escaped first, so one name of 30 MB took
2.5 s where the name cap took 50 ms); `parseJSContact` reads the length
of its bytes inside its `try`, a `DataView` on a detached buffer being
the one view whose `byteLength` throws (`json-syntax`); and its decoder
has `ignoreBOM`, as those of the vCard reader have, so one byte order
mark is skipped from bytes as from text, not two.

Left. `applyPatchObject` still types its copy as the target: it patches
any object, has no validator to send the caller to, and `PatchResult`
says so; `localize`, which only takes Cards, is the one that changed.
`cardDisplayName` shows the separators around a blank component of an
ordered Name (`John  Doe`, `, John`): dropping them contradicts "a
separator is verbatim, even first", and no tool writes a blank component
between separators. `stringifyCards` sets "2.0" without an issue: it
returns text, and with two versions accepted the only rewrite is the one
the reader reports; a third version has to revisit it. A raw
`SharedArrayBuffer` or an `ArrayBuffer` of another realm is read as a
Card, not as bytes; bytes too many for the engine to decode under
`maxTextLength: Infinity` are `json-syntax`; and a cap sized from the
text refuses the same text as bytes, the cap being in the unit of the
input, as the option says.

2026-11-24 One meaning for `card`, one naming for both libraries, a vendor label
--------------------------------------------------------------------------------

Four findings about the shape of the two APIs rather than about input,
fixed before a first release makes them a major one. `CardIssue.card`
was the position of the Card in the input while vcard's `Issue.card`
indexes the returned cards, so `cards[issue.card]` was right in one
package and silently wrong in the other as soon as a Card was refused.
`card` now means the same in both, an index in the `cards` returned,
set when the Card was kept; the position in the input, which a refused
Card needs, is a second field, `input`. Renamed, to read alike in an app
that imports both: `parseJSContact` and `stringifyCards` are
`parseCards` and `serializeCards`, beside `parseVCards` and
`serializeVCards` (their types `ParseCardsOptions` and
`ParseCardsResult`); `equal` is `jsonEqual`, which says what it
compares where it is imported; the code `type-mismatch` is
`at-type-mismatch`, since it is about `@type` and stood next to
`property-wrong-type`, which is about the JSON type. Earlier entries of
this log keep the old names. Address, Anniversary, Nickname and Relation
have no `label` in RFC 9553 and a phone labels all four (Android
`ADR;TYPE=X-Chalet`, its custom nickname and relation, Apple
`X-ABLabel`), so they declare one vendor property,
`remileduc.github.io:label` (`VENDOR_LABEL`), a string in the property
table like the Nickname kind: one property and not `vCardParams`, so the
editor shows and edits a label the same way wherever it is, and M4 has
its target; this closes what checkpoint 1 of M3 left to M4. Whether an
Android custom event becomes an Anniversary with that label stays M4's.
And the writer's issues carry `propertyIndex`, the index of the property
in `card.properties`: a card the converter builds has no `line`, so
three `TEL` losing their `PREF` gave three identical warnings. An index
and not a change to `property`: `group.NAME` stays what `propertyId`
gives, and the parser and the normaliser, which have the line, set none.
The promise of 2026-11-23 is worded as what it covers: the writer never
throws on a property, and a value whose kind gives no text (`uri` or
`language-tag` without `value`, a kind the model does not have) is now
`property-not-written` instead of the text `undefined`. A card that is
no object with a `properties` array still throws: no tool writes one,
and reporting it would take an issue code that nothing else needs.

2026-11-24 The deploy is a job of the CI workflow
-------------------------------------------------

`pages.yml` ran on `workflow_run`, after CI. That event checks out the
head of the default branch, not the commit CI had just validated, so a
second push could be published on the strength of the first one's checks;
and its `branches: [main]` filter is matched by the name of the head
branch, which a fork can also call `main`. The workflow is gone. `ci.yml`
has a `deploy` job that `needs: check` and runs only for a push or a
manual run on `refs/heads/main`, never for a pull request: it publishes
the artifact the `check` job built, from the checkout that was linted and
tested. The tests therefore run once, where the entry of 2026-11-18 ran
them twice, and a manual run on `main` still publishes the badge. Only
the `deploy` job holds `pages: write` and `id-token: write`. A run on
`main` is no longer cancelled by the next push, since it may be in the
middle of a deployment: it finishes, and the newest waiting run follows.
A re-run keeps the commit of its first attempt, so a re-run of the
`deploy` job asks the API for the head of `main` and skips the
deployment, with a notice, when it is no longer its own commit:
re-running an old run cannot roll the site back. A first attempt does
not ask: the runs on `main` are queued in push order, and asking would
leave a commit that passed undeployed whenever the next push arrived
during its checks. This costs the job `contents: read`. The job runs in
`remileduc/vcards-io` only, so the CI of a fork does not fail on a Pages
site it does not have.

2026-11-24 The oracle is dropped
--------------------------------

`@sdxc/jscontact` and its test are removed, as the entries of 2026-11-18
and 2026-11-20 allowed once milestone 3 was done. With the deploy inside
CI, the job that builds the published site is the job that installs and
runs every dev dependency, and the oracle brought about 90 packages
there for one differential test. That test had done its work: each case
both implementations agreed on and each divergence it listed is asserted
by `patch.test.ts` with no second implementation. What is lost is the
check of accept or refuse on generated patches, which those fixed cases
now hold alone since `patch-fuzz.test.ts` only follows the patches that
apply, and the warning a later release of the oracle could have given;
it was pinned and bumped by hand, so it gave none unasked. Gone with it:
the Dependabot exception and the Node 24.3 minimum of the root, back to
24.

2026-11-24 The app stays on the origin it shares with the account's sites
-------------------------------------------------------------------------

Browser storage (IndexedDB, and what a service worker caches) belongs to
an origin, the scheme and host; the path is no boundary. The project site
`remileduc.github.io/vcards-io/` shares its origin with every other Pages
site of the account, so a script on any of them could open the contacts
database, and the CSP of this app says nothing about those pages. A
review asked for a dedicated origin before M6 adds the store. GitHub
Pages has no setting for one: it takes a custom domain on the repository
or a move to an organisation that publishes nothing else. The owner has
no domain and will not move the repository, so the app stays where it
is and the risk is accepted. What bounds it: every site on that origin
is the owner's, so it only holds as long as none of them publishes
content or scripts that are not trusted.

2026-11-24 The Lit ban covers unsafeMathML and static templates
---------------------------------------------------------------

The Biome rule banned `unsafe-html.js` and `unsafe-svg.js`. Lit 3 has two
more ways to turn a string into markup: `lit/directives/unsafe-mathml.js`
and `lit/static-html.js`, whose `unsafeStatic` splices a string into the
template itself. Both are banned by the same rule. The whole static
module is, `literal` included: nothing in the app needs a tag name chosen
at run time, and a ban by module is one line where a ban by export is not.
`lit-html` and everything under it are banned as well: `lit` only
re-exports that package, so the same directives could be imported from
there, past the rule.

2026-11-24 Workspace packages are wired once, through tsconfig paths
--------------------------------------------------------------------

Typecheck read `paths` in `tsconfig.base.json` and Vite and Vitest read a
copy of it, the alias of `workspace-alias.ts`; the two had to be kept in
sync by hand. Vite 8 reads `paths` itself with `resolve.tsconfigPaths`, so
both configs set it and the alias file is gone. One trap stays and is now
tested: with no wiring at all a sibling still resolves, to its `dist`
through the workspace link, and every test passes against whatever was
built last. A test of `convert` and one of the app, which has its own
Vite config, fail when a sibling is not read from `src`.

2026-11-24 The registry holds no component count
------------------------------------------------

`PropertySpec.components` said "the count the current RFC defines" and
held 5 for `N` and 7 for `ADR`, the RFC 6350 counts; RFC 9554 made them 7
and 18. Nothing read the field. The two counts that are used are two
facts with one reader each, and stay with it: the 4.0 counts with the
normaliser that pads to them, the 3.0 counts with the writer that cuts
to them.

2026-11-24 The reader decodes card by card
------------------------------------------

`parseVCards` ran stage by stage: every line unfolded, then every header
lexed, then every value decoded, each stage holding its whole output.
Measured live, the peak was 10 times the input for a phone export with
photos and 48 times for text alone, when the model returned is 4 and 20
times. The line reader and the card grouper are now generators and a card
is decoded when it closes, so the peak is the input plus the model: half.
Three things follow. `maxContentLines` moved from the line reader to
`parseVCards`, which counts the lines as they pass; an input over the cap
is still refused whole, but only once that many lines were read and the
cards closed before the cap decoded (the one it cut is not), and of the
issues raised until then only those about the input as a whole are kept.
Issues no longer come stage after stage, so they are sorted by line,
those without one first: an order that can be stated, where the order
the stages happen to interleave in could not. The `issues-truncated`
notice of a code takes the line and the card of the first issue it
replaces, so the sort leaves it after the last one kept. And the second
lexing of each header, 15 % of the time, stays: sharing it would tie the
line reader to the lexer's issues for half a millisecond on a real
export.

2026-12-02 Vendor rules stay in vcard; their tables are shared in M5
--------------------------------------------------------------------

A review asked for the tables of `upgrade/vendor.ts` to be exported both
ways now, and for the file perhaps to move to `convert`, holding the
vcard release until then. Neither. The rules rewrite a `VProperty` into
a `VProperty` and are why the converter only has to understand 4.0: they
are the vcard layer's work and stay there. The largest table is shared
already, as rows naming the three worlds (`RELATION_MAPPINGS`). What is
private and will be read backwards is small: nickname kinds, event
types, legacy IM names, social service spellings, two constants. Each
becomes such rows in the M5 change whose emitter first needs it, in the
export tier that promises no stability, so adding it after 0.1.0 breaks
nothing and the release waits for nothing. Not now, because the shape an
emitter wants is not known before it is written: legacy IM is no plain
inverse, the reader taking 13 names where a profile writes the one its
importer reads.

2026-12-02 The converter leaves out JSPROP, localizations, JSCOMPS and PROP-ID
------------------------------------------------------------------------------

Four parts of RFC 9555 were the hardest of M4 and M5 and reach no phone:
both phone profiles are 3.0 and already dropped them. They served one
thing, a vCard 4.0 that gives back the exact Card, and the JSON backup
does that. So the converter does not do them, either way. On import
nothing is lost: a JSPROP goes to `vCardProps` and is not applied; the
members of an ALTID set are still grouped, the base chosen as before and
PHONETIC merged, and the others go to `vCardProps` instead of becoming
`localizations` patches, since reading them as plain properties would
show a second organization; JSCOMPS and PROP-ID stay in `vCardParams`,
`isOrdered` is false and Ids are numbered in one pass, the forward-only
counter kept for hostile input. This replaces the two passes of
2026-11-20: with no stated Id read, none can collide. On export `rfc`
reports as a loss, like the phones, `localizations` and what has no
vCard property, and writes those four only from what an import kept.
Three consequences. The `rfc` profile is the standards output and no
longer the lossless one, against the entry of 2026-11-02. The round-trip
test from a Card is equality once the reported losses are removed,
entries compared by content. And a phone profile must not write a
`vCardProps` entry that has an ALTID: 3.0 has none and the phone would
show the other language as one more value. One wart: a JSCOMPS kept in
`vCardParams` indexes the components as imported, so the editor removes
it when it changes them. The jscontact package is untouched: it still
validates and applies the `localizations` of a Card another tool wrote.

2026-12-02 Cards are matched in ordered passes, not by one fingerprint
----------------------------------------------------------------------

The plan matched two cards by `uid`, then by one fingerprint: name, all
emails, all phones. Android exports no UID, so between two backups of a
phone the fingerprint was the only match, and a contact that gained a
number became one removed and one added: a duplicate on import. Matching
now runs in passes, each over what the earlier ones left: same `uid`;
same name with the same phones and emails; same name with one phone or
email in common; same name alone; one phone or email in common under
another name. A pass pairs two cards only when each is the other's one
candidate, and what is left with candidates is ambiguous. Each pair says
which pass made it, and the last two are weak: the caller asks before it
replaces or merges one. A weighted score was the other idea and was
dropped: its threshold cannot be explained to the user, a pass can
("same name, one number in common"). What decided the uniqueness rule is
a real Android export, measured locally: 32 of its 106 names are on two
cards, so a name alone settles nothing, while the passes pair the twin
left alone exactly and the edited one after it.
Phones are compared by their digits; national against international
form is left out of v1, 160 of the 161 numbers of that export starting
with `+`.

2026-12-02 The store has one format number and one level of undo; photos stay inline
------------------------------------------------------------------------------------

Three points M6 had left open or not seen. How the store migrates its
Cards, left open on 2026-11-22: one `formatVersion` in `meta` for the
whole store, not a stamp per Card, since one build writes all of it; the
migrations of the jscontact package run on open when it is lower, and a
store written by a later build is opened read-only. Undo: a delete, an
import that replaces and a merge could not be taken back, and the tool
exists to keep contacts safe. The write transaction of an action also
stores the Cards it overwrote, so the last action can be undone, once,
after a reload too. A history was not wanted: the backup file is one.
Photos: an imported photo stays a `data:` URI in its Card, as the plan
has had it from the start. Android exports thumbnails, so the first
target is not concerned; an Apple export with full-size photos is to be
measured in M6, the store mirroring every Card in memory, before
anything changes.

2026-12-03 The matching is tested on Cards edited in the test, not on a second export
-------------------------------------------------------------------------------------

The passes were to be tuned on two exports of one phone, the second
taken after a few edits. Two things were wrong with it. The anonymiser
draws its salt per run, so the same contact gets another name in each
file and nothing matches. And a real pair does not say which card should
end with which, which is the whole expected result. The second set is
now a copy of the first, edited by the test: one edit, one known pair,
one known pass. A `.vcf` copy edited by hand was the idea in between and
was dropped for its bytes: CRLF and quoted-printable names do not
survive an editor. The exact cases run on hand-written Cards and one
invariant on every fixture found on disk (a card is paired with the one
it was copied from or with none), so a fixture kept out of the
repository is covered locally without being named. What is lost is what
only a phone can say, the same number written the same way in two
exports; a real pair can confirm it later and M4.5 does not wait for it.

2026-12-03 `upgradeTo40` takes no option: the vendor rules always run
---------------------------------------------------------------------

`upgradeTo40(card, { vendor: false })` skipped the Android, Apple and
Google rules. One test used it and nothing else did: `convert` and the
app need those rules, the phones being the target. The option and the
`UpgradeOptions` type are removed while the package is unpublished, when
that breaks nobody. Adding an optional argument back later would break
nobody either, removing one after a release would.

2026-12-03 M4 in four checkpoints, and no converter from npm
------------------------------------------------------------

The registry was searched again before M4. One package converts per RFC
9555: `@sdxc/jscontact`, the oracle dropped on 2026-11-24, read this time
as a possible runtime dependency of `convert` (2026.11.10; read, not
run). Not taken. It works on a vCard model of its own, so ours would be
adapted both ways. It returns a Card and no issue, where every rewrite
here reports one. It does what the entry of 2026-12-02 left out
(localizations, JSPROP, JSCOMPS, PROP-ID), with no way to ask it not to,
and knows nothing of the vendor words the normaliser writes. And it
brings three packages of its author and an exact peer version of `remix`
into a library that has no dependency, from one maintainer, first
published on 2026-10-25 and versioned by date. Its `fromVCard` is 35 kB
of JavaScript for the whole RFC, which sizes ours. Nothing smaller is
worth a package either: time zones, language tags, dates and URIs are
`Intl`, `Date.UTC` and `URL`. M4 is built in four checkpoints (plan.md,
M4) with the method of the two libraries, one session at a time. Every
handler writes one Card through one context (Ids, group index, issues,
fallback), so handlers written in parallel would each settle those
conventions their own way. One job goes to a side agent, cutting the 53
figure pairs out of the RFC text: it depends on nothing. All at once was
the other idea and loses on review: the `.jscontact.json` snapshots, one
per fixture, are read by hand, and four diffs are read where one would
not be.

2026-12-03 What the converter's spec owed to the code as built
--------------------------------------------------------------

The plan of the converter was read against the two libraries as they
are, and seven points were settled before its first line. The issue
collector and `excerpt` are private to vcard and typed on its codes:
the collector becomes generic and both are exported in the second tier,
a third copy being the alternative. An issue of vcard has no `path` and
the validator's issues have nothing else, so `ConvertIssue` adds an
optional one, which the loss report of M5 needs as well. `__proto__`
reaches the converter as a parameter name (`TEL;__PROTO__=1:3` is kept
by the reader without an issue) and can as a category, a relation or a
member: assigned as a key it is lost in silence, and written as an own
key the validator refuses the Card, so a property with such a value goes
to `vCardProps` and such a parameter is dropped with a warning. A
hand-off of M2 is closed: convert was to drop a property with an invalid
name and a stray `END:`, but the writer leaves both out by itself since
2026-11-23 and the validator accepts both in `vCardProps`; the first is
data and is kept there, the second is none and is dropped with an
`info`, so it is not listed as unmapped data. Android's `TYPE=X-<label>`
had an import rule for ADR only: on any property the first `x-` word
that is no word of the normaliser's tables is the label. The exit
criterion of M4, every phone-visible field in a real property, was
contradicted by three leftovers the plan kept in `vCardProps`. Android
"other" and custom events and Apple's `X-ABDATE` are in the cozy
fixtures and become an Anniversary of a vendor kind with the vendor
label, the normaliser lifting the Android row to the Apple shape as it
does for relations. `X-PHONETIC-*` is not mapped: a real Android export
has none, and the criterion now says so. Last, four small ones: a
date-only `REV` is midnight UTC with a warning; `vcardToJSContact` takes
no options, for the reason `upgradeTo40` lost its own on this date;
`importVCards` moves from M5 to M4, whose golden tests need the chain;
and the RFC 9555 pairs those tests compare are still to be cut from the
RFC, the fixture of that name being one card for the parser.

2026-12-03 Every birthday and wedding date of a card is an anniversary
----------------------------------------------------------------------

vCard allows one `BDAY` and one `ANNIVERSARY` per card; the
`anniversaries` map of JSContact holds any number. So every `BDAY` is an
entry of kind `birth` and every `ANNIVERSARY` one of kind `wedding`, in
file order, the first staying the one a phone profile writes as `BDAY`.
Sending the later ones to `vCardProps` was the alternative: kept, but
shown as unmapped data where the phone showed a date. Android is where
it counts. It never writes `ANNIVERSARY`: a wedding date is a
`contact_event` row of type 1, and a birthday after the first a row of
type 3. The normaliser rewrote only the first of each and kept the
others raw, as it did for a second `X-ABDATE` labelled Anniversary; that
condition goes with the event work of checkpoint 4 of M4, so each row
becomes a property and each property an entry. No phone fixture has two
of either yet: the three cards with several `BDAY` are lists of RFC
examples. The `android` profile of M5 follows: it was to report a second
birthday as lost, and writes it as the type 3 row AOSP exports itself,
as it writes back the "other" and custom events the import now reads.
What `apple` and `rfc` do with a second birthday is left to M5.

2026-12-03 The skeleton of the converter: what checkpoint 1 settled
-------------------------------------------------------------------

Checkpoint 1 of M4 is built: every fixture converts to a Card the
validator accepts, all of it in `vCardProps`. Eight points were settled
on the way. The group index is not written a second time: the
normaliser's (`groupIndex`) is exported in the second tier with the
collector and `excerpt`, and the context holds it. `issue()` of
vcard became generic on its code so that the collector, now generic,
still files its truncation notice through it. The Id prefixes are short
words, one per collection (`tel1`, `email1`, `org1`, the table is in
plan.md): a reference then reads without its collection, where `p1` and
`o1` would not. The jCard of `vCardProps` is typed from the model, dates
in extended form as RFC 7095 writes them, and not the text of the line:
the writer formats from the typed value too, so the export of M5 loses
nothing by it. A parameter named `GROUP` is dropped with a warning like
`__proto__`: jCard keeps the group of the property under that name, and
kept it would come back as one. The handlers table is not there yet: an
empty table and a branch nothing takes would be dead code until
checkpoint 2 writes the first handler. `importVCards` caps the issues
per code over the whole file, as the reader does, since each stage only
caps the one card it is given. And a Card the validator refuses is
returned with its `card-invalid` error, not dropped: the one refusal an
input can cause today is the validator's size cap, at some 20 000 lines
in one card, and losing the contact with it would be worse than keeping
it; the cap per card of checkpoint 4 decides what becomes of it. The
harness: a `.jscontact.json` beside each fixture is the JSON backup of
its import, the format M4.5 will read, without the issues. The 53
figures of RFC 9555 are a fixture cut from the RFC text by a script and
kept as the RFC prints them, six misprints corrected; what is ours is in
the test, the Ids renumbered there and a typed Card replacing the RFC's
where a decision departs from it. A list names the figures still
pending, and a pending figure that converts fails the test, so the list
shrinks with each checkpoint and cannot lie. Figure 53 is corrected as
erratum 8786 of RFC 9555 has it, the one verified erratum (2026-12-03):
the other five misprints are in no erratum. The cold review
found one hole, closed: a parameter name of a thousand characters passed
the key guard and made the validator refuse the whole Card on its path
cap, so the backup of that import did not read back. A key from the
input is now at most 255 characters, and the message quotes the name cut
short. Three things it found are left as they are. A stated
`VALUE=date` becomes `date-and-or-time`, as in the model. A truncated
time (`T-2050`) keeps the form the vcard formatter gives it, which is
the one the reader takes back. And a card over the cap followed by
another raising the same code gets two truncation notices, one from the
card's collector and one from the file's. The review of the staged
change found three more, fixed. A truncated time with a numeric zone was
formatted `T-2050+05:30` in the extended form (`-2050+05:30` by the 3.0
writer), which the reader refuses: `formatDateAndOrTime` now writes the
zone of a truncated time in the basic form, the only one such a time
has. A raw value whose line states `VALUE=text` (invalid base64 under
`ENCODING=b`) was typed `text` in jCard with its escapes kept: it is
`unknown` now, so no string under the type text is ever raw. And only an
empty `BEGIN` or `END` is dropped: one with a value (`BEGIN:VCALENDAR`)
is kept in `vCardProps` like any other property.

2026-12-03 The simple handlers: what checkpoint 2 settled
---------------------------------------------------------

Checkpoint 2 of M4 is built: 36 properties have a handler, and 43 of the
53 figures of RFC 9555 are green. A handler answers whether it converted
its property, and one it cannot read is kept whole in `vCardProps`: a
value of another type, an empty value (`EMAIL:` makes no entry with an
empty address), a second `KIND`, a key no Card can hold. Nothing new is
said of it: it is kept, not rewritten. Five points were settled on the
way. The group of a property is kept, as `vCardParams.group`, only where
it still ties two properties together. RFC 9555 leaves the choice open
and its figure 1 keeps the group of a lone `TEL`; the fixtures say why
not: once the normaliser has read the labels, an Apple or Google export
leaves some fifty groups of one property, and `item3` on each would be
noise in the backup and a difference between two exports of the same
phone, which number their groups as they come. A group that holds only
titles and their organization is said by `organizationId` and not kept
either. The link itself is made in a closing pass, since the ORG of a
TITLE may follow it in the file, as it does in figure 27. A property
whose value the Card holds bare (`UID`, `FN`, `KIND`, a keyword, a
member) has no object to keep its parameters in: the value converts and
each parameter is reported lost with an `info`. Keeping the whole
property in `vCardProps` instead was the alternative, and would have
cost the card its name for an `FN;PID=1.1`. GRAMGENDER is the exception:
SpeakToAs is its object and keeps its parameters. `DERIVED=true` skips
the property whatever it is, with an `info`, as RFC 9555 allows. A
MEMBER is a member only in a Card of kind `group`, as RFC 9553 has it,
so the handler looks ahead for the `KIND`; in another Card it stays in
`vCardProps`. And a value is kept as written: Android writes
`URL:www.example.com`, and refusing it for want of a scheme would send a
field the phone shows to the unmapped data. Four figures depart from
the RFC's Card besides the two JSPROP ones: figure 1 for the group,
figure 6 for the PROP-ID kept as a parameter, figure 24, whose Card has
a `uid` its lines do not give, and figure 26, whose relation of no kind
has no `relation` here. Figure 50 is a JSPROP one more. The plan had
every figure green at the end of checkpoint 3; figure 40 is the
X-ABLabel one, which is of checkpoint 4. The cold review fuzzed 90 000
cards and timed 200 000 lines without a wrong Card, and found two
holes a hostile file opens, both closed. One NICKNAME line of n values
and n parameters gave each Nickname its copy of the parameters: 12 000
of each, a line of 150 KB, ran the process out of memory. Past 10 000
copies the line is now kept whole in `vCardProps`, and a parameter that
cannot be kept is reported once for the line, not once per value. And
two keys of the input can share one path, a RELATED value and a
parameter name under it: each within 255 characters, they made a path
the validator refuses once `~` and `/` are escaped, and the backup of
that import lost the contact. The 255 are now counted as the path
writes the key. Three more things came of it. A second RELATED to the
same value was kept in `vCardProps`, which is where Android's "Alex,
spouse" and "Alex, partner" would have left a relation the phone shows:
it now adds its kinds to the first Relation when it says nothing else.
A relation of no kind has no `relation`, the empty one being the
default and what the backup leaves out, so that an import is the Cards
its backup reads back; a test now holds every fixture to that. And a
date field out of its range in a model built in code throws, as the
doc comment said, where a Date would have rolled it over. Left to
checkpoint 4, in plan.md: whether the group index of checkpoint 1 is
read or goes. The other question the review raised, where the FN that
is the base of an ALTID set keeps its `ALTID`, has the entry below.

2026-12-03 The base FN of an ALTID set loses its ALTID
------------------------------------------------------

The base of an ALTID set keeps its `ALTID` in `vCardParams`, so that
`rfc` writes the set back. FN cannot: its base is `name.full`, a value
of the Card, and `name.vCardParams` holds the parameters of N. So the
base FN loses its `ALTID` and its `LANGUAGE`, each reported with an
`info` as for any value of the Card, and the other members stay in
`vCardProps` with theirs. Of `FN;ALTID=1;LANGUAGE=ja` and
`FN;ALTID=1;LANGUAGE=en`, `rfc` gives back an FN and, beside it, the
English FN with `ALTID=1`: a valid card that says two names where the
file said one name in two languages. It is accepted because no phone is
concerned: Android and Apple write no ALTID, and the phone profiles
leave out a `vCardProps` entry that has one. Three ways to keep the set
were not taken. Sharing `name.vCardParams` between FN and N makes the
meaning of a parameter depend on what else the card holds. A vendor
property on Name for the parameters of FN is lossless, and is one more
extension for the types, the validator and the editor to carry for data
no phone produces. Keeping the whole set in `vCardProps` with
`name.full` as a copy does not survive an edit of the name. A fourth
stays possible and is not planned, M5 included: `rfc` can read an `fn`
entry of `vCardProps` that has an `altid` as the sign that `name.full`
is the base of its set, and write the set back; the Card is the same
either way, so nothing done now closes it.

2026-12-03 Checkpoint 2, second review: groups and copies
---------------------------------------------------------

A second review of checkpoint 2 found four things worth a change. The
cap on the copies of a NICKNAME line counted parameter names, so one
`TYPE` of 60 000 values with 10 000 names passed it and ran the import
out of memory: it counts parameter values now. One long value did the
same, `structuredClone` copying the string for each Nickname: the
copies of `vCardParams` now share their strings, which nothing can
change. A second RELATED to a value is merged into the first Relation
only when its group does not tie it to another property: an iPhone
gives each relation a group, alone in it once a built-in label is read
and with its X-ABLabel when the label is custom. "Alex" as "Wife" and
as "Kid" made one Relation that kept the second group and left the
first label tied to nothing; the second line now stays in `vCardProps`
with its label, and two relations of built-in labels still merge. The
test is `ctx.isTied`, read off the normaliser's group index, which
settles the question left to checkpoint 4: the index stays. The same
test tells when the group of a value of the Card (`item1.CATEGORIES`
beside an `item1.X-ABLabel`) is a loss, now reported with an `info`
like a parameter. Two findings were left as they are. The `info` of a
value of the Card and the warning of a parameter that cannot be kept
share the code `parameter-dropped`, hence its cap of 1000 a card: it
takes a thousand such lines in one card to hide a warning, and
`issues-truncated` says so. And `DERIVED=true` still skips any
property: only a converter from JSContact writes it, on a value it
derived.

2026-12-04 The hard handlers: what checkpoint 3 settled
-------------------------------------------------------

Checkpoint 3 of M4 is built: N, ADR with GEO and TZ, the dates with
their places, the ALTID sets and PHONETIC, nine more handlers and 52 of
the 53 figures of RFC 9555 green, figure 40 being of checkpoint 4. Nine
points were settled on the way. The ALTID sets are indexed once per card
and a member that is no base never reaches a handler: it is kept in
`vCardProps` by the main loop, and `ctx.pick` does not offer it, so the
FN of the fewest parameters is chosen among the bases. No `language` is
made up for the Card from the languages of its sets, as figure 3 does:
a value the file does not hold is not written. PHONETIC is read on N and
ADR only, the two properties RFC 9554 defines it for; elsewhere it is a
parameter like another. A property that has it is the pronunciation of
another and never a name or an address by itself, so one without a base
is kept in `vCardProps`, where showing `syun1` as the surname was the
alternative. It is merged only when RFC 9554 4.6 holds, a system or a
script named and no value said that the base has not at that position:
a partial merge would lose the rest in silence. Its `LANGUAGE` has no
place in a Card that has one pronunciation and no `localizations`, and
is reported lost. The components of an ADR come in the order of the
seven of RFC 6350, those RFC 9554 added standing where the one they
detail stood. RFC 9555 2.6.1 says left to right, which would put the
street number after the country, and its own figure 15 prints number,
name, locality: the figure is followed, the order having no meaning
while `isOrdered` is false and reading better in the backup. The plan
dropped the extended address and the street as soon as any of the
eleven new components was set, as RFC 9554 advises; it is now each for
its own details, since a lone `room` beside a street cost the street,
and the drop is said with an `info`: the two are taken to say the same
thing and nothing checks it. A GEO or a TZ may stand before its ADR, so
both wait until every property is read. Each joins the Address of the
ADR of its group or, without a group, of the one ADR that has none,
when that one has no such member yet and the line says no more than
the Address does; else it makes an Address of its own, which a later
one of a group that had none joins the same way. This is RFC 9555
2.8.3 and two things more: an ungrouped GEO and TZ of a card without
ADR are one Address, where two would have said two places, and when
every ADR has a group the only one of the card takes what has none.
The cost is the Id of such an Address, numbered after those of the ADR
whatever the order of the file. A time zone is told by its
shape and not looked up with `Intl`: the runtime's database differs
from one browser to the next, and a file must not convert in two ways.
`Raleigh/North America`, the example of RFC 6350, is no zone by the
space in it; `TZ:-0500`, which the same RFC writes without `VALUE`, is
read as the offset it is. Of a date, a time is kept only where JSContact
has a place for it, a Timestamp, which takes a whole date and a zone;
any other time is dropped with a warning, the date kept, which is what
a birthday is. A date whose `CALSCALE` is not `gregorian` is kept in
`vCardProps`: RFC 9553 wants Gregorian numbers whatever the scale, RFC
9555 2.3.4 copies the parameter and says nothing of the numbers, and no
conversion is done here; Apple's `X-ALTBDAY;CALSCALE=chinese` is no
BDAY and was already kept. A place goes with the first date of its
kind, wherever both stand, and a BIRTHPLACE without a BDAY is kept in
`vCardProps`, an Anniversary having no place without a date. A Card has
one name, the first N that holds one. FN used to replace the Name
object, which is now written by both in place: the group of N knows the
object it gave its name to. And `ctx.pick` keeps one choice per name
and function, where it kept one per function: the dates of two kinds
share theirs. `CC` is kept as written when it is two letters, Apple's
being uppercased by the normaliser already. Two codes are new,
`time-dropped` and `component-dropped`.
The cold review fuzzed 530 000 cards without a throw, an invalid Card
or a backup that did not read back, timed 100 000 lines of each kind
as linear, and found four things worth a change, all made. A
pronunciation was checked against the value as written and not as
read: `pe` for a surname the name reads as its secondary surname, or
the pronunciation of a street the address reads in detail, was merged
for the rest and lost for itself, in silence. The two lines are now
read by the same rules and the pronunciation is merged whole or kept
whole. A `SCRIPT` of several values was taken with the line and said
nowhere: only what was read is taken, the rest reported. The GEO and
TZ of no group went to an ADR of no group only when the card had no
other ADR, where RFC 9555 2.8.3 says they go together whenever the
others have a group; the plan had the narrower rule and is corrected.
And the `info` of a dropped street did not say which street: it quotes
the value, cut short, so the report alone gives it back. Smaller ones
went with them: `geo:` alone is no coordinates, an ADR whose own `TZ`
or `GEO` parameter could not be read takes no second one from a
property, and the language of the Card that chooses a base is the one
the Card takes. One is left as it is: the base of a set is chosen
before anything is read, as the plan has it, so a set whose base is a
text BDAY converts none of its dates and keeps them all. Two that were
the normaliser's or older than this checkpoint were settled with the
user the same day. A `LABEL` parameter written `"line1\nline2"`, as
the example of RFC 6350 6.3.1 is, gave a backslash and an `n` in
`full`, RFC 6868 having `^n` for a line break: a rule of the
normaliser now reads `\n` as one in every `LABEL` parameter of an ADR,
with an `info` (`label-line-break`), and nothing else as an escape.
It runs last and on every such parameter, the one a 2.1 `LABEL`
property became included, where AOSP's 2.1 has no `\n`: read only on
a parameter that came as one, a second pass over the result would
have read the others, and the normaliser is idempotent. And a 3.0
`SORT-STRING:Harten, Rene` gave the keys of two kinds, the second
with its space, the normaliser handing it over as a `SORT-AS` whose
commas separate: the converter trims each key, on N and on ORG.
Of the mutations of the code that no test caught, seven now have a
test; a quadratic join still passes the suite, which asserts a count
and no time, and was timed by hand.

2026-12-04 Checkpoint 3, code review: nothing lost for a guess
--------------------------------------------------------------

A code review of checkpoint 3 found ten things; eight are changed, on
the rule that most files come from tools and a rare case earns little
code. Four change what checkpoint 3 settled. The extended address or
the street of an ADR was dropped as soon as one of its details was
set, the two taken to say the same and nothing checking it: `c/o Mrs
Smith` was lost to a lone floor, and the `info` gave back forty
characters. It is now dropped only when the details say every word of
it, a word being a run of letters or of digits, in any order; one that
says more is read beside its details, said twice and never lost. The
same holds for the line that pronounces an ADR, so a pronunciation
whose street says more than its details is kept whole in `vCardProps`
when the base reads no street. A date with a time and an offset was a
Timestamp in UTC, which made `BDAY:19900101T000000+0100` the 31st of
December without a word: a Timestamp is now made only when it is on
the day written, else the time is dropped with the existing warning
and the date kept, so that the date of a Timestamp in UTC is always
the birthday and an export can write it. The pronunciation of an
ALTID set went to its base whatever the set held: with the name
written in two languages nothing says which one is pronounced, so it
is merged only when the base is the only member written, and else
kept as it is. And a GEO and a TZ that the Address of their ADR
refused, for another context or for saying it already, made an
Address each: the first one made for a group is now tried after that
of the ADR, so they are one. Two smaller ones: a GEO or a TZ that
says what its Address says already joins it and makes no empty
second, and `CC` is written in capitals, as ISO 3166-1 has it and as
the normaliser writes Apple's, where it was kept as written. Two are
left as they are. A text such as `N/A` still reads as a zone by its
shape: a list of areas would not spare a consumer the check, a name
of the right shape being unknown to one runtime or another anyway.
And the base of a set is still matched to the language of the Card by
the whole tag, `fr-CA` being no `fr`: a converter writes the same
tag on both, and the member passed over is kept.

2026-12-04 Phones and freeze: what checkpoint 4 settled
-------------------------------------------------------

Checkpoint 4 of M4 is built, the last: the labels of the phones, their
relations, the kinds of nickname and the "other" dates are JSContact,
46 properties have a handler and the 53 figures of RFC 9555 are green.
Nine points were settled on the way. An X-ABLabel is kept in
`vCardProps` where it stands, like any property without a handler, and
read by the closing pass of the groups, which takes it out again: its
property may follow it in the file, and one that is not read must be
found where the file had it. It is read whole or not at all: when
every other property of its group became an object that holds a label
and has none, each takes it; beside an ORG, a NOTE, a value of the
Card or a property kept as it is, it stays in `vCardProps` and the
group ties them as before, where labelling the phone and not the note
would have said the label twice or cut the tie. A label line with a
parameter of its own is not read either, there being no place for the
parameter. A word of TYPE is a label only when the group has no
X-ABLabel, read or not: deciding it once the group is closed would
mean putting the word back in its parameter, somewhere. The plan
excluded the normaliser's own `x-` words from that reading on any
property; the relation words are now excluded on RELATED alone, where
its handler takes them, since `TEL;X-Mother` is how Android writes a
phone labelled Mother. `x-skype` stays no label anywhere. A label of
Apple's own list that the normaliser has no TYPE for
(`_$!<School>!$_`, and the many relations of iOS) reads as its word:
the converter does it and not the normaliser, which would rewrite the
label of a property kept raw, and the pattern is exported from vcard
in the second tier for it (`APPLE_BUILTIN_LABEL`), where the `apple`
profile of M5 will find it to write the form back. The label
`_$!<Other>!$_` of an X-ABDATE is dropped by the normaliser with an
`info`: an X-ABDATE without a label says the same, and is what an
Android "other" event becomes. The Anniversary kind is one constant,
`ANNIVERSARY_OTHER`, and no list: there is one value. A second RELATED
to a name still adds its kinds to the Relation of the first when it
says nothing else, a label on the first included: "Alex" labelled Wife
and then Child is one Relation of that label and two kinds, a Relation
being keyed by its name. Apple's `type=other` stays in
`vCardParams.type`: it says no context, which is what having none
says. The cap per card is the validator's, 100 000 values, and no
count of lines stands for it: a MEMBER is one value and an ADR kept in
`vCardProps` twenty-five, so a cap in lines or in weighed lines either
lets an invalid Card through or cuts a group of a few thousand
members, and counting the values as they are written means every
handler reporting each write. The card is converted whole instead and,
only when the validator refuses the size, again for the longest run of
its first properties that fits, by bisection: up to nineteen more
conversions, most of them of the run that fits. Measured, 110 000
MEMBER lines take 1.8 s where 99 000, which fit, take 0.2 s, and
490 000 ADR lines 8.6 s, about twice their single conversion: seconds,
on a card no phone writes and the reader took as long to parse. The
Card of that run is returned with one error, `card-truncated`. A
prefix and not the properties that fit one by one: the first is one
conversion to check, the second a choice of what to leave out, and
names and phones come first in what phones write. The cost is a card
whose first property is too large by itself, which gives an empty
Card. So `vcardToJSContact` returns a valid Card for any input, which
the fuzz tests now hold (`import-fuzz.test.ts`), with the backup that
reads back and the same Cards for the same input. Their timed cards
have 10 000 rows, not the 20 000 of the plan, which the cap cuts for
most shapes. The API is frozen at what the package exported already:
`importVCards`, `vcardToJSContact`, `CONVERT_ISSUE_CODES`, `VERSION`
and four types; one code is new, `card-truncated`.
The cold review fuzzed 70 000 runs without a throw, an invalid Card,
a backup that did not read back or a value that was in neither the
Card nor an issue, found the normaliser pure and idempotent on the
new rules, and found seven things, six of them changed. The label of
a custom nickname was read before the copies of the line were counted
and cloned for each name: a line of 430 KB ran the import out of
memory. `X-KIND` is now counted with the other parameters and its
strings are shared. One label of a megabyte in a group of 600 phones
was written on each, a backup no string holds: a label is read only
when its length times the objects of its group is within 100 000
characters. A PersonalInfo holds a `label` in RFC 9553 and was left
out of the table. A label on an Android event that is no custom one,
which Android does not show, was dropped without a word, as it was
before this checkpoint for the first row of each type: the `info` of
the row now quotes it. `_$!<Other>!$_` was taken from a group that
held another property beside the X-ABDATE, which lost its
`TYPE=other`: the date rule now leaves such a group to the label
rule. And the fuzz test of the normaliser fed its date rules words
that were no dates, so they never ran: it now feeds dates, groups and
labels. One is left as it is and said in the plan: the run of
properties the bisection finds is the longest only when a longer run
makes a larger Card, and a `KIND:group` standing after 25 000 MEMBER
lines makes it shorter than it could be, valid all the same. Three
remarks stand. A custom event written in a group, which Android never
does, gives its label to what else is in the group, as a custom
relation already did. The timed tests catch a scan that costs and not
one lookup per row, which was timed by hand. And a backup can still
be too large to be one string, with or without this checkpoint: the
copies of a NICKNAME line multiply a file by about a hundred since
checkpoint 2, so some megabytes of such lines make `serializeCards`
throw. It has no cap by design and the converter cannot give it one;
the store of M6 writes the backup and has to hold that.

2026-12-04 Android's X-OTHER is Apple's Other
---------------------------------------------

Checkpoint 4 read `ADR;X-OTHER` as an address of the custom label
"OTHER", by the rule of `TYPE=X-<label>`, while Apple's
`_$!<Other>!$_` was `TYPE=other`, kept in `vCardParams.type`: one
type of the two phones, two Cards. `X-OTHER` is how Android writes its
Other type on an address (interop.md, and the real export has it), not
a label the user typed, so the two are now one (decision of the user):
a rule of the normaliser rewrites the word as `other` on any property,
whatever its case, with an `info` (`android-other-type`), and the
converter reads no label from it. The cost is a label the user did
type as "other", which is no longer told from the type; it said
nothing more. `other` itself stays a word of `vCardParams.type`: a
Card says it by having no context. The `android` profile of M5 writes
it back as `X-OTHER` on an ADR, where AOSP defaults to Home, and as no
type elsewhere.

2026-12-04 A review of five: one bug, a fuzz that reached little
----------------------------------------------------------------

A cold review of M4 listed five things, all fixed, none with a new
check on a value. The group allocator of the normaliser counted
`itemN` up to nine digits and could hand out a ten-digit group a
property already had (`item999999999` then `item1000000000`), giving
its label to that property: it now steps over every group the card
has. No phone writes such a group, and the fix is a set. The fuzz of
the converter made no card from arbitrary text or bytes, and its
generators never made a group Card, a phone feature, a place, a zone,
a pronunciation or three of the resource maps (one parameter had an
unquoted `geo:` that ended the parameters): noise is now dropped into
a generated card, the shapes are generated, and a test of a fixed
seed fails when a collection is no longer reached. 100 000 more runs
over the new shapes found nothing. Three texts were wrong and are
corrected rather than the code: the package description and the root
README said the export half exists, the README of `convert` advised a
`Record<ConvertIssueCode, string>` that `issue.code` cannot index
(`ConvertIssue["code"]` is the type, and no export is added for it),
and `jscontact-constraints.md` said the converter reports a value of
the wrong format, where the plan keeps a value as written. The plan
stands: files come from phones and tools, and a check of an address
or a zone would be code for what they do not write.

2026-12-04 A date out of range throws on every path
---------------------------------------------------

`utcOf` called `formatDateAndOrTime` for its throw alone, and only the
dates read as a point in time went through it: a hand-built `BDAY` of
month 13 became a PartialDate of month 13 without an issue, which the
validator, checking types, let through, while the same with a time and
a zone threw. The range check of the formatters is now a function of
its own in the second tier of `vcard`, `assertDateAndOrTimeInRange`,
and `convert` calls it by name on both paths. It checks ranges, not
shapes: a full date with a second and no minute, which threw by way of
the formatter, now reads with the minute at zero. No parser makes
either, so no file converts differently.

2026-12-04 The label of a custom nickname takes Apple's shape
-------------------------------------------------------------

The normaliser wrote the label of an Android custom nickname inside
`X-KIND` (`custom:<label>`), and the converter had a reader for that
one form, while the label of a custom event or relation was a group
and its X-ABLabel, which the converter reads for every object. The
nickname now takes the same shape: `X-KIND=custom`, and the label in
the X-ABLabel of a group the card does not have. Three things follow.
The rule that no X-ABLabel replaces the label of a nickname is gone
with the second place a label could stand. The label passes the
Apple label rule like any other, so one typed as `_$!<Work>!$_`
reads as Apple's own word, as it already did on a relation. And
`X-KIND`, a word of a closed list once read, no longer counts among
the parameters a list of nicknames copies: the cap on the copies of
a label covers the label where it now stands.

2026-12-04 The converter tidied: shared words, groups, string entries
---------------------------------------------------------------------

Four changes of structure, none of behaviour. The words the
normaliser writes for the converter to read were literals in both
packages; they are constants of the second tier of `vcard`
(`NICKNAME_KIND_PARAM`, `CUSTOM_RELATION_TYPE`, `SKYPE_NUMBER_TYPE`),
so a change on one side cannot leave the other reading a word nobody
writes. The bookkeeping of groups left the context for `groups.ts`
(`GroupLinks`, reached as `ctx.links`), as the ALTID sets have
`alternatives.ts`; the `Location` type went to `addresses.ts`, the
two maps of addresses stay on the context, being state of one
conversion. Nine handlers that read one string, made an entry and
filed it are one factory, `stringEntry`, each giving only what it
makes of the value and the parameters. And locals whose names said
little (`isSaid` with two meanings, `said`, `again`, `homes`, `owns`,
`takes`) are named for what they hold. The cache of `ctx.pick` keeps
its key on the chooser: flat, a second chooser for a name would be
given the answer of the first.

2026-12-04 The Id prefixes are a table of `jscontact`
-----------------------------------------------------

`ID_PREFIXES` (`phones` → `tel`, one word per Id map) was private to
`convert`. The merge of M4.5 re-keys a colliding Id with `nextId` and
the editor of M7 numbers the entries it adds: both want the prefix the
converter used, and `jscontact`, where the merge is, cannot import
`convert`. Cutting the prefix from the colliding Id (`tel2` → `tel`)
needs no table and fails on a Card from elsewhere, whose Id may be `1`:
an empty prefix, which `nextId` refuses. The table and its type
`IdCollection` are now in `ids.ts` of `jscontact`, next to the schema
that already lists the same maps, exported in the tier for siblings: a
prefix is a choice of this project and may change. The converter keeps
its own counter and reads the table. A prefix only makes an Id
readable: nothing reads a map back from an Id.

2026-12-04 `ConvertResult` takes a parameter in M5
--------------------------------------------------

`ConvertResult`, frozen with M4, is `{ card: Card; issues }`, and M5
returns the same pair around a `VCard`. No second name: it becomes
`ConvertResult<T = Card>`, which every use written today still
compiles against, and `jscontactToVCard` returns `ConvertResult<VCard>`.
`exportVCards` returns an `ExportResult`, as `importVCards` an
`ImportResult`. Nothing is changed before M5: the name is settled so
the freeze of M4 is not reopened then.

2026-12-04 The import runs in a Worker
--------------------------------------

Measured on the M4 converter: 20 000 ordinary contacts (4.3 MB) import
in 2.3 s, and a file made for it (3.3 MB, nine cards of 52 000 `TEL`
lines, each cut by bisection) in 16 s, on the main thread a tab that
answers nothing for as long. The second cost is capped, the file being
just under the 500 000 lines the reader accepts, so the cut of an
oversized card stays as it is; the first is the ordinary case and is
reason enough. From M6 the app runs `importVCards` in a Worker made for
one import and ended when it answers: the bytes are transferred in, the
Cards copied out, and "Cancel" ends the Worker, the only time limit a
browser offers. The Worker holds no logic, so the tests stay those of
`convert`; uids, the duplicate check and the store stay on the main
thread. The CSP should need no `worker-src`, which falls back to
`default-src 'self'` for a Worker served as a file: to check on the
built site.

2026-12-04 An issue points at its entry by `path`, not by a source map
----------------------------------------------------------------------

An issue carries `line` and `property`, an entry of a Card neither, and
`path` was set for `card-invalid` alone: the panel of M6 can say which
card an issue is about and not which of its five phones. A source map
beside the result (Card path to line) was the first idea. `ConvertIssue`
already has `path`, and what the panel asks is the entry of an issue,
never the line of an entry, nothing showing the source file: so `convert`
will fill `path` for the issues of a property filed as one entry. It
adds to the frozen API and breaks nothing, and is built in M6 with the
panel that reads it. Left to settle there (plan, M6): issues raised
before the entry is filed, lines that make no entry or several, the
issues of the normaliser, and paths that a merge renaming Ids outdates.

2026-12-04 M4.5 is settled before its code: four checkpoints, no dependency
---------------------------------------------------------------------------

The spec of M4.5 was a sketch older than the converter. Before any code
it was read again four ways: against the code of the two packages as
built, against what M5, M6, M7 and M8 will call, against every
`*.jscontact.json` (181 Cards, the five passes simulated with one edit
at a time) and against the registry. The section "Match, diff, merge" of
plan.md is rewritten from that; the entries below say what changed and
why. The registry first. `jsondiffpatch` 0.7.7 (`objectHash`) and
`json-diff-ts` 5.1.2 (`arrayIdentityKeys`) pair by content in arrays
only and by one key, where a Card keeps its entries in maps keyed by
Ids and pairs them in two steps; `json-diff-ts` throws on two entries of
one key, which one number saved twice is. `rfc6902`, `fast-json-patch`,
`microdiff` and `just-diff` compare by key or position, and none returns
the pairing the merge needs to rename Ids: each takes a wrapper of the
size of the code it replaces. Four of them have had a prototype
pollution advisory, and `microdiff` reads a key with `in`, so an Id of
`constructor` is compared with `Object.prototype`. The merge packages
need a common ancestor (`node-diff3`; `trimerge` and `json-diff3`,
abandoned) or overwrite without a word (`deepmerge`,
`json-merge-patch`). Two are kept in mind for later and are not needed
now. `libphonenumber-js/min` (29 kB gzip, no dependency, one maintainer,
a release every twelve days or so) would tell `06…` from `+336…` given
a country: 160 of the 161 numbers of the real export start with `+`,
so nothing asks for it. `diff` (`diffWords`, 2.5 kB gzip) is the option
M8 already names for long text, in the app. The work is four
checkpoints by the method of M4 (plan.md, M4.5), one session at a time:
the second needs the first, the third the second, and all four write
the same `index.ts`, README and list of exports.

2026-12-04 No merge of two sets, and nothing applies a Change
-------------------------------------------------------------

Two functions of the sketch are left out (decision of the user).
`mergeCardSets` fits no caller: the import dialog has one policy for the
strong pairs, asks for each weak pair and each ambiguous card, and has
to record which stored Card an action replaced so that Undo can put it
back. That is a loop over the pairs of `matchCardSets` with one
`mergeCards` each, and it belongs to the app. "A `Change` can be applied
as well as shown" had no function behind it and no caller: the diff
view of M8 only shows changes, and a conflict of a merge is a `replace`
on a path that exists, taken back with one `jsonPointer.set`. Applying
any change would have asked more of the pointer code than it does (no
parent created, no element added to a list). `diffCardSets` returns the
result of the matching with the changes of each pair, in place of four
lists of Cards: the weak pairs and the ambiguous cards had no place in
those, and the diff view reads its four lists off it.

2026-12-04 Entries are aligned by content only, and B takes A's Ids at once
---------------------------------------------------------------------------

Three things the sketch said of Ids did not hold. It paired entries by
equal value, by identity for phones, emails and URIs, "then by Id": but
the Ids of two backups are positions, both have a `tel1`, so the last
step read two unrelated numbers as one that changed, and a merge kept
one and reported the other as a conflict. There is no such step: every
entry type has an identity (plan.md has the table, an Address by its
components, an Anniversary by its kind, label and date), and what
neither step pairs is an entry removed and an entry added, both kept by
a merge. It renamed B's Ids one at a time: B's `tel1` being A's `tel2`
and the reverse is the normal case with deterministic Ids and cannot be
done so, so a collection is renamed by its whole map, and `renameId` is
that for one Id. And it re-keyed with `nextId`, which rescans from 1 and
is quadratic when it fills a map (45 s for 20 000 entries, measured):
the merge counts forward as the converter does, by the prefix of the
collection, `ID_PREFIXES` being in the jscontact package for it
(decision above). The diff and the merge share that alignment, so a diff
is the preview of a merge: a `Change` points into A for what A has and
into the merged Card for what only B has. Its paths are pointers with
the leading `/`, as those of an issue, which the default
`ignore: ['updated']` of the sketch was not. `renameId` and
`removeEntry` follow `organizationId`, a patch that writes one included,
and the paths of localization patches. They do not follow group names,
`ALTID`, `PID` or `jscomps` (decision of the user): no export of a phone
keeps one once converted (3 objects and 2 entries in the fixtures, all
under `rfc/`), and renaming them would undo the pairing by equal value.

2026-12-04 A merge keeps A's record of the Card and returns a valid Card or none
--------------------------------------------------------------------------------

`version`, `uid`, `created`, `updated` and `prodId` are never conflicts:
the merged Card keeps A's, B's where A has none (decision of the user).
The app assigns a `uid` before it looks for duplicates, so every merge
of a re-import conflicted on it, and `prefer: 'b'` replaced the key the
store files the Card under; the `members` and `relatedTo` keys that
named the `uid` dropped are the app's to rewrite. The result says which
side `'newer'` chose, a conflict alone did not. A list, a date and the
PatchObject of a language are single values, never merged member by
member: a year of A with a day of B is a date nobody wrote. Last, two
Cards under the cap of the validator can make one over it, which its
own backup would not read back: `mergeCards` validates its result and
returns no Card with the validator's errors, the caller keeping both,
by the rule that a cap is an issue and no exception.

2026-12-04 Matching: what the fixtures said
-------------------------------------------

The passes hold on the real export: 787 trials of one edit and 600 of
several never paired a card with the copy of another, and "32 of 106
names on two cards" is exact. Four things change. The name key was
"`cardDisplayName`, and none when that line is a phone number, an email
or (no name)", which the line alone cannot say: the function answers
its source internally. A card with no key at all is paired by nothing
but a `uid`: the wording of pass 2 let all of them be `exact` with each
other. In pass 2, cards of one key pair first with a Card equal to
them, then in input order: in `rfc6350-sync`, two cards of the same
keys that differ elsewhere were paired with each other's copy when the
order of one set changed, against the invariant the tests were to hold,
which now reads "with the one it was copied from, a Card equal to that
one, or none". And the ambiguous cards are no rare case: tidying a
duplicate on the phone leaves 32 of the 32 same-name pairs ambiguous,
so the dialog asks for them as a matter of course, and each says its
side, its pass and its candidates. For the same reason an `exact` pair
is skipped on import only when its diff is empty (decision of the
user): the keys being the same, a photo or a note may still have been
added. The export itself could not test twins: the anonymiser gave each
occurrence of a number its own fake, so no number was on two cards and
no contact was there twice. It now gives equal numbers equal fakes
(decision of the user), which says no more of the owner than that two
cards share a number. The export, anonymised again the same day from
its original, has 32 numbers on two cards each and 14 pairs of cards of
the same name, phones and emails, 11 of them equal Cards: the twin rule
of pass 2 has real cards to pair, where the file is on disk. The
anonymiser also keeps the leading zeros of a number it used to replace,
so the file says how many numbers are written `06…` and how many
`+336…`: one and 160. It does not say that two of them are one number:
each form gets a fake of its own, and tying them takes the country,
which is the very question left out of v1.

2026-12-05 A title takes the only organization of its card
----------------------------------------------------------

The first real export (a Pixel 7a, 138 contacts) has seven cards with a
title, each with one ORG, and none linked: RFC 9555 links a TITLE to
an ORG by a group, and Android writes none, its title being a column of
the organization row. Every phone fixture has that shape, Apple's and
Google's too. So once the groups are read, where no title of the card
has an `organizationId`, each takes the organization of a Card that
holds exactly one; ROLE follows TITLE, both being Titles. A card that
links one title by a group has said which are linked, and is left as it
is: figure 27 of RFC 9555 (a TITLE alone, a ROLE and an ORG in a group)
stays as the RFC prints it, which is why the rule asks for no link at
all and not only for one organization. Two organizations are not paired
by their order, though AOSP writes each title after its ORG: no fixture
has two. Nor is a card with two TITLEs, or two ROLEs, linked at all: a
row holds one title, so the second is of another row, whose ORG a phone
writes empty or not at all (`cozy-google.vcf` has a second TITLE alone,
and AOSP is believed to write `ORG:` for a row with a title only, which
is not checked). Nothing is reported, no value being rewritten. `rfc`
will write the pair in a group the source did not have (M5).

2026-12-05 A known property kept as written is said
---------------------------------------------------

`BDAY:circa 1800`, a second UID, a MEMBER without `KIND:group`: the
handler does not convert, the property goes to `vCardProps`, and the
user sees an empty birthday with nothing to say why, or at most the
reader's word on the value. The converter now says it, `not-converted`,
for every property that has a handler and is kept: a warning when the
handler did not read it, an info for the member of an ALTID set that is
not its base, kept by design. Not for an empty one (`N:;;;;` of a
company, `ORG:` of a row with a title only): phones write those in every
export, nothing of the Card is missing, and a warning per card would
use up the cap per code ahead of the ones that matter. One message for
all, without the reason:
giving it means a word from each of some 25 refusals in the handlers,
left until the panel of M6 shows it is missed. No export fixture raises
it; the lists of examples of the RFCs do, for a name or a date said
several times. It is a code added to a frozen list, which the README
calls a major release: the package is not published, so the freeze is
reopened this once. With it the fuzz gained the property it lacked,
that nothing is lost in silence: taking any one property out of a card
changes the Card or the issues, a repeated CATEGORIES, MEMBER, RELATED,
GEO or TZ aside (a GEO said twice joins its Address once), and the
`not-converted` issues of a card are as many as its `vCardProps` entries
that have a handler and a value. 20 000 generated cards
hold it, and it fails on a handler made to swallow a property and on
the issue left out.

2026-12-05 The phonetic names of the phones wait for M5
-------------------------------------------------------

The decision of 2026-12-03 left `X-PHONETIC-*` in `vCardProps` because
no real export has one, and the Pixel export confirms it: none, and no
`SOUND` either. Reading them was proposed again and is not done now.
They are to go back to a phone as written with the `vCardProps` writer
of M5, so a restore does not need the mapping; it serves the editor of
M7 and a user with Japanese or Chinese contacts. M5 meets the question
anyway, a phone profile having to write `X-PHONETIC-*` for a Name with
`phonetic` values, and settles both directions at once. Noted for it: a
script read off the text (`\p{Script=...}`) gives the `phoneticScript`
RFC 9553 asks for, so no rule needs relaxing; and whether AOSP reads
`SOUND;X-IRMC-N` in a 3.0 file is not verified.

2026-12-05 The JSON backup is indented with tabs
------------------------------------------------

`serializeCards` wrote two-space JSON while the rest of the repo is
indented with tabs, its other JSON and the `.model.json` snapshots
included: the `.jscontact.json` snapshots, which are the backup byte
for byte, were the one exception and needed a rule of their own in
`.editorconfig`. The backup is now written with one tab per level, and
the hand-made `fixtures/jscontact/*.json` are re-indented to match.
Nothing else of the format moves and `formatVersion` stays 1:
`parseCards` reads any indentation, so a backup written before loads
as it did.

2026-12-10 Ids and what names them: what checkpoint 1 settled
-------------------------------------------------------------

Checkpoint 1 of M4.5 is built: `renameId` and `removeEntry`, exported,
and `renameIds`, the rename of a whole map at once, internal. One search
finds every place a Card says an Id of a collection, and the three
functions work on what it found. Three things go past the spec of
2026-12-04. It had the paths of the patches follow, and the
`organizationId` a patch writes: but a patch above an entry holds Ids in
its value, `phones` being the whole map and `titles/t1` a whole Title,
and the test the spec asked for, "after `removeEntry` nothing names the
Id", cannot hold if those stay. They follow, the keys of a map as the
`organizationId` of a Title. Second, an Id is in use also when a Title
names it and no organization has it: the fuzz renamed an entry to such
an Id and back, and the Title came back naming the entry. Third, "where
it stands in its map" has one exception no code can lift: an object
lists a key of digits only before the others, so an entry renamed `7`
moves to the front. Left as they are: a map that lost its last entry
(a patch may add to it, and `removeEntry` taking the map with it would
make that patch one `localize` refuses) and a PatchObject that lost its
last patch. `renameId` answers `false` for `from` renamed to itself, the
Id being in use; `renameIds` takes an entry mapped to its own Id as one
that stays. The tests do not check the patches by reading them the way
the code does: each changed Card is read in every language with
`localize` and compared with the same change made the plain way on what
that language read before, on every fixture Card with patches generated
for it. No tracked fixture has two organizations, so one Card written
for it is among them. The cold review found what that Card now shows:
a patch `titles/t1/organizationId` naming the organization removed,
over a Title of the Card that names another, was deleted, and the
language then read the other one. Such a patch becomes `null`. It also
found that an object the Card holds twice (one PatchObject for two
languages) was renamed twice, a swap so undone and a chain losing an
entry: the maps are a set and the references are read before any is
written. And that `collection` was believed: `*`, the wildcard of the
search, or `name` renamed a property of the Card; what is no key of
`ID_PREFIXES` is now `false`. Not done: a `to` that is no string, which
only a caller without types can pass. Each of these, and each rule of
"in use", fails a test when taken out of the code. The prototype check
of the two fuzz files is now one helper, the third file needing it.
`removeEntry` reports no `Issue` for the references and patches it
takes with the entry: the rule is for what a reader or a profile
rewrites, and this is an edit the user asked for. The editor shows what
else went with `diffCards` of the Card before and after.

2026-12-10 Aligning and `diffCards`: what checkpoint 2 settled
--------------------------------------------------------------

Checkpoint 2 of M4.5 is built: `alignCards`, internal, the copy of B
that has the Ids of A, and `diffCards` over it, exported with `Change`
and `DiffOptions`. Four things go past the spec of 2026-12-04.

The Ids of B that are no entry. Checkpoint 1 left them to this one: the
rename of a whole map is refused when an entry takes an Id a patch of B
names, so the map from B's Ids says where those go too. The first rule
written, "an Id in use in B changes when A says it", made a Card whose
patch adds an entry differ from itself: the patch of the copy was
renamed away from the patch of A. What binds is an entry meeting a
name. So an entry only B has must not be what a patch or a Title of A
names, and an Id only a patch or a Title of B names must not be an
entry of A; two names that meet bind nothing, the patches of two
languages being applied apart, and both stay.

Nothing is none. "Equal value reads an entry as `normalizeCard` writes
it" leaves out an empty map, but not in a Card that has patches, and
never an empty object. The diff cannot follow that: read key by key, an
empty set and no set have no key that differs, whatever else the Card
holds. So an empty map, an empty `vCardProps` and an object with
nothing in it are none in the canonical string and in the diff alike,
which keeps the one rule that makes the pairing checkable: two entries
have one string when, and only when, their diff is empty. An empty list
is still a value, and an empty object that is an entry of a map
(`relatedTo`) still an entry.

An object one side lacks is told member by member, not as one `add`.
The table says "member by member" and no more. What decides is M5: a
profile that loses `speakToAs/grammaticalGender`, the only member of
that object in most Cards, reports that pointer, the Card comes back
without `speakToAs`, and a change `remove /speakToAs` is not at or
under the pointer the round trip ignores. An entry of an Id map one
side lacks stays one change, as the spec says, and so does a list.

The identities, where the table left a choice. Blank is judged on the
text once normalised, and on the text alone: a Title of no name has no
identity whatever its kind. "Else" does not cross: an organization
known by its name is not the one known by units of that name. A Title
without `kind` is a `title`; the components of an Address are read
without its separators; the date of an Anniversary is its canonical
string, so the same day as a PartialDate and as a Timestamp are two.

The key of a phone is no longer its digits alone (decision of
2026-12-02): it keeps the letters, without case, `*` and `#`, and drops
a leading `tel:`. Digits alone made one number of `sip:alice1@…` and
`sip:bob1@…`, of two vanity numbers, of `*100#` and `#100#`, and the
diff told a number replaced where one was removed and one added. A
number without a digit still has no key.

Two consequences nobody had written down. An entry whose identity
changes is one removed and one added, so an organization renamed takes
a new Id in the copy of B, and the Title that names it is a third
change: the fuzz found it, against a test that expected two at most.
And twins, two entries of one map that nothing tells apart, pair first
with first; a patch on one of them, or two Titles that each name one of
two equal organizations, do tell them apart, and listed the other way
in B they show as changed. Pairing never looks at what names an entry.
No fixture has the case and none of the three Cards that have twins
has a patch or a Title on them.

Not measured: the canonical string of a Media entry holds its `data:`
picture whole, once per side and per diff. Left to M6, which measures
an Apple export with full-size photos anyway.

The tests. Every fixture Card against itself, against a copy with its
maps listed backwards and each entry under the Id of the next, and with
`fast-check` against any such copy with localizations generated for it
(the generator of checkpoint 1, moved to a helper): no change, both
ways. One edit, anywhere in a fixture Card, is told; each change holds
the value of the Card it points into; read the other way, what was
added is removed. Cards whose Ids are `constructor` or `toString`, with
patches and Titles naming any of them, are always renamed, differ from
themselves by nothing and reach no prototype. The figures test of
`convert` no longer renumbers the Ids of the RFC's Cards: it asks
`diffCards` for no change, and keeps the strict comparison, Ids
included, for the Cards typed in the test. For the other figures it no
longer holds the Ids the converter gives, the order of `vCardProps` or
an empty map: the tests of each handler and the snapshots do.

The cold review found no fault in the code: nothing throws, loops,
changes an argument or reaches a prototype, the cost doubles when the
Cards do, and 160 000 pairs of hostile valid Cards never had a rename
refused, an Id shared by two entries or an entry bound to what it is
not paired with. It found seven rules that no test held (a list read
by the table in the canonical string, `vCardProps` of B as a multiset,
the name of a property escaped in a path, four blanks of the
identities): each now fails a test when taken out, 24 rules in all. It
found three tests whose name said more than they asserted, renamed or
completed. And it showed what two of the choices above cost, which is
now said in plan.md: with "nothing is none", a Card with `phones: {}`
and a patch `phones/tel1` has no difference from the same Card without
`phones`, though only the first reads in that language; and two Cards
`jsonEqual` calls equal differ when twins a Title or a patch tells
apart are listed the other way. Both stay. The first needs a Card with
localizations, which no phone makes and `convert` never writes, and
the strict reading costs a flag through the canonical string and the
walk; the merge, which keeps patches, must keep the empty map they
land in. The second would take pairing equal values by Id first, a use
of the Id the decision of 2026-12-04 ruled out: it is left for a real
case to ask.

2026-12-10 `mergeCards`: what checkpoint 3 settled
--------------------------------------------------

Checkpoint 3 of M4.5 is built: `mergeCards`, in `merge.ts`, exported
with `MergeOptions` and `MergeResult` in the second tier. It fills a
copy of A from `alignCards(a, b)`, so it has no pairing of its own, and
walks the property table as the diff does. Four things go past the spec
of 2026-12-04.

A conflict over components carries what describes them. The spec said
the components "go with" `isOrdered`, `defaultSeparator` and the
phonetic system and script, and that a conflict is a `replace` whose
path is in the merged Card. Both cannot hold: when A's components are
kept and only B says `isOrdered`, taking it gives A's components an
order they do not have, and leaving it out in silence drops a value of
B without a word. So the four are settled with the components, the
merged object has those of the side kept and no other, and each that
differs is a conflict told as the diff tells it, which is an `add` or a
`remove` when one side has none. The caller that takes the other side
applies the change when A was preferred and undoes it when B was. The
rule holds only when both sides have components that differ: with
`prefer: 'a'` nothing of A is ever taken out.

A conflict is judged by the canonical string. `jsonEqual` called a
conflict two lists of components that differ by an `@type` the schema
implies, which the diff of the same two Cards does not show. The
string of checkpoint 2 is the one comparison of the package that
reads a value by the table, so the conflicts of a merge are among the
changes of the diff, a list being told whole.

An empty map of B is taken as B wrote it. Checkpoint 2 left this
here: the merge must keep the empty map a patch of B lands in. Looking
for the patches that need it costs a walk of every PatchObject for a
Card `convert` never writes. Taking what B has where A has none does
it with no code: the merged Card may hold an empty map it could do
without, which the backup leaves out when the Card has no patches.

Nothing is written for a date. "A date is a single value" needs no
code: the date of an Anniversary is in its identity since checkpoint
2, two entries that pair have the same one, and a rule nothing can
reach is one no test can hold.

Found by the fuzz: a Title that names an organization its Card does
not have. The alignment gives that Id another one than an entry of A
(checkpoint 2), so against a Title of A that names a real organization
it is a conflict, and `prefer: 'b'` keeps the name of nothing. It stays:
B said no more, only a Card edited by hand has one (`removeEntry` takes
the references along), and reading it as A's organization is the guess
the alignment refuses everywhere else.

What the merged Card shares. The copy of B that `alignCards` returns
is held by nobody else, so what the Card takes from it is not copied
again; a value kept in a conflict is, since both values are told. A
test freezes the two Cards and checks that no object of the merged one
is an object of A, of B or of a conflict.

The tests. By hand: each row of the table, the conflicts and their
order, both preferences, the describers, the record, `newer` on
thirteen pairs of dates, the Ids of B (a Title and its organization, the patches
that follow, the empty map a patch lands in), the cap. Each of 50 rules
of `merge.ts` fails one of them when taken out. With `fast-check`:
every pair of fixture Cards once, in an order and with a preference
that change from one pair to the next, is a valid Card from which a
diff of the side preferred removes and replaces nothing; a Card with
itself, or with itself written another way, is that Card; a Card and a
copy with one edit merge into a Card that holds every member of the
side preferred where that side has it, with the same conflicts for
both preferences, each at its path; merged again with either Card it
does not change; Cards whose Ids are `constructor` or `toString` merge
the same way and reach no prototype. The generators of the diff fuzz
moved to a helper both files read.

The cold review found no fault in the union, the conflicts, the Ids,
what the merged Card shares or the validation: 32 761 pairs of fixture
Cards, 28 000 generated ones, eleven shapes of 16 000 entries merged
in linear time. Three things came of it.

Patches are not followed into a value the other side won. A
PatchObject is one value, kept from the Card that has the language; a
list it points into may be kept from the other. A patch
`name/components/1/value` of B then rewrites a component of A, or no
longer applies; `vCardProps/0` of B points at an entry of A. It is
written under "As built" and left: `convert` writes no localizations,
it is the case of `jscomps`, already not followed, and the fix (a
patch at or under a conflict goes with it, the `vCardProps` indexes of
B are moved) is a walk of every PatchObject for a Card no phone makes.

The tests held less than their names said. Four rules had none: the
record of B for `uid`, `created` and `prodId`, the own-property reads
of an unknown property named `toString`, the canonical string of A's
`vCardProps`, the order of the conflicts where A lists its properties
another way. And the fuzz never asked that a conflict be told or that
the Card preferring A hold anything of B. It now switches every
conflict of the Card that prefers A and asks for the Card that prefers
B: the two differ by the conflicts and nothing else.

One choice is left to the user. `full` and `sortAs` of a Name say the
same name as its components, and are united like any member: when the
components conflict and A has no `full`, B's is taken beside A's
components, with no conflict. Settling them with the components, as
the four describers are, is a few lines; an Address must stay out of
it, since two that pair have the same components and the `full` of one
is worth taking. No phone export lacks FN, so nothing is changed
before the answer.

The code review of the pending change found six things; one changed
the code. `prefer: 'newer'` trusted `Date.parse` to refuse what is no
date, and V8 reads one in `backup 2030`, `9999` or `Card 2`, so the
side preferred depended on the engine: `updated` is now read only when
it is a date, `T`, a time, and `Z` or an offset, and one without a
zone is none as well. Two were texts that said too much and are
corrected: `before` of a conflict is a copy of A's value, and a patch
into an unknown property is not followed either. Three are written
under "As built" and left, each needing a Card no phone export makes
and more code than the case is worth: several entries of one identity
in one Card pair first with first, so what B adds may go to the wrong
one of two equal numbers, and such a Card merged again may change
(choosing the entry that shares the most compares each with each, and
done in the order of A it still fails the case that showed it); two
language tags that differ by case stay two languages; a describer is
taken beside components of the other side when one side alone has
components, which joins the question of `full` and `sortAs` above.

2026-12-10 Matching: what checkpoint 4 settled
----------------------------------------------

Checkpoint 4 of M4.5 is built: `matchCardSets` and `diffCardSets`, in
`match.ts`, exported with `MATCH_EVIDENCE` and their types in the
second tier. The five passes, the twins of pass 2 and the ambiguous
cards are those of 2026-12-02 and 2026-12-04. Five things go past that
spec.

No text of a Card is the key of a `Map`. The first version keyed its
maps by the `uid`, by the name joined to each number, by the canonical
string of a twin. The cold review showed that V8 hashes a string of
more than 16 383 characters by its length alone: 2 000 cards with uids
of 17 000 characters, all of one length, took 41 s where 16 000
characters took 0.1 s, and the same held for names, addresses and
twins that differ by a long note. So every text is given a token first,
the rank of the text among those met, and a long text is cut in chunks
of 8 192, each filed under the token of what precedes it (`tokenizer`,
in `keys.ts`). The tokens settle two other things. A key written as a
name, a space and a number is met by another name and another number
("a" with "b mailto:c", "a mailto:b" with "c"); two tokens are not. And
a name is in the keys of its card once, however many numbers the card
has. `pairEntries` of `align.ts` and the tally of `vCardProps` have the
same long keys: one Card of 2 000 notes of 17 000 characters is diffed
in 10 s. That is the committed code of checkpoint 2 and is left for the
user to say; the function is there.

A pass counts the holders of a key and does not list them. The first
version kept two lists of cards per key. 2 000 cards a side that share
500 numbers under their own names are a million keys a side and a pass,
of one card each: 1.5 GB of heap, and out of memory under 3 GB at the
size of the review. A key now holds the one card that has it, or the
first ten of several and their count, which is all a pass and the
candidates of an ambiguous card read: 330 MB for the same sets. The
ambiguous cards are found one pass at a time for the same reason.

`more` is exact up to ten holders a key, an upper bound past that. The
candidates of a card are the cards that hold one of its keys. Counting
them once when the card has several numbers takes each card against
each: 50 000 cards a side that share two numbers are 2.5 thousand
million pairs. The candidates listed are the first ten in the order of
their set, exactly; `more` adds, for a key more than ten cards hold,
those past the tenth as a count, so a card that holds two such keys
counts twice, and it is never more than the cards left on the other
side. The first version stopped reading at ten candidates and counted
the rest of every key: ten cards that share a number and an address
with the card read "ten more" where there were none.

Equal Cards are those of one canonical string. The spec said
`jsonEqual`, which compares each twin with each. The string of
`align.ts` is coarser only where the diff tells no change (the order of
keys, an `@type` the schema implies, an empty map), and one `Map` from
its token pairs the twins of a key in one reading. Against `jsonEqual`
the review saw twins swap inside one key three times in 6 000 runs,
each time for an empty map.

A pass runs once, and the invariant of the tests is read with "equal"
on both sides. When a later pass pairs the rival of a card, the earlier
pass is not run again: the card ends ambiguous with one candidate,
which a weak pair elsewhere is no reason to pair by itself. And an edit
may make a card equal to another card of its set (a note removed from
one of two cards that differed by it): the two copies are then one
text, and which stands for which is not a question.

`display-name.ts` answers no source. The matching asks one thing,
whether the line is a name, so `nameLine` is the line when it is read
from the name, a nickname, an organization or a job title, and
`cardDisplayName` goes on from it.

The tests: one per row of the table of edits; the passes written the
plain way in the test, each card against each, as the oracle of 3 000
pairs of small sets and of 1 000 pairs of sets crowded enough to reach
the cap; the same result from either side; the invariant on every
backup on disk with one edit and another order; four sets made to be
slow, each with its own time limit. 46 of 47 rules fail a test when
taken out; the one left is the token of the `exact` key, which changes
the time and not the result. The cold review, with an oracle of its
own over names from all four sources and hostile texts, found no wrong
pair in 102 000 pairs of sets.

Vitest gives a test 30 s, set once in `vitest.config.ts`. The CI run
of checkpoint 3 failed on a fuzz of the merge that takes 2.4 s here
under coverage and passed the default 5 s on the runner; a dozen tests
are as close. The size tests that have no limit of their own (the
100 000 phones of the alignment) lose a bound of 5 s for one of 30 s,
which a quadratic pairing still passes by minutes.

2026-12-11 Matching: what the review of checkpoint 4 changed
------------------------------------------------------------

Twins are compared without `uid` and `updated`. The text of 2026-12-10
was the whole Card. The store gives every card a `uid` and stamps
`updated` (M6), a file from a phone has neither: no stored twin was
then equal to its copy, the equal-first step never ran for the case it
is there for, and the twins went by input order, each with the note of
the other when the two orders differ. No pair of twins shares a `uid`
(pass 1 had paired it), so it tells nothing; `updated` is what
`diffCards` ignores by default.

The Ids still count in that text. Leaving them out takes a text of a
Card that follows the Titles and the patches naming an Id, for a case
the tools do not make: `convert` numbers the entries of a card by
their place, so two imports of one contact have the same Ids. Twins
under other Ids go by input order, as all did before.

The long keys of the diff are tokens. `pairEntries` of `align.ts` and
the tallies of `vCardProps` in `diff.ts` and `merge.ts` keyed a `Map`
by the canonical string of an entry, left open on 2026-12-10. One line
each: a Card of 3 000 notes and 3 000 `vCardProps` of 17 000
characters is diffed in 0.7 s where it took 45 s, and merged in 0.4 s
where it took 20 s. `diffCardSets` is then linear as its README says.

In the tests, a Card that has no valid edit is left out of the fuzz
(`isEditable` tries the edits) where `anyEdit` drew for it without
end, and the oracle of the matching reads twins without `uid` and
`updated`.

2026-12-11 The `full` and the `sortAs` of a Name go with its components
-----------------------------------------------------------------------

The question left on 2026-12-10 is answered (decision of the user).
When both Cards have the components of a Name and they differ, the
merged Name has the `full` and the `sortAs` of the side kept and no
other, as it has the four describers, and each that differs is a
conflict: a `replace`, a `remove` when only A has it, an `add` when
only B has it. Before, B's `full` was taken in silence beside A's
components when A had none: the contact list and the FN of an export
then showed the name of B over the components of A, a name nobody
wrote. `sortAs` is keyed by the kind of a component, so the surname of
one side sorted by the `sortAs` of the other is the same fault.

`sortAs` is settled as one value, at `/name/sortAs`, where the union
merges it key by key. A conflict at `/name/sortAs/surname` cannot be
taken back with one `set` when the merged Name has no `sortAs`, and
half the keys of each side are no better than half the components. A
`sortAs` with nothing in it is none, as the diff reads it.

Two things stay as they were. The `full` of an Address is a member
like another: two addresses pair by the values of their components,
so when the components differ it is by a separator or a kind, and the
`full` of either says the same place. And when one side alone has
components, what the other says (a describer, a `full`, a `sortAs`) is
taken beside them: an FN-only card and an N-only card of one contact
must give both, and nothing says the two disagree.

No phone export lacks FN, so on real backups both sides have a `full`
and it already was a conflict that `prefer` settled like the
components. The rule changes Cards without a `full`, which are made
by hand or come from another JSContact source.

2026-12-13 What the audit before the release changed in `jscontact`
-------------------------------------------------------------------

Five findings of the audit of 2026-12-11, applied on the decision of
the user; the sixth (`vCardProps: []` in the canonical string) is left.

The record of the Card is one list, `RECORD` of `align.ts`: `version`,
`uid`, `created`, `updated`, `prodId`. It was written three ways: the
merge never asked those five, the twins left out two, and `diffCards`
ignored `/updated` alone. The app gives a card its `uid` on import, so
a stored Card against the same one from a file was never an empty
diff: `remove /uid`. The five are now the default `ignore` and what the
twin text leaves out. `prodId` earns its place: a phone may write
another one after each update of its system. A caller that gives its
own `ignore` replaces the default, as before, and `RECORD` is not
exported: M5 says whether its loss pointers want it.

A digit of a phone number is one of any script (`\p{Nd}`). `phoneKey`
kept the ASCII ones only, so a number in Arabic-Indic digits was no
key, and two cards of one name with two such numbers had the same
`exact` key: a strong pair of two people, where the same numbers in
ASCII are a weak one. A test held `٣ ext` to no key; it was the rule
"no digit, no key" read too narrowly. The digits are kept as written:
`٠٦١٢` and `0612` are two keys, and such a pair goes by `name`.

`nextId(card, collection)` replaces `nextId(map, prefix)`. Reading the
map alone, it gave an Id that only a patch or an `organizationId`
names, which `renameId` refuses as in use and which would bind the new
entry to that patch. It now asks `idsInUse`. Nothing in any `src`
called it, so the signature was free to change before the editor is
its first caller. The check of the prefix and its `RangeError` go with
the parameter; a test holds every prefix of `ID_PREFIXES` to lowercase
letters instead, for the same reason (no Id of digits only).

The tokenizer copies each chunk into its key (`join` in place of a
template). A slice keeps the text it was cut from: 1 000 texts of
200 kB that differ in the last chunk held 200 MB, and 4 MB with the
copy (measured, Node 24). It bit only a group of twins with pictures,
and for the time of that group.

`json.test.ts`, "one changed member anywhere": the property failed
0.66 % of runs (133 of 20 000), when fast-check drew `__proto__` as a
key, which `jsonPointer.set` refuses by design. Such a path is now
left out of the property. The test was wrong, not the code.

2026-12-13 What `jscontact` wrote several times is written once
---------------------------------------------------------------

No behaviour changes: the sources before and after give the same
output, key order included, on 20 000 random pairs of sets of Cards
(`normalizeCard`, `diffCards`, `mergeCards`, `diffCardSets`), and the
same times on sets the size of those plan.md measures.

The readers of the property table are in `schema.ts`: `ObjectTypes`
(written five times), `shapeOf` (five), `isImpliedType` (three),
`isMap` (it was in `normalize.ts`) and `heldNames`, which
`normalizeCard` now asks too. `shapeOf` is the one that matters: the
table of a type inherits `constructor`, and a walk that forgets
`Object.hasOwn` reads a function as a shape.

`canonical` has its module. The matching took it from `align.ts` and
aligns nothing.

Pairing by key is `pairFirst` of `keys.ts`. `pairEntries`, the twins
and the two multisets of `vCardProps` each had a `Map` of lists or of
counts and a tokenizer of their own; `tally` and `take` are gone. It
gives the pairs and what is left on each side in its order, which is
what three of the four read next, and it asks no key when a side is
empty. It takes the items and a function, not their keys: the string
of a Card with its pictures must not outlive its token.

`Keyed` holds its card, so the `exact` pass no longer carries both
sets beside the keys, and groups with `Map.groupBy`.

Left as they were, each looked at:

- `soleCandidate` is not a case of `candidatesOf`. The results are the
  same, the time is not: 50 000 cards a side, one pass, 11 ms against
  27 ms with three keys of their own each, 2 ms against 60 ms when two
  of the three are shared (it stops at the first key several hold).
  And the rule that pairs would read the function whose `more` is an
  upper bound.
- One iterator of members for `diffObject` and `mergeObject`. With the
  functions of `schema.ts` they share a loop and two lines, and they do
  not read alike: the diff takes the implied `@type` off both sides,
  the merge needs A as it is.
- The `Holders` union. Two million keys of one holder each are 102 MB
  as a bare index and 285 MB as `{ listed, count }` (Node 24), and
  that is the hostile set of 2026-12-10: a million keys a side.
- One visitor for the four walks, the merge as a diff applied (the
  diff goes into a list, the merge settles it whole), the patterns of
  `ids.ts`.

2026-12-13 plan.md says what is built, the history stays here
-------------------------------------------------------------

The M4.5 parts of plan.md held the spec of 2026-12-04 and, under each
part, an "As built" block that corrected it: a reader had to take the
second where the two disagreed, and they did on how a conflict is taken
back, which Ids of B change, what a conflict is told as, what the twins
leave out, what `more` counts, a date in a merge, what `ignore` covers
and how the invariant of the fuzz is read. Each is one text now, in the
present tense, and the milestone lists what each checkpoint delivered.
The dates, the measurements and what the reviews found stay in the
entries above; where those say "As built", that text is now part of
"Match, diff, merge". The hand-offs went to the milestones that take
them: to M5 what `ignore` does not cover, to M6 the conflicts in the
import dialog, `updated`, the uids a merge drops and the cost of a
picture in a canonical string. The rule of this log says what it has
meant since M1: the entry of a checkpoint or a review holds several
decisions. Two measurements were in plan.md only: 50 000 equal cards
against 49 995 of them, matched and diffed, 3.0 s; 600 cards a side of
3 000 numbers each, 1.6 s.

2026-12-13 One conflict a Name, ambiguity as groups, the cards of no key
------------------------------------------------------------------------

Four changes to `jscontact` before M5 and M6 read its API (decision of
the user), and two things left for M6.

A Name or an Address whose components differ is one conflict. The rule
of 2026-12-11 settled the components and what describes them piece by
piece: up to seven conflicts for a Name (the components, the four
describers, `full`, `sortAs`), an `add` or a `remove` among them, and
the caller had to take them together or make the name nobody wrote. And
one piece was missed: the merged Name had the components of A with the
`vCardParams` of B, whose `jscomps` indexes the components of B. The
whole object of the side preferred is now kept, `replace /name` or
`replace /addresses/<Id>`: a conflict is a `replace` again, which the
fuzz of the merge asserts, and the other side is one `set`. For an
Address the price is that the `contexts`, `pref` and label of the side
not kept are in the conflict and no longer united; two addresses that
pair have the same values, so the case is a separator, a kind or the
case of a value. `DESCRIBERS`, `NAME_DESCRIBERS` and `isNone` are gone
from `merge.ts`. The diff is not changed: it tells the members.

The ambiguous cards are groups, `{ a: number[]; b: number[] }`, in
place of one record a card with its first ten candidates and `more`.
The cap was there because a list per card is each card against each;
a group lists a card once, so the result is linear with every candidate
in it. `AmbiguousCard`, `MAX_CANDIDATES`, `more`, `candidatesOf` and
`ambiguityOf` are gone, and so is the `Holders` union kept this morning
for its memory: a pass reads one card or "several", a bare index with a
mark. A card is joined to its candidates of the strongest pass that
has some, as it was listed before, so a number two people share does
not join two groups of namesakes. A group has no `by`, and does not
say who is the candidate of whom: the keys are not exported, and the
dialog shows the cards. Measured on the real export (138 cards) against
four second backups made from it: every same-name pair tidied (one
card deleted, the other edited), every such pair merged into one card,
15 % and 40 % of the cards renamed and as many given other numbers. The
groups are of two cards and one or two and two, never more, each card
of A a candidate of each of B; the first case is 31 groups where it
was 93 records. That export cannot chain: no name and no number is on
more than two cards. A company under one switchboard number can, and
is one group. Time and memory are those of before (Node 24, under
`tsx`): 100 000 cards that share a number 0.74 s for 0.79 s, 2 000 a
side over 500 numbers 4.0 s and 590 MB for both.

A card with no key at all pairs with an equal Card, by `exact`. The
entry of 2026-12-04 left it to a `uid`, because the wording of pass 2
made every such card `exact` with every other. An equal Card is
evidence where the absence of keys is none, and without it a card that
is an address or a note alone is added again at each import of the
same file. Those that are not equal are not paired in input order as
twins are. The real export has no such card.

`WEAK_EVIDENCE` lists `name` and `id`: the import dialog and the diff
view would each have written the two names, and a sixth pass would
have been strong for them in silence.

`alignCards` leaves at once a collection B says no Id of: 0.27 s for
0.52 s over 10 074 pairs, the real export 73 times against itself. "No
Id in use", not "no map": a patch or a Title may name an Id no entry
has.

Left for M6, in plan.md: `renameUids`, in the library because the
paths of the patches are its to know, for `relatedTo` as for
`members`; and `findDuplicates` is not built, no screen asking for it.

Of six rules of the new matching taken out one by one, five fail a
test, the oracle of the fuzz each time and a named test for four; the
sixth is the shortcut of the forest, which changes the time of a chain
no test makes.

2026-12-14 `diffCards` waits in the second tier, `prefer` loses `newer`
-----------------------------------------------------------------------

Two changes to `jscontact`, on the decision of the user, both free
while nothing is published.

`diffCards`, `Change` and `DiffOptions` leave the stable contract for
the second tier, until the diff view of M8 has read them. The reason is
the one that keeps the merge and the matching there. `ignore` has two
points handed to M5 (what it covers above a pointer, whether a caller
can add to the default), and its default changed on 2026-12-13, which
is a major release for a published contract. `Change` is what
`MergeResult.conflicts` and `CardPairDiff.changes` are made of, both in
the second tier: a stable type under results that may change promises
nothing. Promoting later breaks no caller, the reverse does. `renameId`,
`removeEntry` and `nextId` have no caller in a `src` either and are
left where they are: not asked.

`prefer: 'newer'` is gone, and `preferred` with it. No milestone of
plan.md calls it. In the app it answers another question than the one
asked: M6 stamps `updated` when it stores a Card, so a backup of
January imported in March is "newer" than an export of February. Of
the three sources only Apple writes REV, so it was `'a'` for every
Android and Google file. And it held the one part of the merge that
read a text as a date, the object of two review findings (2026-11-20,
2026-12-10).
`preferred` only repeated the option once the option is the side. A
caller that passes `'newer'` meets the `RangeError`, as for any value
that is not a side.

2026-12-14 Review of the staged changes: three findings left as they are
------------------------------------------------------------------------

A review of the changes of 2026-12-13 and of this morning found six
points. The inputs are files other tools write (decision of the user):
a case that takes a hand-made Card gets a test or a line of the docs,
not code.

A card of no key whose copy has other Ids is not paired, and is added
again. It is the rule of the twins ("the Ids count", 2026-12-13) where
there is no rest to go by input order with. `convert` numbers the
entries by their place, so it takes a file of another producer or the
entries in another order, for a card the real export has none of; a
text without the Ids would have to follow the Titles and the patches.
A test holds the case, and the README says it.

A localization patch of the side not kept lands in a Name or an Address
kept whole. It is the limit already written for a list ("A patch is not
followed into a value the other side won"), and needs localizations,
which `convert` never writes: named there, no code.

A Name of `components: []` against one with components is a conflict on
the whole Name, where a Name without the member is united. Not changed:
`convert` picks an N that holds a component, so no file of a phone
makes one. An editor that wrote an empty list would meet it.

The `place` of an Anniversary is an Address, and the rule of the split
components already applied to it: `replace /anniversaries/<Id>/place`
is now in plan.md and the README, with a test. One comment of
`merge.ts` and the paragraphs of plan.md and the README that the edits
of 2026-12-13 left over 72 columns are wrapped again.

2026-12-15 M5: five checkpoints, no dependency, what the spec pass settled
--------------------------------------------------------------------------

Before the first line of M5 the spec was read against the code, the
whole of this log and the fixtures, as before M4 and M4.5. Decisions of
the user are said so; the rest is what the pass wrote into plan.md
("JSContact → vCard: profiles", its tests, M5), open to each
checkpoint.

**Method** (user). Five checkpoints by the method of M4, a session
each, a cold review at the end, then a stop for review and commit:
skeleton, `rfc`, `android`, `apple`, freeze. No emitters written in
parallel: all of them file through one context, the two phone profiles
change the same vendor tables and the same docs, and each diff is read
by hand. `rfc` first, though the phone is the goal: its round trip is
near identity, so it shows the fault of a shared emitter that the
losses of a phone profile would hide. The Android file reaches the
phone after checkpoint 3. Side agents are for what depends on nothing:
the review, taking each rule out to see a test fail, Apple's lists of
labels.

**No dependency** (user). npm was searched again on 2026-12-14, some
fifty queries and the tarballs read. Nothing writes vCard 3.0 from
JSContact, and no package names `X-ANDROID-CUSTOM`.

- `@sdxc/jscontact` 2026.12.8 is still the one RFC 9555 converter. It
  writes 4.0 only, always with PROP-ID, JSCOMPS and JSPROP, and reports
  nothing. Its weight fell from about 90 packages to 5 on 2026-12-08,
  which changes nothing above: not taken, as a dependency or as an
  oracle of `rfc`, whose output differs from it on purpose.
- `ical.js` 2.2.1 (no dependency, MPL-2.0, 1.2 MB) would read our files
  with a second parser. It checks the syntax of the writer, which M2
  holds, and says nothing of what a phone accepts: not taken.
- No port of AOSP's importer exists; `ez-vcard` on npm is a bridge to
  Java. The oracle of a phone profile is the phone.
- A number AOSP strips is a test of characters, not
  `libphonenumber-js`, which stays in mind for matching by number
  (`/min`, about 43 kB gzip). The script of a text is the built-in
  `\p{Script_Extensions=...}`. The type of an image is
  `guessImageType`, which `vcard` has.
- `vcard3` 0.0.2 (2020, not usable as a package) holds Apple's label
  lists and is worth reading at checkpoint 4.

**The dialects of the phones stay in `convert`.** The other design was
their inverse in `vcard`, beside `upgradeTo40`: a card in 4.0 semantics
made into the one a phone reads, each inverse rule beside its rule and
its private table. Not taken: a loss is told by a pointer into the
Card, which a stage on the vCard model does not know, and the labels
of Android (`TYPE=X-...`) are read in `convert`, not in the normaliser,
so half of the inverse would not sit beside its rule anyway.

**No `rfc` in 3.0** (user, after asking for it). The hope was that
Android reads the standard forms. It does where it has them, and the
`android` profile already writes those: an extension stands only where
AOSP drops the standard property (`RELATED`, a label in `X-ABLabel`, a
list in `NICKNAME`, any `IMPP` but `sip:`). A standard 3.0 file would
restore the same core and lose the rest. It also has no one form:
`ANNIVERSARY`, `RELATED`, `KIND` and `MEMBER` are no property of RFC
2426, and `LABEL` and `SORT-STRING` are lines of their own there, which
the writer does not add. A file for a reader nobody knows is what
`universal` is for (M9).

**An export of a phone written back loses nothing** (user: "if I
import a file from a freshly exported android device, then export it
as a 3.0 android profile without making any changes, nothing should be
lost"). It is the first rule of the profiles and the exit of
checkpoint 3, held twice: by the round trip of every Android fixture,
and on the phone by the diff of its own second export.

- The import half holds today: the real export (140 cards, taken again
  on 2026-12-15 with relations added) imports with 61 issues, all
  `info` rewrites, no warning, and nothing left in `vCardProps`. It
  uses twelve collections: name, phones, emails, addresses, photos,
  dates, organizations, nicknames, titles, notes, links and relations
  (eleven rows of six types). The cozy samples add IM, phonetic names
  and the "other" and custom dates.
- Four gaps of the table would have lost something and are closed:
  the words of `vCardParams.type` go back to `TYPE` (`CAR`, `ISDN`,
  `MSG`, a `CELL` on an email); a Relation of several kinds is a row
  per kind; the handle of an IM account is decoded from its URI; a
  contact that has no name gets none made of its organization.
- What AOSP does not read of its own export cannot come back and is no
  loss of ours: `X-QQ` and `X-NETMEETING`, the phone types `TLX` and
  `MSG`, "company main", a `;` in the name of a relation (interop.md,
  from the source, not seen on a device).

**Settled with the user.**

- The phonetic names of the phones are read and written
  (`X-PHONETIC-*`), which closes the entry of 2026-12-05. `convert`
  reads the three lines, not the normaliser: both phones write the
  same lines, so there is nothing to lift, and an ALTID set made of
  them would leave an `altid` on every such name and a line no phone
  profile writes back when it is not merged. The script is read off
  the text; two scripts or none of the list stay in `vCardProps`.
- A second `birth`: `apple` writes it as a labelled `X-ABDATE`, the
  phone showing the date; `rfc` as a second `BDAY`, the date kept
  against the cardinality of RFC 6350, there being no RFC conformance
  for its own sake (2026-11-22).
- The severity of a loss: `info` where the target has no place,
  `warning` where it will read another value or a whole card is left
  out, `error` where a value that has a place cannot be written. The
  issues of the writer keep theirs.
- A loss points where the diff tells it, at the highest value lost
  whole. The two points of `ignore` handed to M5 close without a
  change to `diffCards`: nothing above a pointer needs covering once
  the issue names the object, and the default is not wanted, a member
  of the record a profile does not write being a loss like another.

**Written by the pass**, each to be held or changed at its checkpoint:

- Two codes, `not-exported` and `export-altered`. A derived `FN` on a
  phone is the one `info` of the second: 3.0 has no `DERIVED`.
- The issues of the writer name a property by its index. The context
  of an export keeps the pointer of each property, and `exportVCards`
  gives it to them.
- The round trips are told by `diffCards`, not by deep equality as
  plan.md said: the emitters write in the canonical order, and the Ids
  of a second import count other lines.
- A pronunciation is the one ALTID set `rfc` makes itself; plan.md
  said none.
- An Address of `full` and no component is written with `full` as its
  street on a phone, where dropping `full` would drop the address.
- One `NICKNAME` per line in every profile, each Nickname having its
  own parameters.
- A `TEL` is written as held, text or `tel:` URI, where the table said
  `VALUE=uri` for all.
- `android` writes a `VOICE` and any word the import kept; the table
  said "never `VOICE` alone", which AOSP reads as Other either way.
- An `ORG` is followed by its `TITLE` on `android`: AOSP gives a title
  to the first organization that has none (from the source, as
  remembered: unverified).
- A `logo` is not written on `android`, where AOSP would read it as a
  photo. A label a `TYPE` word cannot hold is left out and its
  property written: a comma costs the whole line in the writer.
- A `death`, a place, a `role`, `created`, `language`, the sort keys
  and the collections of RFC 6350 and 9554 no phone reads have no
  place on a phone. A sort key is not a `SORT-STRING` there: AOSP
  reads one as a phonetic name.
- A relation whose key is a URI names a card, not a person: no place
  on a phone. `rfc` tells a URI from a name by its scheme, the Card
  not keeping the `VALUE` of a RELATED.
- The snapshots of the exported files stay out of `fixtures/`, where
  every `.vcf` is an input, and an export that is not committed has
  none.

**Corrected in plan.md, being stale.** The hand-offs of M2 listed
`GEO` and `UID`, which the 3.0 table has written since 2026-11-23. The
table said the pronunciations are dropped on a phone and the M5 bullet
that they are written. "Losses as `info`" forgot the warnings of the
writer. "Verbatim" for `vCardProps` holds for a value the reader could
not type and no other. The sentence of 2026-11-11 that
`jscontactToVCard` refuses a BEGIN, END or VERSION entry was replaced
on 2026-11-23, the writer leaving it out.

2026-12-16 M5 checkpoint 1: the skeleton of the export
------------------------------------------------------

Built as the spec pass of 2026-12-15 had it, nothing added to
`package.json`. What the checkpoint decided on the way, and what it
found.

**Where it lives.** `packages/convert/src/export/`, tests in
`test/export/`. The import half stays flat where it was: the two
halves would share their file names (`names.ts`, `addresses.ts`), and
moving the import half is a diff of its own, not asked for.

**An emitter names the members it answers for.** A profile is a
version and a list of emitters, each the members of the Card that are
its own to write or to report. Once they have run, a member that no
emitter of the profile names is one `not-exported`. The same sweep
says what waits for its emitter, what the profile has no place for and
a vendor property, with no code per cell of the table. The other
design, marking a member as said when a property or an issue names it,
was not taken: an emitter that rightly writes nothing of an empty map
would leave it reported as lost.

**The places of the canonical order** are a fixed list (`PLACES`), and
an emitter says where a property goes: a `vCardProps` entry named TEL
goes with the `X-` properties, not with the phones. Five places are
not in the rule of "Human-readable output rules" and were put there:
KIND, MEMBER and LANGUAGE after CATEGORIES, CREATED before REV, PRODID
after it. The properties of RFC 6350 and RFC 9554 the rule does not
name get theirs with their emitter (checkpoint 2).

**One more runtime export**, `EXPORT_PROFILES`: the list a dialog
offers, and what an option is checked against. The version of a
profile is not exported; whether a caller of `jscontactToVCard` needs
it is for the freeze.

**What the Card holds wrong is said, not written.**

- A `uid` of no scheme is a text, which 4.0 states (`UID;VALUE=text:`):
  the `rfc` file is the standard one, and a text escapes a line break
  where a URI would cost the property.
- Members of a Card that is no group are left out with an `error`. The
  import reads the MEMBER of a group only, so written they would come
  back in `vCardProps`.
- A `language` is checked against the shape the reader types a tag by,
  a `created` or `updated` against the calendar: else an `error`, where
  the writer would have said `property-not-written` or the reader kept
  the line as written.
- A fraction of a second is cut and said, a `warning` as the table has
  it for a value read as another. It will be common: `toISOString`
  writes one. The application should store whole seconds (M6).
- An empty text is no property and is said (`info`): the import reads
  none of an empty `UID:`, and the diff would show the `uid` gone.

**Found by the round trips**, which is what they are for.

- `google/cozy-google-full.vcf` holds `\nArbitrary_String: Another
  custom field`, a name no line can hold. The import keeps it, the
  writer leaves it out and says so, as the rule of `vCardProps` wants.
  So the exit of the checkpoint, "without a `property-not-written`",
  holds for every fixture but that line, which the test lists.
- A property kept in `vCardProps` is read by its handler when the one
  the Card took is not in the file: a second N, the other language of
  an ALTID set. Until an emitter is written, the kept properties of
  its name wait with it, and the test of the pending list holds their
  names. The same happens, with nothing said, to an entry the import
  would read where the Card has no value of its own: a kept `fn` or
  `uid` in a Card edited to have none, a TEL or an `X-AIM` a Card
  written by hand keeps. No import makes such a Card. Handed to
  checkpoint 2, where every handler is in play.
- The writer and the reader do not agree on a property the registry
  does not know. The reader types it only under a stated `VALUE=text`;
  the writer takes text for its default and writes no `VALUE`. So
  `X-FOO;VALUE=text:a\, b` came back as an `unknown` entry. `convert`
  first wrote such a text raw, escaped, under `VALUE=text`. The user
  chose to change the writer instead (same day): a property the
  registry does not know has no default kind, and a typed value says
  its `VALUE` there, a text included. The fuzz of the writer had this
  written down as what the parser gives back; it now holds that the
  text comes back a text. No fixture changes, none holding such a
  line.
- A Card of version "1.0" reads back as "2.0". `version` was to be no
  data; it is reported (`not-exported`) when it is not "2.0".
- A `vCardProps` entry written by hand may hold a list or a structured
  value under a property the reader takes for a text
  (`["x-list", {}, "text", "a", "b"]` of `constraints-valid.json`). The
  line is the same and the entry reads back as one text:
  `export-altered`, an `info`.
- plan.md says the `ignore` of `diffCards` "needs nothing more than it
  has". It held for a value left out. An entry of `vCardProps` that
  reads back otherwise was told as one entry removed, which its
  pointer covers, and one added past the end of the list, which no
  pointer into the Card covers; the phones would meet the same with
  every parameter 3.0 drops from a kept property. The user chose to
  change `diffCards` (same day): of the entries equal ones leave, one
  of each side of the same property is a `replace` at the pointer of
  A's, first with first. The merge still keeps both. Not taken: the
  round-trip test pairing the two itself, which it did for an hour,
  and an issue pointing at `/vCardProps` whole, which hides every
  other entry.

**`groupAllocator` keeps no long name.** The export gives it the groups
of a Card, which are input. It kept every group in a `Set`: 10 000
names of 20 000 characters and one length took 58 s to insert, V8
hashing a long string by its length. It now keeps the names it could
give itself (`item` and up to fifteen digits). The normaliser called it
on every card with the groups of the file, bounded by the 64 MiB of an
input: the same fault, smaller, closed by the same change.

**Found by the cold review**, each verified by a probe. Fixed in the
checkpoint:

- A phone file of a contact of no name grew one `FN:` at each export:
  the profile wrote its empty FN and the one the import had kept. The
  rule of plan.md, "not written a second time", was left to checkpoint
  3 and is built for FN: the context notes the empty property a
  profile wrote, and one kept empty entry of that name stands for it.
  N and ORG take the same two calls.
- A carriage return in a text came back as a line feed, a line break
  in a text kept raw as the two characters `\n` and a lone surrogate
  as U+FFFD, the writer saying nothing of the three. A 2.1 card in
  quoted-printable gives the first two (`=0D=0A`). The context says
  them when it files a property, so every emitter to come has it. Of
  the fixtures only `rfc/versit21-properties.vcf` holds a carriage
  return in a Card (5), none of the phones.
- A keyword or a member over 255 characters was written and cost its
  whole line on the way back, the import reading no such key: left
  out, an `error`, like the members of a Card that is no group.
- A leap second, read back as the second after: said.
- An entry with an `ALTID` was written to a phone, where the table
  says no place: built now, being three lines.
- `dedupe` of the 3.0 writer kept every TYPE word in a `Set`: 4000
  words of 17 kB on one line took 14 s through a phone profile, the
  `type` of `vCardParams` being input. Words over 255 characters are
  no longer compared. Outside the diff, and reachable only since it.
- Tests that held nothing: the `@type` of a Name, a list of one value
  under a property of lists, the pointer of UID. The round trip paired
  an added `vCardProps` entry with any entry of its name an issue
  named, one left out included; it now takes only one that was
  written.

Left as they are, and said in plan.md (M5, "Handed on"):

- An entry of `vCardProps` that is not in the form the import writes
  (a name or a parameter in capitals, a `value` parameter, a type
  `TEXT`, a date in basic form) is written and reads back in that
  form, unsaid. For the fuzz of checkpoint 5.
- `toUpperCase` folds two letters into ASCII, so a hand-written entry
  named `x-ſ` is written `X-S`: the writer checks a name after the
  fold too (`identifier`, `write/engine.ts`). No line is forged, and
  BEGIN is still refused. Not changed.
- The two hand lists of what is written, in `profiles.ts` and in the
  test of the pending list, can disagree without a test failing: an
  emitter added and its name left out keeps the kept property
  waiting, which is reported. Both lists go with the last emitter.

**A text has line feeds only** (user, same day). The export said a
carriage return each time it wrote one, `\n` being the one line break
of a 3.0 or 4.0 text. The phones never give one: Android writes a line
break as `=0A` alone (the Pixel export and the cozy sample both),
Apple as `\n`. The one fixture with `=0D=0A` is
`rfc/versit21-properties.vcf`, the examples of the versit
specification. Left in the Card, each such text raised a warning at
every export and differed from its own re-export. So the normaliser
reads `\r\n` and a lone `\r` of a text, a list or a component as a
line feed, without an issue, the text saying the same; the lift from
2.1 to 4.0 is its job, and 4.0 cannot say the other.

- The parser is not changed: its model holds what the file holds, and
  `versit21-properties.model.json` keeps its five `\r\n`. The
  `.jscontact.json` beside it has five strings changed, four address
  labels and a note, and nothing else.
- The rule runs before a LABEL joins its ADR, so the parameter has the
  line feed too. The test of the written fixtures compared texts and
  parameters "but for CRLF"; it now compares them as they are.
- A text kept raw (`unknown`) is left as it is: its line break is
  written as the two characters `\n` whichever it was, and the export
  says so.
- The export still says a carriage return: one can only come from a
  Card no import made.

**Found by a second review** (same day), ten findings, each verified by
a probe. Fixed, being cheap or met with a real address book:

- The cap of the issues counted a code whatever its severity. A
  thousand Cards with a `created`, which a phone has no place for
  (`not-exported`, an `info`), hid every `error` of that code after
  them. `IssueCollector` now counts each severity of a code apart, and
  the `issues-truncated` warning names the severity. A code of one
  severity, which is every code of the reader, is capped as before.
- A message of the export held the whole name of a `vCardProps` entry,
  which is input of any length: quoted with `excerpt`, as a value is.
- A timestamp under a property that has none by default
  (`X-FOO;VALUE=timestamp:` of a 4.0 file) is `VALUE=date-time` in 3.0
  and reads back as a date and time: said (`export-altered`, an `info`).
- A group held as a list of one (`{"group": ["item1"]}`) is written as
  that group, and `newGroup` did not count it.
- CLAUDE.md said that every rewrite reports an issue; the line feeds of
  the paragraph above are its one exception, and it says so.

Left as they are, a Card written by hand alone giving them:

- A kept empty `FN` that has parameters or a group stands for the one
  the profile wrote, and loses them unsaid.
- The writer drops an empty parameter value, `CHARSET` and `ENCODING`,
  and rewrites a lone surrogate in a parameter, unsaid on export.
- A `uid` with white space before its scheme reads back trimmed.
- The issues of a derived FN point at `/name/full`, which the Card has
  not: it is where the value reads back, so the `ignore` of a round
  trip covers that change and no other. `/name` or the Card whole
  would hide more.

2026-12-16 M5 checkpoint 2: the `rfc` profile
---------------------------------------------

Built on the skeleton of the same day, nothing added to
`package.json`, no other package changed. What the checkpoint decided
on the way, and what its round trips found. plan.md says what is built
("As built: the `rfc` profile").

**An emitter takes, and what it leaves is said.** A `Source` holds one
object while its emitter writes it, as `ParamReader` holds the
parameters of a property on the way in: the emitter takes the members
it answers for, and each one it did not take is a `not-exported` at
its pointer when the property is filed. It is the sweep of the
skeleton, one level down. The other design, a list per type of what
vCard has no place for, was not taken: a member an emitter forgets
would be lost with nothing said, where here it is said to have no
place, which a test then shows.

**The places** handed on by the skeleton: GRAMGENDER and PRONOUNS
after the nicknames, being how to name the contact; LANG and the
calendar properties after IMPP, with the ways to reach it; EXPERTISE,
HOBBY and INTEREST before the notes; SOURCE and ORG-DIRECTORY with the
record of the card; KEY, LOGO and SOUND after the `X-` properties and
before PHOTO, each being a block of base64 when it is a `data:` URI.

**The import was not stable through its own export**, which the round
trips are there to find. Five times the first import decided by
something it then did not keep, so the file written back read
otherwise. Each is closed in the import, the export having nothing to
say of a Card that is right:

- The ALTID of a pronunciation. `rfc` must give an ALTID to a name
  whose pronunciation came from elsewhere (a Card written by hand, the
  `X-PHONETIC-*` lines of checkpoint 3), and the import kept that
  ALTID in `vCardParams`: a Card of none came back with one, at a
  pointer the Card has not. The base of a set that is the base and its
  pronunciation, and nothing else, now keeps no ALTID: the Card says
  the tie by `phonetic`, as a link says the group of a title and its
  organization. One snapshot lost one line
  (`rfc/rfc9555-figures.jscontact.json`, figure 5). A set of three
  keeps its ALTID as before.
- `TZ:Europe/Paris` in a 2.1 or a 3.0 card, where the value is an
  offset: the reader cannot type it, and the import kept the line.
  Written in 4.0 it is a zone like another. It is now read the first
  time, a name of the database having no escape to resolve.
- An X-ABLabel that had a parameter of its own was not read, and jCard
  refuses two names (`GROUP`, `__proto__`), which are dropped with a
  warning: the label then had none in the Card, and was read the
  second time. It is read by the parameters the Card keeps. The same
  for a second RELATED to one value, which is kept as it is when it
  says more than a kind (`ParamReader.kept`).
- A property that says it is derived is not read and not kept, but it
  counted in its group: a group of a TEL and a derived NOTE kept its
  name, and the file had a TEL alone. It counts in no group.

**Found by the round trips, closed in the export.**

- A label goes in a group, and the import gives the label of a group
  to all the group holds. An entry that kept a group with something
  that has not that label (an EMAIL of none, an ORG, a kept property)
  takes a group of its own for its label, and the group it kept is
  said to be lost. Keeping the group and losing the label was not
  taken: the label is what the phone shows.
- A group written with one property left, or with an organization and
  its titles alone, is not kept by the import: said for each object
  that kept it. Counted after every emitter has run, a kept line the
  writer refuses not counting.
- A title joins the group of its organization. When that group holds
  more, the title reads back with the group: said at the title. A
  title that kept a group of its own stays in it instead: moved, it
  left a TEL alone with a label the import then read. The import links
  such a title again as it links those of a phone; where it does not
  (another title is linked by a group, two organizations), the link is
  said to be lost.
- A SORT-AS the import could not read, for a key of a component that
  had no name, would be read once that component is not written: left
  out and said.
- One NICKNAME line of two names makes two Nicknames, each with the
  ALTID of the line. Written one per line they were a set of two, and
  the second was read as the first said again: the second loses the
  ALTID.
- An Address made of a `TZ` line kept the parameters of that line, and
  is written as an ADR, which reads four of them and takes a fifth
  (`PHONETIC`) for the sign of a pronunciation: those are left out.
- `PHOTO;GIF;MIME:<<...>` of the versit examples is no base64 and was
  kept raw. In 4.0 any text under PHOTO is a URI: the line came back
  as a photo. Such a text is written under `VALUE=text` and stays
  kept.
- A `TYPE=x-...` word an entry kept, with no label, is read as its
  label (Android's form): said. `constraints-valid.json` has one.

**The round-trip helper pairs what `diffCards` cannot.** An entry that
pairs with nothing is one removed and one added, and the added one is
at no pointer of the Card. plan.md had the loss issue point at the
entry "when the loss changes what pairs it"; that hides the removal
and not the addition. First tried: two identities of `align.ts`, the
components of an Address whatever their order and a date without the
calendar it was entered in. Taken back the same hour: a pronoun of one
space has no identity at all, so the case is wider than two rows of
the table, and `jscontact` is not where a test of `convert` is fixed.
The helper now reads the two entries itself: an added entry stands for
a removed one of the same map when they differ under the pointers of
the export and nowhere else. The rule of plan.md holds as written, and
the phones will need the same (a later `birth` written as a labelled
date on Apple).

**Decided beside the table of plan.md.**

- A second ANNIVERSARY and a second DEATHDATE are said as a second
  BDAY is: the cardinality of RFC 6350 is the same, and Android holds
  several weddings.
- `SORT-AS` is one quoted value. Given as a list, the writer leaves an
  empty value out and the key of a unit becomes that of the
  organization.
- The street of RFC 6350 is the details joined by a space, never by
  the separators of the Card: the import reads the street beside its
  details when it has a word they have not.
- The order of the components and a Title of no `kind` are said, as
  `export-altered`, because `diffCards` tells them as changes. Both
  say the same contact. Open with the user: whether the diff should
  read a list of no stated order as a set, and an absent kind as its
  default.
- A link or a key of a kind vCard has no property for is written and
  its kind said; a calendar, a directory or a media entry of such a
  kind is left out, the kind being what tells its property.

**The entries the import would read**, handed on by the skeleton. Two
cases are closed: a text kept raw that the version would type
(`VALUE=text`, above), and an entry of a property the Card holds one
value of, in a Card that has none of its own, which is asked of the
import itself (the entry alone, converted). A kept TEL in a Card
written by hand is still read with nothing said: telling it takes the
whole file read again, and no import makes such a Card. For the fuzz
of checkpoint 5.

**The fuzz** is the import's, 2000 runs in the suite under a fixed
seed. Run without one at 40 000 it found the second RELATED and the
title above, and after the review two more (below); six such runs,
240 000 files, then found nothing. The seed stays until the fuzz of
the export is frozen (checkpoint 5): before the last two fixes one
file in some 26 000 failed, which is one run of the suite in thirteen.

**Two shapes the fuzz leaves out**, each a file no phone writes. An
X-ABLabel that says it is derived: the normaliser counts it in its
group, where two labels are none, and it is in no file written back.
A BEGIN or an END in a group: the import keeps it, the writer leaves
it out with an error, and what its group held is then tied, or
labelled, otherwise. The first would be closed in the normaliser,
which knows nothing of `DERIVED`; not done.

**Measured.** Every fixture through `rfc` (31 files, the real export
of 140 cards among them) says nine things: five second BDAY and two
second DEATHDATE in the lists of examples, one line the writer
refuses, one text kept raw. A card of 10 000 entries of each shape
exports in 40 to 180 ms, and 2000 entries of 20 000 characters each (a
group, an ALTID, a word of TYPE, the name of a kept property) in under
a second, no `Map` being keyed by one.

**Found by the cold review** (two agents, 2026-12-17: one on the
emitters against the spec, one on hostile input, cost and the tests).
Cost and safety held: nothing quadratic up to 20 000 entries, no throw
on 360 000 random valid Cards through the three profiles, no `Map`
keyed by a long text, no message over 335 characters. Each finding
below was verified by a probe. Fixed, an import being able to make the
Card:

- A kept member of an ALTID set of CATEGORIES or of MEMBER. The Card
  holds their values as one set and no parameter of theirs, so the base
  lost its ALTID and the member kept beside it was read alone, as
  keywords of the Card. The line of the Card takes the ALTID back and
  is the base again; without such a line the entry is said to read
  back as a value.
- A second RELATED the import kept for the tie of its group, where the
  tie was to a value of the Card (`item1.FN`), which keeps no group:
  written back it ties nothing and is read with the first. Said, of the
  entry and of the relation that takes its kinds.
- A kept `LABEL`, `CC`, `GEO` or `TZ` of several values was left out of
  an ADR as one the ADR would read. It reads a parameter of one value:
  `LABEL=12 Main St, Springfield`, the comma not quoted, is two, and is
  written back.
- A `uid` with a scheme and a line break was written as a URI, which
  the writer refuses: the card had no UID. A URI is one by the rule of
  the phone numbers, a scheme and no space; any other is a text.
- A line the writer refuses left its X-ABLabel in the file, alone in
  its group. The writer is asked of a labelled line before its label
  is filed.
- A derived FN that holds a carriage return raised the warning of a
  text that reads back otherwise, at `/name/full`, which the Card has
  not: a derived property is not read back at all.
- Four things said that were not so: the label `_$!<>!$_`, which holds
  no word and is read as it is; the year 1604 beside a kept
  `X-APPLE-OMIT-YEAR` that names another year; a `TYPE=x-...` word in a
  group that has an X-ABLabel, where it stays a word; a kept N beside
  an N that says `DERIVED=false`.
- A unit of no name was told at its name; the diff tells it at the
  list. A pronunciation that nothing says the system of is an `error`,
  being a value that has a place and cannot be written.

Fixed in the tests: the order of the places was compared with itself
and is now written out; the fuzz has its seed; rules that no test
held have one (the nine digits of an INDEX and that it is of a
directory, an empty sort key, the key of an organization of no name, a
kept FN beside a derived one, the label of a SOCIALPROFILE, a group
left with an entry and its own label).

Left as they are, each with the input that shows it in the reports of
the review. A file no phone writes gives the first four; a Card
written by hand the rest. For the fuzz of checkpoint 5.

- An Address made of a GEO or a TZ is written as an ADR, and three
  rules go by that name: an `X-ABADR` of its group now gives it a
  country, and an ALTID it kept may join the set of a kept ADR.
- The normaliser drops a label that says the service of an IMPP for
  the whole group, compares with the first value of a SERVICE-TYPE of
  two, and the import reads no label whose copies weigh over 100 000
  characters: the export knows the first case for one entry only.
- A kept N or KIND stands after the one of the Card, where it stood
  first in the file: `SORT-STRING` and `X-ABShowAs` then go by the
  other line. And a derived KIND, counted by the normaliser like the
  derived label of the fuzz.
- A date typed under `VALUE` and a calendar that is not Gregorian is
  written without its VALUE and reads back untyped.
- A `vCardParams` key the import reads (`pref`, `type: "home"`,
  `mediatype`, `phonetic` on a name) is written back and read as a
  member; only the ADR has a guard. A kept TEL or NOTE is read. A
  carriage return in a member written as a parameter. A surname that
  is also a secondary surname, with sort keys and a pronunciation,
  loses more than the warning says. A title in the kept group of an
  organization it does not name is linked to it. A line an emitter
  writes that the writer refuses takes no title with it.
- The round-trip helper takes an issue at the pointer of an entry for
  leave to change anything in it (a Title of no kind, a second BDAY),
  pairs an added entry with the first removed one that fits, and
  cannot tell a thing said that is not so. An issue that names the
  member which will appear would close the first; it names no value
  the Card has, which the helper refuses today.

One more for the user: a Card with nothing to name it gets
`FN;DERIVED=TRUE:(no name)`, the placeholder of a contact list, in the
standard file.

2026-12-17 Three things the `rfc` profile said or wrote, settled
----------------------------------------------------------------

Put to the user at the end of checkpoint 2 of M5, and taken, all
three ("Do the 3 improvements"). Built the same day.

**The diff reads what RFC 9553 says is the same as the same.** Two
things the export said only because `diffCards` told them:

- The components of a Name or of an Address that states no order
  (`isOrdered` absent or false) are a set. A file gives them back in
  the order of N or of ADR, and RFC 9553 2.2.1.2 gives the order of
  such a list no meaning. Their canonical strings are sorted, so the
  merge and the matching read them so too; the diff puts the
  components of B where the equal ones of A stand before it reads the
  two by position, so one that differs is told at A's index and the
  others not at all. A Name that states an order, on either side, is
  read by position as before, and so is every other list (the units
  of an organization go from the widest to the narrowest). The
  identity of an Address is the values of its components in any order
  unless it states one: the change taken back on 2026-12-16, which now
  follows from the reading and is no patch for a test.
- A Title that leaves its `kind` to the default is one of kind
  `title`. The schema has a table of defaults for it, of one row; the
  diff and the canonical string read a property that is absent as its
  default. The merge does not: a `kind` B states is taken as B states
  it.

`convert` then says neither: the order of the components is said only
of an object that states one, and a Title of no kind is a TITLE.

**A Card nothing names has an empty derived FN.** `rfc` derived its FN
by `cardDisplayName`, which ends on "(no name)": the placeholder of a
contact list, in a standard file, where another reader takes it for
the name. `displayLine` (`jscontact`, second tier) is that line
without the placeholder, and `rfc` writes `FN;DERIVED=TRUE:` for a
Card that has none. 4.0 wants an FN, and an empty one is one. The
empty FN a phone file gave is still written beside it: a derived one
is not read, and stands for no other.

**N and ADR in the components of RFC 6350 where a Card needs no
more.** The table had N in seven components and ADR in eighteen, the
street said twice: every address of a phone came out as
`ADR:;;1 Main St;Town;ST;12345;USA;;;;;1 Main St;;;;;;`. An Address
whose components are of the kinds RFC 6350 has (the street being its
`name`, the extended address its `apartment`, as the import reads
them) is written in seven, which is the line the phone wrote; one
component of a kind RFC 9554 added and it takes the eighteen, as
before. N has five, and seven with a secondary surname or a
generation. A pronunciation has the components of its base. Both
read back the same: the normaliser pads the two to the counts of RFC
9554. The import then says no `component-dropped` of such a file.

Checked the same way as the checkpoint: the fixtures and the
hand-written Cards come back through `rfc`, and four runs of the fuzz
of 40 000 without a seed found one file, of a kind already listed
(2026-12-16, "Left as they are": an Address made of a TZ that kept the
ALTID of a kept ADR).

2026-12-17 Review of the staged `rfc` checkpoint: what was fixed, what was left
------------------------------------------------------------------------------

A code review of the staged change gave ten findings. Seven were
fixed, by the rule that an input is mostly the file of another tool
and that a Card edited by hand into a rare shape is not worth much
code.

**Fixed.**

- `mergeCards` read the components of a Name or of an Address as a set
  when one side only stated no order, and could return the components
  of one side under the `isOrdered` of the other, with no conflict.
  It now reads them as the diff does: a set when neither side states
  an order, by position otherwise. The same change drops the second
  comparison the merge made of them, which took every holder for a
  Name and so told a conflict for an `@type` an Address component
  implies.
- A pronunciation takes a new ALTID, never the one its object kept. A
  base keeps its ALTID only when its set was more than the pair (a
  second language, a pronunciation that did not read), and what is
  left of that set in `vCardProps` made three lines of the two: the
  import then read no pronunciation, in silence. The kept `altid`
  gives way and that is said. This takes back "the set takes the
  `altid` the object kept" of checkpoint 2.
- The X-ABLabel of a group is taken by the first labelled line of it
  that the writer accepts. A refused first line took it, and the
  others of the group came back without their label.
- The street and the extended address an ADR of eighteen components
  says again are joined in the order of the Card when it states one:
  "Hauptstrasse 5", where the order of the property gave
  "5 Hauptstrasse" to every reader of seven components.
- Two comments over two lines, and a row of the profile table one
  column short.

**Left as they are**, each a Card no import makes:

- A title that names one of two organizations which kept the same
  group: the import links none in a group of two ORG, and the lost
  `organizationId` is not said.
- Two dates of one kind that both have a place, the first with a date
  no calendar has: the place of the second is left out as that "of a
  second BDAY", where it is now the only one.
- An anniversary whose Timestamp is a leap second: said to read back
  as the second after, it reads back as a date without a time.


2026-12-17 M5 checkpoint 3: the `android` profile
-------------------------------------------------

Built on the `rfc` profile of the day before, nothing added to
`package.json`. `vcard` exports five more of its tables, and the
import of `convert` changed in two places. What the checkpoint decided
on the way; plan.md says what is built ("As built: the `android`
profile").

**The promise holds on the fixtures.** The four committed exports of
Android and the real one (140 cards) are imported, written through
`android` and imported again: the same Cards, one for one, and the
same file when written a second time. Two things are said in all: one
`X-QQ` account, which AOSP writes and does not read, and one email of
the real export whose custom label is "other" (below). The file is
standard 3.0 where AOSP reads it; the rows of `X-ANDROID-CUSTOM` and
the `X-AIM` family are the only extensions, as planned.

**A Card left out whole is no vCard** (handed on by the skeleton).
`jscontactToVCard` returns `ConvertResult<VCard | undefined>`: no
vCard for a group through `android`, and a `warning` at the path `""`,
the pointer of the Card itself. Not taken: a vCard of no property,
which a caller would write as an empty contact with nothing to stop
it, and a flag beside a vCard, which says the same in two places.
`exportVCards` writes one vCard less, and gives the issues of the
writer the index of the Card of the caller, the writer counting the
vCards it was given.

**An empty FN or N is no name, to the import** (handed on by the
skeleton: "the empty `FN:` a phone profile gives a Card that kept
none"). The table has `android` write both lines for every contact,
empty for one of no name; AOSP's own 2.1 export writes neither. The
import kept an empty `FN:` and `N:;;;;` in `vCardProps`, so such a
contact came back with two entries more than it had: the promise
failed on the first contact without a name. An `FN` or an `N` that
holds nothing and says nothing more (no parameter, no group) is now
read as no name and not kept, with an `info` (`empty-name-dropped`, a
new code: the fuzz holds that a line taken out changes the Card or the
issues). `ctx.wroteEmpty` and `ctx.tookEmpty`, which kept the file
stable and not the Card, are gone. Not taken: writing no N and no FN
for such a contact, against RFC 2426 and the table. The `ORG:` of the
same hand-off needed nothing: the profile writes no empty ORG.

**The phonetic lines are read by `convert`**, as settled on
2026-12-15. Each of the three names has a handler, the three decide
together the first time one is met (`readPhoneticNames`), and the
pronunciations join the components once every property is read, the
N being free to come after them. Two snapshots changed, the full
exports of Android and of Apple: three `vCardProps` entries less
each, three `phonetic` and a `phoneticScript` of `Latn` more. A line
that is not read is said (`not-converted`), a handler having declined
it.

**Decided beside the table of plan.md**, each a cell or a rule the
checkpoint changed or filled in:

- A kept `other` is `OTHER` on a TEL, where the table said no type:
  AOSP knows the word for a phone, and the file gives it back. On an
  EMAIL it is left out and said, as the table had it.
- A feature AOSP has no type for (`text`, `video`, `textphone`,
  `main-number`) is written as its word and said: the phone shows a
  custom label of that text, and the file gives the feature back.
  `MAIN` for a main number, the word Apple writes, not `MAIN-NUMBER`.
- A label beside a type AOSP knows is written and said to be hidden by
  the type on the phone. Not taken: leaving the type out to show the
  label, which loses in the file what the phone would have shown.
- The label of an IM account is written as AOSP writes it, though it
  reads none.
- The rank of a preference that is not the first is said at `pref`,
  not left to the writer, which says it of the whole line.
- A parameter AOSP does not read is not written, and said: the
  contexts and the rank of a link, of a nickname, of an organization,
  of a photo. First written, 3.0 having them and the file giving them
  back; taken back after the review, a loss report that names the
  label of a link and not its type being no report. The words an entry
  kept are written back as they came.
- The titles: no empty `ORG:` is written before a title of no
  organization, and the import does not read the order of the lines.
  So a Card of two organizations, each with its title, restores the
  phone and reads back with two titles of none, which is said.
- A relation of kinds Android has no type for is one custom row
  labelled with the label or the kinds; beside a typed row such a kind
  has no place, a second labelled row being kept apart by the import.
- A semicolon is written as a space in every column of a row, not in
  the name of a relation alone.
- A kept `FN`, `N` or `SORT-STRING` is not written to a phone: AOSP
  takes the last `FN` and the last `N` for the name, and a sort key
  for a pronunciation (from the source, as remembered: unverified).
- A loss that changes what pairs an entry is said at the entry, as
  the rule of the pointers has it: a `tel:` URI written as its number,
  a point in time written as its day, the details of an address
  joined. Found by running the lists of examples through the profile:
  each was said at the member, and the diff told an entry removed.
- The tables of the normaliser are exported as they were, as maps, and
  read backwards; only the event types became named constants
  (`ANDROID_EVENT_TYPES`), two rows of the old map sharing a target.

**Found by the cold review** (one agent on the emitters against the
spec, with probes; a second took each rule out to see a test fail).
Cost and safety held: linear up to 40 000 entries a collection, no
throw on some 150 odd Cards, no `Map` keyed by a text of the input.
Fixed:

- An organization of no title written before one a title names: AOSP
  gave the title to the first. Those a title names go first.
- A link, a nickname and an organization were written with contexts
  and a rank AOSP reads none of, with nothing said (above).
- An extended address, which AOSP joins to the street, is said.
- A surname beside a secondary surname, with a pronunciation: N has
  two values where the import reads the line of one. Counted in the N
  written, and said. A kept `X-PHONETIC` line beside the one the name
  says made two, of which the import read neither: not written.
- A kept `RELATED`, the second relation to one name, went to the
  phone as a line it does not read, with nothing said: said (below,
  open).
- The numbers of the device-run file had spaces, which the phone
  formats its own way: every one would have come back as a change.
- A label made of the kinds of a relation was said at the pointer of
  a label the Card has not.

The second agent ran 303 mutations of the rules of the checkpoint on
a copy of the tree: 51 left every test green, 6 of them changing no
output. The 45 others each have a test now: the words AOSP knows a
type by (two of thirteen were held), the scripts of a pronunciation
(seven of twelve were not), the titles of one organization after the
first, which a mutant dropped with nothing said, the media type of a
photo, and a dozen conditions on a case or an empty text.

Left as they are, each with its input in the report of the review:

- A fax beside a custom label is shown as the label, the fax lost;
  a label that ends on a space reads back without it.
- A photo whose `data:` URI is no base64, or says no type, reads back
  as another URI; one of bad base64 is said to be no `data:` URI.
- A kept entry the import reads once the Card's own is not written (a
  second RELATED to a card, whose relation has no place).
- `handleOf` decodes a URI as `accountKey` of the normaliser does.

**The device run.** The contacts are a fixture
(`fixtures/jscontact/device-run.json`), one Card per row of the
checklist, and the file `android` makes of them is a snapshot: what
goes to the phone is what was reviewed. `scripts/device-run.ts` writes
it, writes a file of any number of plain contacts for the row of a
large file, and prints the diff of a file and of what the phone
exported of it. The photo is a PNG made for the fixture, there being
no JPEG encoder at hand: AOSP stores the bytes whatever their format.
What the profile relies on and no device has shown is listed in
interop.md ("Android: what the `android` profile relies on").

**Open with the user.**

- Two relations to one name, one of them custom (a spouse who is also
  "Emergency"). The Card holds one Relation a name: the second row is
  kept as its line in `vCardProps`, written back as a RELATED no phone
  reads, and said. Closing it takes the import reading a labelled
  second row as the label of the first, and the export writing a
  custom row beside the typed ones: a Relation would be its kinds and
  one label, each a row. Rare, and the one case found where an export
  of Android does not restore the phone.

- `EMAIL;X-other` of the real export (settled on 2026-12-18, below).
  By the decision of 2026-12-04
  the normaliser reads `X-OTHER` on any property as the type Other,
  and the profile writes an email of that type without a type, which
  AOSP shows as Other: the custom label "other" becomes the built-in
  Other, and the Card loses a word (`vCardParams.type`), said by an
  `info`. The other way is to read `X-OTHER` as the type on an ADR
  alone, where Android writes it for its own type: the email would
  keep a label "other", in its case, and come back as it was.
- A contact of several organizations with titles: closing it in the
  Card takes the import reading a TITLE as that of the ORG before it,
  which changes what every file of several organizations imports as.
- Two values of one component (two given names from a 4.0 file) show
  on the phone with a comma. Joining them by a space shows better and
  reads back as one value.

2026-12-18 X-OTHER is Android's Other type on an address alone
--------------------------------------------------------------

Decision of the user, on the first point left open by checkpoint 3 of
M5. Since 2026-12-04 the normaliser read `X-OTHER` on any property as
the type Other. Android writes the word for its own type on an ADR
only: an email of type Other has no type in its file, a phone of type
Other has `VOICE`. On those `X-other` is a label the phone holds, and
the real export has one on an email: it came in as a word of
`vCardParams.type`, went out as an email of no type, and the Card lost
the word, which the profile had to say of an export it had not
changed.

The rule of the normaliser now runs on ADR lines alone. Elsewhere the
word is a label like another, read with its case (`label: "other"`),
and written back as `TYPE=X-other`. The real export comes back through
`android` with nothing said but its one `X-QQ` account, and the test
of the round trips allows nothing else. This narrows the entry of
2026-12-04 and does not undo it: `ADR;X-OTHER` and Apple's
`_$!<Other>!$_` are still one type, two Cards no more.

Unchanged: a kept `other`, which now comes from Apple's label or from
an address, is `X-OTHER` on an ADR and `OTHER` on a TEL, and is left
out of an EMAIL with an `info`, AOSP showing Other for an email of no
type. The label "Other" of an address still reads back as the type,
which the export says. Changed with it: one test of the normaliser,
one of the labels, the snapshot of the real export by one entry.

2026-12-18 Two contacts more in the device run
----------------------------------------------

Asked by the user, for the last point left open by checkpoint 3 of M5
(two values of one name component show on the phone with a comma).
The file of the device run gets one contact of two given names, which
`android` writes as `Check,Second-Given`, and one with a comma typed
in its surname and in its suffix, written escaped. The first shows
what AOSP makes of a list in a component; the second, read back from
the export of the phone, shows whether a comma the user typed comes
back as one value or as two. The rule of the profile waits for both:
a list stays a list until the phone says otherwise.

2026-12-18 Review of the staged `android` checkpoint: what was fixed, what was left
----------------------------------------------------------------------------------

A code review of the staged change gave six findings. Two were fixed,
by the rule of the review of 2026-12-17: an input is mostly the file
of another tool, and a rare shape is not worth much code. No row of
AOSP below is confirmed on a device; device run #1 is still due.

**Fixed.**

- A label is said to be lost on the phone beside any word AOSP shows
  in its place, not only a type it knows: with no such type AOSP
  takes the first word it does not know as the custom label, and the
  profile writes a feature or a context before the label
  (`TEL;TYPE=TEXT;TYPE=X-Mom`, `ADR;TYPE=BILLING;TYPE=X-Barn`). The
  order of the words is unchanged.
- An IM account that names no service is written as the property AOSP
  reads for the scheme of its address, the first of the seven that
  has it: `IMPP:xmpp:…`, which is what a file with no `SERVICE-TYPE`
  holds, was left out as "a service Android has no property for". It
  reads back with the service of the property (`Jabber`), said at the
  entry. An account that names a service the table has not is still
  left out, whatever its scheme: Apple writes a Facebook account
  under `xmpp:`.

**Left as it is, by design.**

- A preferred number of no type is `TEL;TYPE=PREF`, which AOSP reads
  as its type Main. It is the form AOSP writes a Main number in, so a
  number of the phone comes back as it was; `VOICE` beside it would
  make every one of them Other. A row of interop.md now says so.

**Left as they are**, each a Card no import makes, or a file no tool
writes:

- A title of no name before another of the same organization, which
  leaves its place after the `ORG` to the title of another; and a
  second title of an organization, which AOSP would give to the next
  organization that has none. A warning for the second would stand on
  a rule interop.md marks unverified.
- A `BDAY` kept in `vCardProps` beside a birth of the Card (two `BDAY`
  in one card, the second no date): it is written after the Card's
  own, and AOSP keeps the last.
- A `sip:` address whose scheme is in capitals, written as held: AOSP
  matches the scheme in small letters (from memory of its source).
- The contexts `billing` and `delivery` of an address, shown as a
  custom label with nothing said where a feature of a phone has a
  warning: the phone shows the word, and nothing is lost.

2026-12-19 Device run #1: what the phone made of the `android` export
---------------------------------------------------------------------

Run by the user on a Pixel 7a, LineageOS 24, with three files written
by `scripts/device-run.ts` through `android`: the 15 checks, 1200 plain
contacts, and the real export of 140 contacts. Each was imported alone
and exported again by the phone. The results, row by row, are in
interop.md ("Device run #1"); the rows of interop.md it contradicts are
corrected there. No code is changed by this entry.

**What it shows.** Everything the profile wrote reached the phone: the
1200 came back the same, the real export the same but for its photos,
and what differs in the checks is what the phone itself writes, seen
with the phone in hand. The AOSP source was read again for each
(`com.android.vcard` and `PhotoProcessor` of the contacts provider, in
the LineageOS repositories).

- The order of the words of a `TYPE` says nothing to AOSP, which holds
  them in a `HashSet`: `WORK;CELL` is Work and `WORK;PAGER` is Pager.
  The profile writes the context first, relying on an order AOSP does
  not have, and says neither loss.
- AOSP writes the company and the department as `ORG:a\;b`, the
  separator escaped. The import reads one name "a;b", and a second
  export would give the phone a company of that name and no
  department: the one shape found by the run that breaks the promise
  of the profile. The real export has no department.
- Of two birthdays the phone shows both and writes one, the
  `contact_event` row the profile makes of the second, not the `BDAY`.
- A custom label with a space, an accent or an emoji shows on the
  phone and is left out of its export. Nothing to do in the profile:
  it is a loss of the backup the phone makes, which the app could say.
- Every photo comes back as other bytes: the provider compresses again
  whatever it is given. `diffCards` pairs a photo by its URI, so after
  a trip through the phone every contact with a photo reads as changed
  (a `remove` and an `add`).
- Two given names written `a,b` show with the comma and come back as
  one value; a comma typed in a field comes back in it.

**Open with the user**, for checkpoint 4 (none is decided):

- Reading `\;` in the `ORG` of an Android 2.1 export as the separator,
  with an issue. The cost is a company whose name holds a `;`, which
  Android's own file does not tell apart either.
- A warning where AOSP shows one of two words of a phone (`WORK;CELL`,
  `WORK;PAGER`), the words kept as Android writes them.
- Which of two birthdays goes to the `BDAY`, the phone's export
  keeping the other.
- Two values of one name component: a list still, or joined by a
  space (open since checkpoint 3; the phone has now shown the comma).
- Photos in a diff: pairing the photos of two Cards left unpaired, so
  that the change is one `replace`, and an option of `DiffOptions`
  that says whether two URIs are one picture, which the app answers by
  decoding both in the browser. Proposed on the day, not agreed.

2026-12-19 M5 checkpoint 3.5: what device run #1 changed
--------------------------------------------------------

Asked by the user, so that checkpoint 4 is Apple alone: the four first
points the run left open are closed as recommended, the fifth is
written in plan.md for later, and the export the phone made of the
checks becomes a fixture. The phone ran LineageOS 24, not 23 as the
entry of the run first said.

- **An escaped `;` in the `ORG` of a 2.1 card is the separator.** AOSP
  joins the company and the department and escapes the whole
  (`appendOrganizations`), so that its own file reads back as one
  company, on Android too. The normaliser splits at the first `;` of a
  2.1 `ORG` of one component, an `info` (`android-org-separator`). A
  text must stand on each side and no space beside the `;`, AOSP
  trimming both. A quoted-printable line needs nothing: its `;` is
  `=3B`, and decodes to a separator. Not in 3.0 or 4.0, where `\;` is
  what the RFC says, and what this project writes. The cost: a company
  named `a;b` with no department reads as two, in any 2.1 file, no
  mark telling Android's from another.
- **Of two types of a phone, the export says which one AOSP does not
  show.** The words stay as Android writes them (`WORK;CELL`), so that
  the file reads back. `readOrder` gives the order AOSP reads them in:
  that of a Java `HashSet` of 16 places, by the hash of each word as
  the 3.0 writer writes it. The first type read that is not `VOICE` or
  `OTHER` is shown; any other is a `warning` where the Card says it.
  This reverses a rule of checkpoint 3, that a context beside a
  feature is said of no Card, the file being the one the phone wrote:
  the loss is the phone's, and is said as an `X-QQ` account is. The
  label rule reads the same order, and what AOSP reads past for each
  property (`PREF`; `FAX` on a phone; `DOM`, `INTL`, `PARCEL` on an
  address). Not taken: one word alone, which is another type to the
  import; a row of MIME type `phone_v2` with the type number, which
  AOSP would insert as it is and no device has shown.
- **The last birth is the `BDAY`.** AOSP holds its rows before a
  `BDAY` and writes back the first birthday it holds: with the first
  birth as a row, the export of the phone keeps the first birth of the
  Card, where it kept the second. The lines stay in the order of the
  Card.
- **The values of one name component are written as one, a space
  between them.** AOSP shows a list with its comma and gives it back
  as one text, so the list is lost either way and the space reads as
  a name does. A `warning` at the components. In `phoneName`, so for
  `apple` too until a device says otherwise. With one value a
  component, an `X-PHONETIC` line is always that of one value: the
  branch that kept it in `vCardProps` for several is gone.
- **The fixture** `android/pixel7a-lineageos24-device-run.vcf`: made-up
  contacts, as the phone writes them. Its exported snapshot is to be
  reviewed by the user with the checkpoint.
- **Photos in a diff** are in plan.md, M8: the comparison is the
  app's, by the decoder of the browser, through a function
  `DiffOptions` takes. Agreed by the user the same day, against a
  decoder in the library (`jpeg-js`, and one more for PNG), which the
  rule of no dependency would pay for a caller outside a browser
  alone. Nothing is built.

The file of the device run changes by three lines (the given names,
the two birthdays). No device has read the new file: the order of two
birthdays rests on one observation and on the source of an old branch.
So a device run #2 was agreed, and the file gained what run #1 did not
cover: three contacts (a number that is `TYPE=PREF` alone, an extended
address, a contact of no name) and three lines in those it had (a
phone of `TYPE=OTHER`, one of `HOME;CELL` and an email of
`HOME;WORK`, two orders the hash says and no device has shown). What
to look at is in interop.md, "Device run #2".

**Device run #2**, by the user on 2026-12-20: everything showed as
expected, and the diff holds nothing run #1 did not explain. The
phone writes back the first birth of the Card; `HOME;CELL` is Mobile
and an email of `HOME;WORK` is Home, as the order of the hash said;
`TYPE=PREF` alone is Main; a contact of no name is one, written by
the phone with no `N` and no `FN`; an extended address shows after
the street, on its line. Nothing changes in the code. The export the
phone made of this file replaces the one of run #1 as the fixture
`android/pixel7a-lineageos24-device-run.vcf`: it holds what the first
held and the contact of no name, for which the test of the fixtures
no longer asks a name line of every card.

**Cold review.** Six findings, fixed where a few lines did it:

- The label rule read `FAX` as passed over on every property, and
  `DOM` as a word shown: now what AOSP reads past for each. A word the
  entry kept that says the label again, in another case, was said to
  hide it.
- The table of `readOrder` grew past twelve words, by a count that is
  not the one of the line (`PREF`, a word the writer drops) and that
  no test held: it has 16 places, and a longer line is not followed.
- The `ORG` rule had a guard nothing reaches, and no test of a
  department already apart (`ORG:A\;B;C`); the rule about spaces came
  with the review.
- A sentence of plan.md still said the first birth.

**Left as they are**, each a Card no import makes, or a shape no phone
writes:

- A last birth whose date no calendar has leaves the others as rows,
  and that file written again has a `BDAY`: the second export differs.
- A label that is the word of a type (`Car` beside `WORK`): AOSP reads
  `X-Car` as its type Car when it reads it first, and the export says
  the label is hidden by Work.
- Two contexts of an email or of an address: AOSP shows the last it
  reads, and nothing is said. The decision was about phones.
- A pager number with an `@`, for which AOSP prefers Pager; a bucket
  of nine words, which makes a `HashSet` grow.

2026-12-22 M5 checkpoint 4: the `apple` profile
-----------------------------------------------

Built on the `android` profile, nothing added to `package.json`.
`vcard` exports three more names, and the import did not change. What
the checkpoint decided on the way; plan.md says what is built ("As
built: the `apple` profile").

**The promise holds on the fixtures.** The four exports of Apple are
imported, written through `apple` and imported again: the same Cards,
one for one, the same file when written a second time, and nothing
said. The file is close to the one Apple wrote: the groups, the
`X-ABLabel` of each, `X-ABADR`, `X-ABDATE`, `X-ABRELATEDNAMES`,
`IMPP;X-SERVICE-TYPE=` and `X-SOCIALPROFILE` come back line for line,
names and words of `TYPE` in capitals aside. What differs is on the
side of the newer dialect: an `X-AIM` of iOS 8 is the IMPP later
versions write, and a bare year 1604 gets its `X-APPLE-OMIT-YEAR`.

**No source, no device.** AOSP was read; Apple's importer cannot be.
The profile writes what Apple's own exports hold, and interop.md lists
each thing it relies on that no sample shows ("Apple: what the `apple`
profile relies on"), marked unverified. No Apple device was at hand:
the file of the device run through `apple` is a snapshot, written and
reviewed, and no phone has read it. Its contacts were made for AOSP:
an Apple run wants four more (a group, a company, a social profile, an
account of a service Apple alone has), not added here, the file being
the one two Android runs reviewed.

**What both phones write alike left `android.ts`** for `phone.ts`:
the address in seven components, a date as a day, the number of a
`tel:` URI, the kinds of a relation. The file `android` writes is the
same, byte for byte, on every fixture and on the real export; one
pair of issues comes in another order (a `;` in the label of a custom
relation, said after its kinds and no longer before).

**The pending mechanism is gone.** `apple` was the last profile that
wrote a part of a Card only: `fullName`, the list of what waits and
the argument of `keptProperties` that held a kept property back until
its emitter was written have no caller. `pending.test.ts` keeps what
it also held: what each profile has no place for, and no other.

**Decided beside the table of plan.md**, each a cell or a rule the
checkpoint filled in:

- A kept `other` is `type=OTHER` on a TEL and on an ADR and the label
  `_$!<Other>!$_` on an EMAIL and on a URL: Apple writes it each way,
  and the import reads both as the word.
- An IMPP is labelled by its service, as Apple labels it, the import
  dropping such a label. Only on a line that says no place: Apple's
  samples have the service there on a line of no type, and beside
  `HOME` the label may be what the phone shows for the type (the
  review).
- The three relations of the table that are Google's words are written
  as the text of a label (`Relative`), which the import reads the kind
  from: the phone shows the word, and the kind comes back.
- A relation is a line per kind, and its label a line too, the first:
  the import gives the kinds of the lines after the first to the
  relation it made, so a Relation of a label and of kinds, which is
  what Apple's file of one person under a custom label and under
  `Friend` imports as, is written back as those lines. First built as
  `android` has it, where a label beside a typed row has no place: the
  review showed the Apple file that lost its label so. `android` is as
  it was, AOSP's rows having been read on a device in that form.
- A later birth is an `X-ABDATE` labelled `Birthday`, in English: the
  label is the text the phone shows, and no list of Apple's has the
  word.
- Apple Contacts holds one nickname, one organization with its title,
  one note, one picture (the model of its framework, not a sample).
  Each line after the first is written and said, a `warning`: which
  one Apple keeps is not known. Not taken: joining the notes into one,
  which changes what the file gives back for a gain no device has
  shown.
- A post office box and an extended address are written in their
  components and said: Apple writes both empty, and what it does of
  one it is given is not known.
- A feature Apple has no type for is written as its word and said, as
  on `android`. A word the entry kept from another phone (`CAR`,
  `ISDN`) is written back with nothing said: what Apple shows for it
  is not known, and the rule of the kept words is to write them.
- `PHOTO` has no parameter but its format: no `TYPE=PREF`, nothing the
  photo kept. The cell said so; the shared emitter wrote both, and
  interop.md has iOS hide a card for a parameter of a PHOTO (the
  review).
- A date of no day is written as held and said: Apple most likely
  drops it, and the file gives it back.
- The member of a group is written as the key the Card holds. Apple
  writes `urn:uuid:` before a UID its cards hold bare: whether it
  finds a member written otherwise is for a device.

**Found by the cold review** (one agent on the emitters against the
spec, with probes; a second on hostile Cards, on cost, and on each
rule taken out to see a test fail). Fixed:

- The label of a relation beside a kind Apple knows, and a kind Apple
  has no label for beside one it knows, were left out (above).
- The parameters of a PHOTO (above).
- The first birth was chosen before its date was read: one that
  cannot be written left the Card without a `BDAY`.
- A social profile: a service named `pref`, which the normaliser reads
  as a preference; an address of no scheme and a user name that has
  one, which the import reads as the other; a kept word of `TYPE`
  read as the service of a profile that names none; a service with a
  space at an end, which is not read. Each is said.
- A label the import reads a kind from was said at the label, and the
  kind it gains is at no pointer of the Card: said at the entry.
- A word `x-...` an entry kept reads back as its label once the import
  has dropped the label Apple's form gave it: said.
- A country code in a group over the length of a key was left out with
  nothing said.
- A kept second RELATED that says more than its kinds (a `PREF`) was
  said to be read with the first; it is kept again. Of `rfc` since
  checkpoint 2, and reached by an Apple file.

The agent also ran the cards of the import fuzz through the two
phones, 4000 runs, with the leave the round trip of `rfc` gives: 243
of 5211 cards through `apple` and 79 of 4702 through `android` had a
change no issue covers, before the fixes above. No file of a phone is
among them. The fuzz of checkpoint 5 is to hold the number at none, or
say what it leaves.

Left as they are, each with its input in the report of the review.
For the fuzz of checkpoint 5 unless said otherwise:

- A kept `KIND` beside a Card of kind `group` or `org`: the import
  reads it before Apple's own property, and the kind and the members
  are lost, with a message that says another thing. A file of two
  KIND lines, which no phone writes.
- An ADR the writer refuses leaves its `X-ABADR` in the file, alone in
  its group; `Source.file` asks the writer of a label only. And an
  Address with a country code beside a kept `X-ABADR` of its group
  makes two, of which the import reads the first.
- `TEL;TYPE=x-skype`, the word of the normaliser, reaches the file of
  a phone as it is, on both.
- A nickname that kept a word `x-...` reads back with it as a label,
  on both phones: their emitters take no label of a plain NICKNAME.

**Cost and safety held** (the second agent): no throw on 103 575
hostile Cards through `apple`, each exported twice to the same text
and read again without a throw; 74 shapes of 10 000 and of 20 000
entries within 1.6 times of linear, 7 to 182 ms for 10 000; no `Map`
or `Set` keyed by a text of the input; no message over 241
characters. Of 221 mutations of the rules of the checkpoint, 27 that
change the output left every test green on the tree as the first
review had left it. The thirteen that matter have a test now, and
were run again on a copy: a point in time that is none, whose guard
taken out made the export throw; the place of `appleHeldOnce` before
the kept properties; the country code of the second address of a
group; the tie of an `X-ABADR`; a key no import reads; a label that
is refused; the calendar of a date; an account said to be an IMPP
that has no address; the contexts of an address; and four conditions
on a case or a space. Not held, each a Card written by hand: an empty
`countryCode`, `user` or `service` at one place or another, a kept
RELATED that has a `VALUE`, and four paths a lone surrogate or a
carriage return alone reaches.

**Found beside the checkpoint**, in `@vcards-io/vcard`, and not
touched: a line whose first 75 octets hold no `:` (a group name of
that length, or from some 64 characters with the `TYPE=INTERNET` of
`apple` after it) is folded by the writer before its colon, and the
reader, which joins a line of no colon to an `N`, `ADR` or `ORG`
above it as a 2.1 file needs, reads the first half as the end of that
line. The rest of the card goes into the name, or is lost with a
warning (`unindented-continuation`). The 3.0 files of every phone
profile, and no file of a phone: the group of a hostile file, kept in
`vCardParams`.

**Open with the user.**

- Labels of Apple's list beyond the tables. The import reads
  `_$!<Son>!$_` or `_$!<School>!$_` as the text `Son`, and the file
  gives a custom label of that text, which an iPhone shows as typed in
  every language where the built-in one is translated. iOS 13 and
  later have dozens of such labels; the samples are of iOS 8. Closing
  it takes the Card remembering that the label was Apple's own, or the
  export knowing Apple's list, which no sample gives.
- Two relations to one name, the second with a label of its own or a
  parameter (2026-12-17): now also an Apple shape. The second line is
  kept in `vCardProps` and written back as a RELATED no phone reads,
  which is said.

**The service of a social profile in Apple's case** (the user, the
same day: "we should write what Apple expects, as this is the apple
export"). It was written `TYPE=CUSTOMSOCIAL`, the 3.0 writer putting
every word of `TYPE` in capitals, where Apple writes `type=twitter`
for a service it knows and `type=Customsocial`, as typed, for any
other, and most likely shows that word. Now the word is Apple's:
`SOCIAL_SERVICES` holds the six words the samples show, each with its
name, and any other service is written as held. The writer keeps the
case of the words of an `X-SOCIALPROFILE` (`keepsTypeCase` of the
registry, beside the `X-` labels of Android it already kept).

The reader had the other half of the fault: it lowercased every word
of `TYPE` but an `X-` one, so a service typed `YouTube` on an iPhone
was imported as `Youtube` and written back so. The fixture did not
show it, its custom service being `Customsocial`. The reader follows
the same rule, and `socialService` reads a word that mixes capitals
and small letters as it is; one all in one case is a writer's, and
reads as a name (`TWITTER`, `mastodon`). One line of one model
snapshot changes (`fixtures/apple/cozy-ios-full.model.json`, the case
of that word); no Card does. Not changed: the names and the other
words of `TYPE`, written in capitals (`X-ABLABEL`, `TYPE=HOME`) where
Apple writes `X-ABLabel` and `type=HOME`. Those are names a reader
matches, not texts it shows, and the capitals are what AOSP needs.

**The labels of Apple's list** (first point above): asked by the user
whether it can be closed without a device. It can: the loss is the
import's, which reads `_$!<Son>!$_` as the text `Son` and keeps no
trace of the form. A Card that remembers it (a vendor member beside
the label) is written back as the line Apple wrote, which no device
is needed to trust. Not built: it changes the import and what a Card
holds, and is a checkpoint of its own if the user takes it. Not
proposed: a list of Apple's words in the export, which no sample
gives.

**The fold of a long group name** (found beside the checkpoint,
above): left as it is, by the user.

**No Apple device** (the user, the same day). There is none at hand,
so no Apple device run is planned: the rows of interop.md marked
unverified stay so, and the `apple` profile rests on Apple's own
exports and on the round trip. The file of the device run keeps the
contacts two Android runs reviewed, and gains none for Apple. Its
snapshot through `apple` stays: it is the file to send, should a
device come.

**A second review, of the staged change** (the same day; four
findings, the user asking to fix what a file of a tool can reach and
no more). Fixed, the two of a PHOTO:

- The photo of a Card keeps its `X-ABCROP-RECTANGLE` through `apple`.
  Apple writes the parameter itself on a cropped picture, and the rule
  above dropped it with the others: a contact restored from an Apple
  file showed its picture whole. Any other parameter is left out as
  before. Known from Apple's files at large: no sample of the
  repository has one, and no device was asked.
- A PHOTO kept in `vCardProps` was written through `apple` with its
  parameters, since the pending mechanism left: the rule of the Card's
  own photo did not reach it. One that has a parameter Apple does not
  write is left out, and said. Left out and not stripped: what the
  import kept as it came is written as it came, or not at all.

Left as they are, each a Card no vCard file imports as:

- A relation whose kinds are blank, or in Apple's `_$!<...>!$_` form,
  or longer joined than a label is read: the label made of them is
  not read back as written, under a message that says it is. The
  import makes a kind of a word of RFC 9553 or of the vendor list
  only.
- A birthday, or an IMPP whose label says its service again, that
  kept a word `x-...` of `TYPE`: the word reads back as a label and
  nothing says so. The import takes the first such word as the label,
  so it takes a line of two of them to keep one.

2026-12-22 A Card remembers a label of Apple's list
---------------------------------------------------

Decision of the user, on the point checkpoint 4 left open ("The labels
of Apple's list"): built the same day, after the checkpoint was
committed.

**The fault was the import's.** Apple writes a label of its own list
in a form of its own (`_$!<Son>!$_`), which an iPhone shows in the
language of the phone. The normaliser knows a few of those words and
makes a type or a kind of each; any other the converter read as its
text, `Son`, and nothing said it had been more. The export then wrote
`X-ABLabel:Son`, a custom label, shown as typed in every language. No
device is needed to see it: the file written back was not the file
read.

**A member beside the label**, `remileduc.github.io:builtinLabel`
(`BUILTIN_LABEL`), on every type that has a label, of either name,
right after it. The label itself stays the word: a contact list, a
diff and the `android` export read `Son` as before.

- The member holds the word, and the form is written for a label that
  equals it. First built as a flag, `true`: the review showed a merge
  that takes the label of one backup (`Fils`, typed) and the flag of
  the other, after which `apple` wrote `_$!<Fils>!$_`. A flag has to
  be kept true by every code that changes a label, the merge, the
  patches of a localization and the editor of M7; a word that no
  longer says the label says nothing, and is told so by the export.
- Not taken: the form kept as the label (`_$!<Son>!$_` in the Card),
  which every reader of a Card would have to undo.
- Not taken: a list of Apple's words in the export. No sample gives
  the list, it grows with iOS, and a user who typed `School` would get
  Apple's School.
- `rfc` and `apple` write the form, `rfc` because its file must give
  the Card back whole. `android` writes the word and says the member
  has no place: one `info` a label, a true loss and a small one.
- A form of no word is a text: `_$!<>!$_`, as before, and now one of
  spaces too, which the import read as a blank label the export then
  refused.
- The format of a backup is not raised (`FORMAT_VERSION` stays 1): the
  member is optional, a backup without it reads as before, and one
  with it is valid to a reader that does not know it, a vendor
  property being allowed anywhere. Nothing is published.

**Measured.** A file of nine such labels, written by hand in Apple's
shape (a phone, an email, an address, a link, an account, a date, two
relations, a group of two entries under one label), comes back through
`apple` line for line, and through `rfc` with each `X-ABLabel` as it
was; both with nothing said and nothing changed. No snapshot of a
fixture moved, and the 31 fixtures give the same Cards and the same
files as before: the samples are of iOS 8 and hold no word beyond the
tables.

**Found by the cold review** (one agent: some 170 files and Cards made
by hand, the fixtures on both trees, 27 mutations). No fault a file of
a phone reaches. Fixed:

- The flag a merge could leave on a typed label (above).
- A label in Apple's form that says the service of its IMPP
  (`_$!<Jabber>!$_`) was taken for the text Apple writes there, which
  the import drops: the form is no such text, and comes back.
- A label near 100 000 characters with the member: the form is eight
  characters longer, over what the import reads, and the label came
  back in `vCardProps` with nothing said. The form is what is
  measured.
- A word in Apple's form inside Apple's form, and a form of spaces,
  were refused by the export though the file had them.
- Two rules no test held: the member compared with the label of a kept
  group, and the member of the types, which only the schema knew.

Left as they are, each said or harmless, for the fuzz of checkpoint 5:

- A Card written by hand that holds, as Apple's own, a word the tables
  know (`Home`, `Work`, `Mobile`, `Main`, `Other`, `HomePage` on an
  entry; `Anniversary` or `Other` on a date; `Other` on a relation):
  the form is written, which is what Apple writes for it, and the
  import reads the type or the kind and no label, with nothing said.
  The import makes such a label only where the tables do not apply
  (`_$!<Home>!$_` on a date), and nothing is lost there. A relation
  word (`Mother`) is said by `apple`, and comes back through `rfc`.
- An `X-ABDATE` and a `TEL` in one group under `_$!<Anniversary>!$_`,
  or a NICKNAME in the group of a TEL: `apple` has no place for the
  label of the date or of the nickname and says so, and the label
  comes back all the same, by the group the TEL keeps. A thing said
  that is not so, in a file no phone writes.
- A label in Apple's form on a line `apple` gives another label (a
  wedding, a birth) or none (a nickname) is not written, which is said.
- The run of `import-fuzz.test.ts` ("loses no property in silence",
  which has no seed) failed once while the reviewer ran a mutant that
  changes the export alone; 143 more runs and some two million cases
  of the property did not fail again. Not explained, and older than
  this change or not: the seed was not kept.

2026-12-22 M5 checkpoint 5: the freeze
--------------------------------------

The last checkpoint of M5: the fuzz of the export, its cost, the rules
no test held, the API. Nothing added to `package.json`. One name more
is exported (`PROFILE_VERSIONS`), the export says three things more
and a fourth in more places (below), and nothing a phone is written
changed: the snapshots of the
exported files are as they were. Plan.md says what is built (Package 3,
its tests, M5 item 5).

**Two kinds of Cards go through the fuzz.** Those an import makes of the
files of its own fuzz, as before, and Cards written by hand: a generator
(`test/helpers/cards.ts`) walks the registry fixture of RFC 9553, so
every type and every member is made, with the vendor members, the words
of each list, values a reader would take and values it would not (a
month 13, a lone surrogate, a label in Apple's form, a `data:` URI of
bad base64), and entries of `vCardProps` of any name, type and shape,
which is what checkpoint 1 handed on. What a member must hold comes
from the table the tests of `jscontact` already keep (`MANDATORY`),
read across the packages and not copied: the one import of the
repository that reaches into the tests of another package. A Card of
every member was 10 kB and slow to write a hundred times: an object
takes eight of its optional members at most, a Card twelve.

**Three properties, each through the three profiles.**

- Sound, without a seed: no throw, the Cards left as they were, the
  same file and the same issues from a copy of the Cards, every issue
  with its Card and a pointer to a value the Card has, no message over
  500 characters, and a file the reader takes without an error, a
  vCard a Card. The one pointer to nothing is the `name.full` a phone
  profile derives, which the test names; "a label a relation gains",
  handed on by checkpoint 3, did not show.
- Nothing is left out in silence, without a seed. The mirror of the
  property of the import, which takes each property out of a card:
  here each part of a Card is taken out (a member, or an entry of a
  member that is a map or a list), and the file or what is said must
  be another, unless the export said something at the pointer of the
  part or above it. What is said under a part counts for a member and
  not for an entry: an entry that has a word about its label and no
  line of its own would otherwise pass. It holds the entries and not
  each member of an entry, which `export/members.test.ts` holds type
  by type.
- The round trips, below.

On 40 000 Cards written by hand and 20 000 files of the import fuzz
through each profile, the two properties found nothing once the review
below was through: 360 000 cases in all.
Before it they found the photo and the company named further down, and
one shape left: a Name that holds nothing but a `CHARSET` or an
`ENCODING` in its `vCardParams` ("Left as they are").

**The round trips keep a fixed seed.** The plan was to take it off at
the freeze. Run without one, the `rfc` round trip found a new shape in
four runs of 150 000 files out of five, each a file no phone writes
and most of them of the class checkpoint 2 left ("a kept entry or a
kept parameter the import would read"):

- An Address made of a `TZ` line that kept the word `X-OTHER`: the ADR
  it is written as gives the word to the normaliser, which reads
  Android's type Other on an ADR alone. Fixed: said (`export-altered`,
  an `info`, at `vCardParams/type`), by `Source` for any ADR, since a
  hand can write the word on any address.
- A pronunciation the import kept as its line (a second ADR of an
  ALTID whose base had no component it says): written after the
  Card's own ADR, which is then in other components, it finds them.
- An Address made of a `GEO` that kept the ALTID of its line, beside a
  kept ADR of that ALTID: one set now (left by checkpoint 2).
- Two kept `X-ABLabel` of one group, a kept second RELATED and a label
  read off a word of `TYPE`, all in that group.

At 2000 files a run, one file in 150 000 is a run of the suite in
seventy-five that fails for a file nobody has, and `main` deploys only
when the suite passes. So the seed stays, on the three round trips
alone, and the shapes above are the measure of what an unseeded run
finds: the last three are left.

**A phone gives back the cards of the fuzz, less what the import
keeps.** Checkpoint 4 handed on the fuzz through the two phones, "to
hold the number at none, or say what it leaves". Measured first: 700
of 40 000 cards through `android` and 742 through `apple` had a change
nothing said, in some thirty shapes of six causes.

- A word `x-...` of `TYPE` kept on a line the profile writes no label
  for (a URL or a BDAY through `android`, a nickname through `apple`):
  the import reads the first such word as the label, so the word came
  back as one. Nearly half of the cases, and what checkpoint 4 left
  about a nickname and a birthday. Fixed: `Source` says it for every
  entry of a map the import reads a label in (`LABEL_KEYS`, the table
  of the import, which the export now reads), whether or not the
  emitter takes the label. A first version went by the label the
  object holds, which the cold review found said of an Organization a
  hand gave a label, and not said of a link that has none.
- A word of `TYPE` an entry kept that says its label again
  (`TYPE=x-boat` beside the label "Boat"): `android` writes the label
  as that word, the writer writes a word once, and the kept one did
  not come back. Said now (`export-altered`, an `info`, at
  `vCardParams/type`), where a test had it written "once, as the
  label" with nothing said.
- The media type of a photo that its `data:` URI says too: the line
  of a phone says the type once, and the member did not come back.
  Said now (`export-altered`, an `info`, at `mediaType`), where
  checkpoint 3 had it "say nothing more".
- The helper of the round trips gave an added entry the first removed
  one that fits, and an entry said to go fits any. And `diffCards`
  pairs by what an entry says: where two say the same (two births of
  one day, a sound and a photo of one URI) and a phone writes one of
  them apart or not at all, its pairs cross, and what is said of one
  entry is found on the other. Fixed in the helper, which now pairs
  the entries of a map itself where the diff leaves a change: any
  pairing in which every difference is said, by what the diff tells
  of each pair, an entry said to go aside. Stricter than it was on one
  side: an added member no longer stands for a removed one beside it,
  which is how a script a phone file adds had passed, and how the
  shapes of the paragraph above had.
- What the file of a phone says of a pronunciation and the Card does
  not: the script, which the import reads off the letters where the
  Card states a system alone, and the three lines kept in
  `vCardProps` where the letters say no one script (said, of the
  components). By the spec of the phonetic names, and named in the
  helper for the two phones; an issue at a script the Card has not
  would be a word in the dialog for every such name.
- A property kept in `vCardProps` that the import reads otherwise in
  the 3.0 file of a phone: the rest, below.

**What a Card kept is no emitter's.** It is written back as it came, a
kept `ADR` or `EMAIL` for the phone to read, a kept `X-FOO` for nobody.
The class the phone fuzz leaves is what this import makes of such a
line in the file it wrote, each in a file no phone writes:

- A kept `X-ABLabel` that was no label for the parameter it has (a
  `SORT-AS`, an `INDEX`) or for the second label of its group: 3.0 has
  not the parameter, or the other label is one of an ALTID set and
  left out, and the line written is then the label of its group. Said
  of the kept line (`param-not-in-30`, `not-exported`), not of the
  entry that gains a label. An iPhone would read the label either way.
  The same kept label, left out, no longer bars a word of `TYPE` of
  its group from being read as one.
- A kept `BIRTHPLACE` beside a birth whose place a phone has no place
  for: read back as that place.
- A kept empty `UID:`, typed as a URI by a 4.0 file: a text in 3.0.
- A kept `KIND` beside a Card of kind `group` or `org` through `apple`
  (checkpoint 4): the import reads it before Apple's own property.
- A kept second `CREATED` and the like in a group: read back as the
  Card's own, it leaves its group, which then ties one line less.

Closing them takes the export reading its own file again, or a rule
per kept name for files no phone writes. So the phone fuzz runs on the
cards of the import fuzz less the lines the import keeps (a line is
one when `vCardProps` holds an entry less without it), and the round
trip of a kept property is the one through `rfc`. A first version kept
only the cards that kept nothing, which the cold review measured at
one content line a card: too small to hold an emitter to anything.
Without a seed, on 100 000 cards through each phone: none through
`android`, one through `apple` (a member of a group whose key ends on
a space, which the reader trims). The two other properties run on
whole Cards, kept properties and all, through the phones too.

**The API, frozen.** The two questions checkpoint 1 handed on:

- A caller of `jscontactToVCard` is told the version: `PROFILE_VERSIONS`
  gives the one of each profile. Without it the function could not be
  used alone: its vCard is of 4.0 semantics whatever the profile, and
  written as 4.0 the card of `android` is a file AOSP refuses. A
  constant and not a member of the result: it is a fact of the
  profile, which a dialog can show before any Card is converted.
- `exportVCards` takes no option of the writer. Nothing needs `foldAt`
  or a blank line between cards today (the app writes the file a phone
  reads), a caller that does has `jscontactToVCard` and
  `serializeVCards`, and an optional member added later breaks nobody.

`exports.test.ts` pins eight names. The README of the package says what
each profile writes and puts the export half in the stable contract,
with the rule the import half has: the lines of a file follow the
phones and may change in a minor release.

**Cost.** A Card of 10 000 entries of each of fourteen shapes is
written under two seconds through each profile, a test now and no
longer a measure by hand: 21 to 295 ms a shape on the day, the machine
busy. The shapes are those a scan per entry would make quadratic on
this side: the groups and their labels, the ALTID sets, the titles of
an organization, the kept properties.
The cold review took the memo out of `hasKeptLabel` and of `canLabel`
(36 and 88 seconds for 10 000 phones) and no shape noticed: two were
added for them. The bound catches a scan that costs: a `Set` made a
list (`takeLabel`) stays under it at this size. The Card of long
names (a group, an ALTID, a word of `TYPE`, the name of a kept
property, each past the 16 383 characters V8 hashes) went over its
five seconds under coverage on a busy machine, the four kinds being
in one Card of 160 MB: one kind a test now, 3000 names each.

**Found by the cold review** (one agent, on the diff against the spec,
each finding with its probe). Fixed, besides what is said above:

- The property of the silence failed two runs in forty through
  `apple`: a name that is the organization (`FN:ACME`, `ORG:ACME`,
  what Apple writes for a company) gives the same file without it. A
  part is in silence when the file and what is said are both the
  same without it.
- The soundness compared the Cards before and after as objects, which
  the order of the entries of a map escapes, and it is the order of
  the lines: compared as text.
- The generator was held to the names of the members, not to each
  member of each type, and four Cards in ten were thrown away for a
  version made of any text. A relation of no kind was passed over by
  the silence as an entry that holds nothing: its key says it.

**The run of the import fuzz that failed once** on the day of
checkpoint 4, and was not explained, is: a mutation agent met it again
and kept its seed. `TZ:Europe/Paris` beside an `ADR` whose `TZ`
parameter says the same zone: the Address has its zone once, the card
is the same without the line, and the property "loses no property in
silence" counted the line as lost. Its leave for a zone said twice
knew a second line, not a parameter of an ADR. A hole in the test, not
a loss: closed there. The vocabulary of that fuzz also has one value
more, a number a phone would dial, so that a phone profile has a
number to give back unchanged.

**Each rule taken out** (three agents, each on a copy of the tree, a
third of `src/export/` each; every mutant an exact replacement that
compiles, run against the whole package). 1875 mutants: 1629 failed a
test of the suite as it stood, 246 did not. Of those, 59 change
nothing (a place next to its neighbour, a name the writer writes in
capitals anyway), 47 change the output for a Card no import makes (an
empty text, a lone surrogate, a `/` in a key) and 140 were rules no
test held. 103 of them have a test now, 77 tests more and a few
assertions in old ones: the words AOSP knows for an email and an
address, which the labels of the tests hashed past ("Boat" is read
first, "Club" last, and each assertion passed for the place of its
label); the columns of a row of a nickname, of a date and of a
relation; the order of the lines where two emitters share a place;
the tables of `jcard.ts` (the properties a Card holds one value of,
those that go last); the rules of a kept RELATED and of an ALTID set;
the caps at the length of a key. Not held, by decision:

- 35 pairs of emitters of a profile swapped, where the file is the
  same and the issues come in another order: the order of the issues
  of one Card is no contract.
- The place of a title of no organization among the later titles of
  one: no spec states it.
- A message about a group over 255 characters that is probably not
  true (below): no test pins it.

The pass found no rule of a phone that was wrong. What it found
besides is under "Left as they are", and two flaky tests, above.

**Left as they are**, each a Card written by hand unless said:

- A `vCardParams` entry the writer owns (`value`, `charset`,
  `encoding`) or that holds no value is not written and not said: the
  one thing the silence leaves, a member of an entry. The import keeps
  none of them (checked on the three versions).
- A `vCardParams` key in capitals (`TYPE`): an issue about it names
  `vCardParams/type`, which that Card has not.
- A photo whose `data:` URI says no type (checkpoint 3) reads back as
  another URI through a phone, the line saying the type.
- The fixtures of Apple are of iOS 8 (checkpoint 4): a group, a
  company, a cropped photo and a date of no year but the birthday are
  held rule by rule in `export/apple.test.ts`, and by no sample.
- The helper of the round trips still takes an issue at the pointer
  of an entry for leave to change anything in it, and nothing checks
  that a thing said is so: the cold review found one that was not by
  reading the code (the Organization above), no test did.
- A surname over 255 characters that is also the secondary surname
  reads back once through `rfc`, unsaid: `saysAgain` compares no text
  over the length of a key, and the import compares any (found by the
  mutation pass).
- A nickname whose name holds a control character is written in its
  row as it is, unsaid (seen in a probe of the mutation pass, not
  looked into).
- Of two births that both have a place, `rfc` gives the one
  BIRTHPLACE to the first, also when that place cannot be written and
  the second could.
- Three things about a text over the length of a key, each a hostile
  file: two Nicknames of one line that kept an ALTID of 256 characters
  are written with it, and the second reads back in `vCardProps`,
  unsaid; a word of `TYPE` in a group of 300 characters that has a
  kept label is said to read back as a label, which is probably not
  so; and the surname above.
- A kept `MEMBER` of an ALTID set in a Card that is no group is said
  to read back as a value of the Card, and reads back as it was: a
  thing said that is not so.
- Open with the user since checkpoints 3 and 4, and not touched: two
  relations to one name, one of them custom; a title of several
  organizations.

2026-12-23 What the freeze of M5 put to the user
------------------------------------------------

Answered the day after checkpoint 5, nothing in the code changing:

- `PROFILE_VERSIONS` is kept, and `ExportOptions` takes no option of
  the writer for now.
- What only a hostile file or a Card written by hand reaches ("Left
  as they are" of the freeze: a text over 255 characters, a control
  character in the row of a nickname, a kept `MEMBER` in a Card that
  is no group, a `vCardParams` entry the writer owns or that holds no
  value) is ignored: there is little chance it happens unwillingly.
- The two points open since checkpoints 3 and 4 are left for now, and
  stay open: two relations to one name, one of them custom, and a
  title where a contact has several organizations.

A review of the staged freeze the same day found one more of that
kind, left as it is for the same reason. Through `apple`, an entry
whose emitter takes no label (a nickname, the first birth) that kept a
word `x-...` of `TYPE` in a group another entry labels is said to read
back with the word as its label, and its own label to have no place:
the X-ABLabel of the group gives the label back and the word stays a
word. Nothing changes in the Card, two `info` say what is not so. No
tool writes such a file (Apple gives each property its group and
writes no `x-` word, Android writes no group), and saying it right
means deciding at `close()`, once the labels are filed.

2026-12-23 A long text is not asked of a table either
-----------------------------------------------------

The CI failed on the Card of long names of `fuzz.test.ts`: `groups`
and `kept properties` through the three profiles, `words of TYPE`
through `android`, 7 to 11 s against a bound of 5. Not the runner: the
other tests of that block ran there at the speed of this machine. The
CI runs Node `latest`, 26.15.1 that day (V8 14.6), and this machine
Node 24 (V8 13.6). Run here, Node 26 takes 5.7 s for 3 000 names and
1.1 s for 1 500, coverage off, where Node 24 takes 0.4 and 0.2.

V8 14.6 pays for a long text it is asked for as for one it keeps:
`new Set(["FN", "N"]).has(text)` over 3 000 texts of 16 384
characters, all of one length, takes 4.1 s, and 1 ms on Node 24 (the
same for `Map.get`; 16 383 characters take 30 ms on both). It is
meant: V8 commit 2312ab9, "[collections] Internalize string keys"
(2025-09-19), has `TryLookupOrderedHashTableIndex` intern every string
key before it looks it up, to compare keys by pointer. The table of
interned strings goes by the hash, the length alone past 16 383
characters: what `object[text]` already cost on Node 24, a `Map` and
a `Set` now cost too. Read in the sources of Node 24.24.0 and
26.15.1; no report of it was found.

The guards were on what a `Map` keeps
(`group.length <= MAX_KEY_LENGTH ? [group] : []`), on the ground that
a table of short names holds no long one: true, and asking is the
cost now. A text is paid for once, at the first table it is asked of,
so every table on its way has to be guarded.

Guarded, on the way of the four shapes of the test: `isNoName`
(compared to `FN` and `N`, no `Set`), the five tables `keptProperties`
asks the name of a kept entry of, `ExportContext.add` and
`hasKeptLabel`, `hiddenTypes` of `android`, and in `vcard` the
registry (`specOf`, behind `isMediaProperty`, `defaultValueKind` and
`nearestValueKind`) and `fitComponents` of the 3.0 writer, through
`isTableName`. With `Map` and `Set` instrumented, no call of these
shapes has a key over 16 383 characters, and on Node 26 the twelve
tests take 0.2 to 0.5 s, 0.7 to 2.1 s under coverage on four cores.
The test is unchanged: its bound was right.

**Not done, and open.** The same instrument on other shapes finds
more, which no test reaches:

- Export: a long name of parameter (the `params` of a property are a
  `Map` by name, in `fromJCardParams`, `ParamWriter` and `canonical`
  of the writer), a long label (`canLabel`, the labels of `android`),
  a long word of `TYPE` of an email through `android`, a long service.
- Import, 3 000 lines of 16 400 characters, a file of 49 MB: on Node
  26 the names of properties take 10 s, those of parameters 7 s, the
  words of `TYPE` 3 to 7 s. Groups take 28 s and ALTIDs 8 s **on Node
  24 too** (5 s each on Node 26): these two keep the long text
  (`groupIndex` of the normaliser, `GroupLinks.recordOf`,
  `setsByName`) and do not come from V8.

A browser ships the V8 of its day, so the app is likely to meet this
before Node does: not measured in one.

**Groups and ALTIDs of the import, done the same day** at the user's
word; the rest above stays open. A profile of 2 000 long groups on
Node 24 put the 13.5 s in `groupIndex` (6 s, the normaliser and the
context of `convert` each building one) and in `GroupLinks`
(`recordOf`, `hasLabel`, `readLabel`: 7 s), and the 3.5 s of 2 000
long ALTIDs in `setsByName`.

A guard was not the fix here. A group and an ALTID are what the
import ties properties by: a long one left out of the `Map` would tie
nothing, a change of what the file means and one more thing to say.
They are filed under their tokens, and nothing is read otherwise:

- `groupIndex` keys its `Map` by the token of the group and gives it
  back behind `get(group)`: `GroupIndex` is that one method and no
  longer a `ReadonlyMap`. Nothing iterated it but one test.
- `vcard` depends on no sibling, so it has its own `tokenizer`, the
  fifteen lines of `keys.ts` of `jscontact` again, private. A copy is
  the cost of that rule.
- `GroupLinks` files its records under the token and each keeps its
  name; `setsByName` files a set under the token of its ALTID. Both
  use the `tokenizer` of `jscontact`, exported for the siblings.
- `setsByName` is still keyed by the name of the property first: a
  long name is of the part left open.

3 000 lines of 16 400 characters, through `importVCards`, coverage
off: groups 28 s to 0.9 s on Node 24 and 5.5 s to 0.5 s on Node 26,
ALTIDs 8 s to 0.5 s and 5 s to 0.4 s; the same with two properties a
group or a set, and with a label a group (1 900 groups, the cap of
the parser allowing no more). No call of `Map` or `Set` has a long
key on these shapes.

Three tests. `groupIndex` over 5 000 groups (`upgrade-vendor.test.ts`,
5 s), and the normaliser and the conversion of 3 000 groups and of
3 000 ALTIDs (`import-fuzz.test.ts`, 2 s each): 0.1 to 0.6 s under
coverage on both versions of Node, and 47, 30 and 9 s with the three
files as they were. The names are given to the properties once the
file is read: the parser reads 49 MB of them in 0.4 s, and in 5 to
12 s under coverage, which is its own cost and linear.

2026-12-23 Long keys: what the review of that change found
----------------------------------------------------------

A review of the change above found four places it had missed or left
open, all on files no tool writes (thousands of texts of one length
past 16 383 characters). Fixed where a line or two does it:

- **Groups of the import, two more `Map`s.** `joinLocations` and the
  `LABEL` rule of the normaliser kept the group as a key: 3 000 `ADR`
  in long groups took 6.7 s on Node 24, under 0.6 s now. Both key by
  a token; the `LABEL` rule also for the `TYPE` set it pairs by. The
  `tokenizer` of `vcard` is exported from `upgrade/context.ts` for the
  rules, not from the package.
- **ALTID sets.** One flat `Map` under the tokens of the name and of
  the ALTID, each set keeping its name: 3 000 long names of one ALTID
  took 7.1 s on Node 24, 0.2 s now.
- **IMPP accounts.** `imppAccounts` keys by the token of the account:
  3 000 long URIs took 7.1 s in `upgradeTo40` on Node 24, 0.2 s now.
- **Export, asked of a table.** `canLabel` (a group), `dropTypes` and
  `customType` of `android` (a word of `TYPE`), `socialService` (the
  same, through `apple`) are guarded as the others were. The last two
  were not in the review: `Map` and `Set` instrumented over every
  collection, with and without a label, a long group or a long word,
  through the three profiles, they were the calls left. None is now,
  which is what plan.md says.

Node 26.15.1, coverage off, sources of the commit against these: the
groups of `ADR` 6.8 s to 0.25 s, of `GEO` 7.0 to 0.2, with a `LABEL`
7.9 to 0.3, the accounts 6.7 to 0.2; a label in a long group 5.4 s to
0.2 s (`apple`, `rfc`), a label beside a long word of an email 12.5 s
to 0.5 s (`android`), a long word of a service 7.9 s to 0.4 s
(`apple`).

Tests: four shapes more in `import-fuzz.test.ts` (groups of `ADR`, of
`GEO`, beside a `LABEL`, accounts), two in `export/fuzz.test.ts` (a
label in a group, a word of a service). Two are not tested:

- Long names of one ALTID: on Node 26 the shape still takes 5.5 s,
  the name being asked of four tables on its way (`LEGACY_IM`,
  `appleOmitYear`, `padComponents`, `HANDLERS` of `convert`). That is
  the long name of a property on Node 26, open above; the test would
  fail on the CI for it.
- A label beside a long word of an email: 2.5 to 3.8 s under coverage
  through each profile, against the bound of 5 s, for a guard of one
  profile.

Still open, as above: the names of properties and of parameters and
the words of `TYPE` of the import on Node 26.

2026-12-23 fast-check 5: every run is awaited
---------------------------------------------

`fast-check` went from 4.11 to 5.0.1, and two of its changes reach the
tests. There is no default export any more: the seventeen files that
import it say `import * as fc`. And `assert` and `sample` return a
promise, with no synchronous form left: each call is awaited, in a
test that is `async`, and `assertHarmless` is `async` too (its
`IProperty` is `Property` now).

The first change failed loudly, the second does not: an `fc.assert`
that is not awaited checks nothing and its test passes. Nothing in the
tools of the project said so: `tsc` accepts the call, and so did
Biome as it was configured. `nursery/noFloatingPromises` is an error
in `biome.json` now: it reports such a call, `assertHarmless`
included, and nothing else in the repo. It is a nursery rule of Biome
2.6.11, which an upgrade of Biome may rename or move.

Checked on 5.0.1: an awaited `assert` rejects on a property that
fails, and a run refused by `fc.pre` is still not counted in
`numRuns`, which the ratio of `validate-fuzz.test.ts` relies on.
