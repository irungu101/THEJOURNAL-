export async function onRequest(context) {
  const { request, env } = context

  const backendOrigin = String(env.BACKEND_ORIGIN || 'https://creator-platform-backend-b9o4.onrender.com')
    .trim()
    .replace(/\/+$/, '')

  if (!backendOrigin) {
    return new Response('BACKEND_ORIGIN is not configured.', { status: 503 })
  }

  const requestUrl = new URL(request.url)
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