module.exports = async function(url) {
  const h = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text().catch(() => '');
  const ids = [...new Set([...h.matchAll(/\/track\/([a-zA-Z0-9]{22})/g)].map(m => m[1]))].slice(0, 25);
  const list = ids.length ? ids.map(id => 'https://spotify.com' + id) : [url.replace(/\/intl-[a-z-]+\//i, '/')];
  const out = [];
  for (const x of list) {
    const j = await (await fetch('https://spotify.com' + encodeURIComponent(x))).json().catch(() => null);
    if (j?.title) out.push(j.title);
  }
  return out;
};
