// The new look, as a clickable prototype. Made-up cards and people; the price is what today's app gave the same seeded card.
const $ = (n) => '$' + n.toFixed(2)
const PRICE = 106.06
const RUNGS = [{ g: 10, p: 20, worth: 238.32, adds: 47.66 }, { g: 9, p: 45, worth: 95.33, adds: 42.9 }, { g: 8, p: 25, worth: 51.08, adds: 12.77 }, { g: 7, p: 10, worth: 27.29, adds: 2.73 }]
const s = { at: 'offer', shot: 'front' } // at: offer, posted, ship, shipped, arrived, unpaid, done
const app = document.getElementById('app'), dlg = document.getElementById('ask'), glow = document.getElementById('glow')

// Foil and tilt are for the owner's own card. Buyers judge condition from photos, so the market shows them plain.
const card = (k) => `<div class="card"><div class="tilt">${art(k)}<span class="foil"></span><span class="shine"></span></div></div>`
const btn = (label, act, cls = 'btn') => `<button type="button" class="${cls}" data-act="${act}">${label}</button>`
const roll = (n) => { const [d, c] = $(n).split('.'); return [...d].map((x, i) => `<span style="--i:${i}">${x}</span>`).join('') + `<span class="cents" style="--i:${d.length}">.${c}</span>` }
const lines = (svg, x, y) => `<div class="lines">${svg}<svg class="art" viewBox="0 0 630 880" aria-hidden="true">${x.map((v) => `<path d="M${v} 0V880"/>`).join('')}${y.map((v) => `<path d="M0 ${v}H630"/>`).join('')}</svg></div>`

const LEAD = {
  offer: [`${$(PRICE)}, firm`, 'Good until Jan 9', 'See your offer', '#card'],
  posted: [`For sale at ${$(PRICE)}`, 'Waiting for a buyer, until Jan 16', 'See your offer', '#card'],
  ship: ['Ship by Jan 5', 'Your prepaid label is ready', 'See the sale', '#sale'],
  shipped: ['On its way', 'The buyer pays you once it arrives', 'See the sale', '#sale'],
  arrived: ['Arrived on Jan 6', 'The buyer pays you by Jan 13', 'See the sale', '#sale'],
  unpaid: ["We're following it up", "You told us you haven't been paid", 'See the sale', '#sale'],
  done: [`You got paid ${$(PRICE)}`, 'Nothing more to do', 'See the sale', '#sale'],
}
const REST = [['bird', '', 'Get your offer', 'you'], ['hare', '', 'Back photo needed', 'you'], ['wyrm', '$64.20', 'For sale until Jan 14', ''], ['moth', '', "We're checking it", ''], ['tort', '$38.75', 'Paid on Dec 28', 'done']]
const MOVES = {
  ship: ['Your move', 'Ship it by Jan 5', "Sleeve, then toploader, in a bubble mailer. Use only this label: it's the insured one.", btn('Print your prepaid label', 'none') + btn("I've shipped it", 'ask-shipped', 'btn quiet'), 2],
  shipped: ["Buyer's move", 'On its way', `The buyer records it when it arrives. They then have 7 days to pay you ${$(PRICE)} directly, by Venmo.`, btn('Prototype: the card arrives', 'arrived', 'sim'), 3],
  arrived: ["Buyer's move", 'You get paid by Jan 13', `It arrived on Jan 6. The buyer pays you ${$(PRICE)} directly, by Venmo.`, btn('I got paid', 'ask-done') + btn("I haven't been paid", 'ask-unpaid', 'btn quiet'), 4],
  unpaid: ['Our move', "We're following it up", "You told us you haven't been paid. Zach will be in touch. Rawmark doesn't handle the money.", btn('I got paid', 'ask-done'), 4],
  done: ['Closed', `You got paid ${$(PRICE)}`, 'You confirmed it on Jan 7. Nothing more to do.', '<a class="btn" href="#home">Back to your cards</a>', 5],
}
const ASKS = {
  'ask-posted': [`Post it for ${$(PRICE)}?`, `It isn't sold until a buyer accepts. If one does, you're committing to ship them the card, as shown in your photos. They pay you directly, by Venmo, within 7 days of it arriving.`, `Confirm: post for ${$(PRICE)}`, 'posted'],
  'ask-shipped': ['Has the carrier got it?', "We take the label away once you say so, since it's used.", "Confirm: it's shipped", 'shipped'],
  'ask-done': [`Did you get ${$(PRICE)}?`, 'This closes the deal, and the buyer sees it.', 'Confirm: I got paid', 'done'],
  'ask-unpaid': ["Haven't been paid?", "They have until Jan 13 to pay. Tell us now anyway? We'll follow it up with them.", "Confirm: I haven't been paid", 'unpaid'],
  'ask-buy': ['Buy this card?', "You'd see postage and insurance here, then confirm at the one firm price. The prototype stops here.", 'Close', ''],
}
const SHOT = { front: ['Front', '1 of 2', "Lay it flat on a plain surface, and don't use the flash", 'Take photo'], blurry: ['Front', '1 of 2', 'Out of focus. Hold steady and tap to focus on the card.', 'Retake'], back: ['Back', '2 of 2', 'Front passed. Now turn it over.', 'Take photo'], done: ['Both photos passed', '', 'We email you when your offer is ready.', ''] }

