// Online settings. The Supabase project only introduces the two players (room codes) and, when a
// direct link cannot be made, passes their messages along. The key is a publishable one; no data is stored.
export const SUPABASE = {
  url: 'https://cjgcbmqgoijaprrwykgz.supabase.co',
  key: 'sb_publishable_hIPajFsHfoY0JpPxIJ50og_xb53QIED',
  library: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
};
// Public servers that tell each phone its own internet address so the two can link up directly.
export const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
