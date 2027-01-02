import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink, useParams } from 'react-router'
import {
  ApiError,
  apiPath,
  money,
  parseMoney,
  PAYMENT_METHOD,
  RETURN_REASON,
  SIDE_LABEL,
  useApi,
  type AcceptResult,
  type BuyerOutcomeRecord,
  type Deal,
  type DeclinedReason,
  type EmailPreferences,
  type MarketItem,
  type Offer,
  type OfferCard,
  type PhotoLink,
  type PostageEstimate,
  type ShipAddress,
} from '../api'
import { MoneyInput } from '../inputs'
import { safeHref } from '../safeHref'
import { Chip, EmptyState, Field, LoadError, Loading, PageError, RefreshError } from '../ui'
import { useFormError } from '../useFormError'
import { useLoad } from '../useLoad'
import { AddressBox, AddressForm } from './AddressForm'
import { HowPriced } from './OfferPanel'
import { DealTimeline } from './DealTimeline'
import { MoveChip } from './MoveChip'
import { dealSteps, whoseMove } from '../dealSteps'
import { DealOutcomeForm, OutcomeRecord } from './DealOutcomeForm'
import { message as errorText, shortDate } from '../format'
import { days, usePolicy } from '../policy'

export function CardTitle({ card }: { card: OfferCard }) {
  return (
    <>
      <h3>{card.name}</h3>
      <p className="muted small">
        {card.setName} #{card.number}, {card.language.toUpperCase()}
        {card.edition !== 'UNLIMITED' && `, ${card.edition.replace(/_/g, ' ').toLowerCase()}`}
        {card.variant !== 'NORMAL' && `, ${card.variant.replace(/_/g, ' ').toLowerCase()}`}
        {card.gradedAs && ` · graded ${card.gradedAs}`}
      </p>
    </>
  )
}

/**
 * The photos the offer was priced on, one per side, labelled: what "matches its photos" is checked against. Tapping one
 * opens them full screen, as taken (UX review finding 8): buyers commit on these, so they get every pixel the seller sent.
 * Keyed by place, not link: the links change each time the page refreshes, and an open photo must stay open.
 */
export function Photos({ photos }: { photos: PhotoLink[] }) {
  const shown = photos.flatMap((p) => {
    const thumb = safeHref(p.url)
    const full = safeHref(p.fullUrl) ?? thumb
    return thumb && full ? [{ side: p.side, thumb, full }] : []
  })
  const [open, setOpen] = useState<number | null>(null)
  // From the click, not the focus: Safari doesn't focus a button that's tapped.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  return (
    <>
      <div className="photos">
        {shown.map((p, i) => (
          <button key={`${p.side}:${i}`} type="button" className={`photo ${i === 0 ? 'photo-lead' : 'compact'} photo-button`}
            onClick={(e) => {
              setOpener(e.currentTarget)
              setOpen(i)
            }}
          >
            <img src={p.thumb} alt={`${SIDE_LABEL[p.side]} photo`} className="thumb" />
            <span className="muted small">{SIDE_LABEL[p.side]}</span>
          </button>
        ))}
      </div>
      {open != null && <PhotoViewer photos={shown} start={open} opener={opener} onClose={() => setOpen(null)} />}
    </>
  )
}

/**
 * Full screen, one photo at a time: swipe or use the arrows to move, tap the photo for its actual size and drag (or pinch)
 * to look closer. Nothing is cropped or scaled up.
 */