const PAGES = {
  home: () => {
    const [big, small, cta, to] = LEAD[s.at]
    return `<section class="lead">${card('lynx')}<div class="say"><h1 tabindex="-1">Emberlynx</h1><p class="big">${big}</p><p class="soft">${small}</p><a class="btn" href="${to}">${cta}</a></div></section>
    <section class="shelf"><h2>Your other cards</h2><div class="grid">${REST.map(([k, p, t, c]) => `<div class="item">${art(k)}<b>${CARDS[k].name}<em style="font-style:normal">${p}</em></b><span class="${c}">${t}</span></div>`).join('')}</div></section>`
  },
  card: () => `<section class="detail"><div class="stage">${card('lynx')}</div><div class="info">
    <div class="name"><h1 tabindex="-1">Emberlynx</h1><p class="soft">Ashen Coast 084/132, holo</p><p class="price" aria-label="Firm offer ${$(PRICE)}">${roll(PRICE)}</p><p class="big">Final. No re-grade on arrival.</p><p class="soft">Firm offer, good until Jan 9</p></div>
    <div class="dock">${s.at === 'offer' ? btn(`Sell for ${$(PRICE)}`, 'ask-posted') : s.at === 'posted' ? btn('Prototype: a buyer accepts', 'ship', 'btn') : '<a class="btn" href="#sale">See the sale</a>'}</div>
    ${s.at === 'posted' ? '<p class="pane" role="status">Posted. Waiting for a buyer, until Jan 16. We email you if one takes it.</p>' : ''}
    <section class="pane"><h2>Likely PSA 8–10</h2><p class="soft">Most likely a 9. Corners are holding it back.</p>
      <ul class="odds" aria-label="Chance of each grade">${[...RUNGS].reverse().map((r, i) => `<li class="${r.g === 9 ? 'top1' : ''}" style="--p:${r.p};--i:${i}">${r.p}%<i></i><small>PSA ${r.g}</small></li>`).join('')}</ul></section>
    <section class="pane"><h2>Centering allows up to a 10</h2><p class="soft">Measured from your photos.</p>
      <div class="sides"><figure>${lines(art('lynx'), [36, 598], [35, 847])}<figcaption><b>Front</b>53/47 left-right<br>51/49 top-bottom</figcaption></figure><figure>${lines(back(), [33, 595], [36, 848])}<figcaption><b>Back</b>49/51 left-right<br>53/47 top-bottom</figcaption></figure></div></section>
    <section class="pane"><h2>Why ${$(PRICE)}</h2><p class="soft">The chance of each grade, times what a buyer would pay at it.</p>
      <div class="mix" aria-hidden="true">${RUNGS.map((r, i) => `<i style="flex-grow:${r.adds};opacity:${[1, .72, .46, .26][i]}"></i>`).join('')}</div>
      <ul class="sum">${RUNGS.map((r) => `<li><b>PSA ${r.g}</b><span class="soft">${r.p}% of ${$(r.worth)}</span><b>${$(r.adds)}</b></li>`).join('')}<li><b>Offer</b><span></span><b>${$(PRICE)}</b></li></ul>
      <p class="soft small">Less sure, because the photos leave its condition less certain and there are only a few recent sales. These are what the price is made of, not a grade we're predicting.</p></section>
    <section class="pane"><h2>How you get paid</h2><ol class="steps"><li><span class="num">1</span><span><b>A buyer accepts</b><span class="soft">We send you a prepaid, insured label.</span></span></li><li><span class="num">2</span><span><b>You ship it</b><span class="soft">Within 3 days, in a sleeve and toploader.</span></span></li><li><span class="num">3</span><span><b>They pay you directly, not us</b><span class="soft">By Venmo, within 7 days of it arriving as shown.</span></span></li></ol></section></div></section>`,
  sale: () => {
    const [who, title, text, acts, n] = MOVES[s.at] ?? MOVES.ship
    return `<section class="detail sale"><div class="stage">${card('lynx')}</div><div class="info">
    <div class="move" aria-live="polite"><p class="who ${who === 'Your move' ? '' : 'wait'}">${who}</p><h1 tabindex="-1">${title}</h1><p class="soft">${text}</p></div><div class="acts">${acts}</div>
    <section class="pane"><ol class="rail" aria-label="Where this sale is">${['Accepted', 'Label', 'Shipped', 'Arrived', 'Paid'].map((t, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? 'aria-current="step"' : ''}>${t}</li>`).join('')}</ol></section>
    <section class="pane"><dl class="facts"><div><dt>Sold for</dt><dd>${$(PRICE)}</dd></div><div><dt>Insured for</dt><dd>${$(PRICE)}</dd></div><div><dt>Tracking</dt><dd>9400 0718</dd></div><div><dt>Paid to</dt><dd>@sam-example</dd></div></dl></section></div></section>`
  },
  add: () => {
    const [t, n, hint, cta] = SHOT[s.shot]
    return `<section class="cam ${s.shot}"><header><h1 tabindex="-1">${t}</h1><span>${n}</span></header><div class="hold">${s.shot === 'back' ? back() : art('lynx')}<div class="ring" aria-hidden="true"></div></div><footer><p role="status">${hint}</p>${s.shot === 'done' ? '<a class="btn glass" href="#card">See the offer</a>' : btn(cta, 'snap', 'btn glass')}</footer></section>`
  },
  market: () => `<section class="market"><h1 tabindex="-1">Cards for sale</h1><p class="soft">What an approved buyer sees. Each raw card has one firm price, based on the grade it's likely to be.</p><div class="offers">${[['wyrm', 64.2, 9, 52], ['moth', 212.4, 9, 48], ['bird', 51.35, 8, 44], ['hare', 88.1, 10, 41]].map(([k, p, g, c]) => `<article class="pane offer">${art(k)}<div><h2>${CARDS[k].name}</h2><p class="soft small" style="margin:0">${CARDS[k].set} ${CARDS[k].no}</p><p class="amt">${$(p)}</p><p class="small">Most likely PSA ${g} (${c}%)</p>${btn('Buy', 'ask-buy')}</div></article>`).join('')}</div></section>`,
}
const LIGHT = { home: 'lynx', card: 'lynx', sale: 'lynx', add: 'hare', market: 'wyrm' }

