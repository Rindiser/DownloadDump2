You are an experienced Node.js data-engineering developer. Help me design and implement a maintainable command-line pipeline for downloading, processing, merging, validating, and exporting natural-history collection data.

## General requirements

- Runtime: Node.js, using modern JavaScript (ES modules) unless there is a strong reason to use TypeScript.
- Use as few third-party dependencies as practical. Prefer Node.js built-in modules such as `fs`, `path`, `stream`, `zlib`, `https`, and `crypto`.
- Prioritise:
  1. Correctness and data integrity
  2. Readability and maintainability
  3. Memory efficiency for large Darwin Core datasets
  4. Clear logging and actionable error messages
- Do not load entire large TSV/CSV files into memory when streaming processing is possible.
- Use UTF-8 throughout.
- Output files must use tab-separated values (TSV), with proper escaping/quoting where needed.
- Do not silently discard records or fields. Log counts of processed, matched, unmatched, skipped, and invalid records.
- Keep configuration separate from code where possible.
- Ask clarifying questions before making assumptions about identifiers, matching rules, IPT URLs, or the required statistics.

## Project context

The application prepares Darwin Core Archive data for the Norwegian museums’ collection portal:

https://samlingsportal.nhm.uio.no/museum/nhm

It must download Darwin Core data dumps from GBIF IPT installations for museums in:

- Oslo
- Tromsø
- Bergen
- Agder

The downloaded resources may be Darwin Core Archives, typically ZIP files containing files such as:

- `meta.xml`
- `occurrence.txt`
- `eml.xml`
- possibly extensions such as multimedia or identification files

The program must inspect `meta.xml` rather than assume a fixed delimiter, field ordering, encoding, or filename wherever practical.

## Main workflow

Implement the workflow as separate, testable stages:

1. Download source Darwin Core Archives from configured GBIF IPT resource URLs.
2. Cache downloads locally and avoid downloading again if the source has not changed, when possible.
3. Safely extract or stream-read Darwin Core Archive contents.
4. Parse occurrence data according to Darwin Core metadata.
5. For Oslo Natural History Museum data only:
   - Merge/stitch records from two source databases: `MUSIT` and `COREMA`.
   - MUSIT is authoritative whenever values conflict.
   - Some records occur only in MUSIT.
   - Some records occur only in COREMA.
   - The final output must include records from both sources according to the defined merge rules.
6. Export final museum data as UTF-8 TSV.
7. Generate collection-level key statistics as JSON.
8. Write an audit/report file describing processing results, warnings, record counts, match counts, and unmatched records.

## Oslo MUSIT + COREMA merge requirements

The stitching/merge logic applies only to Natural History Museum Oslo data.

The purpose is to identify records representing the same physical collection object in both MUSIT and COREMA, then append COREMA-specific information to the corresponding MUSIT record.

### Source precedence

- MUSIT is the authoritative source.
- If the same field exists in both MUSIT and COREMA and the values differ:
  - Keep the MUSIT value in the standard Darwin Core field.
  - Preserve the COREMA value in the dedicated `corema...` output field where such a field exists.
- COREMA-only records must still be included in the final output.
- MUSIT-only records must still be included in the final output.
- Never overwrite a non-empty MUSIT value with a COREMA value.
- Clearly distinguish:
  - exact matches,
  - probable/fuzzy matches,
  - unmatched MUSIT records,
  - unmatched COREMA records,
  - ambiguous matches requiring review.

### Matching design

see `prompts/matchCoremaMusit.md`

## Required final TSV schema

The final exported UTF-8, tab-separated file must contain these columns in exactly this order:

```text
basisOfRecord
catalogNumber
scientificName
institutionCode
collectionCode
scientificNameAuthorship
kingdom
phylum
class
order
family
genus
specificEpithet
infraspecificEpithet
identifiedBy
identificationQualifier
dateIdentified
typeStatus
recordNumber
fieldNumber
recordedBy
eventDate
continent
country
stateProvince
county
locality
decimalLongitude
decimalLatitude
coordinateUncertaintyInMeters
verbatimElevation
verbatimDepth
habitat
associatedMedia
CreativeCommonsLicense
ArtObsID
relatedResourceID
coreid
musitModified
itemID
organismID
RelCatNo
RelCleanCatNo
rightsHolder
coremaBasisOfRecord
informationWithheld
preparations
materialSampleType
coremaModified
preservationType
preparationType
preparationMaterials
preparedBy
preparationDate
geneticAccessionNumber
BOLDProcessID
concentration
concentrationUnit
coremaRecordNumber
coremaRecordedBy
coremaEventDate
coremaCountry
coremaProvince
coremaCounty
coremaLocality
coremaElevation
coremaLat
coremaLong
coremaIdentificationQualifier
coremaTypeStatus
coremaIdentifiedBy
coremaDateIdentified
coremaScientificName
coremaGenus
coremaSpecificEpithet
