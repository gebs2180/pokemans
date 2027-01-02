import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { waitingPhotos, type CardStatus, type CardView, type ContainerDetail, type PhotoView } from '../api'
import { respond } from '../test/auth0'
import { CardPage, LikelyGrade } from './CardPage'
import { ContainerPage } from './ContainerPage'
import { failedOnNewCard } from './photoUpload'

const photo = (over: Partial<PhotoView>): PhotoView => ({
  id: 'p1',
  side: 'FRONT',
  status: 'PASSED',
  retakeReasons: [],
  width: 1536,
  height: 2048,
  blurScore: null,
  glareFraction: null,
  capturedAt: null,
  uploadedAt: '2026-10-21T10:00:00Z',
  current: true,
  url: 'https://photos.example/front.jpg',
  ...over,
})

const card = (over: Partial<CardView> = {}): CardView => ({
  id: 'card1',
  label: 'Pikachu VMAX',
  named: true,
  lot: false,
  quantity: 1,
  captureComplete: true,
  missingSides: [],
  photos: [
    photo({}),
    photo({ id: 'p2', side: 'BACK', url: 'https://photos.example/back.jpg' }),
    photo({
      id: 'p3',
      side: 'FRONT',
      status: 'RETAKE',
      current: false,
      retakeReasons: [{ code: 'DUPLICATE', message: 'This exact image was already uploaded for another card.' }],
    }),
  ],
  frontUrl: null,
  photosFrozen: null,
  ...over,
})

const status: CardStatus = {
  cardId: 'card1',
  stage: 'IDENTIFYING',
  identity: null,
  nextStep: 'Confirm which card it is under “Which card is it?”. Once you have, we check your answer against the photos, then its condition.',
  canOffer: false,
  condition: null,
  deadline: null,
  offer: null,
  sale: null,
  payment: null,
}

