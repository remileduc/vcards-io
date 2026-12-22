Interoperability reference
==========================

What the phone importers and exporters actually do, as established from
source (AOSP `com.android.vcard` and the Contacts app, 2026-11) and from
real export samples (Apple, Google). This is the de-facto specification
for the `android` and `apple` export profiles. Rows marked (unverified) come
from secondary sources or memory and must be confirmed on a device; update
this file after every device checklist run.

Android: import
---------------

Source: `ImportVCardActivity.java`, `ImportProcessor.java`,
`VCardParserImpl_V21/V30/V40.java`, `VCardEntry.java`, `VCardUtils.java`.

| Aspect              | Behaviour                                                              |
| ------------------- | ---------------------------------------------------------------------- |
| Versions            | Tries the 2.1 parser, then 3.0. `VERSION:4.0` → "unsupported", nothing |
|                     | imported. Exact string match: `VERSION: 3.0` fails. Mixed-version      |
|                     | files fail. Missing VERSION is read as 2.1.                            |
| Whole-file failures | Any `VCardException` in the pre-pass aborts everything: bad base64,    |
|                     | missing `END:VCARD`, nested vCard in AGENT (2.1), unknown parameter    |
|                     | name in 2.1, unknown ENCODING in 2.1, `LANGUAGE` not of form `xx-YY`   |
|                     | in 2.1.                                                                |
| 2.1 parameter names | Only TYPE, VALUE, ENCODING, CHARSET, LANGUAGE, X-* accepted. `PREF=1`, |
|                     | `LABEL=`, `SORT-AS=`, `PID=` throw. Bare words become TYPE.            |
| 3.0 parameter names | Unknown names stored and ignored. Quoted values honoured. Comma lists  |
|                     | split. In 2.1 `TYPE=CELL,VOICE` is one value (custom label).           |
| Property name case  | Compared case-sensitively after parsing: `tel:` and `fn:` are dropped. |
| Charset             | Stream read as ISO-8859-1, each value re-decoded with its CHARSET or   |
|                     | UTF-8. 2.1 parameter values are not re-decoded (non-ASCII labels get   |
|                     | mangled). A UTF-8 BOM makes the first `BEGIN:VCARD` unrecognised and   |
|                     | the first card is silently dropped.                                    |
| Encoding            | 7BIT, 8BIT, QUOTED-PRINTABLE, BASE64, B accepted in every version (the |
|                     | 2.1 set is reused). QP soft breaks joined. FN that looks like QP       |
|                     | without ENCODING is auto-decoded.                                      |
| Folding             | 2.1: continuation must start with a space (not tab); N/ADR/ORG lines   |
|                     | without `:` are joined; base64 continues until a blank line or a known |
|                     | property name. 3.0: RFC 2425 unfolding.                                |
| Line endings        | CRLF, LF, CR all fine. Lines starting with `#` ignored. Blank lines    |
|                     | before `BEGIN:VCARD` skipped (`readBeginVCard`).                       |
| Groups              | `item1.` prefix parsed and ignored. `X-ABLabel` dropped.               |
| Escaping            | 2.1: values not unescaped except inside list splitting. 3.0: `\n`→LF,  |
|                     | `\x`→x for any x, applied before `;` splitting.                        |
| De-duplication      | None. Importing twice creates every contact twice.                     |
| Photo               | Inline base64 only. `VALUE=URL` and `data:` URIs dropped. Each PHOTO   |
|                     | becomes a Photo row.                                                   |

Properties consumed by `VCardEntry`:

