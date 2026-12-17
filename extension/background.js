// BenchBit Recorder · service worker
// Fala com a aplicação BenchBit (externally_connectable) e com o separador gravado (content script).

const VERSION = chrome.runtime.getManifest().version
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getState() {
  return (await chrome.storage.session.get('rec')).rec ?? null
}
async function setState(rec) {
  await chrome.storage.session.set({ rec })
}

// O Chrome limita as capturas a ~2 por segundo: espaça-as e tenta de novo se falhar
let lastCapture = 0
async function capture(windowId) {
  for (let i = 0; i < 4; i++) {
    const wait = 600 - (Date.now() - lastCapture)
    if (wait > 0) await sleep(wait)
    lastCapture = Date.now()
    try {
      return await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 60 })
    } catch {
      await sleep(400)
    }
  }
  return null
}

async function injectRecorder(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['recorder.js'] })
  } catch {
    /* páginas internas do Chrome não permitem injeção */
  }
}

// Mantém o gravador ativo quando a página navega
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'complete') return
  const rec = await getState()
  if (rec && rec.tabId === tabId && !rec.stopped) await injectRecorder(tabId)
})

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const rec = await getState()
  if (rec && rec.tabId === tabId) {
    rec.closed = true
    await setState(rec)
  }
})

// As mensagens do gravador são tratadas uma a uma (evita perder passos com capturas em curso)
let queue = Promise.resolve()
const serial = (fn) => (queue = queue.then(fn, fn))

// Mensagens vindas do separador gravado
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  serial(async () => {
    const rec = await getState()
    if (msg.type === 'rec:status') return reply({ recording: !!rec && sender.tab?.id === rec.tabId, count: rec?.steps.length ?? 0 })
    if (msg.type === 'rec:step' && rec && sender.tab?.id === rec.tabId) {
      const step = msg.step
      // Junta preenchimentos consecutivos no mesmo campo
      const prev = rec.steps[rec.steps.length - 1]
      if (prev && step.kind === 'fill' && prev.kind === 'fill' && prev.selector === step.selector) rec.steps.pop()
      await sleep(350)
      step.screenshot = await capture(sender.tab.windowId)
      step.url = sender.tab.url
      rec.steps.push(step)
      await setState(rec)
      return reply({ ok: true, count: rec.steps.length })
    }
    if (msg.type === 'rec:stop' && rec && sender.tab?.id === rec.tabId) {
      rec.stopped = true
      await setState(rec)
      if (rec.appTabId) chrome.tabs.update(rec.appTabId, { active: true }).catch(() => {})
      return reply({ ok: true })
    }
    reply({ ok: false })
  })
  return true
})

async function waitComplete(tabId, timeout = 20000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const tab = await chrome.tabs.get(tabId)
    if (tab.status === 'complete') return tab
    await sleep(200)
  }
  return chrome.tabs.get(tabId)
}

// Executa uma ação no separador (corre dentro da página)
function performInPage(step) {
  const find = (sel) => {
    if (!sel) return null
    if (sel.startsWith('text=')) {
      const [tag, ...rest] = sel.slice(5).split('|')
      const txt = rest.join('|').trim()
      const cands = document.querySelectorAll(tag || 'button, a, [role="button"], label, span, div')
      for (const el of cands) if ((el.innerText || el.textContent || '').trim() === txt) return el
      return null
    }
    try { return document.querySelector(sel) } catch { return null }
  }
  return new Promise((resolve) => {
    const t0 = Date.now()
    const tryIt = () => {
      const el = find(step.selector)
      if (!el) {
        if (Date.now() - t0 > (step.timeout ?? 8000)) return resolve({ ok: false, error: 'Elemento não encontrado: ' + step.selector })
        return setTimeout(tryIt, 250)
      }
      el.scrollIntoView({ block: 'center', inline: 'center' })
      const prevOutline = el.style.outline
      el.style.outline = '3px solid #e3a43b'
      try {
        if (step.kind === 'click') {
          el.click()
        } else if (step.kind === 'fill' || step.kind === 'select') {
          el.focus()
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
          if (setter) setter.call(el, step.value ?? '')
          else el.value = step.value ?? ''
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.dispatchEvent(new Event('change', { bubbles: true }))
        } else if (step.kind === 'check') {
          if (el.checked !== !!step.checked) el.click()
        } else if (step.kind === 'press') {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: step.value || 'Enter', bubbles: true }))
          if ((step.value || 'Enter') === 'Enter' && el.form) el.form.requestSubmit?.()
          el.dispatchEvent(new KeyboardEvent('keyup', { key: step.value || 'Enter', bubbles: true }))
        } else if (step.kind === 'assertText') {
          const txt = (el.innerText || el.value || '').trim()
          if (!txt.includes(step.value ?? '')) {
            el.style.outline = prevOutline
            return resolve({ ok: false, error: `Texto esperado "${step.value}" não encontrado (atual: "${txt.slice(0, 80)}")` })
          }
        }
      } catch (e) {
        return resolve({ ok: false, error: String(e) })
      }
      setTimeout(() => { el.style.outline = prevOutline }, 300)
      resolve({ ok: true })
    }
    tryIt()
  })
}

