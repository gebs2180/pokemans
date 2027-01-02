import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SESSION_ENDED, useApi } from './api'
import { auth0, respond } from './test/auth0'
import { useLoad, usePoll, usePollBackoff } from './useLoad'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

describe('useLoad', () => {
  it("doesn't let a slow response for old deps overwrite the newer one", async () => {
    const pending = { a: deferred<string>(), b: deferred<string>() }
    const { result, rerender } = renderHook(({ id }: { id: 'a' | 'b' }) => useLoad(() => pending[id].promise, [id]), {
      initialProps: { id: 'a' },
    })

    rerender({ id: 'b' })
    await act(async () => pending.b.resolve('card b'))
    await act(async () => pending.a.resolve('card a'))

    expect(result.current.data).toBe('card b')
  })

  it('drops the previous data as soon as the deps change', async () => {
    const next = deferred<string>()
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useLoad(() => (id === 'a' ? Promise.resolve('card a') : next.promise), [id]),
      { initialProps: { id: 'a' } },
    )
    await waitFor(() => expect(result.current.data).toBe('card a'))

    rerender({ id: 'b' })
    expect(result.current.data).toBeNull()

    await act(async () => next.resolve('card b'))
    expect(result.current.data).toBe('card b')
  })

  it('clears the error when a reload starts', async () => {
    let fail = true
    const { result } = renderHook(() => useLoad(() => (fail ? Promise.reject(new Error('boom')) : Promise.resolve('ok')), []))
    await waitFor(() => expect(result.current.error).toBe('boom'))

    fail = false
    act(() => result.current.reload())
    expect(result.current.error).toBeNull()
    await waitFor(() => expect(result.current.data).toBe('ok'))
  })

  it('keeps the data when a reload fails, and says so until one works', async () => {
    let answer = () => Promise.resolve('first')
    const { result } = renderHook(() => useLoad(() => answer(), []))
    await waitFor(() => expect(result.current.data).toBe('first'))

    answer = () => Promise.reject(new Error('boom'))
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.refreshError).toBe('boom'))
    expect(result.current.data).toBe('first')
    expect(result.current.error).toBeNull()

    // Still there while the next try runs, so it doesn't flicker on every poll.
    const next = deferred<string>()
    answer = () => next.promise
    act(() => result.current.reload())
    expect(result.current.refreshError).toBe('boom')
    await act(async () => next.resolve('second'))
    expect(result.current).toMatchObject({ data: 'second', error: null, refreshError: null })
  })

  it('drops the old data and the failed refresh when the deps change', async () => {
    let fail = false
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useLoad(() => (fail ? Promise.reject(new Error('boom')) : Promise.resolve(id)), [id]),
      { initialProps: { id: 'a' } },
    )
    await waitFor(() => expect(result.current.data).toBe('a'))
    fail = true
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.refreshError).toBe('boom'))

    rerender({ id: 'b' })
    expect(result.current).toMatchObject({ data: null, error: null, refreshError: null })
    // Nothing to show for the new deps: that's the full-page error.
    await waitFor(() => expect(result.current).toMatchObject({ data: null, error: 'boom', refreshError: null }))
  })
})

