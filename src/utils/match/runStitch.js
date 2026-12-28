// Stitches MUSIT and COREMA for vascular plants, entomology and fungi/lichens with matchCoremaToMusit,
// and writes one file for each collection that only exists in COREMA (birds, fish and so on).
// run with: node --max-old-space-size=8096 src/utils/match/runStitch.js
// optional env: COLLECTIONS=vascular,entomology,fungi_lichens,birds,...  OUT_DIR  REPORT_DIR  MUSIT_DUMPS  COREMA_DUMPS  PUBLISH_DIR (copy the files here when they are valid)
// Reads:  <MUSIT_DUMPS>/<zip>/<zip>.txt and <COREMA_DUMPS>/<akronym>/<akronym>/*.txt  (never changed)
// Writes: <OUT_DIR>/<collection files>.txt, <OUT_DIR>/stitch_report.json
//         reports/corema_errors_<collection>.tsv (COREMA records to fix) and reports/<collection>_problems.tsv
const fs = require('fs')
const path = require('path')
const { matchCoremaToMusit, splitByPrefix, normaliseCatalogNumber } = require('./matchCoremaMusit')
const { readRows, loadRows, createTsvWriter } = require('./tsv')
const { MUSIT_FILE_COLUMNS, DNA_FILE_COLUMNS, COREMA_ONLY_COLUMNS, buildItem, buildMusitFileRow, buildDnaFileRow, buildCoremaOnlyRow } = require('./stitch')
const { problemRows, errorRows, problemColumns, errorColumns } = require('./matchReports')
const { validateFile } = require('./validateOutput')

const projectRoot = path.join(__dirname, '../../../')
const musitDumps = process.env.MUSIT_DUMPS || path.join(projectRoot, '../musitDumps')
// fetchApp unzips the COREMA dumps into coremaDumper_forPortal/<akronym>/, that is the freshest copy when it exists.
// Otherwise the dumps from the COREMA download process are used: coremaDumper/<akronym>/<akronym>/
const forPortalDumps = path.join(projectRoot, '../coremaDumper_forPortal')
const coremaDumps = process.env.COREMA_DUMPS || (fs.existsSync(forPortalDumps) ? forPortalDumps : path.join(projectRoot, '../../coremaDumper'))
const coremaDirFor = akronym => {
    const nested = path.join(coremaDumps, akronym, akronym)
    return fs.existsSync(path.join(nested, 'simpledwc.txt')) ? nested : path.join(coremaDumps, akronym)
}
const outDir = process.env.OUT_DIR || path.join(projectRoot, 'output/nhm')
const reportDir = process.env.REPORT_DIR || path.join(projectRoot, 'reports')

// COREMA keeps fungi and lichens in one database, MUSIT has one file for each: every file gets only its own prefix
const collections = [
    { name: 'vascular', akronym: 'O-DP', prefixes: ['O:V'], dnaFile: 'dna_vascular_stitched.txt',
        musit: [{ file: 'vascular_o', prefix: 'O:V', out: 'vascular_stitched.txt' }] },
    { name: 'entomology', akronym: 'NHMO-DAR', prefixes: ['NHMO:ENT'], dnaFile: 'dna_entomology_stitched.txt',
        musit: [{ file: 'entomology_nhmo', prefix: 'NHMO:ENT', out: 'entomology_stitched.txt' }] },
    { name: 'fungi_lichens', akronym: 'O-DFL', prefixes: ['O:F', 'O:L'], dnaFile: 'dna_fungi_lichens_stitched.txt',
        musit: [
            { file: 'fungus_o', prefix: 'O:F', out: 'sopp_stitched.txt' },
            { file: 'lichens_o', prefix: 'O:L', out: 'lav_stitched.txt' }
        ] }
]

// collections that only exist in COREMA: one file each, no MUSIT matching
const coremaOnlyCollections = [
    { name: 'DNA_other', akronym: 'NHMO-DOT', out: 'dna_other_stitched.txt' },
    { name: 'invertebrates', akronym: 'NHMO-IN', out: 'invertebrates_stitched.txt' },
    { name: 'birds', akronym: 'NHMO-BI', out: 'birds_stitched.txt' },
    { name: 'mammals', akronym: 'NHMO-DMA', out: 'mammals_stitched.txt' },
    { name: 'fish', akronym: 'NHMO-FI', out: 'fish_stitched.txt' },
    { name: 'herptiles', akronym: 'NHMO-AR', out: 'herptiles_stitched.txt' },
    { name: 'fishscales', akronym: 'NHMO-DFH', out: 'fishscales_stitched.txt' },
    { name: 'lophophorates', akronym: 'NHMO-LO', out: 'lophophorates_stitched.txt' }
]

