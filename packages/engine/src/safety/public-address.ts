/**
 * Decides whether an IP address is publicly reachable (ADR-0010).
 *
 * The refused ranges follow the IANA special-purpose address registries
 * (RFC 6890 and its updates): every entry that is not globally reachable, plus
 * multicast and reserved space. Where the registry has a globally reachable
 * sub-block inside a refused block (for example in 192.0.0.0/24 or 2001::/23),
 * the whole block is refused: no website lives there, and refusing is the safe
 * side. IPv4 addresses embedded in IPv6 are extracted and checked as IPv4.
 *
 * ipaddr.js only parses addresses; the policy is this file.
 * https://www.iana.org/assignments/iana-ipv4-special-registry/
 * https://www.iana.org/assignments/iana-ipv6-special-registry/
 */
import ipaddr from 'ipaddr.js';

type Range = readonly [cidr: string, name: string];

const REFUSED_IPV4: readonly Range[] = [
  ['0.0.0.0/8', 'this network'],
  ['10.0.0.0/8', 'private network'],
  ['100.64.0.0/10', 'carrier-grade NAT'],
  ['127.0.0.0/8', 'loopback'],
  ['169.254.0.0/16', 'link-local'],
  ['172.16.0.0/12', 'private network'],
  ['192.0.0.0/24', 'IETF protocol assignments'],
  ['192.0.2.0/24', 'documentation'],
  ['192.88.99.0/24', 'deprecated 6to4 relay'],
  ['192.168.0.0/16', 'private network'],
  ['198.18.0.0/15', 'benchmarking'],
  ['198.51.100.0/24', 'documentation'],
  ['203.0.113.0/24', 'documentation'],
  ['224.0.0.0/4', 'multicast'],
  ['240.0.0.0/4', 'reserved'],
];

const REFUSED_IPV6: readonly Range[] = [
  ['::/128', 'unspecified'],
  ['::1/128', 'loopback'],
  ['::/96', 'deprecated IPv4-compatible'],
  ['64:ff9b:1::/48', 'local-use IPv4/IPv6 translation'],
  ['100::/64', 'discard-only'],
  ['100:0:0:1::/64', 'dummy prefix'],
  ['2001::/23', 'IETF protocol assignments, including Teredo'],
  ['2001:db8::/32', 'documentation'],
  ['3fff::/20', 'documentation'],
  ['5f00::/16', 'segment routing'],
  ['fc00::/7', 'unique-local'],
  ['fe80::/10', 'link-local'],
  ['ff00::/8', 'multicast'],
];

/** IPv6 ranges that carry an IPv4 address, and where it sits (byte offset). */
const EMBEDDED_IPV4: readonly (readonly [cidr: string, offset: number])[] = [
  ['::ffff:0:0/96', 12], // IPv4-mapped
  ['::ffff:0:0:0/96', 12], // IPv4-translated (SIIT)
  ['64:ff9b::/96', 12], // NAT64 well-known prefix
  ['2002::/16', 2], // 6to4
];

/** Global unicast IPv6 space; anything outside it is not a public host. */
const GLOBAL_UNICAST_IPV6 = ipaddr.IPv6.parseCIDR('2000::/3');

const ipv4Ranges = REFUSED_IPV4.map(([cidr, name]) => ({ range: ipaddr.IPv4.parseCIDR(cidr), name }));
const ipv6Ranges = REFUSED_IPV6.map(([cidr, name]) => ({ range: ipaddr.IPv6.parseCIDR(cidr), name }));
const embedded = EMBEDDED_IPV4.map(([cidr, offset]) => ({ range: ipaddr.IPv6.parseCIDR(cidr), offset }));

export type AddressVerdict = { public: true } | { public: false; reason: string };

function checkIPv4(address: ipaddr.IPv4): AddressVerdict {
  const hit = ipv4Ranges.find(({ range }) => address.match(range));
  return hit
    ? { public: false, reason: `${address.toString()} is in the ${hit.name} range` }
    : { public: true };
}

function checkIPv6(address: ipaddr.IPv6): AddressVerdict {
  for (const { range, offset } of embedded) {
    if (address.match(range)) {
      const bytes = address.toByteArray().slice(offset, offset + 4);
      const inner = checkIPv4(new ipaddr.IPv4(bytes));
      return inner.public
        ? inner
        : { public: false, reason: `${address.toString()} embeds an IPv4 address: ${inner.reason}` };
    }
  }
  const hit = ipv6Ranges.find(({ range }) => address.match(range));
  if (hit) return { public: false, reason: `${address.toString()} is in the ${hit.name} range` };
  if (!address.match(GLOBAL_UNICAST_IPV6)) {
    return { public: false, reason: `${address.toString()} is outside global unicast space` };
  }
  return { public: true };
}

/** Checks one IP address literal, IPv4 or IPv6 (without brackets). */
export function checkAddress(ip: string): AddressVerdict {
  if (!ipaddr.isValid(ip)) return { public: false, reason: `"${ip}" is not an IP address` };
  const address = ipaddr.parse(ip);
  return address.kind() === 'ipv4' ? checkIPv4(address as ipaddr.IPv4) : checkIPv6(address as ipaddr.IPv6);
}