| Property                                | Stored as                                                      |
| --------------------------------------- | -------------------------------------------------------------- |
| FN (NAME if FN empty)                   | display name                                                   |
| N                                       | family;given;middle;prefix;suffix (first 5 only). SORT-AS →    |
|                                         | phonetic names                                                 |
| SORT-STRING                             | phonetic given name, only if no phonetic set                   |
| X-PHONETIC-FIRST/MIDDLE/LAST-NAME       | phonetic given/middle/family                                   |
| NICKNAME, X-NICKNAME                    | Nickname (default type). Comma list not split.                 |
| ADR                                     | pobox; street = c2 + " " + c1; city; region; postcode; country |
| EMAIL                                   | Email with TYPE/label, PREF → primary                          |
| ORG                                     | company = c0; department = c1..cn joined with spaces           |
| TITLE                                   | Organization.title, of the first organization that has none    |
|                                         | yet, else of a new one (unverified). ROLE ignored.             |
| PHOTO, LOGO                             | Photo (base64 only)                                            |
| TEL                                     | Phone (type mapping below). Number rewritten: keeps digits,    |
|                                         | `+` at index 0, `*`, `#`; `p`/`w` → pause/wait; letters,       |
|                                         | spaces and extensions removed; NANP formatting applied.        |
| X-SKYPE-PSTNNUMBER                      | Phone, type OTHER                                              |
| X-AIM, X-MSN, X-YAHOO, X-ICQ, X-JABBER, | Im with that protocol; type HOME/WORK else HOME. X-QQ and      |
| X-SKYPE-USERNAME, X-GOOGLE-TALK         | X-NETMEETING are NOT read (although exported).                 |
| NOTE                                    | Note, one row each                                             |
| URL                                     | Website, always type HOMEPAGE                                  |
| BDAY                                    | Event BIRTHDAY, raw string; last one wins                      |
| ANNIVERSARY                             | Event ANNIVERSARY, raw string; last one wins                   |
| IMPP                                    | Only `sip:` values → SipAddress. Others dropped.               |
| X-SIP                                   | SipAddress                                                     |
| X-ANDROID-CUSTOM                        | Raw data row (grammar below)                                   |
| Everything else                         | Dropped: CATEGORIES, UID, REV, PRODID, KIND, MEMBER, RELATED,  |
|                                         | GENDER, GEO, TZ, KEY, LABEL, CLASS, SOURCE, X-ABLabel, X-*     |

TEL TYPE mapping (`VCardUtils.getPhoneTypeFromStrings`, values uppercased):

| TYPE value                                | Phone type                                   |
| ----------------------------------------- | -------------------------------------------- |
| CELL                                      | MOBILE                                       |
| HOME, WORK, CAR, PAGER, ISDN, OTHER,      | the same                                     |
| CALLBACK, COMPANY-MAIN, RADIO, TTY-TDD,   |                                              |
| ASSISTANT                                 |                                              |
| VOICE                                     | OTHER                                        |
| FAX + HOME / WORK / none                  | FAX_HOME / FAX_WORK / OTHER_FAX              |
| none, with PREF                           | MAIN                                         |
| none                                      | OTHER                                        |
| anything else (MSG, MAIN, IPHONE, X-Foo…) | CUSTOM with that label, `X-` prefix stripped |
| PREF (case-sensitive, uppercase only)     | primary                                      |

