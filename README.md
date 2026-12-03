# Mono

Mono is a real-time multiplayer card game inspired by UNO. Create a room, share
the link, and play with friends or AI bots in the browser. The server keeps the
game state and sends each player a filtered view of it over Socket.io; the rules
engine handles draws, skips, reversals, wilds, and penalty stacking.

No account needed. Pick a name, create a room, and set a password if you want
one.

**[Play it live](https://mono.umutsen.dev)** — works in any modern browser

![Mono game table](docs/screenshots/03-game.webp)

*The game table, with your hand, hidden opponents, and the shared discard pile.*

## What it does

- **Runs rooms without accounts.** Players pick a display name, create a room,
  and share its link. Room passwords are optional and checked on the server.
- **Plays in real time.** Socket.io sends each player a room snapshot after
  every move. Hidden information stays on the server: opponents' hands arrive
  as card counts and opaque animation tokens, and the draw pile is never sent.
- **Fills seats with bots.** Add or remove AI players in the lobby. Bots choose
  a valid card, pick a color for wilds, and pause briefly before moving so the
  table stays readable.
- **Handles the full card set.** Number cards, Skip, Reverse, Draw 2, Wild, and
  Wild Draw 4, including stacking Draw 2 and Draw 4 penalties.
- **Keeps a win count.** Each room tracks wins for the current session and
  returns to the lobby after a round ends.
- **Replaces disconnected players.** A dropped human seat is played by a bot;
  the room is removed when the last human leaves. A second open room tab keeps
  the seat human until the last one disconnects.
- **Adds sound and music.** Toggle both from the corner controls.

## Screenshots

![Mono home screen](docs/screenshots/01-home.webp)

*The first screen: choose a name, search open rooms, or create one.*

![Mono room menu after a win](docs/screenshots/04-win.webp)

*Back in the room menu after a round: one win recorded, everyone else on zero.*

## How it works

Express serves the lobby and game pages as EJS templates. A Socket.io
connection joins the player's room and receives a `room_update` whenever the
state changes. The controller serializes a separate payload per socket with
`MonoGame.stateFor(playerId)`, so a player only receives their own hand; other
players are represented by a card count and stable opaque tokens used for
animations.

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
publicly. Room creation and joins have small in-memory rate limits, but those
limits are per process and reset when the server restarts.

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

![Mono room lobby with two AI players](docs/screenshots/02-lobby.webp)

*The room lobby, with two bots filling the other seats.*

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

Mono has a test suite for the game engine plus an end-to-end test that starts
the server, joins two sockets, and checks that each player receives only their
own hand and no draw pile:

```bash
npm test
```

The check script runs a syntax pass over the server and source files:

```bash
npm run check
```

CI runs `npm ci`, `npm run check`, and `npm test` on every push to `main` and on
pull requests. The workflow is in
[.github/workflows/ci.yml](.github/workflows/ci.yml).

### Tech stack

- **Runtime:** Node.js, Express
- **Real time:** Socket.io
- **Views:** EJS
- **State:** in-memory game engine
- **Client:** vanilla JavaScript, CSS, SVG card art
- **Deployment:** Docker

## Project status

Mono is an earlier project, feature-complete and kept online as a showcase with
light maintenance.

Known limits: rooms and scores are in memory, there are no accounts or
persistence, room passwords are a deterrent rather than strong access control,
and the rate limits and session store are in memory, so the app is designed for
a single instance.

## Not affiliated with UNO

Mono is an independent project inspired by UNO. It is not affiliated with,
endorsed by, or sponsored by Mattel.

## License

MIT © 2026 Umut Şen. See [LICENSE](LICENSE).
