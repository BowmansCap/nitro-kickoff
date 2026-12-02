// Online link between two players.
// A room code puts both on the same Supabase channel. They then try to link up directly (WebRTC);
// if that has not worked after a few seconds, messages are passed along through the channel instead.
import { SUPABASE, ICE } from './netconfig.js';

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const FORCE_RELAY = /[?&]relay/.test(location.search);   // testing: skip the direct link
let clientP = null;
function client() {
  if (!clientP) {
    clientP = import(SUPABASE.library).then(({ createClient }) => createClient(SUPABASE.url, SUPABASE.key, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 40 } },
    }));
    clientP.catch(() => { clientP = null; });
  }
  return clientP;
}

export class Net {
  constructor() {
    this.id = Math.random().toString(36).slice(2, 10);
    this.role = null; this.mode = null; this.code = ''; this.peer = null;
    this.onReady = () => {}; this.onMsg = () => {}; this.onClose = () => {}; this.onStatus = () => {};
    this.timers = [];
  }
  get rate() { return this.mode === 'direct' ? 60 : 15; }      // messages a second, each way

  async host() {
    this.leave();
    this.role = 'host';
    this.code = Array.from({ length: 4 }, () => ALPHA[(Math.random() * ALPHA.length) | 0]).join('');
    await this._sub();
    return this.code;
  }

  async join(code) {
    this.leave();
    this.role = 'guest'; this.code = code;
    await this._sub();
    let tries = 0;
    const hello = () => {
      if (this.role !== 'guest' || this.peer) return;
      if (++tries > 8) return this._fail('No room with that code.');
      this._sig({ t: 'hello' });
    };
    hello(); this.timers.push(setInterval(hello, 1000));
  }

  async _sub() {
    const c = await client(), mine = this.code;
    const ch = c.channel('nk-room-' + this.code, { config: { broadcast: { self: false } } });
    this.ch = ch; this.sb = c;
    ch.on('broadcast', { event: 'sig' }, ({ payload }) => { if (this.ch === ch) this._onSig(payload); });
    ch.on('broadcast', { event: 'm' }, ({ payload }) => { if (this.ch === ch && payload.from === this.peer) this._rx(payload.d); });
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('Could not reach the online service.')), 10000);
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') { clearTimeout(to); res(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(to); rej(new Error('Could not reach the online service.')); }
      });
    });
    if (this.code !== mine || this.ch !== ch) throw new Error('cancelled');
  }

  _sig(p) { if (this.ch) this.ch.send({ type: 'broadcast', event: 'sig', payload: Object.assign({ from: this.id, to: this.peer }, p) }); }

  _onSig(p) {
    if (p.t === 'hello') {
      if (this.role !== 'host') return;
      if (this.peer && p.from !== this.peer) { this.ch.send({ type: 'broadcast', event: 'sig', payload: { from: this.id, to: p.from, t: 'full' } }); return; }
      if (this.peer) return;
      this.peer = p.from;
      this._sig({ t: 'welcome' });
      this.onStatus('Player found. Linking up…');
      this._rtc(true);
      // No direct link after a while: fall back to passing messages through the channel.
      this.timers.push(setTimeout(() => { if (!this.mode) { this._sig({ t: 'relay' }); this._ready('relay'); } }, 7000));
      return;
    }
    if (p.to !== this.id) return;
    if (p.t === 'welcome' && this.role === 'guest' && !this.peer) { this.peer = p.from; this.onStatus('Room found. Linking up…'); this._rtc(false); }
    else if (p.t === 'full') this._fail('That room is already full.');
    else if (p.from !== this.peer) return;
    else if (p.t === 'relay') this._ready('relay');
    else if (p.t === 'bye') this._closed('The other player left.');
    else if (p.t === 'sdp' && this.pc) this._sdp(p.sdp);
    else if (p.t === 'ice' && this.pc) this.pc.addIceCandidate(p.c).catch(() => {});
  }

  _rtc(isHost) {
    let pc;
    if (FORCE_RELAY) return;
    try { pc = this.pc = new RTCPeerConnection({ iceServers: ICE }); } catch (_) { return; }
    pc.onicecandidate = (e) => { if (e.candidate && this.pc === pc) this._sig({ t: 'ice', c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc || this.mode !== 'direct') return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this._closed('Connection lost.');
    };
    const wire = (dc) => {
      if (dc.label === 'ctl') this.ctl = dc; else this.st = dc;
      dc.onmessage = (e) => { if (this.pc === pc) this._rx(JSON.parse(e.data)); };
      dc.onopen = () => { if (this.pc === pc && this.ctl && this.st && this.ctl.readyState === 'open' && this.st.readyState === 'open' && !this.mode) this._ready('direct'); };
    };
    if (isHost) {
      wire(pc.createDataChannel('ctl'));
      wire(pc.createDataChannel('st', { ordered: false, maxRetransmits: 0 }));
      pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => this._sig({ t: 'sdp', sdp: pc.localDescription.toJSON() })).catch(() => {});
    } else pc.ondatachannel = (e) => wire(e.channel);
  }

  _sdp(sdp) {
    const pc = this.pc;
    pc.setRemoteDescription(sdp).then(() => {
      if (sdp.type !== 'offer') return;
      return pc.createAnswer().then((a) => pc.setLocalDescription(a)).then(() => this._sig({ t: 'sdp', sdp: pc.localDescription.toJSON() }));
    }).catch(() => {});
  }

  _ready(mode) {
    if (this.mode === mode) return;
    const first = !this.mode;
    this.mode = mode;
    if (first) this.onReady(this.role, mode);
  }

  // reliable: must arrive (goals, rematch). Otherwise the newest message matters and a lost one is skipped.
  send(d, reliable) {
    if (!this.mode) return;
    if (this.mode === 'direct') {
      const dc = reliable ? this.ctl : this.st;
      if (dc && dc.readyState === 'open') { try { dc.send(JSON.stringify(d)); } catch (_) {} }
    } else if (this.ch) this.ch.send({ type: 'broadcast', event: 'm', payload: { from: this.id, d } });
  }
  _rx(d) { if (this.mode) this.onMsg(d); }

  _fail(msg) { const cb = this.onStatus; this.leave(); cb(msg, true); }
  _closed(msg) { const was = this.mode, cb = this.onClose, st = this.onStatus; this.leave(); if (was) cb(msg); else st(msg, true); }

  leave() {
    if (this.ch && this.peer) this._sig({ t: 'bye' });
    this.timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); this.timers = [];
    if (this.pc) { const pc = this.pc; this.pc = null; try { pc.close(); } catch (_) {} }
    if (this.ch) { const ch = this.ch, sb = this.sb; this.ch = null; setTimeout(() => sb.removeChannel(ch), 300); }
    this.ctl = this.st = null; this.role = null; this.mode = null; this.peer = null; this.code = '';
  }
}
