module.exports = {
  token: process.env.PRICECHECK_TOKEN,
  guildId: process.env.PRICECHECK_GUILD_ID || '',
  panelChannelId: process.env.PRICECHECK_CHANNEL_ID || '',
  ticketChannelUrl: process.env.TICKET_CHANNEL_URL || 'https://discord.com',
  auditLogChannelId: process.env.AUDIT_LOG_CHANNEL_ID || '',
  staffRoleIds: (process.env.STAFF_ROLE_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cooldownMs: (Number(process.env.COOLDOWN_SECONDS) || 5) * 1000,
  embedColor: Number((process.env.EMBED_COLOR || '#FF7EB6').replace('#', '0x')),
};
