// End-to-end test of runStitch.js on a tiny made-up dump. Writes only to a temporary directory.
// run with: node src/utils/match/runStitch.test.js
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const root = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'stitch-test-'))
const write = (file, header, rows) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, [header].concat(rows).map(r => (Array.isArray(r) ? r.join('\t') : r)).join('\n') + '\n')
}

const musitHeader = 'dcterms:modified\tinstitutionCode\tcollectionCode\tbasisOfRecord\tcatalogNumber\tlocality'
const musit = (code, number, locality) => ['2026-01-01', 'O', code, 'PreservedSpecimen', number, locality]
write(path.join(root, 'musit/fungus_o/fungus_o.txt'), musitHeader, [musit('F', '1', 'musit place F1'), musit('F', '2', 'musit place F2'), musit('F', '3', 'musit place F3'), musit('F', '3', 'musit place F3 again')])
write(path.join(root, 'musit/lichens_o/lichens_o.txt'), musitHeader, [musit('L', '1', 'musit place L1'), musit('L', '2', 'musit place L2')])

const corema = path.join(root, 'corema/O-DFL/O-DFL')
write(path.join(corema, 'simpledwc.txt'), 'modified\toccurrenceID\tcatalogNumber\torganismID\tlocality', [
    ['2026-02-01', 'c1', 'O-DFL-1/1-T', 'o1', 'corema place 1'],
    ['2026-02-01', 'c2', 'O-DFL-1/2-D', 'o1', 'corema place 1'],
    ['2026-02-01', 'c3', 'O-DFL-2/1-T', 'o2', 'corema place 2'],
    ['2026-02-01', 'c4', 'O-DFL-3/1-T', 'o3', 'corema place 3'],
    ['2026-02-01', 'c5', 'O-DFL-4/1-T', 'o4', 'corema place 4'],
    ['2026-02-01', 'c6', 'O-DFL-5/1-T', 'o5', 'corema place 5']
])
write(path.join(corema, 'resourcerelationship.txt'), 'coreid\trelatedResourceID', [
    ['c1', 'urn:catalog:O:F:1'], ['c2', 'urn:catalog:O:F:1/2'],        // fungus 1, two items
    ['c3', 'urn:catalog:O:L:2'],                                        // lichen 2
    ['c4', 'urn:catalog:O:F:3'],                                        // MUSIT has two records 3: skipped, error file
    ['c5', 'urn:catalog:O:F:1'], ['c5', 'urn:catalog:O:L:1'],           // fungus and lichen: skipped, error file
    ['c6', 'urn:catalog:O:F:99'], ['c6', 'http://example.org/x']        // no such MUSIT record
])
write(path.join(corema, 'preservation.txt'), 'coreid\tpreservationType', [['c1', 'Frozen']])
write(path.join(corema, 'preparation.txt'), 'coreid\tpreparationType\tpreparationMaterials\tpreparedBy\tpreparationDate', [['c2', 'gDNA', '', '', '']])
write(path.join(corema, 'amplification.txt'), 'coreid\tgeneticAccessionURI\tgeneticAccessionNumber\tBOLDProcessID', [['c2', '', 'AB1', 'B1'], ['c2', '', 'AB2', 'B1']])
write(path.join(corema, 'materialsample.txt'), 'coreid\tmaterialSampleType\tconcentration\tconcentrationUnit', [['c3', 'Tissue', '', '']])

const env = Object.assign({}, process.env, {
    COLLECTIONS: 'fungi_lichens', MUSIT_DUMPS: path.join(root, 'musit'), COREMA_DUMPS: path.join(root, 'corema'),
    OUT_DIR: path.join(root, 'out'), REPORT_DIR: path.join(root, 'reports')
})
const run = spawnSync('node', [path.join(__dirname, 'runStitch.js')], { env, encoding: 'utf8' })
assert.strictEqual(run.status, 0, run.stderr)

const read = file => {
    const [header, ...rows] = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => l.split('\t'))
    return rows.map(r => Object.fromEntries(header.map((h, i) => [h, r[i]])))
}
const byCatalog = rows => Object.fromEntries(rows.map(r => [r.catalogNumber + '|' + r.locality, r]))

const sopp = read(path.join(root, 'out/sopp_stitched.txt'))
const lav = read(path.join(root, 'out/lav_stitched.txt'))
assert.strictEqual(sopp.length, 4)
assert.strictEqual(lav.length, 2)

