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
      default:
        return reply({ ok: false, error: 'mensagem desconhecida' })
    }
  })().catch((e) => reply({ ok: false, error: String(e?.message ?? e) }))
  return true
})
