const fetch = require('node-fetch');
const fs = require('fs')
const fsp = fs.promises
const path = require('path');
const AdmZip = require('adm-zip');
const chalk = require('chalk');
const streamPipeline = require('util').promisify(require('stream').pipeline)

// making the path dynamic so that we easyly can swap between prod and test
const prodOrTest = require('./prodOrTest')
const basePath = prodOrTest()

function combinePath(basePath, filePath) {
    const fullPath = path.join(basePath, filePath);
    const module = require(fullPath);
    return module;
  }
const fileListNhm = combinePath(basePath, '/utils/fileListNhm');
const fileListTmu = combinePath(basePath, '/utils/fileListTmu');
const fileListUm = combinePath(basePath, '/utils/fileListUm');
const fileListNbh = combinePath(basePath, '/utils/fileListNbh');



const grandParentDirectory = path.join(__dirname, '../../');
// where the COREMA download process puts <akronym>/<akronym>.zip; COREMA_ZIPS overrides the default
const pathToCoremaDumps = process.env.COREMA_ZIPS || path.join(__dirname, '../../../', 'coremaDumper/')
const pathToCoremaDumpsForPortal = path.join(grandParentDirectory, 'coremaDumper_forPortal/')
const pathToMusitDumps = path.join(grandParentDirectory, 'musitDumps/')
const loanPath = path.join(basePath, '/data/nhm/');

const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000
// sources in the file lists that are not downloaded as a single IPT/MUSIT zip
const NON_IPT_SOURCES = new Set(['musit', 'corema', 'journals', 'archive', 'loans'])


// Function to create directories based on the museum array
function makeFolders(basePath) {
    const museum = ['nhm', 'tmu', 'um', 'nbh'];
    const subFolder = 'data'
    museum.forEach(museumName => {
        const dirPath = path.join(basePath, subFolder, museumName);
        try {
            fs.mkdirSync(dirPath, { recursive: true });
        } catch (error) {
            console.error(`Error creating directory for ${museumName}: ${error}`);
        }
    });
    fs.mkdirSync(pathToMusitDumps, { recursive: true });
}


// Several IPT entries share zipFileName ("occurrence"), so the cached zip
// (and its ETag) must be unique per entry. MUSIT zip names are already unique.
function cachedZipPath(file) {
    const zipName = file.source === 'musit' || file.source === 'loans'
        ? file.zipFileName
        : `${file.zipFileName}_${file.name}`
    return path.join(pathToMusitDumps, `${zipName}.zip`)
}

function readCacheMeta(metaPath, url) {
    try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
        return meta.url === url ? meta : null
    } catch (error) {
        return null
    }
}

async function looksLikeZip(filePath) {
    const handle = await fsp.open(filePath, 'r')
    try {
        const { bytesRead, buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0)
        return bytesRead === 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
    } finally {
        await handle.close()
    }
}