const groupBy = (rows, field) => {
    const map = new Map()
    for (const row of rows) {
        if (!map.has(row[field])) map.set(row[field], [])
        map.get(row[field]).push(row)
    }
    return map
}

let validationFailed = false
function reportValidation(name, validation) {
    if (validation.ok) {
        console.log(`  ${name}: validation ok (${validation.rows} rows, ${validation.items} items${validation.repeatedMusitRecords ? `, ${validation.repeatedMusitRecords} MUSIT records repeated in the dump` : ''})`)
    } else {
        validationFailed = true
        console.log(`  ${name}: VALIDATION FAILED ${JSON.stringify(validation.problems)} first lines ${JSON.stringify(validation.exampleLineNumbers)}`)
    }
}

async function writeTsvFile(file, columns, rows) {
    const writer = createTsvWriter(file, columns)
    for (const row of rows) await writer.write(row)
    return writer.close()
}

// The unzip folder can hold files left over from an older version of the dump. meta.xml lists the files that belong
// to the current dump: a table that meta.xml does not list is ignored. Without meta.xml every existing file is used.
function coremaTableFile(coremaDir, name) {
    const file = path.join(coremaDir, `${name}.txt`)
    if (!fs.existsSync(file)) return null
    const metaFile = path.join(coremaDir, 'meta.xml')
    if (!fs.existsSync(metaFile)) return file
    const listed = [...fs.readFileSync(metaFile, 'utf8').matchAll(/<location>([^<]*)<\/location>/g)].map(m => m[1].trim())
    return listed.includes(`${name}.txt`) ? file : null
}

// reads simpledwc and the extension tables of one COREMA database; a table that does not exist in the dump counts as empty
async function loadCoremaItems(coremaDir, akronym) {
    const itemRows = []
    const simple = await readRows(path.join(coremaDir, 'simpledwc.txt'), row => itemRows.push(row))
    const extensions = {}
    for (const name of ['preservation', 'preparation', 'amplification', 'materialsample']) {
        const file = coremaTableFile(coremaDir, name)
        const rows = []
        if (file) await readRows(file, row => rows.push(row))
        else console.log(`  note: ${name}.txt is not part of the ${akronym} dump, no ${name} data`)
        extensions[name] = groupBy(rows, 'coreid')
    }
    const itemsById = new Map()
    for (const row of itemRows) {
        itemsById.set(row.occurrenceID, buildItem(row, {
            preservation: extensions.preservation.get(row.occurrenceID),
            preparation: extensions.preparation.get(row.occurrenceID),
            amplification: extensions.amplification.get(row.occurrenceID),
            materialsample: extensions.materialsample.get(row.occurrenceID)
        }))
    }
    return { itemRows, itemsById, simple }
}

