import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CardHero, CardLight } from './CardHero'

const box = { left: 100, top: 100, width: 200, height: 280 } as DOMRect
/** jsdom has no PointerEvent, so a plain one wouldn't carry its place. */
const moveTo = (el: HTMLElement, clientX: number, clientY: number) => fireEvent(el, new MouseEvent('pointermove', { bubbles: true, clientX, clientY }))

afterEach(() => vi.unstubAllGlobals())

describe('CardHero', () => {
  it('leans towards the finger, and comes to rest when it leaves', () => {
    render(<CardHero src="https://example.test/front.jpg" />)
    const card = screen.getByTestId('card-hero')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(box)
    moveTo(card, 300, 240)
    expect(card).toHaveClass('live')
    expect(card.style.getPropertyValue('--turn')).toBe('11deg')
    expect(card.style.getPropertyValue('--tip')).toBe('0deg')
    fireEvent.pointerOut(card)
    expect(card).not.toHaveClass('live')
    expect(card.style.getPropertyValue('--turn')).toBe('')
  })

  it('stays still with reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }))
    render(<CardHero src="https://example.test/front.jpg" />)
    const card = screen.getByTestId('card-hero')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(box)
    moveTo(card, 300, 240)
    expect(card).not.toHaveClass('live')
  })

  it('shows rainbow foil only on a holo', () => {
    const { container, rerender } = render(<CardHero src="https://example.test/front.jpg" />)
    expect(container.querySelector('.card-foil')).toBeNull()
    rerender(<CardHero src="https://example.test/front.jpg" foil />)
    expect(container.querySelector('.card-foil')).not.toBeNull()
  })

  it('is decoration: nothing to read out, since the labelled photo is further down the page', () => {
    render(
      <>
        <CardLight src="https://example.test/front.jpg" />
        <CardHero src="https://example.test/front.jpg" />
      </>,
    )
    expect(screen.queryByRole('img')).toBeNull()
  })
})
