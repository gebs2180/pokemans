import { useState } from 'react'
import { apiPath, money, PAYMENT_METHOD, RETURN_REASON, type Listing, type ShipAddress } from '../api'
import { CONTACT } from '../contact'
import { safeHref } from '../safeHref'
import { shortDate } from '../format'
import { Field } from '../ui'
import { AddressForm } from './AddressForm'
import { days, usePolicy } from '../policy'
import { DealTimeline } from './DealTimeline'
import { MoveChip } from './MoveChip'
import { dealSteps, whoseMove } from '../dealSteps'

const date = shortDate

/** "by Venmo (@sam)", or nothing when the seller hasn't said. */
function how(address: ShipAddress | null | undefined) {
  return address?.paymentMethod ? `, by ${PAYMENT_METHOD[address.paymentMethod]} (${address.paymentHandle})` : ''
}

/**
 * A card a buyer took, from Sold on: each stage says what happened and what the seller does next. Rawmark
 * doesn't handle the money, so all of this only records what the two sides say.
 *
 * @param act runs a seller action, and reloads the sale and the card's status; says whether it was recorded
 */
export function SoldPanel({
  orgId,
  listing,
  price,
  address,
  busy,
  act,
  onAddressSaved,
}: {
  orgId: string
  listing: Listing
  price: number | undefined
  address: ShipAddress | null | undefined
  busy: boolean
  act: (method: string, path: string, body?: unknown) => Promise<boolean>
  onAddressSaved: (saved: ShipAddress) => void
}) {
  const policy = usePolicy()
  // Each of these is recorded for good and the other side sees it: each asks once more.
  const [confirming, setConfirming] = useState<'shipped' | 'paid' | 'notPaid' | 'back' | 'disagree' | null>(null)
  // The amount the seller is being asked to confirm.
  const [asked, setAsked] = useState('')
  // Each step keeps its own note: a reason for one must never be sent as the other's.
  const [notes, setNotes] = useState({ notPaid: '', disagree: '' })
  // Read when the seller taps, since the clock has no place in a render.
  const [beforePayBy, setBeforePayBy] = useState(false)
  const progress = listing.progress
  const stage = progress?.stage ?? 'SOLD'
  const label = listing.label
  const labelHref = safeHref(label?.labelUrl)
  // A step that wasn't recorded stays open with its note, so trying again is one tap and nothing is typed twice.
  const say = async (action: string, body?: unknown) => {
    if (!(await act('POST', `${apiPath`/api/orgs/${orgId}/listings/${listing.id}`}/${action}`, body))) return
    setConfirming(null)
    setNotes({ notPaid: '', disagree: '' })
  }
  // Recorded, whatever the answer said (it can be lost on the way): done with the step.
  if (progress?.disputedAt && (confirming === 'notPaid' || confirming === 'disagree')) {
    setConfirming(null)
    setNotes({ notPaid: '', disagree: '' })
  }
  const amount = price === undefined ? 'the price' : money(price)
  // What the buyer says they sent, which may not be the full price: the seller must never agree to more than that.
  const sent = progress?.paidAt && progress.pricePaid != null ? money(progress.pricePaid) : amount
  // The page refreshes by itself, and the buyer may record another amount meanwhile: that's a new question.
  if (confirming === 'paid' && asked !== sent) setConfirming(null)
  const tracking = label && (
    <p className="small">
      {label.carrier} {label.service}, insured for {money(label.insuredValue)}
    </p>
  )
  /** @param noteFor asks for that step's note too, under noteLabel; @param needsNote it can't be left empty */
  const confirmStep = (question: string, button: string, onConfirm: () => void, noteFor?: keyof typeof notes, noteLabel?: string, needsNote = false) => (
    <div className="confirm">
      <p>{question}</p>
      {noteFor && (
        <Field label={noteLabel}>
          {(control) => <input {...control} value={notes[noteFor]} onChange={(e) => setNotes({ ...notes, [noteFor]: e.target.value })} maxLength={2000} required={needsNote} />}
        </Field>
      )}
      <div className="actions">
        <button onClick={onConfirm} disabled={busy || (needsNote && !(noteFor && notes[noteFor].trim()))} aria-busy={busy}>
          {button}
        </button>
        <button className="secondary" onClick={() => setConfirming(null)} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )

  const paymentAnswer =
    progress?.confirmedAt ? null : confirming === 'paid' ? (
      confirmStep(`Confirm you got ${sent}${sent === amount ? '' : `, not the ${amount} it sold for`}? This closes the deal, and the buyer sees it.`, 'Confirm: I got paid', () => say('payment-confirmed'))
    ) : confirming === 'notPaid' ? (
      confirmStep(
        beforePayBy && progress?.payBy
          ? `They have until ${date(progress.payBy)} to pay. Tell us now anyway? We'll follow it up with them.`
          : "Tell us you haven't been paid? We'll follow it up with them. We can't pay you ourselves: Rawmark doesn't handle the money.",
        'Confirm: I haven\'t been paid',
        () => say('dispute', { note: notes.notPaid || null }),
        'notPaid',
        'Anything we should know (optional)',
      )
    ) : (
      <div className="actions">
        <button
          onClick={() => {
            setAsked(sent)
            setConfirming('paid')
          }}
          disabled={busy}
        >
          I got paid
        </button>
        {!progress?.disputedAt && (
          <button
            className="secondary"
            onClick={() => {
              setBeforePayBy(!!progress?.payBy && new Date(progress.payBy).getTime() > Date.now())
              setConfirming('notPaid')
            }}
            disabled={busy}
          >
            I haven't been paid
          </button>
        )}
      </div>
    )

  // A handle can be missing on a card posted before sellers gave one: the buyer can't pay until it's there.
  const needsHandle = address && !address.paymentHandle && (stage === 'SOLD' || stage === 'SHIPPED' || stage === 'ARRIVED')

  return (
    <>
      {needsHandle && (
        <div className="panel">
          <p className="alert alert-warning">The buyer can't pay you until you say how. Add your payment details.</p>
          <AddressForm orgId={orgId} payment initial={address} onSaved={onAddressSaved} />
        </div>
      )}
      {/* What to do now comes first, then how the sale has gone so far. */}
      <div className="sale">
        <MoveChip who="seller" move={whoseMove({ who: 'seller', label: labelHref ? label : null, progress, outcome: listing.outcome, payable: address ? !!address.paymentHandle : null })} />
        <p className="muted">Sold to a buyer on {date(listing.closedAt!)}.</p>
        {stage === 'SOLD' && (
          <>
            {label && labelHref && <p className="alert-title">Ship it by {date(label.shipBy)}</p>}
            <p>
              They pay you {amount} directly{how(address)}, within {days(policy.payWithinDays)} of it arriving as shown. Rawmark doesn't handle the money.
            </p>
            {label && labelHref ? (
              <>
                <p className="actions">
                  <a href={labelHref} target="_blank" rel="noreferrer" className="button">
                    Print your prepaid label
                  </a>
                </p>
                {tracking}
                <p className="sale-sub">How to ship it</p>
                <ul className="small">
                  <li>Put the card in a sleeve, then a toploader, in a bubble mailer.</li>
                  <li>Stick this label on the mailer. Use only this label: it's the insured one.</li>
                  <li>Hand it to the carrier by {date(label.shipBy)}.</li>
                </ul>
                {confirming === 'shipped' ? (
                  confirmStep("Has the carrier got it? We take the label away once you say so, since it's used.", "Confirm: it's shipped", () => say('shipped'))
                ) : (
                  <div className="actions">
                    <button className="secondary" onClick={() => setConfirming('shipped')} disabled={busy}>
                      I've shipped it
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className="alert alert-warning">
                Your prepaid label isn't ready yet: buying it didn't go through. Don't ship the card until the label shows here; we'll be in
                touch.
              </p>
            )}
          </>
        )}
        {stage === 'SHIPPED' && (
          <>
            <p className="alert-title">Shipped</p>
            {tracking}
            <p>
              The buyer records it when it arrives. They then have {days(policy.payWithinDays)} to pay you {amount} directly{how(address)}, and you'll see the
              pay-by date here.
            </p>
          </>
        )}
        {stage === 'ARRIVED' && (
          <>
            <p className="alert-title">Arrived on {date(progress!.arrivedAt!)}</p>
            {listing.outcome?.note && <p>"{listing.outcome.note}"</p>}
            <p>
              They pay you {amount} directly{how(address)}, by <strong>{date(progress!.payBy!)}</strong>.
            </p>
          </>
        )}
        {stage === 'PAID' &&
          (progress!.confirmedAt ? (
            <>
              <p className="alert-title">Paid</p>
              <p>You confirmed you got paid on {date(progress!.confirmedAt)}. Nothing more to do.</p>
            </>
          ) : (
            <>
              <p className="alert-title">Paid, they say</p>
              <p>
                They recorded paying {money(progress!.pricePaid)} on {date(progress!.paidAt!)}
                {progress!.paidNote ? `: "${progress!.paidNote}"` : '.'} Did you get it?
              </p>
            </>
          ))}
        {(stage === 'SHIPPED' || stage === 'ARRIVED' || stage === 'PAID') && paymentAnswer}
        {/* Their one report was before the buyer said they paid, so "no" can't be recorded again: this is how they say it. */}
        {stage === 'PAID' && !progress!.confirmedAt && progress!.disputedAt && new Date(progress!.disputedAt) <= new Date(progress!.paidAt!) && (
          <p className="small">
            Still haven't been paid? Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
        )}
        {(stage === 'RETURNED' || stage === 'BACK') && listing.outcome?.returnedReason && (
          <>
            <p className="alert-title">Returned: {RETURN_REASON[listing.outcome.returnedReason]}</p>
            {listing.outcome.note && <p>They said: "{listing.outcome.note}"</p>}
          </>
        )}
        {stage === 'RETURNED' && (
          <>
            <p className="small">
              <strong>What happens next:</strong> they send it back to you, tracked and at their cost
              {progress?.confirmedAt
                ? ". You said you got paid, and Rawmark doesn't handle the money, so contact us about settling that. "
                : ", and they don't pay for it. "}
              Zach looks at every return, from the photos and what each of you says.
              {listing.outcome?.returnedReason === 'NOT_GENUINE' && " Because they say it isn't genuine, it can't get a new offer until he has."}
            </p>
            {confirming === 'back' ? (
              confirmStep('Is the card back in your hands? This ends the sale.', "Confirm: it's back", () => say('card-back'))
            ) : confirming === 'disagree' ? (
              confirmStep('Tell Zach why you disagree. The buyer won\'t see this.', 'Send it to Zach', () => say('dispute', { note: notes.disagree }), 'disagree', 'Why you disagree', true)
            ) : (
              <div className="actions">
                <button onClick={() => setConfirming('back')} disabled={busy}>
                  The card's back with me
                </button>
                {!progress?.disputedAt && (
                  <button className="secondary" onClick={() => setConfirming('disagree')} disabled={busy}>
                    I disagree
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {stage === 'BACK' && <p>Back with you since {date(progress!.cardBackAt!)}.</p>}
        {progress?.disputedAt && (
          <p className="small">
            You told us about this on {date(progress.disputedAt)}
            {progress.disputeNote && `: "${progress.disputeNote}"`}. Zach will be in touch.
          </p>
        )}
        {progress?.review && (
          <p className="small">
            From Zach, {date(progress.review.at)}: {progress.review.reason}
          </p>
        )}
        {(stage === 'SOLD' || stage === 'SHIPPED' || stage === 'ARRIVED' || stage === 'PAID') && (
          <DealTimeline
            tracking={label?.trackingCode}
            steps={dealSteps({
              who: 'seller',
              accepted: listing.closedAt!,
              label,
              progress,
              payWithin: days(policy.payWithinDays),
            })}
          />
        )}
      </div>
    </>
  )
}
