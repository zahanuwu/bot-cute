const fs = require("fs");
const path = require("path");
const root = "C:\\dev\\collectibles-src\\discord_collectibles";
const out = [];
const walk = (dir, group = "") => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, group ? `${group}/${e.name}` : e.name);
    else if (/\.png$/i.test(e.name)) {
      const id = path.basename(e.name, ".png");
      out.push({ id, name: id.replace(/[_-]+/g, " "), category: group || "collectible", tier: null, url: "", imageUrl: "", phash: "" });
    }
  }
};
walk(root);
fs.writeFileSync("bot-pricecheck\\data\\raw-collectibles.json", JSON.stringify(out, null, 2), "utf8");
console.log("PNG_COUNT:", out.length);
