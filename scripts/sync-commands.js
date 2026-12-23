const { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

const APP_ID = process.env.DISCORD_APP_ID || "1583792341448401030";
const TOKEN = process.env.DISCORD_TOKEN || process.env.BOT_TOKEN;

if (!TOKEN) {
  console.error("Thieu DISCORD_TOKEN hoac BOT_TOKEN.");
  process.exit(1);
}

// 1. Lenh cua bot-pricecheck
const PRICECHECK_COMMANDS = [
  new SlashCommandBuilder()
    .setName("price-config")
    .setDescription("M\u1edf b\u1ea3ng c\u00e0i \u0111\u1eb7t k\u00eanh/role/ticket & l\u01b0u l\u00ean GitHub"),
  new SlashCommandBuilder()
    .setName("price-panel")
    .setDescription("\u0110\u0103ng b\u1ea3ng check gi\u00e1 3 n\u00fat v\u00e0o k\u00eanh hi\u1ec7n t\u1ea1i"),
  new SlashCommandBuilder()
    .setName("price-reload")
    .setDescription("Reload catalog.json + tiers.json kh\u00f4ng c\u1ea7n restart"),
  new SlashCommandBuilder()
    .setName("price-history")
    .setDescription("Xem 5 thay \u0111\u1ed5i g\u1ea7n nh\u1ea5t c\u1ee7a kho gi\u00e1"),
].map((c) => c.toJSON());

// 2. Lenh cua bot-welcome (ban them /setup-welcome, /test-welcome vao day neu co trong file index.js)
const WELCOME_COMMANDS = [
  new SlashCommandBuilder()
    .setName("tao-bang")
    .setDescription("T\u1ea1o b\u1ea3ng Embed / V2 k\u00e8m n\u00fat Role v\u00e0 Menu")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map((c) => c.toJSON());

(async () => {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  const existing = await rest.get(Routes.applicationCommands(APP_ID)).catch(() => []);
  const entryPoints = Array.isArray(existing)
    ? existing
        .filter((c) => c && c.type === 4)
        .map((c) => ({ id: c.id, name: c.name, type: 4 }))
    : [];

  const body = [...entryPoints, ...PRICECHECK_COMMANDS, ...WELCOME_COMMANDS];
  const res = await rest.put(Routes.applicationCommands(APP_ID), { body });
  console.log("SYNC_OK:", res.map((c) => `${c.name}(t=${c.type})`));
})();
