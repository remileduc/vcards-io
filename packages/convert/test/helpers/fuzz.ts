import * as fc from "fast-check";

const WORD = fc.string({ unit: "grapheme", maxLength: 12 }).filter((s) => !/[\r\n]/.test(s));
// What a random word never is: a kind, a place, a zone, a language, a resource, a number.
const VALUE = fc.oneof(
	{ weight: 2, arbitrary: WORD },
	{
		weight: 1,
		arbitrary: fc.constantFrom(
			"group",
			"geo:46.2,6.1",
			"Europe/Paris",
			"+0100",
			"fr-CA",
			"https://example.com/a",
			"data:image/png;base64,AAAA",
			"+15550100",
		),
	},
);
const GROUP = fc.constantFrom("", "", "item1.", "item1.", "item2.", "a.");
const DATE = fc.constantFrom(
	"1990-01-01",
	"19900101",
	"--0412",
	"1990",
	"19900101T120000Z",
	"19900101T000000+0100",
	"T1200",
	"soon",
	"",
);
const NUMBER = fc.integer({ min: -1, max: 15 }).map(String);
const LABEL = fc.constantFrom(
	"Boat",
	"_$!<Other>!$_",
	"_$!<Anniversary>!$_",
	"_$!<Home>!$_",
	"_$!<School>!$_",
	"_$!<>!$_",
	"__proto__",
	"",
);
const PARAM = fc.constantFrom(
	"",
	"",
	";TYPE=home",
	";TYPE=WORK,x-boat,X-ship",
	";TYPE=x-skype,x-custom,x-mother,friend",
	";TYPE=X-",
	";TYPE=X-OTHER,x-boat",
	";TYPE=cell,voice,fax",
	";TYPE=pager,text;PREF=2",
	";PREF=1",
	";PREF=0;TYPE=pref",
	";ALTID=1",
	";ALTID=1;LANGUAGE=fr",
	';ALTID=1;PHONETIC=ipa;SCRIPT="Latn"',
	";X-KIND=maiden",
	';X-KIND="custom:Pet"',
	";X-KIND=custom;TYPE=x-a",
	";DERIVED=true",
	";GROUP=g;__PROTO__=1",
	";VALUE=uri",
	";VALUE=text",
	";CALSCALE=gregorian",
	';LABEL=a;GEO="geo:1,2";TZ=Europe/Paris;CC=fr',
	";MEDIATYPE=image/png",
	";SORT-AS=a,b",
	";X-APPLE-OMIT-YEAR=1604",
	";INDEX=1;LEVEL=expert",
	";AUTHOR-NAME=a;CREATED=20200101T000000Z",
);
const TEXT_PROPERTY = fc.constantFrom(
	"FN",
	"NICKNAME",
	"EMAIL",
	"TEL",
	"IMPP",
	"URL",
	"PHOTO",
	"LOGO",
	"SOUND",
	"KEY",
	"SOURCE",
	"ORG-DIRECTORY",
	"CALURI",
	"FBURL",
	"NOTE",
	"CATEGORIES",
	"TITLE",
	"ROLE",
	"RELATED",
	"MEMBER",
	"KIND",
	"UID",
	"PRODID",
	"LANGUAGE",
	"LANG",
	"GEO",
	"TZ",
	"BIRTHPLACE",
	"GRAMGENDER",
	"PRONOUNS",
	"EXPERTISE",
	"SOCIALPROFILE",
	"CALADRURI",
	"X-FOO",
	"X-ABRELATEDNAMES",
	"X-SKYPE-PSTNNUMBER",
	"X-AIM",
	"BEGIN",
	"END",
);
const DATE_PROPERTY = fc.constantFrom(
	"BDAY",
	"ANNIVERSARY",
	"DEATHDATE",
	"X-ABDATE",
	"REV",
	"CREATED",
);
const STRUCTURED = fc.constantFrom("N", "ADR", "ORG", "GENDER");
const ANDROID = fc.constantFrom("nickname", "contact_event", "relation", "website");

// What only lines that agree make, and random ones all but never do.
const TOGETHER = fc.constantFrom(
	"N;ALTID=1:Doe;John;;;\r\nN;ALTID=1;PHONETIC=ipa:d\u0259\u028a;d\u0292\u0252n;;;",
	'ADR;ALTID=1:;;1 street;Town;;;\r\nADR;ALTID=1;PHONETIC=script;SCRIPT="Latn":;;wan;taun;;;',
	"KIND:group\r\nMEMBER:urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af",
	"item2.ORG:ACME;Boats\r\nitem2.TITLE:Captain",
	"BDAY:19900101\r\nBIRTHPLACE:Town",
);

/** Lines shaped like what the handlers and the group pass read, random where one could trip. */
const SHAPED = fc
	.oneof(
		{ weight: 6, arbitrary: fc.tuple(GROUP, TEXT_PROPERTY, PARAM, VALUE) },
		{ weight: 3, arbitrary: fc.tuple(GROUP, DATE_PROPERTY, PARAM, DATE) },
		{ weight: 3, arbitrary: fc.tuple(GROUP, fc.constant("X-ABLabel"), PARAM, LABEL) },
		{
			weight: 2,
			arbitrary: fc.tuple(
				GROUP,
				STRUCTURED,
				PARAM,
				fc.array(WORD, { maxLength: 9 }).map((parts) => parts.join(";")),
			),
		},
		{
			weight: 3,
			arbitrary: fc.tuple(
				GROUP,
				fc.constant("X-ANDROID-CUSTOM"),
				fc.constant(""),
				fc
					.tuple(ANDROID, fc.oneof(WORD, DATE), NUMBER, WORD)
					.map(([mime, ...data]) => `vnd.android.cursor.item/${mime};${data.join(";")}`),
			),
		},
	)
	.map(([group, name, params, value]) => `${group}${name}${params}:${value}`);
const LINE = fc.oneof({ weight: 16, arbitrary: SHAPED }, { weight: 1, arbitrary: TOGETHER });

/** The lines of one card of any version, made of the shapes the handlers and the group pass read. */
export const CARD = fc
	.tuple(fc.constantFrom("2.1", "3.0", "4.0"), fc.array(LINE, { maxLength: 14 }))
	.map(([version, lines]) => ["BEGIN:VCARD", `VERSION:${version}`, ...lines, "END:VCARD", ""]);
