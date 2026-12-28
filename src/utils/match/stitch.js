// Pure functions that build the stitched rows from MUSIT records, COREMA items and the result of matchCoremaToMusit.
// No file or database access. COREMA values never replace a MUSIT value: they go in their own columns.
const { parseCoremaCatalogNumber, parseRelatedResourceID } = require('./matchCoremaMusit')

const SEP = ' | '

// first 39 columns of the MUSIT-based file, all from the MUSIT dump (modified is written as musitModified)
const MUSIT_COLUMNS = [
    'basisOfRecord', 'catalogNumber', 'scientificName', 'institutionCode', 'collectionCode', 'scientificNameAuthorship',
    'kingdom', 'phylum', 'class', 'order', 'family', 'genus', 'specificEpithet', 'infraspecificEpithet', 'identifiedBy',
    'identificationQualifier', 'dateIdentified', 'typeStatus', 'recordNumber', 'fieldNumber', 'recordedBy', 'eventDate',
    'continent', 'country', 'stateProvince', 'county', 'locality', 'decimalLongitude', 'decimalLatitude',
    'coordinateUncertaintyInMeters', 'verbatimElevation', 'verbatimDepth', 'habitat', 'associatedMedia',
    'CreativeCommonsLicense', 'ArtObsID'
]

// one value per COREMA item, joined in the same item order in every one of these columns
const ITEM_COLUMNS = [
    'materialSampleType', 'preservationType', 'preparationType', 'preparationMaterials', 'preparedBy', 'preparationDate',
    'geneticAccessionNumber', 'BOLDProcessID', 'concentration', 'concentrationUnit'
]

// output column -> COREMA simpledwc field; a value that differs between items shows all distinct values
const MUSIT_FILE_SCALARS = {
    rightsHolder: 'rightsHolder', coremaBasisOfRecord: 'basisOfRecord', informationWithheld: 'informationWithheld',
    preparations: 'preparations', coremaRecordNumber: 'recordNumber', coremaRecordedBy: 'recordedBy',
    coremaEventDate: 'eventDate', coremaCountry: 'country', coremaProvince: 'stateProvince', coremaCounty: 'county',
    coremaLocality: 'locality', coremaElevation: 'minimumElevationInMeters', coremaLat: 'decimalLatitude',
    coremaLong: 'decimalLongitude', coremaIdentificationQualifier: 'identificationQualifier',
    coremaTypeStatus: 'typeStatus', coremaIdentifiedBy: 'identifiedBy', coremaDateIdentified: 'dateIdentified',
    coremaScientificName: 'scientificName', coremaGenus: 'genus', coremaSpecificEpithet: 'specificEpithet'
}

const MUSIT_FILE_COLUMNS = [].concat(
    MUSIT_COLUMNS,
    ['relatedResourceID', 'coreid', 'musitModified', 'itemID', 'organismID', 'RelCatNo', 'RelCleanCatNo',
        'rightsHolder', 'coremaBasisOfRecord', 'informationWithheld', 'preparations', 'materialSampleType', 'coremaModified',
        'preservationType', 'preparationType', 'preparationMaterials', 'preparedBy', 'preparationDate',
        'geneticAccessionNumber', 'BOLDProcessID', 'concentration', 'concentrationUnit',
        'coremaRecordNumber', 'coremaRecordedBy', 'coremaEventDate', 'coremaCountry', 'coremaProvince', 'coremaCounty',
        'coremaLocality', 'coremaElevation', 'coremaLat', 'coremaLong', 'coremaIdentificationQualifier',
        'coremaTypeStatus', 'coremaIdentifiedBy', 'coremaDateIdentified', 'coremaScientificName', 'coremaGenus',
        'coremaSpecificEpithet']
)

// COREMA-based file: one row per organism, MUSIT data added
const DNA_FILE_SCALARS = [
    'institutionCode', 'collectionCode', 'cleanCatalogNumber', 'rightsHolder', 'informationWithheld', 'basisOfRecord',
    'recordedBy', 'preparations', 'eventDate', 'country', 'stateProvince', 'county', 'locality', 'decimalLatitude',
    'decimalLongitude', 'identificationQualifier', 'typeStatus', 'identifiedBy', 'dateIdentified', 'scientificName',
    'order', 'family', 'genus', 'specificEpithet', 'infraspecificEpithet', 'scientificNameAuthorship'
]
const DNA_FILE_COLUMNS = [
    'itemID', 'organismID', 'institutionCode', 'collectionCode', 'fullCatalogNumber', 'catalogNumber', 'rightsHolder',
    'informationWithheld', 'basisOfRecord', 'recordedBy', 'preparations', 'eventDate', 'country', 'stateProvince', 'county',
    'locality', 'decimalLatitude', 'decimalLongitude', 'identificationQualifier', 'typeStatus', 'identifiedBy',
    'dateIdentified', 'scientificName', 'order', 'family', 'genus', 'specificEpithet', 'infraspecificEpithet',
    'scientificNameAuthorship', 'preservationType', 'preparationType', 'preparationMaterials', 'preparedBy',
    'preparationDate', 'geneticAccessionNumber', 'BOLDProcessID', 'materialSampleType', 'concentration',
    'concentrationUnit', 'relatedResourceID', 'coremaModified', 'musitBasisOfRecord', 'musitCollectionCode', 'RelCatNo',
    'musitModified', 'RelCleanCatNo'
]

