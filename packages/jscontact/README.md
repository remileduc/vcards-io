@vcards-io/jscontact
====================

JSContact 2.0 (RFC 9553 as updated by RFC 9982) in TypeScript: the types
of a Card, a validator that is the runtime form of those types, JSON
Pointer, PatchObject and localizations, the reader and writer of a JSON
backup of Cards, a structured diff of two Cards and their merge. Vanilla
TypeScript, ES2025, no runtime dependency.
Part of [vcards-io](https://github.com/remileduc/vcards-io); the full
specification is `docs/plan.md` at the repository root.

Matching the Cards of two backups is planned (milestone 4.5) and not
there yet.

Install
-------

```
npm install @vcards-io/jscontact
```

ESM only. Needs Node 24 or later, or a current browser: the output is
ES2025 with no down-levelling and no polyfill. `newUid` relies on the
platform `crypto.randomUUID`.

Usage
-----

```ts
import {
	cardDisplayName,
	localize,
	parseCards,
	serializeCards,
	validateCard,
} from "@vcards-io/jscontact";

// Text or a parsed value in: one Card or an array. Never throws on input.
const { cards, issues } = parseCards(await file.text());

// Stable, human-readable JSON out: properties in RFC order, pictures last.
const backup = serializeCards(cards);

// A value from anywhere else: `card` is the value itself, typed, or null.
const { card, issues: found } = validateCard(JSON.parse(text));
if (card !== null) {
	console.log(cardDisplayName(card));
	// The Card as it reads in German; validate the result before reading it.
	const german = validateCard(localize(card, "de").card).card;
}
```

`validateCard`, `parseCards`, `applyPatchObject`, `localize` and the
`jsonPointer` functions take any value, hostile JSON included, and
report through `CardIssue` objects instead of throwing. `cardDisplayName`,
`normalizeCard`, `serializeCards` and `diffCards` expect a Card the
validator accepted.

```ts
interface CardIssue { severity: "error" | "warning" | "info"; code: CardIssueCode; message: string; path: string; card?: number; input?: number }
```

`path` is a JSON Pointer from the root of the value checked, `""` being
the root. `code` is a union of string literals built from one exported
list per source (`VALIDATION_ISSUE_CODES`, `PATCH_ISSUE_CODES`,
`BACKUP_ISSUE_CODES`, plus `COMMON_ISSUE_CODES` for the cap of 1000
issues per code), so a `Record<CardIssueCode, string>` is a complete
string table and `message` is only the English fallback. `parseCards`
alone sets the last two: `input` is the position of the Card in the
input, and `card` its index in the returned `cards`, as in
`@vcards-io/vcard`, so a refused Card has an `input` and no `card`.

The types
---------

One interface per object of RFC 9553, the three properties of RFC 9555
(`vCardProps`, `vCardParams`, `vCardName`) and one `as const` list per
enumerated property (`CARD_KINDS`, `PHONE_FEATURES`, `RELATION_TYPES`,
...), in the order the RFC lists the values.

- An enumerated property is `Kind | VendorExtension`. A vendor value
  (`example.com:x`) fits anywhere; a misspelt word does not compile.
- A set (`contexts`, `features`, `relation`, `members`, `keywords`) maps
  its keys to `true`.
- `uid` is optional, as RFC 9982 has it.
- "At least one of" and the other rules between properties are not in
  the types: they stay optional properties with a comment.
- Address, Anniversary, Nickname and Relation have no `label` in the RFC
  and a phone gives each a custom one: they declare
  `"remileduc.github.io:label"` (`VENDOR_LABEL`), a string.

At runtime an enumerated property may hold a word its list does not
have: a later JSContact version may register one, and such a Card must
still load. Read these properties with `isListed(list, value)`, never by
looking for a colon.

Validation
----------

`validateCard(value)` answers one question: can this value be read as the
`Card` the types describe? It is not an RFC 9553 conformance checker.
Every issue it raises is an `error`, and one is enough for `card` to be
`null`.

| Checked                                  | Code                             |
| ---------------------------------------- | -------------------------------- |
| the value is a JSON object               | `card-not-an-object`             |
| every value, at any depth, is JSON: no   | `value-not-json`                 |
| `undefined`, `NaN`, infinity or bigint   |                                  |
| a known property has its JSON type;      | `property-wrong-type`            |
| `null` is no value                       |                                  |
| a mandatory property is there            | `property-missing`               |
| `@type`, where set, is the expected type | `at-type-mismatch`               |
| `version` is "1.0" or "2.0"              | `version-unsupported`            |
| a set holds `true` only                  | `set-value-not-true`             |
| an Id has 1 to 255 of `A-Za-z0-9-_`      | `id-invalid`                     |
| a `vCardProps` entry is a jCard property | `jcard-prop-invalid`             |
| nesting of 64 levels at most             | `card-too-deep`                  |
| 100 000 members at most, and no path to  | `card-too-large`                 |
| a member over 1024 characters            |                                  |
| no own `__proto__` key, anywhere         | `prototype-key`                  |

Not checked, and kept as they are: unknown and miscased properties,
enumerated values, reserved names, vendor name syntax, formats (dates,
URIs, language tags, time zones), ranges (`pref`, month, day) and every
rule between properties. A Card that passes may still have a Name with
neither `full` nor `components`: code reading a Card copes with it. The
patches of `localizations` are not applied either; `localize` reports
one that cannot apply, and its result, typed a plain JSON object, goes
through `validateCard` before it is read as a Card.

Patches and pointers
--------------------

| Function                          | What it does                                     |
| --------------------------------- | ------------------------------------------------ |
| `jsonPointer.parse` / `escape`    | RFC 6901 pointer to tokens; a token escaped      |
| `jsonPointer.get`                 | the value at a pointer, `undefined` when none    |
| `jsonPointer.set` / `remove`      | change in place; `false` when they cannot        |
| `applyPatchObject(target, patch)` | RFC 9553 section 1.4.3 on a copy, all or nothing |
| `localize(card, language)`        | section 2.7.1: the Card in one of its languages  |

Pointers follow own properties only and never reach a prototype. A
PatchObject is checked whole before anything is applied; one invalid
patch rejects it, and every invalid one is reported.

JSON backup
-----------

`serializeCards(cards)` writes an array of Cards as tab-indented JSON:
properties in the order of RFC 9553, unknown and vendor ones after by
name, `media` last, empty maps left out (`normalizeCard` does the same
for one Card). Each Card is written as version "2.0" and stamped with
`"remileduc.github.io:formatVersion": 1`, the format of the file, so a
later version can repair what an earlier one wrote.

`parseCards(input, options?)` takes that text, or any JSON text, its
UTF-8 bytes or the parsed value, holding one Card or an array, removes
the stamp and validates each Card. Refused Cards are left out, counted in
`refused` and reported with their position in the input, up to the cap of
1000 issues per code. A Card of version "1.0" comes back as "2.0" with an
`info`. A stamp that is no positive integer is an error; a stamp from a
later format is a warning and the Card is read as it stands. A byte order
mark before the text is skipped.

Text over 64 Mi characters or bytes (`DEFAULT_MAX_TEXT_LENGTH`) is not
parsed, unless `maxTextLength` says otherwise: a positive integer, or
`Infinity` for no cap, anything else throws a `RangeError`.
`serializeCards` has no such cap: to read back a backup that may be
larger, pass a `maxTextLength` that fits it.

Diff
----

`diffCards(a, b, options?)` lists what `b` adds to, removes from and
replaces in `a`. Two backups carry independent Ids (both have a `tel1`,
the first number of each), so the entries of an Id map are paired by
what they hold, never by their Id: first those of equal value, then
those of the same identity (a phone number without its separators, an
email address without case, the `uri` of a link, the name and kind of a
title...). What neither pairs is an entry removed and an entry added.

```ts
const changes = diffCards(old, recent);
// [{ path: "/emails/email2", op: "add", after: { address: "j@example.com" } },
//  { path: "/phones/tel1/label", op: "replace", before: "home", after: "work" },
//  { path: "/phones/tel2", op: "remove", before: { number: "+33 1 23 45 67 89" } }]
```

```ts
interface Change { path: string; op: "add" | "remove" | "replace"; before?: unknown; after?: unknown }
```

`path` is a JSON Pointer into `a`. For what only `b` has, it says where
a merge would put it: an entry keeps its Id when `a` leaves it free and
takes a new one otherwise, a `vCardProps` entry goes after those of `a`.
The changes come in the order of RFC 9553. `before` is the value of `a`
itself, not a copy; `after` is a value of an internal copy of `b` that
has the Ids of `a`, so it is never `b`'s own object and an Id in it may
be one `b` does not have. Read them, do not change them. Neither Card is
changed.

| Property                       | Compared                                 |
| ------------------------------ | ---------------------------------------- |
| a string, a number, a boolean, | as one value                             |
| one this version does not know |                                          |
| an object (`name`, a date)     | member by member                         |
| a set, `sortAs`, `vCardParams` | key by key                               |
| an Id map                      | entry by entry once paired               |
| `relatedTo`                    | uid by uid, then as an object            |
| a list (`components`, `units`) | element by element when both have as     |
|                                | many, else as one value                  |
| `localizations`                | language by language, a PatchObject as   |
|                                | one value                                |
| `vCardProps`                   | as a multiset of entries of equal value  |

No difference: the order of keys, an `@type` that only says what the
property implies, an empty map, an object with nothing in it. An entry
whose identity changes (a phone number, the name of an organization) is
an entry removed and another added; a Title that named the organization
then names the new Id.

`options.ignore` is a list of JSON Pointers into `a`: a change at or
under one is left out. It is `["/updated"]` by default; pass `[]` to
compare everything.

Merge
-----

`mergeCards(a, b, options?)` makes one Card of two that are the same
contact. Two backups have no common ancestor, so it is a union: it
starts from a copy of `a` and takes what `b` has, the entries of the Id
maps paired as in the diff. Neither Card is changed, and the merged one
shares nothing with them.

```ts
const { card, conflicts, preferred, issues } = mergeCards(stored, imported);
```

| What both Cards hold           | In the merged Card                       |
| ------------------------------ | ---------------------------------------- |
| an Id map, `relatedTo`         | a pair of entries member by member; an   |
|                                | entry only `b` has after those of `a`    |
| an object (`name`, an author)  | member by member                         |
| a set, `sortAs`, `vCardParams` | key by key                               |
| `localizations`                | language by language, a PatchObject as   |
|                                | one value                                |
| `vCardProps`                   | an entry of `b` is added unless `a` has  |
|                                | an equal one                             |
| a string, a number, a boolean, | one value: a conflict when the two       |
| a list, one this version does  | differ                                   |
| not know                       |                                          |

A value only one Card has is taken. A value the two disagree on is a
conflict: the merged Card keeps the one of `a`, of `b` with
`prefer: "b"`, and `prefer: "newer"` keeps the side whose `updated` is
the later, `a` when either has none, when one is not a date and time
with `Z` or an offset, or when they are equal. `preferred` says
which side it was. A list is never merged by element: half the
components of each Card are a name nobody wrote.

Every conflict is returned, as a `Change` from `a` to `b` whichever side
was kept: `before` is a copy of the value of `a`, not that value itself
as in a diff, `after` the value of `b` under the Ids of the merged
Card. It is a `replace` at a path the merged Card has, with one
exception. When the `components` of a name or an address
differ, `isOrdered`, `defaultSeparator`, `phoneticScript` and
`phoneticSystem` come from the side kept and no other, and each that
differs is a conflict too: a `remove` when only `a` has it, an `add`
when only `b` has it. To take the other side of a conflict, apply the
change when `preferred` is `"a"`, undo it when it is `"b"`
(`jsonPointer.set` or `jsonPointer.remove`), and take those of one
name or address together.

`version`, `uid`, `created`, `updated` and `prodId` are the record of
the Card, not of the contact: the merged Card has those of `a`, of `b`
where `a` has none, and they are never a conflict.

The merged Card is validated. Two Cards under the cap of 100 000 values
can make one over it: `card` is then `null` and `issues` has the errors
of the validator; it is empty otherwise.

Not reconciled: `pref` (the merged Card may have two phones of `pref`
1), the group names of `vCardParams` and `vCardProps`, the keys of
`members` and `relatedTo`, which are uids of other Cards, and a
localization patch that points into a list, at a `vCardProps` entry or
into a property this version does not know: the value kept may be the
one of the other Card. Two language tags that differ by case
(`fr-FR`, `fr-fr`) are kept as two languages, and `localize` reads the
first. When `a` has several entries of one identity (the same number
twice) and the entry of `b` equals none of them, what `b` adds goes to
the first.

Exports
-------

Two tiers. The stable contract follows semver: a breaking change is a
major release.

| Stable contract | Exports                                                       |
| --------------- | ------------------------------------------------------------- |
| Types           | `Card` and every object type of RFC 9553, `Resource`,         |
|                 | `JSContactObject`, `JCardProp`, `JCardValue`, `VCardParams`,  |
|                 | `PatchObject`, `Id`, `UTCDateTime`, `FlagSet`, `Contexts`,    |
|                 | `VendorExtension`                                             |
| Enumerations    | the eighteen `as const` lists and their union types,          |
|                 | `isListed`                                                    |
| Validation      | `validateCard`, `ValidationResult`                            |
| Backup          | `parseCards`, `ParseCardsOptions`, `ParseCardsResult`,        |
|                 | `serializeCards`, `normalizeCard`, `FORMAT_STAMP`,            |
|                 | `FORMAT_VERSION`, `DEFAULT_MAX_TEXT_LENGTH`                   |
| Patches         | `jsonPointer`, `applyPatchObject`, `PatchResult`, `localize`, |
|                 | `LocalizeResult`                                              |
| Utilities       | `jsonEqual`, `cardDisplayName`, `isId`, `nextId`, `newUid`,   |
|                 | `renameId`, `removeEntry`, `VERSION`                          |
| Diff            | `diffCards`, `Change`, `DiffOptions`                          |
| Issues          | `CardIssue`, `CardIssueSeverity`, `CardIssueCode`, the four   |
|                 | `*_ISSUE_CODES` lists and their types                         |
| Vendor          | `VENDOR_PREFIX`, `VendorKey`                                  |

Adding, renaming or removing an issue code is a major release: a
`Record<CardIssueCode, string>` table stops compiling when the union
changes. A value added to an enumerated list follows the IANA registry
and is a minor release.

The rest is exported for the sibling `@vcards-io` packages and carries no
stability promise. It is the vocabulary of the phone importers, which may
change in any release, and the merge, whose result may still change
until the application has used it; pin an exact version if you depend
on it.

| For sibling packages | Exports                                             |
| -------------------- | --------------------------------------------------- |
| Nickname kinds       | `NICKNAME_KIND`, `NICKNAME_KINDS`, `NicknameKind`   |
| Custom labels        | `VENDOR_LABEL`                                      |
| Dates                | `ANNIVERSARY_OTHER`                                 |
| Relations            | `VENDOR_RELATIONS`, `VendorRelation`                |
| Generated Ids        | `ID_PREFIXES`, `IdCollection`                       |
| Merge                | `mergeCards`, `MergeOptions`, `MergeResult`         |

Ids are never random: `nextId(map, prefix)` gives the smallest unused
`<prefix><n>`, so the same input gives the same Card; the prefix starts
with a letter, `-` or `_`. `ID_PREFIXES` has the one this project gives
each Id map (`phones` → `tel`); it only makes an Id readable, and no
code should tell a map from an Id. No function of this package
generates a `uid`; `newUid` is there for the application to call.

An Id is named from elsewhere in the Card: by `Title.organizationId`
and by the paths of the `localizations` patches. Two functions change
a Card in place and keep those in step; `collection` is a key of
`ID_PREFIXES`, `pronouns` being the map of `speakToAs`.

| Function                                | What it does                               |
| --------------------------------------- | ------------------------------------------ |
| `renameId(card, collection, from, to)`  | gives an entry another Id, where it stands |
| `removeEntry(card, collection, id)`     | deletes an entry and what names it         |

Both answer `false`, with nothing changed, when they cannot: the map
has no such entry, or `to` is no Id, is `__proto__` or is in use, by a
patch or a Title included. A patch that writes a whole map or a whole
Title follows too. An entry renamed to an Id of digits only moves to
the front of its map: an object lists such keys first. Delete an entry
with `removeEntry`, not with `delete`: a Title left naming a freed Id
is bound to the next entry `nextId` gives it to.
