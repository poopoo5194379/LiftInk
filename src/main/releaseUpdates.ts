import { net, shell } from 'electron'
import type { ReleaseUpdate } from '../shared/editor'
import { desktopRelease } from '../shared/release'

const repository = 'poopoo5194379/LiftInk'
const releasesPage = `https://github.com/${repository}/releases`
const releasesApi = `https://api.github.com/repos/${repository}/releases?per_page=100`
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const versionOrder = new Intl.Collator('en', { numeric: true })
const assetOrigins = new Set(['https://release-assets.githubusercontent.com', 'https://objects.githubusercontent.com'])
type DesktopRelease = NonNullable<ReturnType<typeof desktopRelease>>
const installerName = (target: DesktopRelease, version: string, portable: boolean): string =>
  target === 'win-x64' ? `LiftInk-${version}-${portable ? 'Windows-x64' : 'setup'}.exe` : `LiftInk-${version}-${target}.dmg`
const releaseAssetUrl = (target: DesktopRelease, version: string, portable: boolean): string =>
  `${releasesPage}/download/v${version}/${installerName(target, version, portable)}`

export const isPortable = (): boolean => process.platform === 'win32' && Boolean(process.env['PORTABLE_EXECUTABLE_FILE'])

function currentTarget(): DesktopRelease {
  const target = desktopRelease(process.platform, process.arch)
  if (!target) throw new Error('当前系统没有适用的安装包')
  return target
}

type GitHubRelease = {
  tag_name: string
  draft: boolean
  assets: { name: string; state: string }[]
}

async function fetchReleases(): Promise<GitHubRelease[]> {
  const response = await net.fetch(releasesApi, {
    headers: { Accept: 'application/vnd.github+json' },
    credentials: 'omit',
    signal: AbortSignal.timeout(6000)
  })
  if (!response.ok) throw new Error(`GitHub Releases returned HTTP ${response.status}`)
  const releases: unknown = await response.json()
  if (!Array.isArray(releases)) throw new Error('GitHub Releases returned an invalid response')
  return releases as GitHubRelease[]
}

async function findPublicRelease(target: DesktopRelease, currentVersion: string, variants: boolean[]): Promise<ReleaseUpdate | null> {
  // The public feed remains available when the anonymous REST API quota is exhausted.
  const signal = AbortSignal.timeout(8500)
  const feed = await fetch(`${releasesPage}.atom`, { credentials: 'omit', redirect: 'error', signal })
  if (!feed.ok) throw new Error(`GitHub release feed returned HTTP ${feed.status}`)
  const xml = await feed.text()
  if (!xml.includes('http://www.w3.org/2005/Atom')) throw new Error('GitHub release feed returned an invalid response')
  const linkStart = `href="${releasesPage}/tag/v`
  const versions = [...new Set(xml.split(linkStart).slice(1).map((text) => text.split('"', 1)[0]))]
    .filter((version) => versionPattern.test(version))
    .sort((a, b) => versionOrder.compare(b, a))
  for (const version of versions) {
    const candidates = await Promise.allSettled(variants.map(async (portable) => {
      const url = releaseAssetUrl(target, version, portable)
      const asset = await fetch(url, { method: 'HEAD', credentials: 'omit', redirect: 'manual', signal })
      if (asset.status === 404) return null
      const location = asset.headers.get('location')
      if (asset.ok || (asset.status >= 300 && asset.status < 400 && location && assetOrigins.has(new URL(location, url).origin)))
        return { version, portable, available: versionOrder.compare(version, currentVersion) > 0 }
      throw new Error(`GitHub release asset returned HTTP ${asset.status}`)
    }))
    for (const candidate of candidates) {
      if (candidate.status === 'fulfilled' && candidate.value) return candidate.value
    }
    const failed = candidates.find((candidate) => candidate.status === 'rejected')
    if (failed) throw failed.reason
  }
  return null
}

export async function checkReleaseUpdate(currentVersion: string): Promise<ReleaseUpdate | null> {
  const target = currentTarget()
  const variants = target === 'win-x64' ? [isPortable(), !isPortable()] : [false]
  let releases: GitHubRelease[]
  try {
    releases = await fetchReleases()
  } catch {
    return findPublicRelease(target, currentVersion, variants)
  }
  let latest: ReleaseUpdate | null = null
  for (const release of releases) {
    if (release?.draft || typeof release?.tag_name !== 'string' || !release.tag_name.startsWith('v') || !Array.isArray(release.assets)) continue
    const version = release.tag_name.slice(1)
    if (!versionPattern.test(version) || (latest && versionOrder.compare(version, latest.version) <= 0)) continue
    const portable = variants.find((variant) => release.assets.some((asset) =>
      asset?.name === installerName(target, version, variant) && asset.state === 'uploaded'))
    if (portable !== undefined) latest = { version, portable, available: versionOrder.compare(version, currentVersion) > 0 }
  }
  return latest
}

export async function downloadRelease(version: unknown, portable: unknown): Promise<void> {
  if (typeof version !== 'string' || !versionPattern.test(version)) throw new Error('无效的版本号')
  await shell.openExternal(releaseAssetUrl(currentTarget(), version, portable === true))
}

export const openReleasePage = (): Promise<void> => shell.openExternal(releasesPage)
