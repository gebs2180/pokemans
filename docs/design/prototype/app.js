// Clickable prototypes of three design directions, over one shared state machine. Made-up data; nothing is sent anywhere.
// Numbers are those today's app gave the same seeded card, so the screenshots and the prototypes agree to the cent.
const $ = (n) => '$' + n.toFixed(2)
const PRICE = 106.06
const RUNGS = [
  { g: 10, p: 20, worth: 238.32, adds: 47.66, sold: 510 },
  { g: 9, p: 45, worth: 95.33, adds: 42.9, sold: 205 },
  { g: 8, p: 25, worth: 51.08, adds: 12.77, sold: 125 },
  { g: 7, p: 10, worth: 27.29, adds: 2.73, sold: 82 },
]
const SURE = 'Less sure, because the photos leave its condition less certain and there are only a few recent sales.'
const SALES = 'at least 3 sales, 90 days'
const SCREENS = [['home', 'Home'], ['photos', 'Photos'], ['seen', 'Grade'], ['offer', 'Offer'], ['why', 'Price'], ['deal', 'Sale']]
const fresh = () => ({ screen: 'home', shot: 'front', ask: null, posted: false, step: 'ship', grade: 9, side: 'front', card: 0, filter: 'all', open: false })
const state = { showcase: fresh(), binder: fresh(), ticket: fresh() }

const I = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7"/></svg>',
  cross: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  cards: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="10" height="14" rx="2"/><path d="M17 7l3 1-3 12-6-1.500"/></svg>',
  deals: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l9-4 9 4v8l-9 4-9-4zM3 8l9 4 9-4M12 12v8"/></svg>',
  me: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/></svg>',
}
const btn = (label, act, v = '', cls = '', extra = '') => `<button type="button" data-act="${act}" data-v="${v}" class="${cls}" ${extra}>${label}</button>`
const sim = (label, act, v) => btn(`<i>Prototype only</i> ${label}`, act, v, 'sim')

/** The cards, each with where it stands. The first follows the deal screen. */
function cards(s) {
  const lynx = s.step === 'done' ? ['Paid', 'You got paid', 'done'] : s.step !== 'ship' ? ['Shipped', 'The buyer pays you once it arrives', 'wait'] : s.posted ? ['Ship by Jan 5', 'Your prepaid label is ready', 'you'] : ['Offer ready', 'Good until Jan 9', 'you']
  return [
    { k: 'lynx', price: PRICE, chip: lynx[0], say: lynx[1], tone: lynx[2], go: s.posted ? 'deal' : 'offer', cta: s.posted ? 'See the sale' : 'See your offer' },
    { k: 'bird', price: null, chip: 'Get your offer', say: "We've reviewed it, so it's ready to price", tone: 'you', go: 'offer', cta: 'Get your offer' },
    { k: 'wyrm', price: 64.2, chip: 'For sale', say: 'Waiting for a buyer, until Jan 14', tone: 'wait', go: 'offer', cta: 'See your offer' },
    { k: 'moth', price: null, chip: 'Checking', say: "We'll email you when its offer is ready", tone: 'wait', go: 'home', cta: '' },
    { k: 'hare', price: null, chip: 'Back photo needed', say: 'The front passed; now the back', tone: 'you', go: 'photos', cta: 'Take the back photo' },
    { k: 'tort', price: 38.75, chip: 'Paid', say: 'You got paid on Dec 28', tone: 'done', go: 'deal', cta: '' },
  ]
}

