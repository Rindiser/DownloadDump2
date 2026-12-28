// run with: node src/utils/match/stitch.test.js
// all data below is made up
const assert = require('assert')
const { buildItem, buildMusitFileRow, buildDnaFileRow, buildCoremaOnlyRow, MUSIT_FILE_COLUMNS, DNA_FILE_COLUMNS, COREMA_ONLY_COLUMNS } = require('./stitch')

const tests = []
const test = (name, fn) => tests.push({ name, fn })

const simple = (occurrenceID, catalogNumber, organismID, extra = {}) =>
    Object.assign({ occurrenceID, catalogNumber, organismID, modified: '2026-01-01T00:00:00', locality: 'Somewhere' }, extra)
const itemsMap = items => new Map(items.map(item => [item.itemID, item]))

test('buildItem: clean catalogue number and extension values', () => {
    const item = buildItem(simple('c1', 'X-DP-10014/2-D', 'o1'), {
        preparation: [{ preparationType: 'gDNA', preparationMaterials: '', preparedBy: 'A', preparationDate: '2020-01-01' }],
        amplification: [
            { geneticAccessionNumber: 'AB1', BOLDProcessID: 'B1' },
            { geneticAccessionNumber: 'AB2', BOLDProcessID: 'B1' }
        ],
        materialsample: [{ materialSampleType: 'DNA', concentration: '5', concentrationUnit: 'ng' }]
    })
    assert.strictEqual(item.itemID, 'c1')
    assert.strictEqual(item.fullCatalogNumber, 'X-DP-10014/2-D')
    assert.strictEqual(item.cleanCatalogNumber, '10014')
    assert.strictEqual(item.preparationType, 'gDNA')
    assert.strictEqual(item.geneticAccessionNumber, 'AB1, AB2')
    assert.strictEqual(item.BOLDProcessID, 'B1')
    assert.strictEqual(item.preservationType, '')
})

test('buildItem: catalogue number that does not parse gives an empty clean number', () => {
    assert.strictEqual(buildItem(simple('c1', 'weird', 'o1')).cleanCatalogNumber, '')
})

test('MUSIT row without a match has only MUSIT data', () => {
    const { row } = buildMusitFileRow({ catalogNumber: '5', institutionCode: 'O', collectionCode: 'V', modified: '2025-05-05', locality: 'L' }, undefined, new Map())
    assert.strictEqual(row.catalogNumber, '5')
    assert.strictEqual(row.locality, 'L')
    assert.strictEqual(row.musitModified, '2025-05-05')
    assert.strictEqual(row.coreid, undefined)
    assert.deepStrictEqual(Object.keys(row).filter(k => !MUSIT_FILE_COLUMNS.includes(k)), [])
})

test('MUSIT value is never replaced by a COREMA value', () => {
    const item = buildItem(simple('c1', 'X-DP-1/1-T', 'o1', { locality: 'COREMA place', scientificName: 'Corema name' }))
    const { row } = buildMusitFileRow(
        { catalogNumber: '1', locality: 'MUSIT place', scientificName: 'Musit name', modified: 'm' },
        { coreids: ['c1'], relatedResourceIDs: ['urn:catalog:O:V:1'] },
        itemsMap([item])
    )
    assert.strictEqual(row.locality, 'MUSIT place')
    assert.strictEqual(row.scientificName, 'Musit name')
    assert.strictEqual(row.coremaLocality, 'COREMA place')
    assert.strictEqual(row.coremaScientificName, 'Corema name')
})

test('several items on one MUSIT record: every item is listed and the columns line up', () => {
    const a = buildItem(simple('c1', 'X-DP-7/1-T', 'o1', { modified: '2026-01-01' }), { preservation: [{ preservationType: 'Frozen' }] })
    const b = buildItem(simple('c2', 'X-DP-7/2-D', 'o1', { modified: '2026-03-01' }), { preparation: [{ preparationType: 'gDNA' }] })
    const { row } = buildMusitFileRow(
        { catalogNumber: '7', modified: 'm' },
        { coreids: ['c2', 'c1'], relatedResourceIDs: ['urn:catalog:O:V:7', 'urn:catalog:O:V:7/2'] },
        itemsMap([a, b])
    )
    assert.strictEqual(row.itemID, 'c1 | c2')
    assert.strictEqual(row.coreid, 'c1 | c2')
    assert.strictEqual(row.organismID, 'o1')
    assert.strictEqual(row.RelCatNo, 'X-DP-7/1-T | X-DP-7/2-D')
    assert.strictEqual(row.RelCleanCatNo, '7 | 7')
    assert.strictEqual(row.preservationType, 'Frozen | ')
    assert.strictEqual(row.preparationType, ' | gDNA')
    assert.strictEqual(row.materialSampleType, ' | ')
    assert.strictEqual(row.coremaLocality, 'Somewhere')
    assert.strictEqual(row.coremaModified, '2026-03-01')
    assert.strictEqual(row.relatedResourceID, 'urn:catalog:O:V:7 | urn:catalog:O:V:7/2')
})

