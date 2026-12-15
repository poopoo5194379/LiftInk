export const shortcutGroups = [
  ['文件', [['newNote', '新建笔记', 'Mod+KeyN'], ['importFile', '导入文件', 'Mod+KeyO'], ['search', '全局搜索', 'Mod+KeyK']]],
  ['编辑', [['save', '保存', 'Mod+KeyS'], ['undo', '撤销', 'Mod+KeyZ'], ['redo', '重做', 'Mod+Shift+KeyZ'],
    ['alternateRedo', '重做（备用）', 'Mod+KeyY'], ['deleteSelection', '删除选区', 'Delete'], ['alternateDelete', '删除选区（备用）', 'Backspace']]],
  ['书写工具', [['pen', '钢笔', 'KeyP'], ['eraser', '橡皮擦', 'KeyE'], ['hand', '抓手', 'KeyH'], ['select', '选择', 'KeyV'],
    ['alternateSelect', '选择（备用）', 'KeyL'], ['pan', '临时平移', 'Space'], ['pageEraser', '页面大小橡皮擦', 'Shift+KeyE']]],
  ['画布', [['fitPage', '适合页面', 'Mod+Digit0'], ['fullscreen', '全屏笔记', 'F11'],
    ['exitFullscreen', '退出全屏', 'Escape'], ['findPdf', '查找 PDF 原文', 'Mod+KeyF']]]
] as const

type ShortcutEntry = (typeof shortcutGroups)[number][1][number]
export type ShortcutAction = ShortcutEntry[0]
export type ShortcutOverrides = Partial<Record<ShortcutAction, string>>
const entries = shortcutGroups.flatMap<ShortcutEntry>(([, group]) => [...group])
const defaults = Object.fromEntries(entries.map(([id, , key]) => [id, key])) as Record<ShortcutAction, string>
const modifier = /^(?:Control|Shift|Alt|Meta)(?:Left|Right)$/
const supported = /^(?:(?:Mod|Alt|Shift)\+)*(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Space|Delete|Backspace|Escape|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|Backquote)$/
const reserved = /^(?:Mod\+(?:Shift\+)?Key[ACVWXQ]|Alt\+F4|F5|Mod\+KeyR)$/

export function shortcutFor(overrides: ShortcutOverrides, action: ShortcutAction): string {
  const key = overrides?.[action]
  if (typeof key === 'string' && supported.test(key)) return key
  if (action === 'pageEraser' && Object.values(overrides ?? {}).includes(defaults.pageEraser)) return ''
  return defaults[action]
}

export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (event.isComposing || event.key === 'Process' || modifier.test(event.code) ||
      event.getModifierState('AltGraph') || (event.ctrlKey && event.metaKey)) return null
  const key = [
    ...(event.ctrlKey || event.metaKey ? ['Mod'] : []),
    ...(event.altKey ? ['Alt'] : []),
    ...(event.shiftKey ? ['Shift'] : []),
    event.code
  ].join('+')
  return supported.test(key) ? key : null
}

export function shortcutLabel(key: string, aria = false): string {
  if (!key) return aria ? '' : '未设置'
  const mac = navigator.platform.toLowerCase().includes('mac')
  const labels: Record<string, string> = {
    Mod: mac ? (aria ? 'Meta' : '⌘') : (aria ? 'Control' : 'Ctrl'),
    Alt: mac && !aria ? '⌥' : 'Alt',
    Escape: aria ? 'Escape' : 'Esc',
    Space: 'Space', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`'
  }
  return key.split('+').map((part) => labels[part] ?? part.replace(/^(Key|Digit)/, '')).join(aria ? '+' : ' + ')
}

export function shortcutError(overrides: ShortcutOverrides, action: ShortcutAction, key: string): string | undefined {
  if (reserved.test(key) || (key.endsWith('Escape') && action !== 'exitFullscreen'))
    return '这个按键组合由系统或文本编辑保留，请换一个。'
  if (action === 'pan' && key.includes('+')) return '临时平移需要一个可按住的单键。'
  const conflict = entries.find(([other]) => other !== action && shortcutFor(overrides, other) === key)
  return conflict ? `这个快捷键已用于「${conflict[1]}」。` : undefined
}
