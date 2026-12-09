import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { SellerRequest } from '../api'
import { respond } from '../test/auth0'
import { AdminSellersPage } from './AdminSellersPage'

const request = (id: string, over: Partial<SellerRequest> = {}): SellerRequest => ({
  id,
  orgId: `org-${id}`,
  orgName: `Seller ${id}`,
  userId: `user-${id}`,
  email: `${id}@example.com`,
  attempt: 1,
  appliedAt: '2026-12-09T10:00:00Z',
  trainingOptIn: false,
  admitted: null,
  automatic: false,
  decidedAt: null,
  decidedBy: null,
  note: null,
  ...over,
})

describe('Seller waitlist', () => {
  it('admits the picked ones at once, and declines one with a reason', async () => {
    const posts: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts.push({ url, body: init.body ? JSON.parse(init.body as string) : null })
          return respond(200, [])
        }
        return respond(200, [
          request('a', { trainingOptIn: true }),
          request('b'),
          request('c'),
          request('d', { admitted: true, automatic: true, decidedAt: '2026-12-09T09:00:00Z' }),
        ])
      }),
    )
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <AdminSellersPage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Seller waitlist' })).toBeInTheDocument()
    expect(screen.getByText('a@example.com')).toBeInTheDocument()
    expect(screen.getByText(/training opt-in/)).toBeInTheDocument()
    expect(screen.getByText(/automatically/)).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: 'Pick Seller a' }))
    await user.click(screen.getByRole('checkbox', { name: 'Pick Seller c' }))
    await user.click(screen.getByRole('button', { name: 'Admit 2 picked' }))
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].url).toMatch(/\/api\/admin\/sellers\/admit$/)
    expect(posts[0].body).toEqual({ ids: ['a', 'c'] })

    const declines = screen.getAllByRole('button', { name: 'Decline' })
    await user.click(declines[1])
    const submit = screen.getAllByRole('button', { name: 'Decline' }).find((b) => b.getAttribute('type') === 'submit')!
    expect(submit).toBeDisabled()
    await user.type(screen.getByLabelText('Why'), 'Not in the US')
    await user.click(submit)
    await vi.waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[1].url).toMatch(/\/api\/admin\/sellers\/b\/decline$/)
    expect(posts[1].body).toEqual({ note: 'Not in the US' })
  })
})
