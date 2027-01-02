import { Link, matchPath, useLocation } from 'react-router'
import { useApi, type BuyingState, type Me } from './api'
import { useLoad } from './useLoad'

/** Pages that are a place of their own. The rest (a card, its photos, the terms) are a task with a way back. */
const PLACES = ['/', '/account', '/admin', '/orgs/:orgId', '/orgs/:orgId/market', '/orgs/:orgId/deals']

/**
 * The app's main places: a floating bar at the foot of a phone, in the header on a wide screen. Each shows only to those
 * it's open to; the server decides that, so a tab is a convenience and never a gate.
 */
export function Tabs() {
  const { pathname } = useLocation()
  const place = PLACES.some((path) => matchPath(path, pathname))
  return place ? <TabBar pathname={pathname} /> : null
}

function TabBar({ pathname }: { pathname: string }) {
  const api = useApi()
  // Quiet while loading and on failure: the page below says what's wrong.
  const me = useLoad(() => api<Me>('GET', '/api/me'), [api]).data
  const buying = useLoad(() => api<BuyingState>('GET', '/api/me/buying'), [api]).data
  if (!me) return null
  // Through the org's own page, which asks for the buyer terms first and then goes on to the market.
  const market = buying?.status === 'APPROVED' && buying.orgId ? `/orgs/${buying.orgId}` : null
  // Someone who only buys has the market as their home page.
  const buysOnly = me.memberships.length > 0 && me.memberships.every((m) => m.orgType === 'BUYER') && !me.roles.includes('ADMIN')
  const tabs = [
    ...(buysOnly ? [] : [{ to: '/', name: 'Cards', here: pathname === '/' }]),
    ...(market ? [{ to: market, name: 'Market', here: pathname === market || pathname.startsWith(`${market}/`) }] : []),
    ...(me.roles.includes('ADMIN') ? [{ to: '/admin', name: 'Admin', here: pathname === '/admin' }] : []),
    { to: '/account', name: 'Account', here: pathname === '/account' },
  ]
  return (
    <nav className="tabbar" aria-label="Main">
      {tabs.map((tab) => (
        <Link key={tab.name} to={tab.to} aria-current={tab.here ? 'page' : undefined}>
          {tab.name}
        </Link>
      ))}
    </nav>
  )
}
