import { RealtimeClient } from '@supabase/realtime-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

let client: RealtimeClient | undefined;

/** Calls `changed` whenever the server pings this topic. Pings carry no data; polling covers lost ones. */
export function listen(topic: string, changed: () => void): () => void {
  client ??= new RealtimeClient(`${SUPABASE_URL.replace('http', 'ws')}/realtime/v1`, {
    params: { apikey: SUPABASE_KEY },
    accessToken: async () => SUPABASE_KEY,
  });
  const channel = client.channel(topic, { config: { private: true } });
  // Also refresh once after (re)connecting, in case something changed in between.
  channel.on('broadcast', { event: 'changed' }, changed).subscribe((status) => {
    if (status === 'SUBSCRIBED') changed();
  });
  return () => void client?.removeChannel(channel);
}