async function replay(url, steps, appTabId) {
  const tab = await chrome.tabs.create({ url: url || 'about:blank', active: true })
  await waitComplete(tab.id)
  await sleep(600)
  const results = []
  for (const step of steps) {
    const cur = await chrome.tabs.get(tab.id)
    const before = await capture(cur.windowId)
    let res
    if (step.kind === 'goto') {
      await chrome.tabs.update(tab.id, { url: step.value || step.url })
      await sleep(300)
      await waitComplete(tab.id)
      res = { ok: true }
    } else {
      try {
        const [out] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: performInPage, args: [step] })
        res = out?.result ?? { ok: false, error: 'Sem resposta da página' }
      } catch (e) {
        res = { ok: false, error: String(e?.message ?? e) }
      }
      await sleep(step.wait ?? 700)
      await waitComplete(tab.id)
    }
    const after = await capture(cur.windowId)
    results.push({ ...res, before, after })
    if (!res.ok && !step.continueOnError) break
  }
  if (appTabId) chrome.tabs.update(appTabId, { active: true }).catch(() => {})
  return results
}

// ---------- Execução por IA (Executor do AaaS): lê a página, age um passo de cada vez ----------

// Corre dentro da página: elementos interativos visíveis, com um seletor estável para cada um, e o texto visível
function snapshotInPage() {
  const esc = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : v.replace(/[^a-zA-Z0-9_-]/g, '\\$&'))
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
  const unique = (sel) => { try { return document.querySelectorAll(sel).length === 1 } catch { return false } }
  function selectorFor(el) {
    const tag = el.tagName.toLowerCase()
    for (const a of ['data-testid', 'data-test', 'data-cy', 'data-qa']) {
      const v = el.getAttribute(a)
      if (v && unique(`[${a}="${v}"]`)) return `[${a}="${v}"]`
    }
    if (el.id && !/\d{3,}|^:r|^radix-|^headlessui-/.test(el.id) && unique('#' + esc(el.id))) return '#' + esc(el.id)
    const name = el.getAttribute('name')
    if (name && unique(`${tag}[name="${name}"]`)) return `${tag}[name="${name}"]`
    const aria = el.getAttribute('aria-label')
    if (aria && unique(`${tag}[aria-label="${aria}"]`)) return `${tag}[aria-label="${aria}"]`
    const ph = el.getAttribute('placeholder')
    if (ph && unique(`${tag}[placeholder="${ph}"]`)) return `${tag}[placeholder="${ph}"]`
    if (['button', 'a'].includes(tag) || el.getAttribute('role') === 'button') {
      const t = text(el)
      if (t && t.length <= 60 && [...document.querySelectorAll(tag)].filter((x) => text(x) === t).length === 1) return `text=${tag}|${t}`
    }
    const parts = []
    let cur = el
    while (cur && cur.nodeType === 1 && cur !== document.body) {
      let part = cur.tagName.toLowerCase()
      if (cur.id && !/\d{3,}/.test(cur.id)) { parts.unshift('#' + esc(cur.id)); break }
      const sibs = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName) : []
      if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(cur) + 1})`
      parts.unshift(part)
      if (unique(parts.join(' > '))) return parts.join(' > ')
      cur = cur.parentElement
    }
    return parts.join(' > ')
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    const st = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'
  }
  const labelOf = (el) => {
    if (el.labels && el.labels[0]) return text(el.labels[0])
    const by = el.getAttribute('aria-labelledby')
    if (by) { const l = document.getElementById(by); if (l) return text(l) }
    return el.getAttribute('aria-label') || el.getAttribute('title') || ''
  }
  const q = 'a[href], button, input, textarea, select, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="combobox"], [contenteditable="true"], [onclick]'
  const elements = []
  for (const el of document.querySelectorAll(q)) {
    if (elements.length >= 200) break
    if (!visible(el) || el.closest('[data-benchbit]')) continue
    const tag = el.tagName.toLowerCase()
    const e = { ref: elements.length + 1, tag, selector: selectorFor(el) }
    const role = el.getAttribute('role'); if (role) e.role = role
    if (el.type && tag === 'input') e.type = el.type
    const label = labelOf(el); if (label) e.label = label.slice(0, 80)
    const t = text(el); if (t && tag !== 'select') e.text = t.slice(0, 80)
    if (el.placeholder) e.placeholder = el.placeholder.slice(0, 60)
    if ('value' in el && tag !== 'button' && el.type !== 'password' && el.value) e.value = String(el.value).slice(0, 80)
    if (el.type === 'checkbox' || el.type === 'radio') e.checked = el.checked
    if (el.disabled) e.disabled = true
    if (tag === 'select') e.options = [...el.options].slice(0, 30).map((o) => `${o.value}=${text(o)}`)
    if (tag === 'a' && el.getAttribute('href')) e.href = el.getAttribute('href').slice(0, 100)
    elements.push(e)
  }
  return { url: location.href, title: document.title, text: text(document.body).slice(0, 8000), elements }
}

// A sessão fica no storage (o service worker pode ser suspenso entre mensagens)
const getSession = async () => (await chrome.storage.session.get('ai')).ai ?? null
const setSession = (ai) => (ai ? chrome.storage.session.set({ ai }) : chrome.storage.session.remove('ai'))

async function findAppTab(url) {
  let origin = null
  try { origin = new URL(url).origin } catch { /* sem URL */ }
  if (!origin) return null
  const tabs = await chrome.tabs.query({})
  return tabs.find((t) => t.url && t.url.startsWith(origin)) ?? null
}

async function sessionSnapshot(session) {
  const tab = await chrome.tabs.get(session.tabId)
  await chrome.tabs.update(tab.id, { active: true })
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {})
  await waitComplete(tab.id)
  await sleep(300)
  const [out] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: snapshotInPage })
  const screenshot = await capture(tab.windowId)
  return { ...(out?.result ?? { url: tab.url, title: tab.title, text: '', elements: [] }), screenshot }
}

async function sessionAct(session, step) {
  const tab = await chrome.tabs.get(session.tabId)
  let res
  if (step.kind === 'goto') {
    await chrome.tabs.update(tab.id, { url: step.value || step.url })
    await sleep(300)
    await waitComplete(tab.id)
    res = { ok: true }
  } else if (step.kind === 'wait') {
    await sleep(Math.min(10000, Number(step.value) || 1500))
    res = { ok: true }
  } else {
    try {
      const [out] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: performInPage, args: [{ ...step, timeout: 5000 }] })
      res = out?.result ?? { ok: false, error: 'Sem resposta da página' }
    } catch (e) {
      res = { ok: false, error: String(e?.message ?? e) }
    }
    await sleep(step.wait ?? 800)
    await waitComplete(tab.id)
  }
  return res
}

// Mensagens vindas da aplicação BenchBit
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  ;(async () => {
    switch (msg?.type) {
      case 'ping':
        return reply({ ok: true, version: VERSION, recording: !!(await getState()) })
      case 'startRecording': {
        const tab = await chrome.tabs.create({ url: msg.url, active: true })
        await setState({ tabId: tab.id, appTabId: sender.tab?.id ?? null, testId: msg.testId ?? null, steps: [{ kind: 'goto', value: msg.url, label: msg.url }] })
        await waitComplete(tab.id)
        await injectRecorder(tab.id)
        await sleep(400)
        const shot = await capture(tab.windowId)
        await serial(async () => {
          const rec = await getState()
          if (rec) {
            rec.steps[0].screenshot = shot
            await setState(rec)
          }
        })
        return reply({ ok: true })
      }
      case 'recordingStatus': {
        await queue
        const rec = await getState()
        return reply({ ok: true, recording: !!rec, testId: rec?.testId ?? null, count: rec?.steps.length ?? 0, stopped: !!rec?.stopped || !!rec?.closed })
      }
      case 'stopRecording': {
        await queue
        const rec = await getState()
        await chrome.storage.session.remove('rec')
        if (rec?.tabId && !rec.closed) chrome.tabs.sendMessage(rec.tabId, { type: 'rec:off' }).catch(() => {})
        return reply({ ok: true, steps: rec?.steps ?? [] })
      }
      case 'replay':
        return reply({ ok: true, results: await replay(msg.url, msg.steps ?? [], sender.tab?.id) })
      case 'session:open': {
        // Usa o separador da aplicação que já está aberto (mantém a sessão iniciada); se não houver, abre um
        let tab = await findAppTab(msg.url)
        const reused = !!tab
        if (!tab) {
          tab = await chrome.tabs.create({ url: msg.url, active: true })
          await waitComplete(tab.id)
        } else if (msg.restart) {
          await chrome.tabs.update(tab.id, { url: msg.url, active: true })
          await sleep(300)
          await waitComplete(tab.id)
        }
        await setSession({ tabId: tab.id, appTabId: sender.tab?.id ?? null })
        return reply({ ok: true, reused, url: tab.url })
      }
      case 'session:snapshot': {
        const session = await getSession()
        if (!session) return reply({ ok: false, error: 'sem sessão' })
        return reply({ ok: true, ...(await sessionSnapshot(session)) })
      }
      case 'session:act': {
        const session = await getSession()
        if (!session) return reply({ ok: false, error: 'sem sessão' })
        return reply({ ok: true, result: await sessionAct(session, msg.step ?? {}) })
      }
      case 'session:close': {
        const session = await getSession()
        if (session?.appTabId) {
          const app = await chrome.tabs.get(session.appTabId).catch(() => null)
          if (app) { await chrome.tabs.update(app.id, { active: true }); await chrome.windows.update(app.windowId, { focused: true }).catch(() => {}) }
        }
        await setSession(null)
        return reply({ ok: true })
      }
      default:
        return reply({ ok: false, error: 'mensagem desconhecida' })
    }
  })().catch((e) => reply({ ok: false, error: String(e?.message ?? e) }))
  return true
})
