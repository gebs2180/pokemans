import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { CardCondition, CatalogHit, IdentifiedCard, IdentityProposal, OfferPreview, Prediction, ProvenanceView, ProviderCard } from '../api'
import { respond } from '../test/auth0'
import { searchFromLabel } from '../searchFromLabel'
import { spreadLine } from '../spreadLine'
import { AssessmentPanel, OfferPreviewPanel, Predictions, ReviewCardPage } from './ReviewCardPage'

const card: CardCondition = {
  cardId: 'card1',
  orgId: 'org1',
  label: 'Charizard',
  enabledProviders: [],
  photos: [],
  identification: null,
  requests: [],
  predictions: [],
  assessments: [],
  centeringCap: null,
  photosChanged: false,
  providerRetired: false,
}

describe('AssessmentPanel', () => {
  it('only allows saving a distribution that totals 100%', async () => {
    const user = userEvent.setup()
    render(<AssessmentPanel data={card} current={null} base="/api/admin/orgs/org1/cards/card1" onChange={() => {}} />)
    await user.click(screen.getByText('Adjust (saves a new version)'))
    const save = screen.getByRole('button', { name: 'Save version' })
    expect(save).toBeDisabled()

    const nine = screen.getByLabelText('Grade 9, percent')
    await user.clear(nine)
    await user.type(nine, '60')
    expect(save).toBeDisabled()

    const eight = screen.getByLabelText('Grade 8, percent')
    await user.clear(eight)
    await user.type(eight, '40')
    expect(save).toBeEnabled()

    await user.type(eight, '.5')
    expect(save).toBeDisabled()
  })
})

const measured = (cap: number, over: Partial<Prediction> = {}): Prediction => ({
  id: 'own', provider: 'RAWMARK_CENTERING', modelVersion: 'centering-2', succeeded: true, overallGrade: null, psaGrade: null,
  centering: cap, corners: null, edges: null, surface: null, details: {}, error: null, latencyMs: 1, createdAt: '2026-10-28T22:17:19Z',
  ...over,
})

describe('AssessmentPanel with no grading provider', () => {
  it("doesn't offer a rebuild from centering alone, which has no grade to build from", async () => {
    const user = userEvent.setup()
    render(<AssessmentPanel data={{ ...card, predictions: [measured(8)] }} current={null} base="/b" onChange={() => {}} />)
    await user.click(screen.getByText('Adjust (saves a new version)'))
    expect(screen.queryByRole('button', { name: /Rebuild/ })).not.toBeInTheDocument()
  })

  it('offers the rebuild once a provider has given a grade', async () => {
    const user = userEvent.setup()
    const graded: Prediction = { ...measured(8), id: 'x', provider: 'XIMILAR', overallGrade: 8.5, centering: null }
    render(<AssessmentPanel data={{ ...card, predictions: [graded] }} current={null} base="/b" onChange={() => {}} />)
    await user.click(screen.getByText('Adjust (saves a new version)'))
    expect(screen.getByRole('button', { name: /Rebuild/ })).toBeInTheDocument()
  })

  async function enterNine(centeringCap: number) {
    const user = userEvent.setup()
    render(<AssessmentPanel data={{ ...card, centeringCap }} current={null} base="/b" onChange={() => {}} />)
    await user.click(screen.getByText('Adjust (saves a new version)'))
    const nine = screen.getByLabelText('Grade 9, percent')
    await user.clear(nine)
    await user.type(nine, '100')
    return user
  }

  it('warns when a hand distribution sits above the measured centering and needs an override to save', async () => {
    const user = await enterNine(8)
    expect(screen.getByRole('note')).toHaveTextContent('allows PSA 8 at best, and this puts 100% above it')
    expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled()

    await user.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled()
  })

  it("doesn't warn when the distribution stays within the cap", async () => {
    await enterNine(9)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled()
  })
})

