# Safar Saathi

A companion for train journeys: an Android app that follows your trip with the phone's GPS and writes down the time at every station on the way — where the train stopped, for how long, and which stations it passed without stopping.

The app works without internet: the station and route data ship inside the APK. Internet is only used to look for a new version.

## Install

The latest signed APK is always here:

**[Download the latest Safar Saathi](https://github.com/rohitrot738/rohitrot738/releases/tag/suffer-sathi-updates)**

Install the file named in the release notes (`Suffer-Sathi-<version>.apk`: the update files keep the app's first spelling, which every installed copy looks for). Once installed, the app tells you about new versions and downloads and installs them from inside the app; Android asks you to confirm each time.

## What it does

Everything the app shows is in English: the page, its messages, and Android's dialogs and notifications from the app.

- **Journey log:** for every station, either a halt (arrival time, departure time, duration) or a pass (the time it went by). Halts are marked amber and passes green. Each entry also says how close the train came to the station's listed position.
- **How a station is found:** a station is watched from 1 km away, and how close the train came is measured in rings of 1 km, 750 m, 500 m, 250 m and 100 m. One passed within 250 m is certain and is written as soon as the train is 250 m past it. One that only reached a wider ring (its listed position is off) is written after the train has left the 1 km zone, unless another station in range at the same time was reached at a smaller ring. The train counts as stopping below 5 km/h, and a stop of 15 seconds or more is a halt; it moves off again at 2.7 km/h once it has stood still (below 2.7 km/h), or at 5 km/h if it only crawled.
- **A slow train's station:** under 20 km/h, a station reaches 500 m before and after it: a stop there is a halt at that station, not a stop on the way. Before the station the train is coming in; after it, it counts only if the train stayed under 20 km/h from the moment it was closest to the station until it stopped (a train that passed at speed and stopped at a signal 400 m on is a stop on the way, as before). Once the train has halted at a station, the station reaches 500 m either side for the rest of that visit whatever the speed: a train standing at a station can show its GPS position hundreds of metres off and speeds over 20 km/h, and its stops within 500 m stay one halt (as when a train stood at Rafiganj from 18:16 to 18:34). With two stations near, the stop goes to the nearer one. A slow train leaving a station, or one that has halted there, is written once it is 500 m past it, in case it stops.
- **Stops between stations:** when the train stands for 15 seconds or more away from any station, that is logged too, named by the nearest station.
- **Route first:** the app opens on its own route screen. The clock, tracking and the log (the main screen) open once a route is found; there the route shows only as its list of stations. A saved route, or a journey that was going on, opens the main screen straight away. "Remove route" goes back to the route screen and keeps the log; "Clear log" (after Stop) deletes the log and the route and starts again from an empty route screen.
- **Route:** a start station, an end station and up to three optional "via" stations. Stations can be found by name or code; renamed codes such as DDU and PRYJ work as well, and a typed code is shown with its station's name once the route is built. Changing the start station empties the via boxes. The route lists every station, halt and cabin of the line that the data knows, including the ones a fast train's link passes by.
- **Menu (☰):** on every screen but the full-screen clock, with Settings, Profile, My stations and routes, Station locations, Theme, Update and About, each on its own page with a Back button to the screen it was opened from. The phone's Back button closes the menu or the open page first; with nothing open it leaves the app as usual.
  - **Settings:** the train (Mail or Goods, also chosen by Start on the main screen and kept on the phone) and the location mode. A mail train is stopped below 5 km/h and moves again at 2.7 km/h once it has stood still; a goods train is stopped only below 2.7 km/h and moves at 2.7 km/h. A stop of 15 seconds or more is a halt for both.
  - **Profile:** a name, mobile number (kept as its 10 digits, written with +91 or 0 or not) and email address, kept on the phone only: not sent anywhere and not in the CSV.
  - **Station locations:** for a station the list has at an old place. Find any station by name or code, see where the list has it and where you put it, and put it where it really is: by pasted coordinates, a Google Maps link or "Use my location", read as for your own stations. "Back to the list's location" undoes it, and the stations changed are listed with that button. Halts, passes, the next station and the route in use go by the new place at once. Changes are kept on this phone (not shared, and not in Android's backup), also when a new station list comes; a station of your own changes its own record. "Save to a file" puts the changed locations, your own stations and your routes in one file in the Download folder, and "Load from a file" on another phone (or after installing again) takes them in, adding to what is there: the same station or a route of the same name is replaced. Not while tracking.
  - **Theme:** twelve colour themes (Night, Light, Black, Ocean, Forest, Maroon, Purple, Teal, Charcoal, Saffron, Sepia, High contrast); every text colour reads clearly on its background (contrast 4.5 or more). The clock and the speed dial keep their own dark colours.
  - **Update:** the version installed and "Check now": the app fetches the latest release and offers its download or install, as it does by itself when it opens, and says what it found.
  - **About:** the version and where the station data comes from.
- **"<station> is here":** while the train stands and the "Stopped now" line names a station (at it, or "On the way" from it), a button puts that station where the phone is, from a GPS fix of ±100 m or better and at most a minute old, and the halt is then logged at the station. Undo puts it back while the train stands there. For a station in both lists (DataMeet and OpenStreetMap, with the same code), the DataMeet one is moved, on the page too, and the OpenStreetMap one counts as the same station from then on, however far off it is.
- **Your own stations:** "Add a station yourself" (My stations and routes, also opened from the route screen) is for a station that search does not find: its name, a code if it has one, and its location. The location can be typed or pasted as two numbers, latitude first (`25.5489, 84.6626`), in degrees (`25°32'56"N 84°37'45"E`), or as a Google Maps link that has the place in it (a short `maps.app.goo.gl` link has not: there, touch and hold the place and copy the two numbers shown); "Use my location" puts the phone's position in the box, to check before saving. Saving says how far the station is from the nearest other one, so numbers typed wrong show at once. From then on search finds it (marked "added by you"), Find route takes it in where it lies on the line (or joins it to the nearest stations), and the log and the CSV write it with the source "Added by you". Each one can be edited (it keeps its place on routes) or deleted, but not while tracking, and not while it is on the route in use.
- **Routes made by hand:** "Make a route by hand" is for a route that Find route cannot make. Add its stations, from the lists or your own: each goes in its place along the route, and ↑ ↓ ✕ change the order or take one out. "Use this route" makes it the route in use, like a found one, and keeps it in "My routes" under the name given (or its first and last station); the same name again replaces it. A route in My routes can be used again, edited or deleted. When Find route finds no path, a "Make the route by hand" button opens this part with the stations chosen above already in it. All of it is kept on the phone.
- **Choose what is logged:** after a route is built, its stations are listed with a tick each. Untick the ones you do not want logged, and add any station the route missed. After "Save" the choice is kept even when the app is closed.
- **Next station:** from the route when you are on it (unticked stations are skipped), otherwise an estimate from the direction of travel.
- **Speed:** in a round dial, in km/h.
- **Speed monitoring:** from Start to Stop (with the screen off too) the speed is recorded, averaged over every 10 seconds. The "Speed" part above the journey log says the top speed and the average while running; opened, it draws the journey's speed over time with the logged stations marked along the foot (green passed, amber halt), and says when and between which stations the top speed was and how long the train ran and stood. Each station passed keeps the speed it was passed at, and every log entry says the highest speed on the way to it from the entry before it in time. "Clear log" clears the speed record with the log.
- **Clock:** date and time with seconds; one button turns it into a large full-screen clock that also shows the speed and hides the phone's status bar and buttons. The colour of the time can be picked from ten colours.
- **Next station and journey log in the full-screen clock:** under the date, one line shows the next station and how far it is (as on the main screen, in short), and one line shows the journey log's latest entry: the stop in progress with how long the train has stood, or else the last station logged with the time it was passed (or from when to when the train stood there), marked amber for a halt and green for a station passed. A long name is cut short with "…" while the distance or time stays whole. A tap on the log line opens it over the clock to the stop in progress and the last five entries, as the main screen's log has them; another tap closes it. By themselves the two lines take the room beside the speed dial, so the time keeps its size.
- **Clock sizes and places:** in the full-screen clock, a small gear next to EXIT opens a bar for sizes (nothing changes until it is pressed). Pick the time (hours, minutes and seconds change together), the speed dial, the date, the next station or the journey log, with its button or by tapping it, and resize it like a picture: it sits in a dashed box with a handle at each corner, so drawing a corner out makes it larger and drawing it in makes it smaller, and spreading or pinching two fingers does the same. The slider and − and + are there for small steps. Any part but EXIT and the gear can also be moved: with the bar open, put one finger on it and draw it anywhere on the screen (it never goes past the edges, and the bar moves to the other half of the screen once a part is picked, so pick a part under the bar with its button first). There are two ways, each with sizes of its own: **Auto** keeps everything apart, so a larger dial takes room from the time and the date (a very large dial has the time beside it) and a smaller one gives the time room back, and larger lines for the next station and the log make the time smaller rather than cover it; **Custom** gives each part its own size whatever the others do, so parts may overlap. Each way also keeps its own places; a part moved by hand stays where it was put, and the others do not make way for it. "Reset" brings back the clock's own sizes and places, and the sizes and places are kept.
- **CSV:** "CSV download" saves the whole log as `train-log-<date>-<time>.csv` in the phone's Download folder, with two speed columns: `speed_kmh` (the speed a station was passed at) and `top_kmh` (the highest speed on the way to the entry) (on Android 9 and older the share menu opens instead, to send the file on or keep it).

## Logging with the screen off

While tracking, the app keeps every location fix on the native side as well. If Android pauses the app's screen while it is off or minimised, the missed fixes are read back when the screen returns and the log is filled in with the real times. That only works while Android keeps the app itself alive, so three phone settings are needed:

When a journey starts the app asks for the first two itself, and while tracking it shows a line saying which of the three is still missing.

1. Location permission: **Allow all the time**.
2. Battery: **Unrestricted** for Safar Saathi.
3. Notifications: on. While tracking, the notification "Recording station passes and halts" should stay visible.

## Good to know

- The route is the shortest path, not your train's actual route. If the train takes another line, add a via station; otherwise the app falls back to the estimate from the direction of travel.
- Station positions and names come from open data and can be out of date or slightly wrong in places, so the log can be wrong too.
- This is not an official railway app. It has no timetable, live train status or ticket information.

## What is in this repository

| Path | Contents |
| --- | --- |
| `safar/` | The app's screen: `index.html` (the page), `app.css` (its look) and `js/` (its script, one file per part), put together as one file by `assemble.cjs`; its tests (`test.cjs`, which runs the parts in `tests/`) and the station and route data |
| `android/` | The Android shell (Capacitor) and the in-app update code |
| `irsd/osm/` | Scripts that build station and track data from OpenStreetMap |
| `loader_pipeline.py` | Builds the timetable network (`indian_railways_complete.db`, `rail_routes_full.json`) from DataMeet; CI builds it on every run and keeps it as the `railways-db` artifact, so it is not kept in the repository |
| `scripts/build_www.sh` | Gathers the app's files for the APK |
| `scripts/android_e2e.mjs` | Runs the debug APK on an emulator and checks the app from inside its page |
| `.github/workflows/` | Workflows that build, test and release the APK |

## Build and test

```sh
npm test                   # the app's tests, on the page as shipped and on its files one by one
sh scripts/build_www.sh    # put the page together and gather the web files into www/
npm ci && npx cap sync android
cd android && ./gradlew assembleDebug testDebugUnitTest
```

Every pull request also runs the debug APK on an Android emulator (`node scripts/android_e2e.mjs path/to/app-debug.apk`): it checks that the page reaches the native side of the app, that a journey keeps being recorded with the screen off, that the full-screen clock hides the phone's bars and fills the screen at any font-size setting, that its sizes can be changed by touch from the gear (slider, corner handles, two fingers; Auto and Custom) and a part drawn with one finger moves there while EXIT and the gear stay, that it shows the next station and the journey log clear of everything else and the log opens and closes with a tap, that the app opens on the route screen, that a found route opens the main screen with its stations, that the route screen opens My stations and routes, that "Use my location" fills the Location box, that a station added at that place goes in its place on a route made by hand and that route opens the main screen and is still there with My routes after the app is opened again, that the ☰ menu opens and each page returns with Back (Settings choosing a goods train, Station locations moving a station and putting it back, a theme changing the colours, the profile kept, Update and About showing the version), that the phone's Back key closes the menu and then a page, reaching the app through Android's back callback as on Android 13 and later, and with nothing open leaves the app, that the journey's speed is recorded and drawn in the "Speed" part, that "Clear log" goes back to the route screen and clears the speed record, and that "CSV download" saves the log, with its speeds, in the phone's Download folder. Its screenshots are in the run's `app-test-screenshots` artifact.

The page is not built with Capacitor's script, so `Capacitor.registerPlugin` does not exist in it; native plugins are reached through `Capacitor.Plugins` (`nativePlugin()` in `safar/js/native.js`).

The page's script is in `safar/js/`, one file per part (settings, saved state, stations, routes, station locations, your own stations, tracking, the native side, the log, start-up, the clock and its sizes). The app ships them as one script in one `index.html`, as the page always was (`scripts/build_www.sh` runs `safar/assemble.cjs`), so a function or value of one part is there for all the others. `safar/index.html` also loads them one by one in a browser; `SAFAR_FILES=separate node safar/test.cjs` checks that, and CI runs it. The checks keep the page's console messages to themselves (many make things go wrong on purpose) and show the last of them when a check fails; `SAFAR_LOG=all` shows them all.

After every change on `main`, GitHub Actions builds a signed APK, installs it over the previous version on an emulator and launches it, and publishes it to the update release when that passes. Signing and updates are described in [`safar/README.md`](safar/README.md).

## Data credits

- Station catalog: derived from DataMeet (CC0). Every station was checked against OpenStreetMap's track network and the order the timetables give its line. 201 stations stand where OpenStreetMap (ODbL) has them under the same code and name: ones DataMeet had placed on top of a neighbouring, differently named station (Muthani on Bhabua Road, for one), off the railway, or out of their line's order, where OpenStreetMap's spot is on the track and in order; and 97 where the two disagreed by more than a kilometre and Wikidata (CC0), as a third source, has the station where OpenStreetMap does. Most of Wikidata's station positions are copies of DataMeet's (7,781 identical), so only its own, different positions were counted. Their links are measured again from there. Where DataMeet and OpenStreetMap still disagree by more than a kilometre and nothing can tell which is right, the app keeps both places.
- Track and many stations: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
