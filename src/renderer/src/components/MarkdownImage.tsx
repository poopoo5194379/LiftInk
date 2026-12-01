import { useEffect, useRef, useState } from 'react'
import { Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import { GripVertical } from 'lucide-react'

const validAsset = /^[a-f0-9]{64}\.(png|jpg|webp)$/

function ImageView({ node, editor, selected, getPos }: NodeViewProps): React.JSX.Element {
  const assetId = String(node.attrs.assetId)
  const alt = String(node.attrs.alt || '笔记图片')
  const [image, setImage] = useState<{ id: string; url: string } | null>(null)
  const [previewWidth, setPreviewWidth] = useState<number>()
  const picture = useRef<HTMLImageElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; width: number; height: number; maxWidth: number }>(null)
  const width = previewWidth ?? imageWidth(node.attrs.width)
  const widthAt = (event: React.PointerEvent): number | undefined => {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    const ratio = start.height / start.width
    const delta = ((event.clientX - start.x) + (event.clientY - start.y) * ratio) / (1 + ratio * ratio)
    return Math.round(Math.max(Math.min(24, start.width), Math.min(start.maxWidth, start.width + delta)))
  }
  const commitWidth = (next: number): void => {
    const pos = getPos()
    if (typeof pos !== 'number') return
    const current = editor.state.doc.nodeAt(pos)
    if (current?.attrs.assetId !== assetId) return
    const transaction = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width: next })
    editor.view.dispatch(transaction.setSelection(NodeSelection.create(transaction.doc, pos)))
  }
  useEffect(() => {
    if (!validAsset.test(assetId)) return
    let active = true
    void window.liftInk.loadImage(assetId).then(({ dataUrl }) => {
      if (active) setImage({ id: assetId, url: dataUrl })
    }).catch(() => undefined)
    return () => { active = false }
  }, [assetId])
  return <NodeViewWrapper as="figure" className={`markdown-image${selected ? ' selected' : ''}`} contentEditable={false}>
    <span className="markdown-image-handle" data-drag-handle aria-label="拖动图片" title="拖动图片"><GripVertical size={17} /></span>
    <div className="markdown-image-frame">
      <button type="button" className="markdown-image-select" aria-label={`选择图片 ${alt}`} onClick={() => {
        const pos = getPos()
        if (typeof pos === 'number') editor.commands.setNodeSelection(pos)
      }}>
        {image?.id === assetId ? <img ref={picture} src={image.url} alt={alt} draggable={false}
          style={width === null ? undefined : { width, maxHeight: 'none' }} /> : <span>图片暂不可用</span>}
      </button>
      {selected && image?.id === assetId && <button type="button" className="markdown-image-resize"
        aria-label="等比缩放图片" title="拖动等比缩放" draggable={false}
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return
          const bounds = picture.current?.getBoundingClientRect()
          const frame = event.currentTarget.parentElement
          const available = frame?.parentElement?.getBoundingClientRect().right
          if (!bounds?.width || !frame || available === undefined) return
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
            width: bounds.width, height: bounds.height, maxWidth: Math.max(bounds.width, available - bounds.left - 2) }
        }}
        onPointerMove={(event) => {
          const next = widthAt(event)
          if (next !== undefined) setPreviewWidth(next)
        }}
        onPointerUp={(event) => {
          const next = widthAt(event)
          const start = drag.current
          if (next === undefined || !start) return
          drag.current = null
          setPreviewWidth(undefined)
          if (Math.abs(next - start.width) >= 1) commitWidth(next)
        }}
        onLostPointerCapture={() => { drag.current = null; setPreviewWidth(undefined) }} />}
    </div>
  </NodeViewWrapper>
}

function imageWidth(value: unknown): number | null {
  const width = Number(value)
  return Number.isInteger(width) && width > 0 && width <= 20_000 ? width : null
}

export const MarkdownImage = Node.create({
  name: 'liftInkImage',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() { return { assetId: { default: '', rendered: false }, alt: { default: '', rendered: false }, width: { default: null, rendered: false } } },
  parseHTML() {
    return [{ tag: 'img[data-liftink-image]', getAttrs: (element) => {
      const assetId = element.getAttribute('data-liftink-image') ?? ''
      return validAsset.test(assetId) ? { assetId, alt: element.getAttribute('alt') ?? '', width: imageWidth(element.getAttribute('width')) } : false
    } }]
  },
  renderHTML({ node }) {
    return ['img', { 'data-liftink-image': node.attrs.assetId, alt: node.attrs.alt, width: imageWidth(node.attrs.width) }]
  },
  renderMarkdown(node) {
    const assetId = String(node.attrs?.assetId ?? '')
    const alt = String(node.attrs?.alt || '笔记图片').replace(/[\\[\]\r\n]/g, ' ')
    return validAsset.test(assetId) ? `![${alt}](liftink-image:${assetId})` : ''
  },
  addNodeView() { return ReactNodeViewRenderer(ImageView) }
})

export async function resolveMarkdownImages(markup: string, format: 'md' | 'pdf'): Promise<string> {
  const pattern = format === 'md'
    ? /liftink-image:([a-f0-9]{64}\.(?:png|jpg|webp))/g
    : /data-liftink-image="([a-f0-9]{64}\.(?:png|jpg|webp))"/g
  const counts = new Map<string, number>()
  for (const [, id] of markup.matchAll(pattern)) counts.set(id, (counts.get(id) ?? 0) + 1)
  const assets = new Map<string, string>()
  let bytes = 0
  for (const [id, count] of counts) {
    const { dataUrl } = await window.liftInk.loadImage(id)
    bytes += dataUrl.length * count
    if (bytes > 70_000_000) throw new Error('导出包含的图片太大，请缩小后重试')
    assets.set(id, dataUrl)
  }
  return markup.replace(pattern, (_match, id: string) => format === 'md' ? assets.get(id)! : `src="${assets.get(id)}"`)
}