describe('Predictions', () => {
  it('says to enter the distribution by hand when only centering is enabled, and can still ask again', () => {
    render(<Predictions data={{ ...card, enabledProviders: ['RAWMARK_CENTERING'] }} base="/b" onChange={() => {}} onPoll={() => {}} />)
    expect(screen.getByText(/It only measures centering, so enter the distribution by hand below/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask again' })).toBeInTheDocument()
  })

  it('says the same with no provider, with nothing to ask', () => {
    render(<Predictions data={card} base="/b" onChange={() => {}} onPoll={() => {}} />)
    expect(screen.getByText(/No provider is enabled. Enter the distribution by hand below/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask again' })).not.toBeInTheDocument()
  })

  it("doesn't tell the reviewer to work by hand while a grading provider is enabled", () => {
    render(<Predictions data={{ ...card, enabledProviders: ['RAWMARK_CENTERING', 'XIMILAR'] }} base="/b" onChange={() => {}} onPoll={() => {}} />)
    expect(screen.queryByText(/by hand/)).not.toBeInTheDocument()
  })

  const prediction = (details: Record<string, unknown>): Prediction => ({
    id: 'pr1', provider: 'XIMILAR', modelVersion: null, succeeded: true, overallGrade: 2.5, psaGrade: null,
    centering: 8, corners: 9, edges: 8, surface: 6, details, error: null, latencyMs: 1, createdAt: '2026-10-28T22:17:19Z',
  })

  it("shows the back's grades and a damage flag, which explain a low overall", () => {
    render(
      <Predictions
        data={{ ...card, predictions: [prediction({ backGrades: { final: 2, centering: 9, corners: 3, edges: 2.5, surface: 2 }, damaged: { name: 'Crease', prob: 0.91 } })] }}
        base="/b"
        onChange={() => {}}
        onPoll={() => {}}
      />,
    )
    const back = screen.getByText('XIMILAR · back').closest('tr')!
    expect(back).toHaveTextContent('2–32.52')
    expect(screen.getByText(/Damage check: Crease \(91% sure\)/)).toHaveTextContent('caps the overall grade')
  })

  it("doesn't show Ximilar's centering", () => {
    render(
      <Predictions
        data={{ ...card, predictions: [prediction({ frontCentering: { leftRight: '42/58', topBottom: '54/46' } })] }}
        base="/b"
        onChange={() => {}}
        onPoll={() => {}}
      />,
    )
    expect(screen.queryByText(/42\/58/)).not.toBeInTheDocument()
    expect(screen.getByText('XIMILAR').closest('tr')).toHaveTextContent('2.5––986')
  })

  it('shows measured centering per side and the grade it allows, or why a side was not measured', () => {
    const ours: Prediction = {
      ...prediction({
        frontCentering: { leftRight: '49.1/50.9', topBottom: '48.4/51.6' },
        backCentering: { unmeasured: 'no clear inner edge of the left border' },
        psaCenteringCap: 10,
      }),
      provider: 'RAWMARK_CENTERING', overallGrade: null, centering: 10, corners: null, edges: null, surface: null,
    }
    render(<Predictions data={{ ...card, predictions: [ours] }} base="/b" onChange={() => {}} onPoll={() => {}} />)
    expect(screen.getByText(/Centering: front L\/R 49.1\/50.9, T\/B 48.4\/51.6/)).toHaveTextContent(
      'back not measured (no clear inner edge of the left border) — the front alone allows PSA 10 at best',
    )
  })

  it('shows an OK damage check without a warning, and no back row when there are no back grades', () => {
    render(<Predictions data={{ ...card, predictions: [prediction({ damaged: { name: 'OK', prob: 0.88 } })] }} base="/b" onChange={() => {}} onPoll={() => {}} />)
    expect(screen.queryByText('XIMILAR · back')).not.toBeInTheDocument()
    expect(screen.getByText(/Damage check: OK/)).not.toHaveTextContent('caps')
  })
})

/** There is no default surface shift (review D5), so confidence A needs no close-up. */
describe('AssessmentPanel confidence A', () => {
  const holo: IdentifiedCard = {
    cardItemId: 'card1', catalogCardId: 'cat1', language: 'en', setName: 'Vivid Voltage', seriesName: null, setReleaseDate: '2020-11-13',
    number: '188', name: 'Pikachu VMAX', rarity: 'Rare Rainbow', edition: 'UNLIMITED', variant: 'HOLO', stamp: null, promo: false,
    authenticityRisk: 'NONE', imageUrl: null, identifiedSince: '2026-10-21T10:00:00Z',
  }

  async function pickA(data: CardCondition) {
    const user = userEvent.setup()
    render(<AssessmentPanel data={data} current={null} base="/b" onChange={() => {}} />)
    await user.click(screen.getByText('Adjust (saves a new version)'))
    await user.selectOptions(screen.getByLabelText('Confidence'), 'A')
  }

  it("doesn't warn on a modern holo without a close-up", async () => {
    await pickA({ ...card, identification: holo })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})

describe('searchFromLabel', () => {
  it("starts the search from the collector's own words", () => {
    expect(searchFromLabel('Charizard Base Set Unlimited 4/102')).toEqual({ name: 'Charizard', number: '4/102' })
    expect(searchFromLabel('Umbreon VMAX 215 / 203')).toEqual({ name: 'Umbreon', number: '215/203' })
    expect(searchFromLabel('Pikachu TG05/TG30')).toEqual({ name: 'Pikachu', number: 'TG05/TG30' })
    expect(searchFromLabel('Mew')).toEqual({ name: 'Mew', number: '' })
  })
})

describe('OfferPreviewPanel', () => {
  function stub(preview: OfferPreview) {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(respond(200, preview))))
  }

  it('shows the offer the seller would get, and how its confidence was set', async () => {
    stub({
      offered: true, refusal: null, refusalCode: null, price: 100.54, fmv: 160.68, confidence: 'B', buyerMargin: 0.13,
      why: [{ subject: 'confidence_base', rule: 'worse of photo and comps', value: 'B', detail: 'photo A, comps B' }],
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/Offer \$100.54 at confidence B, leaving the buyer 13%/)).toBeInTheDocument()
    expect(screen.getByText('worse of photo and comps · photo A, comps B')).toBeInTheDocument()
  })

  it('shows why a card gets no offer, with the steps that caused it', async () => {
    stub({
      offered: false, refusal: "There isn't enough sales data to make a firm offer on this card yet.", refusalCode: 'THIN_SALES', price: null, fmv: 300, confidence: 'D', buyerMargin: null,
      why: [
        { subject: 'confidence_penalty', rule: 'fallback sigma, drop 1', value: 'C', detail: '' },
        { subject: 'confidence', rule: 'derived price in play, drop one level', value: 'D', detail: 'derived grades [5, 6, 7]' },
      ],
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/No offer: There isn't enough sales data.*\(confidence D\)/)).toBeInTheDocument()
    expect(screen.getByText(/fallback sigma, drop 1/)).toBeInTheDocument()
    expect(screen.getByText(/derived grades \[5, 6, 7\]/)).toBeInTheDocument()
  })

  it('shows the price a card over the maximum would have been offered', async () => {
    stub({
      offered: false, refusal: 'Instant offers go up to $5,000, the most a shipping label can insure, and this card is worth more than that, so it gets no offer.',
      refusalCode: 'OVER_MAXIMUM', price: 7210.5, fmv: 12000, confidence: 'B', buyerMargin: 0.13, why: [], tenCap: null,
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/No offer: Instant offers go up to \$5,000/)).toBeInTheDocument()
    expect(screen.getByText(/would have been \$7,210\.50 at confidence B, leaving the buyer 13% \(FMV \$12,000\.00\)/)).toBeInTheDocument()
  })

  it('sets the offer beside the raw median and says how much of FMV is the chance of a 10', async () => {
    stub({
      offered: true, refusal: null, refusalCode: null, price: 34.14, fmv: 94.6, confidence: 'A', buyerMargin: 0.1, why: [],
      rawSales: { lowest: 32.03, sales: 148, since: '2026-08-21', below: false }, rawMedian: 41, fmvFromTen: 57.94,
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/That's 83% of the card's raw near-mint median, \$41\.00: what it sells for ungraded/)).toBeInTheDocument()
    expect(screen.getByText(/FMV is the value if graded.*\$57\.94 of the \$94\.60 is the chance of a PSA 10/)).toBeInTheDocument()
  })

  it('leaves out the raw median and the 10 share when there are none', async () => {
    stub({ offered: true, refusal: null, refusalCode: null, price: 100.54, fmv: 160.68, confidence: 'B', buyerMargin: 0.13, why: [], rawMedian: null, fmvFromTen: 0 })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/Offer \$100.54/)).toBeInTheDocument()
    expect(screen.queryByText(/raw near-mint median/)).not.toBeInTheDocument()
    expect(screen.queryByText(/chance of a PSA 10/)).not.toBeInTheDocument()
  })

  it('says when the 10 rung was capped at M times the 9', async () => {
    stub({
      offered: true, refusal: null, refusalCode: null, price: 344.25, fmv: 750, confidence: 'A', buyerMargin: 0.1, why: [],
      tenCap: { uncapped: 1377, cap: 688.5, multiple: 2.5 },
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/grade 10 rung is capped at 2\.5× the grade 9 rung: \$688\.50 instead of \$1,?377\.00/)).toBeInTheDocument()
  })

  it('says nothing about the 10 when the cap did not bind', async () => {
    stub({ offered: true, refusal: null, refusalCode: null, price: 100.54, fmv: 160.68, confidence: 'B', buyerMargin: 0.13, why: [], tenCap: null })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/Offer \$100.54/)).toBeInTheDocument()
    expect(screen.queryByText(/grade 10 rung is capped/)).not.toBeInTheDocument()
  })

  it('flags an offer below recent raw near-mint sales', async () => {
    stub({
      offered: true, refusal: null, refusalCode: null, price: 100.54, fmv: 160.68, confidence: 'B', buyerMargin: 0.13, why: [],
      rawSales: { lowest: 140, sales: 3, since: '2026-08-11', below: true },
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/Below recent raw sales of \$140\.00: the lowest of 3 raw near-mint comps since 2026-08-11/)).toBeInTheDocument()
  })

  it('says the offer clears recent raw sales, or that there were none to check', async () => {
    stub({
      offered: true, refusal: null, refusalCode: null, price: 100.54, fmv: 160.68, confidence: 'B', buyerMargin: 0.13, why: [],
      rawSales: { lowest: 90, sales: 1, since: '2026-08-11', below: false },
    })
    const { unmount } = render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText(/At or above recent raw sales: lowest \$90\.00 of 1 raw near-mint comp since/)).toBeInTheDocument()
    expect(screen.queryByText(/Below recent raw sales/)).not.toBeInTheDocument()
    unmount()

    stub({
      offered: true, refusal: null, refusalCode: null, price: 100.54, fmv: 160.68, confidence: 'B', buyerMargin: 0.13, why: [],
      rawSales: { lowest: null, sales: 0, since: '2026-08-11', below: false },
    })
    render(<OfferPreviewPanel cardId="card1" />)
    expect(await screen.findByText('No raw near-mint sales since 2026-08-11 to check the offer against.')).toBeInTheDocument()
  })
})

describe('ReviewCardPage', () => {
  it('makes the reviewer choose a variant for a hand-entered card', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/condition')) return respond(200, card)
      if (url.endsWith('/provenance')) return respond(200, provenance('NOT_IDENTIFIED'))
      if (url.endsWith('/prices')) return respond(200, { catalogCardId: 'cat1', comps: [], tables: [], skipped: [] })
      if (url.endsWith('/offer-preview')) return respond(200, { offered: false, refusal: 'x', refusalCode: 'UNPRICED', price: null, fmv: null, confidence: null, buyerMargin: null, why: [] })
      return respond(200, { cardId: 'card1', current: null, recognition: false, reading: null, suggestions: [] })
    }))
    render(
      <MemoryRouter initialEntries={['/admin/review/org1/card1']}>
        <Routes>
          <Route path="/admin/review/:orgId/:cardId" element={<ReviewCardPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: /enter by hand/i }))
    const variant = screen.getByLabelText('Variant')
    expect(variant).toHaveValue('')
    expect(variant).toBeRequired()
    await user.selectOptions(variant, 'NORMAL')
    expect(screen.queryByRole('option', { name: 'Choose a variant' })).not.toBeInTheDocument()
  })

  it('keeps what the reviewer typed through a failed poll, and recovers by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      const open: CardCondition = {
        ...card,
        enabledProviders: ['RAWMARK_CENTERING'],
        requests: [{ id: 'r1', provider: 'RAWMARK_CENTERING', status: 'PENDING', attempts: 0, lastError: null } as unknown as CardCondition['requests'][number]],
      }
      let down = false
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url.endsWith('/condition')) return down ? respond(503, { detail: 'Server is busy' }) : respond(200, open)
        if (url.endsWith('/provenance')) return respond(200, provenance('NOT_IDENTIFIED'))
        if (url.endsWith('/offer-preview')) return respond(200, { offered: false, refusal: 'x', refusalCode: 'UNPRICED', price: null, fmv: null, confidence: null, buyerMargin: null, why: [] })
        return respond(200, { cardId: 'card1', current: null, recognition: false, reading: null, suggestions: [] })
      }))
      render(
        <MemoryRouter initialEntries={['/admin/review/org1/card1']}>
          <Routes>
            <Route path="/admin/review/:orgId/:cardId" element={<ReviewCardPage />} />
          </Routes>
        </MemoryRouter>,
      )
      await screen.findByRole('heading', { name: 'Charizard' })
      const nine = screen.getByLabelText('Grade 9, percent')
      await user.clear(nine)
      await user.type(nine, '60')

      down = true
      await act(() => vi.advanceTimersByTimeAsync(2100))
      expect(screen.getByText(/We couldn't refresh this/)).toHaveTextContent('Server is busy')
      expect(screen.getByLabelText('Grade 9, percent')).toHaveValue('60')

      down = false
      await act(() => vi.advanceTimersByTimeAsync(2100))
      expect(screen.queryByText(/We couldn't refresh this/)).not.toBeInTheDocument()
      expect(screen.getByLabelText('Grade 9, percent')).toHaveValue('60')
    } finally {
      vi.useRealTimers()
    }
  })

  it('warns the reviewer when a front looks like the photo of another card', async () => {
    const withLookalike: CardCondition = {
      ...card,
      photos: [{ id: 'p1', side: 'FRONT', url: 'https://photos.example/front.jpg', cropUrl: null, capturedAt: null, lookalikeCardId: 'card7' }],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/condition')) return respond(200, withLookalike)
      if (url.endsWith('/provenance')) return respond(200, provenance('NOT_IDENTIFIED'))
      if (url.endsWith('/prices')) return respond(200, { catalogCardId: 'cat1', comps: [], tables: [], skipped: [] })
      if (url.endsWith('/offer-preview')) return respond(200, { offered: false, refusal: 'x', refusalCode: 'UNPRICED', price: null, fmv: null, confidence: null, buyerMargin: null, why: [] })
      return respond(200, { cardId: 'card1', current: null, recognition: false, reading: null, suggestions: [] })
    }))
    render(
      <MemoryRouter initialEntries={['/admin/review/org1/card1']}>
        <Routes>
          <Route path="/admin/review/:orgId/:cardId" element={<ReviewCardPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText(/front photo looks like the same photo as the front of/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'another card in this org' })).toHaveAttribute('href', '/admin/review/org1/card7')
  })

  const identified: IdentifiedCard = {
    cardItemId: 'card1', catalogCardId: 'cat1', language: 'en', setName: 'Base Set', seriesName: 'Base', setReleaseDate: '1999-01-09',
    number: '4', name: 'Charizard', rarity: 'Rare Holo', edition: 'UNLIMITED', variant: 'HOLO', stamp: null, promo: false,
    authenticityRisk: 'VINTAGE_HOLO', imageUrl: null, identifiedSince: '2026-10-21T10:00:00Z',
  }
  const provenance = (authState: ProvenanceView['authState']): ProvenanceView => ({
    cardId: 'card1', authFlagUnresolved: authState !== 'NOT_FLAGGED', authState, authenticityRisk: null, verifyMethods: [], verifications: [],
    custodyVerified: false, custodyState: 'NOT_RECORDED', custodyVerifiedUntil: null, custody: null, custodyHistory: [],
  })
  const hits: CatalogHit[] = [
    { externalId: 'base1-4', number: '4', name: 'Charizard', setId: 'base1', imageUrl: null, setName: 'Base Set', setTotal: 102 },
    { externalId: 'base4-4', number: '4', name: 'Charizard', setId: 'base4', imageUrl: null, setName: 'Base Set 2', setTotal: 130 },
  ]
  const picked: ProviderCard = {
    externalId: 'base1-4', language: 'en', setId: 'base1', setName: 'Base Set', seriesName: 'Base', setReleaseDate: '1999-01-09',
    number: '4', name: 'Charizard', rarity: 'Rare Holo', editions: ['UNLIMITED'], variants: ['HOLO'], stamps: [], promo: false, imageUrl: null,
  }

  it("shows the collector's pick and starts from it, leaving what they weren't sure of to the reviewer", async () => {
    const user = userEvent.setup()
    const proposal: IdentityProposal = {
      id: 'p1', source: 'SEARCH', provider: 'TCGDEX', externalId: 'base1-4', language: 'en', name: 'Charizard', setName: 'Base Set', number: '4/102',
      setReleaseDate: '1999-01-09', imageUrl: null, edition: 'SHADOWLESS', variant: null, stamp: null, stampUnsure: false,
      description: null, readingId: null, suggestionId: null, proposedBy: 'u1', createdAt: '2026-11-13T10:00:00Z',
    }
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      if (url.endsWith('/condition')) return respond(200, card)
      if (url.endsWith('/provenance')) return respond(200, provenance('NOT_IDENTIFIED'))
      if (url.includes('/admin/catalog/cards/')) {
        return respond(200, { ...picked, editions: ['UNLIMITED', 'FIRST_EDITION', 'SHADOWLESS'], variants: ['NORMAL', 'HOLO'] })
      }
      if (url.endsWith('/prices')) return respond(200, { catalogCardId: 'cat1', comps: [], tables: [], skipped: [] })
      if (url.endsWith('/offer-preview')) return respond(200, { offered: false, refusal: 'x', refusalCode: 'UNPRICED', price: null, fmv: null, confidence: null, buyerMargin: null, why: [] })
      return respond(200, { cardId: 'card1', current: null, recognition: false, reading: null, suggestions: [], proposal })
    }))
    render(
      <MemoryRouter initialEntries={['/admin/review/org1/card1']}>
        <Routes>
          <Route path="/admin/review/:orgId/:cardId" element={<ReviewCardPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Collector picked by search')).toBeInTheDocument()
    expect(screen.getByText('Not sure of the finish.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start from their pick' }))
    expect(await screen.findByLabelText('Edition')).toHaveValue('SHADOWLESS')
    // Their "not sure" is the reviewer's to settle: nothing is chosen for them.
    expect(screen.getByLabelText('Variant')).toHaveValue('')
    expect(urls.some((u) => u.includes('/api/admin/catalog/cards/base1-4?language=en'))).toBe(true)
    // The pick confirms nothing by itself.
    expect(urls.some((u) => u.endsWith('/identifications'))).toBe(false)
  })

  it('keeps one Authenticity panel when the identity is confirmed, and searches from the collector\'s words', async () => {
    const user = userEvent.setup()
    let confirmed = false
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        urls.push(url)
        if (init?.method === 'POST') {
          confirmed = true
          return Promise.resolve(respond(201, {}))
        }
        if (url.endsWith('/condition')) {
          return Promise.resolve(respond(200, { ...card, label: 'Charizard Base Set 4/102', identification: confirmed ? identified : null }))
        }
        if (url.endsWith('/provenance')) return Promise.resolve(respond(200, provenance(confirmed ? 'AWAITING_VERIFICATION' : 'NOT_IDENTIFIED')))
        if (url.includes('/catalog/search')) return Promise.resolve(respond(200, hits))
        if (url.includes('/catalog/cards/')) return Promise.resolve(respond(200, picked))
        if (url.endsWith('/prices')) return Promise.resolve(respond(200, { catalogCardId: 'cat1', comps: [], tables: [], skipped: [] }))
        if (url.endsWith('/offer-preview')) return Promise.resolve(respond(200, { offered: false, refusal: "We haven't identified this card yet.", refusalCode: 'NOT_IDENTIFIED', price: null, fmv: null, confidence: null, buyerMargin: null, why: [] }))
        return Promise.resolve(respond(200, { cardId: 'card1', current: null, recognition: false, reading: null, suggestions: [] }))
      }),
    )
    render(
      <MemoryRouter initialEntries={['/admin/review/org1/card1']}>
        <Routes>
          <Route path="/admin/review/:orgId/:cardId" element={<ReviewCardPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Not identified yet: no offer until it is.')).toBeInTheDocument()
    expect(screen.getByLabelText('Name as printed')).toHaveValue('Charizard')
    expect(screen.getByLabelText('Number')).toHaveValue('4/102')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(urls.some((u) => u.includes('number=4%2F102'))).toBe(true)
    // Set names and sizes, so Base Set and Base Set 2 can't be mixed up.
    await user.click(await screen.findByRole('button', { name: /Charizard · Base Set · 4\/102/ }))
    await user.click(await screen.findByRole('button', { name: 'Confirm identity' }))

    expect(await screen.findByText(/High-risk card, not yet verified/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('heading', { name: 'Authenticity' })).toHaveLength(1))
    expect(screen.queryByText('Not identified yet: no offer until it is.')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Offer preview' })).toBeInTheDocument()
  })
})

