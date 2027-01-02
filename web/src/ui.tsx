import { Component, useId, type ErrorInfo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { STAGE_LABEL, type CardStage, type CardStatus } from './api'

/** The colour a chip, alert or message takes. Each maps to a token pair in index.css. */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export function Chip({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>
}

/** How far along each stage is: waiting on us is neutral, a step for the seller is a warning, money is a success. */
const STAGE_TONE: Record<CardStage, Tone> = {
  PHOTOS: 'warning',
  LOT: 'neutral',
  IDENTIFYING: 'neutral',
  ASSESSING: 'neutral',
  PRICING: 'neutral',
  NO_OFFER: 'warning',
  OVER_LIMIT: 'neutral',
  READY: 'info',
  OFFERED: 'info',
  LISTED: 'info',
  SOLD: 'success',
  SHIPPED: 'info',
  ARRIVED: 'info',
  PAID: 'success',
  RETURNED: 'warning',
}

/** Where a seller's card is on the way to a sale. */
export function StageChip({ status }: { status: Pick<CardStatus, 'stage' | 'payment' | 'sale'> }) {
  if (status.stage === 'PAID' && !status.sale?.paidOn) return <UnsettledChip payment={status.payment} />
  return <Chip tone={STAGE_TONE[status.stage]}>{STAGE_LABEL[status.stage]}</Chip>
}

/** The green "Paid" is only for money the seller confirmed, at an amount nobody questions. */
function UnsettledChip({ payment }: { payment: CardStatus['payment'] }) {
  if (payment === 'CONFIRMED') return <Chip>You confirmed payment</Chip>
  if (payment === 'WITH_US') return <Chip>With us</Chip>
  if (payment === 'BUYER_SAYS_PAID') return <Chip tone="warning">Buyer says they paid</Chip>
  // A server that doesn't say: only what's true of every one of them.
  return <Chip>Sold</Chip>
}

/** A page or panel still loading. Not a live region: pages already announce what they load. */
export function Loading({ children = 'Loading…' }: { children?: ReactNode }) {
  return <p className="loading">{children}</p>
}

/**
 * A page that couldn't be shown: why, another try (an installed app has no reload button), and the way back.
 *
 * @param onRetry tries again without leaving the page; the whole page reloads without one
 */
export function PageError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <>
      <h1>Something went wrong</h1>
      <p className="error" role="alert">{message}</p>
      <div className="actions">
        <button type="button" onClick={onRetry ?? (() => window.location.reload())}>
          Try again
        </button>
      </div>
      <p>
        <Link to="/">Go to your home page</Link>
      </p>
    </>
  )
}

/** Part of a page that couldn't be loaded: what's missing and why, and a way to try again. Nothing when it didn't fail. */
export function LoadError({ what, message, onRetry }: { what: string; message: string | null; onRetry: () => void }) {
  if (message === null) return null
  return (
    <div className="alert alert-danger" role="alert">
      <p>
        {what}: {message}
      </p>
      <button type="button" className="link" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

/** A refresh that failed under a page that's still showing: why, and a way to try again. Nothing when it didn't fail. */
export function RefreshError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  if (message === null) return null
  return (
    <div className="alert alert-warning small" role="alert">
      <p>We couldn't refresh this, so it may be out of date: {message}</p>
      <button type="button" className="link" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

export function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p>
        <Link to="/">Go to your home page</Link>
      </p>
    </>
  )
}

/** Nothing to show yet, and what to do about it. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children}
    </div>
  )
}

/**
 * A labelled form control with optional hint and error text, both linked to the control with aria-describedby.
 * The control is a render prop, so it keeps its own props (and accessible name: give it the same aria-label as the
 * visible label, or none).
 */
export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode
  hint?: ReactNode
  error?: string | null
  className?: string
  children: (control: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
  return (
    <div className={className ? `field ${className}` : 'field'}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {children({ id, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}) })}
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Catches a render error or a failed lazy chunk (a deploy renames chunks under open tabs) so one page can't
 * blank the whole app. Key it by route so moving to another page tries again.
 */
export class RouteErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page failed to render', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <>
        <h1>Something went wrong</h1>
        <p className="error" role="alert">This page couldn't be shown. Reloading usually fixes it.</p>
        <p>
          <button onClick={() => window.location.reload()}>Reload</button>
        </p>
      </>
    )
  }
}