function renderCard(view: CardView, cardStatus: CardStatus = status, orgType = 'COLLECTOR') {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url === '/api/me') {
        return Promise.resolve(
          respond(200, { subject: 's', issuer: null, roles: [], claimedRoles: [], mfa: false, memberships: [{ orgId: 'org1', orgName: 'Zach', orgType, role: orgType }] }),
        )
      }
      if (url.endsWith('/status')) return Promise.resolve(respond(200, cardStatus))
      if (url.includes('/identify?')) return Promise.resolve(respond(200, { step: 'IDENTIFIED', why: null, readingId: null, readQuery: null, readLanguage: null, suggestions: [], proposal: null }))
      if (url.endsWith('/sale')) return Promise.resolve(respond(200, { offer: null, listing: null }))
      if (url.endsWith('/ship-address')) return Promise.resolve(new Response(null, { status: 200 }))
      if (url.endsWith('/provenance')) return Promise.resolve(respond(404, { detail: 'x' }))
      if (url.endsWith('/outcomes')) return Promise.resolve(respond(200, []))
      if (url.endsWith('/photos')) return Promise.resolve(respond(400, { detail: 'Photos must be JPEG or PNG' }))
      return Promise.resolve(respond(200, view))
    }),
  )
  render(
    <MemoryRouter initialEntries={['/orgs/org1/cards/card1']}>
      <Routes>
        <Route path="/orgs/:orgId/cards/:cardId" element={<CardPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('CardPage', () => {
  it('shows the photo in use for each side, and a failed retake without hiding it', async () => {
    renderCard(card())
    expect(await screen.findByRole('img', { name: 'Front photo you took' })).toHaveAttribute('src', 'https://photos.example/front.jpg')
    expect(screen.getByRole('img', { name: 'Back photo you took' })).toBeInTheDocument()
    expect(screen.getByText(/Your last try needs a retake \(the photo above is still the one used\)/)).toBeInTheDocument()
    expect(screen.getByText('The blue Poké Ball side.')).toBeInTheDocument()
    expect(screen.getByLabelText('Retake front photo')).toHaveAttribute('capture', 'environment')
    // A photo already taken can be picked too: the library input has no capture, so Android offers the gallery.
    expect(screen.getByLabelText('Choose a front photo')).not.toHaveAttribute('capture')
  })

  it('lets the collector look the card over with the surface view, the whole card with its edges, saying it changes nothing', async () => {
    const user = userEvent.setup()
    const view = card()
    view.photos[0] = { ...view.photos[0], wideUrl: 'https://photos.example/front-wide.jpg' }
    renderCard(view)
    await user.click(await screen.findByText('Take a closer look'))
    expect(screen.getByText(/doesn't change your offer/)).toBeInTheDocument()
    // The current photos only, the wide crop where there is one; never the rejected try.
    expect(screen.getByRole('img', { name: 'Front photo, surface view' })).toHaveAttribute('src', 'https://photos.example/front-wide.jpg')
    expect(screen.getByRole('img', { name: 'Back photo, surface view' })).toHaveAttribute('src', 'https://photos.example/back.jpg')
    expect(screen.getAllByRole('img', { name: /surface view/ })).toHaveLength(2)
    expect(screen.queryByText(/crop/i)).not.toBeInTheDocument()
    // Not the reviewer's centering lines: a collector's own lines would argue with the firm price.
    expect(screen.queryByText('Centering lines')).not.toBeInTheDocument()
  })

  it('has no surface view for a lot', async () => {
    renderCard(card({ lot: true, quantity: 5, photos: [photo({})] }))
    expect(await screen.findByText(/Lot of 5/)).toBeInTheDocument()
    expect(screen.queryByText('Take a closer look')).not.toBeInTheDocument()
  })

  it('says what happens next, and who does it', async () => {
    renderCard(card(), { ...status, stage: 'ASSESSING', identity: 'Pikachu VMAX · Vivid Voltage 188 · EN · holo', nextStep: "We're reviewing its condition from the photos." })
    // Only what the heading leaves out, and the way to say it's wrong: not the name twice (review finding 17).
    expect(await screen.findByText(/^Vivid Voltage 188 · EN · holo/)).toBeInTheDocument()
    expect(screen.queryByText(/Identified as/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Wrong card? Tell us' })).toBeInTheDocument()
    expect(screen.getByText('Waiting for condition review')).toBeInTheDocument()
    expect(screen.getAllByText("We're reviewing its condition from the photos.").length).toBeGreaterThan(0)
  })

  it('shows our likely grade and what holds it back, as an estimate', async () => {
    renderCard(card(), {
      ...status,
      stage: 'READY',
      condition: { low: 7, high: 9, mostLikely: 8, mayBeUngradable: false, holdingBack: ['surface', 'centering'], centering: null },
    })
    expect(await screen.findByText('PSA 7–9, most likely 8')).toBeInTheDocument()
    expect(screen.getByText('surface and centering', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/not a grade/)).toBeInTheDocument()
    expect(screen.queryByText(/may not be gradable/)).not.toBeInTheDocument()
    expect(screen.queryByText(/measured from your photos/)).not.toBeInTheDocument()
  })

  it('shows our measured centering per side, leaving out a side that was not measured', async () => {
    const front = { leftRight: '49/51', topBottom: '48/52' }
    renderCard(card(), {
      ...status,
      stage: 'READY',
      condition: { low: 7, high: 9, mostLikely: 8, mayBeUngradable: false, holdingBack: [], centering: { front, back: null } },
    })
    expect(await screen.findByText('Centering measured from your photos')).toBeInTheDocument()
    const line = screen.getByText(/^front 49\/51/)
    expect(line).toHaveTextContent('front 49/51 left-right, 48/52 top-bottom')
    expect(line).not.toHaveTextContent('back')
  })

  it('leads the centering with the best grade it allows, the ratios behind a disclosure', async () => {
    const side = { leftRight: '55/45', topBottom: '50/50' }
    renderCard(card(), {
      ...status,
      stage: 'READY',
      condition: { low: 8, high: 10, mostLikely: 9, mayBeUngradable: false, holdingBack: [], centering: { front: side, back: side, bestPsaGrade: 10 } },
    })
    expect((await screen.findByText(/Centering allows up to a/)).closest('p')).toHaveTextContent('Centering allows up to a PSA 10')
    expect(screen.getByText('The measurements').closest('details')).not.toHaveAttribute('open')
  })

  it('shows both sides of a measurement before there is a likely grade', async () => {
    const side = { leftRight: '52/48', topBottom: '46/54' }
    renderCard(card(), {
      ...status,
      stage: 'ASSESSING',
      condition: { low: 0, high: 0, mostLikely: 0, mayBeUngradable: false, holdingBack: [], centering: { front: side, back: side } },
    })
    expect(await screen.findByText('Centering measured from your photos')).toBeInTheDocument()
    expect(screen.getByText(/^front 52\/48/)).toHaveTextContent('front 52/48 left-right, 46/54 top-bottom · back 52/48 left-right, 46/54 top-bottom')
    expect(screen.queryByText(/Likely grade/)).not.toBeInTheDocument()
    expect(screen.queryByText(/not a grade/)).not.toBeInTheDocument()
  })

  it('shows a failed upload in the panel of the photo it was for', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderCard(card())
    const input = await screen.findByLabelText('Choose a back photo')
    await user.upload(input, new File(['x'], 'back.heic', { type: 'image/heic' }))

    const back = screen.getByRole('region', { name: 'Back photo' })
    expect(await within(back).findByRole('alert')).toHaveTextContent('Photos must be JPEG or PNG')
  })

  it("doesn't reload the panels, and what's typed in them, when no photo got through", async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderCard(card())
    const loads = () => vi.mocked(fetch).mock.calls.filter(([url]) => /\/identify\?|\/status$|\/sale$/.test(String(url))).length
    const input = await screen.findByLabelText('Choose a back photo')
    await waitFor(() => expect(loads()).toBeGreaterThanOrEqual(3))
    const before = loads()
    await user.upload(input, new File(['x'], 'back.heic', { type: 'image/heic' }))
    expect(await screen.findByText('Photos must be JPEG or PNG')).toBeInTheDocument()
    expect(loads()).toBe(before)
  })

  it('reloads the panels when the answer to a stored photo is lost, since it may have got through', async () => {
    const user = userEvent.setup()
    renderCard(card())
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url)
      if (path.endsWith('/photos')) return Promise.resolve(respond(200, { photoId: 'ph1', url: 'https://storage/x', method: 'PUT', headers: {}, expiresAt: '2099-01-01T00:00:00Z' }))
      if (path === 'https://storage/x') return Promise.resolve(new Response(null, { status: 200 }))
      if (path.endsWith('/confirm')) return Promise.reject(new TypeError('Failed to fetch'))
      return original(path, init)
    })
    const sales = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/sale')).length
    const input = await screen.findByLabelText('Choose a back photo')
    await waitFor(() => expect(sales()).toBe(1))
    await user.upload(input, new File(['b'], 'back.jpg', { type: 'image/jpeg' }))
    await screen.findByRole('button', { name: 'Send the same photo again' })
    await waitFor(() => expect(sales()).toBe(2))
  })

  it('forgets photos still to send once the seller leaves the page, and no other card\'s', async () => {
    const user = userEvent.setup()
    renderCard(card({ captureComplete: false, missingSides: ['BACK'], photos: [photo({})] }))
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) =>
      String(url).endsWith('/photos') ? Promise.reject(new TypeError('Failed to fetch')) : original(url as string, init),
    )
    await user.upload(await screen.findByLabelText('Take back photo'), new File(['b'], 'back.jpg', { type: 'image/jpeg' }))
    await screen.findByRole('button', { name: 'Send the same photo again' })
    expect([...waitingPhotos.values()]).toEqual(['card1'])
    waitingPhotos.set({}, 'card2')
    cleanup()
    expect([...waitingPhotos.values()]).toEqual(['card2'])
    waitingPhotos.clear()
  })

  it("doesn't count attempts when no photo has passed", async () => {
    renderCard(card({ captureComplete: false, missingSides: ['FRONT'], photos: [photo({ status: 'RETAKE', current: false }), photo({ id: 'p2', status: 'RETAKE', current: false })] }))
    expect(await screen.findByText('Retake needed:')).toBeInTheDocument()
    expect(screen.queryByText(/attempts, all kept/)).not.toBeInTheDocument()
  })

  it('shows a rejected photo beside its reason, and says how to get a good one before the first try', async () => {
    renderCard(card({ captureComplete: false, missingSides: ['FRONT', 'BACK'], photos: [] }))
    expect(await screen.findByText(/For a good first shot/)).toBeInTheDocument()
    expect(screen.getAllByText('No photo yet')).toHaveLength(2)
  })

  it('says one thing until front and back pass, and nothing else asks for them', async () => {
    // Review finding 11: one instruction above the front; no status, offer, close-up or authenticity panels yet.
    renderCard(card({ captureComplete: false, named: false, label: 'New card', missingSides: ['FRONT', 'BACK'], photos: [] }))
    expect(await screen.findByText("Take the front first, then the back. We'll work out which card it is from them.")).toBeInTheDocument()
    expect(screen.queryByText(/Still needed/)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Close-up photo' })).not.toBeInTheDocument()
    expect(screen.queryByText('Waiting for us to identify it')).not.toBeInTheDocument()
    expect(screen.queryByText(/Authenticity/)).not.toBeInTheDocument()
    // Front and back can be chosen in one go.
    expect(screen.getByLabelText('Choose a front photo')).toHaveAttribute('multiple')
  })

  it('takes two chosen photos as front then back, with a swap before they upload', async () => {
    const user = userEvent.setup()
    renderCard(card({ captureComplete: false, named: false, label: 'New card', missingSides: ['FRONT', 'BACK'], photos: [] }))
    const sent: string[] = []
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith('/photos')) {
        sent.push(JSON.parse(String(init?.body)).side)
        return Promise.resolve(respond(400, { detail: 'Photos must be JPEG or PNG' }))
      }
      return original(url as string, init)
    })
    await user.upload(await screen.findByLabelText('Choose a front photo'), [
      new File(['b'], 'back.jpg', { type: 'image/jpeg' }),
      new File(['f'], 'front.jpg', { type: 'image/jpeg' }),
    ])
    const pair = screen.getByRole('group', { name: 'Front and back' })
    expect(within(pair).getAllByRole('figure')[0]).toHaveTextContent('Front back.jpg')
    await user.click(within(pair).getByRole('button', { name: 'Swap front and back' }))
    expect(within(pair).getAllByRole('figure')[0]).toHaveTextContent('Front front.jpg')
    await user.click(within(pair).getByRole('button', { name: 'Use these' }))
    // The front's upload is refused here, so the back isn't tried.
    expect(await screen.findByText('Photos must be JPEG or PNG')).toBeInTheDocument()
    expect(sent).toEqual(['FRONT'])
    // Sending a refused photo again can't help, but the back needn't be chosen twice.
    await user.click(screen.getByRole('button', { name: 'Send the back photo' }))
    await waitFor(() => expect(sent).toEqual(['FRONT', 'BACK']))
  })

  it("keeps a photo that didn't get through, and sends the same one again", async () => {
    const user = userEvent.setup()
    renderCard(card({ captureComplete: false, named: false, label: 'New card', missingSides: ['BACK'], photos: [photo({})] }))
    let down = true
    const sent: unknown[] = []
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url)
      if (path.endsWith('/photos')) return Promise.resolve(respond(200, { photoId: 'ph1', url: 'https://storage/back', method: 'PUT', headers: {}, expiresAt: '2099-01-01T00:00:00Z' }))
      if (path === 'https://storage/back') {
        sent.push(init?.body)
        return down ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(null, { status: 200 }))
      }
      if (path.endsWith('/confirm')) return Promise.resolve(respond(200, photo({ id: 'ph1', side: 'BACK' })))
      return original(path, init)
    })
    const file = new File(['b'], 'back.jpg', { type: 'image/jpeg' })
    await user.upload(await screen.findByLabelText('Take back photo'), file)
    const back = screen.getByRole('region', { name: 'Back photo' })
    expect(await within(back).findByRole('alert')).toHaveTextContent("The photo didn't upload")

    down = false
    await user.click(within(back).getByRole('button', { name: 'Send the same photo again' }))
    await waitFor(() => expect(within(back).queryByRole('alert')).not.toBeInTheDocument())
    expect(sent).toEqual([file, file])
  })

  it('says what happens next as soon as the collector has said which card it is', async () => {
    const user = userEvent.setup()
    const ask = 'Tell us which card it is under “Which card is it?”.'
    renderCard(card({ named: false, label: 'New card' }), { ...status, nextStep: ask })
    let answered = false
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url)
      if (path.endsWith('/proposed-identity')) {
        answered = true
        return Promise.resolve(respond(201, {}))
      }
      if (path.includes('/identify?')) {
        const proposal = { id: 'pr1', source: 'DESCRIBED', description: 'Mew 151', stampUnsure: null }
        return Promise.resolve(respond(200, { step: answered ? 'PROPOSED' : 'PICK', why: 'READER_OFF', readingId: null, readQuery: null, readLanguage: null, suggestions: [], proposal: answered ? proposal : null }))
      }
      if (path.endsWith('/status')) return Promise.resolve(respond(200, { ...status, nextStep: answered ? "We're checking your answer against the photos." : ask }))
      return original(path, init)
    })
    // Rendered before the answers above were in place: start again with them.
    cleanup()
    render(
      <MemoryRouter initialEntries={['/orgs/org1/cards/card1']}>
        <Routes>
          <Route path="/orgs/:orgId/cards/:cardId" element={<CardPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText(ask)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: "Can't find it? Describe it" }))
    await user.type(screen.getByLabelText('Describe your card'), 'Mew 151')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText("We're checking your answer against the photos.")).toBeInTheDocument()
    expect(screen.queryByText(ask)).not.toBeInTheDocument()
  })

  it('never sends an abandoned retake along with another photo', async () => {
    const user = userEvent.setup()
    failedOnNewCard.set('card1', { side: 'BACK', message: "The photo didn't upload.", left: [{ side: 'BACK', file: new File(['b'], 'back.jpg', { type: 'image/jpeg' }) }] })
    renderCard(card())
    const sent: string[] = []
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url)
      if (path.endsWith('/photos')) {
        sent.push(JSON.parse(String(init?.body)).side)
        return Promise.resolve(respond(200, { photoId: 'ph', url: 'https://storage/x', method: 'PUT', headers: {}, expiresAt: '2099-01-01T00:00:00Z' }))
      }
      if (path === 'https://storage/x') return Promise.resolve(new Response(null, { status: 200 }))
      if (path.endsWith('/confirm')) return Promise.resolve(respond(200, photo({})))
      return original(path, init)
    })
    await user.upload(await screen.findByLabelText('Take close-up photo'), new File(['d'], 'detail.jpg', { type: 'image/jpeg' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Send the same photo again' })).not.toBeInTheDocument())
    expect(sent).toEqual(['DETAIL'])
  })

  it('asks only for the check again when the photo got through but the answer was lost', async () => {
    const user = userEvent.setup()
    renderCard(card({ captureComplete: false, named: false, label: 'New card', missingSides: ['BACK'], photos: [photo({})] }))
    const calls: string[] = []
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url)
      if (init?.method) calls.push(`${init.method} ${path}`)
      if (path.endsWith('/photos')) return Promise.resolve(respond(200, { photoId: 'ph1', url: 'https://storage/back', method: 'PUT', headers: {}, expiresAt: '2099-01-01T00:00:00Z' }))
      if (path === 'https://storage/back') return Promise.resolve(new Response(null, { status: 200 }))
      if (path.endsWith('/confirm')) {
        return calls.filter((c) => c.endsWith('/confirm')).length === 1
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(respond(200, photo({ id: 'ph1', side: 'BACK' })))
      }
      return original(path, init)
    })
    await user.upload(await screen.findByLabelText('Take back photo'), new File(['b'], 'back.jpg', { type: 'image/jpeg' }))
    await user.click(await screen.findByRole('button', { name: 'Send the same photo again' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Send the same photo again' })).not.toBeInTheDocument())
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([
      'POST /api/orgs/org1/cards/card1/photos',
      'PUT https://storage/back',
      'POST /api/orgs/org1/photos/ph1/confirm',
      'POST /api/orgs/org1/photos/ph1/confirm',
    ])
  })

  it('sends a kept back along with a retaken front, and keeps both when storage stalls or the page fails to load', async () => {
    const user = userEvent.setup()
    const front = new File(['f'], 'front.jpg', { type: 'image/jpeg' })
    const back = new File(['b'], 'back.jpg', { type: 'image/jpeg' })
    failedOnNewCard.set('card1', { side: 'FRONT', message: 'Photos must be JPEG or PNG', left: [{ side: 'BACK', file: back }] })
    renderCard(card({ captureComplete: false, named: false, label: 'New card', missingSides: ['FRONT', 'BACK'], photos: [] }))
    const sent: unknown[] = []
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    let cardFails = true
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url)
      if (path.endsWith('/cards/card1') && cardFails) return Promise.reject(new TypeError('Failed to fetch'))
      if (path.endsWith('/photos')) return Promise.resolve(respond(200, { photoId: 'ph', url: 'https://storage/x', method: 'PUT', headers: {}, expiresAt: '2099-01-01T00:00:00Z' }))
      if (path === 'https://storage/x') {
        sent.push(init?.body)
        return Promise.resolve(new Response(null, { status: sent.length === 1 ? 400 : 200 }))
      }
      if (path.endsWith('/confirm')) return Promise.resolve(respond(200, photo({})))
      return original(path, init)
    })
    cleanup()
    failedOnNewCard.set('card1', { side: 'FRONT', message: 'Photos must be JPEG or PNG', left: [{ side: 'BACK', file: back }] })
    render(
      <MemoryRouter initialEntries={['/orgs/org1/cards/card1']}>
        <Routes>
          <Route path="/orgs/:orgId/cards/:cardId" element={<CardPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByText('Something went wrong')
    cardFails = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('button', { name: 'Send the back photo' })).toBeInTheDocument()
    await user.upload(screen.getByLabelText('Take front photo'), front)
    expect(await screen.findByText(/storage answered 400/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Send the same photo again' }))
    await waitFor(() => expect(sent).toEqual([front, front, back]))
  })

  it("says so when it can't tell whose card it is, rather than leaving the offer out", async () => {
    const user = userEvent.setup()
    renderCard(card(), { ...status, stage: 'READY', canOffer: true, nextStep: 'Ready for an instant offer.' })
    let down = true
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) =>
      down && url === '/api/me' ? Promise.reject(new TypeError('Failed to fetch')) : original(url as string, init),
    )
    // Rendered with the first answer on its way: start again with the connection down.
    cleanup()
    render(
      <MemoryRouter initialEntries={['/orgs/org1/cards/card1']}>
        <Routes>
          <Route path="/orgs/:orgId/cards/:cardId" element={<CardPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText(/We couldn't load this card's offer: Couldn't reach Rawmark/)).toBeInTheDocument()
    down = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Get your instant offer' })).toBeInTheDocument()
  })

  it('lets a collector remove a card, saying when it cannot', async () => {
    const user = userEvent.setup()
    renderCard(card())
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) =>
      String(url).endsWith('/archive')
        ? Promise.resolve(respond(409, { detail: 'This card has an offer: let it expire before you archive it.' }))
        : original(url as string, init),
    )
    await user.click(await screen.findByText('Remove this card'))
    await user.click(screen.getByRole('button', { name: 'Remove card' }))
    // Nothing is removed until it's confirmed, and it can be called off.
    await user.click(screen.getByRole('button', { name: 'Keep it' }))
    await user.click(screen.getByRole('button', { name: 'Remove card' }))
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/archive'))).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Confirm: remove card' }))
    expect(await screen.findByText('This card has an offer: let it expire before you archive it.')).toBeInTheDocument()
  })

  it('shows the photo that failed where no photo passed', async () => {
    renderCard(card({ captureComplete: false, missingSides: ['FRONT', 'BACK'], photos: [photo({ status: 'RETAKE', current: false })] }))
    expect(await screen.findByRole('img', { name: "Front photo that didn't pass" })).toHaveAttribute('src', 'https://photos.example/front.jpg')
    expect(screen.queryByRole('img', { name: 'Front photo you took' })).not.toBeInTheDocument()
    expect(screen.queryByText(/For a good first shot/)).not.toBeInTheDocument()
  })

  it('shows the failed try beside its reason while an earlier photo stays in use', async () => {
    renderCard(card())
    const front = await screen.findByRole('region', { name: 'Front photo' })
    expect(await within(front).findByRole('img', { name: 'Front photo you took' })).toBeInTheDocument()
    expect(within(front).getByRole('img', { name: "Front photo that didn't pass" })).toBeInTheDocument()
  })

  it('says it when a failed photo cannot be shown', async () => {
    renderCard(card({ captureComplete: false, missingSides: ['FRONT', 'BACK'], photos: [photo({ status: 'RETAKE', current: false, url: null })] }))
    expect(await screen.findByText("Can't show this photo")).toBeInTheDocument()
  })

  it('shows the deadline as a date', async () => {
    renderCard(card(), { ...status, stage: 'SOLD', deadline: '2026-11-05T12:00:00Z' })
    expect(await screen.findByText(/^Ship by Nov 5/)).toBeInTheDocument()
  })

  it('offers a way to say something is wrong', async () => {
    renderCard(card())
    expect(await screen.findByRole('link', { name: 'Tell us' })).toHaveAttribute('href', '/how-it-works#contact')
  })

  it('says the next step once, in the offer panel', async () => {
    renderCard(card(), { ...status, stage: 'PRICING', nextStep: "We don't have enough sold prices for this card yet." })
    expect(await screen.findByText('Waiting for prices')).toBeInTheDocument()
    expect(await screen.findAllByText("We don't have enough sold prices for this card yet.")).toHaveLength(1)
  })

  it('checks back by itself while we work on the card, then shows the instant offer button once it is ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const live: CardStatus = { ...status, stage: 'ASSESSING', identity: 'Pikachu VMAX · Vivid Voltage 188 · EN', nextStep: "We're reviewing its condition from the photos." }
      renderCard(card(), live)
      expect(await screen.findByText(/We're checking its condition\. This page updates by itself\./)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Get your instant offer' })).not.toBeInTheDocument()

      Object.assign(live, { stage: 'READY', canOffer: true, nextStep: 'Ready for an instant offer.' })
      await vi.advanceTimersByTimeAsync(3500)
      expect(await screen.findByRole('button', { name: 'Get your instant offer' })).toBeInTheDocument()

      expect(screen.getByText('Your card is ready: get your instant offer below.')).toBeInTheDocument()
      expect(screen.queryByText(/This page updates by itself/)).not.toBeInTheDocument()
      // Settled: no more checks.
      const statusCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/status')).length
      const before = statusCalls()
      await vi.advanceTimersByTimeAsync(60000)
      expect(statusCalls()).toBe(before)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks contributors for raw photos first, and keeps selling out of the way', async () => {
    renderCard(card({ captureComplete: false, missingSides: ['FRONT', 'BACK'], photos: [] }), status, 'CONTRIBUTOR')
    expect(await screen.findByText(/from before it was graded: the raw card, out of the slab/)).toBeInTheDocument()
    // Until the photos pass, selling isn't even mentioned.
    expect(screen.queryByText('Selling this card instead?')).not.toBeInTheDocument()
    expect(screen.queryByText('Waiting for us to identify it')).not.toBeInTheDocument()
    // Choosing an old photo is their main button; a seller's is the camera.
    expect(screen.getByLabelText('Choose a front photo').closest('label')).not.toHaveClass('secondary')
    expect(screen.getByLabelText('Take front photo').closest('label')).toHaveClass('secondary')
  })

  it('warns, without blocking, when the front looks like the photo of another card', async () => {
    const view = card()
    view.photos[0] = { ...view.photos[0], lookalikeCardId: 'card7' }
    renderCard(view)
    const note = await screen.findByRole('note')
    expect(note).toHaveTextContent(/looks like the same photo as the front of another of your cards/)
    expect(within(note).getByRole('link', { name: 'another of your cards' })).toHaveAttribute('href', '/orgs/org1/cards/card7')
    expect(screen.getByRole('img', { name: 'Front photo you took' })).toBeInTheDocument()
  })

  it('takes the old retake message down while a new photo of that side uploads', async () => {
    const user = userEvent.setup()
    renderCard(card())
    expect(await screen.findByText(/Your last try needs a retake/)).toBeInTheDocument()
    // The upload slot is refused (see renderCard), so the message comes back once the try is over.
    let release: () => void = () => {}
    const fetchMock = vi.mocked(fetch)
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string | URL | Request, init?: RequestInit) =>
      String(url).endsWith('/photos') ? new Promise((resolve) => (release = () => resolve(respond(400, { detail: 'Photos must be JPEG or PNG' })))) : original(url as string, init),
    )
    await user.upload(screen.getByLabelText('Retake front photo'), new File(['x'], 'front.jpg', { type: 'image/jpeg' }))
    expect(screen.queryByText(/Your last try needs a retake/)).not.toBeInTheDocument()
    release()
    expect(await screen.findByText(/Your last try needs a retake/)).toBeInTheDocument()
  })

  it('hides Retake once the card is posted or sold', async () => {
    renderCard(card({ photosFrozen: 'This card is sold, so its photos stay as the buyer saw them.' }))
    expect(await screen.findByText('This card is sold, so its photos stay as the buyer saw them.')).toBeInTheDocument()
    expect(screen.queryByText('Retake')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Retake/)).not.toBeInTheDocument()
  })
})

