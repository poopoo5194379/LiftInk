import { useState } from 'react'
import { shortcutError, shortcutFor, shortcutFromEvent, shortcutGroups, shortcutLabel, type ShortcutAction, type ShortcutOverrides } from '../editor/shortcuts'

export default function ShortcutSettings({ overrides, onChange }: {
  overrides: ShortcutOverrides
  onChange: (overrides: ShortcutOverrides) => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [message, setMessage] = useState('')
  const record = (event: React.KeyboardEvent, action: ShortcutAction, label: string): void => {
    if (recording !== action) return
    if (event.key === 'Tab') {
      setRecording(null)
      setMessage('')
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      setRecording(null)
      setMessage('已取消修改')
      return
    }
    const key = shortcutFromEvent(event.nativeEvent)
    if (!key) return
    const conflict = shortcutError(overrides, action, key)
    if (conflict) {
      setMessage(conflict)
      return
    }
    onChange({ ...overrides, [action]: key })
    setRecording(null)
    setMessage(`${label}已设为 ${shortcutLabel(key)}`)
  }
  const groups = shortcutGroups.map(([group, entries]) => [group, entries.filter(([action, label]) =>
    `${group} ${label} ${shortcutLabel(shortcutFor(overrides, action))}`.toLowerCase().includes(query.trim().toLowerCase()))] as const)
  return <section className="glass library-setting" aria-label="快捷键设置">
    <h2>快捷键</h2>
    <p>点击当前按键，再按下新的组合。Esc 取消录入。</p>
    <label className="form-field">搜索快捷键<input value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="library-setting-actions">
      <button onClick={() => { onChange({}); setMessage('已恢复默认快捷键') }}>恢复默认快捷键</button>
    </div>
    <p role="status">{message}</p>
    {groups.every(([, entries]) => entries.length === 0) && <p>没有匹配的快捷键。</p>}
    {groups.map(([group, entries]) => entries.length > 0 && <section key={group}>
      <h3>{group}</h3>
      {entries.map(([action, label]) => {
        const key = shortcutLabel(shortcutFor(overrides, action))
        return <div key={action} className="preference-row">
          <span>{label}</span>
          <button type="button" className="shortcut-binding" aria-label={`修改${label}快捷键，当前 ${key}`}
            aria-pressed={recording === action} onClick={() => { setRecording(action); setMessage('请按新的快捷键') }}
            onBlur={() => setRecording(null)} onKeyDown={(event) => record(event, action, label)}>
            <kbd>{recording === action ? '请按键…' : key}</kbd>
          </button>
        </div>
      })}
    </section>)}
  </section>
}
