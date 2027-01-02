import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { likelyRungs, money, type MeasuredCentering, type Offer, type SideCentering } from '../api'
import { hasSeenOffer, markOfferSeen, prefersReducedMotion } from '../offerSeen'
import { slipCents } from '../slip'

/** Accent for the most likely grade, then lighter or darker steps; repeated if there are more grades than that. */
const SEGMENT_CLASSES = ['seg-1', 'seg-2', 'seg-3', 'seg-4']

/** Which colour each grade gets: by how likely it is, so the strongest colour is always the biggest share. */
function segmentClasses(probabilities: number[]) {
  const order = probabilities.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p || a.i - b.i)
  const classes: string[] = []
  order.forEach(({ i }, rank) => {
    classes[i] = SEGMENT_CLASSES[Math.min(rank, SEGMENT_CLASSES.length - 1)]
  })
  return classes
}

const pct = (p: number) => `${Math.round(p * 100)}%`

/**
 * How the price adds up: the chance of each grade as one bar, then per grade its chance times what a buyer pays at it,
 * ending in the firm offer. The rows add to the offer to the cent (the last takes the rounding). These are the inputs
 * to a price, not a prediction of the grade it will come back as.
 */
export function PriceBreakdown({ offer }: { offer: Offer }) {
  const { likely, lower } = likelyRungs(offer.ladder)
  const cents = slipCents(likely, offer.price)
  const classes = segmentClasses(likely.map((r) => r.probability))
  return (
    <div className="chance">
      <p className="chance-intro">How the price adds up: the chance of each grade, times what a buyer would pay at that grade.</p>
      <div
        className="stackbar"
        role="img"
        aria-label={`Chance of each grade: ${likely.map((r) => `PSA ${r.grade} ${pct(r.probability)}`).join(', ')}`}
      >
        {likely.map((r, i) => (
          <span key={r.grade} className={classes[i]} style={{ flexGrow: r.probability }} />
        ))}
      </div>
      <ul className="adds-up">
        {likely.map((r, i) => (
          <li key={r.grade}>
            <span className={`swatch ${classes[i]}`} aria-hidden="true" />
            <span className="adds-grade">PSA {r.grade}</span>
            <span className="adds-sum muted">
              {pct(r.probability)} × {money(r.price)}
            </span>
            <span className="adds-total">{money(cents[i] / 100)}</span>
          </li>
        ))}
        {lower && (
          <li>
            <span className="swatch" aria-hidden="true" />
            <span className="adds-grade">PSA {lower.grade} or lower</span>
            <span className="adds-sum muted">0%, not counted</span>
            <span className="adds-total">{money(0)}</span>
          </li>
        )}
      </ul>
      <p className="muted small">These are what the price is made of, not a grade we're predicting.</p>
    </div>
  )
}

/** "58/42": the side's more off-centre ratio of the two, left-right or top-bottom. */
function worseRatio(side: SideCentering) {
  const share = (ratio: string) => Math.max(...ratio.split('/').map(Number))
  return share(side.topBottom) > share(side.leftRight) ? side.topBottom : side.leftRight
}

/**
 * Our own centering reading beside the grade chances, read-only: each measured side's more off-centre ratio and the best
 * PSA grade that centering allows. Only ever our measurement (never a provider's), and nothing when nothing was measured.
 */
export function CenteringNote({ centering }: { centering?: MeasuredCentering | null }) {
  const sides = [
    centering?.front ? `${worseRatio(centering.front)} front` : null,
    centering?.back ? `${worseRatio(centering.back)} back` : null,
  ].filter((s) => s != null)
  if (sides.length === 0) return null
  const best = centering?.bestPsaGrade
  return (
    <p className="small centering-note">
      Centering measured {sides.join(', ')}
      {best != null ? `, so the best PSA grade for centering is ${best}.` : '.'}
    </p>
  )
}

/**
 * The price with smaller cents, a digit at a time so they can roll in. Screen readers get it whole, and only once: the
 * pieces are hidden from them.
 */
function BigPrice({ price }: { price: number }) {
  const [dollars, cents] = money(price).split('.')
  return (
    <p className="offer-price">
      <span className="sr-only">{money(price)}</span>
      {[...dollars].map((character, i) => (
        <span key={i} className="digit" style={{ '--i': i } as CSSProperties} aria-hidden="true">
          {character}
        </span>
      ))}
      <span className="digit cents" style={{ '--i': dollars.length } as CSSProperties} aria-hidden="true">
        .{cents}
      </span>
    </p>
  )
}

/** The price rolls in once it is mostly on screen; where there's no way to tell, straight away. */
const VISIBLE = 0.6

/**
 * The price a collector is offered. The first time they see an offer its digits roll into place, once they're mostly in
 * view; after that, and with reduced motion on, the price is simply there. It counts as seen only once the digits have
 * settled, so a phone that opens it below the fold still gets the moment.
 *
 * @param centering our own centering measurement, shown beside the grade chances; none when not measured
 */
export function OfferReveal({ offer, centering }: { offer: Offer; centering?: MeasuredCentering | null }) {
  // Decided once, when the offer first renders.
  const [rolling, setRolling] = useState(() => !hasSeenOffer(offer.id) && !prefersReducedMotion())
  const [play, setPlay] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // Reduced motion, or already seen: nothing plays, so only a first sight needs recording here.
  useEffect(() => {
    if (!rolling) markOfferSeen(offer.id)
  }, [rolling, offer.id])

  useEffect(() => {
    if (!rolling) return
    const el = root.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setPlay(true)
      return
    }
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= VISIBLE)) {
          setPlay(true)
          watcher.disconnect()
        }
      },
      { threshold: [VISIBLE] },
    )
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [rolling])

  return (
    <div data-testid="offer-reveal">
      <div
        ref={root}
        className={`reveal${rolling ? (play ? ' play' : ' waiting') : ''}`}
        onAnimationEnd={(e) => {
          // The cents come last.
          if (rolling && (e.target as HTMLElement).classList.contains('cents')) setRolling(false)
        }}
      >
        <p className="reveal-label">Firm offer</p>
        <BigPrice price={offer.price} />
        <p className="reveal-final">Final. No re-grade on arrival.</p>
      </div>
      <PriceBreakdown offer={offer} />
      <CenteringNote centering={centering} />
    </div>
  )
}
