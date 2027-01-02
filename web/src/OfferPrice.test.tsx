import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OfferPrice } from './OfferPrice'

describe('OfferPrice', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2027-01-09T11:58:00Z') }))
  afterEach(() => void vi.useRealTimers())

  it('goes the moment the offer ends, on a page left open', () => {
    render(<OfferPrice offer={{ price: 106.06, goodUntil: '2027-01-09T12:00:00Z' }} />)
    act(() => void vi.advanceTimersByTime(119_000))
    expect(screen.getByText('$106.06')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1_000))
    expect(screen.queryByText('$106.06')).not.toBeInTheDocument()
  })

  it('stays through a wait too long for one timer', () => {
    render(<OfferPrice offer={{ price: 106.06, goodUntil: '2099-01-09T12:00:00Z' }} />)
    act(() => void vi.advanceTimersByTime(60_000))
    expect(screen.getByText('$106.06')).toBeInTheDocument()
  })

  it('shows a new offer that follows one that ended, and nothing without one', () => {
    const { container, rerender } = render(<OfferPrice offer={{ price: 50, goodUntil: '2027-01-01T12:00:00Z' }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<OfferPrice offer={{ price: 60, goodUntil: '2027-01-16T12:00:00Z' }} />)
    expect(screen.getByText('$60.00')).toBeInTheDocument()
    rerender(<OfferPrice offer={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
