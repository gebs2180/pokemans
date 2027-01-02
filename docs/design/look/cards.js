// Placeholder cards for the design prototypes: invented creatures, drawn here. Not real cards, and no artwork but ours.
// art(card) returns an SVG string of a whole card, 630 x 880 (the 63 x 88 mm of a real one).
const CARDS = {
  lynx: { off: [2, 1], name: 'Emberlynx', set: 'Ashen Coast', no: '084/132', finish: 'Holo', hue: 'ember', sky: ['#ff9a5a', '#ffd9a0'], far: '#d9603f', near: '#7d2433', trim: '#f4c64a' },
  wyrm: { name: 'Tidewyrm', set: 'Ashen Coast', no: '031/132', finish: 'Holo', hue: 'tide', sky: ['#0f6f9f', '#7fd6df'], far: '#0b577f', near: '#072f52', trim: '#d5dde3' },
  moth: { name: 'Duskmoth', set: 'Night Orchard', no: '112/098', finish: 'Full art', hue: 'dusk', sky: ['#3a2a78', '#c56aa6'], far: '#4a2f7f', near: '#1f1646', trim: '#d5dde3' },
  tort: { name: 'Mossback', set: 'Night Orchard', no: '017/098', finish: 'Reverse holo', hue: 'moss', sky: ['#a9d27c', '#eef3b8'], far: '#5c9a58', near: '#24553c', trim: '#f4c64a' },
  bird: { name: 'Galewing', set: 'Ashen Coast', no: '060/132', finish: 'Holo', hue: 'gale', sky: ['#5fa9ec', '#d9f0ff'], far: '#8fb9d8', near: '#2f5f92', trim: '#f4c64a' },
  hare: { name: 'Frosthare', set: 'First Snow', no: '009/075', finish: 'Holo', hue: 'frost', sky: ['#8cb8d8', '#f5e6ee'], far: '#a9c4da', near: '#54799c', trim: '#d5dde3' },
}
const CREATURES = {
  lynx: `<path d="M150 640Q140 430 210 330L190 170L285 255Q315 245 345 255L440 170L420 330Q490 430 480 640Z" fill="#e8622c"/>
    <path d="M190 170L285 255L222 300ZM440 170L345 255L408 300Z" fill="#8f2a2a"/><path d="M190 170l-14-44 34 34ZM440 170l14-44-34 34Z" fill="#3a1420"/>
    <path d="M315 255Q440 250 420 330Q490 430 480 640H315Z" fill="#c8481f"/>
    <path d="M225 400Q260 372 296 404Q262 424 225 400ZM405 400Q370 372 334 404Q368 424 405 400Z" fill="#ffe9a8"/><ellipse cx="264" cy="401" rx="6" ry="15" fill="#2a0f18"/><ellipse cx="366" cy="401" rx="6" ry="15" fill="#2a0f18"/>
    <path d="M315 445Q250 440 236 505Q262 560 315 560Q368 560 394 505Q380 440 315 445Z" fill="#ffd9b0"/><path d="M295 462h40l-20 24Z" fill="#3a1420"/><path d="M315 486v20q-20 22-38 8M315 506q20 22 38 8" fill="none" stroke="#3a1420" stroke-width="6" stroke-linecap="round"/>
    <path d="M300 268l15 62 15-62ZM262 288l18 44 2-50ZM368 288l-18 44-2-50Z" fill="#8f2a2a"/>
    <path d="M150 640q20-70 10-120q36 50 40 120ZM480 640q-20-70-10-120q-36 50-40 120Z" fill="#ffb33c"/>`,
  wyrm: `<path d="M90 640C60 520 190 500 300 520S500 470 440 380S270 380 250 300S330 170 440 190L500 230L430 262C380 262 350 290 372 322S560 380 540 500S330 620 250 590S190 600 200 640Z" fill="#2fb7b0"/>
    <path d="M200 640C190 600 190 580 250 590S520 630 540 500C548 440 500 400 450 372C520 470 420 540 300 540S120 560 130 640Z" fill="#14808c"/>
    <path d="M380 192l-16-70 60 66ZM300 232l-52-40 22 76ZM470 340l66-10-36 50ZM440 452l56 40-76 4Z" fill="#f2e36b"/><circle cx="430" cy="216" r="13" fill="#fff"/><circle cx="434" cy="217" r="7" fill="#072f52"/>`,
  moth: `<path d="M315 360Q170 130 90 230Q70 400 250 430Q120 470 150 580Q260 620 315 450Z" fill="#f0a9c8"/><path d="M315 360Q460 130 540 230Q560 400 380 430Q510 470 480 580Q370 620 315 450Z" fill="#d57fb4"/>
    <circle cx="170" cy="300" r="42" fill="#3a2a78"/><circle cx="460" cy="300" r="42" fill="#3a2a78"/><circle cx="170" cy="300" r="18" fill="#ffe08a"/><circle cx="460" cy="300" r="18" fill="#ffe08a"/><circle cx="215" cy="530" r="20" fill="#6a3f95"/><circle cx="415" cy="530" r="20" fill="#6a3f95"/>
    <path d="M285 350Q315 310 345 350L338 560Q315 600 292 560Z" fill="#2a1c55"/><path d="M300 335Q270 250 225 235M330 335Q360 250 405 235" fill="none" stroke="#2a1c55" stroke-width="9" stroke-linecap="round"/><circle cx="303" cy="362" r="7" fill="#ffe08a"/><circle cx="327" cy="362" r="7" fill="#ffe08a"/>`,
  tort: `<path d="M110 560Q120 300 320 290Q510 300 520 560Z" fill="#3f7d4e"/><path d="M320 290Q510 300 520 560H360Q420 400 320 290Z" fill="#2c6341"/>
    <path d="M200 380l60-40 60 40-20 70h-80ZM340 380l50-36 62 52-20 60h-76ZM160 480l60-10 20 70h-90ZM270 480h90l16 62H254ZM392 480l70-6 24 66h-82Z" fill="#8fc26a"/>
    <path d="M90 560h450v46H90Z" fill="#d9c48a"/><path d="M500 590Q500 470 560 470Q610 490 590 560Q570 620 510 620Z" fill="#7aa65a"/><circle cx="566" cy="516" r="8" fill="#16321f"/><path d="M130 600h80v46h-80ZM400 600h80v46h-80Z" fill="#5f8a48"/>
    <path d="M300 292q-4-70-50-84q4 54 50 84q30-60 76-54q-16 50-76 54" fill="#e9647a"/>`,
  bird: `<path d="M300 420Q180 180 60 190Q90 250 120 270Q90 275 80 290Q140 340 170 345Q150 360 150 374Q230 430 300 470Z" fill="#f7fbff"/><path d="M330 420Q430 160 580 150Q560 220 530 246Q560 250 566 266Q520 320 480 330Q500 344 500 360Q420 430 330 470Z" fill="#dcebf7"/>
    <path d="M270 400Q260 300 320 290Q380 300 370 400Q380 520 320 590Q262 520 270 400Z" fill="#2c5fa8"/><path d="M320 290Q380 300 370 400Q380 520 320 590Z" fill="#1f4684"/><path d="M300 360l20 40 20-40Z" fill="#f4a63a"/><circle cx="298" cy="342" r="8" fill="#fff"/><circle cx="342" cy="342" r="8" fill="#fff"/><path d="M290 575l30 80 30-80Z" fill="#f4a63a"/>`,
  hare: `<path d="M240 360Q190 130 236 120Q286 130 300 340ZM390 360Q440 130 394 120Q344 130 330 340Z" fill="#fff"/><path d="M252 330Q222 170 240 160Q268 170 280 330ZM378 330Q408 170 390 160Q362 170 350 330Z" fill="#f3b9c8"/>
    <path d="M190 640Q180 480 230 400Q260 330 315 330Q370 330 400 400Q450 480 440 640Z" fill="#fff"/><path d="M315 330Q370 330 400 400Q450 480 440 640H340Q390 470 315 330Z" fill="#dde8f2"/>
    <circle cx="270" cy="420" r="14" fill="#274a6b"/><circle cx="360" cy="420" r="14" fill="#274a6b"/><path d="M300 452h30l-15 16Z" fill="#e88aa2"/><path d="M220 560q95 70 190 0v36q-95 60-190 0Z" fill="#3f7fb4"/>`,
}
let artId = 0
function art(key, cls = '') {
  const c = CARDS[key], id = `a${++artId}`
  return `<svg class="art ${cls}" viewBox="0 0 630 880" role="img" aria-label="${c.name}, front (placeholder drawing)">
  <defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c.sky[0]}"/><stop offset="1" stop-color="${c.sky[1]}"/></linearGradient><clipPath id="${id}c"><rect x="34" y="34" width="562" height="812" rx="18"/></clipPath>
  <linearGradient id="${id}h" x1="0" y1="0" x2="1" y2="1"><stop offset=".25" stop-color="#fff" stop-opacity="0"/><stop offset=".42" stop-color="#fff" stop-opacity=".34"/><stop offset=".5" stop-color="#bff" stop-opacity=".12"/><stop offset=".62" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
  <rect width="630" height="880" rx="30" fill="${c.trim}"/><g transform="translate(${c.off ?? [0, 0]})"><g clip-path="url(#${id}c)"><rect x="34" y="34" width="562" height="812" fill="url(#${id}s)"/>
  <circle cx="450" cy="210" r="120" fill="#fff" opacity=".35"/><path d="M0 500L120 380L230 470L350 340L480 470L630 360V880H0Z" fill="${c.far}"/><path d="M0 590Q160 520 330 580T630 560V880H0Z" fill="${c.near}" opacity=".75"/>
  ${CREATURES[key]}
  <path d="M0 630Q200 590 330 622T630 610V880H0Z" fill="${c.near}"/><rect x="34" y="34" width="562" height="812" fill="url(#${id}h)"/></g></g>
  <g font-family="Trebuchet MS,Verdana,sans-serif" fill="#fff"><text x="70" y="716" font-size="56" font-weight="700">${c.name}</text><text x="70" y="758" font-size="25" opacity=".92">${c.set}</text><text x="560" y="812" font-size="24" text-anchor="end">${c.no}</text><path d="M70 782h490" stroke="#fff" stroke-opacity=".45" stroke-width="2"/><text x="70" y="812" font-size="20" opacity=".85">Placeholder card</text></g></svg>`
}
function back(cls = '') {
  const rings = [250, 205, 160, 115, 70].map((r, i) => `<path d="M315 ${440 - r * 1.35}L${315 + r} 440L315 ${440 + r * 1.35}L${315 - r} 440Z" fill="${['#263a63', '#35507f', '#4a6a9d', '#7c9ac4', '#e9eef6'][i]}"/>`).join('')
  return `<svg class="art ${cls}" viewBox="0 0 630 880" role="img" aria-label="Card back (placeholder drawing)"><rect width="630" height="880" rx="30" fill="#1b2a4a"/><rect x="33" y="36" width="562" height="812" rx="18" fill="#2b4270"/>${rings}</svg>`
}