/** What the deal screen says at each step: same words as today's app where it has them. */
const STEPS = [['Buyer accepted', 'Jan 2'], ['Label ready', 'Jan 2'], ['Shipped', 'Jan 3'], ['Arrived', 'Jan 6'], ['Buyer paid you', 'Jan 7']]
const NEXT = ['', '', 'Ship it by Jan 5', 'Arrives', 'Buyer pays you within 7 days']
const DONE = { ship: 2, shipped: 3, arrived: 4, unpaid: 4, done: 5 }
function deal(s) {
  const pay = `directly, by Venmo (@sam-example)`
  return {
    ship: { who: 'Your move', title: 'Ship it by Jan 5', text: 'Sleeve, then toploader, in a bubble mailer. Use only this label: it\'s the insured one.', acts: btn('Print your prepaid label', 'noop', '', 'main') + btn("I've shipped it", 'ask', 'shipped', 'second') },
    shipped: { who: "Buyer's move", title: 'On its way', text: `The buyer records it when it arrives. They then have 7 days to pay you ${$(PRICE)} ${pay}.`, acts: sim('the card arrives', 'step', 'arrived') },
    arrived: { who: "Buyer's move", title: 'They pay you by Jan 13', text: `It arrived on Jan 6. They pay you ${$(PRICE)} ${pay}.`, acts: btn('I got paid', 'ask', 'paid', 'main') + btn("I haven't been paid", 'ask', 'unpaid', 'second') },
    unpaid: { who: "Our move", title: 'We\'re following it up', text: 'You told us you haven\'t been paid. Zach will be in touch. Rawmark doesn\'t handle the money.', acts: btn('I got paid', 'ask', 'paid', 'main') },
    done: { who: 'Closed', title: `You got paid ${$(PRICE)}`, text: 'You confirmed it on Jan 7. Nothing more to do.', acts: btn('Back to your cards', 'go', 'home', 'main') },
  }[s.step]
}
const ASKS = {
  sell: { title: `Post it for ${$(PRICE)}?`, text: `It isn't sold until a buyer accepts. If a buyer accepts, you're committing to ship them the card, as shown in your photos, for ${$(PRICE)}. They pay you directly, by Venmo, within 7 days of it arriving.`, yes: `Confirm: post for ${$(PRICE)}` },
  shipped: { title: 'Has the carrier got it?', text: "We take the label away once you say so, since it's used.", yes: "Confirm: it's shipped" },
  paid: { title: `Did you get ${$(PRICE)}?`, text: 'This closes the deal, and the buyer sees it.', yes: 'Confirm: I got paid' },
  unpaid: { title: "Haven't been paid?", text: "They have until Jan 13 to pay. Tell us now anyway? We'll follow it up with them.", yes: "Confirm: I haven't been paid" },
}
const ask = (s) => s.ask ? `<div class="scrim" data-act="ask" data-v=""></div><div class="ask" role="dialog" aria-modal="true" aria-labelledby="ask-t"><h3 id="ask-t" tabindex="-1">${ASKS[s.ask].title}</h3><p>${ASKS[s.ask].text}</p>${btn(ASKS[s.ask].yes, 'yes', s.ask, 'main')}${btn('Cancel', 'ask', '', 'second')}</div>` : ''
const SHOTS = {
  front: { n: 1, title: 'Front', hint: 'Lay it flat on a plain surface, and don\'t use the flash', checks: [0, 0, 0] },
  blurry: { n: 1, title: 'Front', hint: 'Out of focus. Hold steady and tap to focus on the card.', checks: [1, -1, 1] },
  back: { n: 2, title: 'Back', hint: 'Front passed. Now turn it over.', checks: [0, 0, 0] },
  done: { n: 2, title: 'Both photos passed', hint: "We'll work out which card it is, then check it. We email you when your offer is ready.", checks: [1, 1, 1] },
}
const CHECKS = ['Whole card in the frame', 'In focus', 'No glare']
const photo = (s, cls = '') => `<div class="table ${cls} ${s.shot}"><div class="lay">${s.shot === 'front' || s.shot === 'blurry' ? art('lynx') : s.shot === 'back' ? back() : art('lynx')}</div></div>`
const snap = (s) => s.shot === 'done' ? btn('See what we saw', 'go', 'seen', 'main') : btn(s.shot === 'blurry' ? 'Retake' : 'Take photo', 'snap', '', 'main shutter')
const posted = (s) => `<p class="ok" role="status">Posted. Waiting for a buyer, until Jan 16. We email you if one takes it.</p>${sim('a buyer accepts', 'go', 'deal')}`
const sell = (s) => s.posted ? posted(s) : btn(`Sell for ${$(PRICE)}`, 'ask', 'sell', 'main')

/** What our photos show, as the app words it: a range and never a provider's grade. The lines are drawn where the borders were measured. */
const SIDES = {
  front: { lr: '53/47', tb: '51/49', x: [36, 598], y: [35, 847] },
  back: { lr: '49/51', tb: '53/47', x: [33, 595], y: [36, 848] },
}
const NOT_A_GRADE = "Our estimate from your photos, not a grade. An offer's price stays the same whatever grade the card gets."
const measured = (side) => `<div class="lines">${side === 'back' ? back() : art('lynx')}<svg class="art" viewBox="0 0 630 880" aria-hidden="true">${SIDES[side].x.map((x) => `<path d="M${x} 0V880"/>`).join('')}${SIDES[side].y.map((y) => `<path d="M0 ${y}H630"/>`).join('')}</svg></div>`
const flip = (s) => `<div class="flip" role="group" aria-label="Side">${['front', 'back'].map((v) => btn(v === 'front' ? 'Front' : 'Back', 'side', v, '', `aria-pressed="${s.side === v}"`)).join('')}</div>`

