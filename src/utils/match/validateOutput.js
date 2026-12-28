// Checks the stitched files before they are given to the portal.
// The portal splits every per-item column on ' | ' and reads position i for item i, so these columns must have
// exactly one position per COREMA item. It also reads the file by position, so every row needs the full number of fields.
// run on its own with: node src/utils/match/validateOutput.js <file> musit|dna|corema
const fs = require('fs')
const readline = require('readline')
const { MUSIT_FILE_COLUMNS, DNA_FILE_COLUMNS, COREMA_ONLY_COLUMNS, ITEM_COLUMNS, SEP } = require('./stitch')

const MAX_EXAMPLES = 5

// kind 'musit': items are listed in RelCatNo; kind 'dna' and 'corema': items are listed in fullCatalogNumber
// kind 'corema' is a COREMA-only collection (no MUSIT columns)
async function validateFile(file, kind) {
    const expected = { dna: DNA_FILE_COLUMNS, corema: COREMA_ONLY_COLUMNS, musit: MUSIT_FILE_COLUMNS }[kind]
    const itemColumn = kind === 'musit' ? 'RelCatNo' : 'fullCatalogNumber'
    const alignedColumns = kind !== 'musit' ? ['itemID'].concat(ITEM_COLUMNS) : ['coreid', 'itemID', 'RelCleanCatNo'].concat(ITEM_COLUMNS)
    const problems = {}
    const examples = {}
    const add = (problem, line) => {
        problems[problem] = (problems[problem] || 0) + 1
        if (!examples[problem]) examples[problem] = []
        if (examples[problem].length < MAX_EXAMPLES) examples[problem].push(line)
    }

    const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })
    let header = null
    let index = {}
    let lineNumber = 0
    let rows = 0
    let rowsWithItems = 0
    let items = 0
    const seen = new Set()
    let repeatedMusitRecords = 0 // a MUSIT problem, not a stitch problem: warned about, does not fail
    for await (const line of lines) {
        lineNumber++
        const fields = line.split('\t')
        if (!header) {
            header = fields
            if (header.join('\t') !== expected.join('\t')) add('header_differs_from_expected_columns', lineNumber)
            header.forEach((name, i) => { index[name] = i })
            continue
        }
        rows++
        if (fields.length !== header.length) {
            add('wrong_number_of_fields', lineNumber)
            continue
        }
        const value = name => fields[index[name]] ?? ''
        if (kind === 'musit') {
            const key = `${value('institutionCode')}:${value('collectionCode')}:${value('catalogNumber')}`
            if (seen.has(key)) repeatedMusitRecords++
            seen.add(key)
        }
        const itemList = value(itemColumn)
        if (itemList === '') {
            if (kind !== 'musit') add('organism_without_items', lineNumber)
            const filled = alignedColumns.filter(name => value(name) !== '')
            if (filled.length) add('item_data_without_items', lineNumber)
            continue
        }
        const n = itemList.split(SEP).length
        rowsWithItems++
        items += n
        for (const name of alignedColumns) {
            if (value(name).split(SEP).length !== n) {
                add(`item_column_not_aligned:${name}`, lineNumber)
            }
        }
    }
    return { file, kind, rows, rowsWithItems, items, repeatedMusitRecords, ok: Object.keys(problems).length === 0, problems, exampleLineNumbers: examples }
}

module.exports = { validateFile }

if (require.main === module) {
    const [file, kind] = process.argv.slice(2)
    if (!file || !['musit', 'dna', 'corema'].includes(kind)) {
        console.log('usage: node validateOutput.js <file> musit|dna|corema')
        process.exit(2)
    }
    validateFile(file, kind).then(result => {
        console.log(JSON.stringify(result, null, 2))
        process.exitCode = result.ok ? 0 : 1
    })
}
