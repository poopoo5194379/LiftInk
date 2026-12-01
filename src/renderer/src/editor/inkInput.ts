import type { InkPoint } from '../../../shared/editor'

export type InkSample = InkPoint & { time: number }

const distance = (a: InkPoint, b: InkPoint): number => Math.hypot(b.x - a.x, b.y - a.y)
const position = ({ x, y, pressure }: InkSample): InkPoint => ({ x, y, pressure })
const lowPassWeight = (seconds: number, cutoff: number): number => {
  const rate = 2 * Math.PI * cutoff * seconds
  return rate / (1 + rate)
}

// Casiez, Roussel & Vogel, CHI 2012. Use screen-space speed to keep tuning consistent across zoom levels.
class OneEuroPosition {
  private filtered: InkPoint
  private velocity = { x: 0, y: 0 }

  constructor(private previous: InkSample, private readonly scale: number, private readonly follow: number) {
    this.filtered = position(previous)
  }

  filter(sample: InkSample, advance: boolean): InkPoint {
    const elapsed = (sample.time - this.previous.time) / 1000
    const seconds = Math.max(0.001, elapsed)
    const movingWeight = lowPassWeight(seconds, 8)
    const vx = this.velocity.x + movingWeight * ((sample.x - this.previous.x) / seconds - this.velocity.x)
    const vy = this.velocity.y + movingWeight * ((sample.y - this.previous.y) / seconds - this.velocity.y)
    const speed = Math.hypot(vx, vy) * this.scale
    const cutoff = 3 * 20 ** this.follow + (0.025 + 0.095 * this.follow) * speed
    const weight = elapsed > 0.18 ? 1 : lowPassWeight(seconds, cutoff)
    const filtered = {
      x: this.filtered.x + weight * (sample.x - this.filtered.x),
      y: this.filtered.y + weight * (sample.y - this.filtered.y),
      pressure: sample.pressure
    }
    if (advance) {
      this.previous = sample
      this.filtered = filtered
      this.velocity = elapsed > 0.18 ? { x: 0, y: 0 } : { x: vx, y: vy }
    }
    return filtered
  }
}

/** Keeps one unconfirmed sample so a coordinate spike can be dropped before it joins the stroke. */
export class InkInput {
  private readonly points: InkPoint[]
  private previous: InkSample
  private pending?: InkSample
  private lastSegment = 0
  private readonly adaptive?: OneEuroPosition
  readonly predictionHorizon: number

  constructor(
    first: InkSample,
    private readonly screenScale: number,
    private readonly strength: number,
    private readonly stylus: boolean,
    follow: number | null = null
  ) {
    this.previous = first
    this.points = [position(first)]
    const responsiveness = follow === null || !Number.isFinite(follow) ? null : Math.max(0, Math.min(1, follow / 100))
    if (responsiveness !== null) this.adaptive = new OneEuroPosition(first, screenScale, responsiveness)
    this.predictionHorizon = stylus && responsiveness !== null ? Math.round(14 * responsiveness) : 0
  }

  private isSpike(a: InkSample, b: InkSample, c: InkSample): boolean {
    const shorterSide = Math.min(distance(a, b), distance(b, c))
    return this.stylus && c.time - a.time <= 48 && shorterSide * this.screenScale >= 16 &&
      distance(a, c) < shorterSide * 0.48
  }

  private smooth(a: InkSample, b: InkSample, c: InkSample): InkPoint {
    if (this.strength === 0) return position(b)
    const dx = c.x - a.x
    const dy = c.y - a.y
    const span = Math.hypot(dx, dy)
    if (!span) return position(b)

    // Correct sideways noise without changing the sample's progress along the stroke.
    const along = ((b.x - a.x) * dx + (b.y - a.y) * dy) / (span * span)
    if (along <= 0 || along >= 1) return position(b)
    const offsetX = a.x + dx * along - b.x
    const offsetY = a.y + dy * along - b.y
    const sideways = Math.hypot(offsetX, offsetY) * this.screenScale
    const speed = span * this.screenScale / Math.max(6, c.time - a.time) * 1000
    // Less correction on fast strokes and pronounced corners.
    const cornerWeight = Math.min(1, 4 / Math.max(4, sideways))
    const weight = Math.min(0.82, this.strength * 1.32 / (1 + speed / 1200)) * cornerWeight ** 2
    return { x: b.x + offsetX * weight, y: b.y + offsetY * weight, pressure: b.pressure }
  }

