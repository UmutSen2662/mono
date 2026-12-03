# Mono

Mono is a real-time multiplayer card game inspired by UNO. Create a room, share
the link, and play with friends or AI bots in the browser. The server keeps the
game state and broadcasts every move over Socket.io; the rules engine handles
draws, skips, reversals, wilds, and penalty stacking.

No account needed. Pick a name, create a room, and set a password if you want
one.

**[Play it live](https://mono.umutsen.dev)** — works in any modern browser

![Mono game table](docs/screenshot.webp)

*The game table, with AI opponents and a stacked draw pile.*

## What it does

- **Runs rooms without accounts.** Players pick a display name, create a room,
  and share its link. Room passwords are optional and checked on the server.
- **Plays in real time.** Socket.io sends the full room state after every move,
  so hands, turns, scores, and the discard pile stay in sync.
- **Fills seats with bots.** Add or remove AI players in the lobby. Bots choose
  a valid card, pick a color for wilds, and pause briefly before moving so the
  table stays readable.
- **Handles the full card set.** Number cards, Skip, Reverse, Draw 2, Wild, and
  Wild Draw 4, including stacking Draw 2 and Draw 4 penalties.
- **Keeps a win count.** Each room tracks wins for the current session and
  returns to the lobby after a round ends.
- **Replaces disconnected players.** A dropped human seat is played by a bot;
  the room is removed when the last human leaves.
- **Adds sound and music.** Toggle both from the corner controls.

## How it works

Express serves the lobby and game pages as EJS templates. A Socket.io
connection joins the player's room and sends `room_update` events whenever the
state changes.

`RoomManager` keeps the live rooms in memory. Each room is a `MonoGame`
instance that owns the deck, hands, turn order, scores, and the current rule
state (`lobby`, normal play, `p2` stacking, and `p4` stacking). The game engine
validates every move before applying it; the browser only renders the state it
receives.

There is no database. A restart clears every room, and win counts live only as
long as the room does.

## Your data

Mono stores no accounts, messages, or game history. The server keeps rooms in
memory, and the browser keeps only a session cookie plus your sound preferences.
A room disappears when its last human player leaves or the server restarts.

Room passwords are checked on the server and kept as salted hashes; the
password is never added to the room URL or sent in the room state. They are
still a casual deterrent rather than strong access control: rooms are listed
publicly and there is no rate limiting.

## Getting started

### What you need

- Node.js 20 or later
- npm

### Run it locally

```bash
npm install
cp .env.example .env
npm start
```

The app opens at http://localhost:3000. Open it in two browser windows to test a
multiplayer room, or add a bot in the lobby.

For local development you can skip `.env`; the server falls back to an insecure
development secret. Production requires a real `SESSION_SECRET`.

### Configuration

- `PORT`: HTTP port, default `3000`.
- `SESSION_SECRET`: session signing secret. Required when
  `NODE_ENV=production`.
- `COOKIE_SECURE`: set to `true` when the app is served over HTTPS, for example
  behind Caddy.
- `NODE_ENV`: set to `production` in deployment.

### Docker

```bash
docker build -t mono .
docker run --rm -p 3000:3000 \
  -e NODE_ENV=production \
  -e SESSION_SECRET=replace-with-a-long-random-string \
  mono
```

The image runs `node server.js` on Node 24. Put it behind a reverse proxy that
terminates HTTPS and set `COOKIE_SECURE=true`.

## Development

Mono has no automated game tests yet. The check runs a syntax pass over the
server and source files:

```bash
npm run check
```

CI runs `npm ci` and `npm run check` on every push to `main` and on pull
requests. The workflow is in
[.github/workflows/ci.yml](.github/workflows/ci.yml).

### Tech stack

- **Runtime:** Node.js, Express
- **Real time:** Socket.io
- **Views:** EJS
- **State:** in-memory game engine
- **Client:** vanilla JavaScript, CSS, SVG card art
- **Deployment:** Docker

## Project status

Mono is an earlier project, feature-complete and kept online as a showcase. It
is not actively developed.

Known limits: rooms and scores are in memory, there are no accounts or
persistence, room passwords are a deterrent rather than strong access control,
and there is no automated test suite for the game rules.

## Not affiliated with UNO

Mono is an independent project inspired by UNO. It is not affiliated with,
endorsed by, or sponsored by Mattel.

## License

MIT © 2026 Umut Şen. See [LICENSE](LICENSE).
