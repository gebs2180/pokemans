import { describe, expect, it } from 'vitest'
import type { DealProgress, Outcome, ShippingLabel } from './api'
import { dealSteps, whoseMove } from './dealSteps'

const label: ShippingLabel = {
  carrier: 'USPS',
  service: 'GroundAdvantage',
  trackingCode: '9400111',
  labelUrl: 'https://example.com/label.pdf',
  insuredValue: 636.12,
  boughtAt: '2026-11-02T12:00:00Z',
  shipBy: '2026-11-05T12:00:00Z',
}
const progress = (over: Partial<DealProgress>): DealProgress =>
  ({ stage: 'SOLD', shippedAt: null, arrivedAt: null, payBy: null, paidAt: null, confirmedAt: null, ...over }) as DealProgress

const run = (over: Partial<Parameters<typeof dealSteps>[0]> = {}) =>
  dealSteps({ who: 'seller', accepted: '2026-11-02T11:00:00Z', label, progress: progress({}), payWithin: '7 days', ...over })
const states = (steps: ReturnType<typeof dealSteps>) => steps.map((s) => `${s.key}:${s.state}`)

describe('dealSteps', () => {
  it('has the five steps in order, with the ship-by date and the pay window', () => {
    const steps = run()
    expect(steps.map((s) => s.title)).toEqual([
      'Buyer accepted',
      'Label ready',
      expect.stringMatching(/^Ship it by /),
      'Arrives',
      'Buyer pays you within 7 days',
    ])
  })

  it('makes the first step not done the current one', () => {
    expect(states(run())).toEqual(['accepted:done', 'label:done', 'ship:current', 'arrive:upcoming', 'pay:upcoming'])
  })

  it('waits on the label when buying it failed', () => {
    expect(states(run({ label: null }))).toEqual(['accepted:done', 'label:current', 'ship:upcoming', 'arrive:upcoming', 'pay:upcoming'])
  })

  it('moves on as it ships and arrives, and shows the pay-by date', () => {
    const shipped = run({ progress: progress({ stage: 'SHIPPED', shippedAt: '2026-11-04T12:00:00Z' }) })
    expect(states(shipped)).toEqual(['accepted:done', 'label:done', 'ship:done', 'arrive:current', 'pay:upcoming'])
    const arrived = run({ progress: progress({ stage: 'ARRIVED', shippedAt: '2026-11-04T12:00:00Z', arrivedAt: '2026-11-07T12:00:00Z', payBy: '2026-11-14T12:00:00Z' }) })
    expect(states(arrived).slice(2)).toEqual(['ship:done', 'arrive:done', 'pay:current'])
    expect(arrived[4].detail).toMatch(/^By /)
  })

  it('is all done once paid, and still counts the label when the shipped label is gone', () => {
    const paid = run({
      label: null,
      progress: progress({ stage: 'PAID', shippedAt: 'x', arrivedAt: '2026-11-07T12:00:00Z', paidAt: '2026-11-08T12:00:00Z', confirmedAt: '2026-11-09T12:00:00Z' } as Partial<DealProgress>),
    })
    expect(paid.every((s) => s.state === 'done')).toBe(true)
    expect(paid[4].title).toBe('Buyer paid you')
  })

  it("doesn't tell the seller they were paid on the buyer's word alone", () => {
    const said = progress({ stage: 'PAID', shippedAt: 'x', arrivedAt: '2026-11-07T12:00:00Z', paidAt: '2026-11-08T12:00:00Z' } as Partial<DealProgress>)
    const seller = run({ progress: said })[4]
    expect(seller).toMatchObject({ title: 'Buyer says they paid you', detail: 'Nov 8', state: 'current' })
    expect(run({ who: 'buyer', progress: said })[4]).toMatchObject({ title: 'You paid the seller', detail: 'Nov 8', state: 'done' })
  })

  it('speaks to the buyer in the buyer view', () => {
    const steps = run({ who: 'buyer' })
    expect(steps[0].title).toBe('You accepted')
    expect(steps[4].title).toBe('You pay the seller within 7 days')
  })

  it('never tells the buyer to ship, and dates it the short way', () => {
    const buyer = run({ who: 'buyer' })
    expect(buyer[2].title).toBe('Seller ships by Nov 5')
    expect(run({ who: 'buyer', label: null })[2].title).toBe('Seller ships')
    expect(run()[2].title).toBe('Ship it by Nov 5')
    for (const s of buyer) expect(s.title).not.toMatch(/^Ship it/)
  })
})

