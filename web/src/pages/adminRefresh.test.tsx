import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { AwaitingLabel, BuyerRequest, OutcomeView, SellerRequest } from '../api'
import { respond } from '../test/auth0'
import { AdminBuyersPage } from './AdminBuyersPage'
import { AdminLabelsPage } from './AdminLabelsPage'
import { AdminOutcomesPage } from './AdminOutcomesPage'
import { AdminSellersPage } from './AdminSellersPage'

const buyer = (id: string): BuyerRequest => ({
  id, orgId: `org-${id}`, orgName: `Buyer ${id}`, userId: `user-${id}`, email: `${id}@example.com`, attempt: 1,
  appliedAt: '2026-12-09T10:00:00Z', sellerOrgs: [], approved: null, decidedAt: null, decidedBy: null, note: null,
})

const seller = (id: string): SellerRequest => ({
  id, orgId: `org-${id}`, orgName: `Seller ${id}`, userId: `user-${id}`, email: `${id}@example.com`, attempt: 1,
  appliedAt: '2026-12-09T10:00:00Z', trainingOptIn: false, admitted: null, automatic: false, decidedAt: null, decidedBy: null, note: null,
})

const outcome = (id: string): OutcomeView => ({
  id, orgId: 'org1', cardId: `card-${id}`, cardLabel: `Card ${id}`, source: 'CONTRIBUTOR', grader: 'PSA', certNumber: `1000${id}`, grade: 9,
  gradeLabel: null, gradedOn: null, status: 'UNVERIFIED', verificationNote: null, lookupUrl: 'https://psa.example/cert', createdAt: '2026-12-09T10:00:00Z',
})

const label = (id: string): AwaitingLabel => ({
  listingId: id,
  buyerOrgId: 'b1',
  buyer: { orgName: 'Card Shop', email: 'shop@example.com' },
  seller: { orgName: 'Seller', email: 'seller@example.com' },
  card: { name: `Card ${id}`, setName: 'Vivid Voltage', number: '188', language: 'en', edition: 'UNLIMITED', variant: 'HOLO', label: 'x', distribution: {}, gradedAs: null },
  offer: {
    id: 'o1', price: 100.54, fmv: 160, confidence: 'B', buyerMargin: 0.13, graded: false, subjectToAuthentication: false, ladder: [],
    createdAt: '2026-10-21T10:00:00Z', expiresAt: '2026-10-28T10:00:00Z', expired: false, voided: null, sold: null, lessSureBecause: [],
  },
  photos: [],
  acceptedAt: '2026-10-21T11:00:00Z',
})

/** The list loads, then every GET after the first action fails: the refresh the action asks for. */
function renderThenFailRefreshes(page: ReactNode, rows: unknown[]) {
  let acted = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        acted = true
        return respond(200, [])
      }
      return acted ? respond(503, { detail: 'Server is busy' }) : respond(200, rows)
    }),
  )
  render(<MemoryRouter>{page}</MemoryRouter>)
}

describe('an admin list whose refresh fails after deciding one row', () => {
  it('keeps the reason typed for another buyer', async () => {
    const user = userEvent.setup()
    renderThenFailRefreshes(<AdminBuyersPage />, [buyer('a'), buyer('b')])
    await user.click((await screen.findAllByRole('button', { name: 'Decline' }))[1])
    await user.type(screen.getByLabelText(/^Why/), 'No shop yet')
    await user.click(screen.getAllByRole('button', { name: 'Approve' })[0])
    expect(await screen.findByText(/We couldn't refresh this/)).toHaveTextContent('Server is busy')
    expect(screen.getByLabelText(/^Why/)).toHaveValue('No shop yet')
  })

  it('keeps the reason typed for another seller', async () => {
    const user = userEvent.setup()
    renderThenFailRefreshes(<AdminSellersPage />, [seller('a'), seller('b')])
    await user.click((await screen.findAllByRole('button', { name: 'Decline' }))[1])
    await user.type(screen.getByLabelText(/^Why/), 'Not yet')
    await user.click(screen.getAllByRole('button', { name: 'Admit' })[0])
    expect(await screen.findByText(/We couldn't refresh this/)).toHaveTextContent('Server is busy')
    expect(screen.getByLabelText(/^Why/)).toHaveValue('Not yet')
  })

  it('keeps the note typed for another graded result', async () => {
    const user = userEvent.setup()
    renderThenFailRefreshes(<AdminOutcomesPage />, [outcome('a'), outcome('b')])
    await user.type((await screen.findAllByLabelText('What the cert page shows'))[1], 'A different card')
    await user.click(screen.getAllByRole('button', { name: 'Matches' })[0])
    expect(await screen.findByText(/We couldn't refresh this/)).toHaveTextContent('Server is busy')
    expect(screen.getAllByLabelText('What the cert page shows')[1]).toHaveValue('A different card')
  })

  it('keeps the arrival form open for another deal', async () => {
    const user = userEvent.setup()
    renderThenFailRefreshes(<AdminLabelsPage />, [label('a'), label('b')])
    await user.click((await screen.findAllByRole('button', { name: 'It shipped another way: record the arrival' }))[1])
    await user.click(screen.getByLabelText('Sending it back'))
    await user.click(screen.getAllByRole('button', { name: 'Buy the label again' })[0])
    expect(await screen.findByText(/We couldn't refresh this/)).toHaveTextContent('Server is busy')
    expect(screen.getByLabelText('Sending it back')).toBeChecked()
  })
})