describe('spreadLine', () => {
  it('says which spread the grade got and why', () => {
    expect(
      spreadLine({ spreadUsed: { CARDGRADE: 'tight' }, foldedGrades: { CARDGRADE: 9 }, minSubgrades: { CARDGRADE: 9 } }),
    ).toBe('Cardgrade: tight spread (lowest of corners, edges and surface 9 ≥ grade 9).')
    expect(
      spreadLine({ spreadUsed: { CARDGRADE: 'default' }, foldedGrades: { CARDGRADE: 9 }, minSubgrades: { CARDGRADE: 8 } }),
    ).toBe('Cardgrade: default spread (lowest of corners, edges and surface 8 < grade 9).')
    expect(
      spreadLine({
        spreadUsed: { CARDGRADE: 'high' },
        foldedGrades: { CARDGRADE: 9 },
        minSubgrades: { CARDGRADE: 9 },
        subgrades: { CARDGRADE: { corners: 9.5, edges: 10, surface: 10 } },
      }),
    ).toBe('Cardgrade: high spread (corners 9.5, edges 10, surface 10: none below 9.5 and two or more 10s).')
    expect(spreadLine({ spreadUsed: { CARDGRADE: 'default' }, foldedGrades: { CARDGRADE: 9 }, minSubgrades: { CARDGRADE: null } })).toBe(
      'Cardgrade: default spread (no corners, edges and surface given).',
    )
  })

  it('is empty for assessments built before it was recorded', () => {
    expect(spreadLine({ foldedGrades: { CARDGRADE: 9 } })).toBeNull()
  })
})
