@vcards-io/convert
==================

Conversion between vCard and JSContact (RFC 9555) that understands what
phones write, both ways. A file of vCards of any version, from Android,
Apple, Google or anything else, is read into JSContact 2.0 Cards; Cards
are written as the vCard a phone restores from, through an export
profile: `android`, `apple`, or `rfc` for any reader of RFC 6350. Vanilla
TypeScript, ES2025, no dependency but its two siblings. Part of
[vcards-io](https://github.com/remileduc/vcards-io); the full
specification is `docs/plan.md` at the repository root, and what each
phone reads is `docs/interop.md`.

Install
-------

```
npm install @vcards-io/convert
```

ESM only. Needs Node 24 or later, or a current browser. Depends on
`@vcards-io/vcard` (the reader and the normaliser) and
`@vcards-io/jscontact` (the types and the validator), and on nothing else.

Usage
-----

```ts
import { importVCards } from "@vcards-io/convert";
import { serializeCards } from "@vcards-io/jscontact";

// Bytes or text in, any version, mixed files allowed. Never throws on input.
const { cards, issues } = importVCards(await file.bytes());

// One Card per vCard, in the order of the file; the JSON backup holds them whole.
const backup = serializeCards(cards);
```

`importVCards(input, options?)` is the chain `parseVCards` → `upgradeTo40`
→ `vcardToJSContact`; the options are those of the parser. Its issues are
the reader's, then those of each card in turn, each with `card`, the index
in `cards`.

`vcardToJSContact(card)` converts one card of 4.0 semantics, so one that
went through `upgradeTo40`, and throws a `RangeError` for another version
or a date out of range, which a hand-built model alone can hold.

```ts
import { exportVCards } from "@vcards-io/convert";

// A file for the phone, and what that phone will not get back. Never throws on a Card.
const { text, issues } = exportVCards(cards, { profile: "android" });
```

`exportVCards(cards, options)` is the chain `jscontactToVCard` →
`serializeVCards`, in the version of the profile. It takes Cards
`validateCard` accepts and writes one vCard per Card, in their order.
`options.profile` is one of `EXPORT_PROFILES`; `options.prodId` replaces
the `PRODID` of the Cards. A profile that is none and an empty `prodId`
throw a `RangeError`. The issues are those of each Card in turn, then the
writer's, each with `card`, the index in `cards`, and `path`, the JSON
Pointer of the value it is about (an `issues-truncated` warning, which
stands for many, has no `path`).

`jscontactToVCard(card, options)` converts one Card into a vCard of 4.0
semantics whatever the profile: write it with `serializeVCards` in
`PROFILE_VERSIONS[profile]`. Its `card` is `undefined` for a Card the
profile leaves out whole (a group, through `android`), which a `warning`
at the path `""` says; `exportVCards` writes no vCard for it.

What a Card holds
-----------------

| vCard                                      | JSContact                           |
| ------------------------------------------ | ----------------------------------- |
| FN, N (with PHONETIC), NICKNAME            | `name`, `nicknames`                 |
| ORG, TITLE, ROLE                           | `organizations`, `titles`           |
| EMAIL, TEL, IMPP, SOCIALPROFILE            | `emails`, `phones`,                 |
|                                            | `onlineServices`                    |
| ADR with GEO, TZ, LABEL and CC             | `addresses`                         |
| BDAY, DEATHDATE, ANNIVERSARY, their places | `anniversaries`                     |
| URL, PHOTO, LOGO, SOUND, KEY, SOURCE,      | `links`, `media`, `cryptoKeys`,     |
| CALURI, FBURL, CALADRURI and the like      | `directories`, `calendars`,         |
|                                            | `schedulingAddresses`               |
| NOTE, CATEGORIES, RELATED, MEMBER, LANG    | `notes`, `keywords`, `relatedTo`,   |
|                                            | `members`, `preferredLanguages`     |
| EXPERTISE, HOBBY, INTEREST, GRAMGENDER,    | `personalInfo`, `speakToAs`         |
| PRONOUNS                                   |                                     |
| UID, KIND, PRODID, REV, CREATED, LANGUAGE  | the values of the Card of that name |
| anything else                              | `vCardProps`, as jCard              |

What the phones add, the normaliser of `@vcards-io/vcard` having lifted it
to one shape:

- A custom label (Apple and Google `itemN.X-ABLabel`, Android
  `TYPE=X-<label>`) is the `label` of its object, and
  `remileduc.github.io:label` on the four objects RFC 9553 gives none: an
  Address, an Anniversary, a Nickname and a Relation. A label Apple wrote
  as a word of its own list (`_$!<Son>!$_`) is that word, `Son`, and its
  object keeps the word as `remileduc.github.io:builtinLabel`: the
  `apple` and `rfc` exports give the form back while the label is still
  that word, so an iPhone shows it in its language again.
- The relations RFC 9553 has no word for (mother, father, brother, sister,
  partner, domestic partner, assistant, manager, referred by) are keys of
  `relation` under the same prefix: `remileduc.github.io:mother`.
- The type of an Android nickname (maiden name, short name, initials,
  other, custom) is `remileduc.github.io:kind`.
- A title is the title at the one organization of its card
  (`organizationId`), as a phone has it, unless a group of the card says
  which title goes with which organization or the card has two titles.
- Every birthday and wedding date is an entry of `anniversaries`, however
  many a card has. A date that is neither (Android "other" and custom
  events, Apple `X-ABDATE`) is one of kind `remileduc.github.io:other`.

Nothing a file holds is dropped for want of a mapping: a property with no
JSContact form, or one whose value cannot be read, is kept whole in
`vCardProps`, and a parameter in `vCardParams`. Four things of RFC 9555
are left out on purpose and kept the same way: JSPROP, JSCOMPS, PROP-ID
and `localizations` (of an ALTID set the base is read, the other languages
kept). A property of the table above that is kept in `vCardProps` is
reported, `not-converted`: its field is empty where the user looks for it.
An empty one (`N:;;;;`, `ORG:`) is kept without a word.
A `uid` is never made up: a card without `UID` gives a Card without one.

What a profile writes
---------------------

| Profile   | File      | For                                                 |
| --------- | --------- | --------------------------------------------------- |
| `android` | vCard 3.0 | the importer of Android (AOSP `com.android.vcard`), |
|           |           | confirmed by two runs on a phone                    |
| `apple`   | vCard 3.0 | Apple Contacts, in the dialect of its own exports;  |
|           |           | no Apple device has been given the file             |
| `rfc`     | vCard 4.0 | any reader of RFC 6350: RFC 9555 read the other way |

- `android` writes standard 3.0 wherever AOSP reads it, and an extension
  only where it does not: `X-ANDROID-CUSTOM` rows for relations, events
  and kinded nicknames, the legacy `X-AIM` family, `TYPE=X-<label>` for a
  custom label. A group is left out: it would import as a contact.
- `apple` writes `itemN.` groups with `X-ABLabel`, `X-ABADR`, `X-ABDATE`,
  `X-ABRELATEDNAMES`, `IMPP;X-SERVICE-TYPE=`, `X-SOCIALPROFILE`, and the
  year 1604 for a date that has none.
- `rfc` writes a Card whole but for `localizations` and what has no vCard
  property.

A file a phone exported, read and written back through the profile of
that phone, imports as the same Cards: a backup of a phone restores that
phone. A file read, written through `rfc` and read again gives the same
Cards too. No entry of a Card is left out in silence: what a profile
cannot write, and what its reader will read as another value, is an issue
(`not-exported`, `export-altered`), so a dialog can show what a phone will
not get back before the file is written. One thing goes unsaid, which no
import puts in a Card: a `vCardParams` entry that the writer owns (`value`,
`charset`, `encoding`) or that holds no value. No vCard export is lossless: the
JSON backup of `@vcards-io/jscontact` is. JSPROP, JSCOMPS, PROP-ID and
`localizations` are never written.

Exports are raw UTF-8 and meant to be read: a fixed order of properties,
the photo last, lines folded only past 75 octets. Never vCard 2.1,
quoted-printable or `CHARSET`.

Issues
------

Every stage reports what it changed or could not read, in the shape of
`@vcards-io/vcard`:

```ts
interface ConvertIssue { severity; code; message: string; line?: number; property?: string; card?: number; path?: string }
```

`code` is one of the codes of `@vcards-io/vcard` or of
`CONVERT_ISSUE_CODES`, the converter's own:

| Code                | Severity | When                                        |
| ------------------- | -------- | ------------------------------------------- |
| `parameter-dropped` | info     | a parameter or a group on a value of the    |
|                     |          | Card, which has no place for one            |
|                     | warning  | a parameter no Card can name (`__proto__`,  |
|                     |          | `GROUP`, over 255 characters)               |
| `derived-skipped`   | info     | a property that says `DERIVED=true`         |
| `empty-name-dropped`| info     | an `FN` or an `N` that holds nothing: what  |
|                     |          | a phone writes for a contact of no name     |
| `not-converted`     | warning  | a property the Card has a place for, kept   |
|                     |          | in `vCardProps`: its value cannot be read,  |
|                     |          | or the Card already holds its one value     |
|                     | info     | the same, for the other languages of an     |
|                     |          | ALTID set                                   |
| `begin-end-dropped` | info     | a stray `BEGIN:` or `END:` line             |
| `component-dropped` | info     | a street the RFC 9554 components say again  |
| `utc-assumed`       | warning  | a timestamp without a zone, or a date alone |
| `time-dropped`      | warning  | the time of a birthday that is no Timestamp |
| `card-truncated`    | error    | a card too large for one Card, cut after    |
|                     |          | the last property that fits                 |
| `card-invalid`      | error    | a Card the validator refuses: a bug here    |
| `not-exported`      | info     | export: a value the profile has no place    |
|                     |          | for, left out                               |
|                     | warning  | export: a whole Card left out (a group,     |
|                     |          | through `android`), at the path `""`        |
|                     | error    | export: a value that cannot be written (a   |
|                     |          | date of a month 13)                         |
| `export-altered`    | warning  | export: a value written that the target     |
|                     |          | reads as another                            |
|                     | info     | export: the file says what the Card does    |
|                     |          | not (an `FN` derived for a phone)           |

`path` is a JSON Pointer into the Card: on a `card-invalid` issue, and on
every issue of an export, the writer's included, where it names the value
the issue is about. Past 1000 issues of one code, one `issues-truncated`
warning stands for the rest.

Every Card returned is one `validateCard` accepts. The validator caps a
Card at 100 000 values, which some 20 000 lines in one card go over: such
a card is cut after the last property that fits, and the `card-truncated`
error says how many were left out. The caps of the reader (64 MiB,
500 000 lines, 1 MiB a line) are options of `importVCards`.

Exports
-------

The stable contract follows semver: a breaking change is a major release.

| Stable contract | Exports                                                |
| --------------- | ------------------------------------------------------ |
| Import          | `importVCards`, `ImportResult`, `vcardToJSContact`,    |
|                 | `ConvertResult`                                        |
| Export          | `exportVCards`, `ExportResult`, `jscontactToVCard`,    |
|                 | `ExportOptions`, `EXPORT_PROFILES`, `ExportProfile`,   |
|                 | `PROFILE_VERSIONS`                                     |
| Issues          | `ConvertIssue`, `ConvertIssueCode`,                    |
|                 | `CONVERT_ISSUE_CODES`                                  |
| Package         | `VERSION`                                              |

Adding, renaming or removing an issue code is a major release: a
`Record<ConvertIssue["code"], string>` table, the one `issue.code`
indexes (the codes of `@vcards-io/vcard` and the converter's own), stops
compiling when the union changes. Which property of a Card a vCard
property becomes follows the phones and `docs/interop.md`, and may be
refined in a minor release: `vCardProps` and `vCardParams` are where data
waits for a mapping.

The same holds for what a profile writes: the lines of a file follow the
phones and may change in a minor release, as a device run or a new sample
shows what an importer reads. Removing a profile, or a member of
`ExportOptions`, is a major release; a new optional member is not.
