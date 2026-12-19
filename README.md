# Example games

The reference games of the platform, each in the layout of [ADR 9](../docs/ADR/0009-repository-layout.md): `game.json`, a `core` with the rules, and its clients in `client/`.

This folder is a pnpm workspace of its own. It uses the platform as a game outside this repository does, as packed packages: the overrides in `pnpm-workspace.yaml` lead each package of the platform to its file in `.platform/`. Nothing here imports the source of the platform, and the platform knows no game.

From the top of the repository:

```sh
pnpm test:games # pack the platform, install the games with it, and type-check, lint and test them
pnpm studio     # the same install, then all the games in the Studio
```

After the install, `pnpm typecheck`, `pnpm test` and `pnpm dev` also work in this folder. Run `pnpm test:games` again after a change of the platform, so that the games get the new packages.

Each package declares what it uses in its `package.json`, and pnpm lets it import only that. So the core of a game cannot import a kit for pictures, and a client sees only its core, its shared package, its kit and the levels of plugins that it names.
