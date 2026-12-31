// 管理者ページ。変えた項目だけを送る
const f = document.querySelector('#f'), say = (s, bad) => { const e = document.querySelector('#say'); e.textContent = s; e.setAttribute('role', bad ? 'alert' : 'status'); };
const val = e => (e.type === 'checkbox' ? e.checked : e.type === 'number' ? +e.value : e.nodeName === 'TEXTAREA' ? e.value.split(/[\s、,]+/).filter(Boolean) : e.value);
const send = async (p, o) => { const r = await fetch('/_/admin/' + p, { method: 'POST', body: JSON.stringify(o) }), j = await r.json(); if (r.headers.get('x-wp-out')) { location.reload(); throw 0; } if (j.set) await new Promise(ok => { const d = indexedDB.open('wp', 1); d.onupgradeneeded = () => { for (const s of ['ls', 'jar', 'kv']) d.result.createObjectStore(s); }; d.onerror = ok; d.onsuccess = () => { const t = d.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(j.set, 'set'); t.oncomplete = t.onerror = ok; }; }); return j; };
if (f) {
  const all = [...f.elements].filter(e => e.name), was = new Map(all.map(e => [e.name, JSON.stringify(val(e))]));
  f.addEventListener('submit', async e => {
    e.preventDefault(); const o = {}; for (const x of all) if (JSON.stringify(val(x)) !== was.get(x.name)) o[x.name] = val(x);
    if (!Object.keys(o).length) return say('変更はありません');
    try { const j = await send('set', o); if (j.error) return say(j.error, true); for (const x of all) was.set(x.name, JSON.stringify(val(x))); say('保存しました'); } catch { say('保存できませんでした。通信を確かめてください。', true); }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-do]'); if (!b) return; const k = b.dataset.do;
    if (k === 'forget' && !confirm(b.dataset.top ? `${b.dataset.top} のログインを消しますか？` : 'すべてのログインを消しますか？')) return; if (k === 'out' && !confirm('この端末以外をログアウトしますか？')) return;
    await send(k, b.dataset.top ? { top: b.dataset.top } : { all: 1 }); if (k === 'leave') location.href = '/'; else if (k === 'forget') (b.closest('li') || document.querySelector('#logins')).remove(); say('完了しました');
  });
}
