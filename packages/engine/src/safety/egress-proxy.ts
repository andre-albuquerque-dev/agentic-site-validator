/**
 * The egress proxy (ADR-0016): the browser's only way out. For every request
 * it resolves the host, requires every address to be public (ADR-0010), and
 * connects to the address it checked. The browser never resolves names itself,
 * so a host that answers with a public address first and a private one later
 * (DNS rebinding) cannot steer it into the user's network.
 *
 * Plain HTTP requests arrive in absolute form and are forwarded; HTTPS and
 * WebSockets arrive as CONNECT tunnels (RFC 9110, section 9.3.6). The browser
 * sees a refused request as a failed connection, never as an HTTP status.
 */
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { errorMessage } from '../core/errors.ts';
import { ensurePublicHost, type HostCheckOptions } from './url-intake.ts';

/** Opens the TCP connection to a checked address. Injectable so tests never leave the machine. */
export type Dial = (address: string, port: number) => net.Socket;

export interface EgressProxyOptions extends HostCheckOptions {
  dial?: Dial;
}

export interface Refusal {
  host: string;
  reason: string;
}

/** Headers that describe one connection and must not cross the proxy (RFC 9110, section 7.6.1). */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function endToEnd(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  return Object.fromEntries(
    Object.entries(headers).filter(([name, value]) => value !== undefined && !HOP_BY_HOP.has(name)),
  );
}

/** Parses `host:port` (CONNECT) or an absolute `http:` URL (forwarding); undefined when malformed. */
function parseTarget(text: string | undefined, kind: 'authority' | 'absolute'): URL | undefined {
  try {
    const url = new URL(kind === 'authority' ? `https://${text ?? ''}` : (text ?? ''));
    if (kind === 'absolute' && url.protocol !== 'http:') return undefined;
    return url.hostname ? url : undefined;
  } catch {
    return undefined;
  }
}

const defaultDial: Dial = (address, port) => net.connect({ host: address, port });

export class EgressProxy {
  readonly #server = http.createServer();
  readonly #options: HostCheckOptions;
  readonly #dial: Dial;
  readonly #refusals: Refusal[] = [];
  readonly #tunnels = new Set<Duplex>();

  private constructor({ dial, ...options }: EgressProxyOptions) {
    this.#options = options;
    this.#dial = dial ?? defaultDial;
    this.#server.on('request', (req, res) => void this.#forward(req, res));
    this.#server.on('connect', (req: http.IncomingMessage, client: Duplex, head: Buffer) => {
      void this.#tunnel(req, client, head);
    });
  }

  /** Starts a proxy on a free loopback port. */
  static async start(options: EgressProxyOptions = {}): Promise<EgressProxy> {
    const proxy = new EgressProxy(options);
    await new Promise<void>((resolve, reject) => {
      proxy.#server.once('error', reject);
      proxy.#server.listen(0, '127.0.0.1', resolve);
    });
    return proxy;
  }

  /** The address to give the browser as its proxy server. */
  get url(): string {
    const { port } = this.#server.address() as net.AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  /** Every host the proxy refused, with the reason. */
  get refusals(): readonly Refusal[] {
    return this.#refusals;
  }

  async close(): Promise<void> {
    for (const tunnel of this.#tunnels) tunnel.destroy();
    this.#server.closeAllConnections();
    await new Promise<void>((resolve) =>
      this.#server.close(() => {
        resolve();
      }),
    );
  }

  /** Resolves and checks the host now, for this connection: the address to connect to, or why not. */
  async #pin(url: URL): Promise<{ address: string } | { reason: string }> {
    try {
      const [address] = await ensurePublicHost(url, this.#options);
      if (address) return { address };
      throw new Error(`${url.hostname} has no addresses`);
    } catch (error) {
      const refusal = { host: url.hostname, reason: errorMessage(error) };
      this.#refusals.push(refusal);
      return refusal;
    }
  }

  async #forward(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const target = parseTarget(req.url, 'absolute');
    if (!target) {
      res.writeHead(400).end();
      return;
    }
    const port = Number(target.port || 80);
    const pinned = await this.#pin(target);
    if ('reason' in pinned) {
      // A refusal is a failed connection, as for a tunnel: an HTTP status here
      // would read as the site's own answer.
      req.socket.destroy();
      return;
    }
    const upstream = http.request(
      {
        method: req.method,
        path: `${target.pathname}${target.search}`,
        headers: endToEnd(req.headers),
        setHost: false,
        // Without an `agent` option, Node uses this connection and no pooled one.
        createConnection: () => this.#dial(pinned.address, port),
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, endToEnd(response.headers));
        response.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  }

  async #tunnel(req: http.IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
    this.#track(client);
    const target = parseTarget(req.url, 'authority');
    if (!target) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const pinned = await this.#pin(target);
    if ('reason' in pinned) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = this.#track(this.#dial(pinned.address, Number(target.port || 443)));
    let connected = false;
    upstream.once('connect', () => {
      connected = true;
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(client).pipe(upstream);
    });
    upstream.on('error', () => {
      if (connected) client.destroy();
      else client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });
    client.on('error', () => upstream.destroy());
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  }

  #track<T extends Duplex>(socket: T): T {
    this.#tunnels.add(socket);
    socket.on('close', () => this.#tunnels.delete(socket));
    return socket;
  }
}
