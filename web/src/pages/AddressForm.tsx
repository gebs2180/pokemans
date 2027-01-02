import { useState, type FormEvent } from 'react'
import { apiPath, PAYMENT_METHOD, useApi, type PaymentMethod, type ShipAddress } from '../api'
import { Field, LoadError, RefreshError } from '../ui'
import { useFormError } from '../useFormError'
import { useLoad } from '../useLoad'
import { message } from '../format'

const EMPTY = { name: '', company: '', street1: '', street2: '', city: '', state: '', zip: '', phone: '' }

const HANDLE_HINT: Record<PaymentMethod, string> = {
  PAYPAL: 'The email on your PayPal account',
  VENMO: 'Your Venmo username, e.g. @sam-cards',
  ZELLE: 'The email or phone number on your Zelle',
}

/**
 * A US shipping address for the org: where a seller ships from, or a buyer's cards go to.
 *
 * @param payment a seller's form: also asks how they get paid, which the buyer sees once they accept
 * @param initial what's on file, so changing one line doesn't mean typing all of it again
 * @param onSaved gets the address now on file, so nothing shows or refills the old one while a reload runs
 * @param onCancel back to what's on file; none when there's nothing to go back to. {@code recheck} is true after a failed
 *   save: it may have gone through with only the answer lost, so load the address again rather than show the old one
 */
export function AddressForm({
  orgId,
  onSaved,
  onCancel,
  payment = false,
  initial,
}: {
  orgId: string
  onSaved: (saved: ShipAddress) => void
  onCancel?: (recheck: boolean) => void
  payment?: boolean
  initial?: ShipAddress | null
}) {
  const api = useApi()
  const [a, setA] = useState(
    initial
      ? {
          ...EMPTY,
          name: initial.name,
          company: initial.company ?? '',
          street1: initial.street1,
          street2: initial.street2 ?? '',
          city: initial.city,
          state: initial.state,
          zip: initial.zip,
          phone: initial.phone ?? '',
        }
      : EMPTY,
  )
  const [method, setMethod] = useState<PaymentMethod | ''>(initial?.paymentMethod ?? '')
  const [handle, setHandle] = useState(initial?.paymentHandle ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formError = useFormError(error)

  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const saved = await api<ShipAddress>('POST', apiPath`/api/orgs/${orgId}/ship-address`, {
        ...a,
        company: a.company || null,
        street2: a.street2 || null,
        phone: a.phone || null,
        ...(payment ? { paymentMethod: method, paymentHandle: handle } : {}),
      })
      onSaved(saved)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  // Each field's visible label is its accessible name.
  const field = (key: keyof typeof EMPTY, label: string, extra: Record<string, unknown> = {}) => (
    <Field label={label}>
      {(control) => (
        <input
          {...control}
          value={a[key]}
          onChange={(e) => setA({ ...a, [key]: key === 'state' ? e.target.value.toUpperCase() : e.target.value })}
          {...extra}
        />
      )}
    </Field>
  )

  return (
    <form onSubmit={save} className="form" aria-describedby={formError.describedBy}>
      {field('name', 'Name', { required: true, maxLength: 100, autoComplete: 'name' })}
      {field('company', 'Company (optional)', { maxLength: 100, autoComplete: 'organization' })}
      {field('street1', 'Street address', { required: true, maxLength: 200, autoComplete: 'address-line1' })}
      {field('street2', 'Apartment, suite (optional)', { maxLength: 200, autoComplete: 'address-line2' })}
      <div className="field-row">
        {field('city', 'City', { required: true, maxLength: 100, autoComplete: 'address-level2' })}
        {field('state', 'State', {
          required: true,
          pattern: '[A-Z]{2}',
          maxLength: 2,
          autoComplete: 'address-level1',
          placeholder: 'State, e.g. IL',
          title: 'The two-letter state code, e.g. IL',
        })}
        {field('zip', 'ZIP code', {
          required: true,
          pattern: '\\d{5}(-\\d{4})?',
          autoComplete: 'postal-code',
          inputMode: 'numeric',
          title: 'A 5-digit ZIP code, e.g. 62701',
        })}
      </div>
      {field('phone', 'Phone (optional, for the carrier)', { maxLength: 30, autoComplete: 'tel', type: 'tel' })}
      {payment && (
        <>
          <h3>How do you want to be paid?</h3>
          <p className="muted small">
            The buyer pays you directly. We show them this only once they've bought your card. Rawmark doesn't handle the money.
          </p>
          <Field label="Pay me by">
            {(control) => (
              <select {...control} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} required>
                <option value="" disabled>
                  choose one
                </option>
                {(Object.keys(PAYMENT_METHOD) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD[m]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Your payment details" hint={method ? HANDLE_HINT[method] : undefined}>
            {(control) => <input {...control} value={handle} onChange={(e) => setHandle(e.target.value)} required maxLength={100} />}
          </Field>
        </>
      )}
      <div className="actions">
        <button type="submit" disabled={busy} aria-busy={busy}>
          {payment ? 'Save' : 'Save address'}
        </button>
        {onCancel && (
          <button type="button" className="secondary" onClick={() => onCancel(error !== null)} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
      {formError.message}
    </form>
  )
}

/** The org's current address, with a form to set or change it. */
export function AddressPanel({ orgId, title }: { orgId: string; title: string }) {
  const api = useApi()
  const { data: current, error, refreshError, reload, put, recheck } = useLoad(
    () => api<ShipAddress | null>('GET', apiPath`/api/orgs/${orgId}/ship-address`).then((address) => ({ address })),
    [api, orgId],
  )
  if (error) return <LoadError what="We couldn't load your address" message={error} onRetry={reload} />
  if (!current) return null
  return (
    <>
      <RefreshError message={refreshError} onRetry={reload} />
      <AddressBox orgId={orgId} title={title} address={current.address} onSaved={(address) => put({ address })} onRecheck={recheck} />
    </>
  )
}

/** {@link AddressPanel} for a page that has already loaded the address. */
export function AddressBox({
  orgId,
  title,
  address: data,
  onSaved,
  onRecheck,
}: {
  orgId: string
  title: string
  address: ShipAddress | null
  onSaved: (saved: ShipAddress) => void
  /** Loads the address again: a save that failed may have gone through. */
  onRecheck: () => void
}) {
  const [editing, setEditing] = useState(false)
  return (
    <section className="panel">
      <h2>{title}</h2>
      {data && !editing ? (
        <>
          <p>
            {data.name}
            {data.company && `, ${data.company}`}, {data.street1}
            {data.street2 && ` ${data.street2}`}, {data.city}, {data.state} {data.zip}
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => setEditing(true)}>
              Change
            </button>
          </div>
        </>
      ) : (
        <AddressForm
          orgId={orgId}
          initial={data}
          onCancel={
            data
              ? (recheck) => {
                  setEditing(false)
                  if (recheck) onRecheck()
                }
              : undefined
          }
          onSaved={(saved) => {
            setEditing(false)
            onSaved(saved)
          }}
        />
      )}
    </section>
  )
}
