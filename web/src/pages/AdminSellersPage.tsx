import { useState } from 'react'
import { Link } from 'react-router'
import { apiPath, useApi, type SellerRequest } from '../api'
import { message } from '../format'
import { EmptyState, Field, Loading, PageError, RefreshError } from '../ui'
import { useLoad } from '../useLoad'

/**
 * The seller waitlist (Zach, 2026-12-09): self-serve sign-ups past the day's automatic number wait here. Admit one or
 * several at once, or decline one with a reason they see and are emailed. Below, the last ones answered, automatic
 * admits included.
 */
export function AdminSellersPage() {
  const api = useApi()
  const { data, error, refreshError, reload } = useLoad(() => api<SellerRequest[]>('GET', '/api/admin/sellers'), [api])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  if (error) return <PageError message={error} />
  if (!data) return <Loading />

  const waiting = data.filter((r) => r.admitted === null)
  const answered = data.filter((r) => r.admitted !== null)
  const chosen = waiting.filter((r) => picked.has(r.id))

  function toggle(id: string) {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  async function admitChosen() {
    setBulkError(null)
    setBusy(true)
    try {
      await api('POST', '/api/admin/sellers/admit', { ids: chosen.map((r) => r.id) })
      setPicked(new Set())
      reload()
    } catch (err) {
      setBulkError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p>
        <Link to="/admin">← Admin</Link>
      </p>
      <h1>Seller waitlist</h1>
      <RefreshError message={refreshError} onRetry={reload} />
      {waiting.length === 0 ? (
        <EmptyState title="Nobody is waiting.">New sign-ups past today's automatic number show up here.</EmptyState>
      ) : (
        <>
          <div className="actions">
            <button onClick={() => setPicked(chosen.length === waiting.length ? new Set() : new Set(waiting.map((r) => r.id)))}
              className="secondary" disabled={busy}>
              {chosen.length === waiting.length ? 'Clear' : 'Pick all'}
            </button>
            <button onClick={() => void admitChosen()} disabled={busy || chosen.length === 0}>
              {chosen.length > 0 ? `Admit ${chosen.length} picked` : 'Admit picked'}
            </button>
          </div>
          {bulkError && <p className="error" role="alert">{bulkError}</p>}
          <ul className="list">
            {waiting.map((r) => (
              <Waiting key={r.id} request={r} picked={picked.has(r.id)} onPick={() => toggle(r.id)} onDecided={reload} />
            ))}
          </ul>
        </>
      )}
      {answered.length > 0 && (
        <>
          <h2>Answered lately</h2>
          <ul className="list">
            {answered.map((r) => (
              <li key={r.id}>
                <Who request={r} /> <strong>{r.admitted ? 'Admitted' : 'Declined'}</strong>{' '}
                <span className="muted">
                  {r.decidedAt && new Date(r.decidedAt).toLocaleDateString()}{' '}
                  {r.automatic ? 'automatically' : `by ${r.decidedBy ?? 'someone since removed'}`}
                </span>
                {r.note && <p className="muted small">{r.note}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

function Who({ request: r }: { request: SellerRequest }) {
  return (
    <>
      <Link to={`/orgs/${r.orgId}`}>{r.orgName}</Link> <span className="muted">{r.email}</span>{' '}
      <span className="muted">signed up {new Date(r.appliedAt).toLocaleString()}</span>
      {r.trainingOptIn && <span className="muted"> · training opt-in</span>}
      {r.attempt > 1 && <span className="muted"> · asking again ({r.attempt})</span>}
    </>
  )
}

function Waiting({ request: r, picked, onPick, onDecided }: {
  request: SellerRequest
  picked: boolean
  onPick: () => void
  onDecided: () => void
}) {
  const api = useApi()
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function decide(admit: boolean) {
    setError(null)
    setBusy(true)
    try {
      if (admit) await api('POST', apiPath`/api/admin/sellers/${r.id}/admit`)
      else await api('POST', apiPath`/api/admin/sellers/${r.id}/decline`, { note })
      onDecided()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      <label className="check">
        <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Pick ${r.orgName ?? r.email ?? 'this sign-up'}`} />{' '}
        <Who request={r} />
      </label>
      <div className="actions">
        <button onClick={() => void decide(true)} disabled={busy}>
          Admit
        </button>
        <button className="secondary" aria-expanded={declining} onClick={() => setDeclining(!declining)} disabled={busy}>
          Decline
        </button>
      </div>
      {declining && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            void decide(false)
          }}
        >
          <Field label="Why" hint="They see this on their home page and in the email.">
            {(control) => <textarea {...control} value={note} onChange={(e) => setNote(e.target.value)} required maxLength={2000} />}
          </Field>
          <div className="actions">
            <button type="submit" disabled={busy || !note.trim()}>
              Decline
            </button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  )
}
