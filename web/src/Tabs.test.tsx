import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { BuyingState, Me } from './api'
import { Tabs } from './Tabs'
import { respond } from './test/auth0'

const seller = { orgId: 'org1', orgName: 'Sam', orgType: 'COLLECTOR', role: 'COLLECTOR' }
const buyer = { orgId: 'org2', orgName: 'Harbor', orgType: 'BUYER', role: 'BUYER' }

function at(path: string, me: { memberships?: unknown[]; roles?: string[] }, buying: Partial<BuyingState> = { status: 'NOT_STARTED' }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => respond(200, url.endsWith('/buying') ? buying : ({ roles: [], memberships: [seller], ...me } as unknown as Me))),
  )
  render(
    <MemoryRouter initialEntries={[path]}>
      <Tabs />
    </MemoryRouter>,
  )
}
const names = async () => {
  await screen.findByRole('link', { name: 'Account' })
  return screen.getAllByRole('link').map((a) => `${a.textContent} ${a.getAttribute('href')}`)
}

describe('Tabs', () => {
  it('gives a seller their cards and account, and says which they are on', async () => {
    at('/', {})
    expect(await names()).toEqual(['Cards /', 'Account /account'])
    expect(screen.getByRole('link', { name: 'Cards' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Account' })).not.toHaveAttribute('aria-current')
  })

  it('adds the market once buying is approved, by way of the buyer terms, and stays on it for the deals', async () => {
    at('/orgs/org2/deals', { memberships: [seller, buyer] }, { status: 'APPROVED', orgId: 'org2' })
    await screen.findByRole('link', { name: 'Market' })
    expect(await names()).toEqual(['Cards /', 'Market /orgs/org2', 'Account /account'])
    expect(screen.getByRole('link', { name: 'Market' })).toHaveAttribute('aria-current', 'page')
  })

  it('leaves the market out while buying waits for approval', async () => {
    at('/', { memberships: [seller, buyer] }, { status: 'WAITING', orgId: 'org2' })
    expect(await names()).toEqual(['Cards /', 'Account /account'])
  })

  it('gives someone who only buys no cards of their own', async () => {
    at('/account', { memberships: [buyer] }, { status: 'APPROVED', orgId: 'org2' })
    await screen.findByRole('link', { name: 'Market' })
    expect(await names()).toEqual(['Market /orgs/org2', 'Account /account'])
  })

  it('shows Admin to the admin only', async () => {
    at('/admin', { roles: ['ADMIN'], memberships: [] })
    expect(await names()).toEqual(['Cards /', 'Admin /admin', 'Account /account'])
  })

  it('stays out of the way of a task, like a card or adding one', () => {
    at('/orgs/org1/cards/card1', {})
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})
