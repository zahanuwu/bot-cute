const fs = require('fs');
const path = require('path');

const CHANGELOG_MD = path.join(__dirname, '..', 'CHANGELOG.md');
const HISTORY_DIR = path.join(__dirname, '..', 'data', 'history');

class ChangelogStore {
  record({ actor = 'system', action, target = '', summary, before = null, after = null }) {
    fs.mkdirSync(HISTORY_DIR, { recursive: true });
    const now = new Date();
    const iso = now.toISOString();
    const stamp = iso.replace(/[:.]/g, '-');

    const entry = {
      timestamp: iso,
      actor,
      action,
      target,
      summary,
      before,
      after,
    };

    fs.writeFileSync(
      path.join(HISTORY_DIR, `${stamp}-${action}.json`),
      JSON.stringify(entry, null, 2),
      'utf8'
    );

    if (!fs.existsSync(CHANGELOG_MD)) {
      fs.writeFileSync(CHANGELOG_MD, '# Pricecheck Changelog\n\n', 'utf8');
    }

    const line = `- \`${iso}\` | **${action}** | \`${target || '-'}\` | ${summary} *(by ${actor})*\n`;
    fs.appendFileSync(CHANGELOG_MD, line, 'utf8');
  }

  getRecent(limit = 5) {
    if (!fs.existsSync(HISTORY_DIR)) return [];
    const files = fs
      .readdirSync(HISTORY_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, limit);

    return files.map((file) => {
      const raw = fs.readFileSync(path.join(HISTORY_DIR, file), 'utf8');
      return JSON.parse(raw);
    });
  }
}

module.exports = new ChangelogStore();
