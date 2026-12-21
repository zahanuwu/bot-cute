module.exports = async function(url) {
  const h = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text().catch(() => '');
  const u = [...new Set([...h.matchAll(/https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]+/g)].map(m => m[0]))].slice(0, 30);
  const list = u.length ? u : [url];
  const out = [];
  for (const x of list) {
    const j = await (await fetch('https://spotify.com' + encodeURIComponent(x.replace(/\/intl-[a-z-]+\//i, '/')))).json().catch(() => null);
    if (j?.title) out.push(j.title);
  }
  return out;
};