test('items of different organisms on one MUSIT record: different values are all kept', () => {
    const a = buildItem(simple('c1', 'X-DP-7/1-T', 'o1', { locality: 'North' }))
    const b = buildItem(simple('c2', 'X-DP-8/1-T', 'o2', { locality: 'South' }))
    const { row } = buildMusitFileRow({ catalogNumber: '7', modified: 'm' }, { coreids: ['c1', 'c2'], relatedResourceIDs: [] }, itemsMap([a, b]))
    assert.strictEqual(row.organismID, 'o1 | o2')
    assert.strictEqual(row.coremaLocality, 'North | South')
})

test('matched coreid that is not in COREMA simpledwc is counted', () => {
    const a = buildItem(simple('c1', 'X-DP-7/1-T', 'o1'))
    const { row, missingItems } = buildMusitFileRow({ catalogNumber: '7', modified: 'm' }, { coreids: ['c1', 'gone'], relatedResourceIDs: [] }, itemsMap([a]))
    assert.strictEqual(missingItems, 1)
    assert.strictEqual(row.coreid, 'c1')
})

test('COREMA organism row: items joined, MUSIT records added', () => {
    const a = buildItem(simple('c1', 'X-DP-7/1-T', 'o1'))
    const b = buildItem(simple('c2', 'X-DP-7/2-D', 'o1'), { preparation: [{ preparationType: 'gDNA' }] })
    const musit = { musitCollectionCode: 'V', musitCatalogNumber: '007', musitBasisOfRecord: 'PreservedSpecimen', musitModified: 'm' }
    const links = new Map([
        ['c1', ['urn:catalog:O:V:007', 'http://example.org/x']],
        ['c2', ['urn:catalog:O:V:007', 'urn:catalog:O:DP:X-DP-7/1-T&accesspoint=COREMA']]
    ])
    const { row, matchedMusitRecords } = buildDnaFileRow([b, a], new Map([['c1', musit], ['c2', musit]]), links, ['O:V'])
    assert.strictEqual(matchedMusitRecords, 1)
    assert.strictEqual(row.itemID, 'c1 | c2')
    assert.strictEqual(row.fullCatalogNumber, 'X-DP-7/1-T | X-DP-7/2-D')
    assert.strictEqual(row.catalogNumber, '7')
    assert.strictEqual(row.preparationType, ' | gDNA')
    assert.strictEqual(row.RelCatNo, '007')
    assert.strictEqual(row.musitCollectionCode, 'V')
    assert.strictEqual(row.relatedResourceID, 'urn:catalog:O:V:007')
    assert.deepStrictEqual(Object.keys(row).filter(k => !DNA_FILE_COLUMNS.includes(k)), [])
})

test('COREMA organism row without a MUSIT match has empty MUSIT columns', () => {
    const a = buildItem(simple('c1', 'X-DP-7/1-T', 'o1'))
    const { row, matchedMusitRecords } = buildDnaFileRow([a], new Map(), new Map(), ['O:V'])
    assert.strictEqual(matchedMusitRecords, 0)
    assert.strictEqual(row.RelCatNo, '')
    assert.strictEqual(row.musitCollectionCode, '')
})

test('COREMA-only row: one row per organism, aligned item columns, media joined', () => {
    const a = buildItem(simple('c1', 'X-BI-7/1-B', 'o1', { basisOfRecord: 'PreservedSpecimen', sex: 'male' }), { preservation: [{ preservationType: 'Frozen' }] })
    const b = buildItem(simple('c2', 'X-BI-7/2-D', 'o1', { basisOfRecord: 'MaterialSample', sex: 'male' }), { preparation: [{ preparationType: 'gDNA' }] })
    const c = buildItem(simple('c3', 'X-BI-7/3-T', 'o1', { basisOfRecord: 'MaterialSample' }))
    const media = new Map([['c1', ['http://m/1', 'http://m/2']]])
    const row = buildCoremaOnlyRow([c, b, a], media)
    assert.strictEqual(row.itemID, 'c1 | c2 | c3')
    assert.strictEqual(row.fullCatalogNumber, 'X-BI-7/1-B | X-BI-7/2-D | X-BI-7/3-T')
    assert.strictEqual(row.catalogNumber, '7')
    assert.strictEqual(row.sex, 'male')
    assert.strictEqual(row.preservationType, 'Frozen |  | ')
    assert.strictEqual(row.preparationType, 'PreservedSpecimen | gDNA | MaterialSample')
    assert.strictEqual(row.associatedMedia, 'http://m/1 | http://m/2')
    assert.deepStrictEqual(Object.keys(row).filter(k => !COREMA_ONLY_COLUMNS.includes(k)), [])
})

let failed = 0
for (const { name, fn } of tests) {
    try {
        fn()
        console.log('ok  ', name)
    } catch (error) {
        failed++
        console.log('FAIL', name)
        console.log('    ' + String(error.message).split('\n').join('\n    '))
    }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`)
if (failed) process.exitCode = 1
