# Spielregeln

Bidrix setzt das Bietformat „Wer bietet mehr?“ um: Zu jeder Frage gibt es eine geheime, geschlossene Lösungsliste
(meist ein Ranking, z. B. „Nenne die 16 Bundesländer“). Die Teams sammeln zuerst Begriffe, bieten dann gegeneinander,
wie viele sie nennen können, und das Team mit dem Höchstgebot muss sein Gebot beweisen. Drei falsche Begriffe, und die
Gegner bekommen die Punkte.

Diese Seite beschreibt die Regeln aus Spielersicht. Die technische Zustandsmaschine mit allen Kommandos steht in
[game-state-machine.md](game-state-machine.md); die Einstellungen in `packages/shared/src/schemas/game-config.ts`.
Grundlage ist die Beschreibung des Originalformats im PietSmiet-Wiki (Auftrag und Spezifikation §2); Bidrix ist davon
unabhängig, siehe [NOTICE.md](../NOTICE.md).

## Rollen am Tisch

- **Regie** (Moderator oder Administrator) führt die Show: startet Runden, erfasst bei Bedarf Gebote und Begriffe
  stellvertretend, wertet jeden Begriff und kann jederzeit pausieren, korrigieren oder rückgängig machen.
- **Spieler** treten per Raumcode bei, führen eine private Liste und (im Teammodus) eine gemeinsame Teamliste, bieten
  und reichen im Beweis Begriffe ein.
- **Präsentation** und **Zuschauer** sehen nur, was öffentlich ist.

## Teams oder jeder für sich

- **Teammodus** (Standard): Eine Seite ist ein Team. Ein neuer Raum hat zwei Teams; es sind 2–8 Teams mit je bis zu
  8 Mitgliedern möglich. Spieler wählen ihr Team selbst (`teamSelection: 'players'`, Standard) oder die Regie ordnet
  zu (`'host'`). Jedes Teammitglied darf bieten und Begriffe einreichen; Punkte gehören dem Team.
- **Einzelmodus:** Jeder Spieler ist eine eigene Seite. Mindestens zwei Spieler.

**Ohne Gerät spielen.** Teams dürfen leer sein: Die Regie kann zwei Teams anlegen und das ganze Spiel stellvertretend
führen (mündlich vor Ort oder auf Discord). Im Einzelmodus (und auf Wunsch auch im Teammodus) legt die Regie dafür **Gastspieler** an, die kein Gerät
haben und nur über die Regie handeln.

**Während des Spiels** sind die Seiten ab dem Start festgelegt: keine Teams mehr anlegen oder löschen, Umbenennen und
Farbe ändern bleibt möglich. Die Regie kann Spieler zwischen Teams verschieben; Punkte bleiben beim Team. Wer im
Teammodus später beitritt, wählt ein Team bzw. wird zugeordnet (mit `allowLateJoin`, Standard an). Im Einzelmodus ist
ein Beitritt nach dem Start nicht möglich.

## Ablauf einer Runde

1. **Vorbereitung** – Die Regie sieht die nächste Frage samt Lösungen; Spieler noch nicht. Die Regie kann die Frage
   überspringen.
2. **Einführung** – Frage, Kategorie, Beschreibung, Hinweise und die **Länge der Lösungsliste** („Top 30“, mit
   `showAnswerCount`, Standard an) werden öffentlich. Die Listen der neuen Runde sind leer und bearbeitbar.
3. **Überlegungszeit** – Standard **300 s** (30–1800 s oder unbegrenzt; eine Frage kann eine eigene Zeit mitbringen).
   Jeder notiert Begriffe in seiner privaten Liste, Teams zusätzlich in der Teamliste. Seiten können „fertig“ melden;
   mit `autoEndThinking` endet die Phase, sobald alle Seiten mit einem Mitglied mit Gerät fertig sind.
4. **Bieten** – siehe unten. Die Gebotshistorie ist für alle sichtbar.
5. **Beweisen** – die Seite mit dem Höchstgebot nennt Begriffe, die Regie wertet sie.
6. **Auflösung** – Das Ergebnis wird gebucht und angezeigt; die Regie deckt die übrigen Lösungen einzeln oder alle
   auf (ohne Punkte).
7. **Zwischenstand** – danach die nächste Runde oder das Spielende.

Die Regie kann eine Runde vor dem Beweis ohne Wertung beenden und eine Runde **wiederholen**: Die Punkte der Runde werden
dann zurückgebucht und dieselbe Frage beginnt neu.

