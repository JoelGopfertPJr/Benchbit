// BenchBit Recorder · gravador injetado no separador da aplicação em teste
;(() => {
  if (window.__benchbitRecorder) return
  window.__benchbitRecorder = true

  const esc = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : v.replace(/[^a-zA-Z0-9_-]/g, '\\$&'))
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()

  function unique(sel) {
    try { return document.querySelectorAll(sel).length === 1 } catch { return false }
  }

  // Seletor robusto: id estável > data-testid > name > aria-label > texto > caminho CSS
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
      if (t && t.length <= 60) {
        const same = [...document.querySelectorAll(tag)].filter((x) => text(x) === t)
        if (same.length === 1) return `text=${tag}|${t}`
      }
    }
    // Caminho CSS curto
    const parts = []
    let cur = el
    while (cur && cur.nodeType === 1 && cur !== document.body) {
      let part = cur.tagName.toLowerCase()
      if (cur.id && !/\d{3,}/.test(cur.id)) { parts.unshift('#' + esc(cur.id)); break }
      const sibs = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName) : []
      if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(cur) + 1})`
      parts.unshift(part)
      const s = parts.join(' > ')
      if (unique(s)) return s
      cur = cur.parentElement
    }
    return parts.join(' > ')
  }

  function labelFor(el) {
    if (el.labels && el.labels[0]) return text(el.labels[0])
    return el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || text(el).slice(0, 60) || el.tagName.toLowerCase()
  }

  const clickable = (el) => el.closest('button, a, [role="button"], [role="menuitem"], [role="tab"], [role="option"], input[type="submit"], input[type="button"], label, summary') || el

  function send(step) {
    chrome.runtime.sendMessage({ type: 'rec:step', step }, (r) => {
      if (r && r.count != null) badgeCount.textContent = String(r.count)
    })
  }

  // Indicador visível na página
  const badge = document.createElement('div')
  badge.setAttribute('data-benchbit', 'badge')
  badge.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;background:#1f3a5f;color:#fff;font:600 13px system-ui,sans-serif;padding:8px 12px;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.3);display:flex;gap:10px;align-items:center'
  badge.innerHTML = '<span style="width:10px;height:10px;border-radius:50%;background:#d9534f;display:inline-block"></span><span>BenchBit · a gravar · <b>0</b> passos</span><button style="all:unset;cursor:pointer;background:#fff;color:#1f3a5f;padding:3px 10px;border-radius:999px">Parar</button>'
  const badgeCount = badge.querySelector('b')
  badge.querySelector('button').addEventListener('click', (e) => {
    e.stopPropagation()
    chrome.runtime.sendMessage({ type: 'rec:stop' })
    off()
  })
  document.documentElement.appendChild(badge)
  chrome.runtime.sendMessage({ type: 'rec:status' }, (r) => { if (r) badgeCount.textContent = String(r.count) })

  const inBadge = (el) => el && el.closest && el.closest('[data-benchbit]')

  function onClick(e) {
    const el = clickable(e.target)
    if (inBadge(el)) return
    if (el.matches('input:not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]), textarea, select')) return
    if (el.matches('input[type=checkbox], input[type=radio]')) return
    send({ kind: 'click', selector: selectorFor(el), label: labelFor(el) })
  }

  let lastFill = { el: null, value: null }

  function onChange(e) {
    const el = e.target
    if (inBadge(el) || !el.matches) return
    if (el.matches('input[type=checkbox], input[type=radio]')) {
      send({ kind: 'check', selector: selectorFor(el), label: labelFor(el), checked: el.checked })
    } else if (el.matches('select')) {
      send({ kind: 'select', selector: selectorFor(el), label: labelFor(el), value: el.value, display: el.selectedOptions[0] ? text(el.selectedOptions[0]) : el.value })
    } else if (el.matches('input, textarea')) {
      const secret = el.type === 'password'
      if (lastFill.el === el && lastFill.value === el.value) return
      lastFill = { el, value: el.value }
      send({ kind: 'fill', selector: selectorFor(el), label: labelFor(el), value: secret ? '' : el.value, secret })
    }
  }

  function onKey(e) {
    if (e.key !== 'Enter' || !e.target.matches || !e.target.matches('input')) return
    const el = e.target
    // regista o valor antes do Enter (o change pode chegar depois)
    onChange({ target: el })
    send({ kind: 'press', selector: selectorFor(el), label: labelFor(el), value: 'Enter' })
  }

  document.addEventListener('click', onClick, true)
  document.addEventListener('change', onChange, true)
  document.addEventListener('keydown', onKey, true)

  function off() {
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('change', onChange, true)
    document.removeEventListener('keydown', onKey, true)
    badge.remove()
    window.__benchbitRecorder = false
  }
  chrome.runtime.onMessage.addListener((m) => { if (m.type === 'rec:off') off() })
})()
