import type { DealProgress, Outcome, ShippingLabel } from './api'
import { shortDate as date } from './format'

export type StepState = 'done' | 'current' | 'upcoming'
export type Step = { key: string; title: string; detail?: string; state: StepState }

/**
 * The stages of a sale in order, each done, current (the first not done) or upcoming, from what the API already says.
 * Returned and cancelled sales have their own notices instead of a timeline.
 *
 * @param who whose view it is: the seller ships and is paid, the buyer pays
 * @param accepted when the buyer accepted
 * @param payWithin how long the buyer has to pay once it arrives, in words ("7 days")
 */
export function dealSteps({
  who,
  accepted,
  label,
  progress,
  payWithin,
}: {
  who: 'seller' | 'buyer'
  accepted: string
  label: ShippingLabel | null
  progress: DealProgress | null
  payWithin: string
}): Step[] {
  const shipped = !!progress?.shippedAt || (!!progress && progress.stage !== 'SOLD')
  const arrived = !!progress?.arrivedAt
  const seller = who === 'seller'
  // Only the seller's word says the money came: to them, a buyer who recorded paying has just said so.
  const unconfirmed = seller && !!progress?.paidAt && !progress.confirmedAt
  const paid = !unconfirmed && (!!progress?.paidAt || !!progress?.confirmedAt)

  const raw: (Omit<Step, 'state'> & { done: boolean })[] = []
  const add = (done: boolean, key: string, title: string, detail?: string) => raw.push({ done, key, title, detail })

  add(true, 'accepted', seller ? 'Buyer accepted' : 'You accepted', date(accepted))
  add(!!label || shipped, 'label', 'Label ready', label ? date(label.boughtAt) : undefined)
  add(
    shipped,
    'ship',
    // The seller ships; the buyer waits for it. Each role gets its own words.
    shipped
      ? 'Shipped'
      : seller
        ? label
          ? `Ship it by ${date(label.shipBy)}`
          : 'Ship it'
        : label
          ? `Seller ships by ${date(label.shipBy)}`
          : 'Seller ships',
    progress?.shippedAt ? date(progress.shippedAt) : undefined,
  )
  add(arrived, 'arrive', arrived ? 'Arrived' : 'Arrives', progress?.arrivedAt ? date(progress.arrivedAt) : undefined)
  add(
    paid,
    'pay',
    paid
      ? seller
        ? 'Buyer paid you'
        : 'You paid the seller'
      : unconfirmed
        ? 'Buyer says they paid you'
        : seller
          ? `Buyer pays you within ${payWithin}`
          : `You pay the seller within ${payWithin}`,
    progress?.confirmedAt
      ? `${date(progress.confirmedAt)}, confirmed`
      : progress?.paidAt
        ? date(progress.paidAt)
        : progress?.payBy
          ? `By ${date(progress.payBy)}`
          : undefined,
  )

  let currentTaken = false
  return raw.map(({ done, ...step }) => {
    if (done) return { ...step, state: 'done' as const }
    if (!currentTaken) {
      currentTaken = true
      return { ...step, state: 'current' as const }
    }
    return { ...step, state: 'upcoming' as const }
  })
}

export type Move = 'yours' | 'theirs' | 'ours' | 'closed'

/**
 * Who a deal is waiting on, from what each side has said, or null where that isn't certain: a card in the post either way,
 * a payment question the two sides settle with our help, or something that hasn't loaded. Saying nothing beats sending
 * someone the wrong way.
 *
 * @param who whose view it is
 * @param label the label, or null while there is none the seller can use
 * @param outcome what the buyer recorded; deals inspected under the old rules have no steps left to take here
 * @param payable whether the seller has said how to be paid; null while that isn't known
 */
export function whoseMove({
  who,
  label,
  progress,
  outcome,
  payable,
}: {
  who: 'seller' | 'buyer'
  label: ShippingLabel | null
  progress: DealProgress | null
  outcome: Outcome | null
  payable: boolean | null
}): Move | null {
  const seller = who === 'seller'
  const stage = progress?.stage ?? 'SOLD'
  const open = !!progress?.disputedAt
  if (stage === 'BACK' || outcome?.type === 'INSPECTED') return null
  // Only the seller can say it's back, so we can't tell a card still to be sent from one in the post.
  if (stage === 'RETURNED') return open && !progress?.confirmedAt ? 'ours' : null
  // Once the seller says they're paid nothing is owed, but a card still in the post hasn't finished its journey.
  if (progress?.confirmedAt) return progress.arrivedAt ? 'closed' : null
  if (progress?.paidAt) {
    // Said to be unpaid after the buyer recorded paying: the two disagree, so it's with us.
    if (progress.disputedAt && new Date(progress.disputedAt) > new Date(progress.paidAt)) return 'ours'
    return seller ? 'yours' : 'theirs'
  }
  if (stage === 'SHIPPED' || stage === 'ARRIVED') {
    if (payable === null) return null
    if (!payable) return seller ? 'yours' : null
    // A seller who told us they're unpaid is waiting on us; the buyer still has to pay, whatever we're doing about it.
    if (seller) return open ? 'ours' : 'theirs'
    return stage === 'ARRIVED' ? 'yours' : null
  }
  // Without a label nobody can ship. We buy it, though the buyer can also try again.
  if (!label) return seller ? 'ours' : null
  return seller ? 'yours' : 'theirs'
}
