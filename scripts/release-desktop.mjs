/* eslint-disable @typescript-eslint/explicit-function-return-type -- Node release script. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const repo = 'poopoo5194379/LiftInk'
const workflow = 'actions/workflows/desktop-preview.yml'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const tag = `v${version}`
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const commit = git('rev-parse', 'HEAD')
const origin = git('remote', 'get-url', '--push', 'origin')
if (![`https://github.com/${repo}.git`, `git@github.com:${repo}.git`].includes(origin)) {
  throw new Error('Check the LiftInk origin before publishing.')
}
if (!/^\d+\.\d+\.\d+$/.test(version) || git('status', '--porcelain')) {
  throw new Error('Commit the release version and changes before publishing.')
}

// Keep the credential out of process arguments and logs.
const credential = execFileSync('git', ['credential', 'fill'], {
  input: 'protocol=https\nhost=github.com\n\n',
  encoding: 'utf8'
})
const token = credential.match(/^password=(.+)$/m)?.[1]
if (!token) throw new Error('A GitHub credential is required to dispatch the build.')

function github(path, body) {
  const options = body
    ? ['-H', 'Content-Type: application/json', '--data', JSON.stringify(body)]
    : ['--retry', '4', '--retry-all-errors', '--retry-delay', '3']
  const output = execFileSync(
    'curl',
    [
      '--silent',
      '--show-error',
      '--fail',
      '--connect-timeout',
      '15',
      '--max-time',
      '45',
      '--config',
      '-',
      ...options,
      `https://api.github.com/repos/${repo}/${path}`
    ],
    {
      input: `header = "Authorization: Bearer ${token}"\n`,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024
    }
  )
  return output.trim() ? JSON.parse(output) : null
}

const runs = () =>
  github(`${workflow}/runs?branch=main&event=workflow_dispatch&head_sha=${commit}`).workflow_runs
const released = github('releases?per_page=100').find((entry) => entry.tag_name === tag)
if (!released) {
  if (git('ls-remote', 'origin', `refs/tags/${tag}`)) {
    throw new Error(`${tag} already exists. Check the release before retrying.`)
  }
  execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], { stdio: 'inherit' })
  execFileSync(process.execPath, ['scripts/check-note-fullscreen.mjs'], { stdio: 'inherit' })
  if (git('status', '--porcelain') || git('rev-parse', 'HEAD') !== commit) {
    throw new Error('The checkout changed during verification.')
  }
  git('push', 'origin', `${commit}:refs/heads/main`)
  const previous = runs()
  let run = previous.find((entry) => entry.status !== 'completed')
  if (!run) {
    // Retry only connection failures that occur before the POST is sent.
    for (let attempt = 0; ; attempt++) {
      try {
        github(`${workflow}/dispatches`, { ref: 'main', inputs: { publish: 'true' } })
        break
      } catch (error) {
        if (attempt >= 4 || ![6, 7, 35].includes(error.status)) throw error
        await delay(3000)
      }
    }
    for (let attempt = 0; !run && attempt < 12; attempt++) {
      await delay(5000)
      run = runs().find((entry) => !previous.some((old) => old.id === entry.id))
    }
  }
  if (!run) throw new Error('No matching workflow run found. Check GitHub Actions.')
  console.log(run.html_url)
  const deadline = Date.now() + 40 * 60_000
  while (run.status !== 'completed' && Date.now() < deadline) {
    await delay(30_000)
    run = github(`actions/runs/${run.id}`)
  }
  if (run.conclusion !== 'success') throw new Error(`Check the build at ${run.html_url}`)
}

const release = github(`releases/tags/${tag}`)
const refs = git('ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`)
if (release.draft || !refs.split('\n').some((line) => line.startsWith(commit + '\t'))) {
  throw new Error(`Published tag ${tag} does not match the verified commit.`)
}
for (const suffix of ['setup.exe', 'mac-arm64.dmg', 'mac-x64.dmg']) {
  const name = `LiftInk-${version}-${suffix}`
  const asset = release.assets.find((entry) => entry.name === name)
  if (asset?.state !== 'uploaded' || !asset.size) throw new Error(`Missing installer: ${name}`)
  console.log(asset.browser_download_url)
  if (process.platform === 'win32' && suffix === 'setup.exe') {
    const dir = `dist/release-${version}`
    const file = `${dir}/${name}`
    const matches = (file) =>
      'sha256:' + createHash('sha256').update(readFileSync(file)).digest('hex') === asset.digest
    mkdirSync(dir, { recursive: true })
    if (!existsSync(file) || !matches(file)) {
      execFileSync('curl', [
        '-fsSL',
        '--retry',
        '4',
        '--retry-all-errors',
        '--connect-timeout',
        '15',
        '--max-time',
        '300',
        '-o',
        file + '.part',
        asset.browser_download_url
      ])
      if (!matches(file + '.part')) throw new Error('Installer SHA-256 mismatch.')
      renameSync(file + '.part', file)
    }
    console.log('Verified ' + file)
  }
}
