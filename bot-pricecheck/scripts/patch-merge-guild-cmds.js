const fs = require("fs");
const file = "bot-pricecheck/index.js";
let src = fs.readFileSync(file, "utf8");

if (src.includes("existingGuildCmds")) {
  console.log("ALREADY_PATCHED");
  process.exit(0);
}

fs.copyFileSync(file, `${file}.bak`);

const targetRegex =
  /await\s+rest\.put\(\s*Routes\.applicationGuildCommands\(client\.user\.id,\s*gid\)\s*,\s*\{\s*body:\s*PRICECHECK_COMMANDS\s*,?\s*\}\s*\);?/;

if (!targetRegex.test(src)) {
  console.error("TARGET_NOT_FOUND");
  process.exit(1);
}

const replacement = `const existingGuildCmds = await rest.get(
  Routes.applicationGuildCommands(client.user.id, gid)
);
const keptGuildCmds = Array.isArray(existingGuildCmds)
  ? existingGuildCmds.filter(
      (cmd) => !PRICECHECK_COMMANDS.some((pc) => pc.name === cmd.name)
    )
  : [];
const mergedGuildCmds = [...keptGuildCmds, ...PRICECHECK_COMMANDS];
await rest.put(Routes.applicationGuildCommands(client.user.id, gid), {
  body: mergedGuildCmds,
});`;

src = src.replace(targetRegex, replacement);
fs.writeFileSync(file, src, "utf8");
console.log("PATCHED_OK");
