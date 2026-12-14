// 極簡 MQTT 3.1.1 over WebSocket 用戶端（僅 QoS 0）。
//
// 為什麼自己寫而不用 mqtt.js：
// 派對現場的網路不可靠，多一個 CDN 上的 150 KB 第三方腳本就是多一個失敗點。
// 本遊戲只需要「發布小段 JSON / 訂閱一個主題」，QoS 0 已足夠——狀態由心跳
// 全量重送覆蓋，不依賴單則訊息保證送達。因此這裡只實作真正會用到的四種封包。
//
// 支援：CONNECT / SUBSCRIBE / PUBLISH(QoS0) / PINGREQ，以及接收
//       CONNACK / SUBACK / PUBLISH / PINGRESP。
// 不支援：QoS 1/2、retain、遺囑、TLS 憑證自訂（一律 wss）。

const enc = new TextEncoder();
const dec = new TextDecoder();

const PKT_CONNECT = 0x10;
const PKT_CONNACK = 0x20;
const PKT_PUBLISH = 0x30;
const PKT_SUBSCRIBE = 0x82;
const PKT_SUBACK = 0x90;
const PKT_PINGREQ = 0xc0;
const PKT_PINGRESP = 0xd0;

function encodeLength(n) {
  const out = [];
  do {
    let byte = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) byte |= 0x80;
    out.push(byte);
  } while (n > 0);
  return out;
}

function utf8(str) {
  const bytes = enc.encode(str);
  const len = bytes.length;
  return [len >> 8, len & 0xff, ...bytes];
}

function str(byteArray) {
  return dec.decode(new Uint8Array(byteArray));
}

/** 把主題過濾器（可含 + 與 #）與收到的具體主題比對。
 *  代理端通常已做匹配，但並非所有公共代理都嚴格遵守，
 *  因此本地再比對一次，避免把別的房間的訊息吃進來。 */
