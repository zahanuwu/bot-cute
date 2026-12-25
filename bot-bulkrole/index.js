require("dotenv").config();
const http = require("http");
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
const PORT = Number(process.env.PORT || 3004);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseDate(input) {
  if (!input) return null;
  const ts = Date.parse(input.trim());
  return Number.isNaN(ts) ? null : ts;
}

const bulkRoleCommand = new SlashCommandBuilder()
  .setName("bulk-role-give")
  .setDescription("Gán role hàng loạt theo bộ lọc cho server")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addRoleOption((o) =>
    o.setName("role").setDescription("Role cần gán (vd: @Buff thủ)").setRequired(true)
  )
  .addRoleOption((o) =>
    o.setName("lacks-role").setDescription("Chỉ lấy người KHÔNG có role này")
  )
  .addStringOption((o) =>
    o.setName("joined-after").setDescription("Vào sau mốc (vd: 2026-12-23)")
  )
  .addStringOption((o) =>
    o.setName("joined-before").setDescription("Vào trước mốc (vd: 2026-12-25)")
  )
  .addIntegerOption((o) =>
    o.setName("limit").setDescription("Giới hạn số người mỗi lượt (0 = tất cả)").setMinValue(0)
  )
  .addBooleanOption((o) =>
    o.setName("dry-run").setDescription("Xem trước số lượng trước khi gán (mặc định true)")
  );

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

client.once("clientReady", async () => {
  console.log(`[bot-bulkrole] Online: ${client.user.tag}`);
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  const body = [bulkRoleCommand.toJSON()];

  try {
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body });
      console.log(`[bot-bulkrole] Đã đăng ký lệnh cho guild ${GUILD_ID}`);
    } else {
      await rest.put(Routes.applicationCommands(client.user.id), { body });
      console.log("[bot-bulkrole] Đã đăng ký lệnh global");
    }
  } catch (err) {
    console.error("[bot-bulkrole] Lỗi đăng ký lệnh:", err);
  }
});

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "bulk-role-give") return;

  const guild = interaction.guild;
  const targetRole = interaction.options.getRole("role", true);
  const lacksRole = interaction.options.getRole("lacks-role");
  const afterTs = parseDate(interaction.options.getString("joined-after"));
  const beforeTs = parseDate(interaction.options.getString("joined-before"));
  const limit = interaction.options.getInteger("limit") ?? 0;
  const dryRun = interaction.options.getBoolean("dry-run") ?? true;

  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return interaction.reply({ content: "Bot thiếu quyền **Manage Roles**.", ephemeral: true });
  }
  if (targetRole.managed || targetRole.position >= me.roles.highest.position) {
    return interaction.reply({
      content: `Role **${targetRole.name}** phải nằm **dưới** role cao nhất của bot.`,
      ephemeral: true,
    });
  }

  await interaction.deferReply({ ephemeral: true });

  const members = await guild.members.fetch();
  let targets = [...members.values()].filter((m) => {
    if (m.user.bot) return false;
    if (m.roles.cache.has(targetRole.id)) return false;
    if (lacksRole && m.roles.cache.has(lacksRole.id)) return false;
    const joined = m.joinedTimestamp ?? 0;
    if (afterTs && joined <= afterTs) return false;
    if (beforeTs && joined >= beforeTs) return false;
    return true;
  });

  if (limit > 0) targets = targets.slice(0, limit);

  if (dryRun) {
    return interaction.editReply(
      `Preview: **${targets.length}** member sẽ nhận **${targetRole.name}**. Chạy lại với \`dry-run:false\` để gán thật.`
    );
  }

  let ok = 0;
  let fail = 0;

  for (let i = 0; i < targets.length; i++) {
    try {
      await targets[i].roles.add(targetRole.id, `bulk-role-give by ${interaction.user.tag}`);
      ok++;
    } catch {
      fail++;
    }
    await sleep(350);

    if ((i + 1) % 250 === 0) {
      const msg = `[bot-bulkrole] ${targetRole.name}: ${i + 1}/${targets.length} (ok: ${ok}, lỗi: ${fail})`;
      console.log(msg);
      interaction.editReply(msg).catch(() => {});
    }
  }

  const doneMsg = `Xong **${targetRole.name}**: thành công **${ok}**, lỗi **${fail}** (tổng quét: ${targets.length}).`;
  console.log(`[bot-bulkrole] ${doneMsg}`);
  interaction.editReply(doneMsg).catch(() => {});
});

if (!TOKEN) {
  console.error("[bot-bulkrole] Thiếu DISCORD_TOKEN (hoặc BOT_TOKEN)!");
  process.exit(1);
}

http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");
  })
  .listen(PORT, () => console.log(`[bot-bulkrole] Healthcheck listening on ${PORT}`));

client.login(TOKEN);
