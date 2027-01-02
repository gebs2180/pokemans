import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { HardDelete } from './HardDelete'
import {
  apiPath,
  money,
  OUTCOMES,
  SIDE_LABEL,
  useApi,
  type Assessment,
  type CardCondition,
  type CardIdentificationView,
  type CatalogHit,
  type Confidence,
  type Distribution,
  type Edition,
  type OfferPreview,
  type Prediction,
  type IdentityProposal,
  type ProposalSource,
  PLACEHOLDER_LABEL,
  type ProviderCard,
  type Variant,
} from '../api'
import { DateInput } from '../inputs'
import { safeHref } from '../safeHref'
import { useLoad, usePoll } from '../useLoad'
import { searchFromLabel } from '../searchFromLabel'
import { PricesPanel } from './PricesPanel'
import { ProvenancePanel } from './ProvenancePanel'
import { MarkedSurfacePanel } from './DefectMarks'
import { CenteringLinesPanel } from './CenteringLinesPanel'
import { Loading, PageError, RefreshError } from '../ui'
import { message, percent } from '../format'
import { COLLATERAL } from '../flags'
import { spreadLine } from '../spreadLine'

const EDITIONS: Edition[] = ['UNLIMITED', 'FIRST_EDITION', 'SHADOWLESS']
const VARIANTS: Variant[] = ['NORMAL', 'HOLO', 'REVERSE_HOLO']
/** Our own centering measurement: it caps the distribution, but gives no grade to build one from. */
const OWN_CENTERING = 'RAWMARK_CENTERING'
/** Lender and insurer features are paused unless the build turns them on. */
const RISK_EFFECT = COLLATERAL ? 'zero collateral until verified' : 'its offer is subject to authentication in hand'
const RISK_LABEL = {
  NONE: null,
  VINTAGE_HOLO: `Vintage holo / 1st Edition: authenticity risk, ${RISK_EFFECT}`,
  JAPANESE_PROMO: `Japanese promo: authenticity risk, ${RISK_EFFECT}`,
  RECENT_CHASE: `Recent chase card: authenticity risk, ${RISK_EFFECT}`,
} as const

/** Admin: identify one card and review its condition distribution. */
export function ReviewCardPage() {
  const { orgId = '', cardId = '' } = useParams()
  const api = useApi()
  const base = apiPath`/api/admin/orgs/${orgId}/cards/${cardId}`
  const { data, error, refreshError, reload, poll } = useLoad(() => api<CardCondition>('GET', `${base}/condition`), [api, base])
  const navigate = useNavigate()

  if (error) return <PageError message={error} />
  if (!data) return <Loading />

  const current = data.assessments.find((a) => a.current) ?? null
  return (
    <>
      <p>
        <Link to="/admin/review">← Review queue</Link>
      </p>
      <h1>{data.label}</h1>
      <RefreshError message={refreshError} onRetry={reload} />
      <div>
        <HardDelete
          what="card"
          previewPath={`${base}/deletion-preview`}
          deletePath={base}
          onDeleted={() => navigate('/admin/review')}
        />
      </div>

      <section className="panel">
        <h2>Photos</h2>
        <p className="muted small">The current photo of each side, as buyers see it. Earlier attempts are kept, but not shown.</p>
        <div className="photos">
          {data.photos.map((p) => (
            <a key={p.id} href={safeHref(p.url)} target="_blank" rel="noreferrer" className="photo">
              <img src={safeHref(p.cropUrl) ?? safeHref(p.url)} alt={`${SIDE_LABEL[p.side]} photo`} />
              <span className="small">
                <strong>{SIDE_LABEL[p.side]}</strong>
                <span className="muted">{p.cropUrl ? ' · card crop, tap for original' : ''}</span>
              </span>
            </a>
          ))}
        </div>
        {data.photos
          .filter((p) => p.lookalikeCardId)
          .map((p) => (
            <p key={p.id} className="warn small" role="note">
              The {SIDE_LABEL[p.side].toLowerCase()} photo looks like the same photo as the front of{' '}
              <Link to={`/admin/review/${orgId}/${p.lookalikeCardId}`}>another card in this org</Link>. Check it's this card.
            </p>
          ))}
      </section>

      <MarkedSurfacePanel orgId={orgId} cardId={cardId} photos={data.photos} />
      <CenteringLinesPanel orgId={orgId} cardId={cardId} photos={data.photos} />

      <Identification data={data} base={base} onChange={reload} />
      {/* Keys are prefixed per panel: two siblings both keyed "none" made React duplicate a panel. */}
      {data.identification ? (
        <PricesPanel
          key={`prices:${data.identification.catalogCardId}`}
          catalogCardId={data.identification.catalogCardId}
          number={data.identification.number}
        />
      ) : (
        <section className="panel">
          <h2>Sold comps and prices</h2>
          <p className="muted">Confirm the card's identity first: comps and prices attach to the catalog card.</p>
        </section>
      )}
      {/* Keyed on the identity: re-identifying can unresolve the authenticity flag. */}
      <ProvenancePanel
        key={`provenance:${data.identification ? `${data.identification.catalogCardId}@${data.identification.identifiedSince}` : 'none'}`}
        orgId={orgId}
        cardId={cardId}
        admin
        photos={data.photos}
      />
      <Predictions data={data} base={base} onChange={reload} onPoll={poll} />
      <AssessmentPanel key={`assessment:${current?.id ?? 'none'}`} data={data} current={current} base={base} onChange={reload} />
      <OfferPreviewPanel
        key={`preview:${data.identification?.catalogCardId ?? 'none'}:${current?.id ?? 'none'}`}
        cardId={cardId}
      />
    </>
  )
}

