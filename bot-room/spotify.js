module.exports = async function(url) {
  const clean = url.split('?')[0].replace(/\/intl-[a-z-]+\//i, '/');
  const m = clean.match(/\/(playlist|album|track)\/([a-zA-Z0-9]+)/);
  if (!m) return [];
  const embedUrl = 'https://spotify.com' + m[1] + '/' + m[2];
  const h = await (await fetch(embedUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text().catch(() => '');
  const next = h.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (next) {
    try {
      const data = JSON.parse(next[1]);
      const entity = data?.props?.pageProps?.state?.data?.entity;
      if (entity?.trackList?.length) {
        return entity.trackList.slice(0, 25).map(t => (t.title + ' ' + (t.subtitle || '')).trim());
      }
      if (entity?.title) return [(entity.title + ' ' + (entity.subtitle || '')).trim()];
    } catch (e) {}
  }
  const j = await (await fetch('https://spotify.com' + encodeURIComponent(clean))).json().catch(() => null);
  return j?.title ? [j.title] : [];
};
