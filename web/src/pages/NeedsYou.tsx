import { Link } from 'react-router'
import { apiPath, shortDate, SIDE_LABEL, useApi, type Membership, type NeedsYouItem } from '../api'
import { CardHero, CardLight } from '../CardHero'
import { isHolo } from '../cardPick'
import { OfferPrice } from '../OfferPrice'
import { safeHref } from '../safeHref'
import { Chip, LoadError, RefreshError, type Tone } from '../ui'
import { useLoad } from '../useLoad'

/** The chip and the line under it: what's waiting, and by when. */
function describe(item: NeedsYouItem): { chip: string; tone: Tone; detail: string } {
  const due = item.due ? shortDate(item.due) : ''
  switch (item.need) {
    case 'LABEL_READY':
      return item.due && new Date(item.due) < new Date()
        ? { chip: `Was due ${due}`, tone: 'danger', detail: "Your prepaid label is ready and the ship-by date has passed. Open the card to say you've shipped it." }
        : { chip: `Ship by ${due}`, tone: 'warning', detail: "Your prepaid label is ready. Once it's with the carrier, open the card to say so." }
    case 'PAYMENT_DUE':
      return item.due && new Date(item.due) < new Date()
        ? { chip: `Payment was due ${due}`, tone: 'danger', detail: "It arrived and the pay-by date has passed. Open the card to tell us whether you've been paid." }
        : { chip: `Buyer pays by ${due}`, tone: 'info', detail: "It arrived. Open the card to tell us when you've been paid." }
    case 'PAYMENT_CHECK':
      return { chip: 'Did you get paid?', tone: 'warning', detail: "The buyer says they've paid you. Open the card to tell us whether you got it." }
    case 'CARD_RETURNING':
      return { chip: 'Coming back to you', tone: 'warning', detail: 'The buyer is sending it back. Open the card once you have it.' }
    case 'OFFER_EXPIRING':
      return { chip: `Offer ends ${due}`, tone: 'warning', detail: 'Sell at it before then, or it lapses.' }
    case 'OFFER_READY':
      return { chip: `Good until ${due}`, tone: 'info', detail: 'You have an offer: sell at it, or let it expire.' }
    case 'GET_OFFER':
      return { chip: 'Get your offer', tone: 'info', detail: "We've reviewed it, so it's ready to price." }
    case 'CONFIRM_CARD':
      return { chip: 'Which card is it?', tone: 'warning', detail: 'Tell us which card this is, so we can price it.' }
    case 'CHECKING':
      return { chip: 'Checking', tone: 'neutral', detail: "We're checking it." }
    case 'RETAKE':
      return {
        chip: `Retake ${item.sides.map((s) => SIDE_LABEL[s].toLowerCase()).join(' and ')}`,
        tone: 'warning',
        detail: "A photo didn't pass. Open the card to see why.",
      }
  }
}

/**
 * Everything waiting on the seller, soonest first, across their orgs, then a quiet count of the cards we're checking
 * (review finding 2).
 */
export function NeedsYou({ orgs }: { orgs: Membership[] }) {
  const api = useApi()
  const { data, error, refreshError, reload } = useLoad(async () => {
    const lists = await Promise.all(
      orgs.map(async (org) => {
        const items = await api<NeedsYouItem[]>('GET', apiPath`/api/orgs/${org.orgId}/needs-you`)
        return items.map((item) => ({ ...item, orgId: org.orgId }))
      }),
    )
    return lists.flat().sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, orgs.map((o) => o.orgId).join()], { keepFresh: true })

  if (error) return <LoadError what="We couldn't load what needs you" message={error} onRetry={reload} />
  const stale = <RefreshError message={refreshError} onRetry={reload} />
  if (!data || data.length === 0) return stale
  const waiting = data.filter((item) => item.need !== 'CHECKING')
  const checking = data.length - waiting.length
  // The soonest one leads the page as its card, when there's a photo to show.
  const lead = waiting[0]
  const leadPhoto = safeHref(lead?.frontUrl)

  return (
    <section aria-label="Needs you">
      <h2>Needs you</h2>
      {leadPhoto && <CardLight src={leadPhoto} />}
      {stale}
      {waiting.length === 0 && <p className="muted">Nothing needs you right now.</p>}
      <ul className="tile-list">
        {waiting.map((item) => {
          const { chip, tone, detail } = describe(item)
          return (
            <li key={item.cardId} className={item === lead && leadPhoto ? 'tile need-lead' : 'tile'}>
              {item === lead && leadPhoto && <CardHero src={leadPhoto} foil={isHolo(item.label)} />}
              <div className="tile-head">
                <Link to={`/orgs/${item.orgId}/cards/${item.cardId}`}>{item.label}</Link>
                <Chip tone={tone}>{chip}</Chip>
              </div>
              {/* The chip above says until when. */}
              <OfferPrice offer={item.offer} />
              <span className="muted">{detail}</span>
            </li>
          )
        })}
      </ul>
      {checking > 0 && (
        <p className="muted">
          We're checking {checking === 1 ? '1 card' : `${checking} cards`}. We'll email you when each offer is ready.
        </p>
      )}
    </section>
  )
}