## Bieten

- Die **eröffnende Seite** wechselt standardmäßig jede Runde (`openerRule: 'rotate'`); Varianten: niedrigster
  Punktestand, zufällig oder die Regie wählt.
- Die Eröffnung braucht ein Gebot von mindestens `minBid` (Standard 1) – sie kann nicht passen.
- Danach ist reihum die nächste noch bietende Seite am Zug und **erhöht** (um mindestens `bidIncrement`, Standard 1)
  oder **passt**. Wer passt, scheidet für diese Runde aus dem Bieten aus.
- Die Bietphase endet, sobald nur noch die Seite mit dem Höchstgebot übrig ist, oder sofort, wenn das Gebot die
  **Obergrenze** erreicht (Standard: Länge der Lösungsliste; Variante „unbegrenzt“ mit der technischen Grenze 1000).
- Optional gibt es eine Bietzeit je Zug (`bidSeconds`, Standard aus, 5–300 s). Läuft sie ab, passt die Seite
  (`bidTimeoutBehavior: 'pass'`) bzw. die Regie entscheidet (`'manual'` und immer bei der Eröffnung).
- Die Regie kann Gebote und Pässe stellvertretend erfassen, die Bietphase mit dem aktuellen Höchstgebot schließen oder
  direkt einen **Zuschlag** erteilen („Team X zu N“, jedes Gebot bis zur Obergrenze).

Ist die Lösungsliste verdeckt (`showAnswerCount` aus) und die Obergrenze die Listenlänge, sehen Spieler keine
Obergrenze; ein zu hohes Gebot wird ohne Nennung der Zahl abgelehnt. Eine solche Ablehnung (oder das automatische Ende
der Bietphase bei Erreichen der Obergrenze) verrät allerdings, wie lang die Liste höchstens ist.

## Beweisen

- Die Mitglieder der Bieterseite reichen Begriffe digital ein – aus ihrer privaten Liste, der Teamliste oder frei.
  Eingereichte, noch ungewertete Begriffe sehen nur die Regie und die eigene Seite. Alternativ erfasst die Regie
  mündlich genannte Begriffe.
- Die Regie wertet jeden Begriff:
  - **richtig** – die Lösung wird für alle aufgedeckt, Fortschritt +1,
  - **falsch** – ein **Kreuz**,
  - **doppelt** (Lösung schon aufgedeckt) – keine Wirkung; Variante `duplicateIsStrike`: ein Kreuz.
- Der Server schlägt passende Lösungen vor (siehe unten), wertet aber **nie automatisch**.
- Fortschritt „richtig / Gebot“ und Kreuze „x / `maxStrikes`“ sind für alle sichtbar.
- **Erfolg**, sobald die richtigen Begriffe das Gebot erreichen (Standard: die Runde endet sofort; Variante: weiter, bis
  die Regie beendet).
- **Misserfolg** bei `maxStrikes` Kreuzen (Standard 3, 1–10) oder bei Ablauf der optionalen Beweiszeit
  (`proofSeconds`, Standard aus; Variante: die Regie entscheidet).
- Die Regie kann Kreuze manuell setzen und entfernen und den Beweis jederzeit als Erfolg oder Misserfolg beenden.

Mit `showWrongAnswersPublicly` (Standard an) sehen alle den Text falscher und doppelter Begriffe; sonst nur das Urteil.
Richtige Begriffe erscheinen öffentlich immer nur als aufgedeckte Lösung, nie im eingereichten Wortlaut.

## Wertung

| Ergebnis   | Standard                                                                                                            | Varianten                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Erfolg     | Bieter erhält das Gebot (`successPoints: 'bid'`)                                                                    | `bid_plus_extra`: Gebot plus weitere richtige Begriffe                                 |
| Misserfolg | `failurePoints: 'auto'`: Teammodus → jede andere Seite das volle Gebot; Einzelmodus → jede andere Seite ⌊Gebot / 2⌋ | `opponents_full`, `opponents_half`, `none`, `bidder_minus` (Bieter verliert das Gebot) |

„Andere Seiten“ sind alle übrigen Seiten der Runde. Der Punktestand ist die Summe aller Buchungen: Ergebnisse der
Runden, Korrekturen der Regie (mit Begründung), Gegenbuchungen bei Undo und Rundenwiederholung. Seiten mit gleicher
Punktzahl teilen sich den Platz.