const page = () => Object.keys(PAGES).find((p) => p === location.hash.slice(1)) ?? 'home'
let shown = null
function paint() {
  const p = page(), moved = shown !== p
  if (p === 'sale' && !MOVES[s.at]) s.at = 'ship'
  if (p === 'add' && moved) s.shot = 'front'
  app.innerHTML = PAGES[p]()
  if (!shown || LIGHT[p] !== LIGHT[shown]) glow.innerHTML = art(LIGHT[p])
  document.querySelectorAll('.top nav a').forEach((a) => (a.hash === '#' + (p === 'card' ? 'home' : p) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')))
  if (moved && shown) { scrollTo(0, 0); app.querySelector('h1')?.focus({ preventScroll: true }) }
  shown = p
}
const calm = matchMedia('(prefers-reduced-motion: reduce)')
/** The card keeps its place in the eye: it glides from one screen's spot to the next's, where the browser can. */
const show = () => (document.startViewTransition && !calm.matches ? document.startViewTransition(paint) : paint())
addEventListener('hashchange', show)

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act
  if (!act || act === 'none') return
  const ask = Object.keys(ASKS).find((k) => k === act)
  if (ask) {
    const [t, text, yes, to] = ASKS[ask]
    dlg.innerHTML = `<h2 id="ask-t">${t}</h2><p class="soft">${text}</p><div class="acts">${btn(yes, to || 'close')}${to ? btn('Cancel', 'close', 'btn quiet') : ''}</div>`
    dlg.showModal()
    return
  }
  dlg.close()
  if (act === 'snap') s.shot = { front: 'blurry', blurry: 'back', back: 'done' }[s.shot]
  const to = ['posted', 'ship', 'shipped', 'arrived', 'unpaid', 'done'].find((k) => k === act)
  if (to) s.at = to
  if (to === 'ship') location.hash = 'sale'
  else if (act !== 'close') { show(); app.querySelector('h1')?.focus({ preventScroll: true }) }
})
dlg.addEventListener('click', (e) => e.target === dlg && dlg.close())

// Tilt and foil follow the finger or the mouse.
document.addEventListener('pointermove', (e) => {
  const c = e.target.closest?.('.card')
  document.querySelectorAll('.card.live').forEach((x) => x !== c && rest(x))
  if (!c || calm.matches) return
  const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
  c.classList.add('live')
  for (const [k, v] of [['--x', x * 100 + '%'], ['--y', y * 100 + '%'], ['--ry', (x - .5) * 24 + 'deg'], ['--rx', (.5 - y) * 20 + 'deg']]) c.style.setProperty(k, v)
})
const rest = (c) => { c.classList.remove('live'); c.removeAttribute('style') }
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, (e) => e.pointerType !== 'mouse' && document.querySelectorAll('.card.live').forEach(rest))

document.getElementById('theme').addEventListener('click', () => {
  const root = document.documentElement, dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  root.dataset.theme = dark ? 'light' : 'dark'
})
paint()
