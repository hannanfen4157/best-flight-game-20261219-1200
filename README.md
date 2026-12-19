[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/hannanfen4157/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/hannanfen4157/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

# Summit Circuit

A flight game over a seeded valley: thread ten glowing rings in order —
centre hits build your combo — then land back on the runway at Summit Field
before the fuel runs out. Rolling farmland, a lake, villages, forest and
snow-capped rim mountains are all generated from the seed, drawn with a
perspective projection on a plain 2D canvas. No libraries, no downloads,
works offline.

## Play

```sh
node serve.ts   # then open http://localhost:8080
```

Or open `game/index.html` through any static file server.
`?seed=<n>` picks a different valley; `?shot=flight|rings|landing|title`
freezes a composed scene for screenshots.

## Controls

- **W/S or ↑/↓** pitch · **A/D or ←/→** bank and turn · **Q/E** rudder
- **Shift/Ctrl** throttle (mouse wheel works too)
- **F** flaps · **G** gear · **B** brake
- **C** camera (chase / cockpit / top) · **P** pause · **M** mute · **R** restart
- Hold the mouse button and move to steer with the mouse.
- Enter starts airborne; T starts on the runway for a full takeoff.

Mind the stall at low speed, watch the PAPI lights on final, and grease
the landing for the bonus. Sound is synthesised with WebAudio.