## Spielende und Gleichstand

Standard sind **3 Runden** (1–30, begrenzt durch die Zahl der Fragen). Fragen werden in der gewählten Reihenfolge
gespielt; übersprungene Fragen gelten als verbraucht.

- `tieBreak: 'shared'` (Standard): Bei Gleichstand auf Platz 1 gibt es mehrere Sieger.
- `tieBreak: 'tiebreak_round'`: Liegen nach der letzten regulären Runde mehrere Seiten gleichauf vorn und gibt es noch
  eine ungespielte Frage, folgt eine **Stechrunde** nur für diese Seiten; besteht der Gleichstand weiter, folgt die
  nächste, solange Fragen übrig sind. Gehen die Fragen aus, teilen sich die Führenden den Sieg.

Die Führenden werden aus allen Seiten nach Punkten bestimmt – auch aus Seiten ohne Mitglieder (leeres Team, Seite eines
entfernten Einzelspielers), denn Punkte gehören der Seite. Eine solche Seite spielt die Stechrunde mit; die Regie handelt
für sie stellvertretend oder legt den Ausgang per Zuschlag und Beweisende fest.

### Fragen auswählen und mischen

Beim Anlegen eines Raums (und in der Lobby über `PATCH /api/rooms/{id}`) lassen sich die Fragen des Sets auswählen
und ordnen:

- `questionIds` – geordnete Liste von Fragen-IDs aus der veröffentlichten Set-Version
  (`GET /api/question-sets/{id}/published-questions`). `null` (Standard) heißt: alle Fragen in Set-Reihenfolge.
  Die IDs müssen aus dem Set stammen, jede Frage darf nur einmal vorkommen, und es braucht **mindestens so viele
  Fragen wie Runden**. Fragen darüber hinaus sind Ersatz für übersprungene Runden und für Stechrunden.
- `shuffleQuestions` – mischt die (gewählten) Fragen beim Spielstart. Der Zufall kommt aus dem Kontext der Engine;
  der Seed wird als `questionSeed` im Spielzustand gespeichert, sodass Wiederherstellung und Undo nie neu würfeln.

Bearbeiten eines Sets vergibt neue Fragen-IDs. Ein Raum mit Auswahl spielt deshalb die neueste veröffentlichte Version,
die noch alle gewählten Fragen enthält; ein Wechsel des Sets setzt die Auswahl auf „alle Fragen“ zurück.

## Antwortlisten

| Liste         | Wer liest und schreibt          | Umfang                             |
| ------------- | ------------------------------- | ---------------------------------- |
| Private Liste | nur der Spieler selbst          | bis 200 Einträge, je 1–200 Zeichen |
| Teamliste     | nur die Mitglieder dieses Teams | bis 300 Einträge, je 1–120 Zeichen |

- `listMode` wählt die Listen: `private_and_team` (Standard), `team_only` oder `private_only`. Im Einzelmodus gibt es
  keine Teamliste.
- Bearbeitbar in Einführung und Überlegungszeit. Danach sind die Listen mit `lockNotesAfterThinking` (Standard an) für
  neue Einträge gesperrt; Einträge als „verwendet“ abhaken bleibt möglich. Wird ein Begriff aus einer Liste im Beweis
  als richtig oder doppelt gewertet, hakt der Server ihn ab.
- Mit Beginn jeder neuen Runde (Einführung) sind die Listen leer.
- Die Teamliste wird live synchronisiert; gleichzeitige Änderungen entscheidet die Reihenfolge am Server (der letzte
  Schreibvorgang je Eintrag gewinnt). Wer das Team wechselt, verliert sofort den Zugriff auf die alte Teamliste.
- Weder Regie noch Zuschauer, Präsentation oder andere Teams sehen private Listen oder fremde Teamlisten.

## Antworterkennung

Der Server vergleicht einen Begriff mit Lösungen und Aliassen: Groß-/Kleinschreibung, Satzzeichen und mehrfache
Leerzeichen zählen nicht, Umlaute werden zusätzlich gefaltet (ä → ae, ß → ss). Fragensets dürfen deshalb keine zwei
Antworten enthalten, deren Text oder Aliasse nach dieser Faltung gleich sind. Ein sicherer Treffer wird der Regie
vorausgewählt, ähnliche Schreibweisen (Ähnlichkeit ab `fuzzyThreshold`, Standard 0,8) erscheinen als Vorschläge.
**Es wird nie automatisch gewertet** – die Regie bestätigt jede Entscheidung.

