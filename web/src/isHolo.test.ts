import { describe, expect, it } from 'vitest'
import { isHolo } from './cardPick'

describe('isHolo', () => {
  it.each(['Gengar · Skyridge H09 · Holo', 'Pikachu · Reverse holo', 'Mew, holofoil'])('says yes to %s', (label) => expect(isHolo(label)).toBe(true))
  it.each(['Pikachu · Base Set 58/102 · Non-holo', 'Pikachu nonholo', 'Eevee 133', 'Alcoholo', "Holon's Castform · EX Holon Phantoms 44/110 · Non-holo", 'Pikachu · EX Holon Phantoms 79/110'])('says no to %s', (label) => expect(isHolo(label)).toBe(false))
})
