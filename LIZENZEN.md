# Fremde Bausteine

| Baustein | Version | Lizenz | Wo |
| --- | --- | --- | --- |
| [three.js](https://github.com/mrdoob/three.js) | 0.186.1 | MIT | `vendor/three.min.js` |
| [mpg123-decoder](https://www.npmjs.com/package/mpg123-decoder) | 1.0.3 | MIT, enthält [mpg123](https://mpg123.de) unter LGPL 2.1 | `vendor/decoders.min.js` |
| [@wasm-audio-decoders/flac](https://www.npmjs.com/package/@wasm-audio-decoders/flac) | 0.2.12 | MIT, enthält [libFLAC](https://github.com/xiph/flac) unter BSD | `vendor/decoders.min.js` |
| [@wasm-audio-decoders/common](https://www.npmjs.com/package/@wasm-audio-decoders/common) | 9.0.7 | MIT | `vendor/decoders.min.js` |
| [codec-parser](https://www.npmjs.com/package/codec-parser) | 2.5.0 | LGPL 3.0 oder neuer | `vendor/decoders.min.js` |
| [Saira](https://github.com/Omnibus-Type/Saira) | variabel | SIL Open Font License | `fonts/` |

Alle Bausteine sind unverändert. Die Lizenztexte liegen in `vendor/lizenzen/` und `fonts/LICENSE-Saira.txt`.

## Dateien in `vendor/` selbst bauen

Die beiden Dateien sind nur zusammengefasst und verkleinert. Wer eine Bibliothek austauschen möchte, baut sie so neu:

```sh
cd vendor/bauen
npm install
npm run build
```
