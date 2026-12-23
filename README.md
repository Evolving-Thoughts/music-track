# Music Track

Ein Rennspiel im Browser. Du wirfst einen Song hinein, das Spiel hört ihn sich an und baut daraus eine Strecke mit Loopings, Sprüngen, Steilkurven und Fassrollen. Derselbe Song ergibt immer dieselbe Strecke, deshalb hat jeder Song seine eigene Bestenliste.

**Spielen:** https://evolving-thoughts.github.io/music-track/

## So wird Musik zur Strecke

| Im Song | Auf der Strecke |
| --- | --- |
| Takt | Abstand der Noten und Querlinien, jede Figur dauert ganze Takte |
| Tempo und Lautstärke | Grundtempo des Autos |
| Tiefe Töne, viel Bass | breite Straße |
| Hohe Töne | schmale Straße |
| Melodie steigt oder fällt | die Straße steigt oder fällt, die Noten liegen weiter rechts oder links |
| Drop | Anstieg, dann der große Sprung oder Sturzflug |
| Laute Stellen mit viel Bass | Loopings |
| Helle Stellen | Fassrollen |
| Akkordwechsel | Steilkurven |
| Harter Rhythmus | Sprünge |
| Die Eins in lauten Teilen | Sperren vom Rand her. Die Pfeile zeigen auf die freie Seite |
| Tonart und Stimmung | Farben und Tageszeit |

Die Musik folgt dem Auto: Wer schneller fährt als geplant, hört den Song etwas schneller, die Tonhöhe bleibt gleich. Wer im Takt bleibt, kommt genau mit dem Song ins Ziel.

## Steuerung

| Taste | Wirkung |
| --- | --- |
| W oder Pfeil hoch | Gas |
| A, D oder Pfeile | Lenken |
| S oder Pfeil runter | Bremsen, im Stand rückwärts |
| Gas, Lenken und kurz Bremse (oder Leertaste) | Driften, solange du lenkst. Ein langer, sauberer Drift gibt beim Loslassen Schub |
| Bremse im Flug | Stellt das Auto gerade, damit es auf allen vier Rädern landet |
| R | zurück zum letzten Checkpoint |
| Rücktaste oder Entf | Rennen neu starten |
| C | Kamera wechseln |
| F | Vollbild |
| Esc | Pause |

Gamepads und Touch-Bedienung gehen auch.

## Gegen Freunde fahren

Auf der Songseite steht „Link zu dieser Strecke kopieren“. Wer den Link öffnet, sieht die Bestenliste, wählt seine eigene Datei desselben Songs aus und fährt gegen die Geister der anderen. Die Datei muss nicht identisch sein: Das Spiel erkennt dieselbe Aufnahme auch in anderer Qualität oder mit anderem Vorlauf.

Songs müssen als Datei vorliegen (MP3, M4A, FLAC, WAV, OGG). Spotify und andere Streaming-Dienste geben den Ton nicht an fremde Programme heraus.

## Was gespeichert wird

* Die Tondatei bleibt auf dem eigenen Rechner und wird nie hochgeladen.
* Öffentlich sichtbar sind Songtitel, Spielername, Zeiten und der gefahrene Weg (Geist), sobald jemand mit dem Song losfährt oder den Link teilt.
* Ein Konto gibt es nicht. Wer auf einem zweiten Rechner weiterspielen will, kopiert den Spieler-Code aus den Einstellungen. Der Code ist wie ein Passwort und gehört niemand anderem gezeigt.

## Technik

Reine statische Seite ohne Bauschritt: `index.html`, `css/`, `js/`. Lokal starten mit `python3 -m http.server` im Ordner.

| Datei | Aufgabe |
| --- | --- |
| `js/analysis.js` | Song in einen ganzzahligen Bauplan umrechnen, Fingerabdruck |
| `js/dmath.js` | Rechenfunktionen, die in jedem Browser bitgenau dasselbe liefern |
| `js/decode.js`, `js/worker.js` | Dateien lesen, im Hintergrund rechnen |
| `js/track.js` | Bauplan in Strecke übersetzen |
| `js/physics.js` | Fahrphysik und Computerfahrer für die Platin-Zeit |
| `js/world.js`, `js/car.js` | 3D-Darstellung |
| `js/audio.js` | Musik an das Auto koppeln, Geräusche |
| `js/store.js` | Bestzeiten im Browser und in der gemeinsamen Datenbank |
| `js/main.js` | Menü, Rennen, Ergebnis |
| `werkzeug/version.mjs` | vor jedem Veröffentlichen aufrufen: stempelt alle Dateien, damit Browser nie alte und neue mischen |
| `db/schema.sql` | Tabellen und Funktionen der Datenbank (Supabase) |

Wer die Streckenerzeugung in `analysis.js`, `track.js` oder `physics.js` ändert, verändert damit alle Strecken. Alte Bestzeiten passen dann nicht mehr.

Fremde Bausteine und ihre Lizenzen stehen in [LIZENZEN.md](LIZENZEN.md). Die drei Beispielsongs sind eigene Kompositionen für dieses Spiel.
