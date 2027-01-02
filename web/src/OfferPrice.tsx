import { useEffect, useState } from 'react'
import { money, type LiveOffer } from './api'

const left = (offer: LiveOffer) => new Date(offer.goodUntil).getTime() - Date.now()

/** The longest a browser's timer can wait; a longer one would fire at once. Any offer ends, or is loaded again, well before. */
const LONGEST_WAIT = 2 ** 31 - 1

/**
 * A card's firm offer in a list, as its own page writes it. Its end date belongs beside it wherever this is used. It goes
 * the moment the offer ends, without waiting for the page to refresh: nobody could take it any more.
 */
export function OfferPrice({ offer }: { offer: LiveOffer | null }) {
  // Key by offer, so a new one starts afresh.
  return offer && <Live key={offer.goodUntil} offer={offer} />
}

function Live({ offer }: { offer: LiveOffer }) {
  const [ended, setEnded] = useState(() => left(offer) <= 0)
  useEffect(() => {
    const wait = left(offer)
    if (ended || wait > LONGEST_WAIT) return
    // Not checked against the clock again: a timer can fire a moment early, and nothing would try twice.
    const timer = setTimeout(() => setEnded(true), Math.max(wait, 0))
    return () => clearTimeout(timer)
  }, [ended, offer])
  return ended ? null : <strong className="tile-price">{money(offer.price)}</strong>
}
