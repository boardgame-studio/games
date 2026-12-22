// Links the core's packages from a local checkout instead of npm, but only while
// BGS_CORE_LINK is set (see tooling/core.mjs). Otherwise it changes nothing.
const fs = require('node:fs');
const path = require('node:path');

const FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

function corePackages(coreDir) {
  const found = new Map();
  const visit = (dir, depth) => {
    if (depth > 4) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.'))
        continue;
      const child = path.join(dir, entry.name);
      const manifest = path.join(child, 'package.json');
      if (fs.existsSync(manifest)) {
        const { name, private: isPrivate } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        if (name?.startsWith('@boardgame-studio/') && !isPrivate) found.set(name, child);
      }
      visit(child, depth + 1);
    }
  };
  for (const root of ['packages', 'plugins']) {
    const dir = path.join(coreDir, root);
    if (fs.existsSync(dir)) visit(dir, 0);
  }
  return found;
}

const coreDir = process.env.BGS_CORE_LINK
  ? path.resolve(__dirname, process.env.BGS_CORE_LINK)
  : null;
const linked = coreDir ? corePackages(coreDir) : new Map();

module.exports = {
  hooks: {
    readPackage(pkg) {
      if (linked.size === 0) return pkg;
      for (const field of FIELDS) {
        for (const name of Object.keys(pkg[field] ?? {})) {
          const dir = linked.get(name);
          if (dir) pkg[field][name] = field === 'peerDependencies' ? '*' : `link:${dir}`;
        }
      }
      return pkg;
    },
  },
};
