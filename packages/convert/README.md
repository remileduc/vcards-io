@vcards-io/convert
==================

vCard <-> JSContact conversion (RFC 9555) with Android, Apple and RFC export profiles

Status: milestone 4, checkpoint 3 of 4 (the hard handlers).
`importVCards` and `vcardToJSContact` convert the properties of RFC 9555
(UID, FN, N, ORG, TITLE, EMAIL, TEL, ADR with GEO and TZ, the dates and
their places, URL, PHOTO, NOTE, RELATED and the like) and keep the others
in `vCardProps`. Of an ALTID set the base is read, with its PHONETIC, and
the other languages are kept as they are: no `localizations` is made. The
custom labels of the phones (`X-ABLabel`, `TYPE=X-...`) and `X-ABDATE`
come next. See `docs/plan.md` at the repository root.
