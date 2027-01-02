import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, apiPath, newPageLoad, SERVER_DOWN, SIGN_IN_FAILED, UNREACHABLE, UPLOAD_FAILED, uploadToStorage, useApi } from './api'
import { auth0, respond } from './test/auth0'

function api() {
  return renderHook(() => useApi()).result.current
}

describe('useApi', () => {
  it('sends the access token and JSON body', async () => {
    const fetch = vi.fn(async () => respond(200, { ok: true }))
    vi.stubGlobal('fetch', fetch)

    await expect(api()('POST', '/api/things', { a: 1 })).resolves.toEqual({ ok: true })

    expect(fetch).toHaveBeenCalledWith('/api/things', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: '{"a":1}',
    })
  })

  it('words a refusal with no body for people', async () => {
    vi.stubGlobal('fetch', async () => respond(403))
    await expect(api()('GET', '/api/admin/orgs')).rejects.toMatchObject({ status: 403, message: "You don't have access to this page." })
  })

  it('words an answer from a server that is down or restarting for people', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }))
    await expect(api()('GET', '/api/me')).rejects.toMatchObject({ status: 502, message: SERVER_DOWN })
  })

  it('says the connection is the problem when the login cannot be renewed over it', async () => {
    for (const e of [new TypeError('Failed to fetch'), new Error("Timeout when executing 'fetch'")]) {
      auth0.getAccessTokenSilently.mockRejectedValueOnce(e)
      await expect(api()('GET', '/api/me')).rejects.toThrow(UNREACHABLE)
    }
    expect(auth0.loginWithRedirect).not.toHaveBeenCalled()
  })

  it('turns a problem-detail body into an ApiError', async () => {
    vi.stubGlobal('fetch', async () => respond(409, { title: 'Conflict', detail: 'Already identified' }))

    const error = await api()('GET', '/api/things').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, message: 'Already identified', code: undefined })
  })

  it("keeps the problem detail's code, to branch on instead of the words", async () => {
    vi.stubGlobal('fetch', async () => respond(409, { detail: 'Add the address cards should ship to first.', code: 'NO_BUYER_ADDRESS' }))

    const error = await api()('POST', '/api/things').catch((e: unknown) => e)

    expect(error).toMatchObject({ status: 409, code: 'NO_BUYER_ADDRESS' })
  })

  it('returns undefined for an empty 2xx body', async () => {
    vi.stubGlobal('fetch', async () => respond(201))
    await expect(api()('POST', '/api/things')).resolves.toBeUndefined()
  })

  it('sends the user back to login on a 401, returning to this page', async () => {
    window.history.pushState({}, '', '/orgs/o1?tab=cards')
    vi.stubGlobal('fetch', async () => respond(401))

    await expect(api()('GET', '/api/me')).rejects.toMatchObject({ status: 401 })

    expect(auth0.loginWithRedirect).toHaveBeenCalledWith({ appState: { returnTo: '/orgs/o1?tab=cards' } })
  })

  it('does not loop through login when the API keeps rejecting the new token', async () => {
    vi.stubGlobal('fetch', async () => respond(401))

    await expect(api()('GET', '/api/me')).rejects.toMatchObject({ status: 401 })
    newPageLoad() // logged in again, and back
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(api()('GET', '/api/me')).rejects.toThrow(SIGN_IN_FAILED)
    // The cause is for us, in the console: a member can't change the server's settings.
    expect(SIGN_IN_FAILED).not.toMatch(/issuer|settings/)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('issuer and audience'))
    log.mockRestore()

    expect(auth0.loginWithRedirect).toHaveBeenCalledTimes(1)
  })

  it('goes to login once when everything a page loads finds the session ended', async () => {
    vi.stubGlobal('fetch', async () => respond(401))
    const call = api()
    const results = await Promise.allSettled([call('GET', '/api/me'), call('GET', '/api/a'), call('GET', '/api/b')])
    for (const r of results) expect(r).toMatchObject({ status: 'rejected', reason: { message: 'Your session has ended. Redirecting to log in…' } })
    expect(auth0.loginWithRedirect).toHaveBeenCalledTimes(1)
  })

  it('goes to login again after coming back from the login page, or when the redirect failed', async () => {
    vi.stubGlobal('fetch', async () => respond(401))
    auth0.loginWithRedirect.mockRejectedValueOnce(new Error('blocked'))
    await expect(api()('GET', '/api/me')).rejects.toThrow('blocked')
    await expect(api()('GET', '/api/me')).rejects.toThrow('Redirecting')
    expect(auth0.loginWithRedirect).toHaveBeenCalledTimes(2)

    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await expect(api()('GET', '/api/me')).rejects.toThrow('Redirecting')
    expect(auth0.loginWithRedirect).toHaveBeenCalledTimes(3)
  })

  it('goes to login again when the way there was stopped', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', async () => respond(401))
    await expect(api()('GET', '/api/me')).rejects.toThrow('Redirecting')
    vi.advanceTimersByTime(15_000)
    await expect(api()('GET', '/api/me')).rejects.toThrow('Redirecting')
    expect(auth0.loginWithRedirect).toHaveBeenCalledTimes(2)
  })

  it('gives an unexpected server error a number and somewhere to write, not "wait a minute"', async () => {
    vi.stubGlobal('fetch', async () => respond(500, { status: 500, path: '/api/me' }))
    await expect(api()('GET', '/api/me')).rejects.toThrow(/^That didn't work \(error 500\)\. .* write to .*@/)
  })

  it('sends the user back to login when the refresh token is gone', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    auth0.getAccessTokenSilently.mockRejectedValue(Object.assign(new Error('Missing Refresh Token'), { error: 'missing_refresh_token' }))

    await expect(api()('GET', '/api/me')).rejects.toBeInstanceOf(ApiError)

    expect(auth0.loginWithRedirect).toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('passes other token errors through without a login redirect', async () => {
    auth0.getAccessTokenSilently.mockRejectedValue(new Error('network down'))
    await expect(api()('GET', '/api/me')).rejects.toThrow('network down')
    expect(auth0.loginWithRedirect).not.toHaveBeenCalled()
  })
})

describe('apiPath', () => {
  it('encodes every interpolated segment', () => {
    expect(apiPath`/api/invites/${'a/../b?c'}/accept`).toBe('/api/invites/a%2F..%2Fb%3Fc/accept')
  })
})

describe('network failures', () => {
  const offline = async () => {
    throw new TypeError('Failed to fetch')
  }

  it('says the app could not be reached instead of "Failed to fetch"', async () => {
    vi.stubGlobal('fetch', offline)
    await expect(api()('GET', '/api/things')).rejects.toThrow(UNREACHABLE)
  })

  it('says the photo did not upload, and asks to try again', async () => {
    vi.stubGlobal('fetch', offline)
    const slot = { photoId: 'p1', url: 'http://storage/x', method: 'PUT', headers: {}, expiresAt: '' }
    await expect(uploadToStorage(slot, new Blob(['x']))).rejects.toThrow(UPLOAD_FAILED)

    vi.stubGlobal('fetch', async () => respond(403))
    await expect(uploadToStorage(slot, new Blob(['x']))).rejects.toThrow("The photo didn't upload (storage answered 403). Please try again.")
  })
})
