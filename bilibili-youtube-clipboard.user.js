// ==UserScript==
// @name         复制到剪切板
// @namespace    https://github.com/TSFAJR/bilibili-youtube-clipboard
// @version      1.2.5
// @updateURL    https://raw.githubusercontent.com/TSFAJR/bilibili-youtube-clipboard/main/bilibili-youtube-clipboard.user.js
// @downloadURL  https://raw.githubusercontent.com/TSFAJR/bilibili-youtube-clipboard/main/bilibili-youtube-clipboard.user.js
// @description  复制 B 站当前分 P 或抖音公开视频的有声 MP4，或 YouTube 当前视频的播放地址。
// @match        https://www.bilibili.com/*
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://www.douyin.com/*
// @match        https://open.douyin.com/player/video*
// @run-at       document-idle
// @grant        GM.setClipboard
// @grant        GM.xmlHttpRequest
// @connect      douyinvod.com
// ==/UserScript==

(() => {
  'use strict';

  const douyinSite = 'https://www.douyin.com';
  const embedSite = 'https://open.douyin.com';
  const bridgeTag = 'clipboard-douyin-mp4';
  const isDouyin = location.origin === douyinSite;
  const workId = value => /^\d{16,20}$/.test(value || '') ? value : null;

  function mediaURL(value) {
    if (!value || !URL.canParse(value, embedSite)) return null;
    const url = new URL(value, embedSite);
    return url.protocol === 'https:' && /(^|\.)douyinvod\.com$/.test(url.hostname) ? url.href : null;
  }

  // 只在本脚本创建的官方播放器内读取它自己的 video；其他嵌入页不运行按钮逻辑。
  if (location.origin === embedSite) {
    const id = workId(new URL(location.href).searchParams.get('vid'));
    if (window !== window.parent && window.name === bridgeTag && id) {
      const report = () => {
        const video = document.querySelector('#mse video, video');
        if (!video) return false;
        const sources = [video.currentSrc, video.getAttribute('src'), ...Array.from(video.querySelectorAll('source'), el => el.src)];
        const links = [...new Set(sources.map(mediaURL).filter(Boolean))];
        if (!links.length) return false;
        window.parent.postMessage({ tag: bridgeTag, id, links }, douyinSite);
        return true;
      };
      if (!report()) {
        const timer = setInterval(() => { if (report()) clearInterval(timer); }, 250);
        setTimeout(() => clearInterval(timer), 20000);
      }
    }
    return;
  }
  if (window !== window.top) return;

  function douyinVideo(url) {
    const explicit = workId(url.searchParams.get('modal_id')) || workId(/^\/video\/(\d+)\/?$/.exec(url.pathname)?.[1]);
    const cards = document.querySelectorAll('[data-e2e="video-detail"], [data-e2e="feed-active-video"], [id="sliderVideo"]');
    let card = null, bestArea = 0;
    for (const item of cards) {
      const box = item.getBoundingClientRect();
      const area = Math.max(0, Math.min(innerWidth, box.right) - Math.max(0, box.left)) *
        Math.max(0, Math.min(innerHeight, box.bottom) - Math.max(0, box.top));
      if (area > bestArea) { card = item; bestArea = area; }
    }
    if (!card) return null;
    const identified = card.closest('[data-e2e-vid], [data-aweme-id], [data-item-id]');
    let id = workId(identified?.getAttribute('data-e2e-vid')) || workId(identified?.getAttribute('data-aweme-id')) ||
      workId(identified?.getAttribute('data-item-id'));
    if (!id) {
      const info = card.querySelector('[data-e2e="video-info"], [data-e2e="detail-video-info"], [id="video-info-wrap"]');
      const ids = new Set();
      for (const a of (info || card).querySelectorAll('a[href*="aweme_id="], a[href*="/video/"]')) {
        const href = new URL(a.href);
        if (href.origin !== douyinSite) continue;
        const value = workId(href.searchParams.get('aweme_id')) || workId(/^\/video\/(\d+)\/?$/.exec(href.pathname)?.[1]);
        if (value) ids.add(value);
      }
      if (ids.size === 1) id = ids.values().next().value;
    }
    if (explicit && id && explicit !== id) return null;
    id = id || explicit;
    return id ? { key: 'dy:' + id, id, card } : null;
  }

  function embedLinks(id, signal) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const frame = document.createElement('iframe');
      frame.name = bridgeTag;
      frame.setAttribute('aria-hidden', 'true');
      frame.tabIndex = -1;
      frame.style.cssText = 'position:fixed;left:-10000px;width:320px;height:180px;border:0;pointer-events:none';
      const stop = () => {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        signal.removeEventListener('abort', onAbort);
        frame.remove();
      };
      const onAbort = () => { stop(); reject(signal.reason); };
      const onMessage = event => {
        if (event.origin !== embedSite || event.source !== frame.contentWindow ||
            event.data?.tag !== bridgeTag || event.data.id !== id) return;
        if (!Array.isArray(event.data.links)) return;
        const links = event.data.links.filter(link => typeof link === 'string').map(mediaURL).filter(Boolean);
        if (links.length) { stop(); resolve(links); }
      };
      const timer = setTimeout(() => { stop(); reject(new Error('官方播放器未提供当前作品的 MP4 地址')); }, 20000);
      window.addEventListener('message', onMessage);
      signal.addEventListener('abort', onAbort, { once: true });
      frame.src = embedSite + '/player/video?vid=' + id + '&autoplay=0';
      document.body.append(frame);
    });
  }

  function currentVideo() {
    const url = new URL(location.href);
    if (isDouyin) return douyinVideo(url);
    if (url.hostname === 'www.bilibili.com') {
      const id = /^\/video\/(BV[0-9A-Za-z]{10}|av[1-9]\d*)\/?$/.exec(url.pathname)?.[1];
      if (!id) return null;
      const page = Number(url.searchParams.get('p') ?? 1);
      return { key: id + ':' + page, id, page };
    }
    const id = url.pathname === '/watch' ? url.searchParams.get('v')
      : /^\/shorts\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    return { key: id, youtube: 'https://www.youtube.com/watch?v=' + id };
  }
  async function biliApi(path, params, signal) {
    const url = new URL(path, 'https://api.bilibili.com');
    url.search = new URLSearchParams(params);
    const response = await fetch(url, {
      credentials: 'include', cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    if (!response.ok) throw new Error('B 站接口返回 HTTP ' + response.status);
    const body = await response.json();
    if (body.code !== 0) throw new Error('B 站接口：' + (body.message || '请求失败') + '（' + body.code + '）');
    return body.data;
  }

  class ExternalPlaybackDenied extends Error {
    constructor() { super('抖音 CDN 拒绝站外播放（HTTP 403）'); }
  }

  // 有些油猴操作在取消后仍然没有回调。由脚本结束等待，并忽略迟到的结果。
  async function waitForResult(operation, signal, cancel) {
    let onAbort;
    const interrupted = new Promise((_, reject) => {
      onAbort = () => {
        reject(signal.reason);
        cancel?.();
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([interrupted, operation]);
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  // 独立的 data: worker 只读取允许匿名跨域访问的公开媒体。
  // 函数在 worker 内独立运行，不能引用页面变量。
  function publicRangeWorker() {
    self.onmessage = async ({ data: { url, start, end } }) => {
      try {
        if (self.origin !== 'null') throw new Error();
        const response = await fetch(url, {
          headers: { Range: 'bytes=' + start + '-' + end },
          credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
        });
        const range = response.headers.get('Content-Range');
        if (response.status === 206 && !range) throw new Error();
        const bytes = new Uint8Array(end - start + 1);
        let length = 0;
        if (response.status === 206) {
          const reader = response.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (length + value.length > bytes.length) {
              self.postMessage({ invalidRange: true });
              return;
            }
            bytes.set(value, length);
            length += value.length;
          }
        }
        const buffer = bytes.buffer.slice(0, length);
        self.postMessage({ status: response.status, response: buffer, responseHeaders: 'Content-Range: ' + range }, [buffer]);
      } catch {
        self.postMessage(null);
      }
    };
  }
  const workerURL = 'data:text/javascript;charset=utf-8,' + encodeURIComponent('(' + publicRangeWorker.toString() + ')()');

  async function browserRange(url, start, end, signal) {
    const worker = new Worker(workerURL);
    try {
      const result = new Promise((resolve, reject) => {
        worker.onmessage = event => resolve(event.data);
        worker.onerror = () => reject(new Error('浏览器未能启动匿名读取'));
        worker.postMessage({ url, start, end });
      });
      return await waitForResult(result, AbortSignal.any([signal, AbortSignal.timeout(6000)]));
    } finally {
      worker.terminate();
    }
  }

  async function extensionRange(url, start, end, signal) {
    signal.throwIfAborted();
    const request = GM.xmlHttpRequest({
      method: 'GET', url, anonymous: true, nocache: true, redirect: 'error',
      headers: { Range: 'bytes=' + start + '-' + end, Referer: '' }, responseType: 'arraybuffer',
      onprogress(event) {
        // 忽略 Range 的 CDN 可能尝试返回整段视频。
        if (event.loaded > 65536) request.abort();
      },
    });
    return waitForResult(request, signal, () => request.abort());
  }

  async function readDouyinRange(url, start, end, signal) {
    signal.throwIfAborted();
    try {
      let result;
      try {
        result = await browserRange(url, start, end, signal);
      } catch {
        signal.throwIfAborted();
      }
      if (!result) result = await extensionRange(url, start, end, signal);
      signal.throwIfAborted();
      if (result.invalidRange) throw new Error('抖音 CDN 返回的文件范围与请求不一致');
      if (result.status === 403) throw new ExternalPlaybackDenied();
      if (result.status !== 206) throw new Error('站外分段读取失败（HTTP ' + result.status + '）');
      const range = /^content-range:\s*bytes (\d+)-(\d+)\/(\d+)\s*$/im.exec(result.responseHeaders);
      const total = Number(range?.[3]);
      const bytes = new Uint8Array(result.response);
      if (!range || !Number.isSafeInteger(total) || total < 8 || Number(range[1]) !== start ||
          Number(range[2]) !== Math.min(end, total - 1) || bytes.length !== Number(range[2]) - start + 1) {
        throw new Error('抖音 CDN 返回的文件范围与请求不一致');
      }
      return { bytes, total };
    } catch (error) {
      if (signal.reason?.name === 'TimeoutError') {
        const position = start === 0 ? '文件头' : start === end ? '片尾' : '轨道信息';
        throw new DOMException('验证站外播放超时（' + new URL(url).hostname + '，' + position + '），请重试', 'TimeoutError');
      }
      signal.throwIfAborted();
      if (error instanceof Error) throw error;
      throw new Error('站外读取失败，请检查网络或油猴的 CDN 访问权限');
    }
  }

  // 只读取 MP4 的 box 头部和轨道类型。按 box 大小跳过媒体数据，包括位于 moov 之前的 mdat。
  async function checkTracks(url, fileSize, signal) {
    const external = fileSize == null;
    let windowStart = -1;
    let bytes = new Uint8Array();
    async function read(offset, count) {
      if (offset < windowStart || offset + count > windowStart + bytes.length) {
        // 抖音的轨道表经常超过 16 KiB。扩大首次窗口，后续仍按需跳读。
        const windowSize = external && offset === 0 ? 65536 : 16384;
        const end = Math.min(offset + windowSize, fileSize ?? Infinity) - 1;
        if (external) {
          const readSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
          const part = await readDouyinRange(url, offset, end, readSignal);
          if (fileSize != null && fileSize !== part.total) throw new Error('抖音 CDN 返回的文件大小发生变化');
          fileSize = part.total;
          bytes = part.bytes;
        } else {
          const response = await fetch(url, {
            headers: { Range: 'bytes=' + offset + '-' + end },
            credentials: 'omit', referrerPolicy: 'no-referrer', signal,
          });
          if (response.status !== 206) {
            await response.body?.cancel();
            throw new Error(response.ok ? 'CDN 不支持分段读取，无法验证音视频轨' : 'CDN 返回 HTTP ' + response.status);
          }
          bytes = new Uint8Array(await response.arrayBuffer());
        }
        windowStart = offset;
      }
      const start = offset - windowStart;
      if (start + count > bytes.length) throw new Error('MP4 文件头不完整');
      return new DataView(bytes.buffer, start, count);
    }
    const fourCC = (view, start) => String.fromCharCode(
      view.getUint8(start), view.getUint8(start + 1), view.getUint8(start + 2), view.getUint8(start + 3)
    );
    async function* boxes(start, end) {
      while (start + 8 <= end) {
        const header = await read(start, 8);
        let size = header.getUint32(0);
        const type = fourCC(header, 4);
        let headerSize = 8;
        if (size === 1) {
          size = Number((await read(start + 8, 8)).getBigUint64(0));
          headerSize = 16;
        } else if (size === 0) {
          size = end - start;
        }
        if (!Number.isSafeInteger(size) || size < headerSize || size > end - start) {
          throw new Error('MP4 文件结构不完整');
        }
        yield { type, start: start + headerSize, end: start + size };
        start += size;
      }
    }
    const tracks = new Set();
    async function inspect(start, end, depth) {
      const expected = ['moov', 'trak', 'mdia', 'hdlr'][depth];
      for await (const box of boxes(start, end)) {
        if (box.type !== expected) continue;
        if (expected === 'hdlr') {
          if (box.end - box.start < 12) throw new Error('MP4 轨道信息不完整');
          tracks.add(fourCC(await read(box.start + 8, 4), 0));
        } else {
          await inspect(box.start, box.end, depth + 1);
        }
        if (tracks.has('vide') && tracks.has('soun')) return;
      }
    }
    if (fileSize == null) await read(0, 8);
    await inspect(0, fileSize, 0);
    if (!tracks.has('vide') || !tracks.has('soun')) throw new Error('此 MP4 缺少视频轨或音轨');
    if (external) await read(fileSize - 1, 1);
  }

  async function douyinLink(video, signal, setStage) {
    const checked = new Set();
    const timedOut = new Set();
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      let links;
      try {
        setStage(attempt ? '重新获取抖音播放地址' : '获取抖音播放地址');
        links = await embedLinks(video.id, signal);
      } catch (error) {
        signal.throwIfAborted();
        throw lastError || error;
      }
      // 第二轮优先选官方播放器新返回的地址，同一超时地址最多再试一次。
      const fresh = links.filter(link => !checked.has(link));
      const retry = links.filter(link => timedOut.has(link));
      let refreshLinks = false;
      for (const link of new Set([...fresh, ...retry])) {
        checked.add(link);
        try {
          setStage('验证站外播放');
          await checkTracks(link, null, signal);
          return link;
        } catch (error) {
          signal.throwIfAborted();
          if (error.name === 'TimeoutError') {
            timedOut.add(link);
            refreshLinks = true;
            lastError = new Error(error.message);
          } else {
            lastError = error;
            if (error instanceof ExternalPlaybackDenied) refreshLinks = true;
          }
        }
      }
      // 官方播放器有时会重新分配 CDN，只尝试它实际返回的新地址。
      if (!refreshLinks) break;
    }
    throw lastError;
  }

  async function bilibiliLink(video, signal) {
    if (!Number.isSafeInteger(video.page) || video.page < 1) throw new Error('分 P 编号无效');
    const ids = video.id.startsWith('BV') ? { bvid: video.id } : { aid: video.id.slice(2) };
    const pages = await biliApi('/x/player/pagelist', ids, signal);
    const part = Array.isArray(pages) && pages.find(item => Number(item.page) === video.page);
    if (!part?.cid) throw new Error('找不到当前分 P（P' + video.page + '）');
    const playId = ids.bvid ? ids : { avid: ids.aid };
    const checked = new Set();
    let reason = '当前视频没有可用的完整有声 MP4';
    let mediaError = '';
    for (const qn of [116, 80, 64, 32, 16]) {
      const data = await biliApi('/x/player/playurl', {
        ...playId, cid: part.cid, qn, type: 'mp4', fnval: 0, fnver: 0,
        platform: 'html5', high_quality: 1, otype: 'json',
      }, signal);
      if (!data) throw new Error('B 站未返回播放信息');
      const segments = data.durl;
      if (Number(data.is_preview) === 1) throw new Error('当前只提供试看地址');
      if (!Array.isArray(segments) || segments.length === 0) {
        if (data.dash) reason = '当前视频仅提供分离音视频轨';
        continue;
      }
      if (segments.length > 1) {
        reason = '当前视频分为多段';
        continue;
      }
      const segment = segments[0];
      const length = Number(segment.length);
      // 分 P 时长以秒计，播放接口以毫秒计；允许容器时长取整产生的小幅差异。
      if (!(length > 0) || length + 2000 < Math.max(Number(part.duration || 0) * 1000, Number(data.timelength || 0))) {
        reason = '返回的媒体未覆盖当前分 P 的完整时长';
        continue;
      }
      const size = Number(segment.size);
      if (!Number.isSafeInteger(size) || size < 8) continue;
      for (const link of [segment.url, ...(segment.backup_url || [])]) {
        if (typeof link !== 'string' || !URL.canParse(link)) continue;
        const url = new URL(link);
        if (url.protocol !== 'https:' || checked.has(link)) continue;
        if (!/^mp4(?:$|_)/i.test(data.format || '') && !/\.mp4$/i.test(url.pathname)) continue;
        checked.add(link);
        try {
          await checkTracks(link, size, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
          return link;
        } catch (error) {
          signal.throwIfAborted();
          mediaError = describe(error, 'CDN 读取失败，请检查网络或稍后重试');
        }
      }
    }
    throw new Error(mediaError || reason);
  }

  function describe(error, networkMessage) {
    if (error.name === 'TimeoutError') return '读取超时，请重试';
    if (error.name === 'TypeError') return networkMessage;
    if (error.name === 'SyntaxError') return 'B 站返回的播放信息格式异常';
    return error.message || networkMessage;
  }

  const isBili = location.hostname === 'www.bilibili.com';
  const slot = document.createElement('span');
  slot.id = 'vrchat-copy-action';
  const button = document.createElement('button');
  button.type = 'button';
  button.title = '复制到剪切板';
  button.setAttribute('aria-label', button.title);
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(icon.namespaceURI, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('fill-rule', 'evenodd');
  path.setAttribute('d', isBili
    ? 'M7 2h10a2 2 0 0 1 2 2v1H8a4 4 0 0 0-4 4v9H3V6a4 4 0 0 1 4-4ZM9 7h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V10a3 3 0 0 1 3-3Zm1 4v2h8v-2Zm0 5v2h6v-2Z'
    : 'M4 2h11a2 2 0 0 1 2 2H4v13a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm5 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm0 2v12h11V8H9Z');
  if (isDouyin) {
    path.setAttribute('d', 'M9 3V2.5A1.5 1.5 0 0 1 10.5 1h3A1.5 1.5 0 0 1 15 2.5V3h2v3H7V3h2ZM6 4v3.5h12V4h.5A2.5 2.5 0 0 1 21 6.5v14a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 20.5v-14A2.5 2.5 0 0 1 5.5 4H6Zm1.5 7v2h9v-2h-9Zm0 5v2H14v-2H7.5Z');
  }
  icon.append(path);
  const label = document.createElement('span');
  label.textContent = isDouyin ? '复制' : button.title;
  button.append(icon, label);
  slot.append(button);
  const statusHost = document.createElement('div');
  statusHost.id = 'vrchat-copy-status';
  const statusRoot = statusHost.attachShadow({ mode: 'open' });
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  const statusStyle = document.createElement('style');
  statusStyle.textContent = `
    [role="status"] { position:fixed; z-index:2147483646; bottom:24px; left:50%;
      transform:translateX(-50%); max-width:88vw; padding:11px 18px; border-radius:8px;
      background:#232323; color:#fff; -webkit-text-fill-color:currentColor;
      font:600 15px/1.5 system-ui,sans-serif; pointer-events:none; box-shadow:0 3px 16px #0005; }
    [data-state="success"] { background:#087a40; }
    [data-state="error"] { background:#c62838; }
    :empty[role="status"] { display:none; }
  `;
  statusRoot.append(statusStyle, status);

  const style = document.createElement('style');
  style.textContent = `
    #vrchat-copy-action { display:inline-flex; align-items:center; align-self:center; flex:none; }
    #vrchat-copy-action button { display:inline-flex; align-items:center; justify-content:center;
      box-sizing:border-box; flex:none; gap:6px; cursor:pointer; white-space:nowrap; }
    #vrchat-copy-action button:focus-visible { outline:2px solid currentColor; outline-offset:-2px; }
    #vrchat-copy-action button:disabled { opacity:.65; cursor:progress; }
    #vrchat-copy-action svg { display:block; width:24px; height:24px; flex:none; pointer-events:none; }
    #vrchat-copy-action[data-layout="bili"] button { padding:0; height:28px; background:transparent;
      border:0; font:inherit; font-size:14px; color:var(--text2,#61666d); }
    #vrchat-copy-action[data-layout="bili"] svg { width:28px; height:28px; padding:2px; box-sizing:border-box; }
    #vrchat-copy-action[data-layout="bili"] button:hover { color:var(--brand_blue,#00aeec); }
    #vrchat-copy-action[data-layout="watch"] { margin-inline-start:8px; }
    #vrchat-copy-action button.vrc-yt-default { height:36px; padding:0 12px; border:0; border-radius:18px;
      background:var(--yt-spec-badge-chip-background,rgba(127,127,127,.16));
      color:var(--yt-spec-text-primary,inherit); font:500 14px Roboto,Arial,sans-serif; }
    #vrchat-copy-action button.vrc-yt-default:hover { background:var(--yt-spec-button-chip-background-hover,rgba(127,127,127,.26)); }
    #vrchat-copy-action[data-compact] button > span { display:none; }
    #vrchat-copy-action[data-layout="shorts"] { margin-block:3px; }
    #vrchat-copy-action[data-layout^="douyin"] button { border:0; border-radius:8px; padding:0 4px;
      background:transparent; color:inherit; font:600 14px/18px system-ui,sans-serif; }
    #vrchat-copy-action[data-layout="douyin-rail"] button { flex-direction:column; gap:4px;
      width:48px; height:64px; color:#fff; text-shadow:0 1px 3px #0009; }
    #vrchat-copy-action[data-layout="douyin-rail"] svg { width:26px; height:26px; filter:drop-shadow(0 1px 2px #0006); }
    #vrchat-copy-action[data-layout="douyin-row"] button { min-width:64px; min-height:44px; }
    #vrchat-copy-action[data-layout^="douyin"] button:hover { background:rgba(128,128,128,.2); }
    @media (max-height:650px) { #vrchat-copy-action[data-layout="douyin-rail"] button { height:48px; gap:1px; } }
  `;
  document.head.append(style);

  function youtubeShare(row) {
    for (const control of row.querySelectorAll('button, [role="button"]')) {
      if (slot.contains(control) || !control.getClientRects().length) continue;
      const name = control.getAttribute('aria-label') || control.title || control.textContent.trim();
      // 图标也可识别使用其他界面语言的分享操作。
      if (/^(分享|共享|共用|share\b|teilen\b|partager\b|compartir\b|シェア|공유)/i.test(name) ||
          control.closest('#share-button') || control.querySelector('path[d^="M10 3.158V7.51"]')) return control;
    }
    return null;
  }

  function placeButton(video) {
    let row, share, layout;
    if (isDouyin) {
      const shares = video.card.querySelectorAll('[data-e2e="video-share-icon-container"], [data-e2e="video-player-share"], [data-e2e="feed-share-icon"]');
      share = [...shares].find(control => control.dataset.e2e === 'video-share-icon-container' && control.getBoundingClientRect().width) ||
        [...shares].find(control => control.getBoundingClientRect().width);
      row = share?.parentElement;
      layout = share?.dataset.e2e === 'video-share-icon-container' ? 'douyin-row' : 'douyin-rail';
      if (row && layout === 'douyin-rail') {
        // 分享按钮的父节点也是弹层的悬停触发区。找到收藏等操作共用的外层，再插入独立项。
        const peers = '[data-e2e="video-player-collect"], [data-e2e="video-player-digg"], [data-e2e="video-play-more"]';
        while (row && row !== video.card && !row.querySelector(peers)) row = row.parentElement;
        if (row === video.card) row = null;
        if (row) share = row.querySelector('[data-e2e="video-player-collect"]') || share;
      }
    } else if (isBili) {
      share = document.querySelector('.video-toolbar-left #share-btn-outer, .video-toolbar-left .video-share, #arc_toolbar_report .share');
      // Vue 接管服务端 HTML 前改动工具栏，会导致页面重建并清空顶部导航。
      // 保留原始 DOM，下一次 refresh 会在接管完成后重新尝试。
      if (share?.closest('[data-server-rendered]')) return;
      row = share?.closest('.video-toolbar-left-main, .video-toolbar-left, .ops');
      layout = 'bili';
    } else {
      const shorts = location.pathname.startsWith('/shorts/');
      layout = shorts ? 'shorts' : 'watch';
      const rows = document.querySelectorAll(shorts
        ? 'reel-action-bar-view-model, ytd-reel-video-renderer #actions, ytm-reel-player-overlay-renderer .reel-player-overlay-actions'
        : 'ytd-watch-metadata #top-level-buttons-computed, #info #top-level-buttons-computed, ytm-slim-video-action-bar-renderer .slim-video-action-bar-actions');
      for (const candidate of rows) {
        const rect = candidate.getBoundingClientRect();
        if (!rect.height || (shorts && (rect.bottom <= 0 || rect.top >= innerHeight))) continue;
        row = candidate;
        share = youtubeShare(row);
        if (share) break;
      }
    }
    if (!row) { slot.remove(); return; }
    // 插在分享控件的整个包装节点后，避免触发原生分享菜单。
    let anchor = share;
    while (anchor && anchor.parentElement !== row) anchor = anchor.parentElement;
    if (slot.dataset.layout !== layout) slot.dataset.layout = layout;
    if (!isBili && !isDouyin) {
      const classes = [...(share?.classList || [])].filter(name => /^ytSpecButtonShapeNext|^yt-spec-button-shape-next/.test(name));
      const className = classes.join(' ') || 'vrc-yt-default';
      if (button.className !== className) button.className = className;
      slot.toggleAttribute('data-compact', layout === 'shorts' || (share && !share.innerText.trim()));
    }
    if (anchor && layout === 'douyin-rail') {
      if (anchor.previousElementSibling !== slot) anchor.before(slot);
    } else if (anchor && layout === 'shorts' && innerHeight < 600) {
      // 较矮的窗口里，分享下方可能超出可见区域。
      if (anchor.previousElementSibling !== slot) anchor.before(slot);
    } else if (anchor) {
      if (anchor.nextElementSibling !== slot) anchor.after(slot);
    } else if (slot.parentElement !== row) {
      // 窄屏布局可能把“分享”收入更多菜单，仍在播放器下方操作栏保留入口。
      row.append(slot);
    }
  }

  function showStatus(message, state = 'pending') {
    if (!statusHost.isConnected && message) document.body.append(statusHost);
    status.dataset.state = state;
    status.textContent = message;
  }
  let currentKey;
  let active;
  let resetTimer;

  function refresh() {
    const video = currentVideo();
    if (video?.key !== currentKey) {
      currentKey = video?.key;
      active?.abort();
      active = null;
      clearTimeout(resetTimer);
      button.disabled = false;
      showStatus('');
    }
    if (video) placeButton(video);
    else slot.remove();
    return video;
  }

  button.addEventListener('click', async event => {
    event.stopPropagation();
    const video = refresh();
    if (!video || active) return;
    const request = new AbortController();
    active = request;
    clearTimeout(resetTimer);
    button.disabled = true;
    let stage;
    const setStage = name => {
      stage = name;
      showStatus('正在' + name + '…');
    };
    const deadline = isDouyin ? setTimeout(() => {
      const message = stage === '写入剪贴板' ? '油猴未在限时内确认写入，可粘贴检查或重试' : stage + '超时，请重试';
      request.abort(new Error(message));
    }, 45000) : null;
    try {
      if (isBili) setStage('检查播放地址');
      const link = video.youtube || await (isDouyin ? douyinLink(video, request.signal, setStage) : bilibiliLink(video, request.signal));
      if (refresh()?.key !== video.key) return;
      request.signal.throwIfAborted();
      setStage('写入剪贴板');
      const writeSignal = AbortSignal.any([request.signal, AbortSignal.timeout(5000)]);
      try {
        await waitForResult(GM.setClipboard(link, 'text'), writeSignal);
      } catch {
        request.signal.throwIfAborted();
        if (writeSignal.aborted) throw new Error('油猴未在限时内确认写入，可粘贴检查或重试');
        throw new Error('写入剪贴板失败，请检查油猴剪贴板权限');
      }
      if (active === request) showStatus('已复制', 'success');
    } catch (error) {
      if (active === request) showStatus('复制失败：' + describe(error, isDouyin ? '无法在站外读取此抖音视频' : '无法连接 B 站接口，请检查网络'), 'error');
    } finally {
      clearTimeout(deadline);
      if (active === request) {
        active = null;
        button.disabled = false;
        resetTimer = setTimeout(() => showStatus(''), 5000);
      }
    }
  });

  refresh();
  window.navigation?.addEventListener('currententrychange', refresh);
  window.addEventListener('popstate', refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('yt-navigate-finish', refresh);
  // 兼容不发送导航事件的站内跳转和页面根节点替换。
  setInterval(refresh, 600);
})();