function PhotoViewer({ photos, start, opener, onClose }: { photos: { side: PhotoLink['side']; full: string }[]; start: number; opener: HTMLElement | null; onClose: () => void }) {
  const [index, setIndex] = useState(start)
  const [actualSize, setActualSize] = useState(false)
  const track = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const viewer = useRef<HTMLDivElement>(null)

  // Focus comes in with the viewer, and goes back to the photo that opened it unless something else has taken it, such as
  // the news of a purchase.
  useEffect(() => {
    close.current?.focus()
    return () => {
      if (document.activeElement === document.body) opener?.focus({ preventScroll: true })
    }
  }, [opener])

  // At either end the button just pressed switches off: its focus moves on, so the keys and a screen reader keep their place.
  useEffect(() => {
    const at = document.activeElement
    if (at === document.body || (at instanceof HTMLButtonElement && at.disabled && viewer.current?.contains(at))) close.current?.focus()
  }, [index])

  useEffect(() => {
    track.current?.scrollTo?.({ left: start * track.current.clientWidth })
  }, [start])

  function go(to: number) {
    const next = Math.max(0, Math.min(photos.length - 1, to))
    setActualSize(false)
    setIndex(next)
    track.current?.scrollTo?.({ left: next * track.current.clientWidth, behavior: 'smooth' })
  }

  /** Tab goes round the viewer's buttons: the page behind can't be seen. */
  function keepInside(e: KeyboardEvent) {
    const buttons = [...(viewer.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (e.shiftKey ? at > 0 : at >= 0 && at < buttons.length - 1) return
    e.preventDefault()
    buttons.at(e.shiftKey ? -1 : 0)?.focus()
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowRight') go(index + 1)
    else if (e.key === 'ArrowLeft') go(index - 1)
    else if (e.key === 'Tab') keepInside(e)
  }
  // Heard on the document: a tap on the photo can leave focus nowhere, and the keys must go on working.
  const latestKey = useRef(onKey)
  useEffect(() => {
    latestKey.current = onKey
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => latestKey.current(e)
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  }, [])

  return (
    <div ref={viewer} className="viewer" role="dialog" aria-modal="true" aria-label="Photos">
      <div className="viewer-bar">
        <span>
          {SIDE_LABEL[photos[index].side]} ({index + 1} of {photos.length})
        </span>
        <button type="button" className="secondary" onClick={() => setActualSize((a) => !a)}>
          {actualSize ? 'Fit to screen' : 'Actual size'}
        </button>
        <button ref={close} type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      </div>
      <div
        ref={track}
        // Out of the Tab order, which browsers put scrolling boxes in: the buttons and arrow keys move it.
        tabIndex={-1}
        className={actualSize ? 'viewer-track locked' : 'viewer-track'}
        onScroll={(e) => {
          const t = e.currentTarget
          if (t.clientWidth) setIndex(Math.round(t.scrollLeft / t.clientWidth))
        }}
      >
        {photos.map((p, i) => (
          <figure key={`${p.side}:${i}`} tabIndex={-1} className={actualSize && i === index ? 'viewer-slide actual' : 'viewer-slide'}>
            <img src={p.full} alt={`${SIDE_LABEL[p.side]} photo, full size`} onClick={() => i === index && setActualSize((a) => !a)} />
          </figure>
        ))}
      </div>
      {photos.length > 1 && (
        <div className="viewer-bar viewer-nav">
          <button type="button" className="secondary" onClick={() => go(index - 1)} disabled={index === 0}>
            ← Previous
          </button>
          <button type="button" className="secondary" onClick={() => go(index + 1)} disabled={index === photos.length - 1}>
            Next →
          </button>
        </div>
      )}
    </div>
  )
}

/** The grade the card is most likely to be and its chance; a tie goes to the lower grade. */
function mostLikely(offer: Offer) {
  let best = null as Offer['ladder'][number] | null
  for (const r of offer.ladder) if (r.probability > 0 && (!best || r.probability >= best.probability)) best = r
  if (!best) return null
  return `${best.grade === 'U' ? 'Ungradable' : `PSA ${best.grade}`} (${Math.round(best.probability * 100)}%)`
}

/** What the buyer is billed monthly for the label, as an estimate: nothing is bought until they accept. */
function PostageLine({ estimate, price }: { estimate: PostageEstimate; price: number }) {
  const how = estimate.quoted
    ? `${estimate.carrier} ${estimate.service} ${money(estimate.postage)}`
    : `our usual postage of ${money(estimate.postage)}; the label may cost a little more or less`
  return (
    <p>
      Postage and insurance: about <strong>{money(estimate.total)}</strong> ({how}, plus {money(estimate.insurance)} to insure it for{' '}
      {money(price)}), billed to you monthly.
    </p>
  )
}

/** A buyer's two lists, as tabs with how many are in each, with the way back home. */
function BuyerNav({ orgId }: { orgId: string }) {
  const api = useApi()
  // Counts are a convenience: quiet while loading and on failure, the tabs read fine without them.
  const market = useLoad(() => api<unknown[]>('GET', apiPath`/api/orgs/${orgId}/market`), [api, orgId]).data
  const deals = useLoad(() => api<unknown[]>('GET', apiPath`/api/orgs/${orgId}/deals`), [api, orgId]).data
  const count = (list: unknown[] | null | undefined) => (Array.isArray(list) ? ` (${list.length})` : '')
  return (
    <>
      <p className="back">
        <Link to="/">← Home</Link>
      </p>
      <nav className="tabs" aria-label="Buying">
        <NavLink to={`/orgs/${orgId}/market`} end>
          Cards for sale{count(market)}
        </NavLink>
        <NavLink to={`/orgs/${orgId}/deals`} end>
          Your deals{count(deals)}
        </NavLink>
      </nav>
    </>
  )
}

/** The daily email of new cards: on until the buyer turns it off. */
function DigestToggle() {
  const api = useApi()
  const { data, error, refreshError, reload } = useLoad(() => api<EmailPreferences>('GET', '/api/me/email-preferences'), [api])
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  async function change(digest: boolean) {
    setSaving(true)
    setFailed(null)
    try {
      await api<EmailPreferences>('PUT', '/api/me/email-preferences', { digest })
    } catch (e) {
      setFailed(errorText(e))
    } finally {
      setSaving(false)
      reload()
    }
  }

  if (error || !data) return null
  return (
    <>
      <p className="small">
        <label>
          <input type="checkbox" checked={data.digest} disabled={saving} onChange={(e) => change(e.target.checked)} /> Email me new
          cards once a day, only on days there are some
        </label>
        {failed && (
          <span className="error" role="alert">
            {' '}
            {failed}
          </span>
        )}
      </p>
      <RefreshError message={refreshError} onRetry={reload} />
    </>
  )
}

/** The one refusal the buyer fixes elsewhere, a missing ship-to address: link there. */
const NO_ADDRESS = 'NO_BUYER_ADDRESS'

/** The codes of a card whose offer no longer stands when it's priced again (the backend's OfferRefusal). */
const LAPSED = new Set([
  'PRICE_CHANGED', 'REASSESSED', 'LOT', 'NOT_IDENTIFIED', 'NOT_ASSESSED', 'PHOTOS_CHANGED', 'PROVIDER_RETIRED', 'NO_PRICE_TABLE', 'UNPRICED',
  'DOUBTED', 'THIN_SALES', 'UNDER_MINIMUM', 'OVER_MAXIMUM',
])

/**
 * Why an accept failed, for the buyer. Just before a sale the card is priced again, and a refusal there carries a code and
 * words for the seller ("Get a new offer"), which a buyer can't do anything with.
 */
function whyNot(e: unknown) {
  return e instanceof ApiError && e.code && LAPSED.has(e.code)
    ? 'We checked the price again and it no longer stands, so we took the card off sale. You owe nothing for it.'
    : errorText(e)
}

/** An accept that failed. @property unsure no clear answer came back, so the card may have been bought after all */
type Refusal = { listingId: string; cardName: string; message: string; code?: string; unsure: boolean }

/** Buyers: raw cards posted at one firm price. The first buyer to accept buys the card at it. */
export function MarketPage() {
  const policy = usePolicy()
  const { orgId = '' } = useParams()
  const api = useApi()
  const { data, error, refreshError, reload } = useLoad(() => api<MarketItem[]>('GET', apiPath`/api/orgs/${orgId}/market`), [api, orgId], { keepFresh: true })
  // Wrapped, so "no address on file" (an empty response) is told apart from "still loading".
  const { data: shipTo, error: addressError, refreshError: addressRefreshError, reload: reloadAddress, put: putAddress, recheck: recheckAddress } = useLoad(
    () => api<ShipAddress | null>('GET', apiPath`/api/orgs/${orgId}/ship-address`).then((address) => ({ address })),
    [api, orgId],
  )
  const [confirming, setConfirming] = useState<MarketItem | null>(null)
  const [postage, setPostage] = useState<{ listingId: string; estimate?: PostageEstimate; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [bought, setBought] = useState<{ listingId: string; ok: boolean; text: string } | null>(null)
  // The card leaves the list once bought, so the page may look as if nothing happened: bring the news into view.
  const boughtRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (bought) boughtRef.current?.focus()
  }, [bought])
  // A refusal shows by the card it's about: on a phone the top of the list is off-screen.
  const [failed, setFailed] = useState<Refusal | null>(null)
  // Unless the card has left the list, usually because another buyer was first: then it shows at the top, with focus.
  const listed = (listingId: string) => data === null || data.some((item) => item.listingId === listingId)
  // Tries that got no clear answer, kept whatever else is bought since: the buyer may owe for one without knowing it.
  const [unsure, setUnsure] = useState<Refusal[]>([])
  const doubts = unsure.filter((u) => !listed(u.listingId))
  const gone = failed !== null && !listed(failed.listingId) && !unsure.some((u) => u.listingId === failed.listingId)
  // The page also refreshes by itself, and the card being confirmed may have sold meanwhile: say so, or it just vanishes.
  const [lost, setLost] = useState<string | null>(null)
  const lostRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (lost) lostRef.current?.focus()
  }, [lost])
  const goneRef = useRef<HTMLParagraphElement>(null)
  // Focus goes to the news only when it answers what the buyer just did, not when a later refresh drops a card refused earlier.
  const answering = useRef<string | null>(null)
  useEffect(() => {
    if (answering.current && answering.current === (gone ? failed.listingId : doubts.at(-1)?.listingId)) goneRef.current?.focus()
    answering.current = null
    if (confirming && !busy && data && !data.some((item) => item.listingId === confirming.listingId)) {
      setConfirming(null)
      // An earlier try at it may have bought it after all: that notice already says to check.
      if (!unsure.some((u) => u.listingId === confirming.listingId)) setLost(confirming.card.name)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  async function accept({ listingId, card }: MarketItem) {
    setBought(null)
    setFailed(null)
    setBusy(true)
    try {
      const result = await api<AcceptResult>('POST', apiPath`/api/orgs/${orgId}/market/${listingId}/accept`)
      setUnsure((all) => all.filter((u) => u.listingId !== listingId))
      setBought({
        listingId,
        ok: !result.labelPending,
        text: result.labelPending
          ? `You bought ${card.name}. The seller's label didn't go through yet (${result.labelPending.replace(/\.$/, '')}). Try it again from Your deals, or we'll buy it for you.`
          : `You bought ${card.name}. The seller has a prepaid label to send it to you.`,
      })
    } catch (e) {
      const refusal: Refusal = {
        listingId,
        cardName: card.name,
        message: whyNot(e),
        code: e instanceof ApiError ? e.code : undefined,
        unsure: !(e instanceof ApiError) || e.status >= 500,
      }
      setFailed(refusal)
      // A refusal about the card settles an earlier try at it: the server gives its own buyer the deal again. Others (403,
      // CONFLICT) come before or instead of that check.
      const others = (all: Refusal[]) => all.filter((u) => u.listingId !== listingId)
      if (refusal.unsure) setUnsure((all) => [...others(all), refusal])
      else if (e instanceof ApiError && e.status === 409 && e.code !== 'CONFLICT') setUnsure(others)
    } finally {
      setBusy(false)
      setConfirming(null)
      answering.current = listingId
      reload()
    }
  }

  async function confirm(item: MarketItem) {
    const { listingId } = item
    setLost(null)
    setConfirming(item)
    setPostage({ listingId })
    try {
      const estimate = await api<PostageEstimate>('GET', apiPath`/api/orgs/${orgId}/market/${listingId}/postage`)
      setPostage((p) => (p?.listingId === listingId ? { listingId, estimate } : p))
    } catch (e) {
      setPostage((p) => (p?.listingId === listingId ? { listingId, error: errorText(e) } : p))
    }
  }

  if (error) return <PageError message={error} />
  // The label goes to the buyer's address, and the postage depends on it: ask for it before showing anything to buy.
  if (shipTo && shipTo.address == null) {
    return (
      <>
        <BuyerNav orgId={orgId} />
        <h1>Where should cards ship to?</h1>
        <p className="muted">
          Before you see what's for sale: the seller gets a prepaid label to this address, and we use it to estimate your postage.
        </p>
        <section className="panel">
          <RefreshError message={addressRefreshError} onRetry={reloadAddress} />
          <AddressForm orgId={orgId} onSaved={(address) => putAddress({ address })} />
        </section>
      </>
    )
  }
  return (
    <>
      {/* Counts again after a purchase. */}
      <BuyerNav key={bought?.listingId} orgId={orgId} />
      <h1 className="sr-only">Cards for sale</h1>
      <p className="muted">
        Each raw card has one firm price, based on the grade it's likely to be. Accepting buys it at that price, whatever it grades;
        we send the seller a prepaid label to you, billed to you monthly.
      </p>
      <DigestToggle />
      <RefreshError message={refreshError} onRetry={reload} />
      {doubts.map((u, i) => (
        <p key={u.listingId} ref={i === doubts.length - 1 ? goneRef : undefined} tabIndex={-1} className="alert alert-danger" role="alert">
          We can't tell if you bought {u.cardName}: {u.message.replace(/\.$/, '')}. It's no longer for sale, so check{' '}
          <Link to={`/orgs/${orgId}/deals`}>Your deals</Link>.
        </p>
      ))}
      {gone && (
        <p ref={goneRef} tabIndex={-1} className="alert alert-danger" role="alert">
          You didn't buy {failed.cardName}: {failed.message}
        </p>
      )}
      {lost && (
        <p ref={lostRef} tabIndex={-1} className="alert alert-warning" role="alert">
          {lost} is no longer for sale. You didn't buy it.
        </p>
      )}
      {bought && (
        <div ref={boughtRef} tabIndex={-1} role="status" className={bought.ok ? 'alert alert-success' : 'alert alert-warning'}>
          <p>{bought.text}</p>
          <p>
            <Link to={`/orgs/${orgId}/deals`}>See the deal and how to pay</Link>
          </p>
        </div>
      )}
      <LoadError what="We couldn't check where your cards ship to, so we can't show what's for sale" message={addressError} onRetry={reloadAddress} />
      {(!data || !shipTo) && !addressError && <Loading />}
      {shipTo && data?.length === 0 && (
        <EmptyState title="Nothing posted right now.">
          <p>New cards show here as collectors post them.</p>
        </EmptyState>
      )}
      {shipTo &&
        data?.map((item) => {
          const likely = item.offer.graded ? null : mostLikely(item.offer)
          const closeUp = item.photos.some((p) => p.side === 'DETAIL')
          const quote = postage?.listingId === item.listingId ? postage : null
          return (
            <section key={item.listingId} className="panel listing">
              <div className="listing-top">
                <div>
                  <CardTitle card={item.card} />
                </div>
                <p className="offer-price">{money(item.offer.price)}</p>
              </div>
              {(likely || closeUp) && (
                <p className="chips">
                  {likely && <Chip tone="info">Most likely {likely}</Chip>}
                  {closeUp && <Chip tone="success">Close-up included</Chip>}
                </p>
              )}
              <Photos photos={item.photos} />
              {item.offer.subjectToAuthentication && <p className="alert alert-warning small">Not yet authenticated: check it in hand. If it isn't genuine, you return it at your cost and don't pay.</p>}
              <HowPriced offer={item.offer} />
              <p className="meta">
                Posted {new Date(item.listedAt).toLocaleDateString()}, open until {new Date(item.expiresAt).toLocaleDateString()}.
              </p>
              {confirming?.listingId === item.listingId ? (
                <div className="confirm">
                  <p>You buy it at this price, whatever it grades.</p>
                  {quote?.estimate ? (
                    <PostageLine estimate={quote.estimate} price={item.offer.price} />
                  ) : quote?.error ? (
                    <p>We couldn't estimate the postage ({quote.error.replace(/\.$/, '')}). It's billed to you monthly.</p>
                  ) : (
                    <p className="muted">Estimating postage and insurance…</p>
                  )}
                  <p>
                    You pay the seller {money(item.offer.price)} directly, <strong>within {days(policy.payWithinDays)} of it arriving</strong>.
                  </p>
                  <div className="actions">
                    <button onClick={() => accept(item)} disabled={busy} aria-busy={busy}>
                      Confirm: buy for {money(item.offer.price)}
                    </button>
                    <button className="secondary" onClick={() => setConfirming(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="actions">
                  <button onClick={() => confirm(item)}>Buy</button>
                </div>
              )}
              {failed?.listingId === item.listingId && (
                <p className="error" role="alert">
                  {failed.message}
                  {failed.code === NO_ADDRESS && (
                    <>
                      {' '}
                      <Link to={`/orgs/${orgId}`}>Add your address</Link>
                    </>
                  )}
                </p>
              )}
            </section>
          )
        })}
      {shipTo && <AddressBox orgId={orgId} title="Where cards ship to" address={shipTo.address} onSaved={(address) => putAddress({ address })} onRecheck={recheckAddress} />}
    </>
  )
}

/** Buyers: cards you bought, their labels, and what to record when each one arrives. */
export function DealsPage() {
  const policy = usePolicy()
  const { orgId = '' } = useParams()
  const api = useApi()
  const { data, error, refreshError, reload } = useLoad(() => api<Deal[]>('GET', apiPath`/api/orgs/${orgId}/deals`), [api, orgId], { keepFresh: true })
  const { data: record, error: recordError, refreshError: recordRefreshError, reload: reloadRecord } = useLoad(
    () => api<BuyerOutcomeRecord>('GET', apiPath`/api/orgs/${orgId}/deal-outcomes`),
    [api, orgId],
  )
  // By the deal it's about: on a phone the top of the list is off-screen.
  const [labelError, setLabelError] = useState<{ listingId: string; message: string } | null>(null)
  const [retrying, setRetrying] = useState<string | null>(null)

  async function retryLabel(listingId: string) {
    setLabelError(null)
    setRetrying(listingId)
    try {
      await api('POST', apiPath`/api/orgs/${orgId}/deals/${listingId}/label`)
    } catch (e) {
      setLabelError({ listingId, message: errorText(e) })
    } finally {
      setRetrying(null)
      // After a failure too: no answer may still mean the label was bought.
      reload()
    }
  }

  if (error) return <PageError message={error} />
  return (
    <>
      <BuyerNav orgId={orgId} />
      <h1 className="sr-only">Your deals</h1>
      <RefreshError
        message={refreshError ?? recordRefreshError ?? recordError}
        onRetry={() => {
          reload()
          reloadRecord()
        }}
      />
      {record && <OutcomeRecord record={record} />}
      {!data && <Loading />}
      {data?.length === 0 && (
        <EmptyState title="You haven't bought any cards yet.">
          <p>Cards you buy show here with their labels.</p>
        </EmptyState>
      )}
      {data?.map((deal) => {
        // The timeline carries the tracking number, so the label line below leaves it out when there is one.
        const showTimeline = !deal.cancelled && !!deal.progress && ['SOLD', 'SHIPPED', 'ARRIVED', 'PAID'].includes(deal.progress.stage)
        // The seller can say they got paid before the arrival is recorded: nothing is owed from then on.
        const settled = !!deal.progress?.paidAt || !!deal.progress?.confirmedAt
        return (
        <section key={deal.listingId} className="panel deal">
          {!deal.cancelled && <MoveChip who="buyer" move={whoseMove({ who: 'buyer', label: deal.label, progress: deal.progress, outcome: deal.outcome, payable: !!deal.payTo })} />}
          <div className="listing-top">
            <div>
              <CardTitle card={deal.card} />
            </div>
            <p className="offer-price">{money(deal.offer.price)}</p>
          </div>
          <Photos photos={deal.photos} />
          <p className="small">
            Bought for {money(deal.offer.price)} on {shortDate(deal.acceptedAt)} from {deal.seller.orgName ?? 'a seller'}
            .
            {!deal.cancelled && !deal.outcome && !settled && ` Pay them directly, within ${days(policy.payWithinDays)} of it arriving as shown. Rawmark doesn't handle the money.`}
          </p>
          {!deal.cancelled && !deal.outcome && deal.progress?.confirmedAt && (
            <p className="small">The seller confirmed they got paid, so you owe nothing more.</p>
          )}
          {deal.payTo ? (
            !settled && (
              <p className="small">
                Pay them by <strong>{PAYMENT_METHOD[deal.payTo.method]}</strong>: <strong>{deal.payTo.handle}</strong>
              </p>
            )
          ) : (
            !deal.cancelled &&
            !settled &&
            deal.outcome?.type !== 'RETURNED' && <p className="muted small">The seller hasn't said how to pay them yet: check back here, or contact us if it's been a while.</p>
          )}
          {showTimeline && (
            <DealTimeline
              tracking={deal.label?.trackingCode}
              steps={dealSteps({
                who: 'buyer',
                accepted: deal.acceptedAt,
                label: deal.label,
                progress: deal.progress,
                payWithin: days(policy.payWithinDays),
              })}
            />
          )}
          {deal.cancelled ? (
            <p className="alert alert-danger">
              We cancelled this deal on {shortDate(deal.cancelled.at)}: {deal.cancelled.reason}. You don't owe
              anything for it, and its label isn't billed to you. If you already paid the seller, contact us.
            </p>
          ) : deal.label ? (
            <p className="alert alert-info small">
              {deal.label.carrier} {deal.label.service}
              {!showTimeline && deal.label.trackingCode && `, tracking ${deal.label.trackingCode}`}, insured for {money(deal.label.insuredValue)}.
            </p>
          ) : (
            <div className="alert alert-warning">
              <p>No label yet.</p>
              <div className="actions">
                <button className="secondary" onClick={() => retryLabel(deal.listingId)} disabled={retrying !== null} aria-busy={retrying === deal.listingId}>
                  Try the label again
                </button>
              </div>
              {labelError?.listingId === deal.listingId && <p className="error" role="alert">{labelError.message}</p>}
            </div>
          )}
          {deal.outcome ? (
            <>
              <DealOutcome deal={deal} path={apiPath`/api/orgs/${orgId}/deals/${deal.listingId}`} onSaved={reload} />
              {deal.outcome.type === 'RECEIVED' && deal.progress && deal.progress.stage !== 'RETURNED' && deal.progress.stage !== 'BACK' && record && (
                <DealOutcomeForm
                  path={apiPath`/api/orgs/${orgId}/deals/${deal.listingId}`}
                  latest={record.outcomes.find((o) => o.listingId === deal.listingId) ?? null}
                  onSaved={reloadRecord}
                />
              )}
            </>
          ) : deal.cancelled ? null : deal.label && deal.progress?.stage !== 'SOLD' ? (
            <ArrivalForm path={apiPath`/api/orgs/${orgId}/deals/${deal.listingId}`} onSaved={reload} />
          ) : (
            <p className="muted small">
              Once the seller has shipped it, you can record here how it arrived. Already have it? Contact us and we'll record it for you.
            </p>
          )}
        </section>
        )
      })}
    </>
  )
}

/** What's been recorded on a deal, and what the buyer does next: pay by the date, or send it back. */
function DealOutcome({ deal, path, onSaved }: { deal: Deal; path: string; onSaved: () => void }) {
  const policy = usePolicy()
  const { outcome, progress } = deal
  const date = shortDate
  return (
    <>
      {outcome?.type === 'RECEIVED' && (
        <div className={progress?.paidAt || progress?.confirmedAt ? 'alert alert-success' : 'alert alert-info'}>
          <p>Arrived on {date(outcome.recordedAt)}.</p>
          {progress?.paidAt ? (
            <p>
              You recorded paying {money(progress.pricePaid)} on {date(progress.paidAt)}.
            </p>
          ) : (
            progress?.payBy &&
            !progress.confirmedAt && (
              <p>
                Pay {money(deal.offer.price)} by <strong>{date(progress.payBy)}</strong>.
              </p>
            )
          )}
          {progress?.confirmedAt && <p>The seller confirmed they got paid.</p>}
        </div>
      )}
      {outcome?.type === 'RETURNED' && outcome.returnedReason && (
        <div className="alert alert-warning">
          <p>Returned: {RETURN_REASON[outcome.returnedReason]}.</p>
          {outcome.note && <p>You said: "{outcome.note}"</p>}
          {progress?.stage === 'BACK' ? (
            <p className="small">The seller has it back.</p>
          ) : (
            <p className="small">Send it back tracked, at your cost, within {days(policy.payWithinDays)} of it arriving.{' '}
              {progress?.confirmedAt
                ? "The seller said they got paid. Rawmark doesn't handle the money, so contact us about getting it back."
                : "You don't pay for it."}{' '}
              Zach looks at every return.</p>
          )}
        </div>
      )}
      {outcome?.type === 'INSPECTED' && <p className="alert alert-success">Inspected at PSA {outcome.inspectedGrade}.</p>}
      {progress?.disputedAt && (
        <p className="alert alert-warning small">
          The seller told us about this deal on {date(progress.disputedAt)}
          {outcome?.type !== 'RETURNED' && ", saying they haven't been paid"}. Zach will be in touch.
        </p>
      )}
      {progress?.review && (
        <p className="small">
          From Zach, {date(progress.review.at)}: {progress.review.reason}
        </p>
      )}
      {outcome?.type === 'RECEIVED' && !progress?.paidAt && (
        <PaidForm path={path} price={deal.offer.price} confirmed={!!progress?.confirmedAt} onSaved={onSaved} />
      )}
    </>
  )
}

/**
 * Once you've paid the seller, off the app. Only a record of what you did: Rawmark doesn't handle the money.
 *
 * @param path the deal's API path
 * @param price the firm price: paying anything else needs a reason
 * @param confirmed the seller already said they got paid, so recording the price is optional
 * @param onSaved reloads the deal; recorded is false after a failure, when the form keeps what was typed
 */
export function PaidForm({ path, price, confirmed = false, onSaved }: { path: string; price: number; confirmed?: boolean; onSaved: (recorded: boolean) => void }) {
  const api = useApi()
  const [paid, setPaid] = useState(String(price))
  const [note, setNote] = useState('')
  const differs = parseMoney(paid) !== price
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formError = useFormError(error)

  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    try {
      await api('POST', `${path}/paid`, { pricePaid: parseMoney(paid), note: note || null })
      onSaved(true)
    } catch (err) {
      setError(errorText(err))
      // If the answer was lost on the way, the deal shows it was recorded after all.
      onSaved(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="form" aria-describedby={formError.describedBy}>
      <h3>{confirmed ? 'Record what you paid (optional)' : "Once you've paid"}</h3>
      {confirmed && <p className="small">The seller already has the money. This only keeps the price for the record.</p>}
      <Field label="Price paid ($)" hint={differs ? `That's not the ${money(price)} offer: say why in the note.` : undefined}>
        {(control) => (
          <MoneyInput
            {...control}
            value={paid}
            onChange={(v) => {
              setConfirming(false)
              setPaid(v)
            }}
            min={0}
            className="narrow"
            aria-label="Price paid"
            required
          />
        )}
      </Field>
      <Field label={differs ? 'Note' : 'Note (optional)'}>
        {(control) => (
          <input
            {...control}
            value={note}
            onChange={(e) => {
              setConfirming(false)
              setNote(e.target.value)
            }}
            placeholder={differs ? 'Why you paid a different amount' : 'Note (optional)'}
            aria-label="Note"
            maxLength={2000}
            required={differs}
          />
        )}
      </Field>
      {confirming ? (
        <div className="confirm">
          <p>Record that you paid {money(parseMoney(paid))}? It can't be changed afterwards, and the seller sees it.</p>
          <div className="actions">
            <button type="submit" disabled={busy} aria-busy={busy}>
              Confirm: record it
            </button>
            <button type="button" className="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button type="submit">{confirmed ? 'Record the price' : "I've paid"}</button>
        </div>
      )}
      {formError.message}
    </form>
  )
}

/**
 * Once the card is in hand: it came as shown, or it goes back for one of the allowed reasons. Paying is a
 * step of its own, since the buyer has days to pay (the policy's payWithinDays).
 *
 * @param path the deal's API path: the buyer's, or the admin's (which adds ?buyerOrgId and needs a note)
 * @param onSaved reloads the deal; recorded is false after a failure, when the form keeps what was typed
 */
export function ArrivalForm({ path, onSaved, noteRequired = false }: { path: string; onSaved: (recorded: boolean) => void; noteRequired?: boolean }) {
  const policy = usePolicy()
  const api = useApi()
  // Hidden behind "It arrived", so nothing can be recorded the minute a card is bought. The admin came here to record one.
  const [open, setOpen] = useState(noteRequired)
  // No default for either: nothing can be recorded by accident, and a preselected reason would skew the data.
  const [choice, setChoice] = useState<'arrived' | 'returning' | null>(null)
  const returning = choice === 'returning'
  const [reason, setReason] = useState<DeclinedReason | ''>('')
  const [note, setNote] = useState('')
  const notGenuine = returning && reason === 'NOT_GENUINE'
  const needsNote = noteRequired || notGenuine
  const [busy, setBusy] = useState(false)
  // Recording can't be undone, and the seller sees it: it asks once more, and any change asks again.
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formError = useFormError(error)

  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    try {
      const [base, query] = path.split('?')
      const suffix = query ? `?${query}` : ''
      if (returning) {
        await api('POST', `${base}/returned${suffix}`, { reason, note: note || null })
      } else {
        await api('POST', `${base}/received${suffix}`, { note: note || null })
      }
      onSaved(true)
    } catch (err) {
      setError(errorText(err))
      // If the answer was lost on the way, the deal shows it was recorded after all.
      onSaved(false)
    } finally {
      setBusy(false)
    }
  }

  /** Runs a field's change, and takes back the confirm step: what's being confirmed has changed. */
  function changing<T>(set: (value: T) => void) {
    return (value: T) => {
      setConfirming(false)
      set(value)
    }
  }

  if (!open) {
    return (
      <div className="actions">
        <button className="secondary" onClick={() => setOpen(true)}>
          It arrived
        </button>
      </div>
    )
  }
  return (
    <form onSubmit={save} className="form" aria-describedby={formError.describedBy}>
      <h3>When it arrives</h3>
      <p className="muted small">Record this once the card is in your hands. It can't be changed afterwards, and the seller sees it.</p>
      <div className="choices">
        <label className="choice">
          <input type="radio" name="arrival" checked={choice === 'arrived'} onChange={() => changing(setChoice)('arrived')} /> Arrived as shown
        </label>
        <label className="choice">
          <input type="radio" name="arrival" checked={returning} onChange={() => changing(setChoice)('returning')} /> Sending it back
        </label>
      </div>
      {returning && (
        <Field label="Return reason">
          {(control) => (
            <select
              {...control}
              value={reason}
              onChange={(e) => changing(setReason)(e.target.value as DeclinedReason)}
              aria-label="Return reason"
              required
            >
              <option value="" disabled>
                choose a reason
              </option>
              {(Object.keys(RETURN_REASON) as DeclinedReason[]).map((r) => (
                <option key={r} value={r}>
                  {RETURN_REASON[r]}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {choice && (
        <Field label={needsNote ? 'Note' : 'Note (optional)'}>
          {(control) => (
            <input
              {...control}
              value={note}
              onChange={(e) => changing(setNote)(e.target.value)}
              placeholder={noteRequired ? 'How the card shipped, or why this is recorded by hand' : notGenuine ? "Why you think it isn't genuine" : 'Note (optional)'}
              aria-label="Note"
              maxLength={2000}
              required={needsNote}
            />
          )}
        </Field>
      )}
      {choice &&
        (confirming ? (
          <div className="confirm">
            <p>
              {notGenuine
                ? "Say this card isn't genuine? That's a serious thing to tell a seller: they see it with your note, and Zach reviews it."
                : returning
                  ? `Record that you're sending it back: ${RETURN_REASON[reason as DeclinedReason]}?`
                  : `Record that it arrived as shown? The ${days(policy.payWithinDays)} to pay start now.`}
            </p>
            <div className="actions">
              <button type="submit" className={notGenuine ? 'danger' : undefined} disabled={busy} aria-busy={busy}>
                {notGenuine ? "Confirm: it isn't genuine" : 'Confirm: record it'}
              </button>
              <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="actions">
            <button type="submit">Record</button>
          </div>
        ))}
      {formError.message}
    </form>
  )
}
