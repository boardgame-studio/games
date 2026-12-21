# Boardgame Studio games

The reference games of [Boardgame Studio](https://github.com/boardgame-studio/core), each in the layout of [ADR 9](https://github.com/boardgame-studio/core/blob/main/docs/ADR/0009-repository-layout.md): `game.json`, a `core` with the rules, and its clients in `client/`.

This repository is a pnpm workspace. It installs the core from npm, as any designer's game does, and nothing here reaches into the core's source. The version of the core is named once, in the catalog of `pnpm-workspace.yaml`, and `platform` in each `game.json` names the same version.

You need Node.js 24 and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev        # all the games in the Studio
pnpm typecheck
pnpm test
pnpm exec bgs build tic-tac-toe   # the bundle of one game, and a match played with it
```

To move to a new version of the core, change the catalog and `platform` in each `game.json`, then run `pnpm install`.

Each package declares what it uses in its `package.json`, and pnpm lets it import only that. So the core of a game cannot import a kit for pictures, and a client sees only its core, its shared package, its kit and the levels of plugins that it names.
