import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, inBackground } from './api'
import { message } from './format'

/** Photo links last 15 minutes (the backend's downloadUrlTtl): well inside that, with a minute between checks. */
const STALE_MS = 10 * 60_000
/** A request this old is taken for dead, e.g. one the phone dropped with its old network, and polling goes past it. */
const STUCK_MS = 30_000

/**
 * Runs an async loader on mount and whenever its dependencies change; reload() runs it again. A load that fails with
 * nothing to show gives an {@code error}. A reload that fails keeps the data, so the page and anything typed into it stay,
 * and gives a {@code refreshError} instead, until a reload works.
 *
 * {@code reload} replaces a load still on its way: call it after a change, whose answer an older load can't have.
 * {@code poll} leaves it alone: call it on a timer, or answers slower than the timer would never show. It never goes to
 * the login page either ({@link inBackground}).
 * {@code recheck} drops what's shown and loads it again: for when a change may have gone through, so the old data may be wrong.
 * {@code put} takes the new data from a change's own answer, with nothing left to load.
 *
 * @param keepFresh also loads again once the data is {@link STALE_MS} old and the page is on screen, as when someone comes
 *   back to the app. For what moves on by itself (a sale), and for photos, whose links stop working after 15 minutes
 */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[], { keepFresh = false } = {}) {
  const [{ data, failure }, setState] = useState<{ data: T | null; failure: string | null }>({ data: null, failure: null })
  const [version, setVersion] = useState(0)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps)

  // New deps mean a different thing is loading: drop the old one's data and error so they're never shown for it.
  const [loaded, setLoaded] = useState(() => load)
  if (loaded !== load) {
    setLoaded(() => load)
    setState({ data: null, failure: null })
  }

  // When the load on its way began, and when the last one that worked did; null for none.
  const pendingSince = useRef<number | null>(null)
  const freshAt = useRef<number | null>(null)
  const cancel = useRef(() => {})
  const byItself = useRef(false)
  // Nothing it loads by itself can work until someone logs in again, which takes a load they ask for.
  const loggedOut = useRef(false)

  useEffect(() => {
    let cancelled = false
    cancel.current = () => {
      cancelled = true
    }
    const started = Date.now()
    pendingSince.current = started
    const run = byItself.current ? inBackground(load) : load()
    byItself.current = false
    run
      .then((value) => {
        if (cancelled) return
        pendingSince.current = null
        freshAt.current = started
        loggedOut.current = false
        setState({ data: value, failure: null })
      })
      .catch((e: unknown) => {
        if (cancelled) return
        pendingSince.current = null
        loggedOut.current = e instanceof ApiError && e.status === 401
        setState((s) => ({ ...s, failure: message(e) }))
      })
    return () => {
      cancelled = true
    }
  }, [load, version])

  const reload = useCallback(() => {
    // With data on the page the message stays until a reload works, or it would flicker on every poll.
    setState((s) => (s.data === null && s.failure !== null ? { ...s, failure: null } : s))
    setVersion((v) => v + 1)
  }, [])

  const poll = useCallback(() => {
    if (loggedOut.current) return
    if (pendingSince.current !== null && Date.now() - pendingSince.current < STUCK_MS) return
    byItself.current = true
    reload()
  }, [reload])

  const recheck = useCallback(() => {
    setState({ data: null, failure: null })
    setVersion((v) => v + 1)
  }, [])

  const put = useCallback((value: T) => {
    cancel.current()
    pendingSince.current = null
    freshAt.current = Date.now()
    setState({ data: value, failure: null })
  }, [])

  useEffect(() => {
    if (!keepFresh) return
    const check = () => {
      if (document.visibilityState === 'visible' && freshAt.current !== null && Date.now() - freshAt.current >= STALE_MS) poll()
    }
    // Coming back to the app, and a page left open on screen.
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [keepFresh, poll])

  return { data, error: data === null ? failure : null, refreshError: data === null ? null : failure, reload, poll, put, recheck }
}

/**
 * Calls {@code reload} (a load's {@code poll}) while {@code active}, waiting longer each time (from {@code firstMs}, by half again, up to
 * {@code maxMs}), and gives up after {@code giveUpMs}. Returns true once it has given up, so the page can say so.
 */
export function usePollBackoff(active: boolean, reload: () => void, firstMs = 3000, maxMs = 15000, giveUpMs = 10 * 60 * 1000) {
  const [gaveUp, setGaveUp] = useState(false)
  useEffect(() => {
    if (!active) return
    const started = Date.now()
    let delay = firstMs
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      if (Date.now() - started >= giveUpMs) {
        setGaveUp(true)
        return
      }
      reload()
      delay = Math.min(Math.round(delay * 1.5), maxMs)
      timer = setTimeout(tick, delay)
    }
    timer = setTimeout(tick, delay)
    return () => {
      clearTimeout(timer)
      setGaveUp(false)
    }
  }, [active, reload, firstMs, maxMs, giveUpMs])
  return gaveUp
}

/** Calls {@code reload} (a load's {@code poll}) every {@code ms} while {@code active}, e.g. while background work is pending. */
export function usePoll(active: boolean, reload: () => void, ms = 2000) {
  useEffect(() => {
    if (!active) return
    const timer = setInterval(reload, ms)
    return () => clearInterval(timer)
  }, [active, reload, ms])
}