## Mitspielen, Verbindung und Pausen

- **Beitritt:** per Raumcode (6 Zeichen), QR-Code oder Link, optional mit PIN. Ein gesperrter oder voller Raum nimmt
  niemanden auf. Höchstzahl Spieler je Raum: `maxPlayers` (Standard 16, begrenzt durch `MAX_PLAYERS_PER_ROOM` der
  Instanz, Standard 12); Gastspieler zählen mit.
- **Verbindungsabbruch:** Neuladen oder erneutes Öffnen im selben Browser stellt die Identität wieder her (Cookie);
  Listen bleiben erhalten. Ein zweiter Tab übernimmt die Verbindung, der ältere wird getrennt. Das Spiel wartet auf
  niemanden: Ist eine Seite am Zug, deren Spieler offline sind, läuft ggf. ihre Bietzeit ab, oder die Regie handelt.
- **Pause:** Die Regie kann jederzeit pausieren; Timer frieren mit ihrer Restzeit ein. Startet der Server neu, werden
  Spiele in der Überlegungszeit und Spiele mit laufendem Timer automatisch pausiert; die Regie setzt sie fort.
- **Rückgängig:** Die Regie kann Gebote, Urteile und andere Schritte rückgängig machen (bis zu 50). Rundenwechsel,
  Spielstart, Spielende und Abbruch lassen sich nicht zurücknehmen. Details:
  [game-state-machine.md](game-state-machine.md#undo).

## Alle Spieleinstellungen

| Einstellung                | Standard           | Bereich / Werte                                                    |
| -------------------------- | ------------------ | ------------------------------------------------------------------ |
| `teamMode`                 | `teams`            | `teams`, `solo`                                                    |
| `rounds`                   | 3                  | 1–30                                                               |
| `thinkingSeconds`          | 300                | 30–1800 oder unbegrenzt (`null`)                                   |
| `bidSeconds`               | aus (`null`)       | 5–300 oder aus                                                     |
| `bidTimeoutBehavior`       | `pass`             | `pass`, `manual`                                                   |
| `proofSeconds`             | aus (`null`)       | 30–1800 oder aus                                                   |
| `proofTimeoutBehavior`     | `fail`             | `fail`, `manual`                                                   |
| `openerRule`               | `rotate`           | `rotate`, `lowest_score`, `random`, `host`                         |
| `minBid`                   | 1                  | 1–100                                                              |
| `bidIncrement`             | 1                  | 1–10                                                               |
| `maxBid`                   | `answer_count`     | `answer_count`, `unlimited`                                        |
| `maxStrikes`               | 3                  | 1–10                                                               |
| `duplicateIsStrike`        | aus                | an/aus                                                             |
| `endProofAtTarget`         | an                 | an/aus                                                             |
| `successPoints`            | `bid`              | `bid`, `bid_plus_extra`                                            |
| `failurePoints`            | `auto`             | `auto`, `opponents_full`, `opponents_half`, `none`, `bidder_minus` |
| `listMode`                 | `private_and_team` | `private_and_team`, `team_only`, `private_only`                    |
| `teamSelection`            | `players`          | `players`, `host`                                                  |
| `autoEndThinking`          | aus                | an/aus                                                             |
| `lockNotesAfterThinking`   | an                 | an/aus                                                             |
| `showAnswerCount`          | an                 | an/aus                                                             |
| `showWrongAnswersPublicly` | an                 | an/aus                                                             |
| `tieBreak`                 | `shared`           | `shared`, `tiebreak_round`                                         |
| `maxPlayers`               | 16                 | 1–64, höchstens `MAX_PLAYERS_PER_ROOM`                             |
| `allowLateJoin`            | an                 | an/aus (im Einzelmodus nach dem Start nie)                         |
| `fuzzyThreshold`           | 0,8                | 0,5–1                                                              |
| `questionIds`              | alle               | 1–500 Fragen-IDs des Sets, ≥ `rounds`                              |
| `shuffleQuestions`         | aus                | an/aus                                                             |

Die Standardwerte neuer Räume kann ein Administrator unter **Verwaltung → Instanz** ändern (Spielvorgaben); jede
Moderation kann sie je Raum anpassen. Fragen können eine eigene Überlegungszeit mitbringen (`thinkingSeconds` im
[Fragenset-Format](question-set-format.md)); sie hat Vorrang vor der Raumeinstellung.
