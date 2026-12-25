try {
  require("dotenv").config();
} catch (_) {}

const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  PermissionFlagsBits,
  REST,
  Routes,
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN || process.env.BOT_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const parseDate = (s) => (s && !Number.isNaN(Date.parse(s.trim())) ? Date.parse(s.trim()) : null);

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

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });

client.once("clientReady", async () => {
  console.log(`[bot-bulkrole] Online: ${client.user.tag}`);
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  const body = [cmd.toJSON()];
  const route = GUILD_ID
    ? Routes.applicationGuildCommands(client.user.id, GUILD_ID)
    : Routes.applicationCommands(client.user.id);
  await rest.put(route, { body }).catch((e) => console.error("[bot-bulkrole] Register err:", e));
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
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles) || targetRole.position >= me.roles.highest.position) {
    return i.reply({ content: "Thiếu quyền Manage Roles hoặc role cao hơn bot.", ephemeral: true });
  }

  await i.deferReply({ ephemeral: true });
  const members = await i.guild.members.fetch();
  let targets = [...members.values()].filter((m) => {
    if (m.user.bot || m.roles.cache.has(targetRole.id)) return false;
    if (lacksRole && m.roles.cache.has(lacksRole.id)) return false;
    const j = m.joinedTimestamp ?? 0;
    return (!afterTs || j > afterTs) && (!beforeTs || j < beforeTs);
  });
  if (limit > 0) targets = targets.slice(0, limit);

  if (dryRun) {
    return i.editReply(`Preview: **${targets.length}** member sẽ nhận **${targetRole.name}**.`);
  }

  let ok = 0, fail = 0;
  for (let idx = 0; idx < targets.length; idx++) {
    try { await targets[idx].roles.add(targetRole.id); ok++; } catch { fail++; }
    await sleep(350);
    if ((idx + 1) % 250 === 0) {
      i.editReply(`Tiến độ ${targetRole.name}: ${idx + 1}/${targets.length} (ok: ${ok}, lỗi: ${fail})`).catch(() => {});
    }
  }
  i.editReply(`Xong **${targetRole.name}**: ok **${ok}**, lỗi **${fail}** / ${targets.length}.`).catch(() => {});
});

if (!TOKEN) { console.error("[bot-bulkrole] Thiếu DISCORD_TOKEN"); process.exit(1); }
client.login(TOKEN);
