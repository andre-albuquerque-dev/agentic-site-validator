/**
 * The egress proxy (ADR-0016): the browser's only way out. For every request
 * it resolves the host, requires every address to be public (ADR-0010), and
 * connects to the address it checked. The browser never resolves names itself,
 * so a host that answers with a public address first and a private one later
 * (DNS rebinding) cannot steer it into the user's network.
 *
 * Plain HTTP requests arrive in absolute form and are forwarded; HTTPS and
 * WebSockets arrive as CONNECT tunnels (RFC 9110, section 9.3.6). The browser
 * sees a refused request, or an address that does not answer, as a failed
 * connection, never as an HTTP status.
 *
 * With a proxy, the browser no longer races IPv6 against IPv4 itself, so the
 * proxy does it, over the checked addresses only (Happy Eyeballs, RFC 8305).
 */
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { errorMessage } from '../core/errors.ts';
import { ensurePublicHost, type HostCheckOptions } from './url-intake.ts';

/** A host name and every address checked for it, for one connection. */
export interface DialTarget {
  host: string;
  addresses: readonly string[];
  port: number;
}

/** Opens the TCP connection to one of the checked addresses. Injectable so tests never leave the machine. */
export type Dial = (target: DialTarget) => net.Socket;

export interface EgressProxyOptions extends HostCheckOptions {
  dial?: Dial;
}

export interface Refusal {
  host: string;
  reason: string;
  /** Connections refused for this host with this reason. */
  count: number;
}

/**
 * Distinct refusals kept for the report. A DNS that blocks ads answers 0.0.0.0
 * for every tracker, so one page can be refused thousands of times; past the
 * limit only the total grows.
 */
export const MAX_REFUSALS_KEPT = 100;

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

/** Answers name lookups with the checked addresses, so the connection makes no second DNS query (ADR-0016). */
export function pinnedLookup(addresses: readonly string[]): net.LookupFunction {
  const entries = addresses.map((address) => ({ address, family: net.isIP(address) }));
  return (_hostname, options, callback) => {
    if (options.all) callback(null, entries);
    else callback(null, entries[0]?.address ?? '', entries[0]?.family);
  };
}

/**
 * Tries the checked addresses, IPv6 and IPv4 in turn, 250 ms apart, and keeps
 * the first that connects (Node's `autoSelectFamily`), so a host with a broken
 * IPv6 route still loads, as it would without the proxy.
 */
const defaultDial: Dial = ({ host, addresses, port }) =>
  net.connect({ host, port, autoSelectFamily: true, lookup: pinnedLookup(addresses) });

export class EgressProxy {
  readonly #server = http.createServer();
  readonly #options: HostCheckOptions;
  readonly #dial: Dial;
  readonly #refusals = new Map<string, Refusal>();
  #refused = 0;
  readonly #tunnels = new Set<Duplex>();

  private constructor({ dial, ...options }: EgressProxyOptions) {
    this.#options = options;
    this.#dial = dial ?? defaultDial;
    this.#server.on('request', (req, res) => {
      // Nothing a site or a page sends may end the process: what fails here is a failed connection.
      this.#forward(req, res).catch(() => req.socket.destroy());
    });
    this.#server.on('connect', (req: http.IncomingMessage, client: Duplex, head: Buffer) => {
      this.#tunnel(req, client, head).catch(() => client.destroy());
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

  /** The hosts the proxy refused, each with the reason and how many times, up to MAX_REFUSALS_KEPT. */
  get refusals(): readonly Refusal[] {
    return [...this.#refusals.values()];
  }

  /** Every connection refused, including those past the list's limit. */
  get refusedCount(): number {
    return this.#refused;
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

  /** Resolves and checks the host now, for this connection: where to connect, or why not. */
  async #pin(url: URL, port: number): Promise<DialTarget | { reason: string }> {
    try {
      return { host: url.hostname, addresses: await ensurePublicHost(url, this.#options), port };
    } catch (error) {
      const reason = errorMessage(error);
      this.#refuse(url.hostname, reason);
      return { reason };
    }
  }

  #refuse(host: string, reason: string): void {
    this.#refused++;
    const key = `${host}\n${reason}`;
    const known = this.#refusals.get(key);
    if (known) known.count++;
    else if (this.#refusals.size < MAX_REFUSALS_KEPT) this.#refusals.set(key, { host, reason, count: 1 });
  }

  async #forward(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const target = parseTarget(req.url, 'absolute');
    if (!target) {
      res.writeHead(400).end();
      return;
    }
    const pinned = await this.#pin(target, Number(target.port || 80));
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
        createConnection: () => this.#dial(pinned),
      },
      (response) => {
        // A site can cut its answer short: the browser must see that, not wait for the rest.
        response.on('close', () => {
          if (!response.complete) req.socket.destroy();
        });
        try {
          res.writeHead(response.statusCode ?? 0, endToEnd(response.headers));
        } catch {
          // Node's client accepts answers its server refuses to write, such as status 099.
          upstream.destroy();
          req.socket.destroy();
          return;
        }
        response.pipe(res);
      },
    );
    // The address did not answer, or the connection broke: a failed connection for the
    // browser too. A 502 written here would read as the site's own answer.
    upstream.on('error', () => req.socket.destroy());
    // An upgrade nobody asked for (the proxy strips the header) is not an answer.
    upstream.on('upgrade', (_response, socket) => {
      socket.destroy();
      req.socket.destroy();
    });
    // The browser gave up on the request: stop the upstream one too, so it holds no socket.
    res.on('close', () => {
      if (!res.writableFinished) upstream.destroy();
    });
    req.pipe(upstream);
  }

  async #tunnel(req: http.IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
    this.#track(client);
    // Before the name is resolved: a client that breaks off meanwhile must not raise an unhandled error.
    client.on('error', () => client.destroy());
    const target = parseTarget(req.url, 'authority');
    if (!target) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const pinned = await this.#pin(target, Number(target.port || 443));
    if ('reason' in pinned) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    if (client.destroyed) return;
    const upstream = this.#track(this.#dial(pinned));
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
