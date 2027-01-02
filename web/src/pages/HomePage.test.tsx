import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { STAGE_LABEL, type CardStage, type Me, type NeedsYouItem, type OrgType } from '../api'
import { CONTACT } from '../contact'
import { auth0, respond } from '../test/auth0'
import { AdminPage } from './AdminPage'
import { HomePage } from './HomePage'
import { HowItWorksPage } from './HowItWorksPage'
import { InvitePage } from './InvitePage'
import { OrgPage } from './OrgPage'
import { TermsPage } from './TermsPage'

const me = (orgType: OrgType = 'COLLECTOR', over: Partial<Me> = {}): Me => ({
  subject: 'auth0|123',
  issuer: null,
  roles: ['COLLECTOR'],
  claimedRoles: [],
  mfa: false,
  memberships: [{ orgId: 'org1', orgName: 'Sam Test', orgType, role: 'COLLECTOR' }],
  ...over,
})

const consent = (acceptedAt: string | null = '2026-11-01T10:00:00Z') => ({ version: 'v1', text: 'You agree to all of it.', acceptedAt })
const binder = { id: 'c1', name: 'My cards', createdAt: '2026-11-01T10:00:00Z', cards: 0 }

function stub(routes: Record<string, unknown>, posted: string[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posted.push(url)
      const match = Object.keys(routes).sort((a, b) => b.length - a.length).find((path) => url.endsWith(path))
      return match ? respond(200, routes[match]) : respond(404)
    }),
  )
}

function page(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/invite/:token" element={<InvitePage />} />
          <Route path="/orgs/:orgId" element={<OrgPage />} />
          <Route path="/orgs/:orgId/terms" element={<TermsPage />} />
        </Routes>
      </main>
    </MemoryRouter>,
  )
}

const seller = (needs: NeedsYouItem[] = [], consentStatus = consent()) => ({
  '/api/me': me(),
  '/consent': consentStatus,
  '/collections': [binder],
  '/collections/c1': { ...binder, cards: [] },
  '/collections/c1/status': [],
  '/needs-you': needs,
})