async function stitchCollection(collection) {
    const log = { collection: collection.name }
    const note = (key, value) => { log[key] = value; console.log(`  ${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`) }
    console.log(`== ${collection.name}`)

    // --- load: MUSIT keys, COREMA tables ---
    let musitRows = []
    let malformed = 0
    for (const source of collection.musit) {
        const loaded = await loadRows(path.join(musitDumps, source.file, `${source.file}.txt`), ['catalogNumber', 'collectionCode', 'institutionCode'])
        musitRows = musitRows.concat(loaded.rows)
        malformed += loaded.malformed
    }
    const coremaDir = coremaDirFor(collection.akronym)
    const relation = await loadRows(path.join(coremaDir, 'resourcerelationship.txt'), ['coreid', 'relatedResourceID'])
    const options = collection.prefixes.length === 1 ? { prefix: collection.prefixes[0] } : { prefixes: collection.prefixes }
    const result = matchCoremaToMusit(musitRows, relation.rows, options)
    musitRows = null
    note('matchStats', result.stats)

    // --- COREMA items ---
    const { itemRows, itemsById, simple } = await loadCoremaItems(coremaDir, collection.akronym)
    note('coremaItems', itemsById.size)
    if (simple.joined) note('coremaSimpledwcRecordsWithLineBreakJoined', simple.joined)
    if (simple.malformed) note('coremaSimpledwcIncompleteRecordsSkipped', simple.malformed)
    if (malformed) note('musitMalformedLinesSkipped', malformed)
    if (relation.malformed) note('coremaRelationshipMalformedLinesSkipped', relation.malformed)

    // --- MUSIT-based files, one per MUSIT dump ---
    const parts = splitByPrefix(result, collection.prefixes)
    const musitByCoreid = new Map()
    log.files = {}
    for (const source of collection.musit) {
        const part = parts[source.prefix]
        const matchByKey = new Map(part.matches.map(match => [match.musitKey, match]))
        const writer = createTsvWriter(path.join(outDir, source.out), MUSIT_FILE_COLUMNS)
        let written = 0
        let withCorema = 0
        let missingItems = 0
        let itemsAttached = 0
        const read = await readRows(path.join(musitDumps, source.file, `${source.file}.txt`), async record => {
            const normalised = normaliseCatalogNumber(record.catalogNumber)
            const key = normalised === null ? null : `${record.institutionCode}:${record.collectionCode}:${normalised}`
            const match = key === null ? undefined : matchByKey.get(key)
            const built = buildMusitFileRow(record, match, itemsById)
            missingItems += built.missingItems
            if (match) {
                withCorema++
                itemsAttached += match.coreids.length - built.missingItems
                for (const coreid of match.coreids) {
                    musitByCoreid.set(coreid, {
                        musitCollectionCode: record.collectionCode,
                        musitCatalogNumber: record.catalogNumber,
                        musitBasisOfRecord: record.basisOfRecord,
                        musitModified: record.modified
                    })
                }
            }
            await writer.write(built.row)
            written++
        })
        const closed = await writer.close()
        log.files[source.out] = { musitRowsRead: read.rows, musitLinesSkippedMalformed: read.malformed, musitRowsWritten: written, withCorema, coremaItemsAttached: itemsAttached, matchedItemsNotInCorema: missingItems, valuesWithTabOrNewlineChanged: closed.changedValues }
        console.log(`  ${source.out}: ${JSON.stringify(log.files[source.out])}`)
        log.files[source.out].validation = await validateFile(path.join(outDir, source.out), 'musit')
        reportValidation(source.out, log.files[source.out].validation)
    }

    // --- COREMA-based file: one row per organism ---
    const linksByCoreid = new Map()
    for (const row of relation.rows) {
        if (!linksByCoreid.has(row.coreid)) linksByCoreid.set(row.coreid, [])
        linksByCoreid.get(row.coreid).push(row.relatedResourceID)
    }
    const organisms = new Map()
    for (const item of itemsById.values()) {
        const id = item.organismID || `item:${item.itemID}`
        if (!organisms.has(id)) organisms.set(id, [])
        organisms.get(id).push(item)
    }
    const dnaWriter = createTsvWriter(path.join(outDir, collection.dnaFile), DNA_FILE_COLUMNS)
    let organismsWithMusit = 0
    for (const items of organisms.values()) {
        const built = buildDnaFileRow(items, musitByCoreid, linksByCoreid, collection.prefixes)
        if (built.matchedMusitRecords) organismsWithMusit++
        await dnaWriter.write(built.row)
    }
    const dnaClosed = await dnaWriter.close()
    log.files[collection.dnaFile] = { organisms: dnaClosed.rows, organismsWithMusit, valuesWithTabOrNewlineChanged: dnaClosed.changedValues }
    console.log(`  ${collection.dnaFile}: ${JSON.stringify(log.files[collection.dnaFile])}`)
    log.files[collection.dnaFile].validation = await validateFile(path.join(outDir, collection.dnaFile), 'dna')
    reportValidation(collection.dnaFile, log.files[collection.dnaFile].validation)

    // --- errors to fix ---
    const problems = problemRows(result)
    const catalogNumberById = new Map(itemRows.map(row => [row.occurrenceID, row.catalogNumber]))
    problems.forEach(problem => { problem.coremaCatalogNumber = catalogNumberById.get(problem.coreid) })
    problems.sort((a, b) => a.problem.localeCompare(b.problem))
    const errors = errorRows(problems).sort((a, b) => String(a.coremaCatalogNumber).localeCompare(String(b.coremaCatalogNumber), 'en', { numeric: true }))
    await writeTsvFile(path.join(reportDir, `${collection.name}_problems.tsv`), problemColumns, problems)
    await writeTsvFile(path.join(reportDir, `corema_errors_${collection.name}.tsv`), errorColumns, errors)
    const perError = {}
    errors.forEach(error => { perError[error.error] = (perError[error.error] || 0) + 1 })
    note('coremaErrors', perError)
    note('nonMusitLinks', result.stats.nonMusitLinks)
    return log
}