// COREMA-only collections (birds, fish and so on): one row per organism, no MUSIT data
const COREMA_ONLY_SCALARS = [
    'materialSampleID', 'institutionCode', 'collectionCode', 'rightsHolder', 'informationWithheld', 'recordedBy', 'sex',
    'lifeStage', 'preparations', 'disposition', 'eventDate', 'country', 'stateProvince', 'county', 'locality',
    'minimumElevationInMeters', 'decimalLatitude', 'decimalLongitude', 'identificationQualifier', 'identifiedBy',
    'dateIdentified', 'typeStatus', 'scientificName', 'order', 'family', 'genus', 'specificEpithet', 'infraspecificEpithet',
    'taxonRank', 'scientificNameAuthorship'
]
const COREMA_ONLY_COLUMNS = [
    'itemID', 'organismID', 'materialSampleID', 'institutionCode', 'collectionCode', 'fullCatalogNumber', 'catalogNumber',
    'rightsHolder', 'coremaBasisOfRecord', 'informationWithheld', 'recordedBy', 'sex', 'lifeStage', 'preparations',
    'disposition', 'eventDate', 'country', 'stateProvince', 'county', 'locality', 'minimumElevationInMeters',
    'decimalLatitude', 'decimalLongitude', 'identificationQualifier', 'identifiedBy', 'dateIdentified', 'typeStatus',
    'scientificName', 'order', 'family', 'genus', 'specificEpithet', 'infraspecificEpithet', 'taxonRank',
    'scientificNameAuthorship', 'preservationType', 'preparationType', 'preparationMaterials', 'preparedBy',
    'preparationDate', 'geneticAccessionNumber', 'BOLDProcessID', 'materialSampleType', 'concentration',
    'concentrationUnit', 'associatedMedia'
]

const text = value => String(value ?? '').trim()
const distinct = values => [...new Set(values.map(text).filter(Boolean))]
const joinDistinct = (values, separator = SEP) => distinct(values).join(separator)
// one value per item, empty positions kept so the columns line up (the portal splits every column on ' | ' and reads
// position i for item i, so a column with 3 items must always have 3 positions, also when they are all empty)
const joinAligned = values => values.length === 1 ? text(values[0]) : values.map(text).join(SEP)
const latest = values => distinct(values).sort().pop() || ''
const byCatalogNumber = (a, b) => a.fullCatalogNumber.localeCompare(b.fullCatalogNumber, 'en', { numeric: true })

// simple: a row of COREMA simpledwc
// extensions: { preservation, preparation, amplification, materialsample }, each an array of the rows with this coreid
// several rows in one extension (e.g. several GenBank numbers) are joined with ', ' inside the item's own value
function buildItem(simple, extensions = {}) {
    const preservation = extensions.preservation || []
    const preparation = extensions.preparation || []
    const amplification = extensions.amplification || []
    const materialsample = extensions.materialsample || []
    const parsed = parseCoremaCatalogNumber(simple.catalogNumber)
    const pick = (rows, field) => joinDistinct(rows.map(row => row[field]), ', ')
    return Object.assign({}, simple, {
        itemID: simple.occurrenceID,
        fullCatalogNumber: text(simple.catalogNumber),
        cleanCatalogNumber: parsed ? parsed.number : '',
        preservationType: pick(preservation, 'preservationType'),
        preparationType: pick(preparation, 'preparationType'),
        preparationMaterials: pick(preparation, 'preparationMaterials'),
        preparedBy: pick(preparation, 'preparedBy'),
        preparationDate: pick(preparation, 'preparationDate'),
        geneticAccessionNumber: pick(amplification, 'geneticAccessionNumber'),
        BOLDProcessID: pick(amplification, 'BOLDProcessID'),
        materialSampleType: pick(materialsample, 'materialSampleType'),
        concentration: pick(materialsample, 'concentration'),
        concentrationUnit: pick(materialsample, 'concentrationUnit')
    })
}