describe('whoseMove', () => {
  const at = '2026-11-07T12:00:00Z'
  const later = '2026-11-08T12:00:00Z'
  type Given = Partial<Omit<Parameters<typeof whoseMove>[0], 'who' | 'progress'>>
  const both = (over: Partial<DealProgress>, given: Given = {}) =>
    (['seller', 'buyer'] as const).map((who) => whoseMove({ who, label, outcome: null, payable: true, ...given, progress: progress(over) }))

  // [what has happened, what the seller sees, what the buyer sees]
  it.each<[string, Partial<DealProgress>, string | null, string | null]>([
    ['sold, label ready', {}, 'yours', 'theirs'],
    ['shipped', { stage: 'SHIPPED', shippedAt: at }, 'theirs', null],
    ['arrived', { stage: 'ARRIVED', arrivedAt: at }, 'theirs', 'yours'],
    ['arrived, the seller says unpaid: the buyer still has to pay', { stage: 'ARRIVED', arrivedAt: at, disputedAt: later }, 'ours', 'yours'],
    ['shipped, the seller says unpaid', { stage: 'SHIPPED', shippedAt: at, disputedAt: later }, 'ours', null],
    ['the buyer says paid', { stage: 'PAID', arrivedAt: at, paidAt: at }, 'yours', 'theirs'],
    ['the buyer pays after the seller said unpaid', { stage: 'PAID', arrivedAt: at, disputedAt: at, paidAt: later }, 'yours', 'theirs'],
    ['the seller says unpaid after the buyer said paid', { stage: 'PAID', arrivedAt: at, paidAt: at, disputedAt: later }, 'ours', 'ours'],
    ['paid and confirmed', { stage: 'PAID', arrivedAt: at, paidAt: at, confirmedAt: at }, 'closed', 'closed'],
    ['confirmed before it arrived', { stage: 'PAID', shippedAt: at, confirmedAt: at }, null, null],
    ['going back: it may be in the post already', { stage: 'RETURNED', arrivedAt: at }, null, null],
    ['going back, the seller disagrees', { stage: 'RETURNED', arrivedAt: at, disputedAt: later }, 'ours', 'ours'],
    ['going back after the seller was paid', { stage: 'RETURNED', arrivedAt: at, confirmedAt: at }, null, null],
    ['back with the seller', { stage: 'BACK', arrivedAt: at, cardBackAt: at }, null, null],
  ])('%s', (_, over, seller, buyer) => expect(both(over)).toEqual([seller, buyer]))

  it('asks the seller, not the buyer, while nobody knows how to pay them', () => {
    expect(both({ stage: 'ARRIVED', arrivedAt: at }, { payable: false })).toEqual(['yours', null])
    expect(both({ stage: 'SHIPPED', shippedAt: at }, { payable: false })).toEqual(['yours', null])
    // Before it ships, shipping it is the thing to do.
    expect(both({}, { payable: false })).toEqual(['yours', 'theirs'])
  })

  it("says nothing while it doesn't know how the seller is paid", () => {
    expect(both({ stage: 'ARRIVED', arrivedAt: at }, { payable: null })).toEqual([null, null])
  })

  it('says nothing on a deal inspected under the old rules, which has no steps left', () => {
    expect(both({ stage: 'ARRIVED', arrivedAt: at }, { outcome: { type: 'INSPECTED' } as Outcome })).toEqual([null, null])
  })

  it('waits on us while there is no label, and never tells a seller to ship without one', () => {
    expect(both({}, { label: null })).toEqual(['ours', null])
    expect(whoseMove({ who: 'seller', label: null, progress: null, outcome: null, payable: true })).toBe('ours')
  })
})
