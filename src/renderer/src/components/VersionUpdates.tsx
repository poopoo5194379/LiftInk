import { useState } from 'react'
import type { AppDiagnostics, ReleaseUpdate } from '../../../shared/editor'
import { desktopRelease } from '../../../shared/release'

type UpdateStatus =
  | { state: 'idle' | 'checking' | 'error' | 'noInstaller' }
  | { state: 'checked'; update: ReleaseUpdate }

export default function VersionUpdates({ diagnostics }: { diagnostics: AppDiagnostics | null }): React.JSX.Element {
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [downloadError, setDownloadError] = useState(false)
  const target = diagnostics && desktopRelease(diagnostics.platform, diagnostics.arch)
  const mac = diagnostics?.platform === 'darwin'
  const update = status.state === 'checked' && status.update.available ? status.update : null
  const installer = mac ? 'Mac 安装包' : update?.portable ? 'Windows 单文件 EXE' : 'Windows 安装包'

  const check = async (): Promise<void> => {
    setStatus({ state: 'checking' })
    setDownloadError(false)
    try {
      const release = await window.liftInk.checkReleaseUpdate()
      setStatus(release ? { state: 'checked', update: release } : { state: 'noInstaller' })
    } catch {
      setStatus({ state: 'error' })
    }
  }

  const openInBrowser = async (release?: ReleaseUpdate): Promise<void> => {
    setDownloadError(false)
    try {
      if (release) await window.liftInk.downloadRelease(release.version, release.portable)
      else await window.liftInk.openReleasePage()
    } catch {
      setDownloadError(true)
    }
  }

  return <section className="glass library-setting" aria-labelledby="version-update-heading">
    <h2 id="version-update-heading">版本更新</h2>
    {diagnostics && <p>当前版本 LiftInk {diagnostics.version}</p>}
    <p>{diagnostics && !target
      ? 'GitHub 目前没有适合此系统的安装包。'
      : mac
        ? '从 GitHub 检查新版本。下载完成后，退出 LiftInk，再打开 DMG 并替换应用程序中的 LiftInk。'
        : (update?.portable ?? diagnostics?.portable)
          ? '下载新 EXE 后，退出当前 LiftInk，再双击新 EXE。'
          : '下载完成后，退出 LiftInk，再运行安装包。'}</p>
    <div className="library-setting-actions">
      <button disabled={!target || status.state === 'checking'} onClick={() => void check()}>
        {status.state === 'checking' ? '正在检查…' : '检查更新'}
      </button>
      {update && <button onClick={() => void openInBrowser(update)}>{`下载 ${installer}`}</button>}
      <button onClick={() => void openInBrowser()}>打开 GitHub 发布页</button>
    </div>
    <p role="status">
      {status.state === 'checking' && '正在连接 GitHub…'}
      {status.state === 'checked' && (update ? `发现新版本 LiftInk ${update.version}` : '当前已是最新版本。')}
      {status.state === 'noInstaller' && 'GitHub 目前没有适合此系统的安装包。'}
      {status.state === 'error' && '无法连接 GitHub 更新服务。可在浏览器打开发布页查看和下载。'}
    </p>
    {downloadError && <p role="alert">无法打开浏览器，请重试。</p>}
  </section>
}
