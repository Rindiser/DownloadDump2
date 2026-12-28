# DownloadDump
This program downloads and prepares the data files for the [NHM-portal project](https://github.com/gunnhilm/NHM-portaler-2).

## Instalation

### Node
Make sure you have [NodeJS](https://nodejs.org/en/) installed.

Download the portal to a folder on your computer. In a console window form the "DownloadDump" folder run npm -i

## Run the program

In a console window form the "DownloadDump" folder run "npm run main" to download the files, stitch MUSIT and COREMA, and copy the result to the portal. "npm run stitch" only stitches (to output/nhm), "npm test" runs the tests.

## Changing the files that are downloaded

The file "DownloadDump\src\utils\fileList.json" defines which files that are downloaded, change or add to this to download other files.