/* ---------- 1. Showcase: the card never leaves the screen; everything else slides over it ---------- */
const showcase = {
  home(s) {
    const all = cards(s), c = all[s.card]
    return `<div class="sc hue-${CARDS[c.k].hue}"><header><h2 tabindex="-1">Your cards</h2>${btn(I.plus + 'Add card', 'go', 'photos', 'pill')}</header>
      <div class="reel" tabindex="0" aria-label="Your cards, swipe sideways">${all.map((x, i) => `<button type="button" class="slide" data-act="card" data-v="${i}" aria-current="${i === s.card}" aria-label="${CARDS[x.k].name}, ${x.chip}">${art(x.k)}</button>`).join('')}</div>
      <div class="cap" aria-live="polite"><p class="state ${c.tone}">${c.chip}</p><h3>${CARDS[c.k].name}</h3><p>${c.price ? `<b>${$(c.price)}</b> · ` : ''}${c.say}</p>${c.cta ? btn(c.cta, 'go', c.go, 'main') : '<span class="gap"></span>'}</div></div>`
  },
  photos(s) {
    const x = SHOTS[s.shot]
    return `<div class="sc cam">${photo(s, 'full')}<header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">${x.title}</h2><span class="count">${x.n} of 2</span></header>
      <div class="frame ${s.shot}" aria-hidden="true"></div><div class="tray"><p class="hint ${s.shot}" role="status">${x.hint}</p>${snap(s)}${s.shot === 'done' ? '' : btn('Choose photos', 'noop', '', 'ghost')}</div></div>`
  },
  seen(s) {
    const m = SIDES[s.side]
    return `<div class="sc hue-ember seen"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">What we saw</h2>${flip(s)}</header>
      <div class="hero"><div class="gauge"><span>${m.lr} left-right, ${m.tb} top-bottom</span>${measured(s.side)}</div></div>
      <section class="sheet low"><p class="lab">Likely grade</p><h3>PSA 8–10, most likely 9</h3><p>Holding it back: <b>corners</b>. Centering allows up to a <b>PSA 10</b>.</p>${btn('See your offer', 'go', 'offer', 'main')}<p class="fine">${NOT_A_GRADE}</p></section></div>`
  },
  offer(s) {
    return `<div class="sc hue-ember"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}</header><div class="hero">${art('lynx')}</div>
      <section class="sheet"><p class="lab">Firm offer for Emberlynx</p><h2 class="price" tabindex="-1">${$(PRICE)}</h2><p class="firm">Final. No re-grade on arrival.</p>${sell(s)}<div class="links">${btn('What we saw', 'go', 'seen', 'text')}${btn('Why this price', 'go', 'why', 'text')}</div>
      <p class="fine">Good until Jan 9. The buyer pays you directly, not us, within 7 days of the card arriving as shown.</p></section>${ask(s)}</div>`
  },
  why(s) {
    const r = RUNGS.find((x) => x.g === s.grade)
    let y = 0
    return `<div class="sc hue-ember why"><header>${btn(I.back, 'go', 'offer', 'round', 'aria-label="Back to the offer"')}<h2 tabindex="-1">What makes ${$(PRICE)}</h2></header>
      <div class="cut"><div class="cutcard">${RUNGS.map((x) => { const h = (x.adds / PRICE) * 100, o = `<span class="slice${x.g === s.grade ? ' on' : ''}" style="top:${y}%;height:${h}%"><span style="top:${(-y / h) * 100}%;height:${10000 / h}%">${art('lynx')}</span></span>`; y += h; return o }).join('')}</div>
      <div class="keys" role="group" aria-label="What each grade adds">${RUNGS.map((x) => btn(`<b>${$(x.adds)}</b><span>from PSA ${x.g}</span>`, 'grade', x.g, '', `aria-pressed="${x.g === s.grade}" style="flex-grow:${x.adds}"`)).join('')}</div></div>
      <section class="sheet low" aria-live="polite"><h3>PSA ${r.g} adds ${$(r.adds)}</h3><p>A <b>${r.p}%</b> chance, times the <b>${$(r.worth)}</b> it's worth to a buyer at that grade.</p><p class="fine">PSA ${r.g}s recently sold for ${$(r.sold)} (${SALES}). A buyer also pays for grading and selling, so it's worth less to them.</p><p class="fine">${SURE} These are what the price is made of, not a grade we're predicting.</p></section></div>`
  },
  deal(s) {
    const d = deal(s), n = DONE[s.step]
    return `<div class="sc hue-ember deal ${s.step}"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">Sold for ${$(PRICE)}</h2></header>
      <div class="mail" aria-hidden="true"><div class="in">${art('lynx')}</div><div class="env"><span>${n > 2 ? 'USPS tracking 9400 0718' : 'Your label goes here'}</span></div></div>
      <ol class="dots" aria-label="Where this sale is">${STEPS.map((x, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? 'aria-current="step"' : ''}><span>${i < n ? I.check : ''}</span>${['Accepted', 'Label', 'Shipped', 'Arrived', 'Paid'][i]}</li>`).join('')}</ol>
      <section class="sheet low" aria-live="polite"><p class="lab">${d.who}</p><h3>${d.title}</h3><p>${d.text}</p>${d.acts}</section>${ask(s)}</div>`
  },
}

/* ---------- 2. Binder: the whole collection at once, with a number on everything ---------- */
const tabs = (on) => `<nav class="tabbar" aria-label="Main">${[['home', 'Cards', I.cards], ['photos', 'Add', I.plus], ['deal', 'Sales', I.deals], ['me', 'Account', I.me]].map(([v, l, i]) => btn(`${i}<span>${l}</span>`, v === 'me' ? 'noop' : 'go', v, '', on === v ? 'aria-current="page"' : '')).join('')}</nav>`
const binder = {
  home(s) {
    const all = cards(s), mine = all.filter((c) => c.tone === 'you'), shown = all.filter((c) => s.filter === 'all' || c.tone === s.filter)
    const live = all.filter((c) => c.price && c.chip !== 'Paid')
    return `<div class="bi"><div class="scrolly"><header><h2 tabindex="-1">Your cards</h2><span class="muted">${all.length} cards</span></header>
      <dl class="sum"><div><dt>Offers and sales under way</dt><dd>${$(live.reduce((t, c) => t + c.price, 0))}</dd></div><div><dt>Need you</dt><dd>${mine.length}</dd></div></dl>
      <div class="filters" role="group" aria-label="Show">${[['all', 'All'], ['you', 'Need you'], ['wait', 'In progress'], ['done', 'Paid']].map(([v, l]) => btn(l, 'filter', v, '', `aria-pressed="${s.filter === v}"`)).join('')}</div>
      <div class="grid">${shown.map((c) => `<button type="button" class="cell" data-act="go" data-v="${c.go}">${art(c.k)}<b>${CARDS[c.k].name}</b><span class="num">${c.price ? $(c.price) : 'No price yet'}</span><span class="st ${c.tone}">${c.chip}</span></button>`).join('')}</div></div>${tabs('home')}</div>`
  },
  photos(s) {
    const x = SHOTS[s.shot], frontOk = s.shot === 'back' || s.shot === 'done'
    return `<div class="bi"><div class="scrolly"><header><h2 tabindex="-1">Add a card</h2><span class="muted">${x.n} of 2 photos</span></header>
      <div class="pair"><figure class="${frontOk ? 'pass' : 'now'}">${frontOk || s.shot === 'blurry' ? `<div class="${s.shot === 'blurry' ? 'blur' : ''}">${art('lynx')}</div>` : '<div class="slot"></div>'}<figcaption>Front <b>${frontOk ? 'Passed' : s.shot === 'blurry' ? 'Retake needed' : 'Needed'}</b></figcaption></figure>
      <figure class="${s.shot === 'done' ? 'pass' : s.shot === 'back' ? 'now' : ''}">${s.shot === 'done' ? `<div>${back()}</div>` : '<div class="slot"></div>'}<figcaption>Back <b>${s.shot === 'done' ? 'Passed' : 'Needed'}</b></figcaption></figure></div>
      <ul class="checks">${CHECKS.map((c, i) => `<li class="${x.checks[i] === 1 ? 'yes' : x.checks[i] === -1 ? 'no' : ''}"><span>${x.checks[i] === 1 ? I.check : x.checks[i] === -1 ? I.cross : ''}</span>${c}</li>`).join('')}</ul>
      <p class="hint ${s.shot}" role="status">${x.hint}</p></div><div class="foot">${snap(s)}${s.shot === 'done' ? '' : btn('Choose photos', 'noop', '', 'second')}</div>${tabs('photos')}</div>`
  },
  seen(s) {
    const rows = ['front', 'back'].map((k) => `<tr><th scope="row">${k === 'front' ? 'Front' : 'Back'}</th><td>${SIDES[k].lr}</td><td>${SIDES[k].tb}</td></tr>`).join('')
    return `<div class="bi"><div class="scrolly"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">What we saw</h2></header>
      <div class="two">${measured('front')}${measured('back')}</div>
      <div><p class="lab">Likely grade</p><p class="likely">PSA 8–10, most likely 9</p></div>
      <ul class="chances" aria-label="Chance of each grade">${RUNGS.map((x) => `<li><span>PSA ${x.g}</span><span class="track"><i style="width:${x.p * 2}%"></i></span><b>${x.p}%</b></li>`).join('')}</ul>
      <dl class="facts"><div><dt>Holding it back</dt><dd>Corners</dd></div><div><dt>Centering allows up to</dt><dd>PSA 10</dd></div></dl>
      <table><thead><tr><th>Centering</th><th>Left-right</th><th>Top-bottom</th></tr></thead><tbody>${rows}</tbody></table><p class="fine">${NOT_A_GRADE}</p></div><div class="foot">${btn('See your offer', 'go', 'offer', 'main')}</div>${tabs('home')}</div>`
  },
  offer(s) {
    return `<div class="bi"><div class="scrolly"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">Emberlynx</h2></header>
      <div class="top"><div class="pic">${art('lynx')}</div><div><p class="muted">Ashen Coast 084/132, holo</p><p class="lab">Firm offer</p><p class="price">${$(PRICE)}</p><p class="firm">Final. No re-grade on arrival.</p></div></div>
      <dl class="facts"><div><dt>Good until</dt><dd>Jan 9</dd></div><div><dt>Likely grade</dt><dd>${btn('PSA 8–10', 'go', 'seen', 'inline')}</dd></div><div><dt>You're paid by</dt><dd>Venmo, by the buyer</dd></div><div><dt>Paid within</dt><dd>7 days of arriving</dd></div></dl>
      <button type="button" class="peek" data-act="go" data-v="why"><span>Why this price</span>${mekko(s, 74, false)}<small>Each block is a grade: its chance times its worth</small></button></div><div class="foot">${sell(s)}</div>${tabs('home')}${ask(s)}</div>`
  },
  why(s) {
    const r = RUNGS.find((x) => x.g === s.grade)
    return `<div class="bi"><div class="scrolly"><header>${btn(I.back, 'go', 'offer', 'round', 'aria-label="Back to the offer"')}<h2 tabindex="-1">Why ${$(PRICE)}</h2></header>
      <p>Wider means likelier, taller means worth more. Level the blocks out and you get your price.</p>${mekko(s, 200, true)}
      <table><thead><tr><th>Grade</th><th>Chance</th><th>Worth to a buyer</th><th>Adds</th></tr></thead><tbody>${RUNGS.map((x) => `<tr class="${x.g === r.g ? 'on' : ''}"><th scope="row">PSA ${x.g}</th><td>${x.p}%</td><td>${$(x.worth)}</td><td>${$(x.adds)}</td></tr>`).join('')}</tbody><tfoot><tr><th colspan="3" scope="row">Firm offer</th><td>${$(PRICE)}</td></tr></tfoot></table>
      <p class="fine" aria-live="polite">PSA ${r.g}s recently sold for <b>${$(r.sold)}</b> (${SALES}). A buyer also pays for grading and selling, so it's worth ${$(r.worth)} to them.</p><p class="fine">${SURE} These are what the price is made of, not a grade we're predicting.</p></div>${tabs('home')}</div>`
  },
  deal(s) {
    const d = deal(s), n = DONE[s.step]
    return `<div class="bi"><div class="scrolly"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">Emberlynx, sold</h2></header>
      <div class="meter" aria-hidden="true">${STEPS.map((_, i) => `<span class="${i < n ? 'done' : i === n ? 'now' : ''}"></span>`).join('')}</div>
      <div class="next" aria-live="polite"><p class="lab">${d.who}</p><h3>${d.title}</h3><p>${d.text}</p></div>
      <ol class="log" aria-label="Where this sale is">${STEPS.map(([t, when], i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? 'aria-current="step"' : ''}><span>${i < n ? I.check : ''}</span><b>${i < n ? t : NEXT[i]}</b><time>${i < n ? when : ''}</time></li>`).join('')}</ol>
      <dl class="facts"><div><dt>Price</dt><dd>${$(PRICE)}</dd></div><div><dt>Paid by</dt><dd>Venmo</dd></div><div><dt>Tracking</dt><dd>9400 0718</dd></div><div><dt>Insured for</dt><dd>${$(PRICE)}</dd></div></dl></div><div class="foot">${d.acts}</div>${tabs('deal')}${ask(s)}</div>`
  },
}
/** Width is the chance of a grade, height what it's worth, so each block's area is what it adds. The line is their average: the offer. */
function mekko(s, h, full) {
  const max = 250
  return `<span class="mekko${full ? ' full' : ''}" style="height:${h}px" ${full ? 'role="group" aria-label="Chance and worth of each grade"' : 'aria-hidden="true"'}>${[...RUNGS].reverse().map((x) => {
    const st = `style="flex-grow:${x.p}"`, inner = `<span class="blk" style="height:${(x.worth / max) * 100}%"></span>${full ? `<span class="tick">${x.g}</span>` : ''}`
    return full ? btn(inner, 'grade', x.g, 'col', `${st} aria-pressed="${x.g === s.grade}" aria-label="PSA ${x.g}: ${x.p}% chance, worth ${$(x.worth)}, adds ${$(x.adds)}"`) : `<span class="col" ${st}>${inner}</span>`
  }).join('')}<span class="avg" style="bottom:${(PRICE / max) * 100}%">${full ? `<em>${$(PRICE)}</em>` : ''}</span></span>`
}

