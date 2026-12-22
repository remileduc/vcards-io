@vcards-io/vcard
================

Tolerant vCard 2.1 / 3.0 / 4.0 reader into an ordered, lossless property
model, a normaliser that lifts any card to vCard 4.0 semantics, and a
writer for 3.0 and 4.0 that targets what phones actually import. Vanilla
TypeScript, ES2025, no runtime dependency. Part of
[vcards-io](https://github.com/remileduc/vcards-io); the full
specification is `docs/plan.md` at the repository root.

Install
-------

```
npm install @vcards-io/vcard
```

ESM only. Needs Node 24 or later, or a current browser: the output is
ES2025 with no down-levelling and no polyfill, and relies on the platform
`TextEncoder`, `TextDecoder` (with the legacy encodings of the WHATWG
Encoding Standard) and `structuredClone`.

Usage
-----

```ts
import { parseVCards, serializeVCards, upgradeTo40 } from "@vcards-io/vcard";

// Bytes or text in, any version, mixed files allowed. Never throws on input.
const { cards, issues } = parseVCards(await file.bytes());

// Lift 2.1 / 3.0 (and vendor dialects) to 4.0 semantics; pure, idempotent.
const upgraded = cards.map((card) => upgradeTo40(card).card);

// Write back as 3.0 for a phone (warnings say what 3.0 dropped), or 4.0 as the lossless form.
const { text: forAndroid, issues: lost } = serializeVCards(upgraded, { version: "3.0" });
const archive = serializeVCards(upgraded, { version: "4.0" }).text;
```

Every step reports what it changed as `Issue` objects (`error`, `warning`
or `info`) so a UI can show them; nothing is dropped silently.

```ts
interface Issue { severity; code: IssueCode; message: string; line?: number; property?: string; card?: number; propertyIndex?: number }
```

`code` is a union of string literals, built from one exported list per
stage (`PARSE_ISSUE_CODES`, `UPGRADE_ISSUE_CODES`, `SERIALIZE_ISSUE_CODES`,
plus `COMMON_ISSUE_CODES` for the per-code cap), so a
`Record<IssueCode, string>` is a complete string table and `message` is
only the English fallback. `Issue<Code>` takes another code type for a
package that adds its own codes to the same shape.
The parser returns its issues in source order, by `line`; those about the
whole input have no line and come first. Past 1000 issues of one code, one
`issues-truncated` warning stands for the rest, on the line of the first.
`card` is the index of the card the issue is about: in the returned `cards`
for the parser, in the `cards` argument for the writer. Parser issues about
a line outside any card or about the whole input have none; `upgradeTo40`
takes one card and sets none. `propertyIndex` is the writer's alone: the
index of the property in `properties` of that card, since a card built
in code has no `line` and its three `TEL` share one `property`.

The model
---------

```ts
interface VCard     { version: "2.1" | "3.0" | "4.0"; properties: VProperty[] }  // source order kept
interface VProperty { group: string | null; name: string; params: Map<string, string[]>; value: VValue; line?: number }
```

Names and parameter names are uppercased, groups lowercased. `VERSION` is
`card.version` and never one of the properties. A value is typed (`text`,
`text-list`, `structured`, `uri`, `date-and-or-time`, `timestamp`,
`utc-offset`, `language-tag`, `integer`, `float`, `boolean`, `binary`)
from the `VALUE` parameter or the property registry, or kept as `unknown`
raw text when it cannot be. The date kinds and `utc-offset` hold a parsed
object in `value`. Text is unescaped exactly once, at the typed-value
stage.

Pipeline
--------

| Stage              | Input            | Output                              |
| ------------------ | ---------------- | ----------------------------------- |
| `parseVCards`      | bytes or string  | `VCard[]` (any version) + issues    |
| `upgradeTo40`      | one `VCard`      | the same card in 4.0 semantics      |
| `serializeVCards`  | `VCard[]`        | vCard 3.0 or 4.0 text               |

The parser handles BOMs and UTF-16, quoted-printable, inline base64,
charset parameters, 2.1 bare parameters, folding of every flavour and
hostile sizes. Three caps, each an option of `parseVCards` and each
reported as an `error` issue: `maxInputBytes` (64 MiB) and
`maxContentLines` (500 000 unfolded lines), past which nothing is parsed,
and `maxLineLength` (1 MiB), past which the line is dropped. The
normaliser applies the
standard rules (`TYPE=pref` to `PREF=1`, inline binary to `data:` URIs,
`LABEL` to the `ADR` parameter, `GEO` to `geo:`, ...) and then the
Android, Apple and Google vendor rules (`X-ANDROID-CUSTOM`, `X-ABLabel`
groups, `X-ABDATE`, `X-SOCIALPROFILE`, legacy `X-AIM` style IM, ...).

Writer
------

`serializeVCards(cards, { version, foldAt?, blankLinesBetweenCards? })`
returns `{ text, issues }`: `BEGIN:VCARD`, `VERSION` (the requested one,
whatever `card.version` says), the properties in model order, `END:VCARD`.
CRLF, raw UTF-8, no BOM, no `CHARSET`, never quoted-printable, lines
folded at 75 octets without splitting a UTF-8 sequence or an escape.
Properties are written in the order the model holds them: whoever builds
the card decides the order. `issues` holds one `warning` per loss the
version forced and one `error` per property that was left out, each with
the `card` index, the `propertyIndex` in that card and the `group.NAME`.

| Version | Syntax                                                                     |
| ------- | -------------------------------------------------------------------------- |
| 4.0     | RFC 6350: parameters as given, caret-encoded and quoted when needed, comma |
|         | lists, basic ISO dates, `data:` URIs for media. A `binary` value is an     |
|         | error: run `upgradeTo40` first. Dropped and reported as a warning: a       |
|         | parameter value with a control character (`param-value-not-in-40`).        |
| 3.0     | RFC 2426 as the phones read it: `TYPE=A;TYPE=B` repeated and uppercased    |
|         | (`X-` labels keep their case), `PREF=1` as a last `TYPE=PREF`, inline      |
|         | base64 with `ENCODING=b;TYPE=JPEG` (a `data:` URI on PHOTO/LOGO/SOUND/KEY  |
|         | is decoded back), exactly 5 `N` and 7 `ADR` components, extended ISO       |
|         | dates, `UID` as text and a plain `geo:` URI as `GEO:lat;lon`. Only         |
|         | `TYPE`, `VALUE`, `LANGUAGE`, `CALSCALE` and `X-` parameters                |
|         | are written. Dropped and reported as a warning: every other 4.0 parameter  |
|         | (`param-not-in-30`), a value with a quote or a control character           |
|         | (`param-value-not-in-30`), any `PREF` but 1 (`pref-not-in-30`), a          |
|         | non-empty extra `N`/`ADR` component (`components-not-in-30`).              |

The `VALUE` parameter is derived from the value kind and written first:
absent when the kind is the property's default in that version, set
otherwise (`VALUE=binary` appears only on a text property, where readers
would otherwise take the base64 as a transfer encoding). A property the
registry does not know has no default: a text is written `X-FOO;VALUE=text:`
there, since the reader types such a property under a stated `VALUE` only. The input is a card in 4.0 semantics: run
`upgradeTo40` on anything parsed, or a 2.1 card's escapes are doubled.
Names, groups and parameter keys are normalised before writing. Lines
always end in CRLF, as both RFCs require.

| Option                   | Values                                                 |
| ------------------------ | ------------------------------------------------------ |
| `version`                | `"3.0"` or `"4.0"`, required                           |
| `foldAt`                 | octets per line, default 75; `"none"` disables folding |
| `blankLinesBetweenCards` | 0 to 9, default 0; Android skips them, Apple's reader  |
|                          | is unverified                                          |

A value outside these is a `RangeError`.

The writer never throws on a property, whatever it holds; a card only
has to be an object with `properties`. A property no line can hold is left
out and reported as an `error` (`property-not-written`), and everything
else is written: a `binary` value in 4.0, a `TYPE` value holding a comma
(readers split it even when quoted), a date shape outside the grammar, an
integer that is not safe or a float that is not finite, a property, group
or parameter name outside `[A-Za-z0-9-]`, `BEGIN`, `END` or `VERSION` as a
property, a line break in a value that has no escape for one, or a value
without the fields of its kind. Most are defects of a hand-built model,
but the tolerant parser keeps a few of them without an issue (a parameter
named `a_b`, a group named `it_em`, a bare `END:` line), so check `issues`
for errors before telling a user the export is complete.

Exports
-------

Two tiers. The stable contract follows semver: a breaking change is a
major release.

| Stable contract    | Exports                                                      |
| ------------------ | ------------------------------------------------------------ |
| Pipeline           | `parseVCards`, `upgradeTo40`, `serializeVCards`, their       |
|                    | option and result types, `VERSION`                           |
| Model              | `VCard`, `VProperty`, `VParams`, `VValue`, `VValueKind`,     |
|                    | `VCardVersion`, `DateAndOrTime`, `Timestamp`, `UtcOffset`    |
| Issues             | `Issue`, `IssueSeverity`, `IssueCode`, the four              |
|                    | `*_ISSUE_CODES` lists and their per-stage types,             |
|                    | `propertyId` (the `group.NAME` form of `Issue.property`)     |
| Text               | `escapeText` / `unescapeText` / `splitEscaped`, `foldLine`,  |
|                    | `caretEncode` / `caretDecode`, `encodeBase64` /              |
|                    | `decodeBase64`, `decodeQuotedPrintable`                      |
| Values             | the date, timestamp and UTC offset parsers and formatters,   |
|                    | `parseDataUri` / `buildDataUri`, `parseTelUri`,              |
|                    | `parseGeoUri`, `guessImageType`, the types they take and     |
|                    | return                                                       |

Adding, renaming or removing an issue code is a major release: a
`Record<IssueCode, string>` table stops compiling when the union changes.

The rest is exported for the sibling `@vcards-io` packages and carries no
stability promise. These tables
track the property registry and what the phone importers accept, and may
change in any release; pin an exact version if you depend on them.

| For sibling packages | Exports                                                    |
| -------------------- | ---------------------------------------------------------- |
| Property registry    | `PROPERTY_REGISTRY`, `PropertySpec`, `Cardinality`,        |
|                      | `COMMON_PARAMS`, `defaultValueKind`, `nearestValueKind`,   |
|                      | `isMediaProperty`, `TEXT_FAMILY`, `VALUE_TOKENS`           |
| Media type words     | `MEDIA_TYPE_NAMES`, `mediaTypeFromName`, `mediaTypeName`,  |
|                      | `declaredMediaType`                                        |
| Relations            | `RELATION_MAPPINGS`, `RelationMapping`,                    |
|                      | `relationMappingForAndroid`, `relationMappingForLabel`     |
| Grammar              | `URI_SCHEME`, `LANGUAGE_TAG`                               |
| Issues               | `IssueCollector` (the cap per code and severity, generic   |
|                      | on the code),                                              |
|                      | `excerpt` (a value quoted for a message)                   |
| Groups               | `groupIndex`, `Group`, `GroupIndex`, `groupAllocator` (an  |
|                      | `itemN` group no property has), `APPLE_BUILTIN_LABEL` (the |
|                      | `_$!<Word>!$_` form of a label)                            |
| Dates                | `assertDateAndOrTimeInRange` (the formatters' range check) |
| Normaliser's words   | `NICKNAME_KIND_PARAM` (`X-KIND`), `CUSTOM_RELATION_TYPE`   |
|                      | (`x-custom`), `SKYPE_NUMBER_TYPE` (`x-skype`)              |
| Android's tables     | `ANDROID_MIME`, `ANDROID_NICKNAME_KINDS`,                  |
|                      | `ANDROID_EVENT_TYPES` (the `X-ANDROID-CUSTOM` rows),       |
|                      | `LEGACY_IM`, `LegacyIm`, `handleToUri` (`X-AIM` and the    |
|                      | like): what an export reads backwards                      |
| Apple's tables       | `appleBuiltinLabel` (a word in the `_$!<Word>!$_` form),   |
|                      | `SOCIAL_SERVICES`, `socialService` (the service a `type=`  |
|                      | word of `X-SOCIALPROFILE` names)                           |

There is no public unfolder and no quoted-printable encoder: unfolding is
the parser's job (a plain RFC 6350 unfolder would disagree with it on 2.1
input), and the library never writes quoted-printable.
