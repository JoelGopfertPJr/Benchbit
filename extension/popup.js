chrome.storage.session.get('rec').then(({ rec }) => {
  document.getElementById('st').innerHTML = rec ? `A gravar: <b>${rec.steps.length}</b> passos.` : 'Sem gravação em curso.'
})