/* ---------- 3. Ticket: one document from the first photo to the money, and it always says whose move it is ---------- */
const crop = (k) => `<span class="crop">${art(k)}</span>`
const ticket = {
  home(s) {
    const all = cards(s), [first, ...rest] = all
    return `<div class="ti"><div class="roll"><header><h2 tabindex="-1">Your cards</h2>${btn(I.plus + 'Add card', 'go', 'photos', 'pill')}</header>
      <article class="tk"><div class="body">${crop(first.k)}<p class="lab">${first.chip}</p><h3>${CARDS[first.k].name}</h3><p class="price">${$(first.price)}</p></div><div class="stub">${btn(first.cta, 'go', first.go, 'main')}</div></article>
      <ul class="pile">${rest.map((c) => `<li><button type="button" data-act="go" data-v="${c.go}"><span class="mini">${art(c.k)}</span><span><b>${CARDS[c.k].name}</b><small>${c.chip}</small></span><span class="num">${c.price ? $(c.price) : ''}</span></button></li>`).join('')}</ul></div></div>`
  },
  photos(s) {
    const x = SHOTS[s.shot]
    return `<div class="ti"><div class="roll"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">New card</h2><span class="count">${x.n} of 2</span></header>
      <article class="tk grow"><div class="body"><h3 class="big">${s.shot === 'done' ? 'Both photos passed' : s.shot === 'back' ? 'Photograph the back' : 'Photograph the front'}</h3>${photo(s)}<p class="hint ${s.shot}" role="status">${x.hint}</p></div><div class="stub">${snap(s)}${s.shot === 'done' ? '' : btn('Choose photos', 'noop', '', 'text')}</div></article></div></div>`
  },
  seen(s) {
    const m = SIDES[s.side]
    return `<div class="ti"><div class="roll"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">What we saw</h2></header>
      <article class="tk grow"><div class="body"><div class="exam">${measured(s.side)}<div>${flip(s)}<p class="lab">Left-right</p><p class="ratio">${m.lr}</p><p class="lab">Top-bottom</p><p class="ratio">${m.tb}</p></div></div>
      <ul class="bill found"><li><span>Centering</span><b>Allows up to a PSA 10</b></li><li><span>Corners</span><b>Holding it back</b></li><li><span>Likely grade</span><b>PSA 8–10, most likely 9</b></li></ul><p class="fine">${NOT_A_GRADE}</p></div><div class="stub">${btn('See your offer', 'go', 'offer', 'main')}</div></article></div></div>`
  },
  offer(s) {
    return `<div class="ti"><div class="roll"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">Your offer</h2></header>
      <article class="tk grow"><div class="body">${crop('lynx')}<h3>Emberlynx</h3><p class="muted">Ashen Coast 084/132, holo</p><p class="lab">Firm offer</p><p class="price huge">${$(PRICE)}</p><p class="firm">Final. No re-grade on arrival.</p>
      <ul class="terms"><li>Good until Jan 9</li><li>The buyer pays you directly, not us, by Venmo</li><li>Within 7 days of the card arriving as shown</li></ul><div class="links">${btn('What we saw', 'go', 'seen', 'text')}${btn('Why this price', 'go', 'why', 'text')}</div></div><div class="stub">${sell(s)}</div></article></div>${ask(s)}</div>`
  },
  why(s) {
    return `<div class="ti"><div class="roll"><header>${btn(I.back, 'go', 'offer', 'round', 'aria-label="Back to the offer"')}<h2 tabindex="-1">Why this price</h2></header>
      <article class="tk grow"><div class="body"><h3 class="big">The chance of each grade, times what a buyer would pay at it</h3><ul class="bill">${RUNGS.map((x) => `<li>${btn(`<span class="g">PSA ${x.g}</span><span class="how">${x.p}% of ${$(x.worth)}</span><b>${$(x.adds)}</b>`, 'grade', x.g, '', `aria-expanded="${x.g === s.grade}"`)}${x.g === s.grade ? `<p>Recently sold for ${$(x.sold)} (${SALES}). Less grading and selling costs and the buyer's margin, that's ${$(x.worth)}.</p>` : ''}</li>`).join('')}</ul></div>
      <div class="stub total"><p>Firm offer</p><p class="price">${$(PRICE)}</p><p class="fine">${SURE} These are what the price is made of, not a grade we're predicting.</p></div></article></div></div>`
  },
  deal(s) {
    const d = deal(s), n = DONE[s.step]
    return `<div class="ti"><div class="roll"><header>${btn(I.back, 'go', 'home', 'round', 'aria-label="Back"')}<h2 tabindex="-1">Emberlynx, sold</h2></header>
      <article class="tk grow"><div class="body"><div class="row"><div><p class="lab">Sold on Jan 2 for</p><p class="price">${$(PRICE)}</p></div><span class="mini">${art('lynx')}</span></div>
      <ol class="stamps" aria-label="Where this sale is">${STEPS.map(([t, when], i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}" ${i === n ? 'aria-current="step"' : ''}><span class="ring">${i < n ? I.check : ''}</span><b>${i < n ? t : NEXT[i]}</b><time>${i < n ? when : ''}</time></li>`).join('')}</ol></div>
      <div class="stub ${d.who === 'Your move' ? 'mine' : ''}" aria-live="polite"><p class="who">${d.who}</p><h3>${d.title}</h3><p>${d.text}</p>${d.acts}</div></article></div>${ask(s)}</div>`
  },
}

/* ---------- Running them ---------- */
const DIRS = { showcase, binder, ticket }
// Attributes are matched to these words rather than used as they are, so no text from the page can become markup.
const WORDS = ['showcase', 'binder', 'ticket', 'home', 'photos', 'seen', 'front', 'back', 'offer', 'why', 'deal', 'all', 'you', 'wait', 'done', 'sell', 'ship', 'shipped', 'arrived', 'paid', 'unpaid', '0', '1', '2', '3', '4', '5', '7', '8', '9', '10']
const known = (word) => WORDS.find((w) => w === word) ?? ''
function draw(d, focus) {
  const el = document.getElementById(d), s = state[d]
  const reelAt = el.querySelector('.reel')?.scrollLeft
  el.innerHTML = DIRS[d][s.screen](s)
  const reel = el.querySelector('.reel')
  if (reel) {
    const go = () => { const t = reel.children[s.card]; reel.scrollTo({ left: t.offsetLeft - (reel.clientWidth - t.clientWidth) / 2, behavior: reelAt == null ? 'auto' : 'smooth' }) }
    if (reelAt != null) reel.scrollLeft = reelAt
    go()
  }
  if (focus) (s.ask ? el.querySelector('.ask h3') : (focus !== true && el.querySelector(`[data-act="${focus.act}"][data-v="${focus.v}"]`)) || el.querySelector('h2'))?.focus({ preventScroll: true })
}
function setScreen(d, screen) { const s = state[d]; s.screen = screen; s.ask = null; if (screen === 'photos' && s.shot === 'done') s.shot = 'front'; if (screen === 'deal') s.posted = true }
function today(screen, words) { const i = document.getElementById('today-img'); i.src = `today/${screen}.jpg`; i.alt = `Screenshot of today's app: ${words}` }
function pick(screen, words) {
  document.querySelectorAll('#screens button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.screen === screen))
  today(screen, words)
  for (const d of Object.keys(DIRS)) { setScreen(d, screen); draw(d) }
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]'), host = e.target.closest('.phone')
  if (!t || !host) return
  const d = known(host.id), s = state[d], act = t.dataset.act, v = known(t.dataset.v)
  let focus = { act, v }
  if (act === 'noop') return
  if (act === 'go') { setScreen(d, v); focus = true }
  if (act === 'card') { if (+v === s.card) { const c = cards(s)[s.card]; if (c.cta) { setScreen(d, c.go); focus = true } } else s.card = +v }
  if (act === 'grade') s.grade = +v
  if (act === 'side') s.side = v
  if (act === 'filter') s.filter = v
  if (act === 'step') { s.step = v; focus = true }
  if (act === 'snap') { s.shot = { front: 'blurry', blurry: 'back', back: 'done' }[s.shot]; focus = { act: 'snap', v: '' } }
  if (act === 'ask') { s.ask = v || null; focus = true }
  if (act === 'yes') { s.ask = null; focus = true; if (v === 'sell') s.posted = true; if (v === 'shipped') s.step = 'shipped'; if (v === 'paid') s.step = 'done'; if (v === 'unpaid') s.step = 'unpaid' }
  draw(d, focus)
})
document.addEventListener('keydown', (e) => {
  const host = e.target.closest?.('.phone')
  const d = host && known(host.id)
  if (!d) return
  const s = state[d]
  if (e.key === 'Escape' && s.ask) { s.ask = null; draw(d, true) }
  if (e.key === 'Tab' && s.ask) { const f = [...host.querySelectorAll('.ask button')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus() }
  if (s.screen === 'home' && d === 'showcase' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); s.card = Math.max(0, Math.min(5, s.card + (e.key === 'ArrowRight' ? 1 : -1))); draw('showcase', { act: 'card', v: String(s.card) }) }
})
// Swiping the showcase settles on a card: take its colour and words.
let settle
document.addEventListener('scroll', (e) => {
  if (!e.target.classList?.contains('reel')) return
  clearTimeout(settle)
  settle = setTimeout(() => {
    const r = e.target, mid = r.scrollLeft + r.clientWidth / 2, near = [...r.children].map((c) => Math.abs(c.offsetLeft + c.clientWidth / 2 - mid)), i = near.indexOf(Math.min(...near))
    if (r.isConnected && i !== state.showcase.card) { state.showcase.card = i; draw('showcase') }
  }, 140)
}, true)
document.getElementById('screens').innerHTML = SCREENS.map(([k, l]) => `<button type="button" data-screen="${k}" aria-pressed="${k === 'home'}">${l}</button>`).join('')
document.getElementById('screens').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(known(b.dataset.screen), b.textContent) })
const row = document.getElementById('row'), bar = document.querySelector('.bar'), jump = document.getElementById('jump')
document.getElementById('mode').addEventListener('click', (e) => { const dark = row.dataset.mode !== 'dark'; row.dataset.mode = dark ? 'dark' : 'light'; e.currentTarget.setAttribute('aria-pressed', dark) })
// On a phone one direction shows at a time: the tabs move to it, and follow when it's swiped to.
const calm = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
jump.addEventListener('click', (e) => {
  const b = e.target.closest('button'), phone = b && document.getElementById(b.value)
  if (!phone) return
  const col = phone.closest('.col-phone')
  row.scrollTo({ left: col.offsetLeft - row.offsetLeft - (row.clientWidth - col.clientWidth) / 2, behavior: calm() })
  scrollTo({ top: scrollY + phone.getBoundingClientRect().top - bar.offsetHeight - 8, behavior: calm() })
})
const follow = () => {
  const mid = row.getBoundingClientRect().left + row.clientWidth / 2
  const near = [...jump.children].sort((a, b) => { const d = (x) => { const r = document.getElementById(x.value).getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - mid) }; return d(a) - d(b) })[0]
  for (const b of jump.children) b.setAttribute('aria-pressed', b === near)
}
row.addEventListener('scroll', follow, { passive: true })
follow()
pick('home', 'Home')
