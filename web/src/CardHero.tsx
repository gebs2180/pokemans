import { useRef, type PointerEvent } from 'react'
import { prefersReducedMotion } from './offerSeen'

/** The colour a card throws on the page behind it: its own photo, tiny and blurred. Decoration only. */
export function CardLight({ src }: { src: string }) {
  return (
    <div className="card-light" aria-hidden="true">
      <img src={src} alt="" />
    </div>
  )
}

/** How far the card leans, in degrees, with the finger at its edge. */
const LEAN = 11

/**
 * The seller's own card, large, leaning to the finger or mouse while its surface catches the light. At rest the photo
 * is shown as it is. Never for buyers: they judge the card's condition from its photos, so theirs get no effects.
 *
 * The same photo is named and labelled further down the page, so this one is decoration to a screen reader.
 *
 * @param foil whether the card is known to be a holo, whose foil then shows rainbow colours as it leans
 */
export function CardHero({ src, foil = false }: { src: string; foil?: boolean }) {
  const card = useRef<HTMLDivElement>(null)

  function lean(e: PointerEvent) {
    const el = card.current
    if (!el || prefersReducedMotion()) return
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height) return
    const x = (e.clientX - box.left) / box.width
    const y = (e.clientY - box.top) / box.height
    el.classList.add('live')
    el.style.setProperty('--x', `${x * 100}%`)
    el.style.setProperty('--y', `${y * 100}%`)
    el.style.setProperty('--turn', `${(x - 0.5) * 2 * LEAN}deg`)
    el.style.setProperty('--tip', `${(0.5 - y) * 2 * LEAN}deg`)
  }

  function rest() {
    const el = card.current
    if (!el) return
    el.classList.remove('live')
    el.style.removeProperty('--turn')
    el.style.removeProperty('--tip')
  }

  return (
    <div className="card-hero" ref={card} onPointerMove={lean} onPointerLeave={rest} onPointerCancel={rest} data-testid="card-hero">
      <div className="card-hero-tilt">
        <img src={src} alt="" draggable={false} />
        {foil && <span className="card-foil" />}
        <span className="card-shine" />
      </div>
    </div>
  )
}