describe('polling and staying fresh', () => {
  const on = (state: DocumentVisibilityState) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)

  it('shows an answer that takes longer than the poll', async () => {
    vi.useFakeTimers()
    const answers: ReturnType<typeof deferred<string>>[] = []
    const loader = vi.fn(() => {
      answers.push(deferred<string>())
      return answers[answers.length - 1].promise
    })
    const { result, unmount } = renderHook(() => {
      const load = useLoad(loader, [])
      usePoll(load.data !== 'done', load.poll, 2000)
      return load
    })
    await act(async () => vi.advanceTimersByTime(7000)) // three ticks, one request
    expect(loader).toHaveBeenCalledTimes(1)
    await act(async () => answers[0].resolve('reading'))
    expect(result.current.data).toBe('reading')

    await act(async () => vi.advanceTimersByTime(2000))
    expect(loader).toHaveBeenCalledTimes(2)
    await act(async () => answers[1].resolve('done'))
    expect(result.current.data).toBe('done')
    unmount()
  })

  it('polls past a request that never answers', async () => {
    vi.useFakeTimers()
    const loader = vi.fn(() => (loader.mock.calls.length === 1 ? new Promise<string>(() => {}) : Promise.resolve('ok')))
    const { result } = renderHook(() => useLoad(loader, []))
    act(() => result.current.poll())
    expect(loader).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTime(30_000))
    await act(async () => result.current.poll())
    expect(result.current.data).toBe('ok')
  })

  it("lets a reload replace a slow poll, whose answer is from before the change", async () => {
    const before = deferred<string>()
    const answers = [Promise.resolve('first'), before.promise, Promise.resolve('after')]
    const { result } = renderHook(() => useLoad(() => answers.shift()!, []))
    await waitFor(() => expect(result.current.data).toBe('first'))
    act(() => result.current.poll())
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.data).toBe('after'))
    await act(async () => before.resolve('before'))
    expect(result.current.data).toBe('after')
  })

  it('shows data put there by a change, over a load still on its way', async () => {
    const slow = deferred<string>()
    const answers = [Promise.resolve('old'), slow.promise]
    const { result } = renderHook(() => useLoad(() => answers.shift()!, []))
    await waitFor(() => expect(result.current.data).toBe('old'))
    act(() => result.current.reload())
    act(() => result.current.put('saved'))
    await act(async () => slow.resolve('old'))
    expect(result.current.data).toBe('saved')
  })

  it("never sends someone to the login page for a refresh they didn't ask for", async () => {
    let answer = () => respond(200, 'data')
    vi.stubGlobal('fetch', async () => answer())
    const { result } = renderHook(() => {
      const api = useApi()
      return useLoad(() => api<string>('GET', '/api/things'), [api])
    })
    await waitFor(() => expect(result.current.data).toBe('data'))

    answer = () => respond(401)
    act(() => result.current.poll())
    await waitFor(() => expect(result.current.refreshError).toBe(SESSION_ENDED))
    expect(result.current.data).toBe('data')
    expect(auth0.loginWithRedirect).not.toHaveBeenCalled()

    // And it stops asking: nothing will work until someone logs in.
    const ask = vi.fn(answer)
    answer = ask
    await act(async () => result.current.poll())
    expect(ask).not.toHaveBeenCalled()

    // Asked for: now it goes.
    act(() => result.current.reload())
    await waitFor(() => expect(auth0.loginWithRedirect).toHaveBeenCalledTimes(1))
  })

  it('loads again when someone comes back after ten minutes, and while the page stays open', async () => {
    vi.useFakeTimers()
    const loader = vi.fn(() => Promise.resolve('ok'))
    const visibility = on('visible')
    const { unmount } = renderHook(() => useLoad(loader, [], { keepFresh: true }))
    await act(async () => {})

    visibility.mockReturnValue('hidden')
    await act(async () => vi.advanceTimersByTime(20 * 60_000))
    expect(loader).toHaveBeenCalledTimes(1)
    visibility.mockReturnValue('visible')
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(loader).toHaveBeenCalledTimes(2)
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(loader).toHaveBeenCalledTimes(2)

    await act(async () => vi.advanceTimersByTime(11 * 60_000))
    expect(loader).toHaveBeenCalledTimes(3)
    unmount()
    await act(async () => vi.advanceTimersByTime(20 * 60_000))
    expect(loader).toHaveBeenCalledTimes(3)
    visibility.mockRestore()
  })

  it("doesn't load again by itself unless asked to", async () => {
    vi.useFakeTimers()
    const loader = vi.fn(() => Promise.resolve('ok'))
    renderHook(() => useLoad(loader, []))
    await act(async () => vi.advanceTimersByTime(20 * 60_000))
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(loader).toHaveBeenCalledTimes(1)
  })
})

describe('usePollBackoff', () => {
  it('waits longer each time, stops when inactive, and gives up after the limit', () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const { result, rerender, unmount } = renderHook(({ active }) => usePollBackoff(active, reload, 1000, 4000, 20000), {
      initialProps: { active: true },
    })
    vi.advanceTimersByTime(1000) // first at 1s
    expect(reload).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1500) // then 1.5s later
    expect(reload).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(2250) // then 2.25s
    expect(reload).toHaveBeenCalledTimes(3)
    expect(result.current).toBe(false)
    act(() => {
      vi.advanceTimersByTime(60000)
    })
    expect(result.current).toBe(true)
    const calls = reload.mock.calls.length
    vi.advanceTimersByTime(60000)
    expect(reload).toHaveBeenCalledTimes(calls)
    rerender({ active: false })
    vi.advanceTimersByTime(60000)
    expect(reload).toHaveBeenCalledTimes(calls)
    unmount()
    vi.useRealTimers()
  })
})

describe('usePoll', () => {
  it('reloads every interval while active, and stops when it is not', () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const { rerender, unmount } = renderHook(({ active }) => usePoll(active, reload, 2000), { initialProps: { active: true } })

    vi.advanceTimersByTime(6000)
    expect(reload).toHaveBeenCalledTimes(3)
    rerender({ active: false })
    vi.advanceTimersByTime(6000)
    expect(reload).toHaveBeenCalledTimes(3)
    unmount()
    vi.useRealTimers()
  })
})
