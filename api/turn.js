// Vercel serverless function: hands the browser short-lived TURN relay credentials,
// so players on strict networks (mobile data, school or office wifi) can still connect.
// Keys stay on the server. Set ONE of these in Vercel > Project > Settings > Environment Variables:
//   Metered (metered.ca):     METERED_DOMAIN (e.g. yourapp.metered.live) and METERED_API_KEY
//   Cloudflare Realtime TURN: CF_TURN_KEY_ID and CF_TURN_API_TOKEN
// With neither set it answers 204 and the site falls back to direct (STUN-only) connections.
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { METERED_DOMAIN, METERED_API_KEY, CF_TURN_KEY_ID, CF_TURN_API_TOKEN } = process.env;
    if (CF_TURN_KEY_ID && CF_TURN_API_TOKEN) {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${CF_TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 6 * 3600 }),
      });
      if (!r.ok) throw new Error('cloudflare ' + r.status);
      const j = await r.json();
      const list = Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers];
      return res.status(200).json({ iceServers: list.filter(Boolean) });
    }
    if (METERED_DOMAIN && METERED_API_KEY) {
      const host = METERED_DOMAIN.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      const r = await fetch(`https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`);
      if (!r.ok) throw new Error('metered ' + r.status);
      const list = await r.json();
      return res.status(200).json({ iceServers: Array.isArray(list) ? list : [] });
    }
    return res.status(204).end();
  } catch (e) {
    console.error('turn credentials failed', e.message);
    return res.status(204).end();
  }
};
