try {
  require("dotenv").config();
} catch (_) {}

const fs = require("fs");
const path = require("path");

function loadDiscordJs() {
  const candidates = [
    "discord.js",
    path.join(__dirname, "../node_modules/discord.js"),
    path.join(__dirname, "../../node_modules/discord.js"),
    "/opt/render/project/src/node_modules/discord.js",
    "/opt/render/project/node_modules/discord.js",
  ];

  for (const candidate of candidates) {
    try {
      if (candidate === "discord.js" || fs.existsSync(candidate)) {
        return require(candidate);
      }
    } catch (_) {}
  }

  throw new Error("Cannot resolve discord.js");
}

const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  REST,
  Routes,
} = loadDiscordJs();

const EPHEMERAL_FLAG = MessageFlags?.Ephemeral ?? 64;
const TOKEN = process.env.DISCORD_TOKEN || process.env.BOT_TOKEN;
const GUILD_ID = process.env.GUILD_ID || "1583123655456456769";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const parseDate = (s) =>
  s && !Number.isNaN(Date.parse(s.trim())) ? Date.parse(s.trim()) : null;

const cmd = new SlashCommandBuilder()
  .setName("bulk-role-give")
  .setDescription("Gán role hàng loạt theo bộ lọc")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addRoleOption((o) => o.setName("role").setDescription("Role cần gán").setRequired(true))
  .addRoleOption((o) => o.setName("lacks-role").setDescription("Bỏ qua người đã có role này"))
  .addStringOption((o) => o.setName("joined-after").setDescription("Vào sau (vd: 2026-12-23)"))
  .addStringOption((o) => o.setName("joined-before").setDescription("Vào trước (vd: 2026-12-25)"))
  .addIntegerOption((o) => o.setName("limit").setDescription("Giới hạn (0 = hết)").setMinValue(0))
  .addBooleanOption((o) => o.setName("dry-run").setDescription("Đếm trước (mặc định true)"));

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

client.on("error", (err) => {
  console.error("[bot-bulkrole] Client err:", err?.message || err);
});

async function fetchMembersSafe(guild) {
  if (guild.members.cache.size >= 1000) {
    console.log(`[bot-bulkrole] Dùng cache sẵn có: ${guild.members.cache.size} member`);
    return guild.members.cache;
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await guild.members.fetch({ time: 15000 });
    } catch (err) {
      const retrySec = Number(err?.data?.retry_after || 3);
      const isOpcode8 = err?.code === "GatewayRateLimitError" || err?.data?.opcode === 8;
      console.warn(
        `[bot-bulkrole] fetchMembers lỗi (${attempt}/2):`,
        err?.message || err
      );
      if (!isOpcode8 || attempt === 2) {
        console.warn(
          `[bot-bulkrole] Fallback sang cache: ${guild.members.cache.size} member`
        );
        return guild.members.cache;
      }
      await sleep(Math.min(Math.ceil(retrySec * 1000) + 1000, 15000));
    }
  }

  return guild.members.cache;
}

function addRoleWithTimeout(member, roleId, timeoutMs = 10000) {
  return Promise.race([
    member.roles.add(roleId, "bulk-role-give"),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout ${timeoutMs}ms`)), timeoutMs)
    ),
  ]);
}

client.once("clientReady", async () => {
  console.log(`[bot-bulkrole] Online: ${client.user.tag}`);
  await sleep(15000);

  const rest = new REST({ version: "10" }).setToken(TOKEN);
  const route = GUILD_ID
    ? Routes.applicationGuildCommands(client.user.id, GUILD_ID)
    : Routes.applicationCommands(client.user.id);

  await rest
    .post(route, { body: cmd.toJSON() })
    .then(() => console.log("[bot-bulkrole] Registered (POST) /bulk-role-give"))
    .catch((e) => console.error("[bot-bulkrole] Register err:", e));
});

client.on("interactionCreate", async (i) => {
  if (!i.isChatInputCommand() || i.commandName !== "bulk-role-give") return;

  const targetRole = i.options.getRole("role", true);
  const lacksRole = i.options.getRole("lacks-role");
  const afterTs = parseDate(i.options.getString("joined-after"));
  const beforeTs = parseDate(i.options.getString("joined-before"));
  const limit = i.options.getInteger("limit") ?? 0;
  const dryRun = i.options.getBoolean("dry-run") ?? true;

  const me = i.guild.members.me ?? (await i.guild.members.fetchMe());
  if (
    !me.permissions.has(PermissionFlagsBits.ManageRoles) ||
    targetRole.position >= me.roles.highest.position
  ) {
    return i.reply({
      content: "Thiếu quyền Manage Roles hoặc role cao hơn bot.",
      flags: EPHEMERAL_FLAG,
    });
  }

  await i.deferReply({ flags: EPHEMERAL_FLAG });

  const members = await fetchMembersSafe(i.guild);

  let targets = [...members.values()].filter((m) => {
    if (m.user.bot || m.roles.cache.has(targetRole.id)) return false;
    if (lacksRole && m.roles.cache.has(lacksRole.id)) return false;
    const j = m.joinedTimestamp ?? 0;
    return (!afterTs || j > afterTs) && (!beforeTs || j < beforeTs);
  });
  if (limit > 0) targets = targets.slice(0, limit);

  if (dryRun) {
    return i.editReply(
      `Preview: **${targets.length}** member sẽ nhận **${targetRole.name}** (nguồn: ${members.size} member).`
    );
  }

  let ok = 0;
  let fail = 0;
  for (let idx = 0; idx < targets.length; idx++) {
    const member = targets[idx];
    try {
      await addRoleWithTimeout(member, targetRole.id);
      ok++;
    } catch (err) {
      fail++;
      if (fail <= 10) {
        console.error(
          `[bot-bulkrole] roles.add lỗi (${member.id}):`,
          err?.message || err
        );
      }
    }
    await sleep(400);
    if ((idx + 1) % 250 === 0) {
      console.log(
        `[bot-bulkrole] Tiến độ ${targetRole.name}: ${idx + 1}/${targets.length} (ok=${ok}, fail=${fail})`
      );
      i.editReply(
        `Tiến độ ${targetRole.name}: ${idx + 1}/${targets.length} (ok: ${ok}, lỗi: ${fail})`
      ).catch(() => {});
    }
  }

  console.log(
    `[bot-bulkrole] Xong ${targetRole.name}: ok=${ok}, fail=${fail}/${targets.length}`
  );
  i.editReply(
    `Xong **${targetRole.name}**: ok **${ok}**, lỗi **${fail}** / ${targets.length}.`
  ).catch(() => {});
});

if (!TOKEN) {
  console.error("[bot-bulkrole] Thiếu DISCORD_TOKEN");
  process.exit(1);
}

client.login(TOKEN).catch((err) => {
  console.error("[bot-bulkrole] Login err:", err);
  process.exit(1);
});
