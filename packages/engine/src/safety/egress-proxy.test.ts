import http from 'node:http';
import net from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EgressProxy, MAX_REFUSALS_KEPT, type Dial } from './egress-proxy.ts';

const PUBLIC = '93.184.215.14';

/** A local server standing in for every remote host; it echoes what it received. */
let target: http.Server;
let targetPort: number;
let proxy: EgressProxy | undefined;

beforeAll(async () => {
  target = http.createServer((req, res) => {
    res.setHeader('set-cookie', ['a=1', 'b=2']);
    res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers }));
  });
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  targetPort = (target.address() as net.AddressInfo).port;
});
afterAll(
  () =>
    new Promise<void>((resolve) =>
      target.close(() => {
        resolve();
      }),
    ),
);
afterEach(async () => {
  await proxy?.close();
  proxy = undefined;
});

/** Records where the proxy connects, and connects to the local target instead. */
function recordingDial(): { dial: Dial; dialed: string[] } {
  const dialed: string[] = [];
  return {
    dialed,
    dial: ({ addresses, port }) => {
      dialed.push(`${addresses.join(',')}:${port}`);
      return net.connect({ host: '127.0.0.1', port: targetPort });
    },
  };
}

/** A sequence of DNS answers, one per lookup; the last one repeats. */
function answers(...sequence: string[][]): (host: string) => Promise<string[]> {
  let call = 0;
  return () => Promise.resolve(sequence[Math.min(call++, sequence.length - 1)] ?? []);
}

/** The status of a request whose connection the proxy closed. */
const REFUSED = 0;

interface Reply {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}

function viaProxy(url: string, headers: http.OutgoingHttpHeaders = {}): Promise<Reply> {
  const { host, port } = new URL(proxy?.url ?? '');
  return new Promise((resolve) => {
    const req = http.request({
      host: host.split(':')[0],
      port,
      path: url,
      headers: { ...headers, host: new URL(url).host },
    });
    req.on('response', (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => (body += chunk.toString()));
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body, headers: res.headers });
      });
    });
    // A refused request is a closed connection, with no answer at all.
    req.on('error', () => {
      resolve({ status: REFUSED, body: '', headers: {} });
    });
    req.end();
  });
}

/** Opens a CONNECT tunnel and sends one plain HTTP request through it. */
function viaTunnel(authority: string): Promise<{ status: number; response: string }> {
  const { port } = new URL(proxy?.url ?? '');
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'CONNECT', path: authority });
    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        resolve({ status: res.statusCode ?? 0, response: '' });
        return;
      }
      let response = '';
      socket.on('data', (chunk: Buffer) => (response += chunk.toString()));
      socket.on('end', () => {
        resolve({ status: 200, response });
      });
      socket.write(`GET /through-tunnel HTTP/1.1\r\nHost: ${authority}\r\nConnection: close\r\n\r\n`);
    });
    req.on('error', reject);
    req.end();
  });
}

