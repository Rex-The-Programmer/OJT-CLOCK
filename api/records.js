const KEY = 'ojt-clock:records';

function send(res, status, body) {
  res.status(status).json(body);
}

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    const error = new Error('Shared storage is not configured. Add the Upstash Redis environment variables in Vercel.');
    error.status = 503;
    throw error;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  const result = await response.json();
  if (!response.ok || result.error) {
    throw new Error('The shared database request failed.');
  }
  return result.result;
}

function validId(id) {
  return typeof id === 'string' && /^(settings|e[a-z0-9]+)$/.test(id);
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const values = await redis(['HGETALL', KEY]);
      const records = [];
      for (let i = 0; i < values.length; i += 2) {
        records.push({ ...JSON.parse(values[i + 1]), id: values[i] });
      }
      return send(res, 200, { records });
    }

    if (req.method === 'PUT') {
      const { id, value } = req.body || {};
      if (!validId(id) || !value || typeof value !== 'object' || Array.isArray(value)) {
        return send(res, 400, { error: 'Invalid record.' });
      }
      await redis(['HSET', KEY, id, JSON.stringify(value)]);
      return send(res, 200, { ok: true });
    }

    if (req.method === 'DELETE') {
      const { id } = req.body || {};
      if (!validId(id) || id === 'settings') {
        return send(res, 400, { error: 'Invalid record.' });
      }
      await redis(['HDEL', KEY, id]);
      return send(res, 200, { ok: true });
    }

    res.setHeader('Allow', 'GET, PUT, DELETE');
    return send(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    console.error('Record storage request failed:', error);
    return send(res, error.status || 500, {
      error: error.status ? error.message : 'The shared record could not be accessed.',
    });
  }
};
