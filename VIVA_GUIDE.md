# 502 Card Arena viva notes

Use this as a study aid; explain the flow in your own words and demonstrate it in the running app.

## What the game does

502 is a shedding card game. The aim of a round is to empty your hand. Players match the discard pile's rank or active suit, or use a special card allowed by the current penalty. Remaining cards score points at round end. Scores accumulate; a player at 502 or more is eliminated, except the round winner is protected for that round. The last active player wins the overall game. The app offers local play against 1–5 AI opponents and private 2–6 seat rooms.

## Project files

- `App.js`: React Native screens, navigation, local game interactions, room polling, animations, local score history, and result UI.
- `game.js`: pure game rules and state transitions. It creates/shuffles the deck, deals hands, checks playable cards, applies effects, advances turns, scores rounds, eliminates players, and chooses AI actions.
- `roomServer.js`: Node HTTP backend for room codes, joining/leaving, host controls, turn validation, private hand snapshots, and AI takeover of disconnected seats.
- `startDev.js`: checks whether the room server is already available, starts it if needed, then starts Expo; Ctrl+C ends the processes it started.
- `firebaseHistory.js`: optional anonymous Firebase Authentication and Realtime Database REST calls. Local AsyncStorage remains the fallback.
- `database.rules.json`: lets a signed-in anonymous user read/write only their own `users/{uid}` history.
- `game.test.mjs`: regression tests for card rules, score values, round endings, and AI transitions.
- `roomServer.test.mjs`: tests room creation/joining, private hands, and invalid/unauthorized controls.
- `app.json`: Expo app metadata and local-network permissions/settings.
- `package.json`: runtime dependencies and npm commands.
- `.env.example`: template for the room server and optional Firebase values.
- `README.md`: setup, run, Firebase configuration, and project overview.
- `SMD_Project_Rubric.pdf`: supplied assessment rubric.

## Explain the architecture

`game.js` returns updated game objects instead of changing state in place. The UI calls transitions such as `playCard` or `takeDraw`, then passes the returned state to React's `setGame`. AI seats use the same rule transitions as human seats. This keeps the rules independent from screen rendering and makes them testable with Node's built-in test runner.

In room mode, the backend is authoritative: the app sends an action, the server checks the player's seat, turn, and legal move, applies the transition, then returns a filtered snapshot. Opponents' cards are hidden. Clients poll for updates. A disconnected player can be controlled by AI until they reconnect.

Completed rounds are written to AsyncStorage. If Firebase is configured, the app also authenticates anonymously and saves the result under that Firebase user's UID in Realtime Database. `database.rules.json` scopes access to the authenticated UID.

## Demo checklist

1. Run `npm install`, then `npm start`; scan the current Expo QR code.
2. Play vs AI, select a card, draw when needed, and show a round result and replay.
3. Open Score history and show the saved result.
4. For room mode, start a second phone on the same Wi-Fi, create a room, join with its code, and demonstrate turns from both devices.
5. If claiming Firebase bonus, configure the Firebase project and `.env` first; demonstrate the result appearing in Realtime Database and surviving an app restart.
6. Run `npm test` to show the automated rule and server checks.

Do not claim Firebase is enabled unless the project credentials, authentication provider, database rules, and live sync have all been configured and verified.
