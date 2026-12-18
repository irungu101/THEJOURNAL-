export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url)

    if (requestUrl.pathname.startsWith('/api/')) {
      const backendOrigin = String(env.BACKEND_ORIGIN || 'https://creator-platform-backend-b9o4.onrender.com')
        .trim()
        .replace(/\/+$/, '')

      if (!backendOrigin) {
        return new Response('BACKEND_ORIGIN is not configured.', { status: 503 })
      }

      const targetUrl = `${backendOrigin}${requestUrl.pathname}${requestUrl.search}`

      const headers = new Headers(request.headers)
      headers.delete('host')
      headers.set('x-forwarded-host', requestUrl.host)
      headers.set('x-forwarded-proto', requestUrl.protocol.replace(':', ''))

      const init = {
        method: request.method,
        headers,
        redirect: 'manual',
      }

      if (!['GET', 'HEAD'].includes(request.method.toUpperCase())) {
        init.body = request.body
      }

      let backendResponse
      try {
        backendResponse = await fetch(targetUrl, init)
      } catch {
        return new Response('Backend request failed.', { status: 502 })
      }

      const responseHeaders = new Headers(backendResponse.headers)
      const setCookies =
        typeof backendResponse.headers.getSetCookie === 'function'
          ? backendResponse.headers.getSetCookie()
          : []

      if (setCookies.length > 0) {
        responseHeaders.delete('set-cookie')
        for (const cookie of setCookies) {
          // Cookies issued by the backend are scoped to the backend host by
          // default. Rewrite them to the Worker/frontend host so browser
          // sessions and CSRF tokens persist through the same-origin proxy.
          const rewrittenCookie = cookie.replace(/;\s*Domain=[^;]*/i, '')
          responseHeaders.append('set-cookie', rewrittenCookie)
        }
      }

      return new Response(backendResponse.body, {
        status: backendResponse.status,
        statusText: backendResponse.statusText,
        headers: responseHeaders,
      })
    }

    const assetResponse = await env.ASSETS.fetch(request)
    if (assetResponse.status === 404) {
      // Request the root URL instead of /index.html. Cloudflare Static Assets
      // redirects /index.html to / (307), which would turn every SPA route
      // into a redirect back to the homepage.
      return env.ASSETS.fetch(
        new Request(new URL('/', request.url), {
          headers: request.headers,
          method: 'GET',
        }),
      )
    }

    return assetResponse
  },
}