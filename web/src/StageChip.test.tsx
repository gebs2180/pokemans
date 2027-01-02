import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { StageChip } from './ui'

it('is a green Paid only once the seller confirmed a settled amount', () => {
  const sale = { price: 38.75, forSaleUntil: null, paidOn: '2026-12-28T12:00:00Z' }
  const { rerender } = render(<StageChip status={{ stage: 'PAID', payment: 'CONFIRMED', sale }} />)
  expect(screen.getByText('Paid')).toHaveClass('chip-success')
  rerender(<StageChip status={{ stage: 'PAID', payment: 'CONFIRMED', sale: null }} />)
  expect(screen.getByText('You confirmed payment')).toHaveClass('chip-neutral')
})

it("claims nothing about the payment when the server doesn't say", () => {
  render(<StageChip status={{ stage: 'PAID', payment: null, sale: null }} />)
  expect(screen.getByText('Sold')).toHaveClass('chip-neutral')
})
