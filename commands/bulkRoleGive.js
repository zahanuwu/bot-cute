const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseDate(input) {
  if (!input) return null;
  const ts = Date.parse(input.trim());
  return Number.isNaN(ts) ? null : ts;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bulk-role-give')
    .setDescription('Gán role hàng loạt theo bộ lọc cho server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addRoleOption((o) =>
      o.setName('role').setDescription('Role cần gán (vd: @Buff thủ)').setRequired(true)
    )
    .addRoleOption((o) =>
      o.setName('lacks-role').setDescription('Chỉ lấy người KHÔNG có role này')
    )
    .addStringOption((o) =>
      o.setName('joined-after').setDescription('Vào sau mốc (vd: 2026-12-23)')
    )
    .addStringOption((o) =>
      o.setName('joined-before').setDescription('Vào trước mốc (vd: 2026-12-25)')
    )
    .addIntegerOption((o) =>
      o.setName('limit').setDescription('Giới hạn số người mỗi lượt (mặc định 0 = tất cả)').setMinValue(0)
    )
    .addBooleanOption((o) =>
      o.setName('dry-run').setDescription('Xem trước số lượng trước khi gán thật (mặc định true)')
    ),

  async execute(interaction) {
    const guild = interaction.guild;
    const targetRole = interaction.options.getRole('role', true);
    const lacksRole = interaction.options.getRole('lacks-role');
    const afterTs = parseDate(interaction.options.getString('joined-after'));
    const beforeTs = parseDate(interaction.options.getString('joined-before'));
    const limit = interaction.options.getInteger('limit') ?? 0;
    const dryRun = interaction.options.getBoolean('dry-run') ?? true;

    const me = guild.members.me ?? (await guild.members.fetchMe());
    if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return interaction.reply({ content: 'Bot thiếu quyền **Manage Roles**.', ephemeral: true });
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
      const m = targets[i];
      try {
        await m.roles.add(targetRole.id, `bulk-role-give by ${interaction.user.tag}`);
        ok++;
      } catch {
        fail++;
      }
      await sleep(350);

      if ((i + 1) % 250 === 0) {
        await interaction.editReply(
          `Đang gán **${targetRole.name}**: ${i + 1}/${targets.length} (ok: ${ok}, lỗi: ${fail})...`
        );
      }
    }

    return interaction.editReply(
      `Xong **${targetRole.name}**: thành công **${ok}**, lỗi **${fail}** (tổng quét: ${targets.length}).`
    );
  },
};
