const fs = require("fs");
const path = require("path");

const SETTINGS_PATH = path.join(__dirname, "settings.json");
let fileConfig = {};

if (fs.existsSync(SETTINGS_PATH)) {
  fileConfig = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
}

module.exports = {
  token: process.env.PRICECHECK_TOKEN || process.env.DISCORD_TOKEN,
  guildId: process.env.PRICECHECK_GUILD_ID || fileConfig.guildId || "",
  panelChannelId: process.env.PRICECHECK_CHANNEL_ID || fileConfig.panelChannelId || "",
  ticketChannelUrl:
    process.env.TICKET_CHANNEL_URL || fileConfig.ticketChannelUrl || "https://discord.com",
  auditLogChannelId:
    process.env.AUDIT_LOG_CHANNEL_ID || fileConfig.auditLogChannelId || "",
  staffRoleIds: process.env.STAFF_ROLE_IDS
    ? process.env.STAFF_ROLE_IDS.split(",").map((s) => s.trim()).filter(Boolean)
    : Array.isArray(fileConfig.staffRoleIds)
      ? fileConfig.staffRoleIds
      : [],
  cooldownMs:
    (Number(process.env.COOLDOWN_SECONDS) || Number(fileConfig.cooldownSeconds) || 5) * 1000,
  embedColor: Number(
    (process.env.EMBED_COLOR || fileConfig.embedColor || "#FF7EB6").replace("#", "0x")
  ),
};