describe('EgressProxy: plain HTTP', () => {
  it('connects to the address it checked and keeps the host name in the request', async () => {
    const { dial, dialed } = recordingDial();
    proxy = await EgressProxy.start({ lookup: answers([PUBLIC]), dial });
    const reply = await viaProxy('http://shop.example:8080/p?id=1', { 'proxy-authorization': 'Basic x' });
    const echoed = JSON.parse(reply.body) as { url: string; headers: Record<string, string> };
    expect(reply.status).toBe(200);
    expect(dialed).toEqual([`${PUBLIC}:8080`]);
    expect(echoed.url).toBe('/p?id=1');
    expect(echoed.headers.host).toBe('shop.example:8080');
    expect(echoed.headers['proxy-authorization']).toBeUndefined();
    expect(reply.headers['set-cookie']).toEqual(['a=1', 'b=2']);
  });

  it('refuses a host that resolves to a private address, without connecting', async () => {
    const { dial, dialed } = recordingDial();
    proxy = await EgressProxy.start({ lookup: answers(['10.0.0.5']), dial });
    const reply = await viaProxy('http://intranet.example/');
    expect(reply.status).toBe(REFUSED);
    expect(dialed).toEqual([]);
    expect(proxy.refusals.map((r) => r.host)).toEqual(['intranet.example']);
    expect(proxy.refusals[0]?.reason).toContain('10.0.0.5');
  });

  it('refuses a host that rebinds to a loopback address after a public first answer', async () => {
    const { dial, dialed } = recordingDial();
    proxy = await EgressProxy.start({ lookup: answers([PUBLIC], ['127.0.0.1']), dial });
    expect((await viaProxy('http://rebind.example/page')).status).toBe(200);
    expect((await viaProxy('http://rebind.example/image.png')).status).toBe(REFUSED);
    expect(dialed).toEqual([`${PUBLIC}:80`]);
  });

  it('refuses a loopback literal and an unresolvable host', async () => {
    proxy = await EgressProxy.start({ lookup: () => Promise.reject(new Error('ENOTFOUND')) });
    expect((await viaProxy(`http://127.0.0.1:${targetPort}/`)).status).toBe(REFUSED);
    expect((await viaProxy('http://nowhere.example/')).status).toBe(REFUSED);
    expect(proxy.refusals.map((r) => r.host)).toEqual(['127.0.0.1', 'nowhere.example']);
  });

  it('reaches a local server only when local targets are allowed', async () => {
    proxy = await EgressProxy.start({ allowLocal: true });
    const reply = await viaProxy(`http://127.0.0.1:${targetPort}/local`);
    expect(reply.status).toBe(200);
    expect(reply.body).toContain('/local');
  });

  it('falls back to the next checked address when the first one refuses, as browsers do (RFC 8305)', async () => {
    proxy = await EgressProxy.start({ allowLocal: true, lookup: answers(['::1', '127.0.0.1']) });
    const reply = await viaProxy(`http://dual-stack.example:${targetPort}/both`);
    expect(reply.status).toBe(200);
    expect(reply.body).toContain('/both');
  });

  it('counts repeated refusals of a host, and keeps a bounded list', async () => {
    proxy = await EgressProxy.start({ lookup: answers(['0.0.0.0']) });
    for (let i = 0; i < 3; i++) await viaProxy('http://ads.example/pixel.gif');
    expect(proxy.refusals.map((r) => [r.host, r.count])).toEqual([['ads.example', 3]]);
    for (let i = 0; i < MAX_REFUSALS_KEPT; i++) await viaProxy(`http://tracker-${i}.example/`);
    expect(proxy.refusals).toHaveLength(MAX_REFUSALS_KEPT);
    expect(proxy.refusedCount).toBe(MAX_REFUSALS_KEPT + 3);
  });

  it('closes the upstream request when the browser gives up on it', async () => {
    const upstreamClosed = Promise.withResolvers<undefined>();
    const endless = http.createServer((_req, res) => {
      res.on('close', () => {
        upstreamClosed.resolve(undefined);
      });
      res.writeHead(200).write('first chunk');
    });
    await new Promise<void>((resolve) => endless.listen(0, '127.0.0.1', resolve));
    const { port } = endless.address() as net.AddressInfo;
    proxy = await EgressProxy.start({ allowLocal: true });
    const { port: proxyPort } = new URL(proxy.url);
    const req = http.request({ host: '127.0.0.1', port: proxyPort, path: `http://127.0.0.1:${port}/` });
    req.on('response', (res) => res.once('data', () => req.destroy()));
    req.on('error', () => undefined);
    req.end();
    await upstreamClosed.promise;
    await new Promise<void>((resolve) =>
      endless.close(() => {
        resolve();
      }),
    );
  });

  it('fails the connection, never answering with a status, when the checked address does not accept it', async () => {
    const closed = net.createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const { port } = closed.address() as net.AddressInfo;
    await new Promise<void>((resolve) =>
      closed.close(() => {
        resolve();
      }),
    );
    proxy = await EgressProxy.start({ allowLocal: true });
    expect((await viaProxy(`http://127.0.0.1:${port}/`)).status).toBe(REFUSED);
  });
});

