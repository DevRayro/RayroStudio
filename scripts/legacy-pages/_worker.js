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
    const { pathname, origin, searchParams } = new URL(request.url)
    if (
      !['GET', 'HEAD'].includes(request.method) ||
      /^\/api(?:$|\/)/i.test(pathname) ||
      /\.(?:js|mjs|zip|wasm|json|lua|luau|map|css)$/i.test(pathname)
    ) {
      return new Response('Cette ancienne interface a été retirée.', { status: 410, headers: noStore })
    }
    // The only OAuth redirect registered with Roblox. Never relay arbitrary
    // query strings, error descriptions, cookies or destinations. The fragment
    // is consumed by the editor and never appears in its HTTP request.
    if (pathname === '/video/authorize') {
      const state = searchParams.get('state')
      const code = searchParams.get('code')
      if (
        origin !== 'https://studio.rayro.moe' ||
        request.method !== 'GET' ||
        searchParams.getAll('state').length !== 1 ||
        !/^[a-zA-Z0-9_-]{43}$/.test(state || '') ||
        (!searchParams.has('error') &&
          (searchParams.getAll('code').length !== 1 ||
            !code ||
            code.length > 2048 ||
            /[\s\x00-\x1f]/.test(code)))
      ) {
        return new Response('Invalid authorization response.', { status: 400, headers: noStore })
      }
      const result = new URLSearchParams({ state })
      if (!searchParams.has('error')) result.set('code', code)
      return new Response(null, {
        status: 303,
        headers: { ...noStore, Location: studio + '#video-auth=' + result },
      })
    }
    if (pathname === '/video-access.html' || pathname === '/video-access')
      return new Response(null, {
        status: 302,
        headers: { ...noStore, Location: studio + 'video-access.html' },
      })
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
