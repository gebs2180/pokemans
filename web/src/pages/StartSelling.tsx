import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useApi, type SellingState } from '../api'
import { CONTACT } from '../contact'
import { message } from '../format'
import { EmptyState, Field, Loading, PageError } from '../ui'
import { useFormError } from '../useFormError'
import { useLoad } from '../useLoad'

/**
 * Self-serve seller sign-up (Zach, 2026-12-09), for a signed-in login with no org while it's switched on: a name, the
 * seller terms and an optional training opt-in open a seller account. The first few a day are let in at once; the rest
 * wait for Zach.
 */
export function StartSelling({ onDone }: { onDone: () => void }) {
  const api = useApi()
  const { data: state, error } = useLoad(() => api<SellingState>('GET', '/api/me/selling'), [api])
  if (error) return <PageError message={error} />
  if (!state) return <Loading />
  if (!state.emailVerified) {
    return (
      <EmptyState title="Verify your email to start selling.">
        Open the link in the email we sent when you signed up, then sign out and back in.
      </EmptyState>
    )
  }
  return <StartSellingForm state={state} onDone={onDone} />
}

function StartSellingForm({ state, onDone }: { state: SellingState; onDone: () => void }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [training, setTraining] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formError = useFormError(error)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await api('POST', '/api/me/selling', {
        orgName: name,
        termsVersion: state.terms.version,
        trainingOptIn: training,
        trainingVersion: training ? state.training.version : null,
      })
      onDone()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="form" aria-describedby={formError.describedBy}>
      <h2>Start selling</h2>
      <ul>
        <li>Photograph each raw card, front and back.</li>
        <li>We check it and make one firm offer. Buyers can take it at that price.</li>
        <li>New sellers come in a few a day; if today's places are taken, you'll wait a little and we'll email you.</li>
      </ul>
      <p className="muted">
        <Link to="/how-it-works">Read how it works in full</Link>
      </p>
      <Field label="Seller name" hint="Your name or your shop's.">
        {(control) => <input {...control} value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />}
      </Field>
      <h3>The seller terms</h3>
      <div className="terms terms-full" role="region" aria-label="Seller terms">
        {state.terms.text.split(/\n\s*\n/).map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required /> I accept the seller terms
      </label>
      <h3>Helping us grade (optional)</h3>
      <p className="muted small">{state.training.text}</p>
      <label className="check">
        <input type="checkbox" checked={training} onChange={(e) => setTraining(e.target.checked)} /> Use my photos and grades to
        train Rawmark's grading
      </label>
      <div className="actions">
        <button type="submit" disabled={busy || !agreed || !name.trim()} aria-busy={busy}>
          Start selling
        </button>
      </div>
      {formError.message}
    </form>
  )
}

/**
 * In place of the binder for a self-serve seller not let in yet, or declined: says where they stand. A decline is final
 * for that account: they write to us rather than sign up again.
 */
export function Waitlist({ status }: { status: 'WAITING' | 'DECLINED' }) {
  const api = useApi()
  const declined = status === 'DECLINED'
  const { data } = useLoad(
    () => (declined ? api<SellingState>('GET', '/api/me/selling') : Promise.resolve(null)),
    [api, declined],
  )
  if (!declined) {
    return (
      <EmptyState title="You're on the waitlist.">
        We let new sellers in a few a day. We'll email you when you're in, and then you can add your cards here.
      </EmptyState>
    )
  }
  return (
    <EmptyState title="We couldn't take you on as a seller.">
      {data?.note && <>Why: {data.note} </>}
      Questions? Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
    </EmptyState>
  )
}
