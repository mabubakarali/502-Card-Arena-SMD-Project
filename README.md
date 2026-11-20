# Suit / 502 Card Arena

A React Native and Expo version of the 502 shedding card game. The game rules are based on the [reference rules](https://502-game.vercel.app/rules); the app has its own visual design.

## Game modes

- **Play vs AI:** choose 1–5 opponents (2–6 players total). The bots play automatically.
- **Create a room:** make a six-character room code and wait for friends.
- **Join a room:** enter a room code and join the host’s table.

Room multiplayer uses a small Node.js room server and works across phones on the same Wi-Fi. The server owns the match state, validates turns and legal cards, and only sends each player their own hand. If a player disconnects for 15 seconds, their seat continues as AI; they can resume from the same app session if it reconnects.

## Run on phones

Install Node.js 22.13 or newer, then install dependencies in this folder:

```powershell
npm install
```

Run the app and room server together from one terminal:

```powershell
npm start
```

The room server prints one or more addresses. Use the Wi-Fi address (usually `192.168.x.x`), not a VirtualBox or other virtual adapter address. `npm start` prints the Expo QR and runs the room server alongside it. If you only want to run the room backend, use `npm run rooms` in a separate terminal and start Expo with `npm run start:expo`.

Open the project from Expo Go by scanning the Expo CLI QR code. All phones and the computer running `npm run rooms` must be on the same Wi-Fi. In the app’s **Create a room** or **Join a room** form, enter the room server address printed by the server, such as `http://192.168.1.20:3210`.

On a physical iPhone, Expo Go and Expo CLI need to be signed in to the same Expo account. If the CLI is not signed in, run `npx expo login` and then restart `npm start`.

To keep the room server address as the form default, copy `.env.example` to `.env` and change `EXPO_PUBLIC_ROOM_SERVER_URL` to the Wi-Fi address shown by `npm run rooms`. Without a `.env` file, the app form defaults to this project’s current development address; the form remains editable.

The LAN server is for local multiplayer. To play across separate networks, deploy `roomServer.js` to a public Node.js host with HTTPS and set the app’s room server address to that HTTPS URL. Room data is held in memory and is cleared when the server restarts; room codes expire after four hours.

## Run the rule and room checks

```powershell
npm test
```

The tests use Node’s built-in test runner and cover the game rules and room API. No separate test package is required.

## Project files

- `App.js` — home, AI setup, create/join forms, lobby, game table, score history, and card and screen animations.
- `game.js` — 502 deck, legal-play checks, card effects, AI turns, scoring, elimination, replay, and 2–6 player rounds.
- `roomServer.js` — local room creation/joining, player sessions, authoritative turns, private-hand filtering, disconnect-to-AI takeover, and round progression.
- `startDev.js` — starts Expo and the room server together and stops both when the development session ends.
- `game.test.mjs` — game-rule regression checks.
- `roomServer.test.mjs` — room API integration checks.
- `firebaseHistory.js` — optional anonymous Firebase authentication and cloud history sync.
- `database.rules.json` — per-user Firebase Realtime Database access rules.
- `VIVA_GUIDE.md` — file-by-file walkthrough, architecture summary, and demo checklist.
- `app.json` — Expo app identity and local network access descriptions/settings.
- `package.json` — Expo scripts and dependencies. `npm run rooms` runs the multiplayer server; `npm test` runs the checks.
- `.env.example` — optional default room-server address.

## History and Firebase bonus

Completed rounds are saved on-device with AsyncStorage and displayed from **Score history**. Optional Firebase Realtime Database sync is implemented in `firebaseHistory.js`. To enable it, create a Firebase project, enable Anonymous Authentication, create a Realtime Database, apply `database.rules.json`, and copy `.env.example` to `.env`. Set `EXPO_PUBLIC_FIREBASE_API_KEY` to the Firebase web API key and `EXPO_PUBLIC_FIREBASE_DATABASE_URL` to the database URL. Restart Expo after changing `.env`. The app then stores history under the installation's anonymous user ID, syncing that user's rounds to Firebase. Without these values the app continues to use local history. Firebase bonus functionality must be configured and demonstrated with a real Firebase project before claiming it as enabled.

`firebaseHistory.js` uses Firebase's HTTPS Authentication and Realtime Database REST APIs, so it does not add another native package. Anonymous accounts are installation-specific; this implementation does not provide cross-device user accounts. Room state is temporary and hosted by the Node room server.

Voice and chat are not included.