/** What the seller would be offered right now, or why nothing: the confidence and the steps that set it. */
export function OfferPreviewPanel({ cardId }: { cardId: string }) {
  const api = useApi()
  const { data, error, refreshError, reload } = useLoad(() => api<OfferPreview>('GET', apiPath`/api/admin/cards/${cardId}/offer-preview`), [api, cardId])
  return (
    <section className="panel">
      <h2>Offer preview</h2>
      <p className="muted small">
        What the seller would be offered if they asked now. Nothing is stored.{' '}
        <button className="link" onClick={reload}>
          Refresh
        </button>
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <RefreshError message={refreshError} onRetry={reload} />
      {data &&
        (data.offered ? (
          <p className="ok">
            Offer {money(data.price)} at confidence {data.confidence}
            {data.buyerMargin != null && `, leaving the buyer ${Math.round(data.buyerMargin * 100)}%`} (FMV {money(data.fmv)}).
          </p>
        ) : (
          <>
            <p className="warn">
              No offer: {data.refusal}
              {data.confidence && ` (confidence ${data.confidence})`}
            </p>
            {data.price != null && (
              <p className="muted">
                The offer would have been {money(data.price)} at confidence {data.confidence}
                {data.buyerMargin != null && `, leaving the buyer ${Math.round(data.buyerMargin * 100)}%`} (FMV {money(data.fmv)}).
              </p>
            )}
          </>
        ))}
      {data?.price != null && data.rawMedian != null && (
        <p className="small" role="status">
          That's {Math.round((data.price / data.rawMedian) * 100)}% of the card's raw near-mint median, {money(data.rawMedian)}: what it
          sells for ungraded.
        </p>
      )}
      {data?.fmv != null && data.fmvFromTen != null && data.fmvFromTen > 0 && (
        <p className="muted small">
          FMV is the value if graded: each likely grade at its PSA sale, after grading cost. {money(data.fmvFromTen)} of the{' '}
          {money(data.fmv)} is the chance of a PSA 10.
        </p>
      )}
      {data?.price != null && data.tenCap && (
        <p className="muted small" role="status">
          The grade 10 rung is capped at {data.tenCap.multiple}× the grade 9 rung: {money(data.tenCap.cap)} instead of{' '}
          {money(data.tenCap.uncapped)}.
        </p>
      )}
      {data?.rawSales &&
        (data.rawSales.below && data.rawSales.lowest != null ? (
          <p className="warn" role="status">
            Below recent raw sales of {money(data.rawSales.lowest)}: the lowest of {data.rawSales.sales} raw near-mint{' '}
            {data.rawSales.sales === 1 ? 'comp' : 'comps'} since {data.rawSales.since}. A flag only: the seller still gets the offer and
            is told.
          </p>
        ) : (
          <p className="muted small">
            {data.rawSales.lowest == null
              ? `No raw near-mint sales since ${data.rawSales.since} to check the offer against.`
              : `At or above recent raw sales: lowest ${money(data.rawSales.lowest)} of ${data.rawSales.sales} raw near-mint ${data.rawSales.sales === 1 ? 'comp' : 'comps'} since ${data.rawSales.since}.`}
          </p>
        ))}
      {data && data.why.length > 0 && (
        <>
          <h3>How the confidence was set</h3>
          <ul className="list small">
            {data.why.map((st, i) => (
              <li key={i}>
                <strong>
                  {st.subject.replaceAll('_', ' ')} {st.value}
                </strong>{' '}
                <span className="muted">
                  {st.rule}
                  {st.detail && ` · ${st.detail}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

const EDITION_NAME: Record<Edition, string> = { UNLIMITED: 'Unlimited', FIRST_EDITION: '1st Edition', SHADOWLESS: 'Shadowless' }
const VARIANT_NAME: Record<Variant, string> = { NORMAL: 'Non-holo', HOLO: 'Holo', REVERSE_HOLO: 'Reverse holo' }

const SOURCE_TEXT: Record<ProposalSource, string> = {
  SUGGESTION: "Collector confirmed the reader's suggestion",
  SEARCH: 'Collector picked by search',
  DESCRIBED: 'Collector described it',
}

/** What the collector says the card is: a proposal only, which the reviewer checks against the photos. */
function CollectorPick({ orgId, cardId, onUse }: { orgId: string; cardId: string; onUse: (externalId: string, p: IdentityProposal) => void }) {
  const api = useApi()
  const { data } = useLoad(
    () => api<CardIdentificationView>('GET', apiPath`/api/orgs/${orgId}/cards/${cardId}/identification`),
    [api, orgId, cardId],
  )
  const p = data?.proposal
  if (!p) return null
  if (p.source === 'DESCRIBED' || !p.externalId) {
    return (
      <div className="identity collector-pick">
        <div>
          <div className="muted small">{SOURCE_TEXT[p.source]}</div>
          <strong>{p.description}</strong>
          <p className="muted small">They couldn't find it in the catalog.</p>
        </div>
      </div>
    )
  }
  const externalId = p.externalId
  const unsure = [
    p.edition ? null : 'edition',
    p.variant ? null : 'finish',
    p.stampUnsure ? 'stamp' : null,
  ].filter(Boolean)
  return (
    <div className="identity collector-pick">
      {p.imageUrl && <img src={`${p.imageUrl}/low.webp`} alt="" />}
      <div>
        <div className="muted small">{SOURCE_TEXT[p.source]}</div>
        <strong>{p.name}</strong> · {p.setName} {p.number} · {(p.language ?? '').toUpperCase()}
        <div className="muted">
          {[p.edition && EDITION_NAME[p.edition], p.variant && VARIANT_NAME[p.variant], p.stamp && `${p.stamp} stamp`, p.setReleaseDate?.slice(0, 4)]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {unsure.length > 0 && <p className="warn small">Not sure of the {unsure.join(', ')}.</p>}
        <button type="button" className="secondary" onClick={() => onUse(externalId, p)}>
          Start from their pick
        </button>
      </div>
    </div>
  )
}

function Identification({ data, base, onChange }: { data: CardCondition; base: string; onChange: () => void }) {
  const api = useApi()
  // Start from the collector's own words; the reviewer corrects them as needed.
  const [initial] = useState(() => (data.label === PLACEHOLDER_LABEL ? { name: '', number: '' } : searchFromLabel(data.label)))
  const [name, setName] = useState(initial.name)
  const [number, setNumber] = useState(initial.number)
  const [language, setLanguage] = useState('en')
  const [hits, setHits] = useState<CatalogHit[] | null>(null)
  const [picked, setPicked] = useState<ProviderCard | null>(null)
  const [edition, setEdition] = useState<Edition>('UNLIMITED')
  // No default on purpose: a missed dropdown would attach the card to the wrong comps.
  const [variant, setVariant] = useState<Variant | ''>('')
  const [stamp, setStamp] = useState('')
  const [promo, setPromo] = useState(false)
  const [manual, setManual] = useState(false)
  const [setName_, setSetName] = useState('')
  const [released, setReleased] = useState('')
  const [todayLocal] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const id = data.identification

  async function search(e: FormEvent) {
    e.preventDefault()
    setErr(null)
    setPicked(null)
    setBusy(true)
    try {
      const params = new URLSearchParams({ name, language })
      if (number) params.set('number', number)
      setHits(await api<CatalogHit[]>('GET', `/api/admin/catalog/search?${params}`))
    } catch (e) {
      setErr(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function pick(hit: Pick<CatalogHit, 'externalId'>, proposal?: IdentityProposal) {
    setErr(null)
    try {
      const lang = proposal?.language ?? language
      const card = await api<ProviderCard>('GET', apiPath`/api/admin/catalog/cards/${hit.externalId}?language=${lang}`)
      setManual(false)
      setLanguage(lang)
      setPicked(card)
      // The collector's choices where they made them; what they weren't sure of is for the reviewer to set.
      setEdition(proposal?.edition ?? card.editions[0] ?? 'UNLIMITED')
      setVariant(proposal ? (proposal.variant ?? '') : (card.variants[0] ?? 'NORMAL'))
      setPromo(card.promo)
      setStamp(proposal?.stamp ?? '')
    } catch (e) {
      setErr(message(e))
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      const body = manual
        ? { provider: 'MANUAL', language, edition, variant, stamp, promo, setName: setName_, setReleaseDate: released, number, name, note }
        : { provider: 'TCGDEX', externalId: picked?.externalId, language, edition, variant, stamp, promo, note }
      await api('POST', `${base}/identifications`, body)
      setHits(null)
      setPicked(null)
      setManual(false)
      setVariant('')
      setNote('')
      onChange()
    } catch (e) {
      setErr(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <h2>Identity</h2>
      <CollectorPick orgId={data.orgId} cardId={data.cardId} onUse={(externalId, p) => void pick({ externalId }, p)} />
      <Suggestions orgId={data.orgId} cardId={data.cardId} base={base} confirmedId={id?.catalogCardId ?? null} onChange={onChange} />
      {id ? (
        <div className="identity">
          {id.imageUrl && <img src={`${id.imageUrl}/low.webp`} alt="" />}
          <div>
            <strong>{id.name}</strong> · {id.setName} {id.number} · {id.language.toUpperCase()}
            <div className="muted">
              {[id.edition, id.variant, id.stamp, id.promo ? 'promo' : null, id.rarity, id.setReleaseDate?.slice(0, 4)]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {RISK_LABEL[id.authenticityRisk] && <p className="warn">{RISK_LABEL[id.authenticityRisk]}</p>}
          </div>
        </div>
      ) : (
        <p className="warn">Not identified yet.</p>
      )}

      <details open={!id}>
        <summary>{id ? 'Change identity' : 'Identify'}</summary>
        <form onSubmit={search} className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name as printed, e.g. Metagross δ or Metagross V" aria-label="Name as printed" required />
          <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="No. e.g. 11/113" aria-label="Number" className="narrow" />
          <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
            <option value="en">English</option>
            <option value="ja">Japanese</option>
          </select>
          {!manual && (
            <button type="submit" disabled={busy}>
              Search
            </button>
          )}
          <button
            type="button"
            className="link"
            onClick={() => {
              setManual((m) => !m)
              setVariant('')
            }}
          >
            {manual ? 'Search the catalog instead' : 'Not listed? Enter by hand'}
          </button>
        </form>

        {!manual && hits && hits.length === 0 && <p className="muted">No matches.</p>}
        {!manual && hits && hits.length > 0 && !picked && (
          <div className="hits">
            {hits.map((h) => (
              <button key={h.externalId} type="button" className="hit" onClick={() => pick(h)}>
                {h.imageUrl ? <img src={`${h.imageUrl}/low.webp`} alt="" loading="lazy" /> : <span className="noimg">No image</span>}
                <span>
                  {h.name} · {h.setName ?? h.setId} · {h.number}
                  {h.setTotal != null && `/${h.setTotal}`}
                </span>
              </button>
            ))}
          </div>
        )}

        {(picked || manual) && (
          <form onSubmit={confirm} className="stack">
            {picked && !manual && (
              <p>
                <strong>{picked.name}</strong> · {picked.setName} {picked.number} · {picked.rarity}{' '}
                <span className="muted">{picked.setReleaseDate?.slice(0, 4)}</span>
              </p>
            )}
            {manual && (
              <div className="row">
                <input value={setName_} onChange={(e) => setSetName(e.target.value)} placeholder="Set name" aria-label="Set name" required />
                {/* Required: the release date decides the vintage and recent-chase authenticity flags. */}
                <label>
                  Set released{' '}
                  <DateInput value={released} max={todayLocal} onChange={setReleased} aria-label="Set release date" required />
                </label>
              </div>
            )}
            <div className="row">
              <select value={edition} onChange={(e) => setEdition(e.target.value as Edition)} aria-label="Edition">
                {EDITIONS.map((v) => (
                  <option key={v} value={v}>
                    {v.replace('_', ' ').toLowerCase()}
                    {picked && !picked.editions.includes(v) ? ' (not listed)' : ''}
                  </option>
                ))}
              </select>
              <select value={variant} onChange={(e) => setVariant(e.target.value as Variant)} aria-label="Variant" required>
                {variant === '' && <option value="">Choose a variant</option>}
                {VARIANTS.map((v) => (
                  <option key={v} value={v}>
                    {v.replace('_', ' ').toLowerCase()}
                    {picked && !picked.variants.includes(v) ? ' (not listed)' : ''}
                  </option>
                ))}
              </select>
              <input
                value={stamp}
                onChange={(e) => setStamp(e.target.value)}
                placeholder={picked?.stamps.length ? `Stamp: ${picked.stamps.join(', ')}` : 'Stamp (if any)'}
                aria-label="Stamp"
              />
              <label>
                <input type="checkbox" checked={promo} onChange={(e) => setPromo(e.target.checked)} /> Promo
              </label>
            </div>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" />
            <div>
              <button type="submit" disabled={busy}>
                Confirm identity
              </button>
            </div>
          </form>
        )}
        {err && <p className="error" role="alert">{err}</p>}
      </details>
    </section>
  )
}

/** What automatic recognition read off the front photo, and the catalog cards it matched. */
function Suggestions({
  orgId,
  cardId,
  base,
  confirmedId,
  onChange,
}: {
  orgId: string
  cardId: string
  base: string
  confirmedId: string | null
  onChange: () => void
}) {
  const api = useApi()
  const { data, refreshError, reload, poll } = useLoad(
    () => api<CardIdentificationView>('GET', apiPath`/api/orgs/${orgId}/cards/${cardId}/identification`),
    [api, orgId, cardId],
  )
  const [err, setErr] = useState<string | null>(null)
  const [readingNow, setReadingNow] = useState(false)
  // A reading queued by an upload runs in the background: check every 2 s until it's done.
  usePoll(data?.reading?.status === 'PENDING', poll)

  if (!data || !data.recognition) return null
  const reading = data.reading

  /** Reads while the admin waits; a failed read comes back pending and is retried in the background. */
  async function readAgain() {
    setErr(null)
    setReadingNow(true)
    try {
      await api('POST', `${base}/readings`)
      reload()
    } catch (e) {
      setErr(message(e))
    } finally {
      setReadingNow(false)
    }
  }

  async function confirm(s: CardIdentificationView['suggestions'][number]) {
    setErr(null)
    try {
      const c = s.card
      await api('POST', `${base}/identifications`, {
        provider: c.provider,
        externalId: c.externalId,
        language: c.language,
        edition: c.edition,
        variant: c.variant,
        stamp: c.stamp,
        promo: c.promo,
        // A manual catalog card has no provider record to look up, so it's named by its own fields.
        setName: c.setName,
        number: c.number,
        name: c.name,
        rarity: c.rarity,
        setReleaseDate: c.setReleaseDate,
        note: `Confirmed suggestion (${Math.round(s.confidence * 100)}%)`,
      })
      reload()
      onChange()
    } catch (e) {
      setErr(message(e))
    }
  }

  return (
    <div className="suggestions">
      <RefreshError message={refreshError} onRetry={reload} />
      {!reading && <p className="muted">Not read automatically yet.</p>}
      {reading?.status === 'PENDING' && (
        <>
          <p className="muted">Reading the card…</p>
          {reading.error && <p className="warn small">Last attempt failed, retrying: {reading.error}</p>}
        </>
      )}
      {reading?.status === 'FAILED' && <p className="warn">Couldn't read the card: {reading.error}</p>}
      {reading?.status === 'DONE' && (
        <p className="muted small">
          Read: {reading.name ?? '?'} · {reading.number ?? '?'}
          {reading.setTotal ? `/${reading.setTotal}` : ''} · {reading.language?.toUpperCase() ?? '?'}
          {reading.firstEditionStamp ? ' · 1st Edition stamp' : ''}
          {reading.finish ? ` · ${reading.finish.replace('_', ' ').toLowerCase()}` : ''}
          {reading.copyrightYear ? ` · ©${reading.copyrightYear}` : ''}
          {reading.notes ? ` · ${reading.notes}` : ''}
        </p>
      )}
      {reading?.status === 'DONE' && data.suggestions.length === 0 && <p className="warn">No catalog match for that reading.</p>}
      {data.suggestions.map((s) => {
        const confirmed = s.card.id === confirmedId
        return (
          <div key={s.id} className="suggestion">
            {s.card.imageUrl ? <img src={`${s.card.imageUrl}/low.webp`} alt="" /> : <span className="noimg">No image</span>}
            <div>
              <strong>{s.card.name}</strong> · {s.card.setName} {s.card.number} · {s.card.language.toUpperCase()}
              <div className="muted small">
                {[s.card.edition, s.card.variant, s.card.rarity, s.card.setReleaseDate?.slice(0, 4)].filter(Boolean).join(' · ')}
              </div>
              <div className="small">
                {Math.round(s.confidence * 100)}% · {s.note}
              </div>
            </div>
            {confirmed ? <span className="ok small">Confirmed</span> : <button onClick={() => confirm(s)}>Confirm</button>}
          </div>
        )
      })}
      <button className="link small" onClick={readAgain} disabled={readingNow}>
        {readingNow ? 'Reading…' : 'Read the card again'}
      </button>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  )
}

/** @param onPoll called every 2 s while a provider's answer is open */
export function Predictions({ data, base, onChange, onPoll }: { data: CardCondition; base: string; onChange: () => void; onPoll: () => void }) {
  const api = useApi()
  const [err, setErr] = useState<string | null>(null)
  const open = data.requests.filter((r) => r.status === 'PENDING' || r.status === 'SUBMITTED')
  const failed = data.requests.filter((r) => r.status === 'FAILED')
  const grading = data.enabledProviders.filter((p) => p !== OWN_CENTERING)
  // Providers answer in the background: check every 2 s while a request is open.
  usePoll(open.length > 0, onPoll)

  async function ask() {
    setErr(null)
    try {
      await api('POST', `${base}/prediction-requests`)
      onChange()
    } catch (e) {
      setErr(message(e))
    }
  }

  return (
    <section className="panel">
      <h2>Pre-grading providers</h2>
      {data.enabledProviders.length === 0 ? (
        <p className="muted">No provider is enabled. Enter the distribution by hand below.</p>
      ) : (
        <p className="muted">
          Enabled: {data.enabledProviders.join(', ')}.{' '}
          {grading.length === 0 && 'It only measures centering, so enter the distribution by hand below. '}
          {open.length > 0 ? `Waiting on ${open.map((r) => r.provider).join(', ')}.` : ''}{' '}
          <button className="link" onClick={ask}>
            Ask again
          </button>{' '}
          <button className="link" onClick={onChange}>
            Refresh
          </button>
        </p>
      )}
      {failed.slice(0, 3).map((r) => (
        <p key={r.id} className="warn small">
          {r.provider} failed after {r.attempts} attempt(s): {r.lastError}
        </p>
      ))}
      {data.predictions.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Provider</th>
              <th>Overall</th>
              <th>PSA</th>
              <th>Center</th>
              <th>Corners</th>
              <th>Edges</th>
              <th>Surface</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {data.predictions.map((p) =>
              p.succeeded ? (
                <PredictionRows key={p.id} p={p} />
              ) : (
                <tr key={p.id}>
                  <td>{p.provider}</td>
                  <td colSpan={6} className="warn">
                    {p.error}
                  </td>
                  <td className="muted small">{new Date(p.createdAt).toLocaleString()}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  )
}

/** A provider's sub-grade breakdown for one side, as stored in a prediction's details. */
type SideGrades = { final?: number; centering?: number; corners?: number; edges?: number; surface?: number }

/** A damage tag a provider found, e.g. { name: 'OK', prob: 0.88 }. */
type DamageTag = { name?: string; prob?: number }

/**
 * Measured centering for one side: ratios as PSA writes them (left/right, top/bottom, first number the
 * left or top border's share), or why it wasn't measured.
 */
type SideCentering = { leftRight?: string; topBottom?: string; unmeasured?: string }

function centeringText(side: string, c: SideCentering | undefined) {
  if (c?.unmeasured) return `${side} not measured (${c.unmeasured})`
  if (typeof c?.leftRight === 'string' && typeof c.topBottom === 'string') return `${side} L/R ${c.leftRight}, T/B ${c.topBottom}`
  return null
}

/**
 * One prediction: the overall grade with the front's sub-grades, then the back's when the provider
 * graded it separately, then any damage it flagged. The overall covers both sides and damage, so a low
 * back or a damage tag explains an overall well under the front's sub-grades. Ximilar's centering is
 * still stored but not shown: on real cards it read 42/58 where the borders are nearly even.
 */
function PredictionRows({ p }: { p: Prediction }) {
  const back = p.details?.backGrades as SideGrades | undefined
  const damaged = p.details?.damaged as DamageTag | undefined
  const flagged = damaged?.name != null && damaged.name.toUpperCase() !== 'OK'
  const showCentering = p.provider !== 'XIMILAR'
  const frontCentering = p.details?.frontCentering as SideCentering | undefined
  const backCentering = p.details?.backCentering as SideCentering | undefined
  const centering = showCentering
    ? [centeringText('front', frontCentering), centeringText('back', backCentering)].filter((t) => t != null)
    : []
  const centeringCap = p.details?.psaCenteringCap as number | undefined
  const capFrom = frontCentering?.unmeasured ? 'the back alone ' : backCentering?.unmeasured ? 'the front alone ' : ''
  return (
    <>
      <tr>
        <td>
          {p.provider}
          {back && <span className="muted small"> · front</span>}
        </td>
        <td>{p.overallGrade ?? '–'}</td>
        <td>{p.psaGrade ?? '–'}</td>
        <td>{showCentering ? (p.centering ?? '–') : '–'}</td>
        <td>{p.corners ?? '–'}</td>
        <td>{p.edges ?? '–'}</td>
        <td>{p.surface ?? '–'}</td>
        <td className="muted small">{new Date(p.createdAt).toLocaleString()}</td>
      </tr>
      {back && (
        <tr>
          <td className="muted small">{p.provider} · back</td>
          <td className="muted">{back.final ?? '–'}</td>
          <td />
          <td>{showCentering ? (back.centering ?? '–') : '–'}</td>
          <td>{back.corners ?? '–'}</td>
          <td>{back.edges ?? '–'}</td>
          <td>{back.surface ?? '–'}</td>
          <td />
        </tr>
      )}
      {centering.length > 0 && (
        <tr>
          <td colSpan={8} className="muted small">
            Centering: {centering.join(' · ')}
            {centeringCap != null && ` — ${capFrom}allows PSA ${centeringCap} at best`}
          </td>
        </tr>
      )}
      {damaged?.name != null && (
        <tr>
          <td colSpan={8} className={flagged ? 'warn small' : 'muted small'}>
            Damage check: {damaged.name}
            {damaged.prob != null && ` (${percent(damaged.prob)} sure)`}
            {flagged && ' — this caps the overall grade'}
          </td>
        </tr>
      )}
    </>
  )
}

export function AssessmentPanel({
  data,
  current,
  base,
  onChange,
}: {
  data: CardCondition
  current: Assessment | null
  base: string
  onChange: () => void
}) {
  const api = useApi()
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(OUTCOMES.map((o) => [o, current ? String(Math.round((current.distribution[o] ?? 0) * 1000) / 10) : '0'])),
  )
  const [confidence, setConfidence] = useState<Confidence>(current?.confidence ?? 'C')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [overrideCap, setOverrideCap] = useState(false)

  const total = OUTCOMES.reduce((sum, o) => sum + (Number(values[o]) || 0), 0)
  const totalOk = Math.abs(total - 100) < 0.001
  const cap = data.centeringCap
  const overCap = cap == null ? 0 : OUTCOMES.reduce((sum, o) => sum + (Number(o) > cap ? Number(values[o]) || 0 : 0), 0)

  async function save(e: FormEvent) {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      const distribution: Distribution = Object.fromEntries(OUTCOMES.map((o) => [o, (Number(values[o]) || 0) / 100]))
      await api('POST', `${base}/assessments`, { distribution, confidence, reason, overrideCenteringCap: overCap > 0 && overrideCap })
      onChange()
    } catch (e) {
      setErr(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function rebuild() {
    setErr(null)
    try {
      await api('POST', `${base}/assessments/rebuild`)
      onChange()
    } catch (e) {
      setErr(message(e))
    }
  }

  return (
    <section className="panel">
      <h2>Condition distribution</h2>
      {current ? (
        <>
          <p>
            Version {current.version} · {current.authorType === 'SYSTEM' ? 'system' : 'reviewer'} · median {current.median} ·
            confidence {current.confidence}
          </p>
          {current.reason && <p className="muted">{current.reason}</p>}
          {current.authorType === 'SYSTEM' && (
            <p className="muted small">
              Built from the providers' grades with a spread, a cap on 10 and a floor on U. All of these are starting guesses,
              uncalibrated until returned grades exist to check them against.
              {spreadLine(current.basis) && <> {spreadLine(current.basis)}</>}
            </p>
          )}
          {data.photosChanged && (
            <p className="warn">
              The front or back was retaken since this distribution, so it doesn't count and the card gets no offer. Press
              Ask again to grade the new photos, or enter the distribution by hand.
            </p>
          )}
          {data.providerRetired && !data.photosChanged && (
            <p className="warn">
              This distribution took in Ximilar's grade, which we no longer use, so it doesn't count and the card gets no
              offer. Press Ask again to grade it with CardGrade, or enter the distribution by hand.
            </p>
          )}
          <Bars distribution={current.distribution} />
        </>
      ) : (
        <p className="warn">No distribution yet.</p>
      )}

      <details>
        <summary>Adjust (saves a new version)</summary>
        <form onSubmit={save} className="stack">
          <div className="grades">
            {OUTCOMES.map((o) => (
              <label key={o}>
                <span>{o}</span>
                <input
                  aria-label={`Grade ${o}, percent`}
                  inputMode="decimal"
                  value={values[o]}
                  onChange={(e) => setValues((v) => ({ ...v, [o]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <p className={totalOk ? 'muted small' : 'warn small'}>Total {Math.round(total * 10) / 10}% (must be 100%)</p>
          <div className="row">
            <select value={confidence} onChange={(e) => setConfidence(e.target.value as Confidence)} aria-label="Confidence">
              {(['A', 'B', 'C', 'D'] as Confidence[]).map((c) => (
                <option key={c} value={c}>
                  Confidence {c}
                </option>
              ))}
            </select>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (required)" aria-label="Why" required maxLength={2000} />
          </div>
          {overCap > 0 && (
            <div className="warn small" role="note">
              <p>
                Measured centering allows PSA {cap} at best, and this puts {Math.round(overCap * 10) / 10}% above it.
              </p>
              <label>
                <input type="checkbox" checked={overrideCap} onChange={(e) => setOverrideCap(e.target.checked)} /> The measurement is wrong:
                save above it, with the reason above
              </label>
            </div>
          )}
          <div className="row">
            <button type="submit" disabled={busy || !totalOk || (overCap > 0 && !overrideCap)}>
              Save version
            </button>
            {data.predictions.some((p) => p.succeeded && (p.overallGrade ?? p.psaGrade) != null) && (
              <button type="button" className="link" onClick={rebuild}>
                Rebuild from provider answers instead
              </button>
            )}
          </div>
        </form>
      </details>
      {err && <p className="error" role="alert">{err}</p>}

      {data.assessments.length > 1 && (
        <details>
          <summary>History ({data.assessments.length} versions)</summary>
          <ul className="list">
            {data.assessments.map((a) => (
              <li key={a.id}>
                v{a.version} · {a.authorType.toLowerCase()} · median {a.median} · {a.confidence} ·{' '}
                {new Date(a.createdAt).toLocaleString()}
                {a.reason && <div className="muted small">{a.reason}</div>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function Bars({ distribution }: { distribution: Distribution }) {
  const max = Math.max(...OUTCOMES.map((o) => distribution[o] ?? 0), 0.0001)
  return (
    <div className="bars" role="img" aria-label="Probability per grade">
      {OUTCOMES.map((o) => {
        const p = distribution[o] ?? 0
        const h = Math.max((p / max) * 100, 0.5)
        return (
          <div key={o} className="bar">
            <span className="value small">{p > 0 ? percent(p) : ''}</span>
            {/* An SVG bar, not an inline style: the site's CSP allows no style attributes. */}
            <svg className="fill" viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true">
              <rect x="0" y={100 - h} width="10" height={h} />
            </svg>
            <span className="label">{o}</span>
          </div>
        )
      })}
    </div>
  )
}