async function stitchCoremaOnly(collection) {
    const log = { collection: collection.name }
    const note = (key, value) => { log[key] = value; console.log(`  ${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`) }
    console.log(`== ${collection.name} (only in COREMA)`)
    const coremaDir = coremaDirFor(collection.akronym)
    const { itemsById, simple } = await loadCoremaItems(coremaDir, collection.akronym)
    note('coremaItems', itemsById.size)
    if (simple.joined) note('coremaSimpledwcRecordsWithLineBreakJoined', simple.joined)
    if (simple.malformed) note('coremaSimpledwcIncompleteRecordsSkipped', simple.malformed)

    const mediaByCoreid = new Map()
    const mediaFile = coremaTableFile(coremaDir, 'multimedia')
    if (mediaFile) {
        await readRows(mediaFile, row => {
            if (!row.identifier) return
            if (!mediaByCoreid.has(row.coreid)) mediaByCoreid.set(row.coreid, [])
            mediaByCoreid.get(row.coreid).push(row.identifier)
        })
    }
    let mediaWithoutItem = 0
    for (const coreid of mediaByCoreid.keys()) if (!itemsById.has(coreid)) mediaWithoutItem++
    if (mediaWithoutItem) note('multimediaCoreidsWithoutItem', mediaWithoutItem)

    // an item without organismID is never dropped: it gets a row of its own
    const organisms = new Map()
    let withoutOrganism = 0
    for (const item of itemsById.values()) {
        let id = item.organismID
        if (!id) { id = `item:${item.itemID}`; withoutOrganism++ }
        if (!organisms.has(id)) organisms.set(id, [])
        organisms.get(id).push(item)
    }
    if (withoutOrganism) note('itemsWithoutOrganismID', withoutOrganism)
    const ids = [...organisms.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

    const writer = createTsvWriter(path.join(outDir, collection.out), COREMA_ONLY_COLUMNS)
    for (const id of ids) await writer.write(buildCoremaOnlyRow(organisms.get(id), mediaByCoreid))
    const closed = await writer.close()
    log.files = { [collection.out]: { organisms: closed.rows, items: itemsById.size, valuesWithTabOrNewlineChanged: closed.changedValues } }
    console.log(`  ${collection.out}: ${JSON.stringify(log.files[collection.out])}`)
    log.files[collection.out].validation = await validateFile(path.join(outDir, collection.out), 'corema')
    reportValidation(collection.out, log.files[collection.out].validation)
    return log
}

// copies the stitched files to the folder the portal reads, only the files that were written, and only after validation.
// every file is copied under a temporary name and then renamed, so the portal never reads a half-written file
function publish(fromDir, toDir, logs) {
    const names = []
    for (const log of logs) names.push(...Object.keys(log.files))
    fs.mkdirSync(toDir, { recursive: true })
    for (const name of names) {
        const target = path.join(toDir, name)
        fs.copyFileSync(path.join(fromDir, name), `${target}.tmp`)
        fs.renameSync(`${target}.tmp`, target)
    }
    return names
}

async function run() {
    fs.mkdirSync(outDir, { recursive: true })
    fs.mkdirSync(reportDir, { recursive: true })
    const wanted = process.env.COLLECTIONS ? process.env.COLLECTIONS.split(',') : collections.concat(coremaOnlyCollections).map(c => c.name)
    const logs = []
    for (const collection of collections.filter(c => wanted.includes(c.name))) {
        logs.push(await stitchCollection(collection))
    }
    for (const collection of coremaOnlyCollections.filter(c => wanted.includes(c.name))) {
        logs.push(await stitchCoremaOnly(collection))
    }
    fs.writeFileSync(path.join(outDir, 'stitch_report.json'), JSON.stringify({ created: new Date().toISOString(), valid: !validationFailed, collections: logs }, null, 2))
    return { valid: !validationFailed, outDir, logs }
}

if (require.main === module) {
    run().then(result => {
        if (!result.valid) process.exitCode = 1
        else if (process.env.PUBLISH_DIR) console.log(`published ${publish(result.outDir, process.env.PUBLISH_DIR, result.logs).length} files to ${process.env.PUBLISH_DIR}`)
    }).catch(error => {
        console.error(error)
        process.exitCode = 1
    })
}

module.exports = { run, publish, collections, coremaOnlyCollections }
