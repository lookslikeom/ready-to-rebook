export const isHostedDemo = false

export async function stationRequest(path, options, session, token) {
  const { headers, ...rest } = options
  const response = await fetch(path, {
    ...rest,
    headers: {
      ...headers,
      'x-station-session': session,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(body.error ?? 'Could not connect to the station.'), { status: response.status })
  return body
}
