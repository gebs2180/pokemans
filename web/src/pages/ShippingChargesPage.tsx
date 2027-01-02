import { useState } from 'react'
import { Link } from 'react-router'
import { money, useApi, type BuyerCharges } from '../api'
import { useLoad } from '../useLoad'

function thisMonth() {
  const now = new Date()
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Admin: labels bought on our account in a month, per buyer: what to invoice each one. */
export function ShippingChargesPage() {
  const api = useApi()
  const [month, setMonth] = useState(thisMonth())
  const { data, error } = useLoad(
    () => api<BuyerCharges[]>('GET', `/api/admin/shipping/charges?month=${encodeURIComponent(month)}`),
    [api, month],
  )

  return (
    <>
      <p>
        <Link to="/admin/offers">← Offer track record</Link>
      </p>
      <h1>Postage to bill</h1>
      <p className="muted">
        Labels for bought cards are paid on our shipping account and invoiced to each buyer monthly (UTC months). A cancelled deal's label is
        listed but not billed.
      </p>
      <label>
        Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {data?.length === 0 && <p className="muted">No labels that month.</p>}
      {data?.map((b) => (
        <section key={b.buyerOrgId} className="panel">
          <h2>
            {b.buyerName ?? b.buyerOrgId}: {money(b.total)}
          </h2>
          <p className="muted small">
            {b.labels} label{b.labels === 1 ? '' : 's'} billed: {money(b.postage)} postage, {money(b.insurance)} insurance
          </p>
          <div className="scroll stacks stacks-wide">
            <table className="table whole-words">
              <thead>
                <tr>
                  <th>Bought</th>
                  <th>Service</th>
                  <th>Tracking</th>
                  <th>Postage</th>
                  <th>Insurance</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {b.lines.map((l) => (
                  <tr key={l.listingId} className={l.billed ? undefined : 'muted'}>
                    <td className="whole" data-label="Bought">{new Date(l.boughtAt).toLocaleDateString()}</td>
                    <td data-label="Service">
                      {l.carrier} {l.service}
                    </td>
                    <td className="muted code" data-label="Tracking">{l.trackingCode}</td>
                    <td className="whole" data-label="Postage">{money(l.postage)}</td>
                    <td className="whole" data-label="Insurance">{money(l.insurance)}</td>
                    <td data-label="Note">
                      {!l.billed && 'Not billed: deal cancelled'}
                      {l.refund && `${l.billed ? '' : '; '}refund ${l.refund}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  )
}
