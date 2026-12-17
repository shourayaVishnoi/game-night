// A stand-in for PeerJS used by the automated tests. It connects browser tabs of the same
// site through BroadcastChannel instead of a signalling server and WebRTC, so the tests
// run offline and in CI. It implements only the parts of the PeerJS API the site uses.
(function () {
  const bus = new BroadcastChannel('mock-peerjs');
  const local = new Set();                  // peers created in this tab
  const rand = () => Math.random().toString(36).slice(2, 10);
  const post = (m) => { bus.postMessage(m); setTimeout(() => deliver(m), 0); };
  bus.onmessage = (e) => deliver(e.data);
  function deliver(m) { for (const p of [...local]) p._msg(m); }

  class Emitter {
    constructor() { this._h = {}; }
    on(ev, fn) { (this._h[ev] ||= []).push(fn); return this; }
    _emit(ev, ...a) { for (const fn of this._h[ev] || []) { try { fn(...a); } catch (err) { setTimeout(() => { throw err; }); } } }
  }

  class Conn extends Emitter {
    constructor(peer, cid, other) {
      super(); this._peer = peer; this.cid = cid; this.peer = other; this.open = false; this._seen = Date.now();
      this._beat = setInterval(() => {
        if (!this.open) return;
        post({ k: 'ping', cid, to: other });
        if (Date.now() - this._seen > 3000) this._close(true);
      }, 700);
    }
    send(data) { if (this.open) post({ k: 'data', cid: this.cid, to: this.peer, d: JSON.parse(JSON.stringify(data)) }); }
    close() { this._close(true); }
    _close(tell) {
      clearInterval(this._beat);
      if (this._closed) return; this._closed = true;
      const was = this.open; this.open = false;
      if (tell) post({ k: 'close', cid: this.cid, to: this.peer });
      this._peer._conns.delete(this.cid);
      if (was || tell) setTimeout(() => this._emit('close'), 0);
    }
  }

  class Peer extends Emitter {
    constructor(id, opts) {
      super();
      if (typeof id === 'object') id = null;
      this.id = id || rand() + rand();
      this._conns = new Map(); this.destroyed = false; this._claims = new Map();
      local.add(this);
      const others = [...local].some((p) => p !== this && p.id === this.id && !p.destroyed && p._ready);
      if (others) { setTimeout(() => this._fail('unavailable-id'), 0); return; }
      post({ k: 'who', id: this.id, from: this._nonce = rand() });
      setTimeout(() => {
        if (this.destroyed) return;
        if (this._taken) return this._fail('unavailable-id');
        this._ready = true; this.open = true; this._emit('open', this.id);
      }, 250);
    }
    _fail(type) { local.delete(this); this.destroyed = true; const e = new Error(type); e.type = type; this._emit('error', e); }
    _msg(m) {
      if (this.destroyed) return;
      if (m.k === 'who' && m.id === this.id && m.from !== this._nonce && this._ready) post({ k: 'have', id: this.id, to: m.from });
      if (m.k === 'have' && m.to === this._nonce) this._taken = true;
      if (!this._ready) return;
      if (m.k === 'req' && m.to === this.id) {
        const c = new Conn(this, m.cid, m.from); c.open = true; this._conns.set(m.cid, c);
        post({ k: 'ack', cid: m.cid, to: m.from });
        this._emit('connection', c);
        setTimeout(() => c._emit('open'), 0);
      }
      const c = this._conns.get(m.cid);
      if (!c || m.to !== this.id) return;
      c._seen = Date.now();
      if (m.k === 'ack' && !c.open) { c.open = true; clearTimeout(c._wait); c._emit('open'); }
      if (m.k === 'data') c._emit('data', m.d);
      if (m.k === 'close') c._close(false);
    }
    connect(to) {
      const cid = rand();
      const c = new Conn(this, cid, to);
      this._conns.set(cid, c);
      post({ k: 'req', cid, to, from: this.id });
      c._wait = setTimeout(() => {
        if (c.open || this.destroyed) return;
        this._conns.delete(cid); clearInterval(c._beat);
        const e = new Error('peer-unavailable'); e.type = 'peer-unavailable'; this._emit('error', e);
      }, 600);
      return c;
    }
    reconnect() {}
    disconnect() {}
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true; this.open = false;
      for (const c of [...this._conns.values()]) c._close(true);
      local.delete(this);
    }
  }
  window.Peer = Peer;
  addEventListener('pagehide', () => { for (const p of [...local]) p.destroy(); });
})();
