// Turns the result of matchCoremaToMusit into report rows: all problems, and the COREMA records that have to be fixed in COREMA.
// Pure functions, no file access.

const clean = value => String(value ?? '').replace(/[\t\r\n]+/g, ' ')

function problemRows(result) {
    const rows = []
    for (const item of result.unmatchedCorema) {
        rows.push({ problem: `unmatched_corema:${item.reason}`, coreid: item.coreid, relatedResourceIDs: item.relatedResourceID })
    }
    for (const item of result.ambiguous) {
        rows.push({
            problem: `ambiguous:${item.reason}`,
            coreid: item.coreid,
            relatedResourceIDs: item.relatedResourceIDs.join(' | '),
            musitKeys: item.musitKeys.join(' | '),
            musitCatalogNumbers: item.musitCatalogNumbers.join(' | ')
        })
    }
    for (const item of result.duplicateMusitKeys) {
        rows.push({ problem: 'duplicate_musit_key', musitKeys: item.musitKey, musitCatalogNumbers: item.musitCatalogNumbers.join(' | ') })
    }
    for (const item of result.invalidMusit) {
        rows.push({ problem: `invalid_musit:${item.reason}`, musitCatalogNumbers: item.musitCatalogNumber, musitKeys: item.collection })
    }
    return rows
}

const FIX_HINT = {
    'ambiguous:multiple_musit_keys': ['COREMA', 'this record links to more than one MUSIT record; keep one link'],
    'ambiguous:duplicate_musit_records': ['MUSIT', 'MUSIT has more than one record with this catalogue number once suffix and leading zeros are removed'],
    'unmatched_corema:wrong_prefix': ['COREMA', 'link has the right institution but a collection prefix that is not in this collection'],
    'unmatched_corema:no_musit_record': ['COREMA', 'no MUSIT record has this catalogue number (typo, or the MUSIT record was deleted)'],
    'unmatched_corema:unparseable': ['COREMA', 'relatedResourceID is not a valid urn:catalog:<institution>:<collection>:<number>']
}

// one row per COREMA record that was skipped, with the COREMA catalogue number so it can be found and fixed in COREMA
function errorRows(problems) {
    return problems
        .filter(p => p.coreid && FIX_HINT[p.problem])
        .map(p => ({
            coremaCatalogNumber: p.coremaCatalogNumber,
            coreid: p.coreid,
            error: p.problem,
            fixIn: FIX_HINT[p.problem][0],
            whatIsWrong: FIX_HINT[p.problem][1],
            relatedResourceIDs: p.relatedResourceIDs,
            musitCatalogNumbers: p.musitCatalogNumbers
        }))
}

const problemColumns = ['problem', 'coreid', 'coremaCatalogNumber', 'relatedResourceIDs', 'musitKeys', 'musitCatalogNumbers']
const errorColumns = ['coremaCatalogNumber', 'coreid', 'error', 'fixIn', 'whatIsWrong', 'relatedResourceIDs', 'musitCatalogNumbers']

module.exports = { problemRows, errorRows, problemColumns, errorColumns }
