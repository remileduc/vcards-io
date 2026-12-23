vcards-io v2: specification, architecture and milestones
========================================================

Context
-------

Primary purpose: **back up phone contacts to a file, inspect and edit them,
and restore them on a new phone**. Android (stock/Google Contacts, which
share the AOSP `com.android.vcard` library) is the first target, Apple
Contacts (iOS/macOS) the second. A later diff tool compares two backups.

The 2023 `remileduc/vcards-io` repo is a three-day, unfinished library: a
generic line-level reader/writer in strict TypeScript, Jest, ESLint and a
tidy CI. No data model, no UI, known bugs (double unescaping, no groups, no
quoted params, no quoted-printable, CRLF only, order lost). Keep only its
_shape_: strict TS, dependency-free core, CI with coverage gate, JSDoc.

Same spirit, new spec: vanilla TypeScript, latest tooling, no retro-compat;
JSContact (RFC 9553, version "2.0" per RFC 9982) as the internal and
persisted format, converted per RFC 9555; reusable npm libraries for all
non-UI code; a static, offline web app on top.

What the research established (2026-11-02, from AOSP source, Apple/Google
export samples, RFCs and npm):

- **Android import** (`ImportVCardActivity` + `VCardParser_V21/V30`):
  tries the 2.1 parser, then 3.0; `VERSION:4.0` → "unsupported", nothing
  imported. The 2.1 parser throws on _any_ parameter name outside
  TYPE/VALUE/ENCODING/CHARSET/LANGUAGE/X-* (so `PREF=1`, `LABEL=`,
  `SORT-AS=` kill the whole file); the 3.0 parser keeps unknown params. One
  malformed card (bad base64, missing END, nested AGENT) rejects the whole
  file. Property names are compared case-sensitively (`tel:` is dropped). A
  UTF-8 BOM silently drops the first card. Groups (`item1.`) are parsed and
  ignored; `X-ABLabel` is dropped. Importing twice duplicates everything.
- **Android export** (stock app): vCard 2.1, UTF-8, `CHARSET=UTF-8;
  ENCODING=QUOTED-PRINTABLE` on non-ASCII, bare TYPE params, `PHOTO;
  ENCODING=BASE64;JPEG:` followed by a blank line, `X-ANDROID-CUSTOM` rows
  for nickname/event/relation, legacy IM `X-AIM`…, `X-SIP`, `X-PHONETIC-*`.
  No UID/REV/PRODID, no groups, no ANNIVERSARY property ever.
- **Apple** imports 3.0 reliably and 4.0 badly (iCloud rejects; `data:`
  photos and `BDAY:--MMDD` dropped; RFC 9554 extra N/ADR components or 4.0
  params on PHOTO make iOS drop the card). Its dialect: `itemN.` groups,
  `X-ABLabel:_$!<Other>!$_`, `X-ABADR`, `X-ABDATE`, `X-ABRELATEDNAMES`,
  `X-APPLE-OMIT-YEAR=1604`, `X-SOCIALPROFILE`, `IMPP;X-SERVICE-TYPE`,
  `X-ADDRESSBOOKSERVER-KIND/MEMBER` for groups.
- **Google Contacts web** "for iOS" export is 3.0 in the Apple dialect with
  an 8th ADR component (formatted address), `PHOTO:https://…` URLs,
  `CATEGORIES:myContacts`, sometimes empty `X-ABLabel:`.
- **No npm library** does tolerant 2.1/3.0/4.0 + RFC 9554 + JSContact in
  the browser. Writing the core is justified. `@sdxc/jscontact` (4.0 only,
  date-versioned) and `bitfireAT/vcard4android`, `sabre/vobject`
  `VCardConverter` (4→3 rules) are good references.
- **RFC 9982** (May 2026): JSContact 2.0, `uid` optional, converters must
  not synthesize one, `version: "2.0"` mandatory, `JSCOMPS` registered.
- Toolchain: TypeScript 7 (native), Vite 8, Vitest 5, Biome 2.6, Lit 3.3,
  pnpm 12. Node 24 LTS is what you will install via apt (fine for Vite 8).

Consequence for the original brief: **vCard 3.0 is the primary export**
(the only version both phone importers accept), produced through
device-specific _profiles_; vCard 4.0 export stays as the standards
profile. The lossless format is the JSON backup, not a vCard (decision of
2026-12-02). Reading covers 2.1/3.0/4.0.

Decisions already taken (with you)
----------------------------------

| Topic       | Decision                                                            |
| ----------- | ------------------------------------------------------------------- |
| Purpose     | Backup / inspect / edit / restore phone contacts; Android first,    |
|             | Apple second; readers tolerant; vendor fields mapped to real fields |
| Packages    | pnpm monorepo: `@vcards-io/vcard`, `@vcards-io/jscontact`,          |
|             | `@vcards-io/convert`, and `apps/web`                                |
| UI          | Lit 3 web components, no other UI dependency                        |
| Storage     | IndexedDB (JSContact JSON as values), `navigator.storage.persist()` |
| Fixtures    | You provide anonymised real exports (Android, iOS, Google, Outlook, |
|             | Thunderbird) under `fixtures/<source>/`                             |
| Deploy      | GitHub Pages via Actions on push to `main`, MIT licence             |
| Lint/format | Biome 2 (no ESLint/Prettier)                                        |
| Node        | Node 24 installed by you on the host via apt; pnpm 12 via npm       |
| npm scope   | `@vcards-io` (you create the org on npmjs before milestone 9)       |
| Git         | You own git. I never commit; you `git init` and review              |

Decisions I am proposing (say so if you disagree)
-------------------------------------------------

| Topic                 | Proposal                                                                         |
| --------------------- | -------------------------------------------------------------------------------- |
| Export profiles       | `android` (3.0, default), `apple` (3.0), `rfc` (4.0). Each is a property-level   |
|                       | mapping in `convert`; the writer only knows syntax per version                   |
| Why not 2.1 out       | Android's 2.1 parser aborts on any unknown parameter and has no `TYPE=` comma    |
|                       | splitting; its 3.0 parser accepts everything we emit. Apple prefers 3.0 too      |
| Library build         | Plain `tsc` (ESM + `.d.ts` + maps). No bundler for libs; avoids TS7 plugin risk  |
| App build             | Vite 8                                                                           |
| Tests                 | Vitest 5 (unit, golden fixtures), Playwright (e2e, milestone 7+)                 |
| uid policy            | Libraries never generate `uid`. The app assigns `urn:uuid:` on import when       |
|                       | missing (it needs a storage key; Android files never carry UID)                  |
| Vendor extensions     | Project vendor prefix for JSContact values with no standard equivalent (Android  |
|                       | nickname kinds, relation types such as mother/brother). Prefix = the Pages host  |
|                       | you control, `remileduc.github.io:` (RFC 9553 §1.8 requires a domain)            |
| Timestamps w/o zone   | REV/CREATED: assume UTC + warning. BDAY etc.: date part as PartialDate + warning |
| Unmapped TYPE values  | Kept in `vCardParams.type` (e.g. `msg`, `internet`, `pref` from 3.0)             |
| Text KEY / bad TZ     | Go to `vCardProps` (lossless), not shown as fields                               |
| Base language         | Properties without LANGUAGE = base. If an ALTID set is all-LANGUAGE: pick the    |
|                       | card LANGUAGE, else first; set `language` if the card had none. The other        |
|                       | members go to `vCardProps`, not to `localizations` (2026-12-02)                  |
| JSPROP, JSCOMPS,      | Not converted (2026-12-02): no phone reads them and the JSON backup is the       |
| PROP-ID               | lossless format. Kept as read, in `vCardProps` and `vCardParams`                 |
| Diff and merge        | Own structured diff and two-way merge, map entries matched by content, never by  |
|                       | their Id; not JSON Patch libs (milestone 4.5)                                    |
| Ids                   | Deterministic: `tel1`, `tel2`... in the order of the file; never random, so the  |
|                       | same file always converts to the same Card and the JSON stays readable           |
|                       | Generated Ids take the prefix of their map from `ID_PREFIXES` (`tel1`, `org2`)   |
| Import thread         | `importVCards` runs in a Worker from M6: 20 000 contacts take over 2 s, a        |
|                       | crafted file 16 s. One Worker per import, ended to cancel (2026-12-04)           |
| Photos                | Stored as `data:` URIs inside the Card; resized to ≤512 px JPEG on upload        |
|                       | (Android exports its thumbnail anyway); original kept if ≤ 256 kB                |
| Remote photo URLs     | (Google web export) kept as `Media.uri`, flagged "not restorable" in UI; never   |
|                       | fetched (offline, CSP)                                                           |
| Offline               | Static site first; `manifest` + hand-written ~50-line service worker in M9       |
| vCard 3.0 _reading_   | Full. vCard 2.1 _writing_: never                                                 |
| Human-readable output | All exports are written for humans first: raw UTF-8, never QP or CHARSET,        |
|                       | minimal escaping, fixed readable property order with PHOTO last, folding only    |
|                       | where a line exceeds 75 octets (at a space when possible), pretty JSON.          |
|                       | Deviations only where an importer forces them (see Writer)                       |

Target standards
----------------

| Standard             | Role                                                         |
| -------------------- | ------------------------------------------------------------ |
| vCard 2.1 (versit)   | read (Android/Samsung/Outlook exports)                       |
| RFC 2425/2426 (3.0)  | read + write (profiles `android`, `apple`)                   |
| RFC 6350 (4.0)       | read + write (profile `rfc`)                                 |
| RFC 6868             | caret escaping in parameter values (4.0)                     |
| RFC 6473/6474/6715   | KIND:application, BIRTHPLACE/DEATHPLACE/DEATHDATE,           |
|                      | EXPERTISE/HOBBY/INTEREST/ORG-DIRECTORY                       |
| RFC 6869/7852/8605   | KIND:device, TEL main-number, CONTACT-URI + CC               |
| RFC 7095 (jCard)     | only as the `vCardProps` encoding                            |
| RFC 9554             | CREATED, GRAMGENDER, LANGUAGE, PRONOUNS, SOCIALPROFILE,      |
|                      | N 7 comps, ADR 18 comps, PHONETIC/SCRIPT/PROP-ID/DERIVED...  |
| RFC 9553 + 9982      | JSContact 2.0 data model                                     |
| RFC 9555 (+errata)   | vCard ↔ JSContact mapping, less JSPROP/JSPTR/JSCOMPS         |
| AOSP vcard lib       | de-facto spec for `android` profile (import + export quirks) |
| Apple 3.0 dialect    | de-facto spec for `apple` profile                            |

Repository layout
-----------------

```
vcards-io/
  package.json              private root; "engines": { "node": ">=24" }, "packageManager": "pnpm@12.x"
  pnpm-workspace.yaml       packages/*, apps/*
  biome.json
  tsconfig.base.json        strict, ES2025 target, verbatimModuleSyntax, exactOptionalPropertyTypes
  platform-globals.d.ts     TextEncoder/TextDecoder, structuredClone, crypto: in the `include` of every library
  .github/workflows/        ci.yml (checks, then deploys main), (later) release.yml
  fixtures/
    rfc/                    examples lifted from the RFCs (.vcf + expected .json)
    android/                AOSP-style 2.1 samples (cozy-vcard android-full.vcf, MIT) + yours
    apple/                  iOS/macOS 3.0 samples (cozy-vcard ios-*.vcf) + yours
    google/                 Google web 3.0 export samples + yours
    other/                  Outlook 2.1, Thunderbird 4.0, Nextcloud/sabre 3.0, Fossify 4.0
    jscontact/              RFC 9553 figures and registry tables as JSON, valid and invalid Cards
  packages/
    vcard/                  @vcards-io/vcard
    jscontact/              @vcards-io/jscontact
    convert/                @vcards-io/convert
  apps/
    web/                    Vite + Lit site
  docs/
    plan.md                 this document, kept up to date
    decisions.md            ADR log (one paragraph per decision; a checkpoint entry holds several)
    jscontact-constraints.md  every MUST of RFC 9553/9982 with the fixture Card that shows it
    interop.md              the Android/Apple behaviour tables (from the research), updated by device tests
```

Each package: `src/`, `test/`, `package.json` (`"type": "module"`, `exports`
map with `types` first, `sideEffects: false`,
`files: ["dist", "README.md"]`), its own copy of `LICENSE` (npm only packs
a licence file that sits in the package folder), own `tsconfig.json` extending the base. Dependencies between packages use
`workspace:^`. No runtime dependency in any library. Dev tooling shared by
several packages is declared in the root `package.json` only; a package
declares what it alone uses.

Package 1: `@vcards-io/vcard`
-----------------------------

Purpose: tolerant reader for 2.1/3.0/4.0 into an ordered, lossless property
model; a normaliser that upgrades 2.1/3.0 semantics to 4.0 so the converter
only has to know 4.0; a writer engine with syntax tables for 3.0 and 4.0.

### Public API

```ts
parseVCards(input: string | Uint8Array | ArrayBuffer, opts?: ParseOptions): ParseResult
// ParseResult = { cards: VCard[]; issues: Issue[] }   // `card` index set on every issue inside a card;
//                                                     // issues in source order, those without a line first
// ParseOptions = { defaultCharset?: string /* 'utf-8' */, maxLineLength?: number, maxInputBytes?: number,
//                  maxContentLines?: number }

upgradeTo40(card: VCard): { card: VCard; issues: Issue[] }
serializeVCards(cards: VCard[], opts: SerializeOptions): SerializeResult
// SerializeOptions = { version: '3.0' | '4.0', foldAt?: number | 'none' /* 75 octets */,
//                      blankLinesBetweenCards?: number /* 0..9, default 0 */ }   // CRLF always
// SerializeResult  = { text: string; issues: Issue[] }   // a warning per loss the version forced, an error per
//                                                          // property left out, `card` and `propertyIndex` set; never
//                                                          // throws on a property

interface VCard   { version: '2.1' | '3.0' | '4.0'; properties: VProperty[] }   // order preserved; VERSION is `version`, never a property
interface VProperty {
  group: string | null;           // lowercased ('item1')
  name: string;                   // uppercased ('TEL', 'X-ANDROID-CUSTOM')
  params: VParams;                // Map<string /*UPPER*/, string[]>; insertion order kept
  value: VValue;
  line?: number;                  // source line for diagnostics
}
type VValue =
  | { kind: 'text'; value: string }
  | { kind: 'text-list'; values: string[] }                 // NICKNAME, CATEGORIES
  | { kind: 'structured'; components: string[][] }          // N, ADR, ORG, GENDER, CLIENTPIDMAP, X-ANDROID-CUSTOM
  | { kind: 'uri'; value: string }
  | { kind: 'date-and-or-time'; value: DateAndOrTime; raw: string }
  | { kind: 'timestamp'; value: Timestamp; raw: string }
  | { kind: 'utc-offset'; value: UtcOffset }
  | { kind: 'language-tag' | 'integer' | 'float' | 'boolean'; value: ... }
  | { kind: 'binary'; data: Uint8Array; mediaType?: string } // inline base64 (2.1/3.0); writer re-encodes for 3.0
  | { kind: 'unknown'; raw: string }                          // unparsed, escapes kept

interface Issue<Code extends string = IssueCode> { severity: 'error' | 'warning' | 'info'; code: Code; message: string; line?: number; property?: string; card?: number; propertyIndex?: number }
// propertyIndex = index in `card.properties`, set by the writer alone: a card built in code has no `line`
// IssueCode = the union of four `as const` lists, one per stage, all exported:
// COMMON_ISSUE_CODES (issues-truncated), PARSE_ISSUE_CODES, UPGRADE_ISSUE_CODES, SERIALIZE_ISSUE_CODES.
// Every stage reports through helpers typed with its own list (parse: error/warn/info and the
// decoder's report; upgrade: UpgradeContext; write: Warn), so a typo or another stage's code does
// not compile there. `issue()`, the builder under them, takes any code and is called nowhere
// else; a test checks that each code is raised by its own stage's sources and by no other.
// The app's string table is a Record<IssueCode, string>, so a new code is a major release.
// `Code` is for @vcards-io/convert, which adds its own list: Issue<IssueCode | ConvertIssueCode>.
// `card` is the index in ParseResult.cards (parser) or in the `cards` argument (writer);
// absent on upgradeTo40 issues (one card at a time) and on issues outside any card.

// Every part optional: a date has no hour, a time has no date part, a date-time has both.
interface DateAndOrTime { year?: number; month?: number; day?: number; hour?: number; minute?: number; second?: number; zone?: UtcOffset | 'utc' }
interface Timestamp     { year: number; month: number; day: number; hour: number; minute: number; second: number; zone?: UtcOffset | 'utc' }  // no zone = floating
interface UtcOffset     { sign: 1 | -1; hours: number; minutes: number }
```