// Downloads url to zipPath. Uses ETag / Last-Modified from the previous download
// to skip unchanged files. The existing zip is only replaced by a complete,
// valid download.
// returns 'downloaded' or 'cached'
async function downloadZip(url, zipPath) {
    if (!url) {
        throw new Error('no url given')
    }
    const metaPath = zipPath + '.meta.json'
    const tmpPath = zipPath + '.part'
    const headers = {}

    const cached = fs.existsSync(zipPath) ? readCacheMeta(metaPath, url) : null
    if (cached && cached.etag) headers['If-None-Match'] = cached.etag
    if (cached && cached.lastModified) headers['If-Modified-Since'] = cached.lastModified

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS)
    try {
        const response = await fetch(url, { headers, signal: controller.signal })
        if (response.status === 304) {
            return 'cached'
        }
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} ${response.statusText} from ${url}`)
        }
        await streamPipeline(response.body, fs.createWriteStream(tmpPath))
        if (!await looksLikeZip(tmpPath)) {
            throw new Error(`response from ${url} is not a zip file`)
        }
        await fsp.rename(tmpPath, zipPath)
        await fsp.writeFile(metaPath, JSON.stringify({
            url,
            etag: response.headers.get('etag'),
            lastModified: response.headers.get('last-modified'),
            downloaded: new Date().toISOString()
        }))
        return 'downloaded'
    } catch (error) {
        await fsp.rm(tmpPath, { force: true })
        if (error.name === 'AbortError') {
            throw new Error(`download timed out after ${DOWNLOAD_TIMEOUT_MS / 60000} min: ${url}`)
        }
        throw error
    } finally {
        clearTimeout(timer)
    }
}

// extracts everything, overwrite = true
function extractZip(zipPath, targetDir) {
    new AdmZip(zipPath).extractAllTo(targetDir, true)
}

async function moveFile(oldName, newName, { optional = false } = {}) {
    try {
        try {
            await fsp.rename(oldName, newName)
        } catch (error) {
            if (error.code !== 'EXDEV') throw error
            await fsp.copyFile(oldName, newName)
            await fsp.unlink(oldName)
        }
        console.log(chalk.green('Rename complete to ') + newName)
    } catch (error) {
        if (optional && error.code === 'ENOENT') return
        throw new Error(`could not move ${oldName} to ${newName}: ${error.message}`)
    }
}

// rename files to include collection-name in file-name
// in: object from filelist
async function makeFileNames (zipFile, museum) {

    const oldPath = pathToMusitDumps
    const newPath = path.join(basePath, 'data', museum)

    //hvorfor har vi ikke med _stitched her?
    if (zipFile.occurrenceFileSuffix.includes('occurrence')) {

        const oldName = path.join(oldPath, zipFile.zipFileName, zipFile.zipFileName + ".txt")
        const newName = path.join(newPath, zipFile.name + "_occurrence.txt")
        await moveFile(oldName, newName)

        if (zipFile.source === "musit") {
            const mediaOldName = path.join(oldPath, zipFile.zipFileName, zipFile.zipFileName + zipFile.mediaFile + ".txt")
            const mediaNewName = path.join(newPath, zipFile.name + "_media.txt")
            await moveFile(mediaOldName, mediaNewName, { optional: true })
        }
    } else {
        console.log(`${zipFile.name}: suffix ${zipFile.occurrenceFileSuffix}, files kept in ${path.join(oldPath, zipFile.zipFileName)} for stitching`)
    }
}


// Runs handler for each entry. One failing entry does not stop the others.
async function processEntries(entries, handler) {
    const result = { downloaded: 0, cached: 0, failed: [] }
    for (const file of entries) {
        try {
            const status = await handler(file)
            result[status]++
        } catch (error) {
            console.log(chalk.red(`Failed: ${file.name || file.source}: `) + error.message)
            result.failed.push({ name: file.name || file.source, error: error.message })
        }
    }
    return result
}

function logSummary(label, result) {
    const failed = result.failed.length
    const line = `${label}: ${result.downloaded} downloaded, ${result.cached} unchanged, ${failed} failed`
    console.log(failed ? chalk.red(line) : chalk.green(line))
    result.failed.forEach(f => console.log(chalk.red(`  - ${f.name}: ${f.error}`)))
}

async function downloadAndExtract(file, museum) {
    const zipPath = cachedZipPath(file)
    const status = await downloadZip(file.url, zipPath)
    console.log(`${file.name}: ${status === 'cached' ? 'not modified, using cached zip' : 'downloaded'}`)
    extractZip(zipPath, path.join(pathToMusitDumps, file.zipFileName))
    await makeFileNames(file, museum)
    return status
}

function assertFileList(fileList) {
    if (!fileList || fileList.length === 0) {
        throw new Error("File list is empty or not provided.");
    }
}


// Hovedfunksjon
// download the musitfiles (and loans) and unzip
async function download (fileList) {
    assertFileList(fileList)
    const museum = fileList[0].filMetadata.museum
    console.log('vi laster ned data for: ' + museum)

    const entries = fileList.slice(1).filter(file => file.source === "musit" || file.source === "loans")
    const result = await processEntries(entries, async (file) => {
        if (file.source === "loans") {
            const zipPath = path.join(pathToMusitDumps, 'NHM_loans.zip')
            const status = await downloadZip(file.url, zipPath)
            // move the files to the datafolder while extracting
            extractZip(zipPath, loanPath)
            return status
        }
        return downloadAndExtract(file, museum)
    })
    logSummary(`MUSIT ${museum}`, result)
    return result
}


// Hovedfunksjon II
// the coremafiles are downloaded by another process into coremaDumper/<akronym>/<akronym>.zip
// here they are unzipped into the local coremaDumper_forPortal folder
async function downloadCorema (fileList) {
    assertFileList(fileList)
    console.log('downloadCorema-files')

    const entries = fileList.slice(1).filter(file => file.source === "corema")
    const result = await processEntries(entries, async (file) => {
        if (!file.akronym) {
            throw new Error('missing akronym in file list')
        }
        const zipPath = path.join(pathToCoremaDumps, file.akronym, file.akronym + '.zip')
        if (!fs.existsSync(zipPath)) {
            throw new Error(`zip file not found: ${zipPath}`)
        }
        extractZip(zipPath, path.join(pathToCoremaDumpsForPortal, file.akronym))
        console.log(`${file.name}: unzipped ${zipPath}`)
        return 'downloaded'
    })
    logSummary('COREMA unzip', result)
    return result
}


function isIptEntry(file) {
    if (NON_IPT_SOURCES.has(file.source) || !file.url) return false
    try {
        return new URL(file.url).hostname.startsWith('ipt.')
    } catch (error) {
        return false
    }
}

async function downloadIPT(fileList) {
    assertFileList(fileList)
    const museum = fileList[0].filMetadata.museum

    const entries = fileList.slice(1).filter(isIptEntry)
    const result = await processEntries(entries, (file) => {
        console.log('vi laster ned ' + chalk.green('IPT') + ' data for: ' + file.name)
        return downloadAndExtract(file, museum)
    })
    logSummary(`IPT ${museum}`, result)
    return result
}


async function getFilesAllMuseum() {
    const results = []
    try {
        makeFolders(basePath)
        results.push(await download(fileListUm))
        results.push(await download(fileListTmu))
        results.push(await download(fileListNbh))
        results.push(await downloadIPT(fileListNbh))
        results.push(await download(fileListNhm))
        results.push(await downloadIPT(fileListNhm))
        results.push(await downloadCorema(fileListNhm))

    } catch (error) {
        console.log(error);
    }
    return results
}

// only run on its own when started directly (npm run fe), not when required by another module
if (require.main === module) {
    getFilesAllMuseum().then(results => {
        if (results.some(result => result.failed.length > 0)) process.exitCode = 1
    })
}

module.exports = {
    getFilesAllMuseum,
    download,
    downloadIPT,
    downloadCorema,
    downloadZip,
    makeFileNames
}
