const fs = require("fs");
const path = require("path");

const SETTINGS_PATH = path.join(__dirname, "..", "config", "settings.json");

async function saveSettingsToGitHub(
  newConfig,
  commitMessage = "chore(pricecheck): update settings.json"
) {
  const normalized = {
    guildId: /^\d{17,20}$/.test(String(newConfig?.guildId || "").trim())
      ? String(newConfig.guildId).trim()
      : "",
    panelChannelId: String(newConfig?.panelChannelId || "").trim(),
    ticketChannelUrl: String(newConfig?.ticketChannelUrl || "https://discord.com").trim(),
    auditLogChannelId: String(newConfig?.auditLogChannelId || "").trim(),
    staffRoleIds: Array.isArray(newConfig?.staffRoleIds)
      ? newConfig.staffRoleIds.map((id) => String(id).trim()).filter(Boolean)
      : [],
    cooldownSeconds:
      Number.isFinite(Number(newConfig?.cooldownSeconds)) && Number(newConfig.cooldownSeconds) >= 0
        ? Number(newConfig.cooldownSeconds)
        : 5,
    embedColor: /^#?[0-9a-fA-F]{6}$/.test(String(newConfig?.embedColor || "").trim())
      ? `#${String(newConfig.embedColor).trim().replace(/^#/, "").toUpperCase()}`
      : "#FF7EB6",
  };

  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(normalized, null, 2), "utf8");

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || "zahanuwu/bot-cute";
  const branch = process.env.GITHUB_BRANCH || "main";
  const filePath = "bot-pricecheck/config/settings.json";

  if (!token) {
    return {
      savedLocal: true,
      savedGitHub: false,
      reason: "Thiếu GITHUB_TOKEN trên Render Env",
    };
  }

  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "bot-pricecheck",
  };

  let sha;
  const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha;
  }

  const content = Buffer.from(JSON.stringify(normalized, null, 2), "utf8").toString("base64");
  const putRes = await fetch(apiUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message: commitMessage,
      content,
      branch,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`GitHub PUT failed (${putRes.status}): ${errText}`);
  }

  return { savedLocal: true, savedGitHub: true, settings: normalized };
}

module.exports = { saveSettingsToGitHub };