export function topicMatches(filter, topic) {
  const f = filter.split('/');
  const t = topic.split('/');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true;
    if (i >= t.length) return false;
    if (f[i] !== '+' && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

export class MqttLite {
  constructor({ url, clientId, keepalive = 30, connectTimeout = 12000 }) {
    this.url = url;
    this.clientId = clientId;
    this.keepalive = keepalive;
    this.connectTimeout = connectTimeout;
    this.ws = null;
    this.buffer = new Uint8Array(0);
    this.nextPacketId = 1;
    this.pendingSubs = new Map();
    this.subscriptions = new Set();
    this.onPublishCb = null;
    this.onCloseCb = null;
    this.closedByUs = false;
    this.pingTimer = null;
    this.lastRx = 0;
  }

  onPublish(cb) { this.onPublishCb = cb; }
  onClose(cb) { this.onCloseCb = cb; }

  async connect() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err); else resolve();
      };

      // 連線階段單獨計時：代理無回應時不能讓整個遊戲卡在「連線中」。
      const timer = setTimeout(
        () => done(new Error(`MQTT connect timeout (${this.url})`)),
        this.connectTimeout
      );

      let ws;
      try {
        ws = new WebSocket(this.url, 'mqtt');
        ws.binaryType = 'arraybuffer';
      } catch (e) {
        return done(e);
      }
      this.ws = ws;

      ws.onopen = () => {
        // 送出 CONNECT。clean session = 1（0x02），讓重連不揹舊會話。
        const payload = [
          ...utf8('MQTT'),            // protocol name
          0x04,                        // protocol level 3.1.1
          0x02,                        // flags: clean session
          this.keepalive >> 8, this.keepalive & 0xff,
          ...utf8(this.clientId),
        ];
        const packet = [PKT_CONNECT, ...encodeLength(payload.length), ...payload];
        ws.send(new Uint8Array(packet));
      };

      ws.onmessage = (ev) => {
        this.lastRx = Date.now();
        const chunk = new Uint8Array(ev.data);
        const merged = new Uint8Array(this.buffer.length + chunk.length);
        merged.set(this.buffer, 0);
        merged.set(chunk, this.buffer.length);
        this.buffer = merged;

        // 一個 WS 訊息可能含多個封包，一個封包也可能跨訊息，故用迴圈抽取。
        for (;;) {
          const parsed = this._tryExtractPacket();
          if (!parsed) break;
          const { type, body } = parsed;
          if (type === PKT_CONNACK) {
            if (body[1] !== 0) done(new Error(`MQTT CONNACK refused code=${body[1]}`));
            else { this._startPing(); done(null); }
          } else if (type === PKT_SUBACK) {
            const id = (body[0] << 8) | body[1];
            const r = this.pendingSubs.get(id);
            if (r) { this.pendingSubs.delete(id); r.resolve(); }
          } else if (type === PKT_PINGRESP) {
            // 心跳得到回應，連線仍活著。
          } else if (type === PKT_PUBLISH) {
            this._handlePublish(body);
          }
        }
      };

      ws.onerror = () => {
        // onerror 之後一定會 onclose；這裡只負責讓連線階段早點失敗。
        done(new Error(`MQTT socket error (${this.url})`));
      };

      ws.onclose = () => {
        this._stopPing();
        done(new Error(`MQTT closed before CONNACK (${this.url})`));
        if (this.onCloseCb) this.onCloseCb({ closedByUs: this.closedByUs });
      };
    });
  }

  _startPing() {
    this._stopPing();
    // keepalive 的一半當心跳間隔，讓代理不會因閒置踢掉連線。
    this.pingTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== 1) return;
      // M10 修復：死連線偵測。lastRx 之前有記錄但無消費者——半開連線
      // （手機切 Wi-Fi／訊號基地台切換後 TCP 對端靜默）會讓 ws.readyState
      // 一直顯示 OPEN，但封包永遠送不到。這裡用「超過 2 個 keepalive
      // 週期沒收到任何位元組」當死訊號：主動斷開觸發 onCloseCb，
      // 讓 sync.js 既有重連邏輯接手。2 倍 keepalive 是安全界線——
      // 心跳間隔只有 keepalive 的一半，正常連線不可能 2 倍週期全靜默。
      if (this.lastRx > 0 && Date.now() - this.lastRx > this.keepalive * 2 * 1000) {
        this.closedByUs = false; // 讓 onCloseCb 的 closedByUs 語意維持「非主動關閉」
        this._stopPing();
        // 只呼叫一次 onCloseCb：過去這裡先 close() 再手動呼叫，而 ws.close()
        // 會觸發 ws.onclose 裡的第二次呼叫——sync.js 靠 `c !== client` 守衛
        // 才沒出事（第二次進來時 client 已是 null）。但那個守衛是外部實作細節，
        // 一旦 sync.js 改寫（例如重連時保留 client 參考）就會變成雙重重連。
        // 這裡改成「先斷開 ws 並解除它的 onclose，再自己呼叫一次」。
        const ws = this.ws;
        this.ws = null;
        if (ws) {
          try { ws.onclose = null; } catch (_) {}
          try { ws.close(); } catch (_) {}
        }
        if (this.onCloseCb) this.onCloseCb({ closedByUs: false });
        return;
      }
      try { this.ws.send(new Uint8Array([PKT_PINGREQ, 0x00])); } catch (_) {}
    }, Math.max(5000, (this.keepalive * 1000) / 2));
  }

  _stopPing() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
  }

  _tryExtractPacket() {
    const buf = this.buffer;
    if (buf.length < 2) return null;

    // 解析剩餘長度（可變長度整數，最多 4 bytes）。
    let multiplier = 1;
    let value = 0;
    let i = 1;
    let byte;
    do {
      if (i >= buf.length) return null; // 長度欄位還沒收全
      byte = buf[i];
      value += (byte & 0x7f) * multiplier;
      multiplier *= 128;
      i++;
      if (multiplier > 128 * 128 * 128 * 128) return null; // 格式錯誤，放棄
    } while (byte & 0x80);

    const total = i + value;
    if (buf.length < total) return null; // 本體還沒收全

    const type = buf[0] & 0xf0;
    const body = buf.slice(i, total);
    this.buffer = buf.slice(total);
    return { type, body };
  }

  _handlePublish(body) {
    // QoS 0 的 PUBLISH：主題長度(2) + 主題 + 內容。若帶封包 id 則多 2 bytes。
    const topicLen = (body[0] << 8) | body[1];
    const topic = str(body.slice(2, 2 + topicLen));
    const payload = str(body.slice(2 + topicLen));
    if (this.onPublishCb) this.onPublishCb(topic, payload);
  }

  subscribe(filter) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) return reject(new Error('not connected'));
      const id = this.nextPacketId++;
      if (this.nextPacketId > 65535) this.nextPacketId = 1;
      const payload = [...utf8(filter), 0x00]; // QoS 0
      const packet = [PKT_SUBSCRIBE, ...encodeLength(2 + payload.length), id >> 8, id & 0xff, ...payload];
      this.pendingSubs.set(id, { resolve, reject });
      this.subscriptions.add(filter);
      this.ws.send(new Uint8Array(packet));
      setTimeout(() => {
        if (this.pendingSubs.has(id)) {
          this.pendingSubs.delete(id);
          // 有些代理不回 SUBACK，不能因此判定訂閱失敗；只要連線在就算成功。
          if (this.ws && this.ws.readyState === 1) resolve(); else reject(new Error('subscribe timeout'));
        }
      }, 5000);
    });
  }

  publish(topic, payloadStr, { retain = false } = {}) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    const payload = [...utf8(topic), ...enc.encode(payloadStr)];
    // retain 位元讓我們不必自己做「後進場者補狀態」的請求／回應握手：
    // 代理會替每個主題保留最後一則訊息，新訂閱者立即收到現狀。
    const header = retain ? PKT_PUBLISH | 0x01 : PKT_PUBLISH;
    const packet = [header, ...encodeLength(payload.length), ...payload];
    try {
      this.ws.send(new Uint8Array(packet));
      return true;
    } catch (_) {
      return false;
    }
  }

  close() {
    this.closedByUs = true;
    this._stopPing();
    if (this.ws) { try { this.ws.close(); } catch (_) {} }
    this.ws = null;
  }
}
