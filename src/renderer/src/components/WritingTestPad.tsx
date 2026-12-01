import { useEffect, useRef, useState } from 'react'
import { InkInput, inkMoveEvents, predictedInkEvent, type InkSample } from '../editor/inkInput'
import { strokePath } from '../editor/ink'
import type { Preferences } from '../editor/preferences'

export default function WritingTestPad({ preferences }: { preferences: Preferences }): React.JSX.Element {
  const drag = useRef<{ id: number; input: InkInput; stylus: boolean; bounds: DOMRect; predicted?: InkSample } | null>(null)
  const frame = useRef(0)
  const predictionTimer = useRef(0)
  const [committed, setCommitted] = useState<string[]>([])
  const [preview, setPreview] = useState('')
  const [input, setInput] = useState({ type: '', pressure: 0, buttons: 0 })
  useEffect(() => () => {
    window.cancelAnimationFrame(frame.current)
    window.clearTimeout(predictionTimer.current)
  }, [])
  const sample = (event: PointerEvent, bounds: DOMRect, stylus: boolean): InkSample =>
    ({ x: event.clientX - bounds.left, y: event.clientY - bounds.top, pressure: stylus ? event.pressure : 0.5, time: event.timeStamp })
  const renderPath = (points: ReturnType<InkInput['preview']>, stylus: boolean): string => strokePath(points, {
    brush: 'pen', width: preferences.penWidth, pressureSensitive: preferences.pressure, penStyle: preferences.penStyle,
    pressureCurve: preferences.pressureCurve, inkVersion: 3, pressureInput: stylus ? 'pen' : 'fixed'
  })
  const finish = (event: React.PointerEvent<SVGSVGElement>, cancelled = false): void => {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    window.cancelAnimationFrame(frame.current)
    window.clearTimeout(predictionTimer.current)
    frame.current = 0
    const release = cancelled ? undefined : sample(event.nativeEvent, current.bounds, current.stylus)
    setCommitted((items) => [...items.slice(-99), renderPath(current.input.finish(release), current.stylus)])
    setPreview('')
    setInput({ type: event.pointerType, pressure: 0, buttons: 0 })
  }
  return <div className="writing-test">
    <svg role="img" aria-label="书写测试画布" onPointerDown={(event) => {
      setInput({ type: event.pointerType, pressure: event.pressure, buttons: event.buttons })
      if (drag.current || event.button !== 0 || (preferences.device === 'pen' && event.pointerType !== 'pen') ||
          (preferences.ignoreTouch && event.pointerType === 'touch')) return
      event.currentTarget.setPointerCapture(event.pointerId)
      const stylus = event.pointerType === 'pen' && preferences.device !== 'mouse'
      const bounds = event.currentTarget.getBoundingClientRect()
      const input = new InkInput(sample(event.nativeEvent, bounds, stylus), 1, preferences.stability, stylus, preferences.inkFollow)
      drag.current = { id: event.pointerId, input, stylus, bounds }
      setPreview(renderPath(input.preview(), stylus))
    }} onPointerMove={(event) => {
      const status = { type: event.pointerType, pressure: event.pressure, buttons: event.buttons }
      const current = drag.current
      if (!current || current.id !== event.pointerId) {
        setInput(status)
        return
      }
      for (const move of inkMoveEvents(event.nativeEvent)) {
        if (current.stylus && move.pressure === 0 && move.buttons === 0) continue
        current.input.add(sample(move, current.bounds, current.stylus))
      }
      const predicted = predictedInkEvent(event.nativeEvent, current.input.predictionHorizon)
      current.predicted = predicted && sample(predicted, current.bounds, current.stylus)
      if (current.predicted) {
        window.clearTimeout(predictionTimer.current)
        predictionTimer.current = window.setTimeout(() => {
          current.predicted = undefined
          if (drag.current === current && !frame.current) setPreview(renderPath(current.input.preview(), current.stylus))
        }, current.input.predictionHorizon + 20)
      }
      if (!frame.current) frame.current = window.requestAnimationFrame(() => {
        frame.current = 0
        if (drag.current !== current) return
        setInput(status)
        setPreview(renderPath(current.input.preview(current.predicted), current.stylus))
      })
    }} onPointerUp={finish} onLostPointerCapture={(event) => finish(event, true)}>
      {committed.map((path, index) => <path key={index} fill="currentColor" d={path} />)}
      {preview && <path fill="currentColor" d={preview} />}
    </svg>
    <div className="writing-test-status">
      <span>{({ pen: '手写笔', mouse: '鼠标', touch: '触控' } as Record<string, string>)[input.type] ?? '等待输入'} · 压力 {Math.round(input.pressure * 100)}% · 按键 {input.buttons}</span>
      <meter aria-label="实时压力" min={0} max={1} value={input.pressure} />
      <button onClick={() => { setCommitted([]); setPreview('') }}>清空</button>
    </div>
  </div>
}
