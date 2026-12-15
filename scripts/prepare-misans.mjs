/* eslint @typescript-eslint/explicit-function-return-type: off -- Local build script. */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'

const directory = 'src/renderer/public/fonts'
const archiveUrl = 'https://hyperos.mi.com/font-download/MiSans.zip'
const fonts = [
  ['MiSans-Regular.woff2', 'd704c1a932c0bd7e8a071d276cd81c0ed0c9fecfa26ac234f4bed0559fe1cb2d'],
  ['MiSans-Semibold.woff2', '78227c6ec59566785c65ac0b5312328bfa2f879918f3d7403725785615a9a8f6']
]

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const ready = await Promise.all(fonts.map(async ([name, expected]) => {
  try {
    return digest(await readFile(join(directory, name))) === expected
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}))

if (ready.some((available) => !available)) {
  console.log('Downloading the official MiSans app fonts from Xiaomi.')
  const response = await fetch(archiveUrl, { signal: AbortSignal.timeout(300_000) })
  if (!response.ok) throw new Error(`MiSans download failed (HTTP ${response.status}).`)
  const archive = await JSZip.loadAsync(await response.arrayBuffer())
  const verifiedFonts = await Promise.all(fonts.map(async ([name, expected]) => {
    const entry = archive.file(`MiSans/woff2/${name}`)
    if (!entry) throw new Error(`MiSans archive is missing ${name}.`)
    const bytes = await entry.async('nodebuffer')
    if (digest(bytes) !== expected) throw new Error(`MiSans checksum does not match for ${name}.`)
    return [name, bytes]
  }))
  await mkdir(directory, { recursive: true })
  for (const [name, bytes] of verifiedFonts) await writeFile(join(directory, name), bytes)
}
