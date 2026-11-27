/** Exact hostname, `*.example.com` for any subdomain, or a RegExp tested against the hostname. */
export type HostRule = string | RegExp;
export type HostPolicy = readonly HostRule[] | ((hostname: string) => boolean);

const IPV4_LOOPBACK = /^127(?:\.\d{1,3}){3}$/;

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || IPV4_LOOPBACK.test(host) || host === '[::1]' || host === '::1';
}

function matches(hostname: string, rule: HostRule): boolean {
  if (rule instanceof RegExp) {
    rule.lastIndex = 0; // g/y flags make test() stateful
    return rule.test(hostname);
  }
  const entry = rule.trim().toLowerCase();
  if (!entry) return false;
  if (entry.startsWith('*.')) return hostname.endsWith(entry.slice(1)) && hostname.length > entry.length - 1;
  return hostname === entry;
}

/** Loopback is always allowed; other hosts only when a rule matches. */
export function hostAllowed(hostname: string, policy: HostPolicy = []): boolean {
  const host = hostname.toLowerCase();
  if (isLoopbackHost(host)) return true;
  return typeof policy === 'function' ? policy(host) : policy.some(rule => matches(host, rule));
}

/** Hostname of a Host header value (`example.com:3000` → `example.com`), or null when malformed. */
export function hostnameOf(host: string): string | null {
  try {
    const url = new URL(`http://${host}`);
    const normalised = host.toLowerCase();
    // Anything beyond host[:port] (paths, credentials) changes what URL parses: refuse it.
    return url.host === normalised || `${url.host}:80` === normalised ? url.hostname : null;
  } catch { return null; }
}
