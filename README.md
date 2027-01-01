# Boardgame Studio games

The reference games of [Boardgame Studio](https://github.com/boardgame-studio/core), each in the layout of [every game](https://github.com/boardgame-studio/core/blob/main/docs/decisions/projects.md): `game.json`, a `core` with the rules, and its clients in `client/`. The parts are in the [standard places](https://github.com/boardgame-studio/core/blob/main/docs/GAME_FOLDER.md#the-standard-places), so `game.json` does not list them, and guides for the players are in `docs/guides/`.

This repository is a pnpm workspace. It installs the core from npm, as any designer's game does, and nothing here reaches into the core's source. The version of the core is named once, in the catalog of `pnpm-workspace.yaml`, and `platform` in each `game.json` names the same version.

You need Node.js 24 and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev        # all the games in the Studio
pnpm check      # what must pass before a merge: no link to the core, types, tests
pnpm exec bgs build tic-tac-toe   # the bundle of one game, and a match played with it
```

To move to a new version of the core, run `pnpm core:bump`. It sets the catalog and `platform` in each `game.json` to the newest `next` version on npm, or to the version you name (`pnpm core:bump 0.1.0-next.3`), and installs it.

Each game has a `version` in its `game.json`, such as `0.1.0`. The platform takes each version of a game once. `bgs build` asks what a build changes, and writes the next version there. `bgs build --upload` also sends the build to the platform. The version is not the whole number `version` in the rules, which says whether a saved match still fits.

## Developing with a local core

To change the core and the games together without publishing the core, link the games to a checkout of the core beside this one:

```sh
cd ../core && pnpm build:watch    # keeps the core's packages built
cd ../games && pnpm core:link     # the games use ../core, or the folder in BGS_CORE_DIR
pnpm dev                          # the Studio and the games, with the local core
pnpm core:unlink                  # back to the core from npm
```

- Linking changes only `node_modules`: the install writes no lockfile, and `pnpm check` fails if a link to the core reaches `pnpm-lock.yaml` or a `package.json`. So nothing linked can be committed.
- A plain `pnpm install` goes back to npm. Run `pnpm core:link` again after it.
- `pnpm check` warns while the install is linked. The check that counts runs unlinked, against npm. It keeps showing that the games work with the published core alone.
- The way to `main`: merge the core's changes there, and let its release publish them. Then run `pnpm core:bump` here, run `pnpm check` unlinked, and merge.

Each package declares what it uses in its `package.json`, and pnpm lets it import only that. So the core of a game cannot import a kit for pictures, and a client sees only its core, its shared package, its kit and the levels of plugins that it names.
