// main file
// 1. downloads the dumps
// 2. stitches MUSIT and COREMA for vascular plants, entomology, fungi and lichens, and writes the COREMA-only
//    collections (birds, fish and so on) (utils/match/runStitch.js)
// 3. copies the files to the portal only if all of them pass validation

const path = require('path')
const fetchApp = require('./fetchApp')
const stitch = require('./utils/match/runStitch')
const prodOrTest = require('./prodOrTest')

async function downloadAndProcessDumps () {
    try {
        await fetchApp.getFilesAllMuseum()

        const result = await stitch.run()
        if (result.valid) {
            const published = stitch.publish(result.outDir, path.join(prodOrTest(), 'data/nhm'), result.logs)
            console.log(`stitch: ${published.length} files copied to the portal`)
        } else {
            console.log('stitch FAILED validation: nothing was copied to the portal, see output/nhm/stitch_report.json')
            process.exitCode = 1
        }
        process.exit()
    } catch (error) {
       console.log(error);
       process.exitCode = 1
    }
}

downloadAndProcessDumps()
