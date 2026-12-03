/** Playback voices offered per part. Names match the General MIDI soundfont set. */
export const INSTRUMENTS = [
  { id: 'choir_aahs', label: 'Choir “aah”', program: 52 },
  { id: 'voice_oohs', label: 'Voice “ooh”', program: 53 },
  { id: 'acoustic_grand_piano', label: 'Piano', program: 0 },
  { id: 'church_organ', label: 'Church organ', program: 19 },
  { id: 'string_ensemble_1', label: 'Strings', program: 48 },
  { id: 'flute', label: 'Flute', program: 73 },
  { id: 'clarinet', label: 'Clarinet', program: 71 },
  { id: 'trumpet', label: 'Trumpet', program: 56 },
] as const;

export function gmProgram(id: string): number {
  return INSTRUMENTS.find((i) => i.id === id)?.program ?? 52;
}
