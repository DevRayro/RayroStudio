// Deploy only to the old Pages project. Leave the authenticated Worker unchanged.
const studio = 'https://rayro-atelier.rayanchikh91.workers.dev/'
const noStore = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
}
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (
      !['GET', 'HEAD'].includes(request.method) ||
      /^\/api(?:$|\/)/i.test(pathname) ||
      /\.(?:js|mjs|zip|wasm|json|lua|luau|map|css)$/i.test(pathname)
    ) {
      return new Response('Cette ancienne interface a été retirée.', { status: 410, headers: noStore })
    }
    // Never pass old query strings, cookies, or body data to a new origin.
    const dest = /^(?:\/RayroVideo\.html|\/video\/?$)/i.test(pathname)
      ? '#video'
      : /^\/ugc\/?$/i.test(pathname)
        ? '#ugc'
        : /^\/(?:sales|analytics)\/?$/i.test(pathname)
          ? '#analytics'
          : ''
    return new Response(null, { status: 302, headers: { ...noStore, Location: studio + dest } })
  },
}
