// Streaming TSV reader and writer used by the stitch scripts.
const fs = require('fs')
const readline = require('readline')
const { once } = require('events')

const stripQuotes = value => value.replace(/^"|"$/g, '')
// 'dcterms:modified' -> 'modified'
const cleanHeader = name => stripQuotes(name.replace(/^\uFEFF/, '')).replace(/^.*:/, '')

// streams a tab-separated file; onRow gets an object with every column (or only `columns` if given)
// a line with fewer fields than the header is joined with the next line (line break inside a value, the break becomes a space)
// returns { rows, joined: number of such joins, malformed: incomplete record at the end of the file }
async function readRows(file, onRow, columns = null) {
    const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })
    let header = null
    let wanted = null
    let rows = 0
    let malformed = 0
    let joined = 0
    let fragment = null
    for await (const line of lines) {
        let fields = line.split('\t')
        if (header && fragment) {
            // a line break inside a value: the record continues on this line
            fields = fragment.slice(0, -1).concat(fragment[fragment.length - 1] + ' ' + fields[0], fields.slice(1))
            fragment = null
            joined++
        }
        if (!header) {
            header = fields.map(cleanHeader)
            wanted = (columns || header).map(name => {
                const index = header.indexOf(name)
                if (index === -1) throw new Error(`${file}: missing column ${name}`)
                return [name, index]
            })
            continue
        }
        if (fields.length < header.length) {
            fragment = fields
            continue
        }
        const row = {}
        for (const [name, index] of wanted) row[name] = stripQuotes(fields[index])
        await onRow(row)
        rows++
    }
    if (fragment) malformed++
    return { rows, malformed, joined }
}

async function loadRows(file, columns) {
    const rows = []
    const result = await readRows(file, row => rows.push(row), columns)
    return { rows, malformed: result.malformed, joined: result.joined }
}

// tabs and line breaks inside a value would break the file: they become a space, and are counted
function createTsvWriter(file, columns) {
    const stream = fs.createWriteStream(file, 'utf8')
    let buffer = []
    let rows = 0
    let changedValues = 0
    stream.write(columns.join('\t') + '\n')
    const flush = async () => {
        if (!buffer.length) return
        const ok = stream.write(buffer.join(''))
        buffer = []
        if (!ok) await once(stream, 'drain')
    }
    return {
        async write(row) {
            const cells = columns.map(column => {
                const value = String(row[column] ?? '')
                if (/[\t\r\n]/.test(value)) {
                    changedValues++
                    return value.replace(/[\t\r\n]+/g, ' ')
                }
                return value
            })
            buffer.push(cells.join('\t') + '\n')
            rows++
            if (buffer.length >= 5000) await flush()
        },
        async close() {
            await flush()
            stream.end()
            await once(stream, 'finish')
            return { rows, changedValues }
        }
    }
}

module.exports = { readRows, loadRows, createTsvWriter }
