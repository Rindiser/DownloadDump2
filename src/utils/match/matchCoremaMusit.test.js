// run with: node src/utils/match/matchCoremaMusit.test.js
// all data below is made up
const assert = require('assert')
const { matchCoremaToMusit, splitByPrefix, normaliseCatalogNumber, parseCoremaCatalogNumber, parseRelatedResourceID } = require('./matchCoremaMusit')

const musit = (catalogNumber, institutionCode = 'O', collectionCode = 'V') => ({ catalogNumber, institutionCode, collectionCode })
const link = (coreid, relatedResourceID) => ({ coreid, relatedResourceID })

const tests = []
const test = (name, fn) => tests.push({ name, fn })

test('normaliseCatalogNumber', () => {
    assert.strictEqual(normaliseCatalogNumber(' 12345 '), '12345')
    assert.strictEqual(normaliseCatalogNumber('12345/2'), '12345')
    assert.strictEqual(normaliseCatalogNumber('000123'), '123')
    assert.strictEqual(normaliseCatalogNumber('0'), '0')
    assert.strictEqual(normaliseCatalogNumber('000'), '0')
    assert.strictEqual(normaliseCatalogNumber('000/1'), '0')
    assert.strictEqual(normaliseCatalogNumber('12b'), '12b')
    assert.strictEqual(normaliseCatalogNumber('X 12-3'), 'X 12-3')
    assert.strictEqual(normaliseCatalogNumber(''), null)
    assert.strictEqual(normaliseCatalogNumber('   '), null)
    assert.strictEqual(normaliseCatalogNumber('/2'), null)
    assert.strictEqual(normaliseCatalogNumber(undefined), null)
    assert.strictEqual(normaliseCatalogNumber(null), null)
})

test('parseCoremaCatalogNumber handles item numbers above 9 and long type codes', () => {
    assert.deepStrictEqual(parseCoremaCatalogNumber('O-DP-10014/1-P'), { akronym: 'O-DP', number: '10014', item: '1', type: 'P' })
    assert.deepStrictEqual(parseCoremaCatalogNumber('O-DP-10014/12-P'), { akronym: 'O-DP', number: '10014', item: '12', type: 'P' })
    assert.deepStrictEqual(parseCoremaCatalogNumber('NHMO-DAR-10000/2-D'), { akronym: 'NHMO-DAR', number: '10000', item: '2', type: 'D' })
    assert.deepStrictEqual(parseCoremaCatalogNumber('NHMO-IN-5/1-THS'), { akronym: 'NHMO-IN', number: '5', item: '1', type: 'THS' })
    assert.strictEqual(parseCoremaCatalogNumber('O-DP-10014/1-P', 'O-DFL'), null)
    assert.strictEqual(parseCoremaCatalogNumber('O-DP-10014-P'), null)
    assert.strictEqual(parseCoremaCatalogNumber(''), null)
    assert.strictEqual(parseCoremaCatalogNumber(undefined), null)
})

test('options: prefix is required and must look like inst:coll', () => {
    assert.throws(() => matchCoremaToMusit([], [], {}), /prefix/)
    assert.throws(() => matchCoremaToMusit([], [], { prefix: 'OV' }), /inst:coll/)
})

