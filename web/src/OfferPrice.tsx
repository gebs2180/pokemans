import { useEffect, useState } from 'react'
import { money, shortDate, type LiveOffer, type SalePrice as Sale } from './api'

/** The longest a browser's timer can wait; a longer one would fire at once. Any price ends, or is loaded again, well before. */
const LONGEST_WAIT = 2 ** 31 - 1

const left = (until: string) => new Date(until).getTime() - Date.now()

/**
 * A card's firm offer in a list, as its own page writes it. Its end date belongs beside it wherever this is used. It goes
 * the moment the offer ends, without waiting for the page to refresh: nobody could take it any more.
 */
export function OfferPrice({ offer }: { offer: LiveOffer | null }) {
  return offer && <Until key={offer.goodUntil} price={offer.price} until={offer.goodUntil} />
}

/** What a card is posted at, until the posting ends, or what it was sold for and when the seller was paid. */
export function SalePrice({ sale }: { sale: Sale | null }) {
  if (sale?.forSaleUntil) return <Until key={sale.forSaleUntil} price={sale.price} until={sale.forSaleUntil} />
  if (!sale?.paidOn) return null
  return (
    <>
      <strong className="tile-price">{money(sale.price)}</strong>
      <div className="small">Paid on {shortDate(sale.paidOn)}</div>
    </>
  )
}

function Until({ price, until }: { price: number; until: string }) {
  const [ended, setEnded] = useState(() => left(until) <= 0)
  useEffect(() => {
    const wait = left(until)
    if (ended || wait > LONGEST_WAIT) return
    // Not checked against the clock again: a timer can fire a moment early, and nothing would try twice.
    const timer = setTimeout(() => setEnded(true), Math.max(wait, 0))
    return () => clearTimeout(timer)
  }, [ended, until])
  return ended ? null : <strong className="tile-price">{money(price)}</strong>
}
