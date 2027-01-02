import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import type { BuyerCharges } from '../api'
import { respond } from '../test/auth0'
import { ShippingChargesPage } from './ShippingChargesPage'

it('names every figure of a label, in its column and beside it on a phone, and says why one is not billed', async () => {
  const line = { listingId: 'l1', carrier: 'USPS', service: 'GroundAdvantage', trackingCode: '9400', postage: 5.1, insurance: 12.72, boughtAt: '2027-01-02T12:00:00Z', billed: true, refund: null }
  const charges = [
    { buyerOrgId: 'b1', buyerName: 'Card Shop', labels: 1, postage: 5.1, insurance: 12.72, total: 17.82, lines: [line, { ...line, listingId: 'l2', billed: false, refund: 'submitted' }] },
  ] as BuyerCharges[]
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(respond(200, charges))))
  render(
    <MemoryRouter>
      <ShippingChargesPage />
    </MemoryRouter>,
  )

  const names = (await screen.findAllByRole('columnheader')).map((th) => th.textContent)
  const [, billed, cancelled] = screen.getAllByRole('row')
  expect(within(billed).getAllByRole('cell').map((td) => td.dataset.label)).toEqual(names)
  expect(within(billed).getAllByRole('cell').map((td) => td.textContent)).toEqual([expect.any(String), 'USPS GroundAdvantage', '9400', '$5.10', '$12.72', ''])
  expect(cancelled).toHaveTextContent('Not billed: deal cancelled; refund submitted')
})
