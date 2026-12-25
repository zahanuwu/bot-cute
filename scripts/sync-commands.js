const APP_ID = process.env.DISCORD_APP_ID || "1583792341448401030";
const TOKEN = process.env.DISCORD_TOKEN || process.env.BOT_TOKEN;

if (!TOKEN) {
  console.error("Thieu DISCORD_TOKEN hoac BOT_TOKEN.");
  process.exit(1);
}

const PRICECHECK_COMMANDS = [
  { name: "price-config", description: "M\u1edf b\u1ea3ng c\u00e0i \u0111\u1eb7t k\u00eanh/role/ticket & l\u01b0u l\u00ean GitHub", type: 1 },
  { name: "price-panel", description: "\u0110\u0103ng b\u1ea3ng check gi\u00e1 3 n\u00fat v\u00e0o k\u00eanh hi\u1ec7n t\u1ea1i", type: 1 },
  { name: "price-reload", description: "Reload catalog.json + tiers.json kh\u00f4ng c\u1ea7n restart", type: 1 },
  { name: "price-history", description: "Xem 5 thay \u0111\u1ed5i g\u1ea7n nh\u1ea5t c\u1ee7a kho gi\u00e1", type: 1 },
];

const WELCOME_COMMANDS = [
  {
    name: "tao-bang",
    description: "T\u1ea1o b\u1ea3ng Embed / V2 k\u00e8m n\u00fat Role v\u00e0 Menu",
    type: 1,
    default_member_permissions: "8",
  },
];

const BULKROLE_COMMANDS = [
  {
    name: "bulk-role-give",
    description: "G\u00e1n role h\u00e0ng lo\u1ea1t theo b\u1ed9 l\u1ecdc",
    type: 1,
    default_member_permissions: "268435456",
    options: [
      { name: "role", description: "Role c\u1ea7n g\u00e1n", type: 8, required: true },
      { name: "lacks-role", description: "B\u1ecf qua ng\u01b0\u1eddi \u0111\u00e3 c\u00f3 role n\u00e0y", type: 8 },
      { name: "joined-after", description: "V\u00e0o sau (vd: 2026-12-23)", type: 3 },
      { name: "joined-before", description: "V\u00e0o tr\u01b0\u1edbc (vd: 2026-12-25)", type: 3 },
      { name: "limit", description: "Gi\u1edbi h\u1ea1n (0 = h\u1ebft)", type: 4, min_value: 0 },
      { name: "dry-run", description: "\u0110\u1ebfm tr\u01b0\u1edbc (m\u1eb7c \u0111\u1ecbnh true)", type: 5 },
    ],
  },
];

(async () => {
  const headers = {
    Authorization: `Bot ${TOKEN}`,
    "Content-Type": "application/json; charset=utf-8",
  };
  const existingRes = await fetch(`https://discord.com/api/v10/applications/${APP_ID}/commands`, { headers });
  const existing = existingRes.ok ? await existingRes.json() : [];
  const entryPoints = Array.isArray(existing)
    ? existing.filter((c) => c && c.type === 4).map((c) => ({ id: c.id, name: c.name, type: 4 }))
    : [];

  const body = [...entryPoints, ...PRICECHECK_COMMANDS, ...WELCOME_COMMANDS, ...BULKROLE_COMMANDS];
  const res = await fetch(`https://discord.com/api/v10/applications/${APP_ID}/commands`, {
    method: "PUT",
    headers,
    body: JSON.stringify(body),
  });
  const out = await res.json();
  if (!res.ok) {
    console.error("SYNC_FAIL:", res.status, out);
    process.exit(1);
  }
  console.log("SYNC_OK:", out.map((c) => `${c.name}(t=${c.type})`));
})();