describe('EgressProxy: hostile answers (ADR-0039)', () => {
  /** A site that answers every request with these bytes and closes. */
  async function answering(bytes: string): Promise<Reply> {
    const site = net.createServer((socket) => {
      socket.on('error', () => undefined);
      socket.once('data', () => socket.end(bytes));
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
    const { port } = site.address() as net.AddressInfo;
    try {
      proxy = await EgressProxy.start({ allowLocal: true });
      return await viaProxy(`http://127.0.0.1:${port}/`);
    } finally {
      site.close();
    }
  }

  it.each([
    ['a status Node refuses to write', 'HTTP/1.1 099 X\r\ncontent-length: 0\r\n\r\n'],
    ['an upgrade nobody asked for', 'HTTP/1.1 101 X\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n'],
    ['no HTTP at all', 'garbage\r\n\r\n'],
  ])('reads %s as a failed connection, and the process goes on', async (_what, bytes) => {
    expect((await answering(bytes)).status).toBe(REFUSED);
  });

  it('ends the connection when the site cuts its answer short', async () => {
    const site = net.createServer((socket) => {
      socket.on('error', () => undefined);
      socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\ncontent-length: 50\r\n\r\nabc'));
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
    const { port } = site.address() as net.AddressInfo;
    proxy = await EgressProxy.start({ allowLocal: true });
    const via = new URL(proxy.url);
    const cut = new Promise<boolean>((resolve) => {
      http.get({ host: via.hostname, port: via.port, path: `http://127.0.0.1:${port}/` }, (res) => {
        res.on('error', () => undefined);
        res.on('close', () => {
          resolve(!res.complete);
        });
        res.resume();
      });
    });
    await expect(cut).resolves.toBe(true);
    site.close();
  });

  it('survives a client that breaks off while its host is being resolved', async () => {
    let release: (addresses: string[]) => void = () => undefined;
    const { dial, dialed } = recordingDial();
    proxy = await EgressProxy.start({ dial, lookup: () => new Promise((resolve) => (release = resolve)) });
    const via = new URL(proxy.url);
    const client = net.connect(Number(via.port), via.hostname);
    client.on('error', () => undefined);
    client.write('CONNECT shop.example:443 HTTP/1.1\r\nhost: shop.example\r\n\r\n');
    await new Promise((resolve) => setTimeout(resolve, 100));
    client.resetAndDestroy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    release([PUBLIC]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dialed).toEqual([]);
  });
});

describe('EgressProxy: CONNECT tunnels', () => {
  it('opens a tunnel to the checked address', async () => {
    const { dial, dialed } = recordingDial();
    proxy = await EgressProxy.start({ lookup: answers([PUBLIC]), dial });
    const { status, response } = await viaTunnel('secure.example:443');
    expect(status).toBe(200);
    expect(response).toContain('/through-tunnel');
    expect(dialed).toEqual([`${PUBLIC}:443`]);
  });

  it('refuses a tunnel to a host that rebinds to a private address', async () => {
    const { dial, dialed } = recordingDial();
    proxy = await EgressProxy.start({ lookup: answers([PUBLIC], ['192.168.1.1']), dial });
    expect((await viaTunnel('rebind.example:443')).status).toBe(200);
    expect((await viaTunnel('rebind.example:443')).status).toBe(403);
    expect(dialed).toEqual([`${PUBLIC}:443`]);
  });

  it('refuses an IPv4 address embedded in IPv6', async () => {
    proxy = await EgressProxy.start();
    expect((await viaTunnel('[::ffff:127.0.0.1]:443')).status).toBe(403);
    expect(proxy.refusals[0]?.reason).toContain('embeds an IPv4 address');
  });
});