// fungus 1: two items, c5 (fungus + lichen) is skipped
const f1 = sopp.find(r => r.catalogNumber === '1')
assert.strictEqual(f1.coreid, 'c1 | c2')
assert.strictEqual(f1.locality, 'musit place F1')
assert.strictEqual(f1.coremaLocality, 'corema place 1')
assert.strictEqual(f1.preservationType, 'Frozen | ')
assert.strictEqual(f1.geneticAccessionNumber, ' | AB1, AB2')
// lichen 1 has no COREMA data: c5 was skipped
assert.strictEqual(lav.find(r => r.catalogNumber === '1').coreid, '')
// lichen 2 gets c3, not the fungus file
assert.strictEqual(lav.find(r => r.catalogNumber === '2').coreid, 'c3')
assert.strictEqual(sopp.find(r => r.catalogNumber === '2').coreid, '')
// both MUSIT rows with number 3 are kept, with no COREMA data
assert.deepStrictEqual(sopp.filter(r => r.catalogNumber === '3').map(r => r.coreid), ['', ''])
assert.ok(!sopp.concat(lav).some(r => r.coreid.includes('c4') || r.coreid.includes('c5') || r.coreid.includes('c6')))

// COREMA-based file keeps every organism
const dna = read(path.join(root, 'out/dna_fungi_lichens_stitched.txt'))
assert.strictEqual(dna.length, 5)
assert.strictEqual(dna.find(r => r.organismID === 'o1').itemID, 'c1 | c2')
assert.strictEqual(dna.find(r => r.organismID === 'o1').musitCollectionCode, 'F')
assert.strictEqual(dna.find(r => r.organismID === 'o2').musitCollectionCode, 'L')
assert.strictEqual(dna.find(r => r.organismID === 'o3').RelCatNo, '')
assert.strictEqual(dna.find(r => r.organismID === 'o5').relatedResourceID, 'urn:catalog:O:F:99') // the unmatched link stays visible, BOLD and other URLs are left out

// COREMA error file
const errors = read(path.join(root, 'reports/corema_errors_fungi_lichens.tsv'))
const errorFor = id => errors.filter(e => e.coreid === id).map(e => e.error)
assert.deepStrictEqual(errorFor('c4'), ['ambiguous:duplicate_musit_records'])
assert.deepStrictEqual(errorFor('c5'), ['ambiguous:multiple_musit_keys'])
assert.deepStrictEqual(errorFor('c6'), ['unmatched_corema:no_musit_record'])
assert.strictEqual(errors.find(e => e.coreid === 'c4').coremaCatalogNumber, 'O-DFL-3/1-T')
assert.strictEqual(errorFor('c1').length + errorFor('c2').length + errorFor('c3').length, 0)

const report = JSON.parse(fs.readFileSync(path.join(root, 'out/stitch_report.json'), 'utf8'))
assert.strictEqual(report.collections[0].files['sopp_stitched.txt'].withCorema, 1)

// COREMA-only collection: every item ends up in a row, an organism without organismID gets its own row
const birds = path.join(root, 'corema/NHMO-BI/NHMO-BI')
write(path.join(birds, 'simpledwc.txt'), 'modified\toccurrenceID\tcatalogNumber\torganismID\tbasisOfRecord\tlocality', [
    ['2026-02-01', 'b1', 'NHMO-BI-1/1-B', 'bo1', 'PreservedSpecimen', 'place 1'],
    ['2026-02-01', 'b2', 'NHMO-BI-1/2-D', 'bo1', 'MaterialSample', 'place 1'],
    ['2026-02-01', 'b3', 'NHMO-BI-2/1-B', '', 'PreservedSpecimen', 'place 2']
])
write(path.join(birds, 'multimedia.txt'), 'coreid\tidentifier', [['b1', 'http://m/1']])
write(path.join(birds, 'amplification.txt'), 'coreid\tgeneticAccessionNumber\tBOLDProcessID', [['b1', 'STALE1', 'STALE']]) // left over, not in meta.xml
fs.writeFileSync(path.join(birds, 'meta.xml'), '<archive><core><files><location>simpledwc.txt</location></files></core><extension><files><location>multimedia.txt</location></files></extension></archive>')
const birdRun = spawnSync('node', [path.join(__dirname, 'runStitch.js')], { env: Object.assign({}, env, { COLLECTIONS: 'birds' }), encoding: 'utf8' })
assert.strictEqual(birdRun.status, 0, birdRun.stderr)
const birdRows = read(path.join(root, 'out/birds_stitched.txt'))
assert.strictEqual(birdRows.length, 2)
assert.strictEqual(birdRows.find(r => r.itemID === 'b1 | b2').preparationType, 'PreservedSpecimen | MaterialSample')
assert.strictEqual(birdRows.find(r => r.itemID === 'b1 | b2').associatedMedia, 'http://m/1')
assert.strictEqual(birdRows.find(r => r.itemID === 'b3').organismID, '')
assert.ok(!birdRows.some(r => (r.geneticAccessionNumber || '').includes('STALE')))

fs.rmSync(root, { recursive: true, force: true })
console.log('ok   runStitch end to end (fungi, lichens and a COREMA-only collection)')
