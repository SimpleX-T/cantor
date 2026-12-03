# Cantor

Tonic sol-fa composition studio. Type sol-fa per part, hear every voice (alone or together), and get a proper staff score, live.

```
bun install
bun run dev      # http://localhost:5173
bun run test     # engine tests (parser, pitch, ties/triplets, exports, harmony, .cantor)
bun run build
```

## Deploy & Mobile

- **Web (Vercel)**: `vercel.json` is configured for Bun/Vite SPA builds (`vercel --prod` or connect the repo in Vercel).
- **Android & iOS (Capacitor)**:
  - `bun run cap:sync` — rebuild web assets and sync into `android/` and `ios/`
  - `bun run cap:android` — open Android Studio (or run `ANDROID_HOME=$HOME/Android/Sdk ./android/gradlew -p android assembleDebug`)
  - `bun run cap:ios` — open Xcode (on macOS with CocoaPods)
  - Native builds share exported files (`.cantor`, `.musicxml`, `.mid`, `.abc`, `.solfa.txt`) via the OS share sheet and register `.cantor` files to open directly in Cantor.

## Writing sol-fa

| Type | Means |
|---|---|
| `d r m f s l t` | doh … te |
| `d'` / `d,` | octave above / below |
| `d :r :m :f` | one note per beat (`!` and `;` also work as separators) |
| `-` | hold the previous note |
| `d.r` · `d.r.m` · `d,r.m,f` · `d.,r` | halves · triplet · quarters · dotted |
| blank | rest |
| `fe se de re le` / `ta ma ra lo` | sharpened / flattened |
| lyrics `mer-cy oh _` | `-` joins syllables, `_` holds a syllable over the next note |

Tenor and bass sound an octave below what's written by default (click the part letter to change).

## Layout

- `src/core/` — pure engine, no DOM: parser, pitch, timeline, notation (ties/tuplets), ABC, MusicXML, MIDI, harmony/voice-leading analysis, plain-text format. Fully tested.
- `src/audio/engine.ts` — Web Audio lookahead scheduler, sampled GM voices (smplr) with synth fallback.
- `src/state/store.ts` — document + undo history + prefs (zustand), autosaved locally.
- `src/ui/` — sol-fa grid, staff view (abcjs), transport/mixer, insights.