describe('Home', () => {
  it('is the one org and its one binder: Add card, with no org in sight', async () => {
    stub(seller())
    page('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Your cards' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Add card' })).toBeInTheDocument()
    expect(screen.queryByText('Sam Test')).not.toBeInTheDocument()
    expect(screen.queryByText('Collector')).not.toBeInTheDocument()
    expect(screen.queryByText(/Account details/)).not.toBeInTheDocument()
    expect(screen.queryByText(/How selling works/)).not.toBeInTheDocument()
    // Nothing waiting: no list, and no noise.
    expect(screen.queryByRole('heading', { name: 'Needs you' })).not.toBeInTheDocument()
  })

  it('lists what needs the seller, soonest first, each with its date', async () => {
    const offer: NeedsYouItem = { cardId: 'a', label: 'Mew', need: 'OFFER_READY', due: '2026-12-20T12:00:00Z', sides: [], frontUrl: null, offer: null }
    const ending: NeedsYouItem = { cardId: 'b', label: 'Eevee', need: 'OFFER_EXPIRING', due: '2099-12-03T12:00:00Z', sides: [], frontUrl: null, offer: null }
    const label: NeedsYouItem = { cardId: 'c', label: 'Pikachu', need: 'LABEL_READY', due: '2099-11-05T12:00:00Z', sides: [], frontUrl: null, offer: null }
    const retake: NeedsYouItem = { cardId: 'd', label: 'Snorlax', need: 'RETAKE', due: null, sides: ['FRONT', 'BACK'], frontUrl: null, offer: null }
    const ready: NeedsYouItem = { cardId: 'e', label: 'Lapras', need: 'GET_OFFER', due: null, sides: [], frontUrl: null, offer: null }
    const confirm: NeedsYouItem = { cardId: 'f', label: 'New card', need: 'CONFIRM_CARD', due: null, sides: [], frontUrl: null, offer: null }
    const checking: NeedsYouItem = { cardId: 'g', label: 'Gengar', need: 'CHECKING', due: '2026-11-20T12:00:00Z', sides: [], frontUrl: null, offer: null }
    stub(seller([retake, offer, checking, ready, ending, label, confirm]))
    page('/')
    const needs = await screen.findByRole('region', { name: 'Needs you' })
    const rows = within(needs).getAllByRole('listitem').map((li) => li.textContent)
    expect(rows[0]).toMatch(/^Mew.*Good until Dec 20/)
    expect(rows[1]).toMatch(/^Pikachu.*Ship by Nov 5/)
    expect(rows[2]).toMatch(/^Eevee.*Offer ends Dec 3/)
    expect(rows.slice(3).join()).toMatch(/Snorlax.*Retake front and back/)
    expect(rows.slice(3).join()).toMatch(/Lapras.*Get your offer/)
    expect(within(needs).getByRole('link', { name: 'Pikachu' })).toHaveAttribute('href', '/orgs/org1/cards/c')
    expect(within(needs).getByText('Which card is it?')).toBeInTheDocument()
    // Cards we're checking are only counted: nothing to do on them (review finding 2).
    expect(within(needs).queryByText('Gengar')).not.toBeInTheDocument()
    expect(within(needs).getByText("We're checking 1 card. We'll email you when each offer is ready.")).toBeInTheDocument()
  })

  it('opens on the card that needs the seller first, when it comes with a photo', async () => {
    stub(seller([
      { cardId: 'a', label: 'Mew', need: 'GET_OFFER', due: null, sides: [], frontUrl: 'https://photos.example/mew.jpg', offer: null },
      { cardId: 'c', label: 'Pikachu', need: 'LABEL_READY', due: '2099-11-05T12:00:00Z', sides: [], frontUrl: 'https://photos.example/pikachu.jpg', offer: null },
    ]))
    page('/')
    const needs = await screen.findByRole('region', { name: 'Needs you' })
    expect(within(needs).getAllByTestId('card-hero')).toHaveLength(1)
    const [first, second] = within(needs).getAllByRole('listitem')
    expect(within(first).getByTestId('card-hero')).toBeInTheDocument()
    expect(within(first).getByRole('link', { name: 'Pikachu' })).toHaveAttribute('href', '/orgs/org1/cards/c')
    expect(second).toHaveTextContent('Mew')
  })

  it('shows a live offer\'s price, written as on the card\'s page, with its end date beside it', async () => {
    const goodUntil = '2099-12-20T12:00:00Z'
    const live = { price: 1106.5, goodUntil }
    const card = (id: string, label: string) => ({ id, label, named: true, lot: false, quantity: 1, captureComplete: true, missingSides: [], photos: [], frontUrl: null, photosFrozen: null })
    const status = { stage: 'OFFERED', identity: null, nextStep: '', canOffer: false, condition: null }
    const over = '2026-01-05T12:00:00Z'
    stub({
      ...seller([{ cardId: 'a', label: 'Mew', need: 'OFFER_READY', due: goodUntil, sides: [], frontUrl: null, offer: live }]),
      '/collections/c1': { ...binder, cards: [card('a', 'Mew'), card('b', 'Eevee'), card('c', 'Lapras')] },
      '/collections/c1/status': [
        { ...status, cardId: 'a', deadline: goodUntil, offer: live, sale: null },
        // Posted: no live offer to show a price for.
        { ...status, cardId: 'b', stage: 'LISTED', deadline: goodUntil, offer: null, sale: null },
        // Ended while the page was open.
        { ...status, cardId: 'c', deadline: over, offer: { price: 77, goodUntil: over }, sale: null },
      ],
    })
    page('/')
    const needs = await screen.findByRole('region', { name: 'Needs you' })
    expect(within(needs).getByRole('listitem')).toHaveTextContent(/Good until Dec 20\$1,106\.50/)
    const tile = async (name: string) => (await screen.findAllByRole('link', { name })).at(-1)!.closest('li')!
    await waitFor(async () => expect(await tile('Mew')).toHaveTextContent(/\$1,106\.50Offer good until Dec 20/))
    expect(await tile('Eevee')).not.toHaveTextContent('$')
    expect(await tile('Lapras')).not.toHaveTextContent('$')
  })

  // The server sends no price in any of these, and nothing else on Home may stand in for it.
  it.each<[string, CardStage, NeedsYouItem['need']]>([
    ['withdrawn, so the card needs a new one', 'READY', 'GET_OFFER'],
    ['expired', 'READY', 'GET_OFFER'],
    ['sold, not shipped', 'SOLD', 'LABEL_READY'],
    ['shipped', 'SHIPPED', 'CHECKING'],
    ['arrived, payment due', 'ARRIVED', 'PAYMENT_DUE'],
    ['coming back', 'RETURNED', 'CARD_RETURNING'],
    ['the one a card sold at before it came back', 'READY', 'GET_OFFER'],
  ])('shows no price for an offer that no longer stands: %s', async (_, stage, need) => {
    const due = '2099-12-20T12:00:00Z'
    const card = { id: 'a', label: 'Mew', named: true, lot: false, quantity: 1, captureComplete: true, missingSides: [], photos: [], frontUrl: 'https://photos.example/mew.jpg', photosFrozen: null }
    stub({
      ...seller([{ cardId: 'a', label: 'Mew', need, due, sides: [], frontUrl: card.frontUrl, offer: null }]),
      '/collections/c1': { ...binder, cards: [card] },
      '/collections/c1/status': [{ cardId: 'a', stage, identity: null, nextStep: '', canOffer: stage === 'READY', condition: null, deadline: due, offer: null, sale: null }],
    })
    page('/')
    await screen.findByText(STAGE_LABEL[stage])
    await screen.findByRole('region', { name: 'Needs you' })
    for (const item of screen.getAllByRole('listitem')) if (!within(item).queryByRole('button', { name: 'Add card' })) expect(item).not.toHaveTextContent('$')
    expect(document.querySelector('.tile-price')).toBeNull()
  })

  it('shows what a card is posted at, and what it was sold for once the seller was paid, each with its date', async () => {
    const until = '2099-01-14T12:00:00Z'
    const card = (id: string, label: string) => ({ id, label, named: true, lot: false, quantity: 1, captureComplete: true, missingSides: [], photos: [], frontUrl: null, photosFrozen: null })
    const status = { identity: null, nextStep: '', canOffer: false, condition: null, offer: null }
    stub({
      ...seller(),
      '/collections/c1': { ...binder, cards: [card('a', 'Mew'), card('b', 'Eevee'), card('c', 'Lapras')] },
      '/collections/c1/status': [
        { ...status, cardId: 'a', stage: 'LISTED', deadline: until, sale: { price: 64.2, forSaleUntil: until, paidOn: null } },
        { ...status, cardId: 'b', stage: 'PAID', deadline: null, sale: { price: 38.75, forSaleUntil: null, paidOn: '2026-12-28T12:00:00Z' } },
        // The posting ended while the page was open.
        { ...status, cardId: 'c', stage: 'LISTED', deadline: '2026-01-05T12:00:00Z', sale: { price: 77, forSaleUntil: '2026-01-05T12:00:00Z', paidOn: null } },
      ],
    })
    page('/')
    const tile = async (name: string) => (await screen.findByRole('link', { name })).closest('li')!
    await waitFor(async () => expect(await tile('Mew')).toHaveTextContent(/\$64\.20Posted until Jan 14/))
    expect(await tile('Eevee')).toHaveTextContent(/Paid\$38\.75Paid on Dec 28/)
    expect(await tile('Lapras')).not.toHaveTextContent('$')
  })

  it.each([
    ['BUYER_SAYS_PAID', 'Buyer says they paid', 'chip-warning'],
    ['WITH_US', 'With us', 'chip-neutral'],
    // Confirmed, but at an amount in question: the server sends no price.
    ['CONFIRMED', 'You confirmed payment', 'chip-neutral'],
  ])('never says Paid, or a price, before the money is settled: %s', async (payment, words, tone) => {
    const card = { id: 'a', label: 'Mew', named: true, lot: false, quantity: 1, captureComplete: true, missingSides: [], photos: [], frontUrl: null, photosFrozen: null }
    stub({
      ...seller(),
      '/collections/c1': { ...binder, cards: [card] },
      '/collections/c1/status': [{ cardId: 'a', stage: 'PAID', identity: null, nextStep: '', canOffer: false, condition: null, deadline: null, offer: null, sale: null, payment }],
    })
    page('/')
    expect(await screen.findByText(words)).toHaveClass(tone)
    expect(screen.queryByText('Paid')).not.toBeInTheDocument()
    expect(document.querySelector('.chip-success, .tile-price')).toBeNull()
  })

  it.each([null, 'javascript:alert(1)'])('is a plain list when the first has no photo to show (%s)', async (frontUrl) => {
    stub(seller([{ cardId: 'c', label: 'Pikachu', need: 'LABEL_READY', due: '2099-11-05T12:00:00Z', sides: [], frontUrl, offer: null }]))
    page('/')
    expect(await screen.findByRole('link', { name: 'Pikachu' })).toBeInTheDocument()
    expect(screen.queryByTestId('card-hero')).not.toBeInTheDocument()
  })

  it('shows the cards as pictures once the list has one, and a card without one keeps its place', async () => {
    const card = (id: string, label: string, frontUrl: string | null) => ({ id, label, named: true, lot: false, quantity: 1, captureComplete: true, missingSides: [], photos: [], frontUrl, photosFrozen: null })
    stub({ ...seller(), '/collections/c1': { ...binder, cards: [card('a', 'Mew', 'https://photos.example/mew.jpg'), card('b', 'Eevee', null)] } })
    page('/')
    await screen.findByRole('link', { name: 'Mew' })
    expect([...document.querySelectorAll('.card-picture')].map((el) => el.getAttribute('src'))).toEqual(['https://photos.example/mew.jpg', null])
    expect(screen.getByRole('button', { name: 'Add card' })).toBeInTheDocument()
    expect(screen.getByText(/worth \$25 or more/)).toBeInTheDocument()
    // A link that has stopped working leaves the card's shape, not a broken image.
    act(() => void document.querySelector('img.card-picture')!.dispatchEvent(new Event('error')))
    expect(document.querySelector('img.card-picture')).toBeNull()
  })

  it("doesn't call a passed ship-by date a date to ship by", async () => {
    stub(seller([{ cardId: 'c', label: 'Pikachu', need: 'LABEL_READY', due: '2026-01-05T12:00:00Z', sides: [], frontUrl: null, offer: null }]))
    page('/')
    expect(await screen.findByText('Was due Jan 5')).toBeInTheDocument()
    expect(screen.getByText(/ship-by date has passed/)).toBeInTheDocument()
  })

  it('asks about what comes after shipping', async () => {
    stub(seller([
      { cardId: 'a', label: 'Mew', need: 'PAYMENT_DUE', due: '2099-11-09T12:00:00Z', sides: [], frontUrl: null, offer: null },
      { cardId: 'b', label: 'Eevee', need: 'PAYMENT_DUE', due: '2026-01-09T12:00:00Z', sides: [], frontUrl: null, offer: null },
      { cardId: 'c', label: 'Pikachu', need: 'PAYMENT_CHECK', due: null, sides: [], frontUrl: null, offer: null },
      { cardId: 'd', label: 'Snorlax', need: 'CARD_RETURNING', due: null, sides: [], frontUrl: null, offer: null },
    ]))
    page('/')
    expect(await screen.findByText('Buyer pays by Nov 9')).toBeInTheDocument()
    expect(screen.getByText('Payment was due Jan 9')).toBeInTheDocument()
    expect(screen.getByText('Did you get paid?')).toBeInTheDocument()
    expect(screen.getByText('Coming back to you')).toBeInTheDocument()
  })

  it('says so when it can\'t load what needs the seller', async () => {
    const routes = seller()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/needs-you')) return respond(500, { detail: 'Down' })
      const match = Object.keys(routes).sort((a, b) => b.length - a.length).find((path) => url.endsWith(path))
      return respond(200, routes[match as keyof typeof routes])
    }))
    page('/')
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load what needs you: Down")
  })

  it('keeps the org list and account details for the admin', async () => {
    stub({ '/api/me': me('COLLECTOR', { roles: ['ADMIN'] }), '/needs-you': [] })
    page('/')
    expect(await screen.findByRole('link', { name: 'Sam Test' })).toBeInTheDocument()
    expect(screen.getByText('Account details')).toBeInTheDocument()
  })

  it('gives a stranger something to do', async () => {
    stub({ '/api/me': me('COLLECTOR', { roles: [], memberships: [] }) })
    page('/')
    expect(await screen.findByText("You're not set up yet.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start selling' })).not.toBeInTheDocument()
  })

  const selling = (over: Record<string, unknown> = {}) => ({
    open: true,
    emailVerified: true,
    status: 'NOT_STARTED',
    orgId: null,
    orgName: null,
    appliedAt: null,
    decidedAt: null,
    note: null,
    terms: { version: 'seller-v', text: 'You sell what you post.', sha256: 's' },
    training: { version: 'training-v', text: 'Your photos may train our grading.', sha256: 't' },
    ...over,
  })

  it('lets a stranger start selling when self-serve sign-up is on, with training off unless ticked', async () => {
    const bodies: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/api/me/selling')) {
          bodies.push(JSON.parse(init.body as string))
          return respond(201, selling({ status: 'ADMITTED', orgId: 'org1' }))
        }
        if (url.endsWith('/api/me/selling')) return respond(200, selling())
        if (url.endsWith('/api/me')) return respond(200, me('COLLECTOR', { roles: [], memberships: [], selfServe: true }))
        return respond(404)
      }),
    )
    const user = userEvent.setup()
    page('/')
    expect(await screen.findByRole('heading', { name: 'Start selling' })).toBeInTheDocument()
    expect(screen.queryByText("You're not set up yet.")).not.toBeInTheDocument()
    expect(screen.getByText('You sell what you post.')).toBeInTheDocument()
    expect(screen.getByText('Your photos may train our grading.')).toBeInTheDocument()
    const training = screen.getByRole('checkbox', { name: /train Rawmark's grading/ })
    expect(training).not.toBeChecked()
    const submit = screen.getByRole('button', { name: 'Start selling' })
    expect(submit).toBeDisabled()

    await user.type(screen.getByLabelText('Seller name'), 'Sam')
    await user.click(screen.getByRole('checkbox', { name: 'I accept the seller terms' }))
    await user.click(submit)
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ orgName: 'Sam', termsVersion: 'seller-v', trainingOptIn: false, trainingVersion: null })
  })

  it('asks a login without a verified email to verify it first', async () => {
    stub({ '/api/me': me('COLLECTOR', { roles: [], memberships: [], selfServe: true }), '/api/me/selling': selling({ emailVerified: false }) })
    page('/')
    expect(await screen.findByText('Verify your email to start selling.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start selling' })).not.toBeInTheDocument()
  })

  it('tells a seller on the waitlist so, with no card to add', async () => {
    const waiting = { orgId: 'org1', orgName: 'Sam Test', orgType: 'COLLECTOR' as const, role: 'COLLECTOR', waitlist: 'WAITING' as const }
    stub({ ...seller(), '/api/me': me('COLLECTOR', { memberships: [waiting], selfServe: true }) })
    page('/')
    expect(await screen.findByText("You're on the waitlist.")).toBeInTheDocument()
    expect(screen.getByText(/We'll email you when you're in/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add card' })).not.toBeInTheDocument()
  })

  it('tells a declined seller why', async () => {
    const declined = { orgId: 'org1', orgName: 'Sam Test', orgType: 'COLLECTOR' as const, role: 'COLLECTOR', waitlist: 'DECLINED' as const }
    stub({
      ...seller(),
      '/api/me': me('COLLECTOR', { memberships: [declined], selfServe: true }),
      '/api/me/selling': selling({ status: 'DECLINED', orgId: 'org1', note: 'US sellers only for now.' }),
      '/api/me/buying': { status: 'NOT_STARTED', orgId: null, orgName: null, appliedAt: null, decidedAt: null, note: null, terms: { version: 'v', text: 't', sha256: 's' } },
    })
    page('/')
    expect(await screen.findByText("We couldn't take you on as a seller.")).toBeInTheDocument()
    expect(await screen.findByText(/Why: US sellers only for now\./)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Start buying/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add card' })).not.toBeInTheDocument()
  })

  it('offers Start buying only while buying has not been started', async () => {
    const buying = (status: string) => ({ status, orgId: null, orgName: null, appliedAt: null, decidedAt: null, note: null, terms: { version: 'v', text: 't', sha256: 's' } })
    stub({ ...seller(), '/api/me/buying': buying('NOT_STARTED') })
    page('/')
    expect(await screen.findByRole('link', { name: /Start buying/ })).toHaveAttribute('href', '/account')
  })

  it('shows no Start buying link once they asked to buy', async () => {
    const buying = { status: 'WAITING', orgId: 'b1', orgName: 'Sam buys', appliedAt: null, decidedAt: null, note: null, terms: { version: 'v', text: 't', sha256: 's' } }
    stub({ ...seller(), '/api/me': me('COLLECTOR', { memberships: [
      { orgId: 'org1', orgName: 'Sam Test', orgType: 'COLLECTOR', role: 'COLLECTOR' },
      { orgId: 'b1', orgName: 'Sam buys', orgType: 'BUYER', role: 'BUYER' },
    ] }), '/api/me/buying': buying })
    page('/')
    // Home is still the seller's cards, with a Buying section beside them.
    expect(await screen.findByRole('heading', { level: 1, name: 'Your cards' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Buying' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Start buying/ })).not.toBeInTheDocument()
  })

  it.each([
    ['WAITING', 'Buying opens once Zach approves your request.'],
    ['DECLINED', "We couldn't approve buying on this account."],
  ])('gives a buyer who is %s no links to lists that would refuse them', async (status, words) => {
    const buying = { status, orgId: 'b1', orgName: 'Sam buys', appliedAt: null, decidedAt: null, note: null, terms: { version: 'v', text: 't', sha256: 's' } }
    stub({ ...seller(), '/api/me': me('COLLECTOR', { memberships: [
      { orgId: 'org1', orgName: 'Sam Test', orgType: 'COLLECTOR', role: 'COLLECTOR' },
      { orgId: 'b1', orgName: 'Sam buys', orgType: 'BUYER', role: 'BUYER' },
    ] }), '/api/me/buying': buying, '/orgs/b1/ship-address': null })
    page('/orgs/b1')
    expect(await screen.findByText(words, { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See where it stands' })).toHaveAttribute('href', '/account')
    expect(screen.queryByRole('link', { name: 'Cards for sale' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Your deals' })).not.toBeInTheDocument()
  })

  it('sends someone with one org from its page to home', async () => {
    stub(seller())
    page('/orgs/org1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Your cards' })).toBeInTheDocument()
  })

  it('offers a way home from a page that failed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(403)))
    page('/admin')
    expect(await screen.findByRole('alert')).toHaveTextContent("You don't have access to this page.")
    expect(screen.getByRole('link', { name: 'Go to your home page' })).toHaveAttribute('href', '/')
  })
})

describe('Joining', () => {
  it("invites a seller to sell, not to join an org with the admin's name for it", async () => {
    stub({ '/api/invites/tok': { orgName: 'Sam Test', orgType: 'COLLECTOR', role: 'COLLECTOR', expiresAt: '2026-11-08T00:00:00Z', usable: true } })
    page('/invite/tok')
    expect(await screen.findByRole('heading', { name: "You're invited to sell your cards on Rawmark" })).toBeInTheDocument()
    expect(screen.queryByText(/Sam Test/)).not.toBeInTheDocument()
  })

  it('shows how it works before the terms, then the terms, then the cards', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('scrollTo', vi.fn())
    const posted: string[] = []
    const routes: Record<string, unknown> = { ...seller([], consent(null)) }
    stub(routes, posted)
    page('/')

    expect(await screen.findByRole('heading', { level: 1, name: 'How it works' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Selling a card' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Buying a card' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'I agree' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue to the terms' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Before you sell' })).toHaveFocus()
    expect(screen.getByRole('region', { name: 'Terms' })).toHaveTextContent('You agree to all of it.')

    routes['/consent'] = consent()
    await user.click(screen.getByRole('button', { name: 'I agree' }))
    expect(await screen.findByRole('button', { name: 'Add card' })).toBeInTheDocument()
    expect(posted).toEqual(['/api/orgs/org1/consent'])
    expect(screen.getByRole('link', { name: 'Read them again' })).toHaveAttribute('href', '/orgs/org1/terms')
  })
})

describe('How it works', () => {
  it('is open to a stranger, and says who runs it, who pays and the limit', async () => {
    // A signed-out browser has no login to renew, and asking the API for anything would send them to the login page.
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    page('/how-it-works')
    expect(screen.getByRole('heading', { level: 1, name: 'How it works' })).toBeInTheDocument()
    expect(screen.getByText(/run by Zach/)).toBeInTheDocument()
    expect(screen.getByText('$5,000')).toBeInTheDocument()
    expect(screen.getAllByText(/pays you/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/APP NAME/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /terms/i })).not.toBeInTheDocument()
    await act(async () => {})
    expect(auth0.getAccessTokenSilently).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('says how to reach us', () => {
    page('/how-it-works')
    expect(screen.getByRole('link', { name: CONTACT })).toHaveAttribute('href', `mailto:${CONTACT}`)
  })

  it('links a member to their terms, to read again', async () => {
    auth0.isAuthenticated = true
    stub({ '/api/me': me(), '/consent': consent() })
    page('/how-it-works')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Read your seller terms' }))
    expect(await screen.findByText('You agree to all of it.')).toBeInTheDocument()
    expect(screen.getByText(/You accepted these on/)).toBeInTheDocument()
  })
})

describe('Admin', () => {
  it('counts what needs attention, with the way to each', async () => {
    stub({
      '/api/admin/orgs': [],
      '/api/admin/review-queue': [{ identified: true, priced: false }, { identified: true, priced: true }, { identified: false, priced: false }],
      '/api/admin/deals/attention': [{}, {}],
      '/api/admin/deals/overdue': { labels: 1 },
      '/api/admin/pregrade-failures': { failedCards: 0, outOfCreditsCards: 0, outOfCredits: false, submitsResumeAt: null },
      '/api/admin/poketrace/queue': { enabled: true, searching: false, items: [{}, {}, {}] },
    })
    page('/admin')
    expect(await screen.findByRole('heading', { name: 'Needs attention: 7' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '3 cards to map on PokeTrace' })).toHaveAttribute('href', '/admin/poketrace')
    expect(screen.getByRole('link', { name: '1 card with no comps' })).toHaveAttribute('href', '/admin/review')
    expect(screen.getByRole('link', { name: '2 cards with a return or payment to sort out' })).toHaveAttribute('href', '/admin/deals')
    expect(screen.getByRole('link', { name: '1 card past the ship-by date, not marked shipped' })).toHaveAttribute('href', '/admin/deals')
  })

  it("doesn't read as all clear when the count failed", async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/orgs') ? respond(200, []) : respond(500, { detail: 'Down' }))))
    page('/admin')
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load what needs attention")
  })
})
