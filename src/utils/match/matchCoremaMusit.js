// Matches COREMA records to MUSIT records on catalogue number. Exact matching only, no fuzzy fallback.
// Pure functions: plain arrays in, plain objects out. No database or file access.

// reasons a COREMA relatedResourceID is not a link to a MUSIT record (counted, not an error)
const NON_MUSIT_KINDS = ['external_url', 'other_institution', 'corema_self_link']

// 12345/2 -> 12345, 000123 -> 123, 000 -> 0, 12b stays 12b
// returns null if nothing is left after trimming
function normaliseCatalogNumber(value) {
    if (value === null || value === undefined) return null
    let base = String(value).trim()
    const slash = base.indexOf('/')
    if (slash !== -1) base = base.slice(0, slash).trim()
    if (base === '') return null
    if (/^\d+$/.test(base)) {
        base = base.replace(/^0+(?=\d)/, '')
    }
    return base
}

// 'O-DP-10014/1-P' -> { akronym: 'O-DP', number: '10014', item: '1', type: 'P' }, or null
// akronym is optional; if given, the catalogue number must start with it
function parseCoremaCatalogNumber(catalogNumber, akronym) {
    if (typeof catalogNumber !== 'string') return null
    const match = catalogNumber.trim().match(/^(.+?)-(\d+)\/(\d+)-([A-Z]+)$/)
    if (!match) return null
    if (akronym && match[1] !== akronym) return null
    return { akronym: match[1], number: match[2], item: match[3], type: match[4] }
}

function readPrefixes(options) {
    const prefixes = []
    if (options && options.prefix) prefixes.push(options.prefix)
    if (options && Array.isArray(options.prefixes)) prefixes.push(...options.prefixes)
    const unique = [...new Set(prefixes)]
    if (unique.length === 0) {
        throw new Error('matchCoremaToMusit: options.prefix or options.prefixes is required')
    }
    unique.forEach(prefix => {
        if (!/^[^:\s]+:[^:\s]+$/.test(prefix)) {
            throw new Error(`matchCoremaToMusit: prefix must look like "inst:coll", got "${prefix}"`)
        }
    })
    return unique
}

