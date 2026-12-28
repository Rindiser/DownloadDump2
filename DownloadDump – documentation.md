
Forklaring på hva funksjonene gjør  

/src

  

### downloadAndProcessDumps.js

-main file

- calls fetchApp.getFilesAllMuseum()

- calls utils/match/runStitch.run(): stitches MUSIT and COREMA for vascular plants, entomology, fungi and lichens, and writes the COREMA-only collections (birds, mammals, fish, herptiles, fishscales, invertebrates, lophophorates, DNA_other)

- copies the stitched files to the portal (`<portal>/data/nhm`) only if they pass validation

  

  

### fetchApp.js

  

function getFilesAllMuseum()

- Calls download(file) for all museums
    

  

Function download(fileList, callback)

- Main function
    
- Downloads files and uzip
    

  

### utils/match (MUSIT-COREMA stitch)

Replaces the old sqlite stitch (no database is used any more). Run on its own with `npm run stitch`, test with `npm test`.

- matchCoremaMusit.js: matchCoremaToMusit(), a pure function. A COREMA record is linked to a MUSIT record through relatedResourceID (urn:catalog:O:V:12345, 12345/2 is the same record). No fuzzy matching. Ambiguous COREMA records are skipped and reported, never guessed. splitByPrefix() splits the result per MUSIT collection (fungi and lichens share one COREMA database).
- stitch.js: pure functions that build one output row. MUSIT values are never overwritten, COREMA values go in the corema... columns. All COREMA items on one MUSIT record are listed in the row, joined with " | ", with one position per item in every per-item column.
- tsv.js: streaming TSV reader and writer.
- validateOutput.js: checks every stitched file (75 or 46 fields in every row, per-item columns aligned). The files are copied to the portal only if all pass.
- runStitch.js: runs it for all collections. The COREMA-only collections get one row per organism (organismID, an item without organismID gets a row of its own), with every item in the row and no MUSIT columns. COREMA is read from ../coremaDumper_forPortal/<akronym> (unzipped by fetchApp) if that folder exists, otherwise from ../../coremaDumper/<akronym>/<akronym>. Writes to output/nhm (staging), reports/corema_errors_<collection>.tsv (COREMA records to fix in COREMA, with what is wrong) and output/nhm/stitch_report.json (counts).
- matchReports.js: builds the error and problem reports.

Every MUSIT row is written once, in dump order. The MUSIT dumps in ../musitDumps must be up to date: fetchApp.js only downloads COREMA by default (the MUSIT download is commented out in getFilesAllMuseum()).
