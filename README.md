# Music Track

Ein Rennspiel im Browser. Du wirfst einen Song hinein, das Spiel hört ihn sich an und baut daraus eine Strecke mit Loopings, Sprüngen, Steilkurven und Fassrollen. Derselbe Song ergibt immer dieselbe Strecke, deshalb hat jeder Song seine eigene Bestenliste.

**Spielen:** https://evolving-thoughts.github.io/music-track/

## So wird Musik zur Strecke

| Im Song | Auf der Strecke |
| --- | --- |
| Takt | Jede Kurve schlägt auf einer Eins um, jedes Kunststück beginnt auf einer Eins. Man lenkt im Takt |
| Jeder Schlag | ein Paar Lichtpfosten am Rand, auf der Eins im Refrain ein ganzer Bogen. Sie blitzen, wenn du durchfährst |
| Bassdrum, Snare, Töne | drei Arten von Feldern auf der Straße, genau dort, wo der Schlag im Song sitzt |
| Melodie | ein leuchtendes Band auf der Straße: hohe Töne rechts, tiefe links. Steigt sie, geht es nach rechts und bergauf, fällt sie, nach links und bergab |
| Strophe, Aufbau, Refrain, Pause | fahren sich verschieden und sehen verschieden aus. Kehrt der Refrain wieder, kehren auch seine Kurven und Kunststücke wieder |
| Drop | vorher bergauf, die Straße wird enger, die Bögen kommen dichter, dann der Sprung. Die Landung liegt auf dem Drop, und ein Turbo schiebt an |
| Lautstärke | Tempo des Autos, Härte der Kurven, Publikum |
| Hohe und tiefe Töne | hohe machen die Straße schmal, tiefe machen sie breit |
| Laute Stellen mit viel Bass, helle Stellen, Akkordwechsel, harter Rhythmus | Loopings, Fassrollen, Steilkurven, Wellen und Sprünge |
| Trommelschläge lauter Teile | Sperren, abwechselnd links und rechts. Die Pfeile zeigen auf die freie Seite |
| Tonart und Stimmung | Tageszeit im Stadion |

Jede Stelle der Straße gehört fest zu einer Stelle im Song: Was man hört, ist immer genau das, worüber man gerade fährt. Wie die Musik dabei dem Auto folgt, lässt sich auf der Songseite, in den Einstellungen und beim Fahren mit M umschalten. Strecke, Zeiten und Bestenliste sind in allen drei Fällen gleich.

| Musik beim Fahren | Wirkung |
| --- | --- |
| Folgt dem Auto | Langsamer fahren heißt langsamere Musik, die Tonhöhe bleibt. Erst wenn das Auto fast steht, läuft der Song aus wie eine Platte |
| Wie ein Plattenspieler | Langsamer fahren heißt langsamer und tiefer, rückwärts fahren heißt rückwärts |
| Originaltempo | Der Song behält sein Tempo, kleine Unterschiede gleicht das Spiel aus. Bleibt man hängen, hält der Song den Schlag im Takt fest |

Im Flug läuft der Song ruhig weiter, und zwar so, dass er bei der Landung genau stimmt. Wer sauber fährt, ist ein paar Sekunden vor dem Song im Ziel.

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
| M | Musik umschalten |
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
| `js/tape.js` | Tonband im Audio-Thread: hält den Song auf wenige Millisekunden genau am Auto |
| `js/audio.js` | Musik starten und führen, Geräusche |
| `js/store.js` | Bestzeiten im Browser und in der gemeinsamen Datenbank |
| `js/main.js` | Menü, Rennen, Ergebnis |
| `werkzeug/version.mjs` | vor jedem Veröffentlichen aufrufen: stempelt alle Dateien, damit Browser nie alte und neue mischen |
| `db/schema.sql` | Tabellen und Funktionen der Datenbank (Supabase) |

Wer die Streckenerzeugung in `analysis.js`, `track.js` oder `physics.js` ändert, verändert damit alle Strecken. Alte Bestzeiten passen dann nicht mehr.

Fremde Bausteine und ihre Lizenzen stehen in [LIZENZEN.md](LIZENZEN.md). Die drei Beispielsongs sind eigene Kompositionen für dieses Spiel.
