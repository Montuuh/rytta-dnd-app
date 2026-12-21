import type { Page, WebSocketRoute } from '@playwright/test'

/**
 * Minimal Supabase Realtime (Phoenix, serializer 2.0.0) server for the browser contract tests.
 * Channels join successfully, so the app observes SUBSCRIBED; `drop()` closes every socket and
 * refuses new ones, which the app observes as a closed or errored channel. `push` delivers one
 * postgres_changes row to the channels that listen to its table (and whose `eq` filter matches).
 */
export async function realtimeFixture(page: Page, options: { up?: boolean } = {}) {
  let up = options.up !== false
  const sockets = new Set<WebSocketRoute>()
  const joins: string[] = []
  type Listener = { id: number; table?: string; filter?: string }
  const channels: {
    ws: WebSocketRoute
    topic: string
    joinRef: string | null
    listeners: Listener[]
  }[] = []
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    if (!up) {
      void ws.close({ code: 1013, reason: 'fixture realtime unavailable' })
      return
    }
    sockets.add(ws)
    const send = (frame: unknown[]) => ws.send(JSON.stringify(frame))
    ws.onClose(() => {
      sockets.delete(ws)
      for (let at = channels.length - 1; at >= 0; at -= 1)
        if (channels[at]!.ws === ws) channels.splice(at, 1)
    })
    ws.onMessage((raw) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(raw)) as [
        string | null,
        string | null,
        string,
        string,
        { config?: { postgres_changes?: Record<string, unknown>[] } },
      ]
      if (event === 'phx_join') {
        joins.push(topic)
        const changes = (payload.config?.postgres_changes ?? []).map((filter, i) => ({
          id: i + 1,
          ...filter,
        }))
        channels.push({ ws, topic, joinRef, listeners: changes as Listener[] })
        send([
          joinRef,
          ref,
          topic,
          'phx_reply',
          { status: 'ok', response: { postgres_changes: changes } },
        ])
      } else if (event === 'phx_leave') {
        const at = channels.findIndex((channel) => channel.ws === ws && channel.topic === topic)
        if (at >= 0) channels.splice(at, 1)
        send([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }])
      } else if (event === 'heartbeat') {
        send([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }])
      }
    })
  })
  return {
    joins,
    connected: () => sockets.size > 0,
    /** One row change on `table`, sent to every listening channel; returns how many got it. */
    push(table: string, row: Record<string, unknown>, type: 'INSERT' | 'UPDATE' = 'UPDATE') {
      let delivered = 0
      for (const channel of channels) {
        const ids = channel.listeners
          .filter((listener) => listener.table === table)
          .filter((listener) => {
            const [column, value] = (listener.filter ?? '').split('=eq.')
            return !listener.filter || (column !== undefined && String(row[column]) === value)
          })
          .map((listener) => listener.id)
        if (ids.length === 0) continue
        delivered += 1
        channel.ws.send(
          JSON.stringify([
            channel.joinRef,
            null,
            channel.topic,
            'postgres_changes',
            {
              ids,
              data: {
                schema: 'public',
                table,
                commit_timestamp: new Date().toISOString(),
                type,
                columns: Object.keys(row).map((name) => ({ name, type: 'text' })),
                record: row,
                old_record: {},
                errors: null,
              },
            },
          ]),
        )
      }
      return delivered
    },
    /** Realtime goes away: open sockets close and reconnection attempts are refused. */
    async drop() {
      up = false
      await Promise.all([...sockets].map((ws) => ws.close({ code: 1011, reason: 'fixture drop' })))
      sockets.clear()
    },
  }
}
