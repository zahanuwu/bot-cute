module.exports = async function(url) {
  const clean = url.split('?')[0].replace(/\/intl-[a-z-]+\//i, '/');
  const m = clean.match(/\/(playlist|album|track)\/([a-zA-Z0-9]+)/);
  if (!m) return [];
  const base = 'https://open.' + 'spotify.com';
  const h = await (await fetch(base + '/embed/' + m[1] + '/' + m[2], { headers: { 'User-Agent': 'Mozilla/5.0' } })).text().catch(() => '');
  const next = h.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (next) {
    try {
      const data = JSON.parse(next[1]);
      const entity = data?.props?.pageProps?.state?.data?.entity;
      if (entity?.trackList?.length) {
        return entity.trackList.slice(0, 100).map(t => (t.title + ' ' + (t.subtitle || '')).trim());
      }
      if (entity?.title) return [(entity.title + ' ' + (entity.subtitle || '')).trim()];
    } catch (e) {}
  }
  const j = await (await fetch(base + '/oembed?url=' + encodeURIComponent(clean))).json().catch(() => null);
  return j?.title ? [j.title] : [];
};
