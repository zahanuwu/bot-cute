const fs = require("fs");
const path = require("path");

const SETTINGS_PATH = path.join(__dirname, "..", "config", "settings.json");

async function saveSettingsToGitHub(newConfig, commitMessage = "chore(pricecheck): update settings.json") {
  // 1. Lưu ngay xuống file local để bot áp dụng liền
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(newConfig, null, 2), "utf8");

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || "zahanuwu/bot-cute";
  const branch = process.env.GITHUB_BRANCH || "main";
  const filePath = "bot-pricecheck/config/settings.json";

  if (!token) {
    return { savedLocal: true, savedGitHub: false, reason: "Thiếu GITHUB_TOKEN trên Render Env" };
  }

  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "bot-pricecheck",
  };

  // Lấy SHA hiện tại của file trên GitHub
  let sha;
  const getRes = await fetch(`${apiUrl}?ref=${branch}`, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha;
  }

  const content = Buffer.from(JSON.stringify(newConfig, null, 2), "utf8").toString("base64");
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

  return { savedLocal: true, savedGitHub: true };
}

module.exports = { saveSettingsToGitHub };
