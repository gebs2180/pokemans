import { useState } from 'react'
import {
  apiPath,
  confidenceInWords,
  likelyRungs,
  money,
  PAYMENT_METHOD,
  useApi,
  type CardStage,
  type CardStatus,
  type Offer,
  type Sale,
  type ShipAddress,
  type SoldPrice,
} from '../api'
import { LoadError, RefreshError } from '../ui'
import { useLoad } from '../useLoad'
import { AddressForm } from './AddressForm'
import { OfferReveal } from './OfferReveal'
import { SoldPanel } from './SoldPanel'
import { message, shortDate } from '../format'
import { days, usePolicy } from '../policy'
import { slipCents } from '../slip'

/** "$300 (at least 3 sales, 90 days)": the sold price a grade's worth starts from, with what it rests on. */
function soldFor(sold: SoldPrice | undefined) {
  if (!sold) return 'no sales of its own'
  return `${money(sold.price)} (at least ${sold.sales} ${sold.sales === 1 ? 'sale' : 'sales'}, ${sold.windowDays} days)`
}

/**
 * How the firm price was reached: what a buyer could pay at each grade the card might be, how likely each is, and what
 * that grade recently sold for (UX review finding 11). The sold prices are the comps stored with the offer, not today's.
 */
export function HowPriced({ offer }: { offer: Offer }) {
  const { likely, lower } = likelyRungs(offer.ladder)
  const sold = offer.sold
  const cents = slipCents(likely, offer.price)
  return (
    <>
      <p className="small">{confidenceInWords(offer)}</p>
      <details className="disclosure">
        <summary>How we priced it</summary>
        <div className="scroll stacks">
          <table className="table ladder slip">
            <thead>
              <tr>
                <th>If it's a</th>
                <th>Chance</th>
                {sold && <th>Recently sold for</th>}
                <th>Worth to a buyer</th>
                <th>Counts for</th>
              </tr>
            </thead>
            <tbody>
              {likely.map((r, i) => (
                <tr key={r.grade}>
                  <td data-label="If it's a">PSA {r.grade}</td>
                  <td data-label="Chance">{Math.round(r.probability * 100)}%</td>
                  {sold && <td data-label="Recently sold for">{soldFor(sold.find((s) => s.grade === r.grade))}</td>}
                  <td data-label="Worth to a buyer">{money(r.price)}</td>
                  <td data-label="Counts for">{money(cents[i] / 100)}</td>
                </tr>
              ))}
              {lower && (
                <tr>
                  <td data-label="If it's a">PSA {lower.grade} or lower</td>
                  <td data-label="Chance">0%</td>
                  {sold && <td />}
                  <td data-label="Worth to a buyer" className="muted">not counted</td>
                  <td data-label="Counts for">{money(0)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="slip-total">
                <th scope="row" colSpan={sold ? 4 : 3}>
                  Firm offer
                </th>
                <td>{money(offer.price)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {sold && (
          <p className="muted small">
            Recently sold for: the typical PSA-graded sale at that grade, recent sales counting most, from the sales we priced this
            offer on.
          </p>
        )}
        <p className="muted small">
          The offer is each grade's chance times its worth, added up, with the last row taking the rounding. It's the price of the
          card, not a prediction of its grade, and it doesn't change with the grade the card turns out to be.
        </p>
        <p className="muted small">
          Each grade's worth is what the card sells for at that grade, less what it costs a buyer to get it graded (fee, shipping
          and insurance) and to sell it. That's why a PSA 10's worth is well under what PSA 10s sell for.
        </p>
        <p className="muted small">
          Each grade's worth leaves the buyer a {Math.round(offer.buyerMargin * 100)}% margin, set by how sure we are of the card's
          condition: the less sure, the more room the buyer gets for the risk.
        </p>
      </details>
    </>
  )
}

/** Stages that get no offer now or ever, where "one firm price" would read as a promise taken back (review finding 8). */
const NO_LEAD = new Set<CardStage>(['OVER_LIMIT', 'NO_OFFER', 'LOT', 'PRICING'])

/** A reason to end a sentence with: some already end in a full stop. */
const sentence = (reason: string) => reason.replace(/\.$/, '')

/** Said on both sides of a sale (review finding 9). */
const NOT_GENUINE = "If it isn't genuine, the buyer returns it at their cost and doesn't pay."

/**
 * A member's card: get our instant offer, sell at it, and follow the sale through to the buyer.
 *
 * @param onChange called after the seller gets an offer, posts or withdraws, so the rest of the card page catches up
 */
export function OfferPanel({
  orgId,
  cardId,
  onChange,
}: {
  orgId: string
  cardId: string
  onChange?: () => void
}) {
  const policy = usePolicy()
  const api = useApi()
  const salePath = apiPath`/api/orgs/${orgId}/cards/${cardId}/sale`
  const { data: sale, error, refreshError, reload } = useLoad(() => api<Sale>('GET', salePath), [api, salePath], { keepFresh: true })
  // Wrapped, so "no address on file" (an empty response) is told apart from "still loading".
  const { data: shipFrom, error: addressError, refreshError: addressRefreshError, reload: reloadAddress, put: putAddress, recheck: recheckAddress } = useLoad(
    () => api<ShipAddress | null>('GET', apiPath`/api/orgs/${orgId}/ship-address`).then((address) => ({ address })),
    [api, orgId],
  )
  const { data: status, error: statusError, refreshError: statusRefreshError, reload: reloadStatus } = useLoad(
    () => api<CardStatus>('GET', apiPath`/api/orgs/${orgId}/cards/${cardId}/status`),
    [api, orgId, cardId],
    { keepFresh: true },
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // Selling commits the seller to ship, and withdrawing takes the card off the market: each asks once more.
  const [confirming, setConfirming] = useState<'sell' | 'withdraw' | null>(null)
  const [editingAddress, setEditingAddress] = useState(false)

  /** Runs an action and reloads; false when it was refused or never got through, with the reason on the page. */
  async function act(method: string, path: string, body?: unknown): Promise<boolean> {
    setActionError(null)
    setBusy(true)
    setConfirming(null)
    try {
      await api(method, path, body)
      return true
    } catch (e) {
      setActionError(message(e))
      return false
    } finally {
      setBusy(false)
      // After a refusal too: it usually means the sale moved on, and the panel must show where it is now.
      reload()
      reloadStatus()
      onChange?.()
    }
  }

  if (error) return <LoadError what="We couldn't load your offer" message={error} onRetry={reload} />
  if (!sale) return null
  const { offer, listing } = sale
  const live = listing && (listing.status === 'OPEN' || listing.status === 'ACCEPTED')
  const getOffer = () => act('POST', apiPath`/api/orgs/${orgId}/cards/${cardId}/offers`)
  const address = shipFrom?.address
  const paidBy = address?.paymentMethod ? `, by ${PAYMENT_METHOD[address.paymentMethod]}` : ''
  // The card sold at this offer and came back: it goes out again on a new one, or not at all.
  const soldAtThisOffer = listing?.status === 'BACK' && listing.offerId === offer?.id
  const cancelled = listing?.status === 'CANCELLED' && listing.offerId === offer?.id
  // Nobody can sell or buy at this price any more, so it must never look like an offer. A posted or sold card keeps its
  // price past the offer's own end date.
  const ended = offer != null && !live && (soldAtThisOffer || cancelled || !!offer.voided || offer.expired)
  // Until an offer made since we cancelled: one from before it, in another tab say, isn't the seller moving on, and they
  // may still have the label.
  const madeBefore = offer != null && !!listing?.undone && new Date(offer.createdAt) < new Date(listing.undone.at)
  const cancelNotice = listing?.status === 'CANCELLED' && (cancelled || madeBefore) && (
    <p className="alert alert-danger">
      We cancelled the sale
      {listing.undone && ` on ${shortDate(listing.undone.at)}: ${sentence(listing.undone.reason)}`}. Don't ship the card, and
      don't use its label. If you already shipped it, tell us and we'll help get it back. If the buyer
      already paid you, contact us about settling that.
    </p>
  )
  // Only offer the button when asking can work; otherwise say what happens first.
  const askButton = (text: string) =>
    status?.canOffer ? (
      <div className="action-bar">
        <div className="actions">
          <button onClick={getOffer} disabled={busy} aria-busy={busy}>
            {text}
          </button>
        </div>
      </div>
    ) : (
      status && <p className="muted">{status.nextStep}</p>
    )

  // Right after the buttons it answers: on a phone the end of the panel is off-screen.
  const refusal = actionError && (
    <p className="error" role="alert">
      {actionError}
    </p>
  )
  const sold = listing && (
    <SoldPanel
      orgId={orgId}
      listing={listing}
      price={offer?.price}
      address={address}
      busy={busy}
      act={act}
      onAddressSaved={(saved) => putAddress({ address: saved })}
    />
  )

  return (
    <section className="panel offer-panel">
      {/* With an offer, the price under it says so: the heading stays for screen readers. */}
      <h2 className={offer ? 'sr-only' : undefined}>Your offer</h2>
      {/* Once it's sold, what to do next matters more than how it was priced. */}
      {listing?.status === 'ACCEPTED' && sold}
      {listing?.status === 'ACCEPTED' && refusal}
      {!offer && (
        <>
          {status && !NO_LEAD.has(status.stage) && (
            <p className="muted">One firm price for this card, based on the grade it's likely to be. No listing, no haggling.</p>
          )}
          {askButton('Get your instant offer')}
        </>
      )}
      {cancelNotice}
      {offer && ended && (
        <>
          {cancelled ? null : soldAtThisOffer ? (
            sold
          ) : offer.voided ? (
            <p className="alert alert-warning">
              We withdrew this offer on {shortDate(offer.voided.at)}: {sentence(offer.voided.reason)}.
            </p>
          ) : (
            <p className="alert alert-warning">This offer has expired; prices move.</p>
          )}
          <p className="muted small">Your last offer was {money(offer.price)}. It no longer stands{status?.canOffer && ', and a new one may be higher or lower'}.</p>
          {askButton('Get a new offer')}
        </>
      )}
      {offer && !ended && (
        <>
          <OfferReveal key={offer.id} offer={offer} centering={status?.condition?.centering} />
          {offer.subjectToAuthentication && <p className="muted small">Subject to the buyer authenticating the card in hand. {NOT_GENUINE}</p>}
          {offer.rawSales?.below && offer.rawSales.lowest != null && (
            <p className="alert alert-warning">
              This offer is below recent raw sales of {money(offer.rawSales.lowest)}: that's the lowest near-mint ungraded sale we
              have for this card in the 90 days before the offer. You may do better selling it raw yourself.
            </p>
          )}
          <HowPriced offer={offer} />
          {!live && (
            <>
              <p className="muted small">
                Good until {shortDate(offer.expiresAt)}. Selling posts this price to our buyers: the first to
                accept buys the card at it, and we send you a prepaid, insured shipping label. It isn't sold until a buyer accepts.
              </p>
              <p className="small">
                <strong>The buyer pays you directly, not us{paidBy},</strong> within {days(policy.payWithinDays)} of the card arriving as shown. Rawmark
                doesn't handle the money.
              </p>
              {shipFrom && (address == null || !address.paymentHandle || editingAddress) ? (
                <>
                  <h3>Where will you ship from?</h3>
                  <AddressForm
                    orgId={orgId}
                    payment
                    initial={address}
                    onCancel={
                      address?.paymentHandle
                        ? (recheck) => {
                            setEditingAddress(false)
                            if (recheck) recheckAddress()
                          }
                        : undefined
                    }
                    onSaved={(saved) => {
                      setEditingAddress(false)
                      putAddress({ address: saved })
                    }}
                  />
                </>
              ) : (
                <>
                  {address && (
                    <p className="meta">
                      Ships from {address.name}, {address.street1}
                      {address.street2 && ` ${address.street2}`}, {address.city}, {address.state} {address.zip}.
                      {address.paymentMethod && ` Paid by ${PAYMENT_METHOD[address.paymentMethod]}: ${address.paymentHandle}.`}{' '}
                      <button
                        className="link"
                        onClick={() => {
                          // The address is part of what's being confirmed.
                          setConfirming(null)
                          setEditingAddress(true)
                        }}
                      >
                        Change
                      </button>
                    </p>
                  )}
                  <div className="action-bar">
                    {confirming === 'sell' ? (
                      <div className="confirm">
                        <p>
                          If a buyer accepts, you're committing to ship them the card, as shown in your photos, for{' '}
                          {money(offer.price)}. They pay you directly{paidBy}, within {days(policy.payWithinDays)} of it arriving.
                        </p>
                        <div className="actions">
                          <button
                            onClick={() => act('POST', apiPath`/api/orgs/${orgId}/cards/${cardId}/listings`, { offerId: offer.id })}
                            disabled={busy || !shipFrom}
                            aria-busy={busy}
                          >
                            Confirm: post for {money(offer.price)}
                          </button>
                          <button className="secondary" onClick={() => setConfirming(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="actions">
                        <button onClick={() => setConfirming('sell')} disabled={busy || !shipFrom} aria-busy={busy}>
                          Sell for {money(offer.price)}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      {listing?.status === 'OPEN' && (
        <div className="alert alert-info">
          <p>
            Waiting for a buyer, until {shortDate(listing.expiresAt)}. If one takes it, you have {days(policy.shipWithinDays)} to ship. We
            email you if one takes it.
          </p>
          <div className="actions">
            {confirming === 'withdraw' ? (
              <>
                <button
                  className="danger"
                  onClick={() => act('POST', apiPath`/api/orgs/${orgId}/listings/${listing.id}/withdraw`)}
                  disabled={busy}
                  aria-busy={busy}
                >
                  Confirm: take it off the market
                </button>
                <button className="secondary" onClick={() => setConfirming(null)}>
                  Keep it posted
                </button>
              </>
            ) : (
              <button className="link" onClick={() => setConfirming('withdraw')} disabled={busy}>
                Withdraw
              </button>
            )}
          </div>
        </div>
      )}
      {listing && (listing.status === 'WITHDRAWN' || listing.status === 'EXPIRED') && (
        <p className="muted small">Your last posting was {listing.status.toLowerCase()}.</p>
      )}
      <RefreshError
        message={refreshError ?? statusRefreshError ?? addressRefreshError}
        onRetry={() => {
          reload()
          reloadStatus()
          reloadAddress()
        }}
      />
      <LoadError what="We couldn't check whether this card can get an offer" message={statusError} onRetry={reloadStatus} />
      <LoadError what="We couldn't load your shipping address" message={addressError} onRetry={reloadAddress} />
      {listing?.status !== 'ACCEPTED' && refusal}
    </section>
  )
}