The exports come in two tiers, listed in the package README. The stable
contract is everything above plus the helpers a consumer of the model
needs: `propertyId` (`group.NAME`, the form `Issue.property` uses, so an
issue can be matched to its property), `escapeText`, `unescapeText`,
`splitEscaped` (split on an unescaped separator, escapes kept), `foldLine`
(there is no public unfolder: a plain RFC 6350 one would disagree with the
parser's tolerant one on 2.1 input), `caretEncode`/`caretDecode` (RFC 6868),
`decodeQuotedPrintable` (the encoder is a test helper in
`packages/vcard/test/helpers/`, the library never writes QP),
`encodeBase64`/`decodeBase64` (`Uint8Array.fromBase64` with fallback;
whitespace ignored, missing padding accepted, anything else throws
`SyntaxError`), `parseDateAndOrTime`/`formatDateAndOrTime`,
`parseTimestamp`/`formatTimestamp` (a date without a time is rejected: the
caller types it as date-and-or-time and reports), `parseUtcOffset`/
`formatUtcOffset`, `parseDataUri`/`buildDataUri`, `parseTelUri`,
`parseGeoUri`, `guessImageType` (magic bytes: JPEG/PNG/GIF/WebP). The
second tier exists for the sibling packages and carries no stability
promise, since these tables follow the registry and the importers:
`PROPERTY_REGISTRY` (default value type, structure, cardinality, allowed
params, per version), `defaultValueKind(name, version)`,
`nearestValueKind` (the same, falling back to the last version the
property is defined in) and
`COMMON_PARAMS` (parameters any property may carry; property-specific ones
are only in `PropertySpec.params`, the two never overlap), `isMediaProperty`,
`TEXT_FAMILY` (the kinds `VALUE=text` covers), `VALUE_TOKENS` (the 4.0
`VALUE` token of each kind), `URI_SCHEME`,
`MEDIA_TYPE_NAMES` / `mediaTypeFromName` / `mediaTypeName` (legacy
`TYPE=JPEG` words, both ways),
`declaredMediaType` (a `MEDIATYPE` value with its parameters), the
relation table `RELATION_MAPPINGS` with its two lookups, and what
`convert` would otherwise copy (2026-12-03): `IssueCollector`, the cap
per code, generic on the code as `Issue` is, `excerpt`, the group
index of the normaliser (`groupIndex`, `Group`, `GroupIndex`), and
`assertDateAndOrTimeInRange`, the range check of the formatters under
its own name (2026-12-04): `convert` runs it on every date it reads.
The words the normaliser writes for `convert` to read are named once,
here (2026-12-04): `NICKNAME_KIND_PARAM` (`X-KIND`),
`CUSTOM_RELATION_TYPE` (`x-custom`) and `SKYPE_NUMBER_TYPE` (`x-skype`).
The export half of `convert` added two (2026-12-16): `groupAllocator`,
which hands out `itemN` groups that are none of the names it is given
and keeps no other name of them, however long, and `LANGUAGE_TAG`, the
shape the reader types a language tag by. The `apple` profile added
three (2026-12-22): `appleBuiltinLabel`, a word in the form
`APPLE_BUILTIN_LABEL` reads, and `SOCIAL_SERVICES` with
`socialService`, the service a `type=` word of an `X-SOCIALPROFILE`
names.
Parsers return
`null` on bad input, including mixed basic/extended forms such as
`1985-0412`; formatters throw `RangeError` for a field out of range or a
shape the grammar cannot express, so hostile JSContact never reaches the
writer as unparseable text.

### Internal pipeline

Steps 2 to 6 run card by card, not stage by stage: the line reader and the
card grouper are generators, and a card is decoded as soon as it closes.
Its unfolded lines and lexed headers are garbage from then on, so the
peak is the input plus the model (4 to 20 times the input, the most for
text with no photo) and not twice that. The issues are sorted by line
once the last card is read: source order whichever stage spoke, those
about the whole input, which have no line, first.

1. **Bytes in.** A `string` input is encoded to UTF-8 bytes so there is one
   code path. BOM sniffing: `EF BB BF` → UTF-8 (strip; we never write one);
   `FF FE`/`FE FF` → transcode UTF-16 to UTF-8 bytes; BOM-less UTF-16
   heuristic: `bytes[0]` is `B` or `b` and `bytes[1]==0` (or the reverse for
   big-endian), the same case-insensitivity as `BEGIN:VCARD` itself.
   `maxInputBytes` applies to the UTF-8 result, so a string or a UTF-16 file
   that only grows past the cap once transcoded is rejected too, and never
   fully encoded first. A UTF-8 BOM right before a `BEGIN:` or `END:` line
   further down is what two files joined into one leave: the line stage
   strips it with the same `info` (and its line), since it would hide the
   BEGIN and lose the card.
2. **Physical lines.** Split on CRLF, LF or CR at byte level. Track line
   numbers. Enforce `maxLineLength` (default 1 MiB) and `maxInputBytes`
   (default 64 MiB) as `error` issues, not exceptions. Issues themselves are
   capped at 1000 per code and severity (then one `issues-truncated`
   warning, on the line and card of the first issue it replaces),
   since a file that warns on every line would otherwise cost gigabytes.
   The severity counts so that the infos of a code never hide its errors.
   `maxContentLines` (default 500 000 unfolded lines, BEGIN and END
   included) caps the model itself: a line costs about a kilobyte of it
   whatever its length, so 4 MiB of `A:` lines took a gigabyte. Past it
   nothing is parsed (`too-many-lines`, an `error`), as for `maxInputBytes`.
   Reading stops one line past the cap; the cards read until then are
   dropped, and with them every issue but those about the input as a whole.
   The card the cap cut is not decoded.
3. **Logical lines (unfold), version-agnostic.** Join a line starting with SP
   or HTAB to the previous one, dropping exactly one whitespace byte. Two
   extra rules, safe for every version:
   - previous logical line has `ENCODING=QUOTED-PRINTABLE` (or bare
     `QUOTED-PRINTABLE`) and ends with `=` → drop that `=` and append the
     next physical line verbatim, indented or not (AOSP writes `=\r\n` soft
     breaks with no indentation and, like RFC 2045 6.7, keeps a leading
     space on the next line as content). The soft break is consumed here,
     so `decodeQuotedPrintable` never sees one inside a logical line;
   - previous line has `ENCODING=BASE64|B` and the next non-empty physical
     line has no `:` and matches `[A-Za-z0-9+/=]+` → append (Outlook writes
     unindented base64). A blank line ends a base64 block (AOSP writes one);
   - previous line is `N`, `ADR` or `ORG` and the next physical line has no
     `:` at all, does not start with `#` and does not read as a property
     header (`NAME;` or `group.NAME;` then a `=` somewhere) → append with a
     warning (AOSP does this; Google exports have such breaks, `834;;;;`).
     A line that reads as a header is one folded inside its parameter list
     (RFC 9554 examples), so it starts a new property. Any other unindented
     line without `:` is reported and skipped by the lexer.
   An indented line with no line to continue (after a blank line, at the
   start of the input) is read as a line of its own, as AOSP does, with a
   warning (`orphan-continuation`): a fold broken by an editor must not
   pass as a property unnoticed. A line of spaces and tabs only is not one:
   the lexer's `invalid-line` is enough.
   The header these rules key on (property name, `ENCODING`) is read by the
   lexer of step 4 itself once the unfolder has found the first unquoted
   `:`, with the lexer's own quote rule, so the two never disagree on what a
   line is encoded as.
   A soft break directly followed by `BEGIN:`/`END:` is not joined (warning,
   on the line holding the `=`: the delimiter's line may belong to another
   card), so a truncated value cannot swallow a card delimiter.
   Unfolding on bytes reassembles multi-byte UTF-8 split by careless writers.
   Physical lines over `maxLineLength` are dropped with an `error`, and so
   are the indented continuations that follow them. When the over-long line
   continues a logical line (a fold, a soft break, unindented base64), that
   logical line is dropped with it rather than passed on truncated.
4. **Content-line lexing on bytes.** Group/name up to `;` or `:`; parameters
   up to the first **unquoted** `:`; never look at `:` in the value (URIs,
   `tel:`, Google's `http\://` escapes). Produce `RawLine { group, name,
   params: RawParam[] {name, values: Uint8Array[], bare}, value: Uint8Array,
   line }`; parameter values stay bytes because their charset is only known
   in step 6, and `bare` marks 2.1 words promoted to a named parameter. The
   value bytes are never trimmed (`VERSION: 3.0` is tolerated by the version
   check, not by the lexer). Empty parameters (`TEL;:`, AOSP's untyped
   phone) are skipped silently. Quoted param
   values kept whole; unquoted ones split on `,`. A bare parameter (no `=`)
   becomes `ENCODING` if `QUOTED-PRINTABLE|BASE64|8BIT|7BIT` (the versit
   `pencodingval` list; RFC 2426's `B` only counts as `ENCODING=b`, so a
   stray bare `B` cannot turn a value into base64), `CHARSET` if it looks
   like one, else `TYPE` (2.1 `knowntype` list, `PREF`, and `X-<label>`
   custom labels). Tolerate `[ws]` around `=` and `:`, a `,` used as
   separator in 2.1 (`LABEL;INTL;PARCEL,ENCODING=...`, the versit 2.3.2
   example), lowercase `type=`, repeated `type=` (Apple), and `TYPE="a,b"`.
5. **Card grouping.** `BEGIN:VCARD`…`END:VCARD` case-insensitive. Missing
   END → close at EOF with a warning. A 2.1 AGENT's nested vCard, either
   `BEGIN:VCARD` on the line after an empty `AGENT:` (the versit 2.5.4
   example) or `AGENT:BEGIN:VCARD` with the card continuing on the next
   lines (the versit 2.9 grammar) → the nested lines become the AGENT's raw
   text value (LF-joined) with an `info` (it is valid 2.1; the `android`
   profile reports the loss), and only their BEGIN/END are looked at, so the
   nested text raises no lexer diagnostics; any other nested BEGIN closes the
   current card with a warning. Lines outside cards → warning. Lines
   starting with `#` → skipped with an `info` (AOSP treats them as comments).
   VERSION anywhere in the card (2.1/3.0); missing → 2.1 if bare params or
   QP seen, else 3.0, warning. Mixed versions in one file are fine for us.
   VERSION lines are consumed here and never become properties: the first
   valid one is `card.version` (a group or parameters on it are dropped
   with an `info`, `version-extras-dropped`), an unknown or a second one
   is dropped with a warning. Each card records the line that closed it
   (its END, a nested BEGIN, or end of input), and once every stage has
   run, each issue whose line falls inside a card gets that card's index
   (`Issue.card`). This is done by line range rather than at the source
   because the line stage reports before cards exist and a line it dropped
   never reaches this step. One line is in two ranges, a nested BEGIN: it
   closes a card and opens the next. The range lookup gives it to the card
   it closed, so this step sets the index itself on the two issues it
   reports there: `nested-begin` (the card it closed) and
   `version-missing` (the card it opened).
6. **Version-aware value decoding.** With the version known:
   - params: decoded with the line's charset, 4.0 caret-decode; TYPE
     values split on `,` even when quoted (RFC 6350 section 8 writes
     `TYPE="work,voice"`) and lowercased except `X-` custom labels (Android
     shows their case) and the words of an `X-SOCIALPROFILE`, where Apple
     writes the service as the user typed it (`keepsTypeCase`, which
     the 3.0 writer follows too); param names uppercased; repeated
     params merged; empty values dropped;
   - value bytes: QP → bytes (accept QP in 3.0 too, AOSP does); base64 →
     bytes, which are the value itself (`binary`, mediaType from magic
     bytes, else `MEDIATYPE`, else the `TYPE` media name `JPEG`) for media
     properties, `VALUE=binary` and unknown properties, and a transfer
     encoding (versit 2.1) for everything else; then
     `TextDecoder(CHARSET ?? defaultCharset, {fatal})`; on a decode error
     retry with `windows-1252` and warn (Outlook); unknown CHARSET →
     default + warning. CHARSET and `defaultCharset` are ignored with an
     `info` when the input was text or UTF-16 (already UTF-8 by then),
     except CHARSET on a quoted-printable or base64 value: what those
     decode to is bytes in the declared charset whatever the file was
     (`=95=5C` is one Shift_JIS character). CHARSET is ignored on 4.0
     lines (RFC 6350 removed it);
   - typing: `VALUE` param, else registry default for property+version
     (a property outside its versions is read as in its last version, with
     an `info`), else `unknown` (raw text, escapes kept). `VALUE=text` never
     flattens a structured or list property. 3.0/4.0 TEXT values unescaped
     once (`\\ \, \; \n \N`; lenient `\x`→`x`, so `\:` works). 2.1 text is
     kept as written and only list splitting unescapes `\\ \; \, \:`, as
     AOSP does. Structured values split on unescaped `;`, list components
     on unescaped `,` (never in 2.1; ORG components are not lists, the
     registry flag `commaIsLiteral` handles it). URI values never split or
     unescaped, except Google's `http\://` which is repaired with a warning.
     Scalars (dates, offsets, numbers, booleans, language tags) that do not
     parse fall back to `unknown` with a warning, never an exception. A 2.1
     / 3.0 media property without ENCODING is read as `uri` when the text
     has a scheme (Thunderbird) with an `info`, else kept `unknown` with a
     warning. `CHARSET`, `ENCODING` and `VALUE` values are always ASCII.
   - dates: basic and extended ISO, `--MMDD`, `--MM-DD` (Android yearless),
     `--MM`, `---DD`, `YYYY-MM`, `YYYY`, times with zones; original string
     kept. Apple's 1604 placeholder year and `X-APPLE-OMIT-YEAR` parse as
     written, the normaliser rewrites them. A date-only `REV` becomes
     date-and-or-time with a warning in 4.0 and an `info` before (RFC 2426
     allows a date there); a non-gregorian `CALSCALE` keeps the value
     `unknown` with an `info`.
7. **Output** `VCard` with `version` as read. Unknown properties are kept as
   `text` or `unknown` values, never dropped.

### Upgrade normaliser (2.1/3.0 → 4.0 semantics)

`upgradeTo40` is a pure function on the model (`upgrade/upgrade.ts`): the
input card is cloned, the standard rules run (`upgrade/rules.ts`), then the
vendor rules (`upgrade/vendor.ts`), then two finishing rules (canonical
`VALUE` parameter, N/ADR padding), and the version becomes 4.0.
Rules fire on the shape of a property, not on the card's version (the two
exceptions are the 2.1 text unescape and Google's 8th ADR component, which
in a 4.0 card is RFC 9554's room), so a 4.0 input with legacy shapes is
normalised too and running the function twice changes nothing: the second
pass reports no `info`. Each rule is a small function with unit tests.
Standard rules:

| 2.1 / 3.0 input                                 | 4.0 output                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| 2.1 `text` with `\\ \; \, \:`                   | unescaped (AOSP's set, never `\n`); AGENT text untouched              |
| a carriage return in a text, a list or a        | a line feed, `\r\n` being one: 4.0 has one line break in a text,      |
| component (`=0D=0A` in quoted-printable;        | `\n`. No issue, the text says the same. A text kept raw is left as    |
| decision of 2026-12-16)                         | it is                                                                 |
| `TYPE=PREF` / bare `PREF`                       | `PREF=1` unless a PREF exists, value removed from TYPE                |
| inline binary PHOTO/LOGO/SOUND/KEY              | `uri` value `data:<mediatype>;base64,...`, `VALUE=binary` gone        |
| TYPE media name (`JPEG`) on a media property    | removed; `MEDIATYPE=image/jpeg` unless a `data:` URI carries it       |
| `VALUE=` parameter                              | canonical: absent when the value kind is the property's 4.0           |
|                                                 | default, else set from the kind (`TZ:-0500` → `VALUE=utc-offset`,     |
|                                                 | bare text UID → `VALUE=text`); `URL`/`CID` spellings → `uri`          |
| UID text with a scheme (`urn:uuid:`)            | `uri` value; a bare UUID stays text                                   |
| `VALUE=CONTENT-ID:<id>`                         | `cid:id` URI (RFC 2392)                                               |
| LABEL property (an empty one is dropped, info)  | `LABEL=` param on the ADR with the same group, else the ADR with      |
|                                                 | the same TYPE set, else a new ADR with only LABEL (lossless)          |
| `\n` in a `LABEL=` param of ADR, however it     | a line break, with an `info`: RFC 6350 6.3.1 prints its example so,   |
| came there (decision of 2026-12-04)             | RFC 6868 says `^n`; no other `\x` is an escape in a parameter         |
| SORT-STRING                                     | `SORT-AS` on the first N without one; otherwise kept                  |
| AGENT (uri, or text with a scheme)              | `RELATED;TYPE=agent`                                                  |
| AGENT (inline vcard, free text)                 | kept as-is for `vCardProps`                                           |
| GEO `lat;lon` / `lat,lon`                       | `geo:lat,lon` URI; non-numeric or out of range kept (warning)         |
| TZ `-05:00` / `-0500`                           | `utc-offset` kept, `VALUE=utc-offset` (converter maps to Etc/GMT±n)   |
| CHARSET / ENCODING params                       | dropped silently: the parser already decoded the bytes                |
| CONTEXT param                                   | dropped (info)                                                        |
| NAME, PROFILE, MAILER, CLASS                    | kept as-is (end in `vCardProps`)                                      |
| ADR/LABEL TYPE `dom`/`intl`/`postal`/`parcel`   | kept in TYPE (end in `vCardParams.type`)                              |
| EMAIL TYPE `internet`                           | dropped (default); `x400` kept                                        |
| TEL TYPE `msg`/`bbs`/`modem`/`car`/`isdn`/`pcs` | kept in TYPE (→ `vCardParams.type`)                                   |
| ADR with 8 comps (Google, 3.0 cards only)       | 8th → `LABEL=` param; 7 comps kept; 9+ or LABEL taken: kept (warning) |
| N with 5 comps, ADR with 7 comps                | padded to 7 / 18 empty components (RFC 9554), silently                |

Vendor rules (`upgrade/vendor.ts`, on by default, individually testable).
This is where the "understand Android fields" requirement lives:

| Vendor property                                           | 4.0 output                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| `X-ANDROID-CUSTOM:vnd.android.cursor.item/nickname;`      | `NICKNAME`, plus `X-KIND=other|maiden|short|initials|custom` for types    |
| `<name>;<type>;<label>;...`                               | 2-5 and 0 (convert reads it into the vendor `kind`); the label of type 0  |
|                                                           | is the `X-ABLabel` of its group, as for a custom event or relation        |
|                                                           | (a label on another type than 0: dropped and quoted in the `info`)        |
| `.../contact_event;<date>;1;...` (anniversary)            | `ANNIVERSARY:<date>`, every row                                           |
| `.../contact_event;<date>;3;...` (birthday)               | `BDAY:<date>`, every row, beside a BDAY the card has                      |
| `.../contact_event;<date>;2|0;<label>;...`                | `X-ABDATE:<date>`, Apple's own property; type 0 with a label adds         |
|                                                           | `itemN.X-ABLabel:<label>` in a fresh group, as a relation does; a         |
|                                                           | label on another type, which Android does not show, is dropped and        |
|                                                           | quoted in the `info`; unparseable date: kept raw (warning)                |
| `.../relation;<name>;<type>;<label>;...`                  | `RELATED;VALUE=text;TYPE=<mapped>` (table below); type 0 adds             |
|                                                           | `itemN.X-ABLabel:<label>` in a fresh group, the Apple shape, so the       |
|                                                           | converter reads every relation label the same way; a label on another     |
|                                                           | type is dropped and quoted in the `info`                                  |
| other `X-ANDROID-CUSTOM` MIME types, unknown type numbers | kept raw (unknown type number: warning)                                   |
| `TYPE=X-OTHER` on an `ADR` (Android's Other type; on any  | `TYPE=other`, the word Apple's `Other` label becomes below: no label      |
| other property the word is a label like another)          | of the user, and both phones say it the same way                          |
| `ORG:<company>\;<department>` in a 2.1 card: a component  | `ORG:<company>;<department>`, split at the first `;` when a text and no   |
| that holds a `;` (AOSP escapes its own separator, unless  | space stands on each side of it, AOSP trimming both (`info`). A company   |
| the line is quoted-printable)                             | whose name holds such a `;` reads the same in Android's file: read as two |
| `X-AIM/X-MSN/X-YAHOO/X-ICQ/X-JABBER/X-SKYPE-USERNAME/`    | `IMPP;SERVICE-TYPE=<Name>:<scheme>:<handle>` (aim:, msnim:, ymsgr:,       |
| `X-SKYPE/X-GOOGLE-TALK/X-GTALK/"X-GOOGLE TALK"/X-QQ/`     | icq:, xmpp:, skype:, xmpp:, qq:, callto:), handle percent-encoded;        |
| `X-NETMEETING/X-TWITTER`                                  | `X-TWITTER` → `SOCIALPROFILE;SERVICE-TYPE=Twitter;VALUE=text`; a legacy   |
|                                                           | line whose account an IMPP of the card already holds (same service and    |
|                                                           | handle, or same scheme when the IMPP names no service) is dropped with    |
|                                                           | its own label, its TYPE and PREF going to that IMPP: Apple writes both,   |
|                                                           | and ICQ as `aim:`                                                         |
| `X-SIP:<addr>`                                            | `IMPP:sip:<addr>` (Android's 3.0 form)                                    |
| `X-SKYPE-PSTNNUMBER`                                      | `TEL;TYPE=x-skype`                                                        |
| `X-PHONETIC-FIRST/MIDDLE/LAST-NAME`                       | kept raw: both phones write the same three lines, so there is nothing     |
|                                                           | to lift, and `convert` reads them as the pronunciation of the name (M5)   |
| `X-ADDRESSBOOKSERVER-KIND` / `-MEMBER`                    | `KIND` (if none) / `MEMBER`                                               |
| `itemN.X-ABLabel:_$!<X>!$_`                               | built-ins → TYPE on the grouped property (`Home`→home, `Work`→work,       |
|                                                           | `Mobile`→cell, `Main`→main as Apple's own `type=MAIN`, `Other`→other as   |
|                                                           | its `type=OTHER` on TEL and ADR, `HomePage`→dropped); custom text kept    |
|                                                           | (→ `label` in convert); empty label dropped (Google); a label repeating   |
|                                                           | the IMPP SERVICE-TYPE dropped; a label whose group holds only raw `X-`    |
|                                                           | properties kept with them; a group with several non-empty labels has      |
|                                                           | none read                                                                 |
| `itemN.X-ABADR:us`                                        | `CC=US` on grouped ADR; not two letters: kept (warning)                   |
| `BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-15` / bare 1604      | `BDAY:--0415`; also on X-ABDATE and ANNIVERSARY; a flag whose year        |
|                                                           | does not match the value is left alone                                    |
| `itemN.X-ABDATE` + label `Anniversary`                    | `ANNIVERSARY`, every one; label `Other` → dropped, an X-ABDATE without    |
|                                                           | a label saying the same; either label stays when the group holds a        |
|                                                           | property that is no date, being that one's label as well;                 |
|                                                           | custom text kept with its X-ABDATE (→ the vendor Anniversary kind         |
|                                                           | and `label` in convert)                                                   |
| `itemN.X-ABRELATEDNAMES` + label                          | `RELATED;VALUE=text;TYPE=<mapped>` (same table as Android relations;      |
|                                                           | Google's `RELATIVE`, `REFERRED_BY`, `DOMESTIC_PARTNER` words too);        |
|                                                           | `Other` → no TYPE; custom text → `x-custom`, label kept                   |
| `X-SOCIALPROFILE;type=twitter;x-user=u:url`               | `SOCIALPROFILE;SERVICE-TYPE=Twitter;USERNAME=u:url` (`VALUE=text`         |
|                                                           | when the value has no scheme); `x-userid` and the like kept. The          |
|                                                           | service: the name of the six words Apple writes (`sinaweibo` is           |
|                                                           | `Sina Weibo`); any other word as typed (`YouTube`), or with a capital     |
|                                                           | first when it is all in one case, which is a writer's and no user's       |
| `IMPP;X-SERVICE-TYPE=Skype`                               | `IMPP;SERVICE-TYPE=Skype`                                                 |
| `X-ABShowAs:COMPANY`                                      | `KIND:org` (dropped when KIND:org exists, kept beside another KIND)       |
| `X-WAB-GENDER` (1 female, 2 male), `X-GENDER` words       | `GENDER` (if none); `0`/empty kept silently, other values kept (warning)  |
| `X-MS-*`, `X-ABUID`, `X-ACTIVITY-ALERT`, others           | untouched (lossless via `vCardProps`); revisit after fixtures             |

Relation mapping (`upgrade/relations.ts`, exported as `RELATION_MAPPINGS` with
`relationMappingForAndroid` / `relationMappingForLabel`, shared by the Android
and Apple rules, the converter and the export profiles):

| Android type / Apple label                     | RELATED TYPE (4.0)   | JSContact relation key                 |
| ---------------------------------------------- | -------------------- | -------------------------------------- |
| 3 child / Child                                | `child`              | `child`                                |
| 6 friend / Friend                              | `friend`             | `friend`                               |
| 9 parent / Parent                              | `parent`             | `parent`                               |
| 14 spouse / Spouse                             | `spouse`             | `spouse`                               |
| 8 mother / Mother                              | `x-mother`           | `remileduc.github.io:mother`           |
| 5 father / Father                              | `x-father`           | `remileduc.github.io:father`           |
| 2 brother / Brother                            | `x-brother`          | `remileduc.github.io:brother`          |
| 13 sister / Sister                             | `x-sister`           | `remileduc.github.io:sister`           |
| 4 domestic partner / DOMESTIC_PARTNER (Google) | `x-domestic-partner` | `remileduc.github.io:domestic-partner` |
| 10 partner / Partner                           | `x-partner`          | `remileduc.github.io:partner`          |
| 1 assistant / Assistant                        | `x-assistant`        | `remileduc.github.io:assistant`        |
| 7 manager / Manager                            | `x-manager`          | `remileduc.github.io:manager`          |
| 11 referred by / REFERRED_BY (Google)          | `x-referred-by`      | `remileduc.github.io:referred-by`      |
| 12 relative / RELATIVE (Google)                | `kin`                | `kin`                                  |
| 0 custom / free label                          | `x-custom`           | `{}` + vendor `label`                  |

Issues: every semantic rewrite is an `info` naming the source line and
`group.NAME`, so the UI can list what changed; a `warning` means the input
was malformed and a rule could not apply (the property is kept as written).
Nothing is reported for what the normaliser keeps on purpose (unmapped
vendor properties), for dead transport parameters, or for
padding: those are not changes of meaning, and a Pixel export would
otherwise drown the useful infos under one `CHARSET dropped` per line.
The version is `card.version`, set to 4.0. The parser never leaves a
VERSION property; one in a hand-built model is dropped first, with an
`info` (`version-dropped`), because the writer refuses it.
Issues are capped per code like the parser's, and messages quote values
through `excerpt`. Rules index groups and candidate ADRs once per card
(a group's members, its label and first ADR are found once, never per
property), so a 20 000-row card upgrades in well under a second whether
its rows sit in 20 000 groups or in one (two tests keep it so).

### Writer

- Engine + per-version syntax table (`write/v30.ts`, `write/v40.ts`,
  contract in `write/syntax.ts`). The engine emits `BEGIN:VCARD`, `VERSION`,
  then properties in model order (VERSION is the requested version whatever
  `card.version` says; a VERSION property in a hand-built model is left
  out with an error like BEGIN and END), then `END:VCARD`, CRLF, no BOM,
  property and parameter names
  uppercased (Android compares case-sensitively), `CHARSET`/`ENCODING` from
  the model never written. The `VALUE` parameter is derived, not copied:
  absent when the kind is the property's default in the target version,
  the version's token otherwise; a property the registry does not know
  has no default, the reader typing it under a stated `VALUE` only, so
  a typed value says its own there, a text included (2026-12-16); an
  `unknown` value keeps what was declared, `binary` needs none. It is
  written first, so the same model gives the same text whether or not it
  declared one.
- **3.0 syntax**: `TYPE=a;TYPE=b` repeated (never comma-joined: AOSP 3.0
  reads both, Apple writes repeated) and uppercased except `X-` labels
  (AOSP uppercases before matching, Android shows custom labels as
  written) and the words of an `X-SOCIALPROFILE`, written as held
  (Apple shows the service of a profile as typed); `PREF=1` only as a
  last `TYPE=PREF` (uppercase, AOSP checks
  case-sensitively; last is where Apple puts it; any other rank is dropped
  with a `pref-not-in-30` warning since marking every rank would make them
  all preferred, and the profile decides which properties carry PREF);
  `binary` values as `ENCODING=b;TYPE=JPEG`
  (the legacy word, or the full media type when none exists) folded at 75
  with leading space; `data:` URIs on PHOTO/LOGO/SOUND/KEY are decoded back
  to `binary` by the table, `MEDIATYPE` on a media property becomes the
  `TYPE` word; only `TYPE`, `VALUE`, `LANGUAGE`, `CALSCALE` (Apple writes
  it on `X-ALTBDAY` in 3.0) and `X-` parameters are written, every other
  4.0 parameter is dropped with a `param-not-in-30` warning (iOS hides a
  card whose PHOTO carries one); a parameter value holding a quote or a
  control character, which RFC 2426 cannot escape, is dropped with a
  `param-value-not-in-30` warning; exactly 5 N and 7 ADR components (Apple
  drops cards when a fold lands in an empty 4.0 tail; RFC 9554 says the
  extra components repeat what the first ones hold; a non-empty extra one
  is a `components-not-in-30` warning); extended ISO dates and
  offsets (`1985-04-12`, `-05:00`, a bare `10:22:00` for a time), 3.0
  `VALUE` tokens `date` / `time` / `date-time` by shape; RFC 6350-only
  shapes (`--04-12`, truncated times) are written as our parser reads them,
  phones read none of them and the profile must map them (Apple's
  `X-APPLE-OMIT-YEAR`); escaping `\\ \, \; \n`; no CHARSET. The two other
  values the normaliser lifts to URIs go back to their 3.0 shape like
  media do: `UID` is text and `GEO` is `lat;lon` (a `geo:` URI with an
  altitude or parameters stays `VALUE=uri`), so 3.0 → upgrade → 3.0 gives
  the lines it was given. `SORT-AS` does not: emitting a `SORT-STRING`
  property is the profile's call, the table only drops the parameter
  (`param-not-in-30`).
- **4.0 syntax**: caret encoding, quoted params, comma lists, `PREF=n`,
  components as held (the normaliser pads to 7/18), basic ISO dates,
  `data:` URIs, `JSCOMPS` etc. passed through. A parameter value holding
  a control character caret encoding has no form for is dropped with a
  `param-value-not-in-40` warning, as the 3.0 table does, so an N never
  goes with its SORT-AS.
- Parameter values are quoted when they hold `;` `:` `,` or start or end
  with whitespace (readers trim unquoted values); a parameter with no
  non-empty value is skipped. Names, groups and parameter keys are
  normalised (upper, lower, upper) once before the tables see them, so a
  hand-built lowercase key cannot bypass a table; the name grammar is the
  lexer's. Lone surrogates become U+FFFD. `version`, `foldAt` and
  `blankLinesBetweenCards` are validated up front (`RangeError`): they
  come from settings at runtime.
  Lines always end in CRLF; there is no line-ending option (decision of
  2026-11-09). Every loss the version forces is a `warning` in `issues`,
  with the `card` index and `group.NAME`, capped per code like the
  parser's.
- Folding at 75 **octets** via `TextEncoder`, never splitting a UTF-8
  sequence or a `\` escape; base64 valid by construction (invalid base64
  aborts an entire Android import). Known limit: a `foldAt` shorter than
  `group.NAME;PARAM` lets a fold land before the first `=`, and the
  unfolder's N/ADR/ORG tolerance then joins that first line to the
  property above; impossible at 75 for any real name.
- The writer never throws on a property, only on options and on a card
  that is no object with a `properties` array (a `TypeError`: no tool
  writes one, and a guard would need an issue code of its own). A property
  no line can hold is left out and reported as an `error`
  (`property-not-written`, with the card index, the index of the
  property in that card (`propertyIndex`) and `group.NAME` as the caller
  wrote them, the three the warnings carry), and every other property
  and card is written: `binary` in 4.0 (the input is a card in 4.0
  semantics; a parsed 2.1 card must go through `upgradeTo40` first or its
  escapes are doubled), a `TYPE` value holding a comma (readers split it
  even when quoted), a date shape outside the grammar or a float that is
  not finite (the formatters' `RangeError`), an integer that is not safe,
  a property, group or parameter name outside `[A-Za-z0-9-]` (the reader
  keeps `TEL;a_b=1:3` and `it_em.TEL:4` without an issue), `BEGIN`/`END`/
  `VERSION` as a property, a line break in a value that has no escape
  for one (a URI; a raw `unknown` value gets `\n`, since only decoded
  quoted-printable puts a real one there), a value without the fields of
  its kind (the `TypeError`). So nothing the parser and the normaliser
  produce can abort an export, and `convert` needs no validator of its
  own before calling the writer. A missing FN is not checked here: 2.1
  cards legally lack one, and `convert` always builds it.

### Human-readable output rules

The files are meant to be opened in a text editor as much as in a phone.

| Rule                                                      | Why it is safe                                                               |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Raw UTF-8 text, never `ENCODING=QUOTED-PRINTABLE`, never  | 3.0 and 4.0 are UTF-8 by definition; AOSP decodes 3.0 values as UTF-8 by     |
| `CHARSET=`                                                | default (`DEFAULT_IMPORT_CHARSET`); Apple writes raw UTF-8 itself            |
| Escape only what the version requires (`\\ \, \; \n`);    | RFC 2426/6350; AOSP and Apple unescape these                                 |
| never escape `:`                                          |                                                                              |
| Canonical property order per card: FN, N, NICKNAME,       | Importers do not care about order; humans do. PHOTO's base64 block goes last |
| GRAMGENDER and PRONOUNS, ORG and its TITLE and ROLE, TEL, | so the readable fields are at the top of each card; a KEY, a LOGO and a      |
| EMAIL, ADR, URL and CONTACT-URI, IMPP and SOCIALPROFILE   | SOUND may be such a block too, and stand before it                           |
| (X-IM on a phone), LANG, CALURI/FBURL/CALADRURI, BDAY and |                                                                              |
| events, relations, EXPERTISE/HOBBY/INTEREST, NOTE,        |                                                                              |
| CATEGORIES, KIND, MEMBER, LANGUAGE, SOURCE and            |                                                                              |
| ORG-DIRECTORY, UID, CREATED, REV, PRODID, X-*, KEY, LOGO, |                                                                              |
| SOUND, PHOTO                                              |                                                                              |
| Fold only lines longer than 75 octets; when a space falls | Folding is mandatory in Apple's reader for PHOTO and expected by the RFC;    |
| inside the window, break before it (unfold removes the    | short lines are never touched; a `foldAt: 'none'` option exists for          |
| CRLF + one whitespace, so the text reads naturally)       | people who prefer long lines, off by default                                 |
| No blank lines between cards by default;                  | AOSP skips blank lines before `BEGIN:VCARD` in every version; Apple's        |
| `blankLinesBetweenCards` (0..9) opts in for a reader who  | tolerance for anything between cards is unverified, so the `apple`           |
| wants to see where one card ends                          | profile must leave it at 0                                                   |
| `UID`/`REV` written once, at the end, not interleaved     | Easier to skim; both phones ignore or accept them anywhere                   |
| JSON export: `JSON.stringify(cards, null, "\t")` with a   | JSContact says key order is irrelevant; a stable order diffs well in git     |
| stable key order (`@type`, `version`, `uid`, `name`, …,   | and reads top-down                                                           |
| `vCardProps`, `media` last)                               |                                                                              |

The only non-readable content left is base64 photo data, which no importer
accepts in any other form.

### Tests

- Unit tests per utility with RFC examples.
- Golden tests: every `fixtures/**/*.vcf` parsed; model compared to a
  reviewed `*.model.json`; `parse → serialize(4.0) → parse` stable for 4.0
  inputs; `parse → upgrade → serialize → parse → upgrade` idempotent for
  2.1/3.0 inputs (model equality modulo source lines, date spelling, the
  derived `VALUE` parameter and CRLF inside text; text equality for both
  versions, our own output re-reads with no new warning).
- Hostile inputs: 100 MB line, binary garbage, truncated base64, lone
  surrogates, mixed line endings, missing END, nested BEGIN, BOM, UTF-16.

Package 2: `@vcards-io/jscontact`
---------------------------------

Purpose: JSContact 2.0 types, validator, Id/uid helpers, JSON Pointer +
PatchObject utilities, the project's vendor extension definitions, the
reader and writer of the JSON backup format, and (milestone 4.5) card
matching, structured diff and merge. No runtime dependency, and none on
`@vcards-io/vcard`: `convert` is the only package that sees both.

### Types (`types.ts`, `enums.ts`)

Hand-written interfaces for every RFC 9553 object (Card, Name,
NameComponent, Nickname, Organization, OrgUnit, SpeakToAs, Pronouns, Title,
EmailAddress, OnlineService, Phone, LanguagePref, Calendar,
SchedulingAddress, Address, AddressComponent, CryptoKey, Directory, Link,
Media, Anniversary, PartialDate, Timestamp, Note, Author, PersonalInfo,
Relation, Resource, JCardProp) plus RFC 9555 fields (`vCardProps`,
`vCardParams`, `vCardName`). `types.ts` holds no runtime code. Every enum
is an `as const` array in `enums.ts` with a derived union type
(`CARD_VERSIONS`, `CARD_KINDS`, `NAME_COMPONENT_KINDS`,
`ADDRESS_COMPONENT_KINDS`, `PHONE_FEATURES`, `CONTEXTS`,
`ADDRESS_CONTEXTS`, `MEDIA_KINDS`, `CALENDAR_KINDS`, `DIRECTORY_KINDS`,
`PERSONAL_INFO_KINDS`, `PERSONAL_INFO_LEVELS`, `RELATION_TYPES`,
`GRAMMATICAL_GENDERS`, `PHONETIC_SYSTEMS`, `TITLE_KINDS`,
`ANNIVERSARY_KINDS`, `LINK_KINDS`), in the order the RFC text lists the
values, which is the order of a dropdown. Vendor properties pass through a
pattern index signature, `` [vendor: `${string}:${string}`]: unknown ``,
not a plain string one: `example.com:x` is accepted and a misspelt
standard name in an object literal does not compile. A registered
property this version does not know has no colon and no type; it is kept
at runtime, and the validator says nothing of it.

What the types settle:

- An enumerated property is `Kind | VendorExtension` (the pattern above):
  a vendor value is accepted anywhere, an unknown or miscased word is a
  compile error.
- A set (`contexts`, `features`, `relation`, `members`, `keywords`) maps
  its keys to `true`, not to `boolean`: the RFC says "MUST be true" for
  four of the five and nobody writes `false`. `FlagSet<Value>` is the map
  over the standard keys and the vendor pattern.
- `uid` is optional (RFC 9982); that "1.0" requires it is checked nowhere.
- `Timestamp` has a mandatory `"@type": "Timestamp"`, since
  `Anniversary.date` defaults to PartialDate: the union narrows on it.
  Every other `@type` is optional, `Card`'s excepted.
- `Resource` is the common base of Calendar, CryptoKey, Directory, Link
  and Media, which narrow `@type` and `kind`; CryptoKey has no registered
  kind, so only a vendor one.
- "At least one of" and the other cross-field rules stay optional
  properties with a one-line comment: unions for them make every edit in
  the UI a type puzzle. The validator does not check them either, so code
  reading a Card copes with a Name that has neither `full` nor
  `components`.
- `Nickname` declares the project's `remileduc.github.io:kind` with its
  values, so the converter and the UI read it typed.
- Address, Anniversary, Nickname and Relation declare the project's
  `remileduc.github.io:label`, a string: the four objects a phone labels
  and RFC 9553 gives no `label`.

### Vendor extensions (`vendor.ts`)

`VENDOR_PREFIX = 'remileduc.github.io:'` and the extra values the phone
dialects need, so the UI can offer them in dropdowns and the profiles can
map them back:

| Extension                              | Where             | Values                                           |
| -------------------------------------- | ----------------- | ------------------------------------------------ |
| `remileduc.github.io:kind` on Nickname | Nickname object   | `maiden`, `short`, `initials`, `other`, `custom` |
| `remileduc.github.io:label`            | Address,          | free text: the custom label of the phone         |
|                                        | Anniversary,      | (Android `ADR;TYPE=X-Chalet`, a custom nickname  |
|                                        | Nickname,         | or relation, Apple `X-ABLabel`)                  |
|                                        | Relation          |                                                  |
| `remileduc.github.io:builtinLabel`     | every object that | the word of Apple's own list the label was read  |
|                                        | has a label       | from (`_$!<Son>!$_` in its files), which an      |
|                                        |                   | iPhone shows in its language: it says so of the  |
|                                        |                   | label it equals, and of no other                 |
| vendor relation keys                   | Relation.relation | the nine vendor keys in the relation table above |
| `remileduc.github.io:other`            | Anniversary.kind  | a date that is no birth, death or wedding:       |
|                                        |                   | Android "other" and custom events, Apple         |
|                                        |                   | `X-ABDATE`                                       |

The vendor relation names are listed here bare (`VENDOR_RELATIONS`:
`mother`, not the whole key); the vcard relation table only knows the
`x-<name>` TYPE words, and `convert` maps `x-<name>` to
`remileduc.github.io:<name>` and back (a test in `convert` holds the words
of the two libraries together, relations and nickname kinds, since they do
not see each other). `NICKNAME_KIND` is the property name,
`NICKNAME_KINDS` its values, `VendorKey<Name>` the type of a prefixed
name. `VENDOR_LABEL` is the one label property of the four objects that
have no standard `label`; the others keep theirs, so a label is `label` or
`VENDOR_LABEL`, never both. `BUILTIN_LABEL` stands right after either, in
the table of the properties as in a backup. The label stays the word,
`Son`, for a list as for an Android file, and the form is the export's to
write. The member holds the word and not a flag, so that it says nothing
of a label that was typed over since, by an editor, by a merge that took
the label of the other side or by a localization: no code that changes a
label has to know it (2026-12-22).
`ANNIVERSARY_OTHER` is the one Anniversary
kind of the project (decision of 2026-12-03, built in checkpoint 4 of M4):
the fixtures showed the "other" and custom events of the phones matter.
Nothing else: `X-MS-*` stays in `vCardProps` until fixtures show it
matters, and `X-PHONETIC-*` needs no extension: from M5 it is the
`phonetic` of the components of the name (Package 3, "Phonetic names of
the phones").

### Validator (`validate.ts`)

```ts
validateCard(value: unknown): ValidationResult  // { card: Card | null; issues: CardIssue[] }
// CardIssue = { severity: 'error' | 'warning' | 'info'; code: CardIssueCode; message: string; path: string; card?: number; input?: number }
// path = JSON Pointer from the Card root, '' for the Card itself
// card = the input typed as Card when no issue is an `error`, else null
```

The runtime form of `types.ts`, and no more: a value it accepts can be
read as the `Card` the types describe. It is not an RFC 9553 conformance
checker (decision of 2026-11-22). JSContact is this project's internal
model: a Card comes from our converter, from our editor or from a backup
we wrote. Hence three callers, the converter on its own result, the
editor on Save and `parseCards`, which all ask the same question:
would our code misread this value? What the RFC calls invalid and our
code reads without harm is accepted, kept and written back, so that a
backup is never refused for a rule nothing here depends on, be it broken
by a hand, by another tool or by an older version of this one.

Hand-written: a walk over the property table of `schema.ts`, which says
what JSON type each property holds, and over its `MANDATORY` list. Every
issue it raises is an `error` with one of the twelve codes of
`VALIDATION_ISSUE_CODES`, named in brackets here (past the cap of a
code, the `issues-truncated` warning joins them). It reports:

- a value that is no JSON object where one is expected: the Card itself
  (`card-not-an-object`), any other (`property-wrong-type`);
- `@type`: missing on the Card (`property-missing`); not "Card" on it
  or, elsewhere, when set, not the type the property holds, a case
  variant and "Resource" included (`at-type-mismatch`). `Anniversary.date`
  is read as the type its `@type` names, a PartialDate when it has none
  or one it should not have;
- `version` missing (`property-missing`), not a string
  (`property-wrong-type`) or not in `CARD_VERSIONS`
  (`version-unsupported`): another version may be another model;
- a known property of the wrong JSON type (`property-wrong-type`):
  string, boolean, UnsignedInt (a non-negative safe integer), object,
  array, map. `null` is no value;
- a set (`contexts`, `features`, `relation`, `members`, `keywords`)
  holding anything but `true` (`set-value-not-true`): code listing its
  keys would read a `false` entry as set;
- a mandatory property that is missing (`property-missing`): the ones
  `types.ts` declares without `?`;
- an Id outside its alphabet or its length (`id-invalid`), as a key of
  an Id map and in `Title.organizationId`: Ids are written as they are
  into patch paths. Whether `organizationId` names an
  organization of the Card is not looked at;
- the shape of `vCardProps`: an array, each entry a jCard property or
  else `jcard-prop-invalid`, once per entry (a name, parameters as
  `vCardParams` holds them, a type, at least one value, each a string, a
  number, a boolean or a list of such); of `vCardParams` (strings or
  lists of strings) and of `localizations` (language to object), both
  `property-wrong-type`;
- `remileduc.github.io:kind` of a Nickname and `remileduc.github.io:label`
  of an Address, an Anniversary, a Nickname or a Relation that is no
  string: the vendor properties `types.ts` declares, so the ones in the
  table;
- hostile input, reported and never thrown: more than `MAX_CARD_DEPTH`
  levels of nesting, 64 with the Card (`card-too-deep`; the types need
  eight), more than `MAX_CARD_NODES` members in all, 100 000
  (`card-too-large`), a member whose JSON Pointer from the Card has more
  than `MAX_PATH_LENGTH` UTF-16 code units, 1024 (`card-too-large` too,
  at the object holding it: every issue about a member holds that path,
  and a thousand per code are kept), an own `__proto__` key
  (`prototype-key`). The three caps are constants of `validate.ts`, not
  exported;
- what is no JSON value (`value-not-json`): `undefined`, the hole of a
  sparse array, `NaN` and the infinities, a bigint, a function, a
  symbol. Code can write them all, and JSON text the infinities
  (`1e999`). `JSON.stringify` drops the first, writes `null` for the
  numbers and throws on a bigint, so the Card written would not be the
  Card read.

These last two bullets are a first pass over the whole value, vendor
values and patches included, before the types are looked at: whatever a
Card holds is later cloned, stored and given to `JSON.stringify`, which
recurse. A cap ends the validation where it is met. A value that is no
JSON is reported wherever it is, and the types are then not looked at:
the walk over the table relies on arrays without holes. The pass tells
by `typeof`, so an object that is no plain one (a Date, a Map) is taken
for the JSON object it is not.

The `card` of the result is the value given, not a copy, and nothing is
changed in it.

It does not look at: unknown and miscased properties, enum values,
reserved names (`extra`, the three of RFC 9610), vendor name syntax,
formats (UTCDateTime, URI, addr-spec, language tag, time zone, country
code), ranges (`pref`, `listAs`, month and day), calendar validity, or
any rule between properties ("at least one of", separators, `sortAs`,
`members` and `kind`, `uid` in "1.0"). `docs/jscontact-constraints.md`
lists every rule of the RFC with what becomes of it; the formats and
ranges are the converter's and the editor's to get right and an export
profile's to report.

Nor does it apply the patches of `localizations`: a broken translation
does not make the Card unreadable. `applyPatchObject` and `localize`
report a patch that cannot apply, and whoever reads the Card `localize`
returns passes it through `validateCard` first, since a patch may set a
value of the wrong type.

It follows the conventions the vcard package settled, with its own types
since it cannot import them:

- **A value outside its list is normal.** An enumerated property holds a
  string and the validator asks no more: a later minor version of
  JSContact may register new values (RFC 9553 section 1.9), and such a
  Card must still load. So a Card typed `Card` can hold a word its union
  does not list, exactly as it can hold a vendor value, and code reading
  an enumerated property asks "is it in my list" (`isListed`, below),
  never "does it have a colon". Whatever is not listed takes the same
  path as a vendor value: kept, shown as it is, and reported as a loss by
  a profile that cannot write it.
- **Codes.** `CardIssueCode` is the union of exported `as const` lists;
  every check reports through a helper typed with its list, a test checks
  that every code is raised, and issues are capped at 1000 per code, then
  one `issues-truncated` warning. `convert` wraps a `CardIssue` into
  its own `Issue` when it validates a result. `CardIssue`, the collector
  with its cap, `COMMON_ISSUE_CODES` and `PATCH_ISSUE_CODES` exist since
  checkpoint 2 (`issues.ts`, `issue-codes.ts`), the patch code being the
  first to report; `VALIDATION_ISSUE_CODES` is the validator's list and
  `BACKUP_ISSUE_CODES` the one of `parseCards`. The cap is a
  constant: no caller needs another, so there is no options argument.
- **Hostile input.** Pointer and patch code walks own properties only and
  never assigns a `__proto__` key. Lookups keyed by input are `Map`s or
  `Set`s.

### Utilities

- `newUid()` → `urn:uuid:` + `crypto.randomUUID()`, for the app: no
  library function calls it. `nextId(card, collection)` → the smallest
  `<prefix><n>` not in use in the Card (`tel1`, `tel2`), in use being
  what `renameId` reads: an Id only a patch or a Title names is skipped
  (since 2026-12-13; it took a map and a prefix before, and gave such an
  Id). Ids are never random: converting the same file twice gives the
  same Card, the fixture snapshots are stable and the JSON export reads
  well. It reads the Card and scans from 1 on every call, which suits
  the editor (one entry at a time); the converter and the merge number
  many entries from a counter of their own (Package 3, step 3; "Match,
  diff, merge"). All three take the prefix from `ID_PREFIXES`, one short
  word per Id map (`phones` → `tel`, `IdCollection` the type of its
  keys; `pronouns` is the map of `speakToAs`): the table is here and not
  in `convert` since 2026-12-04, the merge being in this package. It is
  exported for the siblings, without a stability promise, and no code
  reads a map back from an Id. Every prefix is lowercase letters, which
  a test holds the table to: an object lists its digit-only keys in
  numeric order before the others, so `1`, `2`, `10` would not stay in
  the order the phone gave. `isId(value)` says whether a string is an Id
  (1 to 255 of `A-Za-z0-9`, `-`, `_`): the validator asks it of every
  key of an Id map.
- `isListed(list, value)`: type guard, true when `value` is one of an
  `as const` list. The one way to read an enumerated property, see "A
  value outside its list is normal" above.
- **Id references** (milestone 4.5, with the merge that needs them;
  built 2026-12-10). An Id is named from two places:
  `Title.organizationId`, and the paths of `localizations` patches
  (`phones/tel1/label`, `speakToAs/pronouns/pron1`).
  `renameId(card, collection, from, to)` gives an entry another Id,
  where it stands in its map, and rewrites both: the `organizationId`
  of every Title, one a patch writes included, and the patch paths at
  or under the entry.
  `removeEntry(card, collection, id)` deletes an entry, each
  `organizationId` naming it and the patches at or under its path. Both
  change the Card in place and answer `false`, nothing changed, when
  they cannot, as `jsonPointer.set` does: no entry of that Id in the map
  of the Card, or for a rename a `to` that is no Id, is `__proto__`, or
  is in use, `from` itself included. `collection` is a key of
  `ID_PREFIXES`: the seventeen Id maps of a Card and `pronouns`, which
  is `speakToAs.pronouns`; any other string is `false` too, a caller may
  have read it off a path. The editor deletes through `removeEntry`
  only: the validator does not look for a dangling reference, and since
  `nextId` gives a freed Id to the next entry added, it would then bind
  to an unrelated one. What else a Card names things by (groups,
  `ALTID`, `PID`) is not followed: "Match, diff, merge", Not followed.
  - **What a patch writes.** A patch above an entry holds Ids in its
    value: `phones` or `speakToAs` writes the map whole, `titles/t1` a
    Title, `titles` all of them. The keys of such a map and the
    `organizationId` of such a Title are Ids of the Card and follow as
    its own do, else a Card would read in French with the Ids it had
    before the rename, or with the entry `removeEntry` took out. One
    case is not a deletion: a patch `titles/t1/organizationId` that
    says the Id removed becomes `null`, since without it the language
    would read the organization the Title of the Card names.
  - **In use.** An Id is in use when the map of the Card or one a patch
    writes has it, when a patch path names it (a patch may add an entry
    the Card does not have), or when an `organizationId` says it, with
    no such organization: the entry renamed to it would be bound to
    that Title.
  - **Where it stands**, but for an Id of digits only: an object lists
    such keys first, in numeric order, wherever they are added. It is
    why `nextId` numbers after a prefix; a Card from elsewhere may have
    a `1`.
  - **What is left as it is.** A map that lost its last entry stays,
    empty: a patch may still add to it. So does a PatchObject that lost
    its last patch: the Card still has that language. `normalizeCard`
    leaves an empty map out of a backup only when the Card has no
    language at all, so one such PatchObject keeps them in. A patch key
    that is no JSON Pointer is not read.
  - **`renameIds(card, collection, ids)`**, internal (`ids.ts`, not in
    `index.ts`), is the rename of a whole map at once, `ids` giving the
    new Id of each entry renamed: all or nothing, `false` when two Ids
    in use would be one. It also renames an Id only a patch or a Title
    names. `renameId` is its case of one entry of the map. An object
    the Card holds twice (one PatchObject for two languages, which
    `structuredClone` and IndexedDB keep) is renamed once. Two more are
    internal, for the alignment (checkpoint 2): `idsInUse(card,
    collection)`, the Ids "in use" above, those of the entries of the
    Card first, and `idMapOf(card, collection)`, the map itself.
- `jsonPointer.parse/escape/get/set/remove`: RFC 6901 over JSON values.
  `parse` gives the tokens, or `undefined` for a string that is no
  pointer; `get` gives `undefined` for what is not there; `set` and
  `remove` change the value in place and answer `false` when they cannot.
  A token names an own property or an existing array element (no `-`, no
  leading zero, never `length`), so no pointer reaches a prototype. `set`
  adds or replaces an object property and replaces an array element; it
  creates no parent, adds no array element and refuses a `__proto__` key.
  `remove` on an array closes the gap. Nothing throws on a JSON value; on
  a frozen object `set` and `remove` throw as any assignment does.
- `applyPatchObject(target, patch)` → `{ patched: T | null; issues }`:
  section 1.4.3 on a copy, `target` left untouched and `patched` sharing
  nothing with it or with the patch. Every patch is checked before any is
  applied and every invalid one is reported; one is enough for `patched`
  to be `null`. The codes are `PATCH_ISSUE_CODES`, all errors (past the
  cap of a code, one `issues-truncated` warning joins them):
  `patch-target-not-an-object`, `patch-not-an-object`,
  `patch-pointer-invalid`, `patch-parent-missing`, `patch-array-append`,
  `patch-array-index-missing`, `patch-array-index-null`,
  `patch-prototype-key`, `patch-value-undefined`,
  `patch-prefix-conflict`. The `path` of an issue points into the
  PatchObject (`/` and the escaped key). `-` is refused as an array index
  only: in an object it is a name, and a valid Id. A value of `undefined`,
  which only code can write, is refused: it is no JSON value. Whether a
  value suits the property it is set on is not checked here: whoever
  reads the patched Card validates it first.
- `localize(card, lang)` → `{ card: Record<string, unknown> | null;
  issues }`: section
  2.7.1. The tag is compared without case and the first key that matches
  wins; the result is a copy without `localizations`, patched, its
  `language` set to the tag as the Card writes it (whatever the patch says
  of `language`). A Card with no patch for the language is returned
  itself, not a copy. A patch on `localizations` or inside it is
  `patch-targets-localizations`; a Card that is no JSON object is
  `patch-target-not-an-object`. Issue paths start at the Card:
  `/localizations/<tag>/<escaped key>`. The result is not validated and
  not typed a Card: a patch may set any value anywhere, so the caller
  gets a Card from `validateCard`, not from a cast.
- `jsonEqual(a, b)`: deep equality of JSON values, key order ignored.
- The copy (`cloneJson`, internal), `jsonEqual`, the pointer and the patch
  code loop where they could recurse: `JSON.parse` accepts a nesting that
  `structuredClone` and any recursive walk answer with a `RangeError`.
- `cardDisplayName(card)`: the first that is not blank of `name.full`,
  the name components, the preferred nickname, the name of an
  organization, a job title (a Title of kind `title`, not `role`), the
  preferred phone, the preferred email, else "(no name)". It is what
  Android shows: `ContactsContract.DisplayNameSources` ranks the
  structured name 40, the nickname 35, the organization 30, the phone 20,
  the email 10, and an organization answers with its company, else its
  job title, never its department. "Preferred" is the lowest `pref`, none
  being last (section 1.5.3) whatever number another entry has, then map
  order. Ordered components are joined as section 2.2.1.2 says (separator
  components verbatim, else `defaultSeparator`, a space when the Name has
  none; a blank component is skipped; separators alone are no name and
  the next source answers); components in no stated order are read title,
  given, given2, surname, surname2, generation, credential, with spaces:
  no script detection, so a CJK name without `full` reads given name
  first. It expects a Card the validator accepted: a value of the wrong
  JSON type makes it throw.
- `normalizeCard(card)`: a copy as the JSON export writes it. In every
  object `@type` first, then the properties in the order RFC 9553 defines
  them, `vCardName` and `vCardParams`, then the properties this version
  does not know (vendor ones included) by name; in a Card `media` goes
  last of all, as PHOTO does in a `.vcf`. The Nickname kind and the label
  of this project are in the table, so they close the properties of their
  object, the kind before the label. A property that is an empty map
  (`phones: {}`, `contexts: {}`, `vCardParams: {}`) is left out, unless
  the Card has localization patches: one may land in an empty map
  (`titles/t1` needs `titles`), so such a Card keeps them all. Not
  touched: the order of map entries, sets and arrays (an Id map is in the
  order the phone listed it), an empty object that is an entry or a plain
  object (`relatedTo: { uid: {} }` is a relation), `vCardProps`, unknown
  and vendor values, and the patches of `localizations`, which are data
  for another object.
- `schema.ts` (internal): `PROPERTIES`, the properties of each of the 28
  object types in RFC order with the shape of what each holds: a
  `string`, a `boolean`, an `unsignedInt`, an `id`, the `jCardProps`; a
  map of values (`set`, `strings`, `params`, `patches`); one object, a
  list or a map of objects, the map keyed by Id unless it says `keys:
  "string"` (`relatedTo`). `MANDATORY` lists the properties each type
  requires, apart from the table since the five resource types share
  one list of properties and differ on `kind`. Tests hold the table
  against the registry fixture and the list against the interfaces.
  `normalizeCard` reads the first, `validateCard` both. Every walk of
  the table reads it through the same few functions, here since
  2026-12-13: `typeOf`, `shapeOf` (the shape of a property, none for a
  name the table only inherits, `constructor`), `isMap`,
  `isImpliedType` (an `@type` that repeats the schema) and `heldNames`
  (the order of the members: the table, then the others by name).
- `parseCards(input, options?)` → `ParseCardsResult`, `{ cards: Card[];
  refused: number; issues: CardIssue[] }`: the reader of the JSON
  backup. A string is JSON text, at most `maxTextLength` UTF-16 code
  units, the one option (`ParseCardsOptions`; by default
  `DEFAULT_MAX_TEXT_LENGTH`, 64 Mi, the number the vCard reader caps
  bytes at; `json-too-large`, and `json-syntax` for what `JSON.parse`
  refuses). An `ArrayBuffer` or a view on one is that text in UTF-8:
  capped by its bytes before any is decoded, and `json-syntax` when it
  is not UTF-8. A cap that is neither a positive integer nor `Infinity`
  (no cap) is a `RangeError`. A byte order mark before the text is
  skipped; anything else is the value already parsed. One Card or an
  array of them, and what is neither is one candidate the validator
  refuses. For each one the format stamp is read and removed, then
  `validateCard` runs; a "1.0" Card that passes comes back as "2.0" with
  a `version-upgraded` info (RFC 9982: every valid 1.0 Card is a valid
  2.0 Card). `cards` holds the accepted ones in input order; each issue
  has the position of its Card in the input (`input`) and, when the Card
  was kept, its index in `cards` (`card`, which means what it does in
  the vcard package: `cards[issue.card]`). Nothing given is changed: a
  Card is copied one level deep when its stamp or its version is, and
  returned itself otherwise. The issues of the file go through one
  collector, so the cap per code holds for the file; `refused` counts
  the Cards left out, which the issues stop naming past that cap.
  `JSON.parse` keeps the last of two members of the same name and
  nothing here detects it.
- `serializeCards(cards)` → the format stamp and version "2.0" set on
  each Card (a "1.0" Card is written as what the reader makes of it),
  `normalizeCard`, `JSON.stringify(..., 2)` and a final line feed: the
  one place the human-readable JSON rule is implemented. It expects
  Cards the validator accepted and leaves them untouched. It has no
  size cap: the app, whose store may hold more than one import, reads
  its own backups with a `maxTextLength` that fits what it wrote.
- **Format stamp.** `remileduc.github.io:formatVersion` (`FORMAT_STAMP`)
  on each Card of a backup: a positive integer, `FORMAT_VERSION`, 1 at
  the first release and raised only when what we write changes shape,
  not with each release. It lets a later version repair what an earlier
  one wrote: a migration is a function from a Card of one format to the
  next, added with the first change of shape, and the one current
  validator runs after them. At format 1 there is none and no code for
  them either: the reader checks the stamp, and a comment marks where
  they will run. The stamp belongs to the file, not
  to the Card: `serializeCards` alone writes it and `parseCards`
  removes it, so no Card in memory or in the store carries it and no
  profile reports it as a vendor property it cannot export. Normalized
  with the Card, it is written among the vendor properties, before
  `media`. The file stays a plain array of Cards another tool can read.
  No stamp (a Card from another tool) is read as the current format; a
  stamp that is no positive integer is an `error`
  (`format-version-invalid`: the Card is still validated, and refused);
  a stamp above `FORMAT_VERSION` is a `warning`
  (`format-version-newer`) and the Card is validated as it stands. The stamp chooses
  the migrations and nothing else: every Card is validated in full
  whatever it claims.

### Tests

- The RFC 9553 figures, cut from the RFC text into `fixtures/jscontact/`
  (`rfc9553-figures.json`), with the registry tables of its section 3
  (`rfc9553-registry.json`) and one Card per MUST
  (`constraints-invalid.json`, `constraints-valid.json`), the rows of
  `docs/jscontact-constraints.md`.
- Type tests: the figures again as literals checked against `Card` and
  compared with the file; the properties of each interface, their type
  and which are required, against the registry; each enumerated property
  against its list; what must not compile under `@ts-expect-error`. `pnpm typecheck` runs them, Vitest only the runtime
  half.
- The checklist as the validator's contract (`validate.test.ts`): every
  Card of `constraints-invalid.json` whose row says `yes` is refused,
  for the one code and at the one path a table in the test gives it;
  every other one and every Card of `constraints-valid.json` and of the
  figures is accepted without an issue.
- `fast-check`: no input makes the validator, the reader, the pointer or
  the patch code throw, and none can reach a prototype. A fixture Card
  with one member replaced by anything, at any depth, is either refused
  at a path that exists or read by `cardDisplayName`, written by
  `serializeCards` and read back equal.
- No second implementation is compared any more. Until 2026-11-24 patches
  and localizations were checked against `@sdxc/jscontact`, a pinned dev
  dependency of this package; it was removed with its test once M3 was
  done (decision of that date). What the comparison found, the agreed
  cases and each divergence, is asserted by `patch.test.ts` on its own.

### Exports

Two tiers, listed in the package README, as for the vcard package. The
stable contract is everything above but `schema.ts`: the types and the
enumerated lists, `validateCard`, `parseCards`, `serializeCards` with
`FORMAT_STAMP` and `FORMAT_VERSION`, the pointer, patch and localization
functions, the utilities, the issue types and the four code lists,
`VENDOR_PREFIX`. A new enumerated value follows the IANA registry and is
a minor release, since code reads these properties through `isListed`; a
change to the issue codes is a major one. The second tier is the
vocabulary of the phones (`NICKNAME_KIND`, `NICKNAME_KINDS`,
`VENDOR_LABEL`, `VENDOR_RELATIONS` and their types): it follows what the
importers write, is there for `convert` and the app, and carries no
stability promise. `PROPERTIES` and `MANDATORY` are not exported: nothing
outside the package reads them yet. Of milestone 4.5, `renameId` and
`removeEntry` are in the stable contract, as the README lists them
since its checkpoint 1. `matchCardSets`, `diffCardSets` and
`mergeCards`, with their types, `MATCH_EVIDENCE` and `WEAK_EVIDENCE`,
stay in the second tier until the import dialog of M6 has used them:
their result shapes are the part a first caller may still change.
`diffCards`, with `Change` and `DiffOptions`, stays there until the
diff view of M8: `ignore` is still to meet the round trips of M5, and
a `Change` is what the conflicts and the pairs of those results are
made of. `exports.test.ts` pins both tiers by name.
`ID_PREFIXES` stays there too (2026-12-04): a prefix is a choice of this
project and may change. `nameLine`, `componentsName` and `displayLine`
of `display-name.ts` joined it with M5 (2026-12-16 and 17): a profile
derives an `FN` from one of them. `tokenizer` of `keys.ts` joined it
on 2026-12-23: the import keys its ALTID sets and its groups by it.

### Match, diff, merge (milestone 4.5)

```ts
// Ids and what names them (ids.ts)
ID_PREFIXES: Readonly<Record<IdCollection, string>>   // phones: 'tel', organizations: 'org'...; IdCollection is its keys
renameId(card: Card, collection: IdCollection, from: Id, to: Id): boolean
removeEntry(card: Card, collection: IdCollection, id: Id): boolean

// One Card against another
diffCards(a: Card, b: Card, opts?: DiffOptions): Change[]
// DiffOptions = { ignore?: readonly string[] }   JSON Pointers, each with what is under it; default: the record (version, uid, created, updated, prodId)
// Change = { path: string; op: 'add' | 'remove' | 'replace'; before?: unknown; after?: unknown }
mergeCards(a: Card, b: Card, opts?: MergeOptions): MergeResult
// MergeOptions = { prefer?: 'a' | 'b' }
// MergeResult = { card: Card | null; conflicts: Change[]; issues: CardIssue[] }

// One backup against another
matchCardSets(a: readonly Card[], b: readonly Card[]): MatchResult
// MATCH_EVIDENCE = ['uid', 'exact', 'name+id', 'name', 'id'] as const, strongest first; MatchEvidence is one of them
// WEAK_EVIDENCE: readonly MatchEvidence[] = ['name', 'id']
// CardPair = { a: number; b: number; by: MatchEvidence }             indexes in the two arguments
// AmbiguousGroup = { a: number[]; b: number[] }                      indexes too, one at least a side
// MatchResult = { pairs: CardPair[]; onlyA: number[]; onlyB: number[]; ambiguous: AmbiguousGroup[] }
diffCardSets(a: readonly Card[], b: readonly Card[], opts?: DiffOptions): CardSetDiff
// CardSetDiff = a MatchResult whose pairs are CardPairDiff: a CardPair with its `changes: Change[]`
```

Every function takes Cards `validateCard` accepted, as `cardDisplayName`
does, and may throw on anything else. None changes its arguments but
`renameId` and `removeEntry`, which work in place as `jsonPointer.set`
does ("Utilities", Id references). This section says what the code
does; why, what was measured and what the reviews found are in
decisions.md (2026-12-02 to 2026-12-13).

Two functions are not here. `mergeCardSets`: the import dialog applies
one policy to the strong pairs and asks for each weak one, and must
know which stored Card an action replaced to undo it, so the loop over
the pairs is the app's (M6). And nothing applies a `Change`: the diff
view only shows them, and the other side of a conflict is taken with
`jsonPointer.set` (Conflicts, below).

- **Matching cards** (`match.ts`): in ordered passes, strongest
  evidence first, each over the cards no earlier pass paired. One
  fingerprint compared whole loses a contact as soon as it gains a
  phone, and an Android backup, which has no UID, is matched by nothing
  else. A card has three keys (`keys.ts`):
  - Its name: the line `cardDisplayName` gives, in NFC, lowercased,
    white space collapsed, when that line is read from the name, a
    nickname, an organization or a job title. A card whose line is a
    phone number, an email address or "(no name)" has no name key. The
    text alone does not say which it is (a card may be named
    "(no name)"), so `display-name.ts` has `nameLine`: the line when it
    is read from one of those four, none otherwise.
  - Its phones: the digits, the letters without case, `*` and `#`,
    without a leading `tel:` (AOSP exports digits and `+`, so
    separators are the only noise; the letters keep two SIP addresses,
    two vanity numbers or `*100#` and `#100#` apart). A digit is one of
    any script (`\p{Nd}`), each kept as written: `٠٦١٢` is a key, and
    not the one of `0612`. A number without a digit is no key.
  - Its emails: trimmed and lowercased. A blank address is no key.

  | Pass | `by`      | Evidence                                 | Covers                       |
  | ---- | --------- | ---------------------------------------- | ---------------------------- |
  | 1    | `uid`     | same `uid`                               | the store against its backup |
  | 2    | `exact`   | same name or none on both sides, same    | a contact left as it was     |
  |      |           | phones and emails; with none of the      |                              |
  |      |           | three, an equal Card                     |                              |
  | 3    | `name+id` | same name, a phone or an email in common | a number added or removed    |
  | 4    | `name`    | same name                                | the only number replaced     |
  | 5    | `id`      | a phone or an email in common            | a contact renamed            |

  The keys of a card in a pass. `uid`: its `uid`, none when it is
  absent or empty. `exact`: one key, the name and every phone and
  email, sorted; none for a card that has none of them. `name+id` and
  `id`: one key per phone and per email. `name`: the name. A phone and
  an email of the same text are two keys, a number written twice in a
  card is one.

  A pass pairs two cards only when each is the other's one candidate in
  it, the candidates of a card being the cards left on the other side
  that hold one of its keys; the others wait for a later pass. So a
  `uid` several cards of a side have pairs none of them, and they go on
  to pass 2. A pass runs once: when a later pass pairs the rival of a
  card, no earlier pass is run again, and the card ends ambiguous with
  one candidate. `name` goes before `id`: a card of the same name with
  another number wins over a card of another name with the same number.
  A card with no key at all (no name, no phone, no email: an address or
  a note alone) takes no part in passes 3 to 5, and in pass 2 it pairs
  only with a Card equal to it, first with first, as the twins below
  read "equal". Imported again, such a card is then no new contact;
  edited, it is one removed and one added, since nothing says the two
  are one contact, and those that are not equal are never paired in
  input order.
- **Twins**, the one exception, in pass 2. Several cards of a side with
  the same name, phones and emails are one contact imported twice
  (Android does not de-duplicate). They are paired as many as both
  sides have, each first with a Card equal to it, then the rest, in
  input order both times; those a side has more of go on to the later
  passes. Equal Cards first is what keeps a twin that differs elsewhere
  (a photo, a note) with its own copy, whatever the order of the two
  sets. Equal is one canonical string (`canonical.ts`): the order of
  keys, an `@type` the schema implies and an empty map do not count,
  nor does the record of the Card (`RECORD` of `align.ts`: `version`,
  `uid`, `created`, `updated`, `prodId`), which a store has and a file
  from a phone has not. The Ids count: `convert` numbers the entries by
  their place, so two imports of one contact agree, and a text without
  them would have to follow the Titles and the patches that name an Id.
  Twins under other Ids go by input order; a card of no key under other
  Ids pairs with nothing and is added again, which a test holds: it
  takes a file of another producer, or the entries in another order,
  for a card the real export has none of. The string of a Card,
  pictures included, is made only for a key several cards of one side
  hold, and for the cards of no key when both sides have some. The rule
  is what makes names usable at all: in a real Android
  export 32 of 106 names are on two cards.
- **Ambiguous groups.** A card left with candidates after the last
  pass is never paired or merged automatically. It is joined to its
  candidates in the strongest pass that has some for it among the cards
  left, and what the joins make are the groups of `ambiguous`: the
  indexes of the cards of A and of B, each list in the order of its
  set, at least one a side. A card is in one group, with all its
  candidates of that pass, however many: nothing is cut at ten, and the
  result still holds each index once. A group is what the dialog asks
  about ("these two of the store and this one of the file: which is
  which?"), not a table of pairs: a card that is a candidate of two
  others joins them, so not every card of `a` is a candidate of every
  card of `b`, and a company of forty under one switchboard number, all
  renamed, is one group. Only the strongest evidence of a card joins
  it: two cards that each have a namesake to choose from are two
  groups, even when they share a number besides. A group of one card a
  side is the card whose rival a later pass paired (above). It is no
  rare case: tidying a duplicate on the phone (the two merged into one,
  or one deleted and the other edited) leaves every one of the 32
  same-name pairs of that export a group of two and one, so the import
  dialog treats it as a normal answer to ask for.
- **The result.** Every index of `a` and of `b` is in exactly one of
  `pairs`, `onlyA` or `onlyB`, and one group of `ambiguous`. The pairs
  are in the order of `a`, the groups in the order of the first card of
  A each has. `matchCardSets(b, a)` is the mirror of
  `matchCardSets(a, b)`, its groups sorted again. `diffCardSets` is
  that result where each pair has the `changes` of `diffCards`, to
  which the options go as they are.
- **Strong and weak pairs.** `uid`, `exact` and `name+id` are strong.
  `name` and `id` are weak, and `WEAK_EVIDENCE` lists them, so that no
  caller writes the two names: two relatives sharing a landline, one
  deleted and one added between two backups, are a pair by `id`. Every
  pair says what made it (`by`), and a weak one is never replaced or
  merged without the caller's say: the import dialog asks. `exact`
  says the keys are the same, not the Cards: such a pair may differ by
  a photo or a note, which its diff shows.
- **Linear on any input**, in time and in memory. A pass is one `Map`
  from a key to the card of each side that holds it, or to a mark that
  several do: such a key makes no pair, so its holders are not listed.
  The groups are made the same way, one pass at a time: a `Map` from a
  key to its first holder, every other holder joined to that one and
  never each to each, the sets kept as a forest (each card names
  another of its set, the root none).
- **Keys are tokens.** No text of a Card is the key of a `Map`. V8
  hashes a string of more than 16 383 characters by its length alone,
  so long keys of one length are one chain; a name and a number put end
  to end can be met by another name and another number; and a card with
  a long name and ten thousand numbers would hold the name ten thousand
  times. `tokenizer` (`keys.ts`) gives each text a short token, its
  rank among the texts met. It cuts a text in chunks of 8 192, each
  filed under the token of what precedes it, and keys a chunk by a copy
  of it, since a slice keeps its whole text alive. `pairFirst`, beside
  it, pairs the items of two lists by such a token, those of one key
  first with first, and gives those left on each side. The twins above,
  the entries of a Card and the `vCardProps` of the diff and the merge
  all pair through it, so no caller has a `Map` of its own.
- **Not in v1**: a number written `06…` in one backup and `+336…` in the
  other is two numbers. Telling them from one takes the country; comparing
  trailing digits is the refinement if a real pair of backups asks for it
  (it must then leave an extension alone: the key reads `;ext=5555` as
  more of the number). Nothing reconciles `pref` either: a
  merged Card may have two phones of `pref` 1.
- **Aligning the entries** (`align.ts`). Two backups carry independent
  Ids: both have a `tel1`, and it is the first number of each, not the
  same number. So before two Cards are compared or merged, the entries
  of every Id map (the seventeen of a Card and `speakToAs.pronouns`)
  are paired by content, in two steps, each one to one and in map
  order: entries of equal value, then entries of the same identity.

  | Entry                          | Identity                                    |
  | ------------------------------ | ------------------------------------------- |
  | Phone                          | `number` without `tel:` and separators      |
  | EmailAddress                   | `address`, trimmed and lowercased           |
  | Calendar, CryptoKey, Directory | `uri`, as written                           |
  | Link, Media, SchedulingAddress | `uri`, as written                           |
  | OnlineService                  | `uri`, else `service` and `user`            |
  | Nickname                       | `name`                                      |
  | Organization                   | `name`, else the names of its units         |
  | Title                          | `name` and `kind`                           |
  | Note                           | `note`                                      |
  | PersonalInfo                   | `kind` and `value`                          |
  | LanguagePref                   | `language`, lowercased                      |
  | Pronouns                       | `pronouns`                                  |
  | Anniversary                    | `kind`, the vendor label and `date`         |
  | Address                        | the values of `components`, else `full`     |
  |                                | (in any order, unless it states one)        |

  A text is compared as the name key is: NFC, lowercased, white space
  collapsed (a service name is so compared without case, RFC 9553
  2.3.2). A Title without `kind` is a `title`, as RFC 9553 reads it.
  The date of an Anniversary is its canonical string, so a PartialDate
  and a Timestamp of the same day are two. The components of an Address
  are read without its separators, which are punctuation. "Else" does
  not cross: an OnlineService known by its `uri` is not the one known
  by a service and a user of the same text, nor an Organization by its
  name the one by its units, nor an Address by its components the one
  by its `full`.

  An entry whose identity is blank has none and pairs by equal value
  only. Blank is the text once normalised: a Title or a PersonalInfo
  without a name or a value has none whatever its kind, a phone without
  a digit has none, a `uri` of white space has none. An Anniversary
  always has one, its kind and date being mandatory. The same identity
  twice in one Card is real (one number as home and as work, in an
  Apple export): equal identities pair first with first.
- **Equal value** is one canonical string (`canonical.ts`, keys
  sorted), whose token is the key of the `Map`. It reads an entry as
  `normalizeCard` writes it, and a little more. An `@type` that only
  repeats what the schema says is no difference. A property that is an
  empty map, or an object with nothing in it (`author: {}`), is the
  same as none, in a Card that has localization patches too. An empty
  list stays (`[]` is a value), and so does an empty object that is an
  entry (`relatedTo`). Two more since 2026-12-17, each what RFC 9553
  says of the value: a property left to its default is the default
  (the `kind` of a Title, the one default the table has), and the
  components of a Name or of an Address that states no order are a
  set, their strings sorted. The diff tells one that differs where A
  has it, the others standing where theirs stand; a Name that states
  an order on either side is read by position, as every other list is.
  The diff reads the same way, so two entries have
  one string when, and only when, their diff is empty. The price: of
  two Cards with the same patch `phones/tel1`, one with `phones: {}`
  and one without `phones`, only the first reads in that language
  (`localize` refuses the other, `patch-parent-missing`), and their
  diff is empty. No phone makes such a Card: `convert` writes no
  `localizations`.
- **Twin entries.** Two entries of one map with the same string are
  told apart by nothing here, and pair first with first. What names
  them may tell them apart: a patch on the second, or two Titles that
  each name one of two equal Organizations. Listed in another order in
  B, such twins swap, and the diff then shows the patch or the
  `organizationId` as changed: so do two Cards `jsonEqual` calls equal,
  which the order of keys does not tell apart. No fixture has the case.
  An entry a patch adds is not paired at all: it is in the PatchObject,
  which is one value.
- **No step by Id.** The Ids of two backups are positions: pairing what
  is left by them reads two unrelated numbers as one number that
  changed, and a merge would then keep one and report the other as a
  conflict. A number replaced is a number removed and a number added,
  and a merge keeps both.
- **B takes A's Ids.** `alignCards(a, b)`, internal, returns a copy of
  B where an entry has the Id of an entry of A when, and only when,
  they are a pair: the diff and the merge then read the two maps key by
  key. Per collection it maps every Id in use in B ("Utilities", In
  use: a patch or a Title may name an Id no entry has) to the merged
  one. An entry paired with one of A takes its Id. Otherwise what binds
  is an entry meeting a name. An entry only B has changes Id when
  anything of A says its Id, a patch or a Title included. An Id that
  only a patch or a Title of B names changes when an entry of A has it.
  An Id that only patches or Titles name on both sides stays: the
  patches of two languages never meet, and a Card with such a patch
  would else differ from itself. A new Id is one neither Card says: the
  next of a counter, with the prefix of the collection in
  `ID_PREFIXES`, never one cut from the Id, since a Card from elsewhere
  may have a `1`. The counter only moves forward: `nextId` rescans from
  1 and is quadratic when it fills a map. The copy is renamed by the
  whole map of a collection at once (`renameIds`), since one Id at a
  time cannot do a swap (B's `tel1` is A's `tel2` and the reverse),
  which deterministic Ids make the normal case. `organizations` goes
  first: a Title names its organization, so two titles are of equal
  value only once B's `organizationId` says A's Id. B's localization
  patches follow their entries the same way. `alignCards` throws if a
  rename is refused, which no Card the validator accepts can cause. A
  collection B says no Id of is left at once, A unread: of the eighteen
  maps a contact fills two or three.
- **The diff** (`diff.ts`) then compares A with that copy of B path by
  path, reading the property table of `schema.ts` as the validator and
  `normalizeCard` do:

  | What the table says            | Compared                                  |
  | ------------------------------ | ----------------------------------------- |
  | a string, a number, a boolean, | as one value                              |
  | an Id; a property it does not  |                                           |
  | know                           |                                           |
  | an object (`name`, a date)     | member by member, also when one side has  |
  |                                | none                                      |
  | a set, `sortAs`, `vCardParams` | key by key                                |
  | an Id map                      | entry by entry once aligned; an entry of  |
  |                                | one side is one change                    |
  | `relatedTo`                    | uid by uid, then as an object             |
  | a list (components, units)     | element by element when both have as      |
  |                                | many, else as one value; one change when  |
  |                                | one side has none, an empty list included |
  | `localizations`                | language by language, the PatchObject as  |
  |                                | one value                                 |
  | `vCardProps`                   | as a multiset of entries of equal value;  |
  |                                | of what is left, an entry of each side of |
  |                                | one property is that entry replaced       |

  A `Change` is `add` (only B has it, `after`), `remove` (only A,
  `before`) or `replace` (both). Its `path` is an RFC 6901 pointer with
  its leading `/`, as `CardIssue.path`, and points into A for what A
  has, and into the Card `mergeCards(a, b)` makes for what only B has:
  the Id B's entry was given above, and for a `vCardProps` entry its
  place after A's. `before` and `after` are to be read, not changed:
  they are the values of A and of the copy of B, not copies of them.
- **A `vCardProps` entry that changed is a `replace`** (2026-12-16, for
  the round trips of M5). Entries of equal value are paired first.
  Of those left, an entry of A and one of B of the same property, its
  name compared without case, are one entry replaced, first with first,
  at the pointer of A's: so the pointer of an entry in `ignore` covers
  what it became. What is left after that is removed or added. The
  merge is not changed by it: it keeps both entries, the one of B
  after those of A, as it keeps two `X-` lines of one name.
- **The order of the changes** is that of RFC 9553, the properties the
  table does not know after the others, by name; `media` is not moved
  last as in a backup. In a map A's entries come in map order, then
  those only B has in the order of the copy of B, which is B's unless
  an Id is of digits only: an object lists those first.
- **Nothing is none.** A map with no key, `vCardProps` with no entry
  and an object with nothing in it are the same as an absent one, as in
  the canonical string. So an object only one side has is told member
  by member (`add /name/full`, not `add /name`), and a profile that
  loses the last member of an object is covered by the pointer of that
  member in `ignore`. An entry of a map is not a property:
  `relatedTo: { uid: {} }` against no such uid is one change.
- **`ignore`** drops a change at or under one of its pointers, which
  are A's. Pointers are compared as written, token by token:
  `/phones/tel1` covers `/phones/tel1/label` and not `/phones/tel10`;
  `""` covers all. The default is the record of the Card (`RECORD`), so
  a stored Card against the same one from a file has no change; a list
  given replaces it, and `[]` tells the record too. It covers nothing
  above a pointer: a component lost is a list of another length, told
  as `replace /name/components`, and a loss that changes the identity
  of an entry is that entry removed and another added. The round trips
  of M5 pass the pointers of the loss issues and meet both (M5).
- **An identity that changes is an entry removed and another added.**
  An organization renamed is three changes when a Title names it: it is
  removed, another is added under a new Id, and the Title of B then
  says that Id.
- **Merge is two-way** (`merge.ts`): two backups have no common
  ancestor. A copy of A is filled from `alignCards(a, b)`, read by the
  property table as the diff reads it, with two differences: a list is
  one value at any length, and a property A lacks is taken whole, not
  member by member. Entries, sets and maps are unioned: an entry only B
  has is added after A's, in B's order (an Id of digits only goes
  first, as in the diff), and a `vCardProps` entry of B is added unless
  A has an equal one. The properties of A keep their order; those only
  B has follow in the order of RFC 9553, the unknown ones by name. A
  list, a PatchObject and a property the table does not know are single
  values, and so is a Name or an Address whose components differ (next
  but one). A
  date has no rule of its own: it is in the identity of an Anniversary,
  so two entries that pair have the same one, and two anniversaries of
  the same kind and another date are two entries of the merged Card. An
  empty map or object of B is taken as B wrote it where A has none: a
  patch of B that lands in it still applies in the merged Card.
- **Conflicts.** A single value one side has is taken; one that differs
  is a conflict, resolved by `prefer` and always returned, never
  silent. Two values differ when their canonical strings do, so an
  implied `@type` or the order of keys is no conflict. A conflict is a
  `Change` from A to B whichever side was kept: `before` is a copy of
  A's value and `after` the value of the copy of B, neither an object
  of the merged Card, which shares nothing with `a` or `b` either. The
  conflicts come in the order of the diff and are the same whichever
  side is preferred. Each is a `replace` at a path the merged Card has:
  a value only one side has is taken, never asked.
- **A Name or an Address whose components differ is one value.** When
  both sides have `components` and they differ, the merged Card has the
  whole object of the side preferred and nothing of the other: one
  conflict, a `replace` at `/name` or at `/addresses/<Id of A>`, whose
  `before` and `after` are the two objects. The `place` of an
  Anniversary is an Address and goes by the same rule, at
  `/anniversaries/<Id of A>/place`. Half the components of each
  side are a name nobody wrote, and so are the components of one side
  read by what describes those of the other: `isOrdered`,
  `defaultSeparator`, `phoneticScript`, `phoneticSystem`, the `full`
  and the `sortAs` of a Name, and `vCardParams`, whose `jscomps`
  indexes the components. The price is on an Address: two addresses
  pair by the values of their components, so those that differ do so by
  a separator, a kind or the case of a value, and the `contexts`, the
  `pref` or the label of the side not kept are no longer united with
  the other's. They are in the conflict. When the components agree, or
  one side alone has them, the object is united member by member like
  any other: an FN-only card and an N-only card of one contact give
  both.
- **Taking the other side of a conflict** is the caller's (M6): one
  `jsonPointer.set`, to `after` when A was preferred and to `before`
  when B was. No conflict goes with another.
- **What a merge never asks.** `version`, `uid`, `created`, `updated`
  and `prodId` are the record of the Card, not the contact: the merged
  Card keeps A's, or B's where A has none, and none of them is a
  conflict. The app assigns a `uid` before it looks for duplicates, so
  every merge of a re-import would else conflict on it, and
  `prefer: 'b'` would change the key the store files the Card under.
  The app stamps `updated` when it stores the result (M6).
- **`prefer`.** `'a'` by default; a value that is neither `'a'` nor
  `'b'` throws a `RangeError`. No date chooses the side, and the result
  does not repeat the option. An Android export has no `updated`, and
  the one of a stored Card is the day the app stored it, not the day
  the contact changed. The date that means something is the file's,
  which only the app knows and passes as `'a'` or `'b'`.
- **The result is a Card the validator accepts, or none.** Two Cards
  under the cap of 100 000 values can make one over it, which a backup
  would not read back; the cap of 1024 characters on a path does it
  too, an Id of A of 255 characters over a long member of B.
  `mergeCards` validates what it made: on an error `card` is `null`,
  `issues` holds the validator's errors as they are, `conflicts` is
  still what the two Cards disagree on, and the caller keeps both
  Cards. No code of its own: `issues` is empty otherwise.
- **Left as it is**, each until a real pair of backups asks; the first
  two need localizations, which `convert` never writes:
  - **A patch is not followed into a value the other side won.** The
    PatchObject of a language is kept whole from the Card that has it,
    while a list it points into may be the other Card's: a patch
    `name/components/1/value` of B then changes a component of A, or is
    refused by `localize` when A's list is shorter. So does
    `vCardProps/0` of B, whose entries stand after those of A. A Name
    or an Address kept whole (above) is such a value too: a patch of
    the side not kept lands in the object of the other. An empty map
    inside an element of a list is not taken when the two lists are
    otherwise equal. And a patch of B into an object of a property this
    version does not know no longer applies (`patch-parent-missing`)
    when A's value, which is no object, was kept; the conflict on the
    property tells it.
  - **A language written two ways is two languages.** `localizations`
    are united by the tag as written, and `localize` reads a tag
    without case and takes the first: of `fr-FR` in A and `fr-fr` in B,
    both are kept, with no conflict, and B's is never read, even
    preferred. The diff reads the tags as written too.
  - **Several entries of one identity.** The pairing is first with
    first. When A has one number twice and the entry of B equals
    neither, the members of B go to the first, which may not be the
    entry they are about, and the only conflict is one on the number if
    it is written another way. Merged again with A, such a Card may
    change: a merged entry that now equals another entry of A pairs
    with that one. Choosing the entry that shares the most members
    compares each with each, which the linear pairing rules out.
  - **A Title that names no organization.** The alignment gives the Id
    such a Title of B names another one than an entry of A has: nothing
    says it is that organization. Paired with a Title of A that names
    one, it is a conflict on `organizationId`, and `prefer: 'b'` keeps
    the name of nothing, as B had it. Only a Card edited by hand has
    one: `removeEntry` takes the references along.
- **Not followed.** A Card names things by more than Ids, and the
  rename leaves these alone: the group of `vCardParams.group` and of a
  `vCardProps` entry (`item1` in both backups, so a union may tie two
  unrelated properties), `ALTID`, `PID` with `CLIENTPIDMAP`, and
  `vCardParams.jscomps`, which indexes components. No export of a phone
  keeps one once converted: in the fixtures they are 3 objects and 2
  entries, all under `rfc/`. Renaming them would also undo the pairing
  by equal value. Last, the keys of `members` and `relatedTo` are uids
  of other Cards: a merge that keeps A's `uid` drops B's, and the app,
  which knows both, rewrites them in the Cards it stores (M6).

Tests of the matching (`match.test.ts`, `match-fuzz.test.ts`). The
second set is made in the test: a copy of the first with one edit, so
the pair each card must end in, and the pass that makes it, are known.
A second export of a phone says neither, and a `.vcf` edited by hand
breaks on its CRLF and quoted-printable names. The exact cases, one
test a row, run on small hand-written Cards, each with a name and one
phone unless the case says more:

| Edit                                       | Expected                               |
| ------------------------------------------ | -------------------------------------- |
| none: a set against itself                 | `exact`, or `uid` where one card has   |
|                                            | it; same-name cards with their copy    |
| a nickname, a note or a photo added        | `exact`; the diff shows the change     |
| a phone and an email added                 | `name+id`                              |
| the only number replaced                   | `name`; `name+id` when an email stays  |
| renamed, numbers kept                      | `id`                                   |
| renamed and the number replaced            | no pair: `onlyA` and `onlyB`; `id`     |
|                                            | when an email stays                    |
| a phone added to a card that has only a    | `name`: a weak pair                    |
| name                                       |                                        |
| one of two cards of the same name edited   | the other `exact`, this one `name+id`  |
| one card deleted, one added                | `onlyA`, `onlyB`                       |
| one twin deleted, the other edited         | one group of the three                 |
| a card with no key at all, twice           | `exact`                                |
| a card with no key at all, edited          | `onlyA`, `onlyB`                       |
| a card with no key at all, under other Ids | `onlyA`, `onlyB`                       |

- **The invariant** runs on every `*.jscontact.json` found under
  `fixtures/` and read with `parseCards`, each backup and all of them
  as one set (no tracked file has more than six cards), with
  `fast-check` choosing the card and the edit: a member replaced or
  removed, the card renamed, a phone or an email added, every number
  changed, the card deleted or listed twice; the copy is then listed in
  another order. A card is paired with the one it was copied from, with
  a Card equal to that one, or with none, never with another. "Equal"
  is read on both sides: an edit may make the copy equal to another
  card of its set (a note removed from one of two cards that differed
  by it), and nothing tells which of the two stands for which.
- **The passes written the plain way**, each card against each, in the
  test: on small Cards made of three names, five numbers and four
  addresses, two sets of seven at most, the result is the same, and the
  same from either side; `diffCardSets` is that result with the diff of
  each pair. The groups of the plain way are its joins put together,
  each join against each group so far. Sets of ten to twenty-four
  cards of eight names over two numbers and an address make groups of
  many cards: the same result.
- **Linear on any input** is four tests with a time limit of their own:
  100 000 cards that share a number, 40 000 equal cards, 2 000 uids,
  names or addresses of 17 000 characters, 3 000 twins that differ by a
  note of that length. Two more in `diff.test.ts` and `merge.test.ts`:
  one Card of 3 000 notes and 3 000 `vCardProps` of that length, diffed
  and merged.
- **The twins** need more than the tracked fixtures have. The
  anonymiser gives equal numbers equal fakes, and the one real export,
  anonymised so, has 32 numbers on two cards each and 14 pairs of cards
  of the same name, phones and emails, 11 of them equal Cards. It is
  not tracked, so it covers the twins where it is on disk and not in
  CI: there they are hand-written Cards.
- **Three rules no test holds**, of those of `match.ts` and
  `tokenizer`. The token of the `exact` key: without it the result is
  the same, and slow only for cards of thousands of numbers each, which
  is a test of a minute. The copy of a chunk in `tokenizer`: it changes
  the memory held, not a result. The shortcut of the forest of the
  groups (a card walked through then names its root): the cards of a
  key are joined to one holder, so no set of the tests is a long chain.
- What only a phone can say is left for later and blocks nothing: that
  two exports write a number the same way and list the cards in the
  same order.

Tests of the rest, with `fast-check` on the same fixtures and on
hostile trees (`test/helpers/arbitraries.ts`): a Card against itself, or
against a copy whose Ids are all renamed and whose maps are shuffled,
has no change; `mergeCards(a, a)` equals `a`; the merged Card is valid or
`null`; `diffCards(a, merged)` removes nothing; a rename there and back
changes nothing; after `removeEntry` nothing names the Id; an Id of
`constructor` or `__proto__` reaches no prototype.

Own implementation, no dependency: the diff packages pair by key or by
position, none returns the pairing the merge needs, and the merge
packages need a common ancestor or overwrite without a word
(decisions.md, 2026-12-04).

Package 3: `@vcards-io/convert`
-------------------------------

Purpose: RFC 9555 both ways, plus the export profiles. Depends on the two
packages above. Both halves are built: the import (vCard → JSContact,
M4) and the export with its profiles (M5), whose API is frozen since
2026-12-22. This section says what the package does:
why a rule is what it is, and what it replaced, is in
`docs/decisions.md` (2026-12-02 to 2026-12-05 for the import half,
2026-12-15 for the export half).

```ts
vcardToJSContact(card: VCard /* 4.0 */): ConvertResult   // { card: Card; issues: ConvertIssue[] }; no options: nothing needs one yet
importVCards(input: string | Uint8Array | ArrayBuffer, opts?: ParseOptions): ImportResult   // { cards: Card[]; issues: ConvertIssue[] }; parse → upgradeTo40 → convert
// M5. EXPORT_PROFILES = ['android', 'apple', 'rfc'];
// PROFILE_VERSIONS = { android: '3.0', apple: '3.0', rfc: '4.0' }
// ExportOptions = { profile: ExportProfile; prodId?: string }
jscontactToVCard(card: Card, opts: ExportOptions): ConvertResult<VCard | undefined>   // { card: VCard /* 4.0 semantics */; issues }
exportVCards(cards: readonly Card[], opts: ExportOptions): ExportResult   // { text: string; issues: ConvertIssue[] }; convert(profile) → serialize(version)
```

- The Card `vcardToJSContact` returns is always one `validateCard`
  accepts: a card too large for one Card is cut (step 7).
- `ConvertResult` is `ConvertResult<T = Card>` since M5:
  `jscontactToVCard` returns `ConvertResult<VCard | undefined>`.
  `ExportResult` is to `exportVCards` what `ImportResult` is to
  `importVCards`.
- A Card a profile leaves out whole (a group, through `android`) has
  no vCard: `card` is `undefined`, a `warning` at the path `""` says
  why, and `exportVCards` writes one vCard less than it was given
  Cards. The type makes a caller of `jscontactToVCard` meet the case:
  a vCard of no property would be written as an empty contact.
- `jscontactToVCard` gives a vCard of 4.0 semantics whatever the
  profile, and the writer gives it the syntax of a version: a caller
  that writes the vCards itself passes `PROFILE_VERSIONS[profile]` to
  `serializeVCards` and has the file of `exportVCards`, with the options
  of the writer (`foldAt`, `blankLinesBetweenCards`) and without the
  `path` of its issues. `ExportOptions` has no member for those
  options: nothing needs one yet, and one more optional member breaks
  no caller (decisions.md, 2026-12-22, the freeze).
- The two export functions take Cards `validateCard` accepts and never
  throw on a value. They throw a `RangeError` for options that make no
  sense, which come from settings at runtime: a profile that is none,
  an empty `prodId`. `EXPORT_PROFILES` is the list a dialog offers.
- `ConvertIssue` is `Issue<IssueCode | ConvertIssueCode> & { path?:
  string }`, `Issue` being the one of `@vcards-io/vcard`. `path` is a
  JSON Pointer into the Card, on an issue that is about the Card and not
  about a line: what `validateCard` refuses in a result, and from M5
  what a profile cannot write. From M6 an issue about a line has one too
  when its property became one entry of the Card ("Issues per field",
  M6).
- `importVCards` and `exportVCards` set `card` on every issue of a card,
  upgrade and convert ones included (those stages take one card and set
  none): the index in the returned `cards` on import, in the `cards`
  argument on export.
- `importVCards` lists the reader's issues first, then those of each
  card in turn, and caps them per code over the whole file as the reader
  does: a stage only caps the card it is given. `exportVCards` lists
  those of each Card in turn, then the writer's, under the same cap.
  The cap counts each severity of a code apart: `not-exported` is an
  `info` for a value a profile has no place for and an `error` for one
  no line holds, and a thousand of the first hide none of the second.
- The package exports its own list of codes, `CONVERT_ISSUE_CODES`, and
  never adds to the lists of `@vcards-io/vcard`. It has the two codes
  of the profiles since M5, `not-exported` and `export-altered` ("Loss
  report").

| Code                 | Severity | Raised when                                      |
| -------------------- | -------- | ------------------------------------------------ |
| `begin-end-dropped`  | info     | a stray `BEGIN` or `END` is dropped (step 6)     |
| `derived-skipped`    | info     | a `DERIVED=true` property is left out (step 5)   |
| `empty-name-dropped` | info     | an empty `FN` or `N` names nobody (step 5)       |
| `not-converted`      | warning  | a handler did not read a value (step 6)          |
|                      | info     | a member of an ALTID set is not its base         |
| `parameter-dropped`  | info     | a parameter or a group has no place in the Card  |
|                      | warning  | a parameter name cannot be a key of the Card     |
| `component-dropped`  | info     | an ADR component is not read beside its details  |
| `utc-assumed`        | warning  | a timestamp has no zone or no time: read as UTC  |
| `time-dropped`       | warning  | an anniversary keeps its date and not its time   |
| `card-truncated`     | error    | a card too large for one Card is cut (step 7)    |
| `card-invalid`       | error    | the validator refuses the result (step 7)        |

### vCard → JSContact algorithm

1. **Guard**: `card.version === '4.0'`, else throw a `RangeError`
   (callers must `upgradeTo40`). A date out of range, which the parser
   never makes, throws one too.
2. **Start** with `{ "@type": "Card", "version": "2.0" }`. `UID` → `uid`
   verbatim; never generate one (RFC 9982 §5).
3. **Ids**: a counter per collection that only moves forward numbers
   the entries in file order: linear, where calling `nextId` per
   property rescans from 1 and is quadratic on a card of a million
   `TEL` lines. One prefix per collection, a short word that reads in a path
   (`titles/title1/organizationId` is `org1`): `adr`, `date`
   (anniversaries), `cal`, `key`, `dir`, `email`, `link`, `media`,
   `nick`, `note`, `os`, `org`, `info` (personalInfo), `tel`, `lang`,
   `pron`, `sched`, `title`. The table is `ID_PREFIXES` of
   `@vcards-io/jscontact`, where a test holds it to the Id maps of the
   registry fixture. A `PROP-ID` is not read as an Id: it stays in
   `vCardParams` like any parameter without a handler, so a generated Id
   never meets a stated one.
4. **ALTID sets** are indexed once per card. One member of each, its
   base, is read, an N or an ADR with its pronunciation; the others are
   kept in `vCardProps` before any handler sees them ("ALTID sets and
   pronunciations").
5. **Handlers**: one function per property name in a `Map`
   (`handlers.ts`), each taking `(prop, ctx)`, writing into the Card and
   answering whether it converted the property ("Rules the handlers
   share", "Parameters and labels", "Properties"). A property with
   `DERIVED=true` is not converted and not kept, with an `info`
   (`derived-skipped`); it is of no group and of no ALTID set either,
   being in no file an export writes. So is an `FN` or an `N` that
   holds nothing and says nothing more, by a parameter or a group: it
   is what a phone writes for a contact it has no name for, 3.0
   wanting both lines, and it names nobody (`empty-name-dropped`, an
   `info`, since checkpoint 3 of M5). Once every property is read,
   three passes close the card: each GEO and TZ joins its Address
   (`joinLocations`), the pronunciations of the phones join the
   components of the name (`joinPhoneticNames`, "Phonetic names of the
   phones"), then the groups are closed (`ctx.links.close`).
6. **Fallback**: a property without a handler, or one its handler did
   not convert, is kept in `vCardProps` as jCard, where it stood in the
   file ("Fallback: `vCardProps`"). One that has a handler and a value
   is then said (`not-converted`): the Card has a place for it and shows
   none.
7. **Validation**: `validateCard` on the result, and a card that makes
   more than a Card holds is cut ("Validation and the cap per card").

### ALTID sets and pronunciations

A set is the properties of one name that have one and the same `ALTID`,
a derived property left out (`alternatives.ts`). Its base is the member
without `LANGUAGE`, else the one whose `LANGUAGE` is the Card's, else
the first. The language of the Card, for that choice, is the one the
Card takes: the first LANGUAGE that reads and is the base of its own
set.

- Only the base is read, an N or an ADR with its pronunciation (below).
  The other members are not made `localizations` patches: each is kept
  in `vCardProps` with its `ALTID` and `LANGUAGE`, so a second language
  is neither lost nor read as a second organization. `ctx.pick` does
  not offer them, so the FN, the KIND and the N a Card takes are bases.
- The base keeps its own `ALTID` in `vCardParams`, so `rfc` writes the
  set back as it came. One base does not: that of a set which is the
  base and its pronunciation and nothing else. The Card says that tie
  itself, by the `phonetic` of the components, as a link says the group
  of a title and its organization, and `rfc` gives the two lines an
  ALTID of its own (2026-12-16).
- The base is chosen before anything is read, so a set whose base does
  not read (a BDAY given as text) converts no member; all are kept.
- No `language` is made up for the Card from the languages of its sets
  (figure 3 of RFC 9555 does).
- `LANGUAGE` without `ALTID` → a standalone object with
  `vCardParams.language`.
- FN is the exception: its base is `name.full`, a value of the Card with
  no `vCardParams` of its own (`name.vCardParams` is N's), so its
  `ALTID` and `LANGUAGE` are reported lost like any parameter of such a
  value, and the other members keep theirs in `vCardProps`. `rfc` then
  writes an FN and, beside it, the FN of the other language with its
  `ALTID`: a valid card, the set no longer one. No phone writes an ALTID
  and the phone profiles leave out a `vCardProps` entry that has one, so
  only the round trip of a 4.0 file through `rfc` shows it. A possible
  improvement, not planned: `rfc` could take an `fn` entry of
  `vCardProps` that has an `altid` as the sign that `name.full` is the
  base of its set, and write the set back, the Card unchanged.

`PHONETIC` is read on N and ADR, the two properties RFC 9554 defines it
for (`phonetics.ts`). There a member that has it is never the base, and
never a name or an address by itself. The first one of a set is the
pronunciation of its base when all of this holds:

- the base is the only member without `PHONETIC`: of a name in two
  languages nothing says which one is pronounced;
- it names `ipa`, `jyut` or `piny`, or `script` with a `SCRIPT`;
- it says no value but at a position where the base has one that is
  read (RFC 9554 4.6). The two lines are read by the same rules: the
  pronunciation of a surname the base reads as its secondary surname,
  or of a street it reads in detail, is merged only when it is written
  the same way again.

Each value is then the `phonetic` of its component, the system and the
script those of the Name or the Address, and what else the line says
(its `LANGUAGE`, a `SCRIPT` of several values) is reported lost
(`parameter-dropped`), the Card having one pronunciation and no
language for it. Any other
`PHONETIC` member is kept whole in `vCardProps`, never merged in part.

### Rules the handlers share

A property its handler cannot read (a value of another type, an empty
value, a second `KIND`, a key no Card can hold) is kept whole in
`vCardProps`. Two files hold the simple handlers: `card-values.ts` for a
property whose value the Card holds bare or as the key of a set,
`entries.ts` for one that becomes an object of a map.

- **Entries.** An entry of an Id map is filed by the context
  (`ctx.file`), which numbers it, gives it its label and its
  `vCardParams` and notes its group.
- **Values of the Card** (`uid`, `kind`, `prodId`, `language`,
  `created`, `updated`, `name.full`, a keyword, a member) have no object
  to keep parameters in: the value converts and each parameter is
  reported lost, an `info` of code `parameter-dropped`. `VALUE` is no
  loss. GRAMGENDER is no such value: SpeakToAs is its object, each
  PRONOUNS having its own. The first property that gives one of the
  single values wins and a later one is kept in `vCardProps`; every
  CATEGORIES and MEMBER adds its keys.
- **Picked ahead.** A handler that must know of a property after its
  own asks the context, which chooses once per card among the
  properties that are read (`ctx.pick`): the FN with the fewest
  parameters; the first KIND that names a kind, which MEMBER asks for
  too, being a member only in a Card whose `KIND` is `group` (RFC 9553
  2.1.6), a `KIND` that may follow it; the first N that holds a name;
  the first BDAY or DEATHDATE that reads, and the first place of each.
- **Groups.** The closing pass (`ctx.links.close`, in `groups.ts`) reads
  what the properties of each group became. A TITLE or ROLE takes the
  `organizationId` of the ORG of its group when exactly one ORG shares
  the group, wherever the ORG stands in the file. The group name is
  kept, as `vCardParams.group` on each object made in the group, only
  where it still ties two properties together: not for a property alone
  in its group, which is what an Apple or Google export leaves once the
  normaliser has read the label, and not when the titles and their
  organization are all the group holds. A phone writes no group for the
  two, its title being a column of the organization (interop.md): so
  where no group of the card links a title, every TITLE and ROLE takes
  the organization of a Card that holds exactly one (decision of
  2026-12-05). A card that links one title by a group has said which
  are linked, and the rule leaves it alone, as it does a card with two
  TITLEs or two ROLEs: a row of a phone holds one title. A property kept
  in `vCardProps`
  always has its `group`. The group of a value of the Card is not kept:
  when it holds another property (`ctx.links.isTied`, read off the
  group index), the loss is reported like that of a parameter.
- **Values are kept as written**: a URI is not checked for a scheme
  (Android writes `URL:www.example.com`), nor a language tag or an
  address for its syntax. A resource (PHOTO, URL, KEY and the like) is
  a value of type URI; one given as text is kept in `vCardProps`.
- **Keys that come from the input**: a parameter name in `vCardParams`
  and in the parameters of a `vCardProps` entry, a CATEGORIES value in
  `keywords`, a RELATED value in `relatedTo`, a MEMBER value in
  `members`. `__proto__` cannot be one: assigning it sets no key, and
  `validateCard` refuses an own one. A property with such a value goes
  to `vCardProps`, where it is a value and no key; such a parameter is
  dropped with a warning (`parameter-dropped`). The reader keeps
  `TEL;__PROTO__=1:3` without an issue, so this is input the converter
  does get. A key longer than 255 characters is refused the same way:
  the reader takes a parameter name as long as a line, and the validator
  refuses a Card whose path to a member is over 1024 characters. The
  length is the one a path gives the key, `~` and `/` counting twice:
  one path can hold two such keys, a RELATED value and a parameter name
  under it, and two of 255 fit.

### Parameters and labels

A handler reads the parameters through a `ParamReader`: what it takes is
gone, and what is left when it is done goes to `vCardParams` as jCard
writes parameters.

- `PREF` → `pref` when it is 1 to 100 and the object has one (not a
  Title, a Note, a PersonalInfo, an Organization or a Relation), else
  `vCardParams.pref`.
- `TYPE` `home|work` → `contexts` where the object has them, its other
  words → `vCardParams.type`.
- `MEDIATYPE` → `mediaType`; `PID` → `vCardParams.pid`; `VALUE` never
  copied; unknown parameters → `vCardParams`.

**The objects that hold a label** are the entries of `emails`, `phones`,
`onlineServices`, `schedulingAddresses`, `personalInfo`, the five maps
of resources and, under the vendor name (`remileduc.github.io:label`),
`addresses`, `anniversaries`, `nicknames` and a Relation. A label comes
from the X-ABLabel of the group, else from a word of TYPE.

**A label in TYPE.** Android writes a label of the user as
`TYPE=X-<label>`, and the parser keeps every `x-` word as written
(`ParamReader.takeLabel`, read where an entry is filed).

- The first such word that is no word of the normaliser's own tables
  (`x-skype`, the `x-<relation>` words) is the label of an object that
  holds one, prefix removed as AOSP removes it. An object that holds
  none keeps the word in its parameter (a Title), and so does a word
  not taken (`vCardParams.type`).
- `x-skype` is no label on any property. `X-OTHER` on an ADR never
  gets here: it is Android's Other type, which the normaliser writes
  `other` as it does Apple's Other label, and `other` stays in
  `vCardParams.type`. On any other property Android writes the word
  for no type of its own: there `X-other` is the label "other", in its
  case (since 2026-12-18; the real export has one on an email).
- The relation words are the RELATED handler's and nobody else's: on a
  TEL, `X-Mother` is the label Android wrote.
- A label from X-ABLabel wins: a property whose group has an X-ABLabel
  reads no label from TYPE, whether that label is read in the end or
  not.
- The same label goes to each Nickname of a list.

**X-ABLabel.** The label of a group is the one the normaliser's index
gives it: its one X-ABLabel that says something. The line is kept in
`vCardProps` where it stands like any property without a handler, and
the closing pass reads it.

- When every other property of the group became an object that holds a
  label and has none, each takes it, the line leaves `vCardProps` and
  the group counts one property less, so a TEL and its label keep no
  group name, as figure 40 of RFC 9555 has it.
- It is all or nothing: beside an ORG, a NOTE, a value of the Card or a
  property kept in `vCardProps`, the label stays where it is and the
  group ties them as before.
- A label line with a parameter of its own is not read, nor one whose
  copies, its length times the objects of the group, are over 100 000
  characters: a megabyte of label on 600 phones made a backup no string
  can hold. The parameters are those the Card keeps: one that jCard
  refuses (`GROUP`, `__proto__`) is dropped and said, and bars nothing,
  so a file reads the same once written back (2026-12-16). A second
  RELATED to one value, and the copies a NICKNAME list costs, are told
  by the kept parameters too (`ParamReader.kept`).
- A label of Apple's list the normaliser has no TYPE for
  (`_$!<School>!$_`) reads as its word, and each object that takes it
  keeps the word beside it (`BUILTIN_LABEL`): the same word typed by a
  user (`X-ABLabel:School`) is a label like another. A form of no
  word, `_$!<>!$_` or one of spaces, is a text (`builtinWord`).

### Properties

The 46 properties that have a handler; any other goes to the fallback.

| Property                               | Becomes                             |
| -------------------------------------- | ----------------------------------- |
| UID, KIND, PRODID, LANGUAGE            | `uid`, `kind`, `prodId`, `language` |
| CREATED, REV                           | `created`, `updated`                |
| FN, N                                  | `name.full`, `name.components`      |
| GRAMGENDER, PRONOUNS                   | `speakToAs`                         |
| CATEGORIES, MEMBER                     | `keywords`, `members`               |
| NICKNAME                               | `nicknames`                         |
| ADR, GEO, TZ                           | `addresses`                         |
| BDAY, DEATHDATE, ANNIVERSARY, X-ABDATE | `anniversaries`                     |
| BIRTHPLACE, DEATHPLACE                 | the `place` of an Anniversary       |
| TEL, EMAIL                             | `phones`, `emails`                  |
| IMPP, SOCIALPROFILE                    | `onlineServices`                    |
| LANG                                   | `preferredLanguages`                |
| ORG, TITLE, ROLE                       | `organizations`, `titles`           |
| RELATED                                | `relatedTo`                         |
| EXPERTISE, HOBBY, INTEREST             | `personalInfo`                      |
| NOTE                                   | `notes`                             |
| PHOTO, LOGO, SOUND                     | `media`                             |
| URL, CONTACT-URI                       | `links`                             |
| SOURCE, ORG-DIRECTORY                  | `directories`                       |
| KEY                                    | `cryptoKeys`                        |
| CALURI, FBURL                          | `calendars`                         |
| CALADRURI                              | `schedulingAddresses`               |

The non-obvious ones:

- **FN.** Of several, the one with the fewest parameters, the first of
  those; the others go to `vCardProps`. An FN that is no base of its
  ALTID set is none of those.
- **N** (`names.ts`) → `name.components`: 7 components, of kinds
  `surname, given, given2, title, credential, surname2, generation`,
  in the order of the value, an empty one left out. A family name said
  again as a secondary surname, or a suffix said again as a generation,
  is read once, as the latter. A Card has one name, the first N that
  holds one, and a later N is kept in `vCardProps`. FN and N write the
  same Name object, whichever comes first, and `name.vCardParams` is
  N's. `SORT-AS` → `sortAs[kind]`, taken as ORG takes it: only when
  each key has a component of its kind, else the parameter stays whole.
  A key is trimmed, on N and on ORG: `SORT-STRING:Harten, Rene` of a 3.0
  card is two keys. `isOrdered` is never set. `JSCOMPS` is not read and
  stays in `vCardParams`, on N and ADR. A value past the seventh
  component is no N of RFC 9554: the property is kept as it is.
- **ADR** (`addresses.ts`) → 18 components; `LABEL` → `full`, `GEO` →
  `coordinates`, `TZ` → `timeZone`, `CC` → `countryCode`; TYPE
  `home|work|billing|delivery` → contexts.
  - The order is that of the seven components of RFC 6350, and the
    components RFC 9554 added stand where the one they detail stood:
    the extended address for room, apartment, floor and building, the
    street for number, name, block, subdistrict, district, landmark and
    direction (table 2 of RFC 9555).
  - The extended address or the street is not read when its own details
    are set and say every word of it (a run of letters or of digits, in
    any order), and this is said with an `info` that quotes the value
    (`component-dropped`). One that says more is read beside its
    details, said twice and not lost.
  - A parameter is taken when it is what the Address holds: a `geo:`
    URI that is more than its scheme, two letters for `CC` (in
    capitals, as ISO 3166-1 has them), a zone for `TZ`, read as the
    property is; else it stays in `vCardParams`.
  - An ADR that says nowhere (no component, none of the four
    parameters) is kept in `vCardProps`: a `TYPE` alone is no Address.
- **GEO, TZ.** A GEO is a `geo:` URI; one of another scheme is kept in
  `vCardProps`. A TZ is a utc-offset of whole hours −12..+14 →
  `Etc/GMT∓n`, `+0000` → `Etc/UTC`, or a text that looks like
  `Area/Location`, without a space, else `vCardProps`. A zone is told
  by its shape, not looked up in the runtime's database: the same file
  converts the same in every browser. A text that is an offset
  (`TZ:-0500`, as RFC 6350 itself writes) is read as one. So is a name
  where 2.1 and 3.0 want an offset and their reader could not type the
  value (`TZ:Europe/Paris` in a 3.0 card): no name has an escape, so
  the raw text is the name (2026-12-16).
  - The ADR may follow in the card, so a GEO or a TZ that reads waits
    (`ctx.locations`) and is placed by `joinLocations`.
  - Its Address is that of the ADR of its group (the first, if the
    group has several); without a group, that of the one ADR that has
    none, or failing any of the one ADR of the card.
  - It joins that Address when the Address has no such member yet or
    the same one, no `GEO` or `TZ` parameter left unread in
    `vCardParams`, and the line says nothing more than the Address does
    (no parameter left, a context or a `PREF` the Address has too).
  - Else it makes an Address of its own, numbered after those of the
    ADR. The first such Address of a group, or of the properties of no
    group, is the one a later GEO or TZ of that group joins the same
    way when the Address of the ADR does not take it or there is none:
    RFC 9555 2.8.3 wants one Address for a GEO and a TZ that go
    together, and for the ADR, GEO and TZ of no group when the others
    have one.
  - A property that joined is not counted in its group, so an ADR with
    its GEO and TZ keeps no group name.
- **TEL** → `number` verbatim (text or `tel:`). Features only when a
  TEL word of TYPE is present, none made up without one: `cell` →
  `mobile`, `fax`, `main-number`, `pager`, `text`, `textphone`,
  `video`, `voice`, and Apple's `main` → `main-number`. `home|work`
  → contexts. Any other word (`msg`, `x-skype`, Apple's `iphone`,
  `other`) stays in `vCardParams.type`, but for an `x-` word that is
  the label.
- **BDAY, DEATHDATE, ANNIVERSARY** (`anniversaries.ts`) → an
  Anniversary of kind `birth`, `death` or `wedding`. Every one of them
  is an entry, in file order: vCard allows one BDAY and one
  ANNIVERSARY, the `anniversaries` map any number, and a phone profile
  says which of them it writes as `BDAY`.
  - A full date, `YYYY-MM`, `YYYY` or `--MMDD` → PartialDate. `--MM`,
    `---DD`, a time alone and a text → `vCardProps`.
  - A time is a Timestamp only with a whole date and a zone, and when
    it is on the same day in UTC (`19900101T000000+0100` would read as
    the 31st of December). Any other time is dropped with a warning
    (`time-dropped`) and the date kept, a day of a month included.
  - `CALSCALE=gregorian` → `calendarScale` on a PartialDate. A date
    counted in another calendar is kept in `vCardProps`, RFC 9553
    wanting Gregorian numbers whatever the scale and no conversion
    being done here.
  - BIRTHPLACE, DEATHPLACE → `place`: a text (`full`) or a `geo:` URI
    (`coordinates`), an Address with the parameters of its own line.
    The first place that reads goes with the first date of its kind
    that reads, wherever each stands in the card, and a place without
    that date is kept in `vCardProps`, an Anniversary having no place
    without a date.
- **X-ABDATE** (an Apple date that is no anniversary, and what the
  normaliser makes of an Android "other" or custom event) → an
  Anniversary of the vendor kind `remileduc.github.io:other`
  (`ANNIVERSARY_OTHER`), its date read the same way and its X-ABLabel
  the vendor `label`. One that is no date is kept in `vCardProps` with
  its label.
- **CREATED, REV** → `created`, `updated`, a UTCDateTime: an offset is
  converted, no zone is read as UTC, and a date alone (RFC 2426 allows
  one on REV) as midnight UTC, each of the two with a warning
  (`utc-assumed`).
- **RELATED** → `relatedTo[value].relation`. A TYPE word of RFC 9553 is
  a kind as it is; `x-mother` and the eight other words of the phones
  are a kind under the vendor key; `x-custom` is taken and gives none;
  any other `x-` word is the vendor `label`, as on any object, and any
  other word stays in `vCardParams.type`. A relation of no kind has no
  `relation`: the empty one is the default, and the backup writes no
  empty map. The value is the key, so a second RELATED with the same
  value adds its kinds to the Relation of the first (Android holds one
  row per kind: "Alex" as spouse and as child), when that is all it
  says. With a parameter left it is kept in `vCardProps`, a Relation
  holding the parameters of one line, and so is one whose group holds
  another property (`ctx.links.isTied`: a custom X-ABLabel), a Relation
  holding the group of one line.
- **NICKNAME** → one Nickname per list value. `X-KIND` (from the
  normaliser) → the vendor `kind` when it is one of the five kinds; any
  other stays a parameter, and once read it is no parameter left to
  copy. Its label is that of any object: the
  normaliser writes the label of an Android custom nickname as it does
  that of a custom event or relation. Each Nickname of a list has its
  own copy of the parameters of the line. Past 10 000 copies (names
  times parameter values left) the line is kept whole in `vCardProps`:
  a line of 150 KB would otherwise cost the memory of a gigabyte. The
  copies share their strings, so a long value weighs once.
- **ORG** → first component `name`, the rest `units`, an empty unit
  left out. `SORT-AS` is one list whatever its quoting (`"ABC,NAD"` and
  `ABC,NAD`), an item per component; taken only when each item has its
  component, else the parameter stays whole in `vCardParams`.
- **IMPP, SOCIALPROFILE** → `service` from `SERVICE-TYPE`. IMPP sets
  `vCardName: "impp"`, SOCIALPROFILE sets none; a SOCIALPROFILE given
  as text is the `user`, and its `USERNAME` then stays a parameter.
- **EXPERTISE, HOBBY, INTEREST; SOURCE, ORG-DIRECTORY.** `INDEX` →
  `listAs` on a PersonalInfo and on a Directory (ORG-DIRECTORY, and
  SOURCE should one carry it), from 1; `LEVEL` → `level` when it is one
  of the three levels, `beginner|average|expert` being those of
  EXPERTISE.
- **PHOTO, LOGO, SOUND** → a `data:` or `https:` URI verbatim.
- **NOTE.** `AUTHOR` → `author.uri`, `AUTHOR-NAME` → `author.name`,
  `CREATED` → `created` when it is a timestamp, one without a zone read
  as UTC with the warning of the property; a date alone stays a
  parameter.
- **GENDER** has no handler: `vCardProps` only.

### Fallback: `vCardProps`

Anything unmapped → `vCardProps` as jCard, with the group kept in the
`group` parameter: XML, CLIENTPIDMAP, GENDER, JSPROP, the members of an
ALTID set that are not its base, X-ANDROID-CUSTOM leftovers,
the `X-PHONETIC-*` lines that are not read, `X-MS-*`, `X-*`, and
cardinality overflow such as a second
KIND, never the dates of step 5.

- A JSPROP is a patch another converter wrote for itself: it is kept,
  not applied.
- A property whose name the parser flagged invalid is kept here like
  any other: the validator accepts the entry, and on export the writer
  leaves it out and says so.
- A stray `BEGIN` or `END` kept as a property with an empty value is no
  data: it is dropped with an `info` (`begin-end-dropped`). One with a
  value (`BEGIN:VCALENDAR`) is kept like any other.
- A property that has a handler and is kept here is missing from where
  the user looks for it, so it is said, `not-converted`: a `warning`
  when its handler did not read it (`BDAY:circa 1800`, a second UID, a
  MEMBER without `KIND:group`), an `info` for the member of an ALTID
  set that is not its base. The message names the property and not the
  reason, which each handler would have to give. A property without a
  handler is kept without a word: nothing of the Card is missing. So is
  an empty one (`N:;;;;`, `ORG:`), which phones write in every export.

The jCard of a property (RFC 7095, `jcard.ts`):

- Name and parameter names in lowercase; a parameter with one value is
  a string, with several a list; `VALUE` is no parameter, the type says
  it; the group is the last parameter, `group`.
- The type is the kind of the value in the model: text is unescaped, a
  list is several values, a structured value one array with `""` for an
  empty component and a list for a component of several; numbers and
  booleans are JSON ones.
- Dates, timestamps and offsets are written in extended form
  (`1996-04-15`, `T10:22:00Z`, `-05:00`), from the typed value as the
  writer does; a truncated time has the basic form only, its zone
  included (`T-2050+0530`). So a stated `VALUE=date` is
  `date-and-or-time` here, as it is in the model and in what the writer
  gives back.
- A value the reader could not type is `unknown`, or the type its
  `VALUE` states (`unknown` again when it states `text`), with its text
  as written, escapes kept: M5 reads a string under a type that is not
  text as that raw text.
- Parameter names that cannot be kept are dropped with a warning
  (`parameter-dropped`): the keys no Card can hold (`__proto__`, over
  255 characters) and `GROUP`, which would be read back as the group.

### Validation and the cap per card

`validateCard` runs on the result. It checks types only: formats, ranges
and the rules between properties (the `no` rows of
`docs/jscontact-constraints.md`) are the converter's own to get right,
held by its tests. A refusal is a converter bug, surfaced as an `error`
issue of the converter's own code (`card-invalid`), with the validator's
`path` and its code in the message; the Card is returned all the same,
so the contact is not lost with it.

One refusal is no bug and no `card-invalid`: the size of the Card. The
parser caps the content lines of a whole input (`maxContentLines`), and
a card has the cap of the validator, 100 000 values in a Card, which
some 20 000 lines or one line of as many values go over. It comes
sooner for a property kept with all its components: at 4 000 `ADR` kept
in `vCardProps` (143 KB), 8 300 `N`, 20 000 `ADR` converted, 25 000
`BDAY`, or one `N` of 33 000 values (67 KB).

- No count of lines tells it ahead (a MEMBER is one value, an ADR kept
  in `vCardProps` twenty-five), so the card is converted whole and,
  when the validator refuses the size of the result, converted again
  for a run of its first properties that fits, found by bisection: up
  to nineteen conversions more, of a card no phone writes.
- The Card of that run is returned with one `error`, `card-truncated`,
  on the first property left out, which says how many are. So a
  property too large by itself cuts the card where it stands, and what
  follows it goes too.
- It is the longest such run whenever a longer run makes a larger Card,
  which a property read ahead can undo (a `KIND:group` after 25 000
  MEMBER lines makes each one value where it was a property kept): the
  Card is then valid and shorter than it could be.

### JSContact → vCard: profiles

M5. A profile is the version its file is written in and a list of
_emitters_, one per part of the Card. An emitter reads the Card and
files properties in a context, the mirror of the one the handlers
share. The context holds:

- the properties, in the canonical readable order ("Human-readable
  output rules") whatever the order of the emitters;
- for each property the JSON Pointer of what it was made from, which is
  the `path` of any issue about it, the writer's included;
- the groups: an `itemN` name is given by an allocator that steps over
  every group the Card names, indexed once per card;
- the issues, capped per code as everywhere.

Most emitters are shared. They build a property in 4.0 semantics, the
shape the handlers read, and the writer gives it the syntax of the
version: `TYPE=PREF`, inline base64 for a `data:` URI, a `UID` as text,
a `GEO` as `lat;lon`, extended dates. A phone profile has an emitter of
its own only where its importer does not read that shape. The `rfc`
profile is RFC 9555 Appendix A in reverse, less what the import leaves
out: no JSPROP, JSCOMPS or PROP-ID, and an ALTID only from what an
import kept, a pronunciation aside ("Phonetic names of the phones").

Rules of every profile:

- **What the import read is written back.** A Card that came from an
  export of the target and was not changed loses nothing: its file
  imports as the same Cards (`diffCardSets` gives no change), and the
  profile raises neither of its loss codes on it but for what the phone
  does not read of its own export, which is a short list ("What Android
  does not read of its own export"). This is the promise the `android`
  profile is built on: a backup of a phone restores that phone.
- **An extension only where the standard property is not read.**
  `android` writes standard 3.0 wherever AOSP reads it (`N`, `FN`,
  `TEL`, `EMAIL`, `ADR`, `ORG`, `TITLE`, `NOTE`, `URL`, `BDAY`,
  `NICKNAME`, `PHOTO`, `IMPP:sip:`), and an `X-ANDROID-CUSTOM` row or a
  legacy `X-` property only for what AOSP drops or misreads in its
  standard form. `apple` likewise with Apple's `X-` properties.
- **`vCardParams` go back as parameters** of the line of their object:
  `group` as its group, and the words of `type` beside those the
  emitter writes (`CAR`, `ISDN`, `MSG`, a `CELL` on an email). The
  writer drops what the version cannot carry and says so. One word is
  the profile's: on `android` a kept `other` is `X-OTHER` on an `ADR`,
  where AOSP defaults to Home, `OTHER` on a `TEL`, where AOSP knows
  the word, and no type on an `EMAIL`, where it would be a custom
  label and AOSP shows Other for none (said, an `info`).
- **Nothing is left out in silence** ("Loss report").
- **No value aborts an export.** A Card is one `validateCard` accepts
  and no more: a `pref` of 500, a month 13, a Name of no component, a
  word no enum lists are all input (the `no` rows of
  `docs/jscontact-constraints.md`). An emitter leaves out what it
  cannot write and reports it. Nothing is keyed by a long text of the
  Card, and none is asked of a table (a group, a word of `TYPE`, the
  name of a kept property): a card of 10 000 entries exports in linear
  time.

What each profile writes. "No place" is a value left out and said
(`not-exported`, an `info`). The table is the contract of the three
checkpoints that build it; a cell one of them changes is a decision of
its own in decisions.md.

| Card data                | `android` (3.0)                                    | `apple` (3.0)                                      | `rfc` (4.0)                     |
| ------------------------ | -------------------------------------------------- | -------------------------------------------------- | ------------------------------- |
| name                     | `N` 5 comps + `FN`, always both (AOSP builds the   | `N` 5 comps + `FN`, derived from `nameLine` when   | `N` 5 comps, 7 with what RFC    |
|                          | display name from FN); a Card with no name: both   | the Card has none                                  | 9554 added; `FN` (derived with  |
|                          | empty ("Names"); a component of several values     |                                                    | `DERIVED=TRUE`)                 |
|                          | as one text, a space between them (warning)        |                                                    |                                 |
| sortAs                   | no place: AOSP reads a sort key as a phonetic name | no place                                           | `SORT-AS` on `N` and `ORG`      |
| phonetic                 | `X-PHONETIC-FIRST/MIDDLE/LAST-NAME` ("Phonetic     | same                                               | a second `N` or `ADR` with      |
|                          | names of the phones"); of an Address: no place     |                                                    | `PHONETIC`, in an ALTID set     |
| nicknames                | `NICKNAME`, one per line (AOSP does not split      | `NICKNAME`, one per line; kind and label: no place | `NICKNAME;X-KIND=`, one per     |
|                          | lists); with a vendor kind, in its place:          |                                                    | line; label as a group          |
|                          | `X-ANDROID-CUSTOM:.../nickname;n;<type>;<label>`   |                                                    |                                 |
| phones                   | `TEL;TYPE=` from the features and contexts (CELL,  | `TEL;type=CELL;type=VOICE;type=pref`, `IPHONE`,    | `TEL` as held (`VALUE=uri` for  |
|                          | HOME, WORK, FAX, PAGER, VOICE) and from            | `MAIN`; label → `itemN.` + `X-ABLabel`             | a `tel:` number) + `PREF=n` +   |
|                          | `vCardParams.type` (CAR, ISDN, MSG); `pref` 1 →    |                                                    | TYPE                            |
|                          | PREF; label → `TYPE=X-<label>` (AOSP strips `X-`); |                                                    |                                 |
|                          | a feature AOSP has no type for as its word (MAIN,  |                                                    |                                 |
|                          | TEXT), shown as a custom label (warning); a `tel:` |                                                    |                                 |
|                          | URI as its number; warning when the number has     |                                                    |                                 |
|                          | letters, an extension or what else AOSP strips,    |                                                    |                                 |
|                          | and when AOSP shows one of two types it knows      |                                                    |                                 |
| emails                   | `EMAIL;TYPE=` HOME, WORK, PREF, a `CELL` kept in   | `EMAIL;type=INTERNET;type=HOME;type=pref`; label → | `EMAIL;PREF=n;TYPE=`            |
|                          | `vCardParams.type`, `X-<label>`; never `INTERNET`  | `itemN.` + `X-ABLabel`                             |                                 |
|                          | (a custom label "INTERNET" on Android)             |                                                    |                                 |
| addresses                | `ADR;TYPE=` HOME, WORK, PREF, `X-<label>`, and     | `itemN.ADR;type=HOME` 7 comps + `itemN.X-ABADR:cc` | `ADR` 7 comps, or 18 with the   |
|                          | `X-OTHER` for a kept `other` (AOSP defaults to     | + optional `X-ABLabel`; `full`, coordinates and    | street and extended said too,   |
|                          | Home); 7 comps, the details joined into street and | zone as `android`                                  | + `LABEL`, `CC`, `GEO`, `TZ`    |
|                          | extended; `full` not written (AOSP rebuilds it)    |                                                    |                                 |
|                          | but as the street of an Address of no component;   |                                                    |                                 |
|                          | country code, coordinates, zone: no place          |                                                    |                                 |
| organizations / titles   | `ORG:company;dept`, each followed by the `TITLE`   | same                                               | `ORG`, `TITLE`, `ROLE`; a title |
|                          | that names it (AOSP gives a title to the first     |                                                    | and its organization in one     |
|                          | organization that has none); a `role`: no place    |                                                    | group                           |
| anniversaries            | last `birth`: `BDAY` (yearless as `--MM-DD`);      | first `birth`: `BDAY` (yearless as                 | `BDAY` for each `birth`,        |
|                          | earlier births, weddings and `other`:              | `1604-MM-DD;X-APPLE-OMIT-YEAR=1604`); weddings,    | `ANNIVERSARY`, `DEATHDATE` +    |
|                          | `X-ANDROID-CUSTOM:.../contact_event;d;<type>;…`    | `other`, later births: `itemN.X-ABDATE` +          | places, `X-ABDATE` for `other`  |
|                          | ("Dates"); `death`, places: no place               | `X-ABLabel` ("Dates"); `death`, places: no place   |                                 |
| relatedTo                | `X-ANDROID-CUSTOM:.../relation;name;<type>;label`, | `itemN.X-ABRELATEDNAMES` + `X-ABLabel`, one line   | `RELATED;TYPE=` (vendor keys as |
|                          | one row per kind; no kind, or one Android has no   | per kind: `_$!<Mother>!$_` for Apple's list, else  | `x-…`), `VALUE=text` unless the |
|                          | type for: type 0 with the label or the word; `;`   | the word or the label; a key that is a URI: no     | key is a URI; label as a group  |
|                          | in a name replaced by a space (AOSP mis-splits); a | place                                              |                                 |
|                          | key that is a URI: no place                        |                                                    |                                 |
| onlineServices           | the legacy property AOSP reads for the service     | `itemN.IMPP;X-SERVICE-TYPE=Skype:skype:…` for a    | `IMPP;SERVICE-TYPE=`,           |
|                          | (`X-AIM`, `X-MSN`, `X-YAHOO`, `X-ICQ`, `X-JABBER`, | `vCardName` of `impp`, else                        | `SOCIALPROFILE`                 |
|                          | `X-SKYPE-USERNAME`, `X-GOOGLE-TALK`), or for the   | `X-SOCIALPROFILE;type=twitter;x-user=`             |                                 |
|                          | scheme of the URI when it names none (info); the   |                                                    |                                 |
|                          | handle decoded from the URI, with HOME, WORK, PREF |                                                    |                                 |
|                          | and `X-<label>`; `X-QQ` and `X-NETMEETING` written |                                                    |                                 |
|                          | though AOSP reads neither (warning); `sip:` →      |                                                    |                                 |
|                          | `IMPP:sip:`; any other, and a user name: no place  |                                                    |                                 |
| media                    | `photo`: `PHOTO;ENCODING=b;TYPE=JPEG:` base64, the | same; of what it kept, `X-ABCROP-RECTANGLE` alone  | `PHOTO`, `LOGO`, `SOUND` as     |
|                          | writer decoding its `data:` URI; an `https:` photo |                                                    | held                            |
|                          | (not restorable), a `logo` (AOSP would read it as  |                                                    |                                 |
|                          | a photo), a `sound`: no place                      |                                                    |                                 |
| notes, links             | `NOTE`, `URL` (AOSP has one type of website: label | `NOTE`, `itemN.URL` + label                        | `NOTE`, `URL`, `CONTACT-URI`    |
|                          | and kind have no place); the author and the date   |                                                    |                                 |
|                          | of a note: no place                                |                                                    |                                 |
| keywords                 | `CATEGORIES` (ignored by AOSP, harmless)           | `CATEGORIES` (ignored by Apple)                    | `CATEGORIES`                    |
| kind, members            | `group`: card skipped + warning (it would import   | `group`: `X-ADDRESSBOOKSERVER-KIND:group` +        | `KIND`, `MEMBER`                |
|                          | as a contact); `org` and any other kind: no place  | `-MEMBER`; `org`: `X-ABShowAs:COMPANY`; any other  |                                 |
|                          |                                                    | kind: no place                                     |                                 |
| uid, updated, prodId     | `UID`, `REV`, `PRODID` (ignored by AOSP, harmless) | `UID`, `REV`, `PRODID`                             | `UID`, `REV`, `PRODID`          |
| created, language        | no place                                           | no place                                           | `CREATED`, `LANGUAGE`           |
| speakToAs, personalInfo, | no place                                           | no place                                           | the properties of RFC 6350 and  |
| preferredLanguages,      |                                                    |                                                    | RFC 9554 the import reads       |
| calendars,               |                                                    |                                                    |                                 |
| schedulingAddresses,     |                                                    |                                                    |                                 |
| cryptoKeys, directories  |                                                    |                                                    |                                 |
| localizations            | no place                                           | no place                                           | no place                        |
| vCardParams              | back as parameters; the writer drops what 3.0 has  | same                                               | back as parameters              |
|                          | not and says so                                    |                                                    |                                 |
| vCardProps               | written back when the property is legal in 3.0     | same                                               | written back                    |
|                          | syntax and has no `ALTID` (3.0 has none, so the    |                                                    |                                 |
|                          | phone would show the other language as one more    |                                                    |                                 |
|                          | value); else no place                              |                                                    |                                 |
| unknown vendor property, | no place                                           | no place                                           | no place                        |
| unknown word of an enum  |                                                    |                                                    |                                 |

**Loss report.** What the file will not give back is an issue with the
`path` of the value, so the export dialog shows "what this phone will
not get back" before the file is written. The converter has two codes
for it, added to `CONVERT_ISSUE_CODES`:

| Code             | Severity | Raised when                                   |
| ---------------- | -------- | --------------------------------------------- |
| `not-exported`   | info     | the target has no place for a value: left out |
|                  | warning  | a whole card is left out (a group, `android`) |
|                  | error    | a value that has a place cannot be written (a |
|                  |          | date of a month 13)                           |
| `export-altered` | warning  | a value is written and the target will read   |
|                  |          | another: a number AOSP strips, a kind written |
|                  |          | as a label, a second `BDAY`                   |
|                  | info     | the file says what the Card does not: an `FN` |
|                  |          | derived on a phone, which has no `DERIVED`    |

- The issues of the writer keep their code and their severity
  (`param-not-in-30`, `pref-not-in-30`, `property-not-written` and the
  like) and take the `card` index and the `path` of their property in
  `exportVCards`. A caller that runs `serializeVCards` itself on the
  result of `jscontactToVCard` has them without a path.
- The pointer is where `diffCards` tells the loss: the member when the
  entry stays the same entry (`/addresses/adr1/countryCode`), the entry
  when it is left out or when the loss changes what pairs it
  (`/anniversaries/date2`), the list when a component goes
  (`/name/components`), the object when all of it goes (`/speakToAs`).
  The round trips pass the pointers as `ignore` and hold the rule, so
  `ignore` needs nothing more than it has.
- The record of a Card is no exception: a `created` a phone has no
  place for is a loss like another, with its pointer. `prodId` is
  written back; `opts.prodId` replaces it without a word, being what
  the caller asked for.
- No profile is lossless, `rfc` included: `localizations` and whatever
  else of a Card has no vCard property are a reported loss. The JSON
  backup is the lossless format.

**Names.** `N` holds the components by kind. A secondary surname is
said in the family names too and a generation in the suffixes, as RFC
9554 asks and the import reads, so the five components of 3.0 lose
neither. The phone emitters write the five components of an `N` and
the seven of an `ADR` themselves: the writer has nothing to cut and no
warning to give. `FN` is `name.full`. Without one it is derived, and
from what depends on who reads it:

- `rfc`: what a contact list would show (`displayLine`: the name, a
  nickname, the organization, a job title, a number, an address), with
  `DERIVED=TRUE`, which the import skips. A Card nothing names has an
  empty one, not the "(no name)" of a list: the file would say it as a
  name (2026-12-17).
- `android`: the components in reading order and nothing else. AOSP
  stores an `FN` as the name of the contact, so a contact that has no
  name gets none made of its organization or of a phone number: `N`
  and `FN` are then both empty.
- `apple`: `nameLine` (the name, a nickname, the organization, a job
  title), Apple itself writing the organization as the `FN` of a
  company.

A derived `FN` on a phone is said (`export-altered`, an `info`): the
file reads back with a `name.full`. What the emitters need of
`display-name.ts` is exported from `jscontact` in the second tier.

**Labels.** An object that holds a label (`label` or the vendor one)
gives it back the way the target reads it.

- `rfc` and `apple`: the line goes in a group of its own with an
  `X-ABLabel`, as figure 40 of RFC 9555 has it. `apple` writes a word of
  Apple's own list in Apple's form (`_$!<Mother>!$_`,
  `APPLE_BUILTIN_LABEL`).
- A label that is the word of Apple's list its object holds beside it
  (`BUILTIN_LABEL`) is written in Apple's form by `rfc` and `apple`,
  wherever the profile writes the label of that object, so the line
  Apple wrote comes back. `android` writes the word, as a text: that
  it was one of Apple's has no place there, which is said.
- `apple`, where Apple says by a label what the Card says otherwise:
  the kind of a relation and of a date, a kept `other` on an email and
  on a link, and the service of an IMPP, which the import drops for
  saying the service again ("As built: the `apple` profile").
- `android`: `TYPE=X-<label>` on `TEL`, `EMAIL` and `ADR`, the
  properties AOSP reads a custom type of, and on the legacy line of an
  IM account, where AOSP writes one and reads none. The label of a
  nickname, of an "other" date and of a relation is a field of its
  `X-ANDROID-CUSTOM` row. Any other label has no place.
- AOSP holds a type or a custom label, not both: beside a word it
  knows for the property (`HOME`, `WORK`, `CELL` and the like) it
  shows the type, and with none the first word it reads that it does
  not know, which may be a feature or a context (`TEXT`, `BILLING`).
  It reads the words in an order of its own, not that of the line
  (`readOrder` of `android.ts`; interop.md, "Android: import"), and
  reads past `PREF`, a `FAX` on a phone, and `DOM`, `INTL` and
  `PARCEL` on an address. The label is written all the same, the file
  giving it back, and that is said (`export-altered`, a `warning`).
- A label a `TYPE` word cannot hold (a comma, for which the writer
  leaves out the whole property, a quote, a control character) is not
  written, and the property is: `not-exported`, on the label.
- A label the import reads as a word of its own (`Skype` on any
  property, `Other` on an address) comes back as that word and no
  label. The phone shows the same text; it is said (`export-altered`).

Dates: a Card holds any number of anniversaries and a profile writes
back what the import read.

- `android` writes what AOSP exports itself: the last `birth` as
  `BDAY`, each earlier one as a `contact_event` row of type 3, each
  `wedding` as a row of type 1, and the vendor kind `other` as a row of
  type 2, or of type 0 with its label when it has one. So a second
  birthday is restored.
- `apple` writes a `wedding` as `itemN.X-ABDATE` with
  `_$!<Anniversary>!$_`, and `other` the same way with its label. It
  has one `BDAY`: a later `birth` is an `itemN.X-ABDATE` labelled
  `Birthday`, so the phone shows the date, and the change of kind is
  said (`export-altered`). A date of no year is written in the year
  1604 with `X-APPLE-OMIT-YEAR=1604`, on either property.
- `rfc` writes every `birth` as a `BDAY`. RFC 6350 allows one, the
  import reads them all, and keeping the date wins over the
  cardinality; each one after the first is said (`export-altered`). The
  vendor kind `other` is an `X-ABDATE`, the form the import reads, the
  RFC having none.
- A `death` and the `place` of a date have no place on a phone.
- A Timestamp is written whole by `rfc`. A phone gets its date, which
  is the day written (the import makes a Timestamp of no other), and
  the time has no place. No phone export of the fixtures holds one.
- A date no calendar has is left out (`not-exported`, an `error`).

**Phonetic names of the phones**, both ways. The two phones write the
pronunciation of a name as `X-PHONETIC-FIRST-NAME`, `-MIDDLE-NAME` and
`-LAST-NAME`. A Card holds it as the `phonetic` of the components, with
a `phoneticScript` or a `phoneticSystem` for the Name.

- Import (`names.ts`, since checkpoint 3 of M5): the three lines are
  read together or not at all, as an X-ABLabel is. Each is the `phonetic` of
  the one component of its kind (`given`, `given2`, `surname`) in the
  Name the Card takes, and `phoneticScript` is the one script every
  letter of the three is of. When a line has no such component or
  several, when the letters are of two scripts or of none of the list,
  or when the Name has a pronunciation already, the three stay in
  `vCardProps`, as they all did before.
- The script is read off the text with `\p{Script_Extensions=...}`
  against a fixed list of compiled expressions, Japanese first (`Kana`,
  `Hira`, then `Hang`, `Bopo`, `Latn`, `Cyrl`, `Grek`, `Arab`, `Hebr`,
  `Deva`, `Thai`, `Hani`). The expression
  takes the four-letter codes of ISO 15924, which are the values of
  `phoneticScript`, and throws on one it does not know: none is built
  from the input. It is the extended property because the long vowel
  mark of a kana name is of script Common. A character of no script (a
  space, a hyphen, a digit) counts for none, and lines of no letter
  say no script. A line read is a line the Card has a place for: one
  that is not read is said (`not-converted`), and what a line says
  besides its text, by a parameter or a group, is said to be dropped.
- Export, phones: the `phonetic` of the `given`, `given2` and `surname`
  components as the three lines, after `N`. A pronunciation of another
  component or of an Address, and a `phoneticSystem`, have no place.
  The script is not written: the import reads it off the letters, and
  a `phoneticScript` that is not theirs is said to read back as
  theirs. Lines the import would not read (two components of one
  kind, letters of two scripts) are written for the phone all the
  same and said to read back in `vCardProps` (`export-altered`).
- Export, `rfc`: a second `N` or `ADR` with `PHONETIC`, and `SCRIPT`
  for a script, in an ALTID set with the first, as RFC 9554 has it and
  the import reads it. The set takes an ALTID no set of the Card has,
  the one ALTID a profile makes itself, and never the `altid` the
  object kept in `vCardParams`: a base keeps one for what else its set
  held, with which the two lines would be no pair. The kept one gives
  way, which is said (`not-exported`, an `info`).
- `SOUND;X-IRMC-N` of a 2.1 card stays in `vCardProps` and is written
  back as it came. Whether AOSP reads it in a 3.0 file is unverified.

**What Android does not read of its own export** (interop.md, to be
confirmed on a device) is written back all the same:

- an `X-QQ` or `X-NETMEETING` account, which AOSP exports and does not
  import: said (`export-altered`);
- the phone types `TLX` and `MSG`, which come back as custom labels,
  and "company main" (`WORK;PREF`), which comes back as a primary work
  number: not said, the file being the one the phone wrote;
- a work mobile and a work pager (`WORK;CELL`, `WORK;PAGER`), which
  come back as a work number and as a pager (device run #1): said
  since checkpoint 3.5 (`export-altered`), as for any two types AOSP
  knows, the words written as the phone wrote them;
- a `;` in the name of a relation, which breaks the row: replaced by a
  space and said (`export-altered`);
- the custom label of an IM account, which AOSP writes as `X-<label>`
  and does not read: not said, the file being the one the phone wrote.

**`vCardProps`.** An entry is written back from its jCard, where the
canonical order puts the `X-` properties. A typed value is formatted
again from the value (a `VALUE` the writer derives, a date in the form
of the version); a string under a type that is not text is the raw text
the reader kept, written byte for byte.

- The empty `FN:` and `N:;;;;` a phone profile writes for a contact of
  no name are kept by no import (Package 3, step 5), so the Card comes
  back the same and nothing is written twice. A kept entry of that
  shape, which only a Card written by hand has, is not written
  (`not-exported`, an `info`).
- An entry named BEGIN, END or VERSION, or any other entry no line can
  hold (the JSON is hostile input), needs no check here: the writer
  leaves the property out and reports it (`property-not-written`), so
  one entry never aborts the export of every card.

The Android and Apple emitters are compatible with each other's importers
in practice (each ignores the other's `X-` properties), so a later
`universal` profile can emit both sets once device testing confirms it; the
one conflict is yearless birthdays, where the profiles must differ.

**As built: the skeleton** (checkpoint 1 of M5; `src/export/`, the
import half staying where it was).

- An emitter is the members of a Card it answers for and a function
  (`Emitter`, `context.ts`); a profile is a version and its emitters
  (`profiles.ts`). Once they have run, each member of the Card that no
  emitter of the profile names is one loss, `not-exported` at
  `/<member>`. The one sweep says the parts that wait for their
  emitter, the "no place" cells of the table (`created` on a phone) and
  a vendor property.
- `@type` and `version` are no data of the contact. A file says no
  version of JSContact and is read as a Card of "2.0", so a Card of
  another version is told so (`not-exported`, at `/version`).
- The context files a property at a place of the canonical order
  (`PLACES`; the place `ORG` holds an ORG and what goes with it) with
  its pointer. `close()` gives the properties place after place, in the
  order each place was given them, and the pointers beside them.
- The group allocator is the normaliser's (`groupAllocator`), given
  every group the Card names: on a `vCardProps` entry and in the
  `vCardParams` of an object, however deep. The Card is walked once, by
  the first property that asks for a group.
- `jscontactToVCard` returns a card of version "4.0" whatever the
  profile, and `exportVCards` gives the writer the version of the
  profile. An issue of the writer loses its `propertyIndex`, an index
  into a model the caller does not have, for the `path` of its
  property.
- The writer rewrites three things without an issue of its own, and
  the context says each when the property is filed (`export-altered`,
  a `warning`): a carriage return in a text, vCard having one line
  break, read back as a line feed; any line break in a text kept raw,
  written as the two characters `\n`; a lone surrogate, written as
  U+FFFD. No import gives the first: the normaliser reads a text with
  line feeds only (Package 1, "Standard rules"). It is there for a
  Card written by hand.

The values of the Card (`card-values.ts`):

| Member               | Written as                                      |
| -------------------- | ----------------------------------------------- |
| `uid`                | UID: a URI when it has a scheme, else a text,   |
|                      | which 4.0 states (`UID;VALUE=text:`)            |
| `kind`               | KIND, a kind of RFC 9553; any other: no place   |
| `members`            | a MEMBER each, of a Card of kind `group`; of    |
|                      | any other Card: left out, an `error` (the       |
|                      | import reads the MEMBER of a group only)        |
| `keywords`           | one CATEGORIES                                  |
| `language`           | LANGUAGE when it has the shape of a tag         |
|                      | (`LANGUAGE_TAG`); else left out, an `error`     |
| `created`, `updated` | CREATED, REV; what is no UTCDateTime of a real  |
|                      | date: left out, an `error`                      |
| `prodId`             | PRODID, or `opts.prodId` in its place           |

- `kind`, `members`, `created` and `language` are of `rfc` alone so
  far: a phone has no place for the last two, and its `kind` and
  `members` are of checkpoints 3 and 4.
- A fraction of a second, which RFC 9553 allows and
  `Date.toISOString` writes, has no place in a vCard timestamp: the
  value is written to the second and that is said (`export-altered`, a
  `warning`).
- An empty text (a `uid`, a `prodId`, a keyword, a member) makes no
  property, the import reading none of an empty one: `not-exported`,
  an `info`. So does an empty `name.full`, and an `FN` is derived.
- A keyword or a member longer than a key the import reads (255
  characters as a path writes it) is left out, an `error`: written,
  the import would keep its whole line in `vCardProps`.
- A leap second is written, and read back as the second after: said
  (`export-altered`, a `warning`).
- A phone that has nothing to derive an `FN` from gets an empty `FN:`,
  3.0 wanting the property. The import reads it as no name and keeps
  none (since checkpoint 3), so the file of a phone written and read
  again is the same Card.

`vCardProps` (`jcard.ts`), on top of the rules above:

- The value of an entry is told by its type and its shape. Under
  `text`: one array is a structured value, several texts a list, one
  text a text. Under any other type: one value, typed when it reads as
  its type (a date, a timestamp, an offset, a number, a boolean), else
  the raw text under the `VALUE` of its type.
- An entry whose values are not those of its type (a number under
  `uri`, two URIs) is left out: `not-exported`, an `error`.
- A text under a property the registry does not know comes back as
  the text it is: the writer states `VALUE=text` there (Package 1,
  "Writer").
- A list or a structured value where the reader of the property takes
  another shape (a list under an `X-` property, a text under GENDER)
  is written as held and reads back otherwise: `export-altered`, an
  `info`. No file gives such an entry; a Card written by hand does.
  The same is said of a timestamp a phone gets under a property that
  has none by default (`X-FOO;VALUE=timestamp:` of a 4.0 file): 3.0
  writes `VALUE=date-time`, read back as a date and time.
- A message quotes the name of an entry as it quotes a value
  (`excerpt`): the name is input, of any length.
- A phone gets no entry that has an `ALTID`, as the table has it
  (`not-exported`, an `info`).
- Not said by the skeleton, and no import makes either: an entry the
  import would read (below, "As built: the `rfc` profile"), and an
  entry that is not in the form the import writes (a name in capitals,
  a `value` parameter, a date in basic form), which reads back in that
  form.

**As built: the `rfc` profile** (checkpoint 2 of M5). Nothing is
pending for `rfc`: every member of a Card has its emitter or is said,
and every kept property is written back.

- An emitter reads an object through a `Source` (`source.ts`), as a
  handler reads a property through `ParamReader`. What it takes of the
  object it writes or says; each member it did not take is one
  `not-exported` at its pointer once the property is filed. So a vendor
  property, a `vCardName` that says nothing and a member vCard has no
  place for (`isOrdered`, `defaultSeparator`, the kind of a key) are
  said in every object as they are in the Card, with no line of code
  per member. A test holds an object of each type of the registry to
  it (`export/members.test.ts`).
- The parameters of a line go through a `ParamWriter` (`params.ts`):
  those the emitter sets, then what the object kept in `vCardParams`,
  the kept words of `TYPE` after the emitter's own. A kept parameter
  the emitter says itself gives way, and that is said.
- The tables of the import are read backwards (`inverse`), not written
  a second time: the contexts, the features of a phone, the levels of
  an expertise, the kinds of the components of N and ADR and where RFC
  9554 has one said again.
- An entry without the value it is made of (an EmailAddress of no
  address, a Note of no text) is left out whole and said of the entry,
  an `info`: the import makes none of an empty value.

Names and addresses (`names.ts`, `addresses.ts`, `phonetics.ts`):

- The components go to the place of their kind. A separator, a kind of
  a vendor and an empty value have none: one `not-exported` at the
  list. The file gives the components back in the order of its
  property. Where the Card states an order (`isOrdered`), that is said
  (`export-altered`, an `info`, at the list); where it states none
  there is none to lose, and `diffCards` reads the list as a set.
- N has the five components of RFC 6350, and seven when the name holds
  a secondary surname or a generation. It is not written for a Name of
  no component. A surname that is also
  a secondary surname, or a credential that is also a generation, is
  read once, the import taking one for the other said again:
  `export-altered`, a `warning`.
- `SORT-AS` is one value, the list RFC 6350 prints
  (`SORT-AS="Harten,Rene"`): the writer leaves an empty value of a
  list out, which would move the keys after it. A key that holds a
  comma or a space at an end, the import splitting and trimming, and
  the key of a kind the name has no component of are left out, an
  `error`.
- ADR has the seven components of RFC 6350 when the Address holds no
  kind RFC 9554 added: the street is its `name`, the extended address
  its `apartment`, as the import reads them, so the address of a phone
  is written as the phone wrote it. With one such kind it has the
  eighteen. The extended address and the street are then made of the
  components that say them in detail, joined by a space and nothing
  else: a word more than the details have would be read as a component
  of its own. They are joined in the order of the Card when it states
  one (`isOrdered`), which is what a reader of seven components shows,
  else in that of the property.
- `full`, `countryCode`, `coordinates` and `timeZone` are LABEL, CC,
  GEO and TZ, each when the import reads it back: two letters, a
  `geo:` URI, a name of the shape `Area/Location`; any other is left
  out, an `error`. A country code in small letters reads back in
  capitals, and the two characters `\n` of a full address as a line
  break: both said. An Address that says nowhere a vCard can hold is
  left out, an `error`.
- An Address the import made of a GEO or a TZ is an ADR too, with the
  parameters that line had. One an ADR would read as a member of the
  Address (a `LABEL` of one value, any `PHONETIC`) is left out and
  said, the Address saying no such thing.
- A pronunciation is the second property of an ALTID set, each value
  at the place of the one it says. `PHONETIC` is the system when it is
  one of RFC 9554, else `script` with the script. Without either the
  pronunciation is not written (`not-exported`, an `error`, at the
  list); a system or a script of no pronunciation has no place.

Entries (`entries.ts`, `anniversaries.ts`):

- TEL is a URI when the number has a scheme and no space, else a text.
  RELATED the same, by its key.
- An OnlineService is an IMPP by its `vCardName` when it has a `uri`;
  any other is a SOCIALPROFILE, of the `user` as a text when it has no
  `uri`.
- The kind of a resource says its property. Of a kind vCard has no
  property for, a calendar, a directory and a media entry have no
  place; a link and a key are written and the kind alone is said.
- ORG is followed by the titles that name it, in one group with it.
  A unit of no name is not written, which is said at the list of the
  units. A title that names an organization the file has not is
  written as one of none, an `error` on its `organizationId`.
- A title that kept a group of its own, which is not that of its
  organization, stays in it: taken out, it would leave what else that
  group ties. No line then says its link. The import makes it again
  where it links the titles of a phone (one organization, no title a
  group links, each title of its kind); elsewhere the link is said to
  be lost (`not-exported`, an `info`, on `organizationId`).
- Titles that name no organization, each of its kind, in a Card of one
  organization, read back as held in it, which is what the import does
  for a phone: said, an `info` (`export-altered`) at the title. A
  Title that leaves its `kind` to the default is a TITLE with nothing
  said: the import states the kind, and the diff reads the two as one.
- Every `birth` is a BDAY, every `wedding` an ANNIVERSARY and every
  `death` a DEATHDATE: each after the first of its property is said
  (`export-altered`, a `warning`), RFC 6350 having one. The place of a
  date is read with the first date of its kind, so the one that has a
  place is written first, and a second place has none. A place is its
  `full`, else its `geo:` coordinates. A `calendarScale` other than
  `gregorian` has no place, the numbers being Gregorian whatever the
  calendar they were entered in. The year 1604 with a month reads back
  as no year, being the one Apple writes for none: said, a `warning`.

Labels and groups:

- A label is the X-ABLabel of a group. The import gives the label of a
  group to all it holds, and to none beside a property kept as it
  came. So the entry stays in the group it kept only when every object
  of that group holds that label and no `vCardProps` entry is in it:
  else it takes a group of its own, and the one it kept is said to be
  lost. The label is what a phone shows; the tie is not.
- A label the import would not give back is left out, an `error`: a
  blank one, one in the form of Apple's own list (`_$!<Home>!$_`), one
  over 100 000 characters. A label that equals the word its object
  holds as Apple's own is written in Apple's form (`builtinForm`,
  since 2026-12-22): the form is then what is measured, what is
  compared with the label of a kept group, and no text that says the
  service of an IMPP again. A word the form cannot give back, one that
  holds a line break, is written as a text. Beside a label it does not
  equal, or beside none, the member has no place, which is said. The label of an IMPP that says its service
  again is dropped by the normaliser: left out, `export-altered`. A
  line the writer refuses takes its label with it.
- Without a label, a word `x-...` of the `TYPE` an entry kept reads
  back as its label, being what Android writes for one: said at the
  entry, an `info`.
- The import keeps the name of a group that ties properties, and of no
  other: not of one property alone, nor of titles with their one
  organization. When what is written of a group ties nothing more, the
  group an object kept is said to be lost (`not-exported`, an `info`).
  A title that kept no group and is written in that of its
  organization, with what else that group holds, reads back with that
  group: `export-altered`.
- Two objects that kept one ALTID for the same property (the two
  Nicknames of one line) are not written as one set: the second loses
  its ALTID, which is said.

`vCardProps`, on top of the skeleton:

- A kept KEY, LOGO, SOUND or PHOTO goes to the place of its name, and
  every kept property after those of the Card: the base of an ALTID
  set, when it is the first, is still the first.
- A text kept raw that the reader of the version would type whatever
  it holds, as a URI or as a text, is written under `VALUE=text` and
  said (`export-altered`, an `info`). The PHOTO of a 2.1 card that is
  no base64 stays in `vCardProps` so, where 4.0 would have read a
  photo of a URI that is none.
- An entry of a property the Card holds one value of (UID, KIND,
  PRODID, CREATED, REV, LANGUAGE, FN, GRAMGENDER, N) that a handler
  would read, in a Card that has no value of its own to stand first,
  reads back as that value: said (`export-altered`, an `info`).
- A kept member of an ALTID set of CATEGORIES or of MEMBER: the Card
  holds those values as one set, so the base kept no ALTID. The line
  of the Card takes it back and is the base again; without such a line
  the entry is said to read back as a value.
- A second RELATED kept for a group that ties nothing in the file
  written (its tie was to a value of the Card) is read with the first:
  said of the entry and of the relation.
- A kept line the writer leaves out (a BEGIN) ties nothing in its
  group either: asked of the writer for the few entries that have a
  group.
- Still not said, and no import makes it: an entry of any other
  property that the import would read (a TEL or an `X-AIM` in a Card
  written by hand), and an entry that is not in the form the import
  writes.

**As built: the `android` profile** (checkpoint 3 of M5). Nothing is
pending for `android`: every member of a Card has its emitter or is
said, and every kept property is written back when 3.0 can hold it.
The emitters AOSP needs are in `export/android.ts`; what the table
gives both phones the same way is in `export/phone.ts` (the
organizations with their titles, the notes, the photos, and since
checkpoint 4 the parts of an entry both phones hold alike) and
`phoneName` of `export/names.ts`.

- The tables of the normaliser are read backwards, none written a
  second time: `RELATION_MAPPINGS`, `ANDROID_NICKNAME_KINDS`,
  `ANDROID_EVENT_TYPES`, `LEGACY_IM` with `handleToUri`, and
  `ANDROID_MIME`, exported from `@vcards-io/vcard` in its second tier.
  What is AOSP's alone stays in `convert`: the words it knows a type
  by, the legacy properties it reads and the two it only writes.
- A Card left out whole: the emitter of `kind` runs first and calls
  `ctx.leaveOut`, after which no other runs (Package 3, the API).
  Any kind but `group` has no place, `individual` included, nor have
  the `members` of a Card that is no group.
- `pref` is `TYPE=PREF` for the first rank; any other rank has no
  place in 3.0 and is said at its pointer (`Source.mostPreferred`),
  where the writer would say it of the whole line.
- A label is a word of `TYPE` (`Source.typeLabel`). One a word cannot
  hold is left out, an `error`: a blank one, one with a comma, a quote
  or a control character. `X-Skype`, and `X-Other` on an ADR, are
  words of the normaliser's: such a label is written and said to read
  back as the word. That a label is a word of Apple's list has no
  place: the word is written like another.
- An emitter writes a parameter only where 3.0 has it and AOSP reads
  it: what it does not take (the user name of an account, the author
  of a note, the country code of an address, the contexts and the
  rank of a link, of a nickname or of an organization) is said at its
  own pointer by the sweep of `Source`, not by the writer at the line.
  The words an entry kept in `vCardParams` are written back whatever
  AOSP makes of them.

The name (`phoneName`):

- `FN` and `N` are both written for every Card, `N` in five components
  and empty for a Card of no component. A secondary surname and a
  generation are said among the surnames and the suffixes (RFC 9554
  2.2) and read back as those kinds: `export-altered`, a `warning`.
  The sort keys and a `phoneticSystem` have no place.
- The values of one component are written as one, a space between
  them, and said at the components (`export-altered`, a `warning`):
  AOSP does not split a component at a comma, shows a list with its
  comma and gives it back as one text (device run #1). The name then
  reads back with one component where the Card had several. What the
  phone wrote as `Jr., M.D.` is one value, written back as it was.
  The pronunciations of several components of one kind are one line,
  read back as that of the one value.

Entries (`android.ts`):

- `TEL`: the context first, then the features, as AOSP writes
  `WORK;CELL` itself. AOSP holds one type for a number and reads the
  words in the order of a `HashSet`, not of the line: of two types it
  knows, `VOICE` and `OTHER` aside, it shows the first it reads, and
  the other is said where the Card says it, at its context, its
  feature or its kept words (`export-altered`, a `warning`).
  `readOrder` is that order, by the hash Java gives each word as
  written, for a line of up to twelve words; three cases of it were
  seen on a device, and one of an email. An email and an address are
  read the same way, the last type read being shown: of two contexts
  of one of them nothing is said. A feature it
  has no type for is written as its word (`MAIN` for a main number,
  Apple's word) and said. A `tel:` URI is written as its number, said
  at the entry, which pairs by its number. A number written as held
  is said, at `number`, when it holds more than AOSP keeps: anything but
  digits, `*`, `#`, `p`, `w`, a `+` at the start and what only formats
  (spaces, hyphens, dots, brackets, a slash).
- `ADR`: seven components. With a kind RFC 9554 added, the street and
  the extended address are the details joined, as `rfc` joins them
  for a reader of seven, and the components read back as those two:
  said at the entry, which pairs by them. An extended address is
  written in its component and said: AOSP shows it at the end of the
  street. `full` is the street of an Address of no component, said at
  the entry; an Address that says where by no text has no place.
- `NICKNAME` for a nickname of no kind and no label; any other is a
  row, whose label is read for the custom kind only. A label alone
  makes a custom nickname, which is said. A row has no parameter: the
  contexts, the rank and `vCardParams` of what is written as one have
  no place.
- The last `birth` of the Card is `BDAY`, and an earlier one a row
  of type 3: AOSP holds its rows before a `BDAY` and writes back one
  birthday, the first it holds (device runs #1 and #2), so the first
  birth of
  the Card is the one an export of the phone keeps. The lines stay in
  the order of the Card, which the import gives back. A last birth
  whose date cannot be written (an `error`) leaves the others as
  rows, and that file, read and written again, has a `BDAY`: the one
  case found where a second export differs, for a Card no import
  makes. A
  `CALSCALE` of `gregorian` stays on the `BDAY`, 3.0 carrying the
  parameter. Every other date is a row, in the extended form AOSP writes (`2015-03-04`,
  `--03-04`). A point in time is written as its day in UTC: said at
  the entry, another date being another anniversary to the diff.
- A relation is one row per kind Android has a type for. With no such
  kind it is one custom row, whose label is the label of the relation,
  else the words of its kinds joined: Android shows that text, and the
  kinds read back as a label (said, at the kind when the relation has
  a label, at the entry when it gains one). Beside a typed row a kind
  that has no type has no place: a second row with a label would be
  kept apart by the import.
- A column of a row holds no `;`: a space is written for each, in the
  name of a nickname and in a label as in the name of a relation. A
  row of a blank name is none to the import: left out, an `error`.
- An IM account is found by its `service`, in any case, among the
  nine names the normaliser gives. One that names no service (the
  `IMPP:xmpp:…` of a file with no `SERVICE-TYPE`) is found by the
  scheme of its address among the seven properties AOSP reads, the
  first that has it (`xmpp:` is `X-JABBER`); it reads back with the
  service of that property, said at the entry (`info`). The handle is
  what follows the scheme, decoded. When the property would not give the address back
  (Apple's ICQ account under `aim:`) the account reads back as
  another: said at the entry. An account that is no IMPP, or of
  another service, has no place.
- `ORG` is followed by the first title that names it, the
  organizations a title names being written before those of none:
  AOSP gives a title to the first organization that has none. The
  other titles follow the organizations. No group is written, so the link
  reads back for one title of one organization, as the import links
  those of a phone; with more, each lost `organizationId` is said, the
  order telling the phone alone. A `role` has no place. More than one
  unit is said: a phone holds one department.
- `PHOTO` for a `photo` held as a `data:` URI, with `PREF` and no
  other parameter: AOSP reads the first word of `TYPE` as the format.

`vCardProps` on a phone: every kept property is written back, a
handler or not, when it has no `ALTID`, but three AOSP would misread:
a kept `FN` or `N`, of which it takes the last for the name of the
contact, and a kept `SORT-STRING`, which it reads as a pronunciation
(`not-exported`, an `info`). No export of a phone has one. Nor is
a kept `X-PHONETIC` line written beside the one the name says: the
import would read neither of two. A kept `RELATED` is written as it
came and said (`export-altered`, a `warning`): it is a second relation
to one name, which the Card keeps as its line, and no phone reads a
RELATED. What the skeleton handed on is
said by the rules of `rfc`: a kept CREATED or LANGUAGE reads back as
the Card's own, which has no place and is not written (`isReadAsOwn`),
and a kept timestamp under an `X-` property reads back as a date and
time.

**As built: the `apple` profile** (checkpoint 4 of M5). Nothing is
pending for any profile: every member of a Card has its emitter or is
said, and every kept property is written back when 3.0 can hold it.
The emitters Apple needs are in `export/apple.ts`. The name, the
organizations with their titles, the notes and the photos are those of
`android` (a photo without its parameters, below), and so are four
parts of an entry both phones hold alike,
which left `android.ts` for `phone.ts`: the address in seven
components (`phoneAddress`), a date as a day (`dayOf`), the number of
a `tel:` URI (`numberOfUri`) and the kinds of a relation
(`relationKinds`). There is no source of Apple's importer to read: the
profile writes what Apple's own exports hold (interop.md, "Apple
Contacts"), and what it relies on beyond them is listed there as
unverified ("Apple: what the `apple` profile relies on").

- The tables of the normaliser are read backwards, none written a
  second time: `RELATION_MAPPINGS` for the label of a relation,
  `SOCIAL_SERVICES` with `socialService` for the word of a social
  profile, and `appleBuiltinLabel`, the form `APPLE_BUILTIN_LABEL`
  reads.
- A label is the X-ABLabel of a group, as in `rfc` (`Source.label`).
  One that is no label of the object, a word of Apple's list or the
  service of an account, is given by the emitter (`Source.labelAs`)
  and goes the same way: a group the entry kept gives way to one of
  its own, which is said. The import drops such a label for the type
  or the kind it says, and then reads a word `x-...` the entry kept in
  `TYPE` as its label: said at the entry, as `rfc` says it of an entry
  of no label.
- `pref` is `TYPE=PREF` for the first rank, as on `android`. The
  parameters an entry kept are written back: the `type=pref` of a date
  or of a relation, which the Card has no member for, an `IPHONE`.
- The writer writes a name and a word of `TYPE` in capitals
  (`X-ABLABEL`, `TYPE=HOME`) where Apple writes `X-ABLabel` and
  `type=HOME`: unverified against a device.

The Card (`appleKind`, `appleMembers`, `appleHeldOnce`):

- A `group` is `X-ADDRESSBOOKSERVER-KIND:group` and each of its
  members an `X-ADDRESSBOOKSERVER-MEMBER`, the key as held; an `org`
  is `X-ABShowAs:COMPANY`. Any other kind has no place, `individual`
  included, and the members of a Card that is no group are left out,
  an `error`, as in `rfc` (`membersAs`).
- `PHOTO` says its format and, of the parameters the photo kept, the
  `X-ABCROP-RECTANGLE` Apple writes itself: its rank and any other
  parameter have no place, iOS hiding a card for a parameter of a
  PHOTO it does not know (interop.md). A kept PHOTO of such a
  parameter is left out for the same reason, and said (`not-exported`,
  an `info`). `android` writes them all.
- Apple Contacts holds one nickname, one organization with one job
  title, one note and one picture. Each is written, one a line as for
  Android, and every line after the first of its property is said
  (`export-altered`, a `warning`): what Apple keeps of several is not
  known. The lines are counted once they are filed (`ctx.pathsOf`),
  so one that is left out is not counted, nor is one kept in
  `vCardProps`.

Entries (`apple.ts`):

- `TEL`: the context, then the features, `MAIN` for a main number. A
  feature Apple has no type for (`text`, `video`, `textphone`) is
  written as its word and said. The number is written as held, Apple
  keeping what was typed; a `tel:` URI is written as its number, said
  at the entry.
- `EMAIL`: `INTERNET` on every one, as Apple writes it. The import
  reads the word as the default it is.
- A kept `other` is a type on a `TEL` and on an `ADR`, where Apple
  writes `type=OTHER`, and the label `_$!<Other>!$_` on an `EMAIL` and
  on a `URL`, where Apple writes that. Beside a label of the entry it
  stays a word: a group has one label.
- `ADR`: the seven components of `android`. A post office box and an
  extended address are written in their components and said: Apple
  writes both empty. The country code is the `X-ABADR` of the group of
  the ADR, in small letters; one that is no two letters is left out,
  an `error`. The import reads an `X-ABADR` with the first ADR of its
  group: a later ADR of a group two addresses kept cannot say its
  code, an `error`, nor can one of a group over the length of a key,
  which is not held. Coordinates and zone have no place.
- `URL` for a link of any kind; the kind and the media type of a link
  have no place.
- An account that is an IMPP (`vCardName`) and has a `uri` is
  `IMPP;X-SERVICE-TYPE=`, in a group whose X-ABLabel is its label,
  else its service: Apple writes the service there, and the import
  drops a label that says the service again. The service is a label
  on a line that says no place only (`HOME`, `WORK`, a kept `other`),
  which is where Apple's own files have it, and not when the import
  would keep it (a space at an end, the form of Apple's list). A user
  name beside the address has no place.
- Any other account is an `X-SOCIALPROFILE`: the service a word of
  `TYPE`, the user `X-USER`, the value the `uri`, else the user as a
  text. The word is the one Apple writes for a service it knows
  (`SOCIAL_SERVICES`: `twitter`, `sinaweibo`), else the service as
  held, which is how Apple writes one the user typed: the writer
  keeps the case of the words of this property, and the reader too,
  so `YouTube` comes back. When the import reads another service from
  the word (one all in one case, read as a name; a space at an end)
  that is said, and a service no word says (blank, `home`, `work`, `other` or `pref`, a
  comma, a quote, a control character) is left out, an `error`. The
  import takes the first word
  of `TYPE` that says no place for the service, and tells an address
  from a user name by its scheme: a kept word read as the service of
  an account that names none, an address of no scheme and a user name
  that has one are each said at the entry.
- The first `birth` that is written is `BDAY`: one whose date cannot
  be leaves it to the next. Every other date a phone holds is an
  `itemN.X-ABDATE`: a `wedding` labelled `_$!<Anniversary>!$_`, the
  vendor kind `other` by its label, else `_$!<Other>!$_`, and a later
  `birth` labelled `Birthday`, which reads back as a date of that
  label and is said at the entry. The label of a birth or of a wedding
  has no place. A year 1604 of the Card reads back as none, and a date
  of no day (a year, a year and a month) is written as held and may
  not be read: both said. A point in time is its day in UTC, as on
  `android`.
- A relation is an `itemN.X-ABRELATEDNAMES` per kind Apple has a label
  for, each in its group: the label of the table in Apple's form, but
  for the three words that are Google's (`Relative`, `Domestic
  Partner`, `Referred By`), written as the text the import reads the
  kind from. Before them stands the custom line, when the relation has
  a label or a kind Apple has no label for: it is labelled by the
  label, else by the words of those kinds, which then read back as a
  label (said). The first line holds the parameters and the others
  none: the import gives the kind of such a line to the relation the
  first made, a label and its kinds coming back as one Relation, which
  is what Apple's file of one person under a label and under a kind
  reads as. A relation of no kind and no label is `_$!<Other>!$_`. A
  label the import reads a kind from (`Mother`) comes back as that
  kind: said at the entry, the kind being one it has not.

`vCardProps` are written back by the rules of `android`. The three
entries those leave out are what AOSP misreads; they are left out for
Apple too, what it makes of a second `FN` or `N` not being known.

### Tests

- RFC 9555 figures as golden pairs with the known example bugs corrected
  (Fig. 9 `day`, Fig. 53 indexes, Table 2 country). The 53 pairs are
  `fixtures/jscontact/rfc9555-figures.json`: the lines and the Card each
  figure prints, misprints corrected (fixtures/README.md).
  `fixtures/rfc/rfc9555-figures.vcf` is one card made of some of their
  vCard lines, for the parser. The fixture stays the RFC's and the test
  (`figures.test.ts`) holds what is ours: the RFC's Card is compared
  with `diffCards`, which pairs the entries whatever Ids the RFC gave
  them (since checkpoint 2 of M4.5; the test renumbered them itself
  before), and a Card typed in the test (`OWN`) replaces the RFC's
  where a decision departs from it. So a
  figure about JSPROP, JSCOMPS, PROP-ID or an ALTID set is golden for
  what this converter makes of it (`vCardProps`, `vCardParams`), not
  for the RFC's Card.
- Every `.vcf` fixture has a `.jscontact.json` beside it: the JSON
  backup (`serializeCards`) of what `importVCards` makes of the file,
  so M4.5 reads it with `parseCards`. The issues are not in it: the
  test lists what the converter itself may say of each fixture. In an
  export (every folder but `rfc/`, whose files are lists of examples)
  no property that has a handler is left in `vCardProps`.
- Round trips (M5), told by `diffCards` and never by deep equality: the
  emitters write in the canonical order and the Ids count the lines of
  a file, so a second import numbers the entries otherwise.
  `vcard → jscontact → vcard(rfc) → jscontact` for every vCard fixture,
  and `jscontact → vcard(rfc) → jscontact` for the hand-written Card
  fixtures: no change once the pointers of the loss issues are the
  `ignore`. A change that is left is a bug or a loss the profile must
  report. A loss issue names a value the Card has, which a test holds:
  a pointer to nothing would hide a change.
  As built (`export/fixtures.test.ts`): the `ignore` is the pointer of
  every issue of the export, the writer's included, and the
  hand-written Cards are the figures of RFC 9553 and of RFC 9555 and
  the valid Cards of the constraints. A `vCardProps` entry that reads
  back otherwise is a `replace` at its pointer (since 2026-12-16), so
  the pointers cover it.
  An entry of an Id map that pairs with nothing reads as one removed
  and one added, and no pointer into the Card covers what is added: a
  pronoun of a space has no identity, an address whose components come
  back in another order has another. The helper (`expectRoundTrip`)
  then pairs the entries of that map itself: any pairing in which
  every difference is under a pointer of the export, an entry said to
  go aside (since checkpoint 5; an added entry stood for the first
  removed one that fits before). `diffCards` is as it was.
  The cards of the import fuzz go the same way (`export/fuzz.test.ts`,
  2000 files under a fixed seed), two shapes aside, each with its
  reason in the test: a label that says it is derived, and a BEGIN or
  an END in a group. The seed stays after checkpoint 5: without one a
  file in some 150 000 reads otherwise the second time, each by a
  shape of its own that no phone writes (decisions.md, 2026-12-22,
  the freeze).
  What the helper does not hold (decisions.md, 2026-12-16, the cold
  review): an issue at the pointer of an entry excuses any change in
  that entry, and nothing checks that a thing said is so.
- Every fixture through every profile (`export/fixtures.test.ts`): no
  throw, a vCard per Card, a `card` and a `path` on every issue, and no
  `error` but those the test lists by fixture. There is one:
  `google/cozy-google-full.vcf` holds a line whose name no line can
  hold, which the writer leaves out (`property-not-written`).
- The pending list (M5): until its emitter was written, a part of the
  Card was a `not-exported`, so the round trips were green from the
  skeleton on. The test listed the parts that were pending, and a part
  of the list that was written failed it: the list could not lie, as
  the list of pending figures could not in M4. Nothing is pending
  since checkpoint 4, and the rule that held a kept property back
  until its emitter was written is gone with the lists.
  As built (`export/pending.test.ts`), per profile: the members of a
  Card the profile has no place for, and no other, on a Card that
  holds every member the registry fixture gives a Card; the members of
  a Name that are left out; and every property that has a handler
  written back from `vCardProps`.
- Nothing left out in silence (`export/members.test.ts`): an object of
  each type of the registry, holding every member of its type, a
  vendor property and parameters it kept, is written through `rfc`.
  The members said to have no place are those the test lists for the
  type, and nothing else is said. A type the registry gains fails the
  test until it is listed.
- Phone round trips (M5, `export/phones.test.ts` since checkpoint 3):
  each fixture of a phone is imported, exported
  through the profile of that phone and imported again. `diffCardSets`
  gives no change, and the export raises neither loss code but for
  what the phone does not read of its own export. The file itself is a
  reviewed snapshot, read field by field against what AOSP or Apple
  can store (interop.md), and kept out of `fixtures/`, where every
  `.vcf` is an input with snapshots of its own. An export found beside
  the fixtures and not committed is round-tripped where it is found and
  has no snapshot. A fixture of the other phone through the profile
  shows the losses, which the test lists.
  As built for `android`: the Cards pair one for one and differ
  nowhere but under a pointer the export named; the only issues are
  those of "What Android does not read of its own export"; the file
  read again and written again is the same text. The snapshots are in
  `test/export/snapshots/android/`, one per committed fixture, named
  in the test. The emitters have their own tests, rule by rule
  (`export/android.test.ts`).
  As built for `apple` (checkpoint 4): the same test, by the name of
  the phone. The four fixtures of Apple come back with nothing said;
  their snapshots are in `test/export/snapshots/apple/`, and the
  emitters have `export/apple.test.ts`. Each way across is one test
  that lists what is said: the export an Android phone made of the
  device run through `apple`, and the full export of an iPhone through
  `android`.
- The file of the device run (M5): `fixtures/jscontact/device-run.json`
  holds one made-up Card per row of the checklist of interop.md, keyed
  by the row. The test holds that each is valid, what the profile says
  of them, and the file itself as a snapshot
  (`snapshots/android/device-run.vcf`, and `snapshots/apple/` for the
  same contacts through `apple`): the file the phone gets is the
  one that was reviewed. `scripts/device-run.ts` writes it, and prints
  the `diffCardSets` of it and of what the phone exports.
- **Device checklist** (manual, you): import the `android` export on a real
  Android phone and the `apple` export on an iPhone/Mac; compare against
  `docs/interop.md`; findings feed the profile tables. This is the only test
  that counts for the primary use case, and it should be run at M5 and M7.
  From M5 the phone answers by a diff (M5, "Device run").
- `fast-check` (`import-fuzz.test.ts`): on cards built from the shapes
  the handlers read, and on such cards with arbitrary text or bytes
  dropped in (noise alone makes no card and tests the reader again),
  `importVCards` never throws, every Card is one the validator accepts
  and the backup gives back, and the same input gives the same Cards
  and the same issues. A test of a fixed seed holds the generators to
  every collection of a Card, so that a shape they stop making fails
  instead of going untested. Nothing is lost in silence: the Card or
  the issues differ once any one property is taken out of the card
  (a second CATEGORIES, MEMBER, RELATED, GEO or TZ aside: a word said
  twice is in its set once, a place in its Address once), and a card
  has as many `not-converted` issues as `vCardProps` entries that have
  a handler and a value.
- `fast-check` on the export (`export/fuzz.test.ts`, checkpoint 5 of
  M5), through each of the three profiles, on two kinds of Cards: those
  an import makes of the files of its fuzz, and Cards written by hand
  (`helpers/cards.ts`), made from the registry fixture: every type and
  every member of RFC 9553, the vendor members, any value `validateCard`
  accepts (a month 13, a lone surrogate, a label in Apple's form), and
  entries of `vCardProps` no import writes. A test of a fixed seed
  holds that generator to each member of each type.
  - Sound, without a seed: no throw; the Cards are left as they were,
    the order of their entries too; a copy of the Cards gives the same
    file and the same issues; every issue names its Card and a value
    the Card has (the `name.full` a phone profile derives aside), in a
    message under 500 characters; the file is one the reader takes
    without an error, a vCard for each Card written.
  - Nothing is left out in silence, without a seed: without any one
    part of a Card (a member, or an entry of a member that is a map or
    a list) the file or what is said is another, unless the export
    said something of the part or of what holds it. The mirror of the
    property of the import. It holds the entries, not each member of
    an entry: those are held by `export/members.test.ts`, type by
    type, and what it leaves is a `vCardParams` entry of a Card
    written by hand that the writer owns or that holds no value.
  - A phone profile gives back the cards of the import fuzz as `rfc`
    does, under a fixed seed, once the lines the import keeps as they
    came are taken out of each card. What a Card kept in `vCardProps`
    is no emitter's: it is written back as it came, and the import
    reads some of it otherwise in a 3.0 file (decisions.md, 2026-12-22,
    the freeze). Its round trip is the one through `rfc`. The helper
    names what the file of a phone says of a pronunciation and the
    Card does not: the script, read off the letters, and the lines the
    import keeps where it reads no script.
- Linear time on the export (`export/fuzz.test.ts`): a Card of 10 000
  entries of each shape a scan per entry would make quadratic (a label
  each, alone or in a group the Card kept, a kept label in the group
  of each, one group for all, a group and an ALTID each, dates,
  relations, places, a title for each organization and the titles of
  one, accounts, kept properties in groups and in ALTID sets, the
  components of a name) is written under a time bound through each
  profile, and so is one of 3000 names of 16 400 characters, which a
  `Map` keyed by them would make a list of: groups, ALTIDs, words of
  TYPE and names of kept properties, one kind a test. As for the
  import, the bound catches a scan that costs, not one lookup per
  entry.
- Linear time (`import-fuzz.test.ts`): a card of 10 000 rows of each
  shape a scan per row would make quadratic (a label each, one group
  for all, events, relations, nicknames, places) converts under a time
  bound; at 20 000 the cap of step 7 cuts most shapes. The bound
  catches a scan that costs, not one lookup per row, which is lost in
  the noise at that size: the shapes were timed by hand as linear up to
  400 000 lines. A group, an ALTID and an IMPP account are keys of the
  import, and each is filed under its token (`groupIndex`,
  `GroupLinks`, `joinLocations`, the `LABEL` rule, the ALTID sets,
  `legacyIm`): 3 000 of each, of one length past 16 383 characters,
  are normalised and converted under a bound too, the names given once
  the file is read (the parser takes seconds under coverage to read
  them).

App: `apps/web`
---------------

### Principles

- One Vite project, Lit 3 components, TypeScript, CSS nesting and custom
  properties, light/dark via `prefers-color-scheme`. No router library:
  `location.hash` (`#/contacts/<uid>`, `#/diff`) handled in `vc-app`.
- No network at all. CSP meta tag, injected by a Vite plugin at build time
  only (the dev server needs HMR): `default-src 'self'; img-src 'self' data:
  blob:; media-src data: blob:; connect-src 'none'; object-src 'none';
  base-uri 'none'`. Links from card data are rendered only for `http(s):`,
  `mailto:`, `tel:` with `rel="noopener noreferrer"`; everything else is text.
  Lit templates escape by default; `unsafeHTML`, `unsafeSVG`,
  `unsafeMathML` and `lit/static-html.js` (`unsafeStatic`) are banned,
  and so is any import from `lit-html`, which would get round it
  (Biome rule).
- The origin is shared. Browser storage belongs to `remileduc.github.io`,
  whatever the path, so the other Pages sites of the account can open the
  contacts database. Accepted (decision of 2026-11-24): those sites are
  the owner's, and nothing untrusted is published there.
- Photos are rendered through `URL.createObjectURL(new Blob([...], {type}))`
  only when the media type is `image/*`.
- Input caps: file size (64 MiB), number of cards per import (warn > 5000).

### Modules

```
apps/web/src/
  main.ts                 registers elements, mounts <vc-app>
  router.ts               hash routing, ~40 lines
  store/db.ts             IndexedDB wrapper: open with versioned upgrade, get/put/delete/getAll, tx helper
  store/contacts.ts       ContactsStore: in-memory Map<uid, Card> mirror, EventTarget 'change', persist-through
  store/store-controller.ts  Lit ReactiveController subscribing a component to the store
  services/import.ts      File/Blob → import.worker → assign uid if missing → duplicate check → store; returns issues
  services/import.worker.ts  one message each way: the bytes in (transferred), importVCards, its result out; no logic
  services/export.ts      Card[] → exportVCards(profile) / JSON; download via <a download> + showSaveFilePicker when present
  services/photo.ts       File → createImageBitmap(resize, orientation) → canvas → JPEG data: URI
  fields/registry.ts      field descriptors: collection, labels, widget per field, enum source (incl. vendor), validation
  components/
    vc-app                shell: toolbar + list + detail, keyboard shortcuts
    vc-toolbar            import, export, new, duplicate, copy, delete, undo, search
    vc-contact-list       windowed list, sorted via Intl.Collator, filter
    vc-card-view          read-only rendering of a Card
    vc-card-editor        edit a structuredClone; Save runs the registry's field checks, then validateCard; Cancel discards
    vc-name-editor        full + components (kind dropdown, value, reorder), sortAs
    vc-address-editor     common lines + "more components", countryCode via Intl.DisplayNames, coordinates, timeZone
    vc-entry-list         generic editor for any Id-map collection, driven by fields/registry
    vc-enum-select        <select> from an as-const enum (+ vendor values + "custom…")
    vc-flags-picker       checkbox group for contexts/features/relation maps
    vc-partial-date       year/month/day inputs (optional year) + calendarScale
    vc-photo-field        drop/pick image, preview, remove, resize toggle; "remote URL" badge
    vc-raw-props          read-only table of vCardProps / vCardParams ("unmapped data")
    vc-issues-panel       import issues per file; export losses per profile
    vc-import-dialog      <dialog>: file input + drag-drop, charset override, preview counts, duplicate policy
    vc-export-dialog      <dialog>: profile selector (Android / Apple / Standard 4.0 / JSON), loss preview, filename
    vc-diff-view          (M8) two-column list + change detail
  styles/tokens.css       colours, spacing, typography; shared via adoptedStyleSheets
```

### Behaviours

- **Import**: multiple files; each parsed independently, in a Worker
  made for it (`new Worker(new URL(...), { type: 'module' })`, a file
  Vite emits) and ended when it answers: the page stays live, "Cancel"
  is `terminate()`, and no file can hold the tab. Uids, the duplicate
  check and the store stay on the main thread. The cut of an oversized
  card is not changed for it: its cost is capped by the reader. A card
  `matchCardSets` pairs with a stored one prompts "replace / keep both /
  skip / merge" (`mergeCards`, milestone 4.5). The dialog says what each
  pair was matched on: one policy for the strong pairs, and a weak pair
  (`WEAK_EVIDENCE`: `name`, `id`) or an ambiguous group answered one by
  one, "keep both" by default. An `exact` pair is skipped by default
  only when its diff is empty (decision of 2026-12-04): the keys being
  the same does not say the Cards are, and skipping would drop a photo
  or a note the incoming card added. Ambiguous groups are no rare case,
  a duplicate tidied on the phone makes one. The loop over the pairs is
  the app's, there is no `mergeCardSets`: a Card merged or replaced
  keeps the `uid` of the stored one, the action records what it
  replaced for Undo, and the `members` and `relatedTo` keys that named
  the `uid` of an incoming Card now merged are rewritten to the stored
  one. Issues panel lists line-level warnings and vendor rewrites.
- **Edit**: dirty tracking; Save sets `updated`; Esc cancels with a confirm
  dialog when dirty; `beforeunload` guard.
- **Dropdowns**: a current value that is in no list (vendor, or unknown
  to this version) is shown as one more option and kept on save. Every
  enum-typed field is a `<select>` or checkbox group
  built from the `as const` arrays plus the vendor values; "custom (vendor)"
  accepts `domain:value` only.
- **Copy** = vCard text (current profile) and JSON to clipboard.
  **Duplicate** = clone with new uid and fresh `created`/`updated`.
  **Delete** = `<dialog>` confirm, batch allowed.
- **Undo**: one level (decision of 2026-12-02). The write transaction of
  a user action (delete, import, merge, save) also writes to the `undo`
  store the Cards it replaced or deleted and the uids it added, in place
  of the previous action's; Undo puts them back in one transaction and
  empties the store. It survives a reload. It is no history: the backup
  file is.
- **Export**: dialog with profile, filename `contacts-YYYYMMDD.vcf`, loss
  preview from the profile's `info` issues, and a one-line reminder that
  Android does not de-duplicate on import. JSON export is pretty-printed
  with stable key order; vcf exports follow the human-readable rules.
- **Persistence**: store `cards` keyed by `uid`; `meta` store for prefs
  (last profile) and the format of the store; `undo` store.
  `navigator.storage.persist()` requested once; quota shown.
- **Format of the store** (decision of 2026-12-02): `meta.formatVersion`
  is the `FORMAT_VERSION` its Cards were written at. One number for the
  store, where a backup stamps each Card: one build writes all of it, and
  a stored Card stays free of the stamp. On open, a lower number runs the
  migrations of the jscontact package over every Card and raises it, in
  one transaction; a higher one (an older build still cached, M9) opens
  the store read-only and asks for a reload.
- **Keyboard**: `/` search, `n` new, `Delete`, `Ctrl+S` save, `Ctrl+Z`
  undo outside a text field.

Milestones
----------

Each milestone ends with: all tests green, `pnpm lint && pnpm typecheck &&
pnpm test && pnpm build` clean, docs updated.

### M0. Bootstrap (small)

- Prerequisite (you): Node 24 via apt on the host, then `npm install -g pnpm`.
- Root `package.json` (`engines`, `packageManager`), `pnpm-workspace.yaml`,
  `biome.json` (tabs, width 4; recommended rules + `noExplicitAny`,
  `useImportType`, `noFloatingPromises`, forbid `unsafeHTML`),
  `tsconfig.base.json`,
  `.editorconfig`, `.gitignore`, `LICENSE`, `README.md`.
- Three empty packages + app with `exports`, `publint` and `attw` passing.
- CI (`ci.yml`): `setup-node` with `node-version: latest` so new Node releases break CI first, pnpm cache, `lint`,
  `typecheck`, `test --coverage` (80 % gate), `build`, `publint`.
  On `main`, a `deploy` job that `needs` these checks publishes the app
  they built (`base: '/vcards-io/'`, `deploy-pages`) with `coverage.json`,
  the endpoint behind the README coverage badge; there is no separate
  Pages workflow. `permissions: {}` at top. Dependabot monthly.
- `fixtures/` seeded with RFC examples and the MIT cozy-vcard samples
  (android-full, ios-full, ios-complex-types, google-full); you add yours.
- `docs/plan.md`, `docs/decisions.md`, `docs/interop.md` (research tables).

### M1. `@vcards-io/vcard`: lexer + parser (large)

- Byte-level line reader, unfolding with the QP/base64 tolerance rules,
  BOM/UTF-16.
- Content-line lexer, parameter parsing, bare 2.1 params, quoted values,
  Apple repeated `type=`, Google `\:`.
- Card grouping, VERSION detection, mixed-version files, issues.
- Value decoding: QP (also in 3.0), base64, charset, caret, escaping,
  typing via registry; `X-ANDROID-CUSTOM` typed as structured.
- Date-and-or-time / timestamp / utc-offset parsers incl. Android `--MM-DD`
  and Apple 1604 forms.
- Property registry with per-version defaults.
- Tests: RFC examples, hostile inputs, every fixture parses without `error`.
- Done 2026-11-08.

### M2. `@vcards-io/vcard`: upgrade normaliser + writer 3.0/4.0 (large)

- Standard upgrade rules, then vendor rules (Android, Apple, Google), each
  with fixture-based tests.
- Writer engine + 3.0 and 4.0 syntax tables, octet folding, base64
  re-encoding of `data:` for 3.0.
- Round-trip and idempotence tests. `README.md` with usage.
- Done 2026-11-09; public API settled 2026-11-11 and the package prepared
  for 0.1.0 on 2026-11-18 (decisions.md), not published yet.
  Known hand-offs to M4/M5: the convert layer must surface the writer's
  3.0 warnings in the profile's loss report, and map for 3.0 what the
  writer leaves in 4.0 shape (below). A third one is closed: a property
  whose name the parser flagged invalid and a bare `END:` kept as a
  property were to be dropped by convert, until the writer learnt to
  leave them out and report (2026-11-23); M4 keeps the first in
  `vCardProps` and drops the second (Package 3, step 6). What the writer
  leaves in 4.0 shape: `TZ` text, yearless and truncated dates, and a
  `SORT-AS`, which it drops, a `SORT-STRING` being a line to add. `GEO`
  and `UID` have had their 3.0 shape since 2026-11-23.
  One more for M5 (decision of 2026-12-02): the tables of
  `upgrade/vendor.ts` a profile reads backwards are private (nickname
  kinds, event types, legacy IM names, social service spellings, the
  1604 year, the Android MIME prefix). Each becomes rows naming both
  sides, as `RELATION_MAPPINGS` does, in the change whose emitter first
  needs it, exported in the second tier; a profile never keeps a copy.
  Legacy IM is no plain inverse: the reader takes 13 names, several per
  service, and a profile writes the one its importer reads. The rules
  themselves stay in this package.

### M3. `@vcards-io/jscontact`: types, vendor, validator, utils (medium)

Three checkpoints, the method of the vcard package: one session implements,
a cold review agent reads the diff against this spec, lint + typecheck +
test + build green, docs updated, then stop for review and commit.

1. **Types and vendor.** Two changes to the workspace first: the platform
   globals move from `packages/vcard/src/` to one `platform-globals.d.ts`
   at the root, listed in the `include` of every library tsconfig and
   extended with `crypto` (a sibling importing vcard from source does not
   typecheck otherwise); and vcard's `RELATION_TYPES` / `RelationType`
   are renamed `RELATION_MAPPINGS` / `RelationMapping`, which frees the
   names for the RFC 9553 enum. Then `types.ts`, the enums, `vendor.ts`;
   the RFC 9553 figures and every MUST of the data model extracted from
   the RFC text into `fixtures/jscontact/` and a constraint checklist;
   type tests. Done 2026-11-18. Left to checkpoint 3 by the checklist:
   the severity and code of each row, and the points listed under "Where
   the RFC leaves room". Left to M4 then, settled on 2026-11-24: the
   label of an Android custom nickname (the normaliser wrote
   `X-KIND=custom:<label>` until 2026-12-04) and the one of a custom
   relation (the
   relation table above said `{}` + `label`) go to the vendor `label`
   property, since neither Nickname nor Relation has a `label` in RFC
   9553.
2. **Pointer, patch, utilities.** JSON Pointer, `applyPatchObject`,
   `localize`, `jsonEqual`, `nextId`/`newUid`, `isListed`,
   `cardDisplayName`, `normalizeCard`; differential tests of patch and
   localize against `@sdxc/jscontact` (removed on 2026-11-24, with the
   dependency). Done 2026-11-22, with the issue
   types, the patch codes and the property table (`schema.ts`) the
   validator builds on. Left to checkpoint 3: refining the `value` shape
   of the property table into the types the validator checks; making a
   value of the wrong JSON type and a missing mandatory property errors,
   which `cardDisplayName` and `normalizeCard` rely on. Settled on
   2026-11-22 by the narrower validator, and no longer open: the
   localized Card is validated by whoever calls `localize`, not by
   `validateCard`; two `localizations` keys that differ by case only are
   not reported (`localize` takes the first); the cap of 1000 issues per
   code stays a constant; a SpeakToAs whose only member is `pronouns: {}`
   is accepted, as every "at least one of" case is.
3. **Validator and API freeze.** Scope narrowed on 2026-11-22, before it
   was started: `validateCard` as the runtime form of the types (errors
   only, its code list, the `Checked` column of the checklist as its
   contract), `parseCards`/`serializeCards` with the format stamp
   (`FORMAT_VERSION` and the property name in `vendor.ts`), fuzz tests,
   README with the two export tiers. Dropped: the warning tier, RFC
   conformance and the differential validator tests. Done 2026-11-22,
   with `isId` and the Nickname kind in the property table. Left to
   M4.5: match, diff, merge and the Id references. Left to M6: how the
   store migrates its own Cards.

### M4. `@vcards-io/convert`: vCard → JSContact (large)

- Context, Ids in one pass, ALTID sets (base and PHONETIC only), group
  index, handlers table, GEO/TZ merge, relation table, vendor nickname
  kinds, vCardProps fallback.
- Trimmed on 2026-12-02 (decisions.md): no JSPROP, no `localizations`, no
  JSCOMPS, no PROP-ID. What a file holds of them is kept in `vCardProps`
  and `vCardParams`.
- Golden tests from RFC 9555 figures and all fixtures (`*.jscontact.json`
  snapshots reviewed by hand the first time; Android and Apple fixtures must
  land every phone-visible field in a real JSContact property, not in
  `vCardProps`). One exception (decision of 2026-12-03): `X-PHONETIC-*`
  stays in `vCardProps`, as the normaliser leaves it; `convert` reads
  it since checkpoint 3 of M5.

Four checkpoints, the method of the two libraries (decision of
2026-12-03): one session implements, a cold review agent reads the diff
against this spec, lint + typecheck + test + build green, docs updated,
then stop for review and commit. No dependency: the one RFC 9555
converter on npm was read again and not taken (same decision).

1. **Skeleton.** One change to the vcard package first: `IssueCollector`
   becomes generic on the issue code and is exported with `excerpt` in
   the second tier, so that convert caps and words its issues as the
   parser does, without a third copy. Then `CONVERT_ISSUE_CODES` and
   `ConvertIssue`, the context (Id allocators, group index, the guard on
   keys that come from the input), the jCard encoding behind the
   `vCardProps` fallback, `validateCard` on the result, `importVCards`
   (moved here from M5: the golden tests and M4.5 need the chain), and
   the test harness: a `*.jscontact.json` beside every fixture, and the
   53 figure pairs of RFC 9555. Exit: every fixture converts to a Card
   the validator accepts, all of it in `vCardProps`. Done 2026-12-03
   (decisions.md). The group index is the normaliser's, exported, not a
   second one. Left to checkpoint 2, with the first handler that needs
   them: the handlers table and its dispatch, and what a handler writes
   down for a group link (the Id a TITLE's ORG was given). Figures 2,
   45, 48 and 49 are green, being `vCardProps` only.
2. **Simple handlers.** The parameters every handler shares (`PREF`,
   contexts from `TYPE`, `MEDIATYPE`, the rest to `vCardParams`), then
   the properties that map one to one, in the order of RFC 9555 section
   2: UID, KIND, PRODID, CREATED/REV, LANGUAGE, FN, NICKNAME, ORG,
   TITLE/ROLE, EMAIL, TEL, IMPP/SOCIALPROFILE, LANG, the resources (URL,
   PHOTO, KEY and the like), NOTE, CATEGORIES, MEMBER, RELATED, personal
   information, GRAMGENDER/PRONOUNS. Exit: their figure pairs green.
   Done 2026-12-03 (decisions.md): 36 properties have a handler, 34
   more figures are green as the RFC prints them and 5 (1, 6, 24, 26,
   50) for the Card a decision makes of them, 43 of the 53 in all.
   Pending: 3, 4, 5, 9, 12, 15, 51, 52 and 53 for checkpoint 3, and 40
   for checkpoint 4. No export fixture leaves a property that has a
   handler in `vCardProps`, and the import of each fixture is the Cards
   its backup reads back (a test holds both). Left as it is until its
   checkpoint: `ALTID` and `LANGUAGE` are parameters like another (3);
   `X-KIND`, an `x-` word of TYPE and a group with its X-ABLabel stay
   in `vCardParams` and `vCardProps` (4). Two questions came of the
   review. Where the FN that is the base of an ALTID set keeps its
   `ALTID`: nowhere, settled the same day (step 4). And whether the
   normaliser's group index the context holds (`ctx.groups`,
   checkpoint 1) is read or goes: it is read, by `ctx.isTied`.
3. **Hard handlers.** N, ADR with the GEO/TZ merge, the anniversaries
   and their places, ALTID sets and PHONETIC. Exit: every figure pair
   green but figure 40, whose X-ABLabel is of checkpoint 4. Done
   2026-12-04 (decisions.md): 9 more properties have a handler, 45 in
   all. Figures 9, 12 and 15 are green as the RFC prints them, and
   3, 4, 5, 51, 52 and 53 for the Card the decision of 2026-12-02
   makes of them (no `localizations`, no JSCOMPS), 52 of the 53 in
   all. No export fixture leaves a name, an address or a date in
   `vCardProps`. Left to checkpoint 4, as planned: `X-ABDATE`, the
   label of an Address or an Anniversary (X-ABLabel, the `x-` word of
   TYPE, Apple's `type=other`), and the Android events after the
   first.
4. **Phones and freeze.** X-ABLabel and custom TYPE labels, vendor
   nickname kinds and relation keys. The events: the normaliser lifts an
   Android "other" or custom event to the shape Apple's X-ABDATE has (a
   group and an X-ABLabel for a custom label, as it does for a custom
   relation), `vendor.ts` gains the Anniversary kind
   `remileduc.github.io:other`, and one handler reads both. The
   normaliser also stops keeping raw what comes after the first: every
   Android birthday row is a BDAY, every Android anniversary row and
   every X-ABDATE labelled Anniversary an ANNIVERSARY, so each is an
   entry of `anniversaries`. `fast-check`:
   nothing throws, the result is always valid, the same file gives the
   same Card, a card of 10 000 rows stays linear. The cap per card
   (step 7). The phone snapshots reviewed, README, API freeze. Done
   2026-12-04 (decisions.md): 46 properties have a handler, X-ABDATE
   the last, and the 53 figures are green, figure 40 as the RFC prints
   it. The cozy exports of Android, Apple and Google keep no label, no
   relation word and no date in `vCardProps` or `vCardParams`: what is
   left there is `X-PHONETIC-*` (decision of 2026-12-03), Apple's
   `X-ABUID`, `X-ACTIVITY-ALERT` and `X-ALTBDAY`, `type=other`, the
   TEL words that are no feature (`msg`, `car`, `isdn`, `tlx`,
   `iphone`), one `ADR;HOME2` and a `PREF` on objects that have none.
   The cap per card is the validator's, by cutting (step 7).
   The API is frozen as `importVCards`, `vcardToJSContact`,
   `CONVERT_ISSUE_CODES`, `VERSION` and their types (the package
   README has the table); `jscontactToVCard` and `exportVCards` come
   with M5.

Follow-up of 2026-12-05 (decisions.md), from the first real export: a
title takes the only organization of its card, a property that has a
handler and is kept in `vCardProps` is said (`not-converted`, the one
code added since the freeze), and the fuzz holds that no property is
lost in silence.

### M4.5. `@vcards-io/jscontact`: match, diff, merge (medium)

Done 2026-12-10, reviewed 2026-12-11, audited and reworked 2026-12-13.
The spec is "Match, diff, merge" and "Utilities", Id references; what
each checkpoint and review settled, measured and found is in
decisions.md.

- `renameId`/`removeEntry`, `diffCards`, `mergeCards`, `matchCardSets`
  and `diffCardSets`, tuned on the `*.jscontact.json` fixtures M4
  produced. No `mergeCardSets`, nothing that applies a `Change`, no
  dependency.
- Placed here, not in M8, because M5's round-trip tests read far better
  as a structured diff than as a deep-equal failure, and M6's import
  dialog needs card matching and offers merge as a duplicate policy.
- Four checkpoints, by the method of M4: one session implements, a cold
  review agent reads the diff against the spec, lint + typecheck + test
  + build green, docs updated, then stop for review and commit.

| Checkpoint                  | Delivered                                |
| --------------------------- | ---------------------------------------- |
| 1. Ids and what names them  | `ids.ts`: the rename of a collection at  |
|                             | once, `renameId`, `removeEntry`          |
| 2. Aligning and `diffCards` | `keys.ts`, `align.ts`, `diff.ts`: the    |
|                             | identities, the pairing, B under A's     |
|                             | Ids, the walk of the table, `ignore`     |
| 3. `mergeCards`             | `merge.ts`: the union, the conflicts,    |
|                             | `prefer`, the record, the Card validated |
| 4. Matching and freeze      | `match.ts`: the keys, the passes, the    |
|                             | ambiguous groups, `diffCardSets`; README |
|                             | of the package, `exports.test.ts`        |

Handed on: to M5, what `ignore` does not cover; to M6, the conflicts in
the import dialog, `updated`, the uids a merge drops (`renameUids`) and
the cost of a picture in a canonical string. Each is in its milestone
below.

### M5. `@vcards-io/convert`: profiles + round trips + device test (large)

The spec is "JSContact → vCard: profiles" and its tests (Package 3).
What the spec pass of 2026-12-15 settled and why is in decisions.md.

- The emitters of a Card, the `rfc` profile, then `android`, then
  `apple`, all three with their loss report. Trimmed on 2026-12-02 as
  M4 was. No dependency (2026-12-15).
- The promise the milestone is held to: a file a phone exported, read
  and written back through the profile of that phone without a change,
  restores the phone ("What the import read is written back").
- `exportVCards`, the other half of the chain (`importVCards` came with
  M4). Results: `ConvertResult<VCard>` and `ExportResult` (Package 3).
- `rfc` writes a Title and the Organization it names in one group,
  also where the import made the link itself (2026-12-05): the file
  then has a group its source had not. The phone profiles write none.
- The vendor tables a profile reads backwards leave `upgrade/vendor.ts`
  as shared rows, one with the emitter that first needs it (M2
  hand-offs).
- From M4.5: a round trip passes the pointers of the loss issues as the
  `ignore` of `diffCards`, which covers nothing above a pointer. The
  loss issues point where the diff tells them ("Loss report"), and
  `ignore` stays as it is.

Five checkpoints, by the method of M4: one session implements, a cold
review agent reads the diff against this spec, lint + typecheck + test
+ build green, docs updated, then stop for review and commit. `rfc`
comes before the phones: it is the one profile whose round trip is
near identity, so it shows the fault of a shared emitter that the
losses of a phone profile would hide.

1. **Skeleton.** `ConvertResult<T>` and `ExportResult`, the context of
   an export (the order, a pointer per property, the groups, the
   issues), the two loss codes, a jCard back to a property and
   `vCardParams` back to parameters, the values of the Card (`uid`,
   `kind`, `prodId`, `created`, `updated`, `language`, the keywords,
   the members), `FN`, and `exportVCards` end to end, the issues of the
   writer given their `path`. Exit: every fixture exports through the
   three profiles without a throw and without a
   `property-not-written`; each part of a Card that has no emitter yet
   is a `not-exported`, so the round trips are green and the list of
   what is pending is held by a test. Done 2026-12-16 ("As built: the
   skeleton"; decisions.md of that day). The exit holds but for one
   line of one fixture, whose name no line can hold: the writer leaves
   it out, as the rule of `vCardProps` has it. Handed on:
   - to checkpoint 2: the places, in the canonical order, of the
     properties of RFC 6350 and RFC 9554 the rule does not name. And a
     `vCardProps` entry the import would read, which comes back as a
     value of the Card with nothing said: a kept `fn` or `uid` in a
     Card edited to have none of its own, a kept TEL or an `X-AIM` the
     normaliser rewrites in a Card written by hand. It happens today
     for the nine properties the skeleton writes.
   - to checkpoint 3: `kind` and `members` on a phone, and what a
     card left out whole is in a `ConvertResult<VCard>`; the rules of
     `vCardProps` on a phone (an empty N or ORG written twice, which
     `ctx.wroteEmpty` is there for, and a kept `created` or `language`
     that would be read back as the Card's own); a kept timestamp of
     an `X-` property, which 3.0 has no `VALUE` for and reads back as a
     date and time; the empty `FN:` a phone profile gives a Card that
     kept none, which comes back as one more `vCardProps` entry.
   - to checkpoint 5: whether a caller of `jscontactToVCard` is told
     the version of the profile, and whether `exportVCards` takes the
     options of the writer (`foldAt`); the entries of `vCardProps` no
     import writes, for the fuzz.
2. **`rfc`.** The emitter of every collection: labels as groups, the
   name, the addresses with their coordinates and zone, the dates and
   their places, the pronunciations as ALTID sets, a title and its
   organization in a group. Exit: `vcard → jscontact → vcard(rfc) →
   jscontact` gives no change beyond the reported losses, on every
   fixture and on the cards of the fuzz; nothing is pending for `rfc`.
   Done 2026-12-16 ("As built: the `rfc` profile"; decisions.md of
   that day). The exit holds, two shapes of the fuzz aside, each a file
   no phone writes (a label that says it is derived, a BEGIN or an END
   in a group). Five rules of the import changed on the way, where a
   file it had read did not read the same once written back. Handed
   on:
   - to checkpoint 3: the emitters `rfc` shares as they are (the
     record, the keywords, `vCardProps`) and those a phone writes its
     own way, of which `Source`, `ParamWriter` and the placing of the
     components are the parts to build on; an ORG followed by its
     TITLE, which the emitter of `rfc` does already; the pronunciation
     of a name read from `X-PHONETIC-*`, which `rfc` now writes with an
     ALTID of its own and reads back without one.
   - to checkpoints 3 and 4: an entry a phone profile alters so that it
     pairs with nothing (a later `birth` written as a labelled date)
     is one removed and one added to `diffCards`. The helper of the
     round trips (`expectRoundTrip`) reads the two itself; the
     `diffCardSets` of the device run will show both.
   - to checkpoint 5: what the cold review left (decisions.md of the
     day, "Left as they are"): a kept entry or a kept parameter the
     import would read, in a Card written by hand; the two shapes the
     fuzz leaves out and its seed; a line an emitter writes that the
     writer refuses, whose group then ties less than the export
     counted; and the round-trip helper, which an issue at the pointer
     of an entry excuses too much.
   - settled with the user on 2026-12-17 (decisions.md): `diffCards`
     reads the components of a Name or of an Address that states no
     order as a set and a Title of no `kind` as a `title`, so the
     export says neither; a Card nothing names has an empty derived
     FN; N and ADR are written in the components of RFC 6350 where a
     Card needs no more.
3. **`android`.** The vendor tables as rows that name both sides, the
   emitters of the phone, the phonetic names both ways, the file of
   the device run. Exit: the promise above on every Android fixture,
   the real export included where it is found; the reviewed snapshot
   of each exported file; then device run #1.
   Done 2026-12-17 ("As built: the `android` profile"; decisions.md of
   that day). The exit holds: the four committed fixtures and the real
   export of 140 cards come back as the same Cards, with one thing
   said in all, an `X-QQ` account (and, until 2026-12-18, one email
   labelled "other", which now comes back as it was).
   Device run #1 was done on 2026-12-19 (interop.md, "Device run #1";
   decisions.md of that day, with what it leaves open). Handed on:
   - to checkpoint 4: `phoneName`, `phoneOrganizations`, `phoneNotes`
     and `phoneMedia`, written for both phones and used by `android`
     alone so far; `Source.mostPreferred`; the round trip of
     `export/phones.test.ts`, which takes a profile. An Android
     fixture through `apple` and the reverse.
   - to checkpoint 5: what the review left (decisions.md of the day,
     "Left as they are"); two relations to one name, one of them
     custom, the one export of Android found that does not restore the
     phone (decisions.md, "Open with the user"); a title of several
     organizations, which the import does not link by the order of
     the lines as AOSP does; the hand-written Cards and the fuzz
     through a phone profile, whose issues name a value the Card has
     not in two places (a derived `FN`, a label a relation gains).
   **3.5, what device run #1 found** (2026-12-19; decisions.md of that
   day). Four changes, each a decision of the user: the import reads
   the `\;` of an Android 2.1 `ORG` as the separator of the company
   and the department; `android` says which of two types of a phone
   AOSP shows; it writes the last birth as `BDAY`; `phoneName` writes
   the values of one component as one. The export the phone made of
   the checks is a fixture, `android/pixel7a-lineageos24-device-run.vcf`,
   with its reviewed snapshot. The file of the device run has three
   contacts more, for the rows run #1 did not cover. Device run #2,
   on 2026-12-20, showed everything as expected (interop.md, "Device
   run #2"). Handed on to checkpoint 4: `phoneName`
   joins the values for `apple` too, until a device says otherwise.
4. **`apple`.** Exit: the same promise
   on the Apple fixtures and their snapshots; an Android fixture
   through `apple` and the reverse, for the losses each reports; a
   device run on Apple if one is at hand.
   Done 2026-12-22 ("As built: the `apple` profile"; decisions.md of
   that day). The exit holds: the four fixtures of Apple come back as
   the same Cards with nothing said, and as the same file when written
   a second time; each way across is a test that lists what is said.
   There is no Apple device: the file of the device run through
   `apple` is a reviewed snapshot no phone has read, and what the
   profile relies on without a sample is listed in interop.md
   ("Apple: what the `apple` profile relies on"). Handed on:
   - to checkpoint 5: what the review left (decisions.md of the day,
     "Left as they are"); the fuzz through the two phone profiles,
     where the review found changes nothing says, in Cards of files no
     phone writes; the fixtures of Apple, which are of iOS 8 and hold
     no group, no company, no photo and no date without a year but
     the birthday.
   - to the user (decisions.md, "Open with the user"): the labels of
     Apple's list the tables do not know, which came back as custom
     ones. Settled the same day: there is no Apple device, and no
     Apple run is planned; the service of a social profile is written
     in Apple's case; the fold of a long group name is left; a Card
     keeps the word of a label that is Apple's own, and `apple` writes
     its form back (decisions.md, "A Card remembers a label of
     Apple's list").
5. **Freeze.** `fast-check` on the export: nothing throws, the same
   Card gives the same file, a Card of the fuzz comes back through
   `rfc`, nothing is lost in silence. A card of 10 000 entries of each
   shape exports under a time bound. Each rule of a profile taken out
   fails a test. `exports.test.ts`, the README of the package,
   `docs/interop.md` with the results of the device, the API frozen.
   Done 2026-12-22 (the tests of Package 3, "`fast-check` on the
   export"; decisions.md of that day, "the freeze"). The exit holds:
   the three properties run through the three profiles on Cards an
   import makes and on Cards written by hand; fourteen shapes of
   10 000 entries are written under the bound; the API has one name
   more, `PROFILE_VERSIONS`, and `ExportOptions` no option of the
   writer. Of 1875 rules of `src/export/` taken out one at a time,
   140 that change the output failed no test: 103 have one now, and
   the others are named in decisions.md.
   Two things narrower than the line above, each with its reason in
   decisions.md: the round trips keep a fixed seed; and a phone
   profile gives back the cards of the fuzz less the lines the import
   keeps as they came, a kept property coming back through `rfc`.
   Handed on:
   - to M6: the app is the first caller of `exportVCards`. If its
     export dialog wants a blank line between cards or no fold, that
     is one optional member of `ExportOptions` more.
   - to the user, open since checkpoints 3 and 4 and not touched
     (decisions.md, "Open with the user"): two relations to one name,
     one of them custom; a title of several organizations. Left for
     now on 2026-12-23, with the API choices confirmed.

**Device run** (you; #1 after checkpoint 3, on Apple after checkpoint 4
if a device is at hand). A script writes a small file of made-up
contacts through the profile, one per row of the checklist of
`docs/interop.md` and named after what to look at. The file is imported
on the phone, the phone exports again, and `diffCardSets` of the two
says what the phone did not take: the checklist becomes a diff, read
with the phone in hand for what a diff cannot see (the type a number
shows, the photo). The real export goes the same way. What is found
changes the profile and `docs/interop.md`.

### M6. App v1: import, browse, store, export (medium)

- Vite + Lit skeleton, CSP, tokens, IndexedDB store, controller.
- Import dialog with issues panel and duplicate policy, contact list,
  read-only card view with "unmapped data", export dialog with profiles and
  loss preview, delete, duplicate, copy. Deployed to Pages at the end of M6.
- Store: `meta.formatVersion` checked on open, one level of undo.
- **Import in a Worker** (decision of 2026-12-04, "Behaviours"). To
  check on the built site: the CSP lets the Worker load with no
  `worker-src` (it falls back to `default-src 'self'`), which holds
  only while Vite emits it as a file and not as a `blob:`.
- **Issues per field.** An issue names a line and a property, an entry
  of a Card neither, so the panel can say which card and not which
  phone. `convert` fills `path`, which `ConvertIssue` already has, on
  the issues of a property filed as one entry (`/phones/tel2`,
  `/vCardProps/3`): no source map beside the result, nothing shows the
  source file. Built here, with the panel that reads it, and additive
  to the frozen API. To settle then: a handler reports before it files,
  so the path is known when the card closes; a line that made no entry
  or several (N, a GEO joined to its ADR) has none; whether the issues
  of the normaliser follow by `line`; and the paths are those of the
  Card as imported, so the dialog shows them before a merge renames
  the Ids of B.
- From M4.5 ("Match, diff, merge"): the import dialog shows the
  conflicts of a merge and takes the other side of one with one `set`,
  as said there. It asks for each ambiguous group as one question. It
  stamps `updated` on the Card it stores, and rewrites the `members`
  and `relatedTo` keys that named the `uid` dropped ("Behaviours").
- `renameUids`, in `ids.ts` of `jscontact`, built here with the loop
  that calls it: the keys of `members` and of `relatedTo` that say a
  `uid`, and the localization patches at or under one, as `renameIds`
  follows the Ids. The app says which `uid` became which; the paths of
  the patches are the library's to know.
- Not built: `findDuplicates`, the twins inside one set (14 pairs in
  the real export). The duplicate policy of the import is the store
  against a file, which `matchCardSets` answers. When a screen asks for
  it, it is the `exact` keys of one set grouped.
- To measure here, with an Apple export that holds full-size photos:
  memory and quota, since the store mirrors every Card in memory, and
  the copy of the Cards out of the Worker. Photos stay inline as `data:`
  URIs unless the numbers say otherwise. Also from M4.5: a canonical
  string holds the whole of a `data:` picture, to be measured with the
  same export before anything is done about it.

### M7. App v2: editor (large)

- Field registry, generic entry list, name/address/date/photo editors,
  dropdowns (incl. vendor values) and flag pickers, validation display,
  dirty tracking, shortcuts, new card.
- The name and address editors remove `vCardParams.jscomps` from an
  object whose components they change: it indexes them as imported.
- Playwright e2e: import fixture → edit phone → export(android) → parse and
  assert; photo upload → export contains `PHOTO;ENCODING=b`.
- **Device checklist run #2** (you) with an edited backup.

### M8. Diff view (medium)

- The library half (`diffCards`/`diffCardSets`) is done in M4.5. Once
  the view has read it, `diffCards`, `Change` and `DiffOptions` join
  the stable contract of `jscontact` (README, `exports.test.ts`).
- `vc-diff-view`: pick file A and B (or "current store" as A), list coloured
  added/removed/changed/unchanged with counts, click → field-level changes
  with labels from the field registry, raw before/after for `vCardProps`.
  The four lists are read off `diffCardSets`: `onlyB`, `onlyA`, the pairs
  with changes and those without; a weak pair says so (`by`,
  `WEAK_EVIDENCE`) and the ambiguous groups are listed apart.
  Optional word-level diff of long text with `diff` (jsdiff) if needed.
- Photos (from device run #1; agreed with the user on 2026-12-19): a
  phone compresses again every photo it is given, so after a
  trip through one every contact with a photo differs, by a `remove`
  and an `add` of `media`. Two changes close it. In `jscontact`, the
  photos of two paired Cards that content does not pair are paired by
  `kind`, so that the change is one `replace` of the `uri`, and
  `DiffOptions` takes a function that says whether two URIs are one
  picture (equal texts by default). In the app, that function decodes
  both with the browser (`createImageBitmap`, a canvas of 16 by 16)
  and compares them with a tolerance: no dependency, and every format
  the browser reads. A re-encoded photo is then no change, and a
  thumbnail of the phone does not replace the original the store
  holds. Not taken: a decoder in the library (`jpeg-js` for JPEG,
  one more for PNG), which only a caller outside a browser needs.
- The second file of the end-to-end test is written by a script from a
  committed fixture, never edited by hand: fixtures are byte-exact.

### M9. Polish and release (small/medium)

- PWA: `manifest.webmanifest`, hand-written precaching service worker,
  "update available" toast.
- `universal` profile if device tests showed Android+Apple emitters coexist.
- npm publish workflow with provenance (`release.yml`, manual dispatch,
  tag-based), `CHANGELOG.md`, API docs via TypeDoc.
- UI string table isolated for later i18n (English only shipped).

Implementation hints (the non-obvious parts)
--------------------------------------------

- **Work on bytes until charset is known.** `TextDecoder` follows the
  WHATWG Encoding Standard (`iso-8859-1` maps to `windows-1252`). Use
  `{ fatal: true }` for the first UTF-8 attempt so mojibake is detected.
- **Folding counts octets**: encode with `TextEncoder`, cut at ≤75 bytes on
  a UTF-8 boundary (`(b & 0xC0) !== 0x80`), never split a `\` escape. Only
  PHOTO really needs it for Android, but Apple and the RFC expect it on all.
- **The first unquoted `:` ends the parameters.** Tiny state machine with
  an `inQuotes` flag. Never `split(':')`.
- **Registry over classes.** One data table per property beats one class
  per property (ez-vcard's "scribes") and keeps the model a plain object.
- **X-ANDROID-CUSTOM**: `mimetype;data1;…;data15`; always write all 15
  slots; strip `;` from values (AOSP unescapes before splitting, so `\;`
  does not survive); QP-encode the whole line if non-ASCII is impossible
  in 3.0 so just write UTF-8 (AOSP decodes the value then splits).
- **Phone numbers on Android**: AOSP keeps only digits, `+` at index 0, `*`,
  `#`, and converts `p`/`w`; everything else is stripped on import. The
  export dialog should warn per number, not silently rewrite.
- **Ids first** in the converter: a group link (a TITLE and its ORG, an
  X-ABLabel and its object) needs the Id while the property is processed.
- **PatchObject application** is all-or-nothing: validate every key (no
  `-`, no prefix keys, parents exist, `null` only on optional properties)
  before touching the card.
- **Stable Ids make everything else cheap**: diffs, keyed rendering
  (`repeat()` by Id).
- **IndexedDB**: one `open()` with `onupgradeneeded` creating `cards`
  (keyPath `uid`), `meta` and `undo`; wrap requests in Promises; one write
  transaction per user action, which is what makes undo cheap: the same
  transaction holds the Cards it overwrites; `getAll()` on startup into
  the in-memory map.
- **Photo pipeline**: `createImageBitmap(file, { imageOrientation:
  'from-image', resizeWidth, resizeHeight, resizeQuality: 'high' })` →
  `OffscreenCanvas` → `convertToBlob({ type: 'image/jpeg', quality: 0.85 })`
  → `Uint8Array.toBase64()`. Safari cannot encode WebP; JPEG is what both
  phones expect. Canvas re-encoding strips EXIF.
- **File save**: feature-detect `showSaveFilePicker` (Chromium only), else
  `<a download>` with a Blob URL revoked after click.
- **Intl**: `Collator` for sorting; `DisplayNames` for region and language
  labels (static ISO 3166-1 alpha-2 list); `supportedValuesOf('timeZone')`.
- **Lit specifics**: components hold no business state; the store is the
  source of truth; `ReactiveController` for subscriptions; `repeat()` keyed
  by Id; `live()` on inputs; forms submit nowhere.
- **Security posture**: every input is hostile. Size caps, no HTML
  injection paths, CSP with `connect-src 'none'`, URL scheme allow-list,
  data URIs rendered as images only after a prefix check, `vCardProps`
  always shown as text.
- **Old-repo lessons folded in**: unescape exactly once at the typed-value
  stage, keep property order, support groups, quoted params, multi-valued
  params, LF-only files, multiple cards per file.

Verification
------------

- Per package: `pnpm -r test` (Vitest, coverage ≥ 80 %), `pnpm -r typecheck`
  (`tsc --noEmit`), `pnpm lint` (Biome), `pnpm -r build`, `publint` + `attw`.
- Golden fixtures: every `fixtures/**/*.vcf` parses with zero `error`
  issues and matches its reviewed `.model.json` and `.jscontact.json`.
- Round trips as described in each package section; phone round-trip
  snapshots for the `android` and `apple` profiles.
- App: `pnpm --filter web build` then `vite preview`; Playwright e2e flows
  (import → edit → export → re-parse; diff two fixtures; reload keeps data).
- Device checklist (manual, you, at M5 and M7): restore an exported file on
  a real Android phone (and Apple device), compare field by field with
  `docs/interop.md`. Findings update the profile tables.
- Manual: open the Pages deployment offline after a first visit (M9),
  import your real exports, check the issues panel and the unmapped-data
  section for anything that should have been a real field.

Fixtures: drop your anonymised exports under `fixtures/<source>/` whenever
ready; M1 starts with the RFC and cozy-vcard samples and picks yours up as
they arrive. An export from your current Android phone is the single most
valuable fixture: it is the exact input the whole project exists for.