// classifies one relatedResourceID
// returns { type: 'musit', prefix, catalogNumber, key }
//      or { type: 'unparseable' | 'wrong_prefix' }
//      or { type: 'non_musit', kind }
function parseRelatedResourceID(relatedResourceID, prefixes) {
    const value = typeof relatedResourceID === 'string' ? relatedResourceID.trim() : ''
    if (value === '') return { type: 'unparseable' }
    if (/^https?:\/\//i.test(value)) return { type: 'non_musit', kind: 'external_url' }

    const urn = value.match(/^urn:catalog:([^:]+):(.+)$/)
    if (!urn) return { type: 'unparseable' }
    const institution = urn[1]
    const rest = urn[2]

    if (rest.includes('&accesspoint=')) return { type: 'non_musit', kind: 'corema_self_link' }

    const full = rest.match(/^([^:]+):(.+)$/)
    if (full) {
        const prefix = `${institution}:${full[1]}`
        if (prefixes.includes(prefix)) {
            const catalogNumber = normaliseCatalogNumber(full[2])
            if (catalogNumber === null) return { type: 'unparseable' }
            return { type: 'musit', prefix, catalogNumber, key: `${prefix}:${catalogNumber}` }
        }
    }

    const sameInstitution = prefixes.some(prefix => prefix.split(':')[0] === institution)
    if (sameInstitution) {
        return { type: full ? 'wrong_prefix' : 'unparseable' }
    }
    return { type: 'non_musit', kind: 'other_institution' }
}

// in:  musitRows     [{ catalogNumber, collectionCode, institutionCode }]
//      relationRows  [{ coreid, relatedResourceID }]   (COREMA resourcerelationship)
//      options       { prefix: 'O:V' } or { prefixes: ['O:F', 'O:L'] }
// out: see the bottom of the function
function matchCoremaToMusit(musitRows, relationRows, options) {
    const prefixes = readPrefixes(options)

    // --- MUSIT side: build keys ---
    const musitByKey = new Map()   // key -> [{ catalogNumber, key }]
    const invalidMusit = []
    for (const row of musitRows) {
        const original = row.catalogNumber
        const normalised = normaliseCatalogNumber(original)
        const prefix = `${row.institutionCode}:${row.collectionCode}`
        if (normalised === null) {
            invalidMusit.push({ musitCatalogNumber: original, reason: 'empty_catalog_number' })
        } else if (!prefixes.includes(prefix)) {
            invalidMusit.push({ musitCatalogNumber: original, reason: 'collection_not_in_prefixes', collection: prefix })
        } else {
            const key = `${prefix}:${normalised}`
            if (!musitByKey.has(key)) musitByKey.set(key, [])
            musitByKey.get(key).push({ musitCatalogNumber: original, musitKey: key, prefix })
        }
    }
    const duplicateMusitKeys = []
    for (const [key, rows] of musitByKey) {
        if (rows.length > 1) {
            duplicateMusitKeys.push({ musitKey: key, prefix: rows[0].prefix, musitCatalogNumbers: rows.map(r => r.musitCatalogNumber) })
        }
    }

    // --- COREMA side: classify links, group MUSIT links per coreid ---
    const unmatchedCorema = []
    const nonMusitLinks = []
    const musitLinksByCoreid = new Map()   // coreid -> [{ relatedResourceID, key }]
    const coreids = new Set()
    for (const row of relationRows) {
        coreids.add(row.coreid)
        const parsed = parseRelatedResourceID(row.relatedResourceID, prefixes)
        if (parsed.type === 'non_musit') {
            nonMusitLinks.push({ coreid: row.coreid, relatedResourceID: row.relatedResourceID, kind: parsed.kind })
        } else if (parsed.type === 'unparseable' || parsed.type === 'wrong_prefix') {
            unmatchedCorema.push({ coreid: row.coreid, relatedResourceID: row.relatedResourceID, reason: parsed.type })
        } else if (!musitByKey.has(parsed.key)) {
            unmatchedCorema.push({ coreid: row.coreid, relatedResourceID: row.relatedResourceID, reason: 'no_musit_record' })
        } else {
            if (!musitLinksByCoreid.has(row.coreid)) musitLinksByCoreid.set(row.coreid, [])
            musitLinksByCoreid.get(row.coreid).push({ relatedResourceID: row.relatedResourceID, key: parsed.key })
        }
    }

    // --- decide per coreid: match or ambiguous ---
    const matchesByKey = new Map()    // key -> { coreids: Set, relatedResourceIDs: Set }
    const ambiguousKeys = new Set()   // keys touched by an ambiguous link
    const ambiguous = []
    for (const [coreid, links] of musitLinksByCoreid) {
        const keys = [...new Set(links.map(link => link.key))]
        const relatedResourceIDs = [...new Set(links.map(link => link.relatedResourceID))]
        const duplicated = keys.filter(key => musitByKey.get(key).length > 1)

        if (keys.length > 1 || duplicated.length > 0) {
            ambiguous.push({
                coreid,
                relatedResourceIDs,
                musitKeys: keys,
                musitPrefixes: [...new Set(keys.map(key => musitByKey.get(key)[0].prefix))],
                musitCatalogNumbers: keys.flatMap(key => musitByKey.get(key).map(r => r.musitCatalogNumber)),
                reason: keys.length > 1 ? 'multiple_musit_keys' : 'duplicate_musit_records'
            })
            keys.forEach(key => ambiguousKeys.add(key))
            continue
        }
        const key = keys[0]
        if (!matchesByKey.has(key)) matchesByKey.set(key, { coreids: new Set(), relatedResourceIDs: new Set() })
        const entry = matchesByKey.get(key)
        entry.coreids.add(coreid)
        relatedResourceIDs.forEach(id => entry.relatedResourceIDs.add(id))
    }

    // --- MUSIT side: matched or unmatched, one entry per MUSIT row ---
    const matches = []
    const unmatchedMusit = []
    for (const [key, rows] of musitByKey) {
        const entry = matchesByKey.get(key)
        for (const row of rows) {
            if (entry) {
                matches.push({
                    musitKey: key,
                    prefix: row.prefix,
                    musitCatalogNumber: row.musitCatalogNumber,
                    coreids: [...entry.coreids],
                    relatedResourceIDs: [...entry.relatedResourceIDs]
                })
            } else {
                unmatchedMusit.push({
                    musitKey: key,
                    prefix: row.prefix,
                    musitCatalogNumber: row.musitCatalogNumber,
                    reason: ambiguousKeys.has(key) ? 'ambiguous_link' : 'no_corema_link'
                })
            }
        }
    }

    const nonMusitByKind = {}
    NON_MUSIT_KINDS.forEach(kind => { nonMusitByKind[kind] = 0 })
    nonMusitLinks.forEach(link => { nonMusitByKind[link.kind]++ })

    return {
        matches,
        unmatchedMusit,
        unmatchedCorema,   // MUSIT-prefixed links that could not be matched (one entry per link)
        ambiguous,         // one entry per coreid; these COREMA records are left out of matches (never guessed), to be fixed in COREMA
        invalidMusit,      // MUSIT rows that could not get a key
        duplicateMusitKeys,
        nonMusitLinks,     // links to BOLD, other institutions, COREMA itself: not expected to match
        stats: {
            musit: musitRows.length,
            corema: coreids.size,
            matched: matches.length,
            unmatchedMusit: unmatchedMusit.length,
            unmatchedCorema: unmatchedCorema.length,
            ambiguous: ambiguous.length,
            invalidMusit: invalidMusit.length,
            duplicateMusitKeys: duplicateMusitKeys.length,
            relationRows: relationRows.length,
            nonMusitLinks: nonMusitByKind
        }
    }
}

// COREMA holds fungi and lichens in one database, MUSIT has one file for each.
// Splits the MUSIT-side lists by prefix (O:F, O:L) so each match goes to its own MUSIT file.
// COREMA-side lists (ambiguous, unmatchedCorema) belong to the one COREMA database and are not split.
function splitByPrefix(result, prefixes) {
    const parts = {}
    for (const prefix of prefixes) {
        parts[prefix] = {
            matches: result.matches.filter(item => item.prefix === prefix),
            unmatchedMusit: result.unmatchedMusit.filter(item => item.prefix === prefix),
            duplicateMusitKeys: result.duplicateMusitKeys.filter(item => item.prefix === prefix)
        }
    }
    return parts
}

module.exports = {
    matchCoremaToMusit,
    splitByPrefix,
    normaliseCatalogNumber,
    parseCoremaCatalogNumber,
    parseRelatedResourceID
}
