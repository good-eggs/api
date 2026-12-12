// The hostname a request was asked on. This service does not know which hostnames are charities': it names the
// hostname to the platform's app, which does.
const HOSTNAME = /^[a-z0-9.-]+$/
/** A hostname as the platform stores it: lower-case, no port, no trailing dot. Null for anything else. */
export function normaliseHost(raw: string | null | undefined): string | null {
  const first = raw?.split(',')[0]?.trim()
  // ASCII before lower-casing: toLowerCase maps some non-ASCII letters to ASCII ones.
  if (!first || !/^[A-Za-z0-9.:[\]-]+$/.test(first)) return null
  const lower = first.toLowerCase()
  if (/^\[::1\](:\d+)?$/.test(lower)) return 'localhost'
  const host = lower.replace(/:\d+$/, '').replace(/\.+$/, '')
  if (!host || host.length > 253 || !HOSTNAME.test(host) || /^[.-]/.test(host) || host.includes('..')) return null
  return host
}
/** X-Forwarded-Host when present (the edge sets it to the address the caller used), else Host. */
export const requestHost = (h: Headers): string | null => normaliseHost(h.get('x-forwarded-host') || h.get('host'))
