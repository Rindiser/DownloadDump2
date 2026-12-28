# Task: Write a function that matches COREMA records to MUSIT records

## Context
This repository (DownloadDump) is a Node.js (CommonJS) pipeline that loads museum
collection dumps into SQLite and joins MUSIT records (the collection database) with
COREMA records (Darwin Core Archive: `simpledwc` plus extension tables linked by `coreid`).
Read `AGENTS.md` before starting.

Current matching (in `src/sqliteCode_functions.js`, `runMusitCoremaStitch` and
`createViewMusitRel`):
- COREMA's `resourcerelationship.relatedResourceID` holds a link to the MUSIT object, formatted
  `urn:catalog:<prefix>:<catalogNumber>`, where `<prefix>` is e.g. `O:V`
  (institution:collection).
- The code deletes links whose prefix doesn't match the collection's `urn` (from the
  `fileList*` modules), keeps the rest of the string as `cleanCatalogNumberRecRel`, and
  joins it to MUSIT `catalogNumber`.
- Fungi and lichens are special: MUSIT fungus and lichen dumps are combined, and the join key
  keeps the prefix (`'O:' || collectionCode || ':' || catalogNumber`, prefixes `O:F` / `O:L`).
- The joined row then gets COREMA fields through `resourcerelationship.coreid = simpledwc.occurrenceID`.

Known problems with the current approach:
- Links with a mismatched prefix are silently deleted, so they never show up as unmatched.
- Matching relies on SQLite converting text to numbers. Catalogue numbers with suffixes
  (e.g. `12345/2`) or leading zeros may not match.
- `removeCoremaDuplicates` merges only two duplicates and assumes they sit next to each other.
- Catalogue-number range filters compare text, not numbers (line ~677).

## Goal
Write a new, standalone function `matchCoremaToMusit` in a new file
`src/utils/match/matchCoremaMusit.js` that matches COREMA records to MUSIT records and
reports the result clearly. Do not change the existing pipeline; this function is not wired
into `sqliteCode_functions.js`.

## Inputs
- `musitRows`: array of objects with at least `catalogNumber`, `collectionCode`,
  `institutionCode`.
- `relationRows`: array of objects from `resourcerelationship` with `coreid` and
  `relatedResourceID`.
- `options`: `{ prefix: 'O:V' }` for a normal collection, or `{ prefixes: ['O:F','O:L'] }`
  for fungi/lichens.

Keep the core matching logic as a pure function (plain arrays in, plain objects out), with no
database or file access.

## Matching rules
1. Parse `relatedResourceID` with a strict pattern: `urn:catalog:<inst>:<coll>:<catNo>`.
   Do not rely on fixed character positions.
2. Normalise catalogue numbers the same way on both sides (MUSIT and COREMA):
   - trim whitespace
   - remove any suffix starting with `/`: `12345/2` becomes `12345`
   - strip leading zeros: `000123` becomes `123` (but an all-zero number stays `0`)
   - if the base number is not purely digits after this, keep it as trimmed text and still
     match by exact string
3. Compare as strings after normalisation. Never depend on SQLite type affinity.
4. Match on the full key `inst:coll:normalisedCatNo`, so the same number in different
   collections cannot match. For fungi/lichens, build the MUSIT key as
   `O:<collectionCode>:<normalisedCatNo>`.
5. Handle cardinality explicitly:
   - one COREMA record to one MUSIT record: match
   - several COREMA records to one MUSIT record: allowed (items, accessions, or several
     suffixes such as `12345/1` and `12345/2`); return all of them on that MUSIT record
   - one COREMA record to several MUSIT records (e.g. MUSIT `12345` and `012345` both
     normalise to `12345`): ambiguous; report it, don't pick one
6. No fallback matching. Match on the catalogue number only; do not try to match on
   collector, date, locality or name.

## Output
Return an object:
```js
{
  matches:         [{ musitKey, musitCatalogNumber, coreids: [...], relatedResourceIDs: [...] }],
  unmatchedMusit:  [{ musitKey, musitCatalogNumber }],
  unmatchedCorema: [{ coreid, relatedResourceID, reason }], // reason: 'no_musit_record' | 'wrong_prefix' | 'unparseable'
  ambiguous:       [{ coreid, relatedResourceID, musitKeys: [...] }],
  stats:           { musit, corema, matched, unmatchedMusit, unmatchedCorema, ambiguous }
}
```
- Keep the original, unnormalised values in the output alongside the normalised keys.
- Report rows with a mismatched prefix; don't delete them.

## Constraints
- CommonJS (`require` / `module.exports`), plain async/await, matching the existing code style.
  Comments may be in Norwegian or English, consistent with nearby code.
- Do not change `src/sqliteCode_functions.js` or any existing behaviour.
- Do not `require` `src/fetchApp.js` or `src/sqliteCode_functions.js`: loading them starts
  downloads or database processing.
- Do not run `npm run main` or any download code.
- Do not put real collection records in code, tests, logs or commits; they may contain
  personal names. Use made-up sample data only.
- No new dependencies.

## Verification
- Add `src/utils/match/matchCoremaMusit.test.js`, which runs the function with made-up data
  and checks the results with Node's built-in `assert`. Cover:
  - normal one-to-one match
  - several COREMA records to one MUSIT record
  - suffix: COREMA `12345/2` matches MUSIT `12345`; `12345/1` and `12345/2` both go to the
    same MUSIT record
  - leading zeros: `000123` matches `123`; `0` / `000` handled
  - ambiguous: two MUSIT records normalising to the same key
  - wrong prefix, unparseable `relatedResourceID`
  - fungi/lichens with prefixes `O:F` and `O:L`
  - same catalogue number in two different collections does not cross-match
  - numbers that sort differently as text and as numbers (e.g. `60000` vs `250001`)
- Run `node --check` on both files and run the test script with `node`.

## When done
Summarise what you built and any edge cases you're unsure about. List open questions instead
of guessing.
