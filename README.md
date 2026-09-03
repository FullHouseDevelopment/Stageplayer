# Stageplay

Live theatre audio · Live-Audio für Theater

[English](#english) · [Deutsch](#deutsch)

---

## English

Play cues without the phone sleeping, ringing, or killing playback mid-scene.

The app runs in a local browser and as an **Android APK**. For rehearsals and shows, install the APK: copy it onto the device and sideload it (allow installs from that source).

### Android APK

[**Download Stageplay.apk**](https://github.com/beverton/Stageplayer/releases/latest/download/Stageplay.apk) · [All releases](https://github.com/beverton/Stageplayer/releases/latest)

1. Download the APK from the latest GitHub Release and copy it to the phone (USB, Drive, mail).
2. Open it and install. Android may ask for permission to install from this source.
3. The first time you turn on **Show mode**, grant Do Not Disturb access so calls and banners stay quiet while **music still plays**.

To build the APK you need a JDK with `javac` (a JRE is not enough):

```bat
build-apk.bat
```

That syncs the web assets, builds debug, and copies the result to `Stageplay.apk` in the project root (the file is not stored in git; each published build is attached to a [GitHub Release](https://github.com/beverton/Stageplayer/releases)).

### Run on a computer

Python on your PATH, then double-click `start.bat`. It starts a local server at [http://127.0.0.1:8765/](http://127.0.0.1:8765/) and opens the browser.

### What it does

- **Playlist:** mp3, wav, flac, ogg. Title, cue keyword, drag to reorder.
- **Play / Pause:** toggle on the track. Hold to restart from In. Volume in dB, with a live meter.
- **In / Out:** start and end on the waveform, loop with an optional pass limit, fade in/out, then stop or go to the next track.
- **Waveform:** zoom, fit selection, snap to transients with `<` `>`. During playback the playhead stays centred and the wave scrolls.
- **Saved playlists:** named lists in IndexedDB, including in the APK, with no cloud.

### Why Show mode exists

In the house the device should do **only** cue audio. Show mode keeps that stable:

- **Screen on** — no lock screen in the middle of a scene.
- **Quiet hold tone (inaudible, very low)** — the system treats audio as still running instead of suspending the app after silence.
- **Do Not Disturb (Android)** — notifications and calls stay out of the way; **media volume stays audible** so tracks are not muted with everything else.

Without Show mode, Android or the browser can interrupt playback when the screen goes off or a notification appears. Turn it on before the show, off afterwards.

### Options

Under **Optionen**, set transient-detection sensitivity and the ±dB button step.

---

## Deutsch

Cues abspielen, ohne dass das Handy zwischendurch einschläft, klingelt oder die Wiedergabe stoppt.

Die App läuft im Browser (lokal) und als **Android-APK**. Für die Probe ist die APK der direkte Weg: Datei aufs Gerät legen und installieren (unbekannte Quellen / Sideload erlauben).

### Android-APK

[**Stageplay.apk herunterladen**](https://github.com/beverton/Stageplayer/releases/latest/download/Stageplay.apk) · [Alle Releases](https://github.com/beverton/Stageplayer/releases/latest)

1. APK vom neuesten GitHub-Release laden und aufs Handy kopieren (USB, Drive, Mail).
2. Öffnen und installieren. Android fragt ggf. nach der Erlaubnis, Apps aus dieser Quelle zu installieren.
3. Beim ersten **Showmodus** die Rechte für Nicht-Stören erlauben, damit Anrufe und Banner stumm bleiben, Musik aber weiterläuft.

Zum Erzeugen der APK (JDK mit `javac`, nicht nur JRE):

```bat
build-apk.bat
```

Das synchronisiert die Web-Assets, baut Debug und kopiert das Ergebnis nach `Stageplay.apk` im Projektroot (die Datei liegt nicht im Git; veröffentlichte Builds hängen am [GitHub-Release](https://github.com/beverton/Stageplayer/releases)).

### Am Rechner starten

Python im PATH, dann `start.bat` doppelklicken. Es startet ein lokales Server unter [http://127.0.0.1:8765/](http://127.0.0.1:8765/) und öffnet den Browser.

### Was die App kann

- **Playlist:** mp3, wav, flac, ogg. Titel, Cue-Stichwort, Reihenfolge per Ziehen.
- **Play / Pause:** Umschalten am Track. Halten startet von In. Lautstärke in dB, inkl. Live-Pegel.
- **In / Out:** Start und Ende auf der Waveform, Loop mit optionaler Durchlaufgrenze, Fade in/out, danach Stop oder nächster Track.
- **Waveform:** Zoom, Selektion einpassen, Transienten mit `<` `>` anfahren. Beim Abspielen bleibt der Playhead mittig, die Welle läuft durch.
- **Playlists speichern:** benannte Listen in IndexedDB, auch in der APK ohne Cloud.

### Wofür Showmodus gut ist

Im Saal soll das Gerät **nur** die Cue-Musik machen und sonst nichts. Showmodus hält dafür den Betrieb stabil:

- **Bildschirm an** — kein Sperrbildschirm mitten in der Szene.
- **Leiser Dauerton (unhörbar tief)** — das System behandelt Audio als „läuft noch“, statt die App nach Stille einzuschläfern.
- **Nicht stören (Android)** — Nachrichten und Anrufe stören nicht; **Medienlautstärke bleibt hörbar**, damit die Tracks nicht mit stummgeschaltet werden.

Ohne Showmodus kann Android oder der Browser die Wiedergabe unterbrechen, sobald der Bildschirm aus ist oder eine Benachrichtigung kommt. Vor der Vorstellung einmal einschalten, nach der Vorstellung wieder aus.

### Optionen

Unter **Optionen** liegt die Empfindlichkeit der Transientenerkennung und die Schrittweite der ±dB-Taster.
