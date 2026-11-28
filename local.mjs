import {createServer} from 'node:http';
import {createApplication} from './application.mjs';

const port = Number(process.env.DELMA_PORT || 4173);
const host = process.env.DELMA_HOST || '127.0.0.1';
const origin = new URL(process.env.DELMA_ORIGIN || 'http://127.0.0.1:' + port).origin;
const behindAlb = process.env.DELMA_TRUST_ALB === '1';
const app = await createApplication(origin);

async function send(res, response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD', 'POST'].includes(req.method)) {
      await send(res, Response.json({error: 'Method not allowed.'}, {status: 405}));
      req.resume();
      return;
    }
    const url = new URL(req.url, origin);
    if (url.origin !== origin) {
      await send(res, Response.json({error: 'Invalid URL.'}, {status: 400}));
      req.resume();
      return;
    }
    let body;
    if (req.method === 'POST') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req.iterator({destroyOnReturn: false})) {
        size += chunk.length;
        if (size > 16000) {
          res.setHeader('Connection', 'close');
          await send(res, Response.json({error: 'Request is too large.'}, {status: 413}));
          req.resume();
          return;
        }
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }
    const request = new Request(url, {method: req.method, headers: req.headers, body});
    const forwarded = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',').at(-1).trim() : '';
    const ip = (behindAlb && forwarded) || req.socket.remoteAddress || 'unknown';
    await send(res, await app.fetch(request, ip));
  } catch (error) {
    console.error('Delma request failed', error.message);
    if (!res.headersSent) await send(res, Response.json({error: 'Service unavailable.'}, {status: 503}));
    else res.end();
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(port, host, () => console.log('Delma listening on ' + host + ':' + port));
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(() => app.close()));
}
