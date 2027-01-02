import { ApiError, apiPath, StorageError, uploadToStorage, useApi, waitingPhotos, type PhotoView, type Side, type UploadSlot } from '../api'
import { message } from '../format'

type Api = ReturnType<typeof useApi>

/** The step an upload is on, named so a slow phone upload doesn't look stuck (review finding 13). */
export type UploadStep = 'UPLOADING' | 'CHECKING'
export const STEP_WORDS: Record<UploadStep, string> = {
  UPLOADING: 'Uploading…',
  CHECKING: 'Checking focus and glare…',
}

/** One photo to send. @property photoId set once it's in storage: only the check is left, and asking for that twice is safe */
export type Shot = { side: Side; file: File; photoId?: string }

/** Sends one photo of a card's side and has it checked; says each step as it starts. Carries on where a failed try got to. */
export async function uploadPhoto(api: Api, orgId: string, cardId: string, shot: Shot, onStep: (step: UploadStep) => void) {
  const { side, file } = shot
  // It takes the place of any earlier try at the same side.
  for (const [other, card] of waitingPhotos) if (card === cardId && (other as Shot).side === side) waitingPhotos.delete(other)
  waitingPhotos.set(shot, cardId)
  if (!shot.photoId) shot.photoId = await store(api, orgId, cardId, side, file, onStep)
  onStep('CHECKING')
  const checked = await api<PhotoView>('POST', apiPath`/api/orgs/${orgId}/photos/${shot.photoId}/confirm`)
  waitingPhotos.delete(shot)
  return checked
}

async function store(api: Api, orgId: string, cardId: string, side: Side, file: File, onStep: (step: UploadStep) => void) {
  onStep('UPLOADING')
  const slot = await api<UploadSlot>('POST', apiPath`/api/orgs/${orgId}/cards/${cardId}/photos`, {
    side,
    // Some browsers leave the type blank for a format they don't know: the API's answer says what to do.
    contentType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
  })
  await uploadToStorage(slot, file)
  return slot.photoId
}

/** Photos that didn't get through, kept so the seller needn't take them again: many phones don't save a photo taken here. */
export type FailedUpload = { side: Side; message: string; /** What's left to send, this one first; empty when sending it again can't help. */ left: Shot[] }

/** A failed upload of the first of {@code left}. A refused photo isn't sent again; a dropped connection, a busy server or an expired slot is. */
export function failedUpload(err: unknown, left: Shot[]): FailedUpload {
  const again = !(err instanceof ApiError) || err instanceof StorageError || err.status >= 500 || [401, 403, 408, 429].includes(err.status)
  const kept = again ? left : left.slice(1)
  const cardId = waitingPhotos.get(left[0])
  waitingPhotos.delete(left[0])
  if (cardId) for (const shot of kept) waitingPhotos.set(shot, cardId)
  return { side: left[0].side, message: message(err), left: kept }
}

/** Forgets a card's photos still to send: the seller left its page, so they're gone, and logging in loses nothing more. */
export function dropWaitingPhotos(cardId: string) {
  for (const [shot, card] of waitingPhotos) if (card === cardId) waitingPhotos.delete(shot)
}

/** From the page that made the card to the card's own page, which takes the retry. In memory only: a file can't go in a link. */
export const failedOnNewCard = new Map<string, FailedUpload>()

/** The two files of a two-photo choice, else null. */
export function pairOf(list: FileList | null | undefined): [File, File] | null {
  return list && list.length >= 2 ? [list[0], list[1]] : null
}