The words of one TYPE are held in a `HashSet` (`VCardProperty.addParameter`)
and read in its order, not in that of the line: of two words AOSP knows,
the first in that order is the type. The device runs showed three:
`WORK;CELL` is Work, `WORK;PAGER` is Pager and `HOME;CELL` is Mobile,
whichever word is written first. By the hash of each word `WORK` comes
before `CELL`; `PAGER`, `CAR`, `ISDN` and `VOICE` before `WORK` and
`HOME`; `CELL` before `HOME` (the pairs not named above are computed,
not seen). An email is read the same way, and the last type read is
shown: `HOME;WORK` is Home (device run #2).

EMAIL: PREF → primary; HOME, WORK, CELL → that type; `INTERNET` becomes a
custom label "INTERNET" (so never write it for Android); none → OTHER.
ADR: PREF, HOME, WORK; PARCEL/DOM/INTL ignored; other → custom label;
default HOME.

`X-ANDROID-CUSTOM` grammar:

```
X-ANDROID-CUSTOM:<mimetype>;<data1>;<data2>;...;<data15>
```

Field 0 is the MIME type, fields 1..15 map to `data1`..`data15`. Export
always writes all 15 slots. For the three exported types, `data1` = value,
`data2` = type number, `data3` = label (used when type = 0).

| MIME type                             | Type numbers                                            |
| ------------------------------------- | ------------------------------------------------------- |
| vnd.android.cursor.item/nickname      | 1 default, 2 other name, 3 maiden, 4 short, 5 initials, |
|                                       | 0 custom                                                |
| vnd.android.cursor.item/contact_event | 1 anniversary, 2 other, 3 birthday, 0 custom            |
| vnd.android.cursor.item/relation      | 1 assistant, 2 brother, 3 child, 4 domestic partner,    |
|                                       | 5 father, 6 friend, 7 manager, 8 mother, 9 parent,      |
|                                       | 10 partner, 11 referred by, 12 relative, 13 sister,     |
|                                       | 14 spouse, 0 custom                                     |

A `;` inside a value breaks field alignment on re-import (3.0 unescapes
`\;` before splitting). Any MIME type is inserted verbatim into the data
table, unvalidated.

Android: export (stock Contacts app)
------------------------------------

`VCardConfig.VCARD_TYPE_DEFAULT` = 2.1 generic + DEFACT + ANDROID flags.
One card per raw contact, CRLF, no separator between cards.

| Data         | Output                                                                      |
| ------------ | --------------------------------------------------------------------------- |
| N / FN       | `N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:` when non-ASCII; QP soft breaks |
|              | `=\r\n` every 67 chars, no indentation. A contact of a number and no name:  |
|              | no `N` and no `FN` (device run #2).                                         |
| Phonetic     | `X-PHONETIC-FIRST-NAME` etc. (3.0 also `SORT-STRING`)                       |
| TEL          | bare params: HOME, WORK, `HOME;FAX`, CELL, PAGER, VOICE (other), CAR,       |
|              | `WORK;PREF` (company main), ISDN, `PREF` (main), FAX, TLX, `WORK;CELL`,     |
|              | MSG (mms); custom → `X-<label>`; primary appends PREF. Numbers keep digits  |
|              | and `+` only. Duplicates dropped. No type at all → `TEL;:` (empty param).   |
| EMAIL        | PREF, HOME, WORK, CELL, `X-<label>`; none for OTHER. Never INTERNET.        |
| ADR          | `PREF`, HOME, WORK, `X-<label>`, `X-OTHER`; 7 components, ext slot empty    |
| ORG / TITLE  | `ORG:company\;department`, the separator escaped like a `;` of the text     |
|              | (device run #1); `TITLE:`                                                   |
| NICKNAME     | 2.1: `X-ANDROID-CUSTOM:.../nickname;…`; 3.0: `NICKNAME:`                    |
| Events       | one `BDAY:`; others as `X-ANDROID-CUSTOM:.../contact_event;…`. Never        |
|              | `ANNIVERSARY`, in any version.                                              |
| Relations    | `X-ANDROID-CUSTOM:.../relation;…`                                           |
| IM           | X-AIM, X-MSN, X-YAHOO, X-SKYPE-USERNAME, X-GOOGLE-TALK, X-ICQ, X-JABBER,    |
|              | X-QQ, X-NETMEETING with HOME/WORK/`X-<label>`/PREF                          |
| SIP          | 2.1 `X-SIP:`; 3.0 `IMPP:sip:`                                               |
| PHOTO        | 2.1 `PHOTO;ENCODING=BASE64;JPEG:`; 3.0 `PHOTO;ENCODING=B;TYPE=JPEG:`; 74    |
|              | chars then `\r\n ` + 73; followed by a blank line. Thumbnail blob only.     |
| NOTE, URL    | one per row, no params                                                      |
| Not exported | groups, starred, UID, REV, PRODID, website type, SIP type, extra birthdays  |

The real export of 2026-12 (LineageOS 23) is this 2.1 output. It holds a
custom label on a phone as `TEL;X-<label>` and one on an email as
`EMAIL;X-other`: `X-` and the label as held, in its case. A label that
holds anything but letters, digits and hyphens (a space, an accent) is
left out: `TEL;:`, and an `EMAIL` or an `ADR` of no type. Of two
birthdays the one whose row was inserted first is the `BDAY`, and the
other is not written (device run #1). The export the phone made of the
checks of device run #2, on LineageOS 24, is the fixture
`android/pixel7a-lineageos24-device-run.vcf`.

Android: what the `android` profile relies on
---------------------------------------------

The profile writes vCard 3.0 for the importer above (plan.md, "JSContact →
vCard: profiles"). Each row is read from the AOSP source or from memory of
it. Device run #1 ("Device checklist" below) agreed with every row its
contacts cover but one, the order of the words of a phone, and run #2
with every row it added.

| The profile writes                           | Relying on                                      |
| -------------------------------------------- | ----------------------------------------------- |
| `N:;;;;` and `FN:` for a contact of no name  | the 3.0 parser taking both empty, and making no |
|                                              | name of them (device run #2)                    |
| the values of one `N` component as one text, | AOSP not splitting a component at a comma: it   |
| a space between them                         | shows `a,b` as that text (device run #1)        |
| `TEL;TYPE=WORK;TYPE=CELL`, the context first | nothing: AOSP reads the words in the order of a |
|                                              | hash. Work here, Pager for `WORK;PAGER`: the    |
|                                              | export says which type is not shown             |
| `TEL;TYPE=OTHER` for a kept `other`          | `OTHER` being a word AOSP knows for a phone     |
|                                              | (device run #2)                                 |
| `TEL;TYPE=PREF` and no other word            | AOSP reading it as Main, and writing Main so    |
|                                              | (device run #2)                                 |
| `TEL;TYPE=MAIN`, `TEXT`, `VIDEO`             | an unknown word shown as a custom label         |
| `TYPE=X-<label>`, a space or an accent in it | the 3.0 parser reading the value to the next    |
|                                              | `;` or `:`, and stripping `X-`                  |
| a label beside `HOME`, `WORK` or `CELL`      | AOSP then showing the type: the label is lost   |
|                                              | on the phone, and said by the export            |
| a label and `TEXT`, `BILLING` or the like    | AOSP showing the first word it reads that it    |
|                                              | does not know as the label, in the order of the |
|                                              | hash: the same loss, said the same way          |
| `EMAIL` of no type for a kept `other`        | none being shown as Other                       |
| `ADR;TYPE=X-OTHER`                           | AOSP reading its own word as its type Other     |
|                                              | (device run #1): Home without it                |
| `ORG`, then the `TITLE` that names it, the   | a title going to the first organization that    |
| organizations of no title last               | has none                                        |
| an extended address in its component         | AOSP showing it at the end of the street        |
|                                              | (device run #2)                                 |
| the last birth as `BDAY`, an earlier one as  | AOSP reading every row, holding the rows before |
| a `contact_event` row of type 3              | the `BDAY`, and writing back the first birthday |
|                                              | it holds (device runs #1 and #2)                |
| `X-ANDROID-CUSTOM` rows of 16 columns,       | 3.0 unfolding, and `\,` unescaped before the    |
| folded at 75 octets, a `,` escaped           | row is split at `;`                             |
| `X-AIM` and the like with `TYPE=X-<label>`   | the label being ignored, as in AOSP's own file  |
| `X-JABBER` for an `IMPP:xmpp:` of no service | AOSP reading the property, and of an `IMPP`     |
|                                              | a `sip:` address alone                          |
| `PHOTO;ENCODING=b;TYPE=PNG` or `JPEG`        | the bytes stored whatever the first `TYPE` says |
| no kept second `FN` or `N`                   | AOSP taking the last of each for the name       |
| `CATEGORIES`, `UID`, `REV`, `PRODID`, groups | each being dropped without harm                 |

Apple Contacts (iOS / macOS)
----------------------------

Import: 3.0 fully supported; 2.1 (unverified); 4.0 unreliable (iCloud
rejects, iOS drops cards or fields). Property names are case-insensitive
per RFC and DAVx5 and ez-vcard write `X-ABLABEL` uppercase; our writer
does too (unverified against a device: check on the first Apple test).

| 4.0 feature in input                                | Result on Apple                                  |
| --------------------------------------------------- | ------------------------------------------------ |
| `PHOTO:data:image/jpeg;base64,…`                    | photo lost (especially with `\,`)                |
| `PHOTO;VALUE=URI:https://…`                         | ignored                                          |
| `MEDIATYPE=` / `PROP-ID=` on a 3.0 PHOTO            | whole card hidden                                |
| 7-component N / 18-component ADR with a fold in the | whole card dropped                               |
| empty tail                                          |                                                  |
| `BDAY:--MMDD`                                       | birthday dropped; needs `X-APPLE-OMIT-YEAR=1604` |
| `SOCIALPROFILE`, `ANNIVERSARY`, `RELATED`, `KIND`   | not Apple's names (uses X- equivalents)          |
| `CATEGORIES`                                        | ignored (unverified)                             |

Export dialect (verified from iOS 8 to 18 samples):

| Property     | Shape                                                             |
| ------------ | ----------------------------------------------------------------- |
| header       | `VERSION:3.0`, `PRODID:-//Apple Inc.//iOS 18.0.1//EN`, `N`,       |
|              | `FN`, no CHARSET, raw UTF-8                                       |
| EMAIL        | `EMAIL;type=INTERNET;type=HOME;type=pref:` (lowercase, repeated)  |
| TEL          | `TEL;type=CELL;type=VOICE;type=pref`, `type=IPHONE`, `type=MAIN`, |
|              | `type=HOME;type=FAX`, `type=PAGER`, `type=OTHER;type=VOICE`       |
| custom label | `itemN.TEL:…` + `itemN.X-ABLabel:Custom`                          |
| ADR          | `itemN.ADR;type=HOME;type=pref:;;street;city;state;zip;country`   |
|              | + `itemN.X-ABADR:fr` (lowercase ISO code)                         |
| URL          | `itemN.URL;type=pref:` + `X-ABLabel:_$!<HomePage>!$_`             |
| BDAY         | `BDAY;value=date:1985-04-12`; yearless:                           |
|              | `BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-15` (bare 1604 on old iOS)   |
| other dates  | `itemN.X-ABDATE;type=pref:2013-03-12` + `_$!<Anniversary>!$_`     |
|              | or `_$!<Other>!$_` or custom text                                 |
| relations    | `itemN.X-ABRELATEDNAMES;type=pref:Name` + label `_$!<Mother>!$_`, |
|              | Father, Parent, Brother, Sister, Child, Friend, Spouse,           |
|              | Partner, Assistant, Manager, Other, custom text                   |
| IM           | `itemN.IMPP;X-SERVICE-TYPE=Skype;type=pref:skype:user`,           |
|              | GoogleTalk→`xmpp:`, Yahoo→`ymsgr:`, ICQ→`aim:`, QQ→`x-apple:`;    |
|              | MSN, AIM, Yahoo, ICQ and Jabber accounts are emitted a second     |
|              | time as legacy `itemN.X-MSN:` + `X-ABLabel:MSN`                   |
| social       | `X-SOCIALPROFILE;type=twitter;x-user=u:http://twitter.com/u`      |
| PHOTO        | `PHOTO;ENCODING=b;TYPE=JPEG:` folded at 75 with leading space;    |
|              | macOS may omit TYPE; `X-ABCROP-RECTANGLE=ABClipRect_1&x&y&w&h&…`  |
|              | on a cropped picture (no sample of the repository has one)        |
| groups       | `X-ADDRESSBOOKSERVER-KIND:group` + `X-ADDRESSBOOKSERVER-MEMBER:`  |
|              | `urn:uuid:…`                                                      |
| misc         | `X-ABShowAs:COMPANY`, `X-ABUID`, `X-ACTIVITY-ALERT`,              |
|              | `X-ALTBDAY;CALSCALE=chinese` (a 4.0 parameter in a 3.0 card),     |
|              | `UID`, `REV`, `NICKNAME`, `NOTE`, `ORG:Company;Dept`, `TITLE`     |

Apple: what the `apple` profile relies on
-----------------------------------------

The profile writes vCard 3.0 in the dialect above (plan.md, "As built: the
`apple` profile"). There is no source of Apple's importer to read, and no
Apple device has been given the file. A row says "Apple's own shape" where
the export samples hold the line as the profile writes it, case aside, and
(unverified) where the profile relies on what no sample shows. Only an
Apple device run answers the second kind, and none is planned: there is no
device at hand (decisions.md, 2026-12-22).

| The profile writes                           | Relying on                                        |
| -------------------------------------------- | ------------------------------------------------- |
| names and the words of `TYPE` in capitals:   | both being read whatever their case, where Apple  |
| `X-ABLABEL`, `X-ABSHOWAS`, `TYPE=HOME`       | writes `X-ABLabel` and `type=HOME` (unverified)   |
| `N` and `FN` on every card, both empty for a | an empty name being read as none (unverified)     |
| contact of no name                           |                                                   |
| the values of one `N` component as one text, | the rule of `android`, until a device says        |
| a space between them                         | otherwise (unverified)                            |
| `TEL;TYPE=CELL;TYPE=VOICE;TYPE=IPHONE`, the  | the words being read in any order: Apple writes   |
| kept words last                              | `IPHONE` first (unverified)                       |
| `TEL;TYPE=MAIN`, `HOME;FAX`, `PAGER`,        | Apple's own words                                 |
| `OTHER`                                      |                                                   |
| a word Apple does not write: `TEXT`,         | nothing: what Apple shows for it is not known.    |
| `VIDEO`, and what Android kept (`CAR`,       | Said of a feature, not of a kept word             |
| `ISDN`, `MSG`)                               |                                                   |
| a type and an `X-ABLabel` on one line        | nothing: which of the two Apple shows is not      |
|                                              | known, and not said                               |
| a number as held, spaces and letters         | Apple keeping what was typed, as its own exports  |
|                                              | show                                              |
| `EMAIL;TYPE=INTERNET;TYPE=HOME`              | Apple's own shape                                 |
| `itemN.EMAIL` or `itemN.URL` with            | Apple's own shape for its Other, which is a type  |
| `X-ABLabel:_$!<Other>!$_`                    | on a `TEL` and an `ADR` only                      |
| `URL;TYPE=PREF`, `URL;TYPE=HOME`, `URL` of   | Apple writing `URL;type=HOME` itself. Its home    |
| no label                                     | page is in a group labelled `_$!<HomePage>!$_`,   |
|                                              | which the import drops and the profile does not   |
|                                              | write (unverified: what a URL of no label shows   |
|                                              | as)                                               |
| `itemN.ADR` with `itemN.X-ABADR:fr`, the     | Apple's own shape                                 |
| label of the address in the same group       |                                                   |
| a post office box and an extended address in | nothing: Apple writes both empty. Said by the     |
| their components                             | export                                            |
| `BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-15`     | Apple's own shape on recent iOS. No `VALUE=date`  |
|                                              | is written (unverified that Apple needs none)     |
| the same flag on an `X-ABDATE`               | the flag being read there as on a `BDAY`          |
|                                              | (unverified)                                      |
| `itemN.X-ABDATE` labelled                    | Apple's own shape                                 |
| `_$!<Anniversary>!$_`, `_$!<Other>!$_` or a  |                                                   |
| text                                         |                                                   |
| a second birthday as an `X-ABDATE` labelled  | a custom label being shown as its text            |
| `Birthday`                                   |                                                   |
| `itemN.X-ABRELATEDNAMES` labelled            | Apple's own shape, for the twelve words of its    |
| `_$!<Mother>!$_` and the like                | list the samples show                             |
| `Relative`, `Domestic Partner` and           | a custom label being shown as its text: the words |
| `Referred By` as the text of a label         | are Google's                                      |
| several `X-ABRELATEDNAMES` of one name, for  | Apple holding them as so many relations, which is |
| a relation of several kinds, the one of a    | what its own file of one person under two labels  |
| custom label first                           | is (unverified: no sample holds one)              |
| `itemN.IMPP;X-SERVICE-TYPE=Skype:skype:user` | Apple's own shape. Not written: the second line   |
| with `X-ABLabel:Skype`                       | Apple writes for five services (`itemN.X-AIM`),   |
|                                              | which the import drops (unverified that Apple     |
|                                              | needs none)                                       |
| `IMPP;X-SERVICE-TYPE=AIM;TYPE=HOME` in no    | the samples labelling by its service a line of no |
| group                                        | type only: beside `HOME` the label may be what    |
|                                              | Apple shows for the type (unverified)             |
| an IMPP of a scheme Apple does not write for | the service being read from `X-SERVICE-TYPE` and  |
| the service: `icq:`, `qq:` from Android      | not from the scheme: Apple writes `aim:` and      |
|                                              | `x-apple:` (unverified)                           |
| `IMPP:sip:user` of no service                | nothing (unverified)                              |
| `X-SOCIALPROFILE;X-USER=u;TYPE=twitter:url`, | Apple's own shape, the word in Apple's case:      |
| and `TYPE=Customsocial` for a service Apple  | small letters for the six services the samples    |
| has no word for                              | show, as typed for any other. A user name alone   |
|                                              | as a text, for a profile of no address            |
|                                              | (unverified)                                      |
| `PHOTO;ENCODING=b;TYPE=JPEG` or `PNG`, and   | Apple's own shape; a parameter it does not know   |
| no other parameter but the                   | hides the card (above). The crop is written back  |
| `X-ABCROP-RECTANGLE` the photo kept          | as held, over the bytes it came with (unverified) |
| `X-ABLabel:_$!<School>!$_` for a label the   | the file giving back the line Apple wrote. The    |
| Card says is a word of Apple's list,         | import reads the form of any word, the tables     |
| whatever the word                            | knowing a few; no sample of the repository holds  |
|                                              | one beyond them (the samples are of iOS 8, whose  |
|                                              | list is short)                                    |
| a second `NICKNAME`, `ORG`, `TITLE`, `NOTE`  | nothing: Apple holds one of each, and which it    |
| or `PHOTO`                                   | keeps is not known. Said by the export            |
| `X-ADDRESSBOOKSERVER-KIND:group` with a      | Apple's own shape. That an import makes a group   |
| `-MEMBER` for each key                       | of it, and finds a member by a key that is the    |
|                                              | `UID` of its card, is unverified: Apple writes    |
|                                              | `urn:uuid:` before the UID a card holds bare      |
| `X-ABSHOWAS:COMPANY`, the organization as    | Apple's own shape                                 |
| `FN`                                         |                                                   |
| `CATEGORIES`, `UID`, `REV`, `PRODID`         | each being read or dropped without harm           |
|                                              | (unverified)                                      |
| no kept second `FN` or `N`                   | the rule of `android`: what Apple makes of two is |
|                                              | not known                                         |

Google Contacts
---------------

Web export "vCard for iOS Contacts" is 3.0 in the Apple dialect with
uppercase `TYPE=`: `FN` before `N`, no PRODID/UID/REV, `item1.EMAIL` +
`X-ABLabel` (Google types such as `GRAND_CENTRAL`, `BLOG`, `RELATIVE`
appear as labels; empty `X-ABLabel:` occurs), `ADR` sometimes with an 8th
component holding the formatted address, `PHOTO:https://lh3…` URL only,
`CATEGORIES:myContacts`, legacy IM `X-AIM`, `X-GTALK`, `X-SKYPE`, yearless
`BDAY:--1212`, `URL:http\://…` with an escaped colon.

Android app export (Settings → Export) is the AOSP 2.1 output above.

Other producers
---------------

| Producer                  | Format                                                              |
| ------------------------- | ------------------------------------------------------------------- |
| Outlook desktop           | 2.1, one contact per file, `LABEL;WORK;PREF;ENCODING=QUOTED-        |
|                           | PRINTABLE`, `X-MS-OL-*`, Windows-1252 (unverified)                  |
|                           | `X-WAB-GENDER:1` female, `2` male, `0` unset (unverified)           |
| Outlook.com / new Outlook | CSV only                                                            |
| Thunderbird 102+          | 4.0 (stores 4.0; reads 2.1/3.0, handles X-APPLE-OMIT-YEAR)          |
| Nextcloud (sabre)         | serves 3.0 by default; `VCardConverter` 4→3 rules worth copying     |
| DAVx5 / vcard4android     | 3.0 or 4.0; X-ABDATE/X-ABLABEL/X-ABRELATEDNAMES/X-SIP/X-PHONETIC-*, |
|                           | yearless as 1604 in 3.0                                             |
| Fossify Contacts          | 4.0 via ez-vcard, no X- properties, no relations                    |
| Samsung Contacts          | AOSP 2.1 output, groups lost                                        |

Device checklist
----------------

Run at milestone 5 and 7 with a real phone. Record results here. At the
freeze of milestone 5 (2026-12-22) the Android column is filled by two
runs on one phone (LineageOS 24, the AOSP importer), which agree with
every row of "Android: what the `android` profile relies on" that a
contact of the file covers, by the diff or with the phone in hand. The
Apple column is empty and stays so: no Apple device is at hand, and each
thing the `apple` profile relies on without a sample is a row marked
(unverified) above. A run on another Android (a vendor's Contacts app)
or on an iPhone would be recorded here as a run #3, and what it finds
changes the profile in a minor release.

From milestone 5 the phone answers by a diff: a file of made-up contacts,
one per row below, is exported through the profile, imported on the phone
and exported again by the phone, and `diffCardSets` of the two says what
the phone did not take (plan.md, M5, "Device run"). What a diff cannot see
(the type a number shows, the photo) is checked with the phone in hand.

```
pnpm repl scripts/device-run.ts write android device-run.vcf        # the checks
pnpm repl scripts/device-run.ts write android bulk.vcf 1200         # the large file
pnpm repl scripts/device-run.ts diff device-run.vcf from-phone.vcf  # what came back
```

`write apple` gives the same contacts through the `apple` profile, for an
iPhone or a Mac. No Apple device has been given it, and none is at hand:
the Apple column below stays empty. The contacts were made for the rows
AOSP answers: they hold no group, no company, no social profile and no
account of a service Apple alone has, which an Apple run would need a
contact more for each ("Apple: what the `apple` profile relies on").

The contacts are `fixtures/jscontact/device-run.json`, each named `Check`
and what to look at. Import the file into an empty account or a spare
phone: Android has no de-duplication, and the export of the phone is then
those contacts alone. To look at with the phone in hand, on top of the
diff: whether the types AOSP exports without a word of their own come out
as expected (`TEL;TYPE=MAIN` as a custom label), the custom labels with a
space or an accent, the square of two colours of `Check Photo`, the
department of `Check Organisation`, the second birthday of `Check
Dates`, and the two contacts about a name: whether `Check Second-Given
Two Givens` shows its two given names with a space between them, and how
the phone writes back the commas of `Check Comma, In Field Jr., M.D.`
(as one value of a component, or as two).

| Check                                            | Android    | Apple |
| ------------------------------------------------ | ---------- | ----- |
| File imports without error                       | ok         |       |
| Name, prefix/suffix, phonetic                    | ok         |       |
| Two values in one name component                 | ok, note 1 |       |
| A comma typed in a name field                    | ok         |       |
| Every phone with the right type and primary flag | ok, note 2 |       |
| Custom phone/email labels                        | ok, note 3 |       |
| Emails, addresses with type and country          | ok         |       |
| Organisation, department, title                  | ok, note 4 |       |
| Nicknames (incl. maiden/short/initials)          | ok         |       |
| Birthday (with and without year), anniversary    | ok, note 5 |       |
| Relations with correct kind                      | ok         |       |
| IM accounts                                      | ok, note 6 |       |
| Photo                                            | ok, note 7 |       |
| Notes, websites                                  | ok         |       |
| Non-ASCII text (accents, CJK, emoji)             | ok         |       |
| A number of type Main                            | ok, run 2  |       |
| An extended address                              | ok, run 2  |       |
| A contact of no name                             | ok, run 2  |       |
| 1000+ contacts file                              | ok         |       |

### Device run #1: Android, 2026-12-19

Pixel 7a, LineageOS 24. Three files through `android`, each imported
alone and exported again by the phone: the 15 checks, 1200 plain
contacts, and the real export of 140 contacts. The 1200 came back the
same. The real export came back the same but for its 17 photos, written
again by the phone (note 7). Of the checks 7 came back the same, and the
8 others differ by the notes below. Seen on the phone: the types of the
phones, the custom labels, the non-ASCII contact, the organisation, the
dates, the two given names and the photo. The other rows are "ok" by
the diff alone.

Everything the profile wrote reached the phone. What differs is what
the phone writes of it:

1. Two given names written `Check,Second-Given` show as that text, and
   come back as one value. A comma typed in a field comes back in it.
2. `WORK;CELL` shows as Work and `WORK;PAGER` as Pager: the order of the
   words says nothing ("Android: import"). A number of no type shows as
   Other and comes back as `VOICE`. `TYPE=MAIN` shows as the custom
   label "MAIN" and comes back as `X-MAIN`.
3. A label with a space, an accent or an emoji ("Chalet d'été", "Two
   words", "Summer house", "Büro 📞") shows on the phone, and the phone
   leaves it out of its export: a backup made by the phone loses it.
4. The company and the department show in their own fields, and come
   back as `ORG:Example, Inc.\;Research`: the import reads one name,
   "Example, Inc.;Research".
5. Both birthdays show. The phone writes one, the `contact_event` row
   and not the `BDAY`: AOSP inserts the rows before the `BDAY`.
6. An account of no type comes back as `HOME`. `X-QQ` does not reach
   the phone, as the export says.
7. A photo comes back as a JPEG of 96 by 96, other bytes than were
   sent: the provider compresses again every photo it is given
   (`PhotoProcessor`), a JPEG of that size too.
8. The address written `ADR;TYPE=X-OTHER` shows as the type Other of
   the phone ("Autre"), not as a label "OTHER" (seen after the run).

Changed by the run (checkpoint 3.5 of M5, decisions.md of 2026-12-19),
so that a second run would differ from the notes: the two given names
of note 1 are written with a space; the export says which type of
note 2 is not shown; the import reads the `ORG` of note 4 as a company
and a department; the first birth of note 5 is the row, which the
phone writes back. Notes 3, 6 and 7 are the phone's own, and stand.

### Device run #2: Android, 2026-12-20

The same phone, with the file as checkpoint 3.5 left it, 18 contacts:
what run #1 changed, and the rows no contact of it covered. Everything
showed as expected, each point below seen on the phone, and the diff
holds nothing run #1 did not explain:

- The two given names read `Check Second-Given`, and come back as that
  one value.
- The company and the department come back as `ORG:Example,
  Inc.\;Research` again, and are read as the two they are.
- `TYPE=OTHER` shows as Other, and comes back as `VOICE`. `HOME;CELL`
  shows as Mobile and an email of `HOME;WORK` as Home: the order of
  the hash, said before a device had shown either.
- A number of `TYPE=PREF` alone shows as Main, and comes back as
  `TEL;PREF`.
- The address of `ADR;TYPE=X-OTHER` shows as Other.
- An extended address shows on the line of the street, after it, and
  comes back in the street: `5 rue du Test Appartement 4`. The export
  says so.
- The contact of no name shows by its number in the list, and has no
  name when edited. The phone writes it with no `N` and no `FN`.
- Both birthdays show, the one of 1985 first and the one of 1986 after
  the other dates: the rows, then the `BDAY`. The phone writes back
  the one of 1985, the first of the Card.

The export the phone made of this file comes back through `android`
with nothing said and nothing changed.
