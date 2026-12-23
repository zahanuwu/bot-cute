const fs = require("fs");
const path = require("path");

const SETTINGS_PATH = path.join(__dirname, "settings.json");
let fileConfig = {};

if (fs.existsSync(SETTINGS_PATH)) {
  try {
    fileConfig = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8")) || {};
  } catch (err) {
    console.error("[bot-pricecheck] Invalid settings.json, using defaults:", err.message);
    fileConfig = {};
  }
}

function parseHexColor(input, fallbackHex = "#FF7EB6") {
  const raw = String(input || fallbackHex).trim().replace(/^#/, "");
  const clean = /^[0-9a-fA-F]{6}$/.test(raw) ? raw : fallbackHex.replace(/^#/, "");
  return Number.parseInt(clean, 16);
}

const rawCooldown = Number(
  process.env.COOLDOWN_SECONDS ?? fileConfig.cooldownSeconds ?? 5
);
const cooldownSeconds = Number.isFinite(rawCooldown) && rawCooldown >= 0 ? rawCooldown : 5;

const rawGuildId = String(process.env.PRICECHECK_GUILD_ID || fileConfig.guildId || "").trim();
const guildId = /^\d{17,20}$/.test(rawGuildId) ? rawGuildId : "";

module.exports = {
  token: process.env.PRICECHECK_TOKEN || process.env.DISCORD_TOKEN,
  guildId,
  panelChannelId: process.env.PRICECHECK_CHANNEL_ID || fileConfig.panelChannelId || "",
  ticketChannelUrl:
    process.env.TICKET_CHANNEL_URL || fileConfig.ticketChannelUrl || "https://discord.com",
  auditLogChannelId:
    process.env.AUDIT_LOG_CHANNEL_ID || fileConfig.auditLogChannelId || "",
  staffRoleIds: process.env.STAFF_ROLE_IDS
    ? process.env.STAFF_ROLE_IDS.split(",").map((s) => s.trim()).filter(Boolean)
    : Array.isArray(fileConfig.staffRoleIds)
      ? fileConfig.staffRoleIds.map((s) => String(s).trim()).filter(Boolean)
      : [],
  cooldownMs: cooldownSeconds * 1000,
  embedColor: parseHexColor(process.env.EMBED_COLOR || fileConfig.embedColor, "#FF7EB6"),
};