test('normal one-to-one match', () => {
    const r = matchCoremaToMusit(
        [musit('100'), musit('200')],
        [link('c1', 'urn:catalog:O:V:100')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(r.matches, [{
        musitKey: 'O:V:100', prefix: 'O:V', musitCatalogNumber: '100', coreids: ['c1'], relatedResourceIDs: ['urn:catalog:O:V:100']
    }])
    assert.deepStrictEqual(r.unmatchedMusit, [{ musitKey: 'O:V:200', prefix: 'O:V', musitCatalogNumber: '200', reason: 'no_corema_link' }])
    assert.deepStrictEqual(r.unmatchedCorema, [])
    assert.deepStrictEqual(r.ambiguous, [])
    assert.strictEqual(r.stats.musit, 2)
    assert.strictEqual(r.stats.corema, 1)
    assert.strictEqual(r.stats.matched, 1)
    assert.strictEqual(r.stats.unmatchedMusit, 1)
})

test('several COREMA records to one MUSIT record', () => {
    const r = matchCoremaToMusit(
        [musit('100')],
        [link('c1', 'urn:catalog:O:V:100'), link('c2', 'urn:catalog:O:V:100'), link('c3', 'urn:catalog:O:V:100')],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, 1)
    assert.deepStrictEqual(r.matches[0].coreids, ['c1', 'c2', 'c3'])
    assert.strictEqual(r.stats.corema, 3)
})

test('same coreid linked twice to the same MUSIT record is one coreid', () => {
    const r = matchCoremaToMusit(
        [musit('100')],
        [link('c1', 'urn:catalog:O:V:100'), link('c1', 'urn:catalog:O:V:100/1')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(r.matches[0].coreids, ['c1'])
    assert.deepStrictEqual(r.matches[0].relatedResourceIDs, ['urn:catalog:O:V:100', 'urn:catalog:O:V:100/1'])
    assert.strictEqual(r.ambiguous.length, 0)
})

test('suffix: 12345/1 and 12345/2 in COREMA both go to MUSIT 12345', () => {
    const r = matchCoremaToMusit(
        [musit('12345')],
        [link('c1', 'urn:catalog:O:V:12345/1'), link('c2', 'urn:catalog:O:V:12345/2')],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, 1)
    assert.strictEqual(r.matches[0].musitCatalogNumber, '12345')
    assert.deepStrictEqual(r.matches[0].coreids, ['c1', 'c2'])
    assert.strictEqual(r.unmatchedCorema.length, 0)
})

test('leading zeros: 000123 matches 123 in both directions', () => {
    const a = matchCoremaToMusit([musit('123')], [link('c1', 'urn:catalog:O:V:000123')], { prefix: 'O:V' })
    assert.strictEqual(a.matches.length, 1)
    const b = matchCoremaToMusit([musit('000123')], [link('c1', 'urn:catalog:O:V:123')], { prefix: 'O:V' })
    assert.strictEqual(b.matches.length, 1)
    assert.strictEqual(b.matches[0].musitCatalogNumber, '000123')
})

test('zero: 0 and 000 are the same record', () => {
    const r = matchCoremaToMusit(
        [musit('0')],
        [link('c1', 'urn:catalog:O:V:000'), link('c2', 'urn:catalog:O:V:0')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(r.matches[0].coreids, ['c1', 'c2'])
})

test('non-numeric catalogue numbers match on exact trimmed text', () => {
    const r = matchCoremaToMusit(
        [musit('12b'), musit('X 12-3'), musit('12B')],
        [link('c1', 'urn:catalog:O:V:12b'), link('c2', 'urn:catalog:O:V:X 12-3 '), link('c3', 'urn:catalog:O:V:12')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(r.matches.map(m => m.musitCatalogNumber).sort(), ['12b', 'X 12-3'])
    assert.deepStrictEqual(r.unmatchedMusit.map(m => m.musitCatalogNumber), ['12B'])
    assert.deepStrictEqual(r.unmatchedCorema, [{ coreid: 'c3', relatedResourceID: 'urn:catalog:O:V:12', reason: 'no_musit_record' }])
})

test('ambiguous: two MUSIT records normalise to the same key', () => {
    const r = matchCoremaToMusit(
        [musit('12345'), musit('012345'), musit('999')],
        [link('c1', 'urn:catalog:O:V:12345'), link('c2', 'urn:catalog:O:V:999')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(r.ambiguous, [{
        coreid: 'c1',
        relatedResourceIDs: ['urn:catalog:O:V:12345'],
        musitKeys: ['O:V:12345'],
        musitPrefixes: ['O:V'],
        musitCatalogNumbers: ['12345', '012345'],
        reason: 'duplicate_musit_records'
    }])
    assert.deepStrictEqual(r.matches.map(m => m.musitCatalogNumber), ['999'])
    assert.deepStrictEqual(r.unmatchedMusit.map(m => [m.musitCatalogNumber, m.reason]), [['12345', 'ambiguous_link'], ['012345', 'ambiguous_link']])
    assert.deepStrictEqual(r.duplicateMusitKeys, [{ musitKey: 'O:V:12345', prefix: 'O:V', musitCatalogNumbers: ['12345', '012345'] }])
    assert.strictEqual(r.stats.ambiguous, 1)
})

test('ambiguous: MUSIT 12345/1 and 12345/2 are two rows with the same key', () => {
    const r = matchCoremaToMusit(
        [musit('12345/1'), musit('12345/2')],
        [link('c1', 'urn:catalog:O:V:12345')],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, 0)
    assert.strictEqual(r.ambiguous.length, 1)
    assert.strictEqual(r.ambiguous[0].reason, 'duplicate_musit_records')
})

test('ambiguous: one coreid linked to two different MUSIT records', () => {
    const r = matchCoremaToMusit(
        [musit('1'), musit('2')],
        [link('c1', 'urn:catalog:O:V:1'), link('c1', 'urn:catalog:O:V:2')],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, 0)
    assert.deepStrictEqual(r.ambiguous.map(a => [a.coreid, a.reason, a.musitKeys]), [['c1', 'multiple_musit_keys', ['O:V:1', 'O:V:2']]])
    assert.deepStrictEqual(r.unmatchedMusit.map(m => m.reason), ['ambiguous_link', 'ambiguous_link'])
})

test('one link found and one missing: match is kept, missing link is reported', () => {
    const r = matchCoremaToMusit(
        [musit('1')],
        [link('c1', 'urn:catalog:O:V:1'), link('c1', 'urn:catalog:O:V:777')],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, 1)
    assert.deepStrictEqual(r.unmatchedCorema, [{ coreid: 'c1', relatedResourceID: 'urn:catalog:O:V:777', reason: 'no_musit_record' }])
    assert.strictEqual(r.ambiguous.length, 0)
})

test('wrong prefix is reported, not deleted', () => {
    const r = matchCoremaToMusit(
        [musit('100', 'NHMO', 'ENT')],
        [link('c1', 'urn:catalog:NHMO:F:100'), link('c2', 'urn:catalog:NHMO:ENT:100')],
        { prefix: 'NHMO:ENT' }
    )
    assert.deepStrictEqual(r.unmatchedCorema, [{ coreid: 'c1', relatedResourceID: 'urn:catalog:NHMO:F:100', reason: 'wrong_prefix' }])
    assert.strictEqual(r.matches.length, 1)
    assert.strictEqual(r.stats.corema, 2)
})

test('unparseable relatedResourceID', () => {
    const r = matchCoremaToMusit(
        [musit('100')],
        [link('c1', ''), link('c2', undefined), link('c3', 'garbage'), link('c4', 'urn:catalog:O:V:'), link('c5', 'urn:catalog:O:100')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(r.unmatchedCorema.map(u => [u.coreid, u.reason]), [
        ['c1', 'unparseable'], ['c2', 'unparseable'], ['c3', 'unparseable'], ['c4', 'unparseable'], ['c5', 'unparseable']
    ])
    assert.strictEqual(r.stats.unmatchedCorema, 5)
})

test('links that are not MUSIT links are counted separately, not as unmatched', () => {
    const r = matchCoremaToMusit(
        [musit('100')],
        [
            link('c1', 'http://boldsystems.org/index.php/Public_recordView?processid=AAA001-20'),
            link('c2', 'urn:catalog:RHS:55'),
            link('c3', 'urn:catalog:VetInst:OrganBank:1-2-3/P1'),
            link('c4', 'urn:catalog:O:DP:O-DP-10014/1-T&accesspoint=https://example.org/resource?r=x&guid=urn:uuid:abc'),
            link('c5', 'urn:catalog:O:V:100')
        ],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.unmatchedCorema.length, 0)
    assert.deepStrictEqual(r.stats.nonMusitLinks, { external_url: 1, other_institution: 2, corema_self_link: 1 })
    assert.strictEqual(r.nonMusitLinks.length, 4)
    assert.strictEqual(r.matches.length, 1)
    assert.strictEqual(r.stats.relationRows, 5)
    assert.strictEqual(r.stats.corema, 5)
})

test('fungi/lichens: prefixes O:F and O:L', () => {
    const r = matchCoremaToMusit(
        [musit('100', 'O', 'F'), musit('100', 'O', 'L'), musit('200', 'O', 'L')],
        [link('c1', 'urn:catalog:O:F:100'), link('c2', 'urn:catalog:O:L:100'), link('c3', 'urn:catalog:O:L:200'), link('c4', 'urn:catalog:O:V:100')],
        { prefixes: ['O:F', 'O:L'] }
    )
    assert.deepStrictEqual(r.matches.map(m => [m.musitKey, m.coreids]), [
        ['O:F:100', ['c1']], ['O:L:100', ['c2']], ['O:L:200', ['c3']]
    ])
    assert.deepStrictEqual(r.unmatchedCorema, [{ coreid: 'c4', relatedResourceID: 'urn:catalog:O:V:100', reason: 'wrong_prefix' }])
    assert.strictEqual(r.ambiguous.length, 0)
    assert.strictEqual(r.duplicateMusitKeys.length, 0)
})

test('fungi/lichens: matches are split per MUSIT collection', () => {
    const result = matchCoremaToMusit(
        [musit('10', 'O', 'F'), musit('10', 'O', 'L'), musit('11', 'O', 'L'), musit('12', 'O', 'F')],
        [link('c1', 'urn:catalog:O:F:10'), link('c2', 'urn:catalog:O:L:10'), link('c3', 'urn:catalog:O:L:11')],
        { prefixes: ['O:F', 'O:L'] }
    )
    const parts = splitByPrefix(result, ['O:F', 'O:L'])
    assert.deepStrictEqual(parts['O:F'].matches.map(m => m.coreids), [['c1']])
    assert.deepStrictEqual(parts['O:L'].matches.map(m => m.coreids).sort(), [['c2'], ['c3']])
    assert.deepStrictEqual(parts['O:F'].unmatchedMusit.map(m => m.musitKey), ['O:F:12'])
    assert.strictEqual(parts['O:L'].unmatchedMusit.length, 0)
})

test('fungi/lichens: one COREMA record linked to both a fungus and a lichen is skipped, not guessed', () => {
    const result = matchCoremaToMusit(
        [musit('10', 'O', 'F'), musit('10', 'O', 'L')],
        [link('c1', 'urn:catalog:O:F:10'), link('c1', 'urn:catalog:O:L:10')],
        { prefixes: ['O:F', 'O:L'] }
    )
    assert.strictEqual(result.matches.length, 0)
    assert.strictEqual(result.ambiguous.length, 1)
    assert.deepStrictEqual(result.ambiguous[0].musitPrefixes.sort(), ['O:F', 'O:L'])
    const parts = splitByPrefix(result, ['O:F', 'O:L'])
    assert.strictEqual(parts['O:F'].matches.length + parts['O:L'].matches.length, 0)
})

test('ambiguous COREMA record is skipped while other COREMA records on the same MUSIT record are kept', () => {
    const result = matchCoremaToMusit(
        [musit('10'), musit('11')],
        [link('c1', 'urn:catalog:O:V:10'), link('c2', 'urn:catalog:O:V:10'), link('c2', 'urn:catalog:O:V:11')],
        { prefix: 'O:V' }
    )
    assert.deepStrictEqual(result.matches.map(m => [m.musitKey, m.coreids]), [['O:V:10', ['c1']]])
    assert.deepStrictEqual(result.ambiguous.map(a => a.coreid), ['c2'])
    assert.deepStrictEqual(result.unmatchedMusit.map(m => [m.musitKey, m.reason]), [['O:V:11', 'ambiguous_link']])
})

test('same catalogue number in two collections does not cross-match', () => {
    const r = matchCoremaToMusit(
        [musit('100', 'O', 'F')],
        [link('c1', 'urn:catalog:O:L:100')],
        { prefixes: ['O:F', 'O:L'] }
    )
    assert.strictEqual(r.matches.length, 0)
    assert.deepStrictEqual(r.unmatchedMusit.map(m => m.musitKey), ['O:F:100'])
    assert.deepStrictEqual(r.unmatchedCorema.map(u => u.reason), ['no_musit_record'])
})

test('numbers that sort differently as text and as numbers', () => {
    const rows = ['60000', '250001', '9', '1000000', '99999']
    const r = matchCoremaToMusit(
        rows.map(n => musit(n)),
        rows.map((n, i) => link('c' + i, 'urn:catalog:O:V:' + n)),
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, rows.length)
    assert.strictEqual(r.unmatchedMusit.length, 0)
    assert.strictEqual(r.unmatchedCorema.length, 0)
})

test('MUSIT rows without a usable key are reported, not dropped', () => {
    const r = matchCoremaToMusit(
        [musit('100'), musit(''), musit('300', 'O', 'X'), { catalogNumber: '400' }],
        [link('c1', 'urn:catalog:O:V:100')],
        { prefix: 'O:V' }
    )
    assert.strictEqual(r.matches.length, 1)
    assert.deepStrictEqual(r.invalidMusit.map(i => i.reason), ['empty_catalog_number', 'collection_not_in_prefixes', 'collection_not_in_prefixes'])
    assert.strictEqual(r.stats.musit, 4)
    assert.strictEqual(r.stats.invalidMusit, 3)
})

test('empty inputs', () => {
    const r = matchCoremaToMusit([], [], { prefix: 'O:V' })
    assert.deepStrictEqual(r.matches, [])
    assert.strictEqual(r.stats.musit, 0)
    assert.strictEqual(r.stats.corema, 0)
    // COREMA-only collection without a resourcerelationship file
    const r2 = matchCoremaToMusit([musit('1')], [], { prefix: 'O:V' })
    assert.strictEqual(r2.unmatchedMusit.length, 1)
})

test('every MUSIT row and every relation row is accounted for', () => {
    const musitRows = [musit('1'), musit('2'), musit('3'), musit('3/1'), musit(''), musit('5', 'O', 'X')]
    const relationRows = [
        link('c1', 'urn:catalog:O:V:1'), link('c2', 'urn:catalog:O:V:3'), link('c3', 'urn:catalog:O:V:44'),
        link('c4', 'urn:catalog:O:Q:1'), link('c5', 'http://example.org/x'), link('c6', 'nonsense')
    ]
    const r = matchCoremaToMusit(musitRows, relationRows, { prefix: 'O:V' })
    assert.strictEqual(r.stats.matched + r.stats.unmatchedMusit + r.stats.invalidMusit, r.stats.musit)
    const accountedLinks = r.unmatchedCorema.length + r.nonMusitLinks.length +
        r.ambiguous.reduce((n, a) => n + a.relatedResourceIDs.length, 0) +
        r.matches.reduce((n, m) => n + m.relatedResourceIDs.length, 0)
    assert.strictEqual(accountedLinks, relationRows.length)
})

test('parseRelatedResourceID kinds', () => {
    const p = id => parseRelatedResourceID(id, ['O:F', 'O:L'])
    assert.deepStrictEqual(p('urn:catalog:O:L:009b'), { type: 'musit', prefix: 'O:L', catalogNumber: '009b', key: 'O:L:009b' })
    assert.deepStrictEqual(p('urn:catalog:O:L:009'), { type: 'musit', prefix: 'O:L', catalogNumber: '9', key: 'O:L:9' })
    assert.deepStrictEqual(p('urn:catalog:TRH:L:975'), { type: 'non_musit', kind: 'other_institution' })
    assert.deepStrictEqual(p('urn:catalog:UPS:L-9'), { type: 'non_musit', kind: 'other_institution' })
    assert.deepStrictEqual(p('urn:catalog:O:DFL:O-DFL-1/1-T&accesspoint=https://x'), { type: 'non_musit', kind: 'corema_self_link' })
    assert.deepStrictEqual(p('urn:catalog:O:V:1'), { type: 'wrong_prefix' })
})

let failed = 0
for (const { name, fn } of tests) {
    try {
        fn()
        console.log('ok   ' + name)
    } catch (error) {
        failed++
        console.log('FAIL ' + name + '\n     ' + error.message.split('\n').join('\n     '))
    }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`)
process.exitCode = failed ? 1 : 0
