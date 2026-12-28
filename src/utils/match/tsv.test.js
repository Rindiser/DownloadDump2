// run with: node src/utils/match/tsv.test.js
// all data below is made up
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { readRows, createTsvWriter } = require('./tsv')

;(async () => {
    const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'tsv-test-'))
    const file = path.join(dir, 'a.txt')
    fs.writeFileSync(file, '\uFEFFdcterms:modified\tid\tnote\ttail\r\n"2026-01-01"\t1\tfirst\tt1\r\n2026-01-02\t2\tbroken\nacross lines\tt2\r\n2026-01-03\t3\tlast\tt3\r\n2026-01-04\t4\r\n')
    const rows = []
    const result = await readRows(file, row => rows.push(row))
    assert.deepStrictEqual(rows.map(r => r.modified), ['2026-01-01', '2026-01-02', '2026-01-03'])
    assert.strictEqual(rows[1].note, 'broken across lines')
    assert.deepStrictEqual([result.rows, result.joined, result.malformed], [3, 1, 1])

    const out = path.join(dir, 'b.txt')
    const writer = createTsvWriter(out, ['a', 'b'])
    await writer.write({ a: 'x\ty', b: undefined })
    await writer.write({ a: 'line\nbreak', b: 5 })
    const closed = await writer.close()
    assert.strictEqual(fs.readFileSync(out, 'utf8'), 'a\tb\nx y\t\nline break\t5\n')
    assert.deepStrictEqual(closed, { rows: 2, changedValues: 2 })
    fs.rmSync(dir, { recursive: true, force: true })
    console.log('ok   tsv reader and writer')
})().catch(error => { console.error(error); process.exitCode = 1 })