  add(sample: InkSample): void {
    const last = this.pending ?? this.previous
    if (this.points.length >= 99_999) return
    if (distance(last, sample) * this.screenScale < 0.35) {
      if (!this.pending && this.points.length === 1 && sample.pressure >= 0.055) {
        const pressure = this.previous.pressure < 0.055
          ? sample.pressure
          : this.previous.pressure + (sample.pressure - this.previous.pressure) * 0.25
        this.previous = { ...this.previous, pressure }
        this.points[0] = position(this.previous)
      }
      return
    }
    if (this.pending && !this.isSpike(this.previous, this.pending, sample)) {
      this.points.push(this.adaptive?.filter(this.pending, true) ?? this.smooth(this.previous, this.pending, sample))
      this.lastSegment = distance(this.previous, this.pending) * this.screenScale
      this.previous = this.pending
    }
    this.pending = sample
  }

  private previewPending(): InkSample | undefined {
    if (!this.pending) return
    const jump = distance(this.previous, this.pending) * this.screenScale
    if (this.stylus && this.lastSegment > 0 && jump > Math.max(16, this.lastSegment * 3)) return
    return this.pending
  }

  previewTip(): InkPoint {
    return this.previewPending() ?? this.points.at(-1)!
  }

  preview(predicted?: InkSample): InkPoint[] {
    const pending = this.previewPending()
    if (!pending) return this.points
    const point = this.adaptive?.filter(pending, false) ?? position(pending)
    const points = [...this.points, point]
    if (predicted && this.predictionHorizon > 0) {
      const time = predicted.time - pending.time
      const step = distance(this.previous, pending)
      const extension = distance(pending, predicted)
      const dot = (pending.x - this.previous.x) * (predicted.x - pending.x) + (pending.y - this.previous.y) * (predicted.y - pending.y)
      if (time > 0 && time <= this.predictionHorizon && extension * this.screenScale <= 16 &&
          extension > 0 && extension <= step * 2 && dot > step * extension * 0.8) {
        points.push({ x: predicted.x, y: predicted.y, pressure: point.pressure })
      }
    }
    return points
  }

  finish(release?: InkSample): InkPoint[] {
    if (release) {
      const last = this.pending ?? this.previous
      const travel = distance(last, release)
      const step = distance(this.previous, last)
      const limit = release.time - last.time > 120 ? 6 : 9
      const continuesStroke = this.pending && step > 0 && travel > 0 &&
        release.time - last.time <= 120 && travel * this.screenScale <= 56 && travel <= step * 2.4 &&
        (last.x - this.previous.x) * (release.x - last.x) +
          (last.y - this.previous.y) * (release.y - last.y) > step * travel * 0.55
      const returnsFromSpike = this.pending && this.isSpike(this.previous, this.pending, release)
      if (!this.stylus || returnsFromSpike || continuesStroke || travel * this.screenScale <= limit) {
        const previousPending = this.pending
        this.add({ ...release, pressure: last.pressure })
        if (this.pending && this.pending !== previousPending) return [...this.points, position(this.pending)]
      }
    }
    return this.pending
      ? [...this.points, this.adaptive?.filter(this.pending, false) ?? position(this.pending)]
      : this.points
  }
}

export function inkMoveEvents(event: PointerEvent): PointerEvent[] {
  const samples = event.getCoalescedEvents?.()
  return samples?.length ? samples : [event]
}

export function predictedInkEvent(event: PointerEvent, horizon: number): PointerEvent | undefined {
  if (!horizon) return undefined
  return event.getPredictedEvents?.().findLast((sample) =>
    sample.timeStamp > event.timeStamp && sample.timeStamp - event.timeStamp <= horizon)
}
