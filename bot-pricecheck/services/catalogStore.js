const fs = require('fs');
const path = require('path');
const changelogStore = require('./changelogStore');

const DATA_PATH = path.join(__dirname, '..', 'data', 'catalog.json');
const TIERS_PATH = path.join(__dirname, '..', 'data', 'tiers.json');
const BACKUP_DIR = path.join(__dirname, '..', 'data', 'backups');

class CatalogStore {
  constructor() {
    this.data = { items: [] };
    this.tiers = {};
    this.reload();
  }

  reload(actor = 'system') {
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    this.data = Array.isArray(parsed.items) ? parsed : { items: [] };

    if (fs.existsSync(TIERS_PATH)) {
      const rawTiers = JSON.parse(fs.readFileSync(TIERS_PATH, 'utf8'));
      this.tiers = rawTiers.tiers || {};
    } else {
      this.tiers = {};
    }

    changelogStore.record({
      actor,
      action: 'reload',
      target: 'catalog.json + tiers.json',
      summary: `Reload ${this.data.items.length} món & ${Object.keys(this.tiers).length} bậc giá`,
    });
    return this.data;
  }

  getItems() {
    return this.data.items;
  }

  getTiers() {
    return this.tiers;
  }

  backup() {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(BACKUP_DIR, `catalog-${stamp}.json`);
    fs.copyFileSync(DATA_PATH, file);
    return file;
  }

  save(nextData) {
    this.backup();
    this.data = nextData;
    fs.writeFileSync(DATA_PATH, JSON.stringify(this.data, null, 2), 'utf8');
  }

  upsertItem(item, actor = 'staff') {
    const idx = this.data.items.findIndex((x) => x.id === item.id);
    const before = idx >= 0 ? { ...this.data.items[idx] } : null;

    if (idx >= 0) {
      this.data.items[idx] = { ...this.data.items[idx], ...item };
    } else {
      this.data.items.push({
        subtitle: '',
        aliases: [],
        urls: [],
        comboNote: '',
        trustScore: 0,
        ...item,
      });
    }

    const after = { ...this.data.items[idx >= 0 ? idx : this.data.items.length - 1] };
    this.save(this.data);

    changelogStore.record({
      actor,
      action: before ? 'update-item' : 'add-item',
      target: item.id,
      summary: `${before ? 'Cập nhật' : 'Thêm'} món "${after.name}"`,
      before,
      after,
    });
  }

  boostTrust(itemId, delta = 1, actor = 'member') {
    const item = this.data.items.find((x) => x.id === itemId);
    if (!item) return;
    const beforeScore = item.trustScore || 0;
    item.trustScore = beforeScore + delta;
    this.save(this.data);

    changelogStore.record({
      actor,
      action: 'trust',
      target: itemId,
      summary: `trustScore ${beforeScore} -> ${item.trustScore}`,
      before: { trustScore: beforeScore },
      after: { trustScore: item.trustScore },
    });
  }
}

module.exports = new CatalogStore();
