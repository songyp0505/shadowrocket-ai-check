/*
 * AI 解锁检测（Shadowrocket）v2
 * 仿 stream-all-shadow 写法：拦截订阅刷新请求，逐个检测 AI 服务解锁情况，
 * 结果以伪节点形式返回到订阅列表。
 * 检测：ChatGPT / Claude / Gemini / Grok
 * v2 修正：不用 btoa/unescape（小火箭 JS 环境不保证有，原版流媒体脚本也是自带 Base64）；
 *          不给 $httpClient 传 timeout 字段，改用 Promise.race 超时；
 *          Claude/Grok 的 403 不再算解锁（多为 Cloudflare 拦截，算解锁会误报）。
 */

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en',
}

function get(url) {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => done({ error: 'timeout' }), 8000)
    const done = (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v) } }
    $httpClient.get({ url, headers: HEADERS }, (error, response, data) => {
      if (error) return done({ error })
      done({ status: response.statusCode || response.status, data: data || '' })
    })
  })
}

async function checkChatGPT() {
  const r = await get('https://chatgpt.com/cdn-cgi/trace')
  if (r.error || r.status !== 200) return 'ChatGPT: 检测失败 🚦'
  const m = r.data.match(/loc=([A-Z]{2})/)
  const loc = m ? m[1] : '??'
  // OpenAI 不支持的常见地区
  if (['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'CU', 'SY'].includes(loc)) return `ChatGPT: 未支持 🚫 ${loc}`
  return `ChatGPT: 已解锁 ➟ ${loc}`
}

async function checkClaude() {
  const r = await get('https://claude.ai/login')
  if (r.error) return 'Claude: 检测失败 🚦'
  if (/isn't available|not available in your (country|region)/i.test(r.data)) return 'Claude: 未支持 🚫'
  if (r.status === 200) return 'Claude: 已解锁 ➟'
  if (r.status === 403) return 'Claude: 被拦截(403) 🚦'
  return `Claude: 状态 ${r.status}`
}

async function checkGemini() {
  const r = await get('https://gemini.google.com/app')
  if (r.error) return 'Gemini: 检测失败 🚦'
  if (/isn't currently supported|not available in your country/i.test(r.data)) return 'Gemini: 未支持 🚫'
  if (r.status === 200) return 'Gemini: 已解锁 ➟'
  return `Gemini: 状态 ${r.status}`
}

async function checkGrok() {
  const r = await get('https://grok.com/')
  if (r.error) return 'Grok: 检测失败 🚦'
  if (r.status === 200) return 'Grok: 已解锁 ➟'
  if (r.status === 403) return 'Grok: 被拦截(403) 🚦'
  return `Grok: 状态 ${r.status}`
}

// UTF-8 安全的 Base64 编码（不依赖 btoa/Buffer）
function b64(str) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const bytes = []
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i)
    if (c < 0x80) bytes.push(c)
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i)
      c = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff)
      bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
    } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
  }
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], d = bytes[i + 2]
    out += chars[a >> 2]
    out += chars[((a & 3) << 4) | ((b || 0) >> 4)]
    out += b === undefined ? '=' : chars[((b & 15) << 2) | ((d || 0) >> 6)]
    out += d === undefined ? '=' : chars[d & 63]
  }
  return out
}

;(async () => {
  const results = await Promise.all([checkChatGPT(), checkClaude(), checkGemini(), checkGrok()])
  const content = results.join(' | ')
  const nodes = results.map((ps) => {
    const node = { v: '2', ps, add: '127.0.0.1', port: '443', type: 'none', id: '76f77d6e-8839-44b9-9440-2a72457adce9', aid: '0', allowInsecure: '1', net: 'ws', path: '/', host: '', tls: 'tls' }
    return 'vmess://' + b64(JSON.stringify(node))
  })
  const body = b64(`STATUS=${content}\n` + nodes.join('\n'))
  $done({ response: { status: 200, body, headers: { 'Content-Type': 'text/plain; charset=utf-8' } } })
})()