describe('ContainerPage', () => {
  const detail: ContainerDetail = {
    id: 'c1',
    name: 'Binder',
    createdAt: '2026-10-21T10:00:00Z',
    cards: [card(), { ...card(), id: 'card2', label: 'Umbreon', captureComplete: false, missingSides: ['BACK'] }],
  }

  const charizard = { externalId: 'base1-4', name: 'Charizard', setName: 'Base Set', number: '4/102', year: 1999, language: 'en', imageUrl: 'https://img/base1/4' }
  const blastoise = { ...charizard, externalId: 'base1-2', name: 'Blastoise', number: '2/102', imageUrl: null }
  const charizardPrints = { ...charizard, editions: ['UNLIMITED', 'FIRST_EDITION', 'SHADOWLESS'], variants: ['HOLO'], stamps: [], promo: false }
  const searches: string[] = []

  function renderCollection(posts: unknown[] = [], statusFails = false, underMinimum = false) {
    searches.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts.push({ url: url.replace(/^.*\/api/, '/api'), ...JSON.parse(String(init.body)) })
          return Promise.resolve(respond(201, { ...card(), id: 'new1', label: 'Mew 151/165' }))
        }
        if (url.includes('/api/catalog/search')) {
          searches.push(new URL(url, 'http://x').searchParams.get('q') ?? '')
          return Promise.resolve(respond(200, [charizard, blastoise]))
        }
        if (url.includes('/api/catalog/cards/base1-4')) return Promise.resolve(respond(200, charizardPrints))
        if (url.includes('/api/catalog/price-hint')) return Promise.resolve(respond(200, { underMinimum, minFmv: 25 }))
        if (url.endsWith('/status')) {
          if (statusFails) return Promise.resolve(respond(500, { detail: 'Server error' }))
          return Promise.resolve(respond(200, [{ ...status, stage: 'SOLD', identity: 'Pikachu VMAX · Vivid Voltage 188 · EN', deadline: '2026-11-05T12:00:00Z' }]))
        }
        return Promise.resolve(respond(200, detail))
      }),
    )
    render(
      <MemoryRouter initialEntries={['/orgs/org1/collections/c1']}>
        <Routes>
          <Route path="/orgs/:orgId/:kind/:containerId" element={<ContainerPage />} />
          <Route path="/orgs/:orgId/:kind/:containerId/new" element={<p>New card page</p>} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it("shows each card's stage and identity, not just its photos", async () => {
    renderCollection()
    expect(await screen.findByText('Sold')).toBeInTheDocument()
    expect(screen.getByText('Pikachu VMAX · Vivid Voltage 188 · EN')).toBeInTheDocument()
    expect(screen.getByText('Needs back')).toBeInTheDocument()
    expect(screen.getByText(/^Ship by Nov 5/)).toBeInTheDocument()
  })

  it("says so when it can't load where each card is, instead of dropping the stages", async () => {
    // Review finding 48: a failed status call used to leave every card without its stage, silently.
    renderCollection([], true)
    expect(await screen.findByText(/We couldn't load where each card is/)).toBeInTheDocument()
  })

  it('goes straight to the first photo, making no card until there is one', async () => {
    // Photo-first: which card it is comes from its photos. A mis-tap leaves nothing behind (review finding 10).
    const user = userEvent.setup()
    const posts: unknown[] = []
    renderCollection(posts)
    expect(await screen.findByText(/we'll work out which card it is from the photos/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Find your card' })).not.toBeInTheDocument()
    // Lots never get an offer, so a seller isn't asked about them.
    expect(screen.queryByLabelText('Lot of cheaper cards')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add card' }))
    expect(await screen.findByText('New card page')).toBeInTheDocument()
    expect(posts).toEqual([])
  })
})

describe('LikelyGrade', () => {
  it('still warns about a card with no grade but a chance of being ungradable', () => {
    render(<LikelyGrade condition={{ low: 0, high: 0, mostLikely: 0, mayBeUngradable: true, holdingBack: [], centering: null }} />)
    expect(screen.getByText(/may not be gradable/)).toBeInTheDocument()
  })

  it('shows nothing with no grade, no measurement and no doubt', () => {
    const { container } = render(<LikelyGrade condition={{ low: 0, high: 0, mostLikely: 0, mayBeUngradable: false, holdingBack: [], centering: null }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