// musitRecord: row of the MUSIT dump (modified included); match: entry from matchCoremaToMusit().matches or undefined
// itemsById: Map itemID -> item (buildItem)
// returns { row, missingItems } where missingItems are matched coreids that are not in COREMA simpledwc
function buildMusitFileRow(musitRecord, match, itemsById) {
    const row = {}
    MUSIT_COLUMNS.forEach(column => { row[column] = text(musitRecord[column]) })
    row.musitModified = text(musitRecord.modified)
    let missingItems = 0
    if (match) {
        const items = []
        for (const coreid of match.coreids) {
            const item = itemsById.get(coreid)
            if (item) items.push(item)
            else missingItems++
        }
        items.sort(byCatalogNumber)
        row.relatedResourceID = joinDistinct(match.relatedResourceIDs)
        row.coreid = items.map(item => item.itemID).join(SEP)
        row.itemID = row.coreid
        row.organismID = joinDistinct(items.map(item => item.organismID))
        row.RelCatNo = items.map(item => item.fullCatalogNumber).join(SEP)
        row.RelCleanCatNo = items.map(item => item.cleanCatalogNumber).join(SEP)
        ITEM_COLUMNS.forEach(column => { row[column] = joinAligned(items.map(item => item[column])) })
        for (const [column, field] of Object.entries(MUSIT_FILE_SCALARS)) {
            row[column] = joinDistinct(items.map(item => item[field]))
        }
        row.coremaModified = latest(items.map(item => item.modified))
    }
    return { row, missingItems }
}

// items: all COREMA items of one organism
// musitByCoreid: Map coreid -> { musitCollectionCode, musitCatalogNumber, musitBasisOfRecord, musitModified }
// linksByCoreid: Map coreid -> [relatedResourceID] (every link of the item)
// prefixes: the collection prefixes, e.g. ['O:F', 'O:L']; links that are not MUSIT links (BOLD, COREMA itself, other institutions) are left out
function buildDnaFileRow(items, musitByCoreid, linksByCoreid, prefixes) {
    const sorted = items.slice().sort(byCatalogNumber)
    const row = {}
    row.itemID = sorted.map(item => item.itemID).join(SEP)
    row.organismID = joinDistinct(sorted.map(item => item.organismID))
    row.fullCatalogNumber = sorted.map(item => item.fullCatalogNumber).join(SEP)
    DNA_FILE_SCALARS.forEach(field => { row[field] = joinDistinct(sorted.map(item => item[field])) })
    row.catalogNumber = row.cleanCatalogNumber
    delete row.cleanCatalogNumber
    ITEM_COLUMNS.forEach(column => { row[column] = joinAligned(sorted.map(item => item[column])) })
    row.coremaModified = latest(sorted.map(item => item.modified))

    const links = sorted.flatMap(item => linksByCoreid.get(item.itemID) || [])
    row.relatedResourceID = joinDistinct(links.filter(link => parseRelatedResourceID(link, prefixes).type !== 'non_musit'))

    // one entry per distinct MUSIT record, in the same order in every musit column
    const musitRecords = []
    const seen = new Set()
    for (const item of sorted) {
        const info = musitByCoreid.get(item.itemID)
        if (!info) continue
        const key = `${info.musitCollectionCode}:${info.musitCatalogNumber}`
        if (seen.has(key)) continue
        seen.add(key)
        musitRecords.push(info)
    }
    row.musitBasisOfRecord = joinAligned(musitRecords.map(info => info.musitBasisOfRecord))
    row.musitCollectionCode = joinAligned(musitRecords.map(info => info.musitCollectionCode))
    row.RelCatNo = joinAligned(musitRecords.map(info => info.musitCatalogNumber))
    row.musitModified = joinAligned(musitRecords.map(info => info.musitModified))
    row.RelCleanCatNo = '' // the portal reads RelCleanCatNo as one value per COREMA item, so it is not used for the MUSIT number here
    return { row, matchedMusitRecords: musitRecords.length }
}

// items: all COREMA items of one organism (buildItem)
// mediaByCoreid: Map coreid -> [identifier of every multimedia row of the item]
// an item without preparationType gets its basisOfRecord, as before
function buildCoremaOnlyRow(items, mediaByCoreid = new Map()) {
    const sorted = items.slice().sort(byCatalogNumber)
    const row = {}
    row.itemID = sorted.map(item => item.itemID).join(SEP)
    row.organismID = joinDistinct(sorted.map(item => item.organismID))
    row.fullCatalogNumber = sorted.map(item => item.fullCatalogNumber).join(SEP)
    row.catalogNumber = joinDistinct(sorted.map(item => item.cleanCatalogNumber))
    COREMA_ONLY_SCALARS.forEach(field => { row[field] = joinDistinct(sorted.map(item => item[field])) })
    row.coremaBasisOfRecord = joinDistinct(sorted.map(item => item.basisOfRecord))
    ITEM_COLUMNS.forEach(column => {
        const values = column === 'preparationType'
            ? sorted.map(item => text(item.preparationType) || text(item.basisOfRecord))
            : sorted.map(item => item[column])
        row[column] = joinAligned(values)
    })
    row.associatedMedia = joinDistinct(sorted.flatMap(item => mediaByCoreid.get(item.itemID) || []))
    return row
}

module.exports = {
    COREMA_ONLY_COLUMNS, buildCoremaOnlyRow,
    SEP, MUSIT_COLUMNS, ITEM_COLUMNS, MUSIT_FILE_COLUMNS, DNA_FILE_COLUMNS,
    buildItem, buildMusitFileRow, buildDnaFileRow
}
