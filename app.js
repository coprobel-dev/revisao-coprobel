'use strict';
// Central de revisão Coprobel — página pública SEM dados.
// Tudo vem do repositório privado coprobel-dev/revisao-coprobel-dados pela API do GitHub,
// com o token de quem está usando. Sem token válido, nada carrega.
(() => {
  if (window.top !== window.self) { document.body.textContent = ''; return; } // não roda dentro de iframe

  const DONO = 'coprobel-dev', REPO = 'revisao-coprobel-dados', API = 'https://api.github.com';
  const LOJA_ADMIN = 'https://admin.shopify.com/store/totvsvarejosupermercados-coprobel-dc/products/';
  const ARQ = { dec: 'produtos/decisoes.json', agr: 'produtos/agrupamentos.json', ava: 'produtos/avaliacoes.json' };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const urlSegura = u => /^https:\/\/cdn\.shopify\.com\//.test(u || '') ? u : '';
  const imgSegura = u => (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u || '') ? u : urlSegura(u));

  let token = '', login = '';
  const S = { aba: 'hoje', sub: 'lista', filtro: 'todos', atual: null, resultado: null, acum: 0, prontas: [],
              dados: { dec: {}, agr: {}, ava: {} }, mudou: { dec: new Set(), agr: new Set(), ava: new Set() },
              hist: [], histArq: [], histSel: '', busca: '',
              frentes: [], itens: {}, decF: {}, mudouF: {}, recados: {}, frentesRec: [], mudouR: {}, estado: {},
              rec: { aba: 'abertos', frente: '', imp: '', urg: '', tipo: '', busca: '', abertos: new Set(), rasc: {}, novo: false } };

  // ---------------- GitHub API ----------------
  async function gh(caminho, op = {}) {
    const r = await fetch(API + caminho, { ...op, headers: { Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28', Accept: op.accept || 'application/vnd.github+json',
      ...(op.body ? { 'Content-Type': 'application/json' } : {}) }, cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (r.status === 401) { sair('Sessão expirada ou token inválido. Entre de novo.'); throw new Error('401'); }
    return r;
  }
  const repo = p => `/repos/${DONO}/${REPO}/${p}`;
  async function lerTexto(caminho) {
    const r = await gh(repo('contents/' + caminho), { accept: 'application/vnd.github.raw+json' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('Falha ao ler ' + caminho + ' (' + r.status + ')');
    return r.text();
  }
  const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));
  const b64enc = s => { const b = new TextEncoder().encode(s); let t = ''; b.forEach(x => t += String.fromCharCode(x)); return btoa(t); };
  async function lerJsonSha(caminho) {
    const r = await gh(repo('contents/' + caminho));
    if (r.status === 404) return { dado: {}, sha: null };
    if (!r.ok) throw new Error('Falha ao ler ' + caminho);
    const j = await r.json();
    return { dado: JSON.parse(b64dec(j.content) || '{}'), sha: j.sha };
  }

  // ---------------- login ----------------
  function guardado() { return sessionStorage.getItem('rv_token') || localStorage.getItem('rv_token') || ''; }
  function sair(msg) {
    sessionStorage.removeItem('rv_token'); localStorage.removeItem('rv_token'); token = '';
    $('#tela-app').hidden = true; $('#tela-login').hidden = false; $('#token').value = '';
    $('#erro-login').textContent = msg || '';
  }
  async function entrar(t, lembrar) {
    token = t.trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) { sair('Token em formato inválido.'); return; }
    let r;
    try { r = await gh(`/repos/${DONO}/${REPO}`); } catch { return; }
    if (!r.ok) { sair('Este token não abre o repositório de revisão.'); return; }
    const j = await r.json();
    if (!j.private || !(j.permissions && j.permissions.push)) { sair('Este token não tem permissão de gravação no repositório de revisão.'); return; }
    (lembrar ? localStorage : sessionStorage).setItem('rv_token', token);
    try { const u = await (await gh('/user')).json(); login = u.login || ''; } catch { login = ''; }
    $('#usuario').textContent = login ? 'Entrou como ' + login : '';
    $('#tela-login').hidden = true; $('#tela-app').hidden = false;
    await carregar();
  }

  // ---------------- dados ----------------
  async function carregar() {
    $('#conteudo').innerHTML = '<p class="fraco">Carregando…</p>';
    const [atual, dec, agr, ava, res, acum] = await Promise.all([
      lerTexto('produtos/atual.json'), lerJsonSha(ARQ.dec), lerJsonSha(ARQ.agr), lerJsonSha(ARQ.ava),
      lerTexto('produtos/resultado.json'), lerTexto('avaliacoes/acumuladas.json')]);
    S.atual = atual ? JSON.parse(atual) : { produtos: [], agrupamentos: [] };
    S.dados = { dec: dec.dado, agr: agr.dado, ava: ava.dado };
    S.resultado = res ? JSON.parse(res) : null;
    S.acum = acum ? JSON.parse(acum).length : 0;
    try {
      const r = await gh(repo('contents/avaliacoes/prontas'));
      S.prontas = r.ok ? (await r.json()).filter(f => f.name.endsWith('.csv')).map(f => f.path).sort().reverse() : [];
    } catch { S.prontas = []; }
    await carregarFrentes();
    render();
    acompanharExecucao(false);
  }
  const RE_ID = /^[a-z0-9-]{1,80}$/;
  async function carregarFrentes() {
    const idx = await lerTexto('frentes/index.json');
    // "oculta": frente que ainda não começou; "recados": false = o mensageiro dela não leva recados
    const visiveis = ((idx ? JSON.parse(idx) : {}).frentes || []).filter(f => RE_ID.test(f.id || '') && !f.oculta);
    S.frentesRec = visiveis.filter(f => f.recados !== false);
    S.frentes = visiveis.filter(f => f.tipo === 'generica');
    await Promise.all(S.frentesRec.map(async f => {
      const rc = await lerTexto('frentes/' + f.id + '/recados.json'); const l = rc ? JSON.parse(rc) : [];
      S.recados[f.id] = Array.isArray(l) ? l : []; S.mudouR[f.id] = S.mudouR[f.id] || {};
      const e = await lerTexto('frentes/' + f.id + '/estado.json'); try { S.estado[f.id] = e ? JSON.parse(e) : {}; } catch { S.estado[f.id] = {}; }
    }));
    await Promise.all(S.frentes.map(async f => {
      const base = 'frentes/' + f.id + '/';
      const r = await gh(repo('contents/' + base + 'pendentes'));
      const arqs = r.ok ? (await r.json()).filter(x => x.name.endsWith('.json')) : [];
      const itens = await Promise.all(arqs.map(async a => { try { return JSON.parse(await lerTexto(a.path)); } catch { return null; } }));
      S.itens[f.id] = itens.filter(i => i && RE_ID.test(i.id || '')).sort((a, b) => String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
      const d = await lerJsonSha(base + 'decisoes.json'); S.decF[f.id] = d.dado || {};
      S.mudouF[f.id] = S.mudouF[f.id] || new Set();
    }));
  }

  let timer = null;
  function marcarMudanca(tipo, chave) {
    if (S.mudou[tipo]) S.mudou[tipo].add(chave);
    $('#salvo').textContent = 'Salvando…';
    clearTimeout(timer); timer = setTimeout(salvarTudo, 1200);
  }
  async function salvarTudo() {
    try {
      for (const tipo of ['dec', 'agr', 'ava']) {
        if (!S.mudou[tipo].size) continue;
        const chaves = [...S.mudou[tipo]]; S.mudou[tipo].clear();
        for (let i = 0; i < 4; i++) {
          const { dado, sha } = await lerJsonSha(ARQ[tipo]); // junta com o que estiver lá
          for (const k of chaves) { if (S.dados[tipo][k]) dado[k] = S.dados[tipo][k]; else delete dado[k]; }
          const r = await gh(repo('contents/' + ARQ[tipo]), { method: 'PUT', body: JSON.stringify({
            message: `Revisão: ${chaves.length} marcação(ões) (${login || 'usuário'})`,
            content: b64enc(JSON.stringify(dado, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
          if (r.ok) { S.dados[tipo] = dado; break; }
          if (![409, 422].includes(r.status) || i === 3) throw new Error('Não salvou (' + r.status + ')');
        }
      }
      for (const f of S.frentes) {
        const ch = S.mudouF[f.id]; if (!ch || !ch.size) continue;
        const chaves = [...ch]; ch.clear(); const cam = 'frentes/' + f.id + '/decisoes.json';
        for (let i = 0; i < 4; i++) {
          const { dado, sha } = await lerJsonSha(cam);
          for (const k of chaves) { if (S.decF[f.id][k]) dado[k] = S.decF[f.id][k]; else delete dado[k]; }
          const r = await gh(repo('contents/' + cam), { method: 'PUT', body: JSON.stringify({
            message: `Revisão ${f.nome}: ${chaves.length} marcação(ões) (${login || 'usuário'})`,
            content: b64enc(JSON.stringify(dado, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
          if (r.ok) { S.decF[f.id] = dado; break; }
          if (![409, 422].includes(r.status) || i === 3) throw new Error('Não salvou (' + r.status + ')');
        }
      }
      for (const f of S.frentesRec) {
        const pend = S.mudouR[f.id]; if (!pend || !Object.keys(pend).length) continue;
        S.mudouR[f.id] = {};
        const ok = await gravarRecados(f.id, l => l.forEach(m => Object.assign(m, pend[idRec(m)] || {})), 'Recados: marcações');
        if (!ok) { for (const k in pend) S.mudouR[f.id][k] = { ...pend[k], ...S.mudouR[f.id][k] }; throw new Error('recados não salvos'); }
      }
      $('#salvo').textContent = 'Salvo';
    } catch (e) { $('#salvo').textContent = 'Erro ao salvar: ' + e.message; }
  }

  // ---------------- aplicar ----------------
  async function aplicar() {
    const n = Object.keys(S.dados.dec).length + Object.keys(S.dados.agr).length + Object.keys(S.dados.ava).length;
    if (!n) { aviso('Nenhuma decisão marcada para aplicar.', ''); return; }
    if (!confirm(`Aplicar ${n} decisão(ões) na Shopify agora?`)) return;
    clearTimeout(timer); await salvarTudo();
    const r = await gh(repo('actions/workflows/aplicar.yml/dispatches'), { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    if (r.status !== 204) { aviso('Não consegui iniciar a aplicação (' + r.status + ').', 'bad'); return; }
    aviso('Aplicação iniciada. Acompanhando…', '');
    setTimeout(() => acompanharExecucao(true), 6000);
  }
  async function acompanharExecucao(insistir) {
    let r;
    try { r = await gh(repo('actions/workflows/aplicar.yml/runs?per_page=1')); } catch { return; }
    if (!r.ok) return;
    const run = ((await r.json()).workflow_runs || [])[0];
    if (!run) return;
    const quando = new Date(run.updated_at).toLocaleString('pt-BR');
    if (run.status !== 'completed') {
      aviso(`Aplicando decisões… (iniciado ${new Date(run.created_at).toLocaleTimeString('pt-BR')})`, '');
      $('#btn-aplicar').disabled = true;
      setTimeout(() => acompanharExecucao(true), 8000); return;
    }
    $('#btn-aplicar').disabled = false;
    if (insistir) {
      aviso(run.conclusion === 'success' ? `Decisões aplicadas (${quando}).` : `A última aplicação falhou (${quando}). Veja o Histórico.`,
        run.conclusion === 'success' ? 'ok' : 'bad');
      await carregar();
    }
  }
  function aviso(txt, tipo) { const a = $('#aviso-execucao'); a.hidden = !txt; a.className = 'aviso ' + (tipo || ''); a.textContent = txt; }

  // ---------------- HTML seguro da descrição ----------------
  const PERMITIDAS = new Set(['P', 'BR', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'H2', 'H3', 'H4', 'H5']);
  function descricaoSegura(html) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const saida = document.createElement('div');
    const copiar = (de, para) => de.childNodes.forEach(n => {
      if (n.nodeType === 3) para.appendChild(document.createTextNode(n.textContent));
      else if (n.nodeType === 1) {
        if (PERMITIDAS.has(n.tagName)) { const e = document.createElement(n.tagName); copiar(n, e); para.appendChild(e); }
        else if (!['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'TEMPLATE'].includes(n.tagName)) copiar(n, para);
      }
    });
    copiar(doc.body, saida);
    return saida.innerHTML;
  }

  // ---------------- telas ----------------
  function render() {
    const nP = (S.atual.produtos || []).length;
    const nR = todasConversas().filter(naoLida).length;
    const abas = [['hoje', 'Hoje'], ['recados', 'Recados' + (nR ? ` (${nR} não lido${nR > 1 ? 's' : ''})` : '')], ['produtos', 'Produtos' + (nP ? ` (${nP})` : '')],
      ...S.frentes.map(f => ['f:' + f.id, f.nome + ((S.itens[f.id] || []).length ? ` (${S.itens[f.id].length})` : '')]), ['historico', 'Histórico']];
    $('#abas').innerHTML = abas.map(([id, nome]) => `<button type="button" class="aba" data-aba="${esc(id)}" aria-selected="${S.aba === id}">${esc(nome)}</button>`).join('');
    $('#btn-aplicar').hidden = S.aba !== 'produtos'; // o botão só aplica decisões de Produtos
    const c = $('#conteudo');
    if (S.aba === 'hoje') { c.innerHTML = telaHoje(); return; }
    if (S.aba.startsWith('f:')) { c.innerHTML = telaFrente(S.frentes.find(f => 'f:' + f.id === S.aba)); carregarMidias(); return; }
    if (S.aba === 'recados') { c.innerHTML = telaRecados(); return; }
    if (S.aba === 'produtos') {
      const nA = (S.atual.agrupamentos || []).length, nV = (S.atual.produtos || []).filter(p => p.avaliacoes && p.avaliacoes.length).length;
      const subs = [['lista', 'Produtos'], ['agrupamentos', 'Agrupamentos' + (nA ? ` (${nA})` : '')], ['avaliacoes', 'Avaliações' + (nV ? ` (${nV})` : '')]];
      c.innerHTML = `<nav class="subabas">${subs.map(([id, n]) => `<button type="button" class="subaba" data-sub="${id}" aria-selected="${S.sub === id}">${esc(n)}</button>`).join('')}</nav>` + barraRecados(S.frentesRec.find(f => f.tipo === 'produtos')) +
        (S.sub === 'agrupamentos' ? telaAgrupamentos() : S.sub === 'avaliacoes' ? telaAvaliacoes() : telaProdutos());
    }
    else if (S.aba === 'historico') { c.innerHTML = '<p class="fraco">Carregando histórico…</p>'; carregarHistorico(); }
    else { S.aba = 'produtos'; render(); }
  }

  // ---------------- hoje ----------------
  const LIMITE_H = { mensageiro: 15, gerente: 30, lista: 30 }; // horas sem sinal até alertar (o mensageiro não roda à noite)
  function sinal(quando, tipo) {
    const t = Date.parse(quando || ''); if (Number.isNaN(t)) return '<span class="chip">sem registro ainda</span>';
    const h = (Date.now() - t) / 36e5, txt = h < 1 ? 'há menos de 1 h' : h < 48 ? `há ${Math.floor(h)} h` : `há ${Math.floor(h / 24)} dias`;
    return h > LIMITE_H[tipo] ? `<span class="chip urg-urgente">Pode ter parado: ${txt}</span>` : `<span class="chip aprovado">Em dia: ${txt}</span>`;
  }
  function telaHoje() {
    const linhas = [], ps = S.atual.produtos || [], ags = S.atual.agrupamentos || [], nd = o => Object.values(o).filter(d => d && d.status).length;
    const linha = (aba, frente, txt, chips = '', sub = '') => linhas.push(`<button type="button" class="hoje-l" data-ir="${esc(aba)}" data-ir-sub="${esc(sub)}"><span class="chip">${esc(frente)}</span><span class="hoje-t">${txt}</span>${chips}</button>`);
    S.frentes.forEach(f => (S.itens[f.id] || []).filter(i => !((S.decF[f.id] || {})[i.id] || {}).status)
      .sort((a, b) => (diasPrazo(a) ?? 9999) - (diasPrazo(b) ?? 9999))
      .forEach(i => linha('f:' + f.id, f.nome, esc(i.titulo), textoPrazo(i) ? `<span class="chip urg-${urgencia(i)}">${esc(textoPrazo(i))}</span>` : '')));
    const sp = ps.filter(p => !(S.dados.dec[p.pid] || {}).status).length, sa = ags.filter(g => !S.dados.agr[g.id]).length;
    const sv = ps.filter(p => p.avaliacoes && p.avaliacoes.length && !(S.dados.ava[p.pid] || {}).status).length;
    if (sp) linha('produtos', 'Produtos', `${sp} produto${sp > 1 ? 's' : ''} sem marcação`, '', 'lista');
    if (sa) linha('produtos', 'Produtos', `${sa} agrupamento${sa > 1 ? 's' : ''} sem marcação`, '', 'agrupamentos');
    if (sv) linha('produtos', 'Produtos', `Avaliações de ${sv} produto${sv > 1 ? 's' : ''} sem marcação`, '', 'avaliacoes');
    const pr = nd(S.dados.dec) + nd(S.dados.agr) + nd(S.dados.ava);
    if (pr) linha('produtos', 'Produtos', `${pr} decis${pr > 1 ? 'ões marcadas' : 'ão marcada'}: falta clicar em "Aplicar decisões"`, '<span class="chip urg-semana">Falta aplicar</span>', 'lista');
    const rec = todasConversas().filter(c => !c.raiz.resolvido && !comGerente(c) && (impRec(c.raiz) === 'alta' || ['urgente', 'semana'].includes(urgencia(c.raiz)))).sort(ordemRec);
    const outros = todasConversas().filter(c => !c.raiz.resolvido).length - rec.length;
    return `<h2>Esperando a sua decisão</h2>${linhas.length ? `<div class="card hoje">${linhas.join('')}</div>` : '<div class="vazio">Nada esperando decisão.</div>'}
      <h2>Recados importantes ou com prazo em até 7 dias</h2>${rec.length ? rec.map(cartaoRecado).join('') : '<div class="vazio">Nenhum recado importante ou perto do prazo.</div>'}
      ${outros > 0 ? `<p><button type="button" class="btn" data-ir="recados">Ver os outros ${outros} em aberto</button></p>` : ''}
      <h2>Estado das frentes</h2><div class="card"><div class="card-b"><table class="dados estado">
        ${S.frentesRec.map(f => { const e = S.estado[f.id] || {}; return `<tr><th>${esc(f.nome)}</th><td>Mensageiro ${sinal(e.mensageiro, 'mensageiro')}</td><td>Gerente ${sinal(e.gerente, 'gerente')}</td></tr>`; }).join('')}
        <tr><th>Lista de Produtos</th><td colspan="2">Gerada ${sinal(S.atual.gerado_em, 'lista')}</td></tr></table></div></div>`;
  }

  function resumoUltima() {
    const r = S.resultado; if (!r) return '';
    const err = (r.itens || []).filter(i => i.erro);
    return `<div class="aviso ${err.length ? 'bad' : 'ok'}">Última aplicação: ${esc(new Date(r.quando).toLocaleString('pt-BR'))} por ${esc(r.por)} — ${(r.itens || []).length} itens${err.length ? `, ${err.length} com problema: ` + err.map(i => esc((i.titulo || i.identificador || i.pid || i.id) + ': ' + i.erro)).join(' · ') : ''}.</div>`;
  }

  function telaProdutos() {
    const ps = S.atual.produtos || [];
    if (!ps.length) return resumoUltima() + '<div class="vazio">Nenhum produto esperando revisão.</div>';
    const dec = S.dados.dec;
    const cont = { aprovado: 0, ajustar: 0, rejeitado: 0 };
    ps.forEach(p => { const d = dec[p.pid]; if (d && cont[d.status] !== undefined) cont[d.status]++; });
    const vis = ps.filter(p => S.filtro === 'todos' || (S.filtro === 'pendentes' ? !dec[p.pid] : !!dec[p.pid]));
    return `${resumoUltima()}
      <div class="resumo"><span class="chip">${ps.length} produtos</span><span class="chip aprovado">${cont.aprovado} aprovados</span>
      <span class="chip ajustar">${cont.ajustar} ajustar</span><span class="chip rejeitado">${cont.rejeitado} rejeitados</span>
      <span class="chip">${ps.length - cont.aprovado - cont.ajustar - cont.rejeitado} sem marcação</span>
      <span class="fraco">Lista atualizada em ${esc(new Date(S.atual.gerado_em).toLocaleString('pt-BR'))}</span></div>
      <div class="barra">
        <select id="filtro">${[['todos', 'Todos'], ['pendentes', 'Sem marcação'], ['marcados', 'Marcados']].map(([v, r]) => `<option value="${v}" ${S.filtro === v ? 'selected' : ''}>${r}</option>`).join('')}</select>
        <span class="esp"></span>
        <button type="button" class="btn ok" data-massa="aprovado">Aprovar todos do lote</button>
      </div>
      ${vis.map(cartao).join('')}`;
  }

  function cartao(p) {
    const d = S.dados.dec[p.pid] || {}, imgs = d.imgs || {};
    const capaEscolhida = Object.keys(imgs).find(k => imgs[k] === 'capa');
    const fotos = p.fotos.map((f, i) => {
      const est = imgs[f.media_id];
      const ehCapa = capaEscolhida ? capaEscolhida === f.media_id : (i === 0 && est !== 'remover');
      return `<figure class="${ehCapa ? 'capa' : ''} ${est === 'remover' ? 'remover' : ''}">
        <div class="ph" data-zoom="${esc(urlSegura(f.url))}" data-legenda="${esc(f.papel + ' · ' + f.dim + (f.fonte ? ' · ' + f.fonte : ''))}">
          <img loading="lazy" src="${esc(imgSegura(f.thumb) || urlSegura(f.url))}" alt="${esc(f.alt)}"></div>
        <figcaption><strong>${esc(f.papel)}</strong><span class="fraco">${esc(f.dim)}${f.fonte ? ' · ' + esc(f.fonte) : ''}</span>
          <span class="acoes"><button type="button" class="btn peq" data-img="capa" data-media="${esc(f.media_id)}" aria-pressed="${est === 'capa'}">Tornar capa</button>
          <button type="button" class="btn peq" data-img="remover" data-media="${esc(f.media_id)}" aria-pressed="${est === 'remover'}">Remover</button></span>
        </figcaption></figure>`;
    }).join('');
    const a = p.antes || null;
    const linha = (rot, v, antes) => `<tr><th>${esc(rot)}</th><td>${antes !== undefined && antes !== null && antes !== v ? `<div class="antes">${esc(antes)}</div>` : ''}${esc(v) || '<span class="fraco">—</span>'}</td></tr>`;
    return `<article class="card ${d.status ? 'marcado' : ''}" data-pid="${esc(p.pid)}">
      <div class="card-h"><h3>${esc(p.titulo)}</h3><span class="esp"></span>${d.status ? `<span class="chip ${esc(d.status)}">${esc(d.status)}</span>` : ''}</div>
      <div class="card-b">
        <div class="fraco">SKU ${esc(p.sku || '—')} · EAN ${esc(p.ean || '—')}${p.rodada ? ' · rodada ' + esc(p.rodada) : ''} ·
          <a href="${esc(LOJA_ADMIN + p.pid)}" target="_blank" rel="noopener noreferrer">abrir na Shopify</a></div>
        <div><div class="fraco">${p.fotos.length} fotos${p.fotos.length < 3 ? ' — menos de 3' : ''}</div><div class="gal">${fotos || '<span class="erro">sem foto</span>'}</div></div>
        ${p.obs ? `<div class="obs"><strong>Observações do agente:</strong> ${esc(p.obs)}</div>` : ''}
        <details><summary>Dados gravados${a ? ' (riscado = como era antes)' : ''}</summary>
          <table class="dados">
            ${linha('Título', p.titulo, a && a.titulo)}${linha('Tipo', p.tipo)}${linha('Fornecedor', p.fornecedor)}
            ${linha('Categoria Shopify', p.categoria, a && a.categoria)}${linha('Marca (tema)', p.marca)}${linha('Linha', p.linha)}
            ${linha('Título SEO', p.seo_t, a && a.seo_t)}${linha('Meta descrição', p.seo_d, a && a.seo_d)}${linha('Descrição curta', p.curta)}
            <tr><th>Tags</th><td><div class="tags">${(p.tags || []).map(t => `<span>${esc(t)}</span>`).join('')}</div></td></tr>
            ${p.ficha.length ? `<tr><th>Ficha técnica</th><td>${p.ficha.map(([k, v]) => `${esc(k)}${v ? ': ' + esc(v) : ''}`).join('<br>')}</td></tr>` : ''}
            ${p.atributos.length ? `<tr><th>Atributos</th><td>${p.atributos.map(esc).join('<br>')}</td></tr>` : ''}
            ${p.adorar && p.adorar.length ? `<tr><th>Por que vai adorar</th><td>${p.adorar.map(esc).join('<br>')}</td></tr>` : ''}
            <tr><th>Descrição</th><td><div class="desc">${descricaoSegura(p.desc_html)}</div></td></tr>
          </table></details>
        <div class="decidir">
          <button type="button" class="btn ok" data-st="aprovado" aria-pressed="${d.status === 'aprovado'}">Aprovar</button>
          <button type="button" class="btn aj" data-st="ajustar" aria-pressed="${d.status === 'ajustar'}">Ajustar</button>
          <button type="button" class="btn bad" data-st="rejeitado" aria-pressed="${d.status === 'rejeitado'}">Rejeitar</button>
          <textarea data-nota placeholder="O que ajustar (o agente noturno lê). Em Aprovar, links de foto aqui são enviados para o produto." maxlength="4000">${esc(d.nota || '')}</textarea>
        </div>
      </div></article>`;
  }

  function telaAgrupamentos() {
    const gs = S.atual.agrupamentos || [];
    if (!gs.length) return '<div class="vazio">Nenhum agrupamento sugerido.</div>';
    return `<p class="fraco"><strong>Criar</strong>: ao clicar em "Aplicar decisões", o agrupamento é gravado na Shopify (se nenhum produto já estiver em outro agrupamento e o seletor existir no tema; se houver conflito, aparece no resumo e no histórico). <strong>Ignorar</strong>: descarta a sugestão, nada é gravado. Nos dois casos a sugestão some da lista depois de aplicar.</p>
      <div class="barra"><span>${gs.filter(g => (S.dados.agr[g.id] || {}).status === 'criar').length} para criar · ${gs.filter(g => (S.dados.agr[g.id] || {}).status === 'ignorar').length} ignorados · ${gs.filter(g => !S.dados.agr[g.id]).length} sem marcação</span><span class="esp"></span>
      <button type="button" class="btn ok" data-massa-agr="criar">Aprovar todos (criar)</button></div>` +
      gs.map(g => { const d = S.dados.agr[g.id] || {};
        return `<article class="card ${d.status ? 'marcado' : ''}" data-agr="${esc(g.id)}" data-origem="${esc(g.origem_pid)}">
          <div class="card-h"><h3>${esc(g.identificador)}</h3><span class="esp"></span><span class="chip">${esc(g.seletor || 'versões')}</span>${g.metaobjeto_existente ? '<span class="chip">incluir no existente</span>' : ''}</div>
          <div class="card-b"><table class="dados">${(g.produtos || []).map(x => `<tr><th>${esc(x.variacao)}</th><td>${esc(x.titulo)} <span class="fraco">${esc(x.situacao || '')}</span></td></tr>`).join('')}</table>
          <div class="decidir"><button type="button" class="btn ok" data-ag="criar" aria-pressed="${d.status === 'criar'}">Criar</button>
          <button type="button" class="btn bad" data-ag="ignorar" aria-pressed="${d.status === 'ignorar'}">Ignorar</button></div></div></article>`; }).join('');
  }

  function avalDe(p) { return S.dados.ava[p.pid] || { status: null, itens: p.avaliacoes.map(a => ({ ...a, excluir: false })) }; }
  function telaAvaliacoes() {
    const ps = (S.atual.produtos || []).filter(p => p.avaliacoes && p.avaliacoes.length);
    const topo = `<div class="barra"><span>Acumuladas para o Judge.me: <strong>${S.acum}</strong> de 50</span><span class="esp"></span>
      ${S.prontas.map(f => `<button type="button" class="btn" data-baixar="${esc(f)}">Baixar ${esc(f.split('/').pop())}</button>`).join('')}</div>`;
    if (!ps.length) return topo + '<div class="vazio">Nenhuma avaliação coletada nas rodadas pendentes.</div>';
    return topo + ps.map(p => { const d = avalDe(p);
      return `<article class="card ${d.status ? 'marcado' : ''}" data-aval="${esc(p.pid)}"><div class="card-h"><h3>${esc(p.titulo)}</h3><span class="esp"></span>${d.status ? `<span class="chip">${esc(d.status)}</span>` : ''}</div>
        <div class="card-b"><table class="dados aval">${d.itens.map((a, i) => `<tr class="${a.excluir ? 'excluido' : ''}">
          <td><input type="text" data-af="nome" data-i="${i}" value="${esc(a.nome)}" maxlength="80"></td>
          <td><select data-af="nota" data-i="${i}">${[5, 4, 3, 2, 1].map(n => `<option ${+a.nota === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
          <td><textarea data-af="texto" data-i="${i}" maxlength="5000">${esc(a.texto)}</textarea><div class="fraco">${esc(a.data || '')} · ${esc(a.fonte || '')}</div></td>
          <td><label class="chk"><input type="checkbox" data-af="excluir" data-i="${i}" ${a.excluir ? 'checked' : ''}> Excluir</label></td></tr>`).join('')}</table>
        <div class="decidir"><button type="button" class="btn ok" data-av="aprovado" aria-pressed="${d.status === 'aprovado'}">Aprovar avaliações</button>
        <button type="button" class="btn bad" data-av="rejeitado" aria-pressed="${d.status === 'rejeitado'}">Rejeitar todas</button></div></div></article>`; }).join('');
  }

  function barraRecados(f) {
    if (!f) return '';
    const ab = todasConversas().filter(c => c.fid === f.id && !c.raiz.resolvido), nl = ab.filter(naoLida).length;
    return `<div class="barra"><strong>Recados</strong><span>${ab.length} em aberto${nl ? ` · ${nl} não lido${nl > 1 ? 's' : ''}` : ''}</span><span class="esp"></span>
      <button type="button" class="btn" data-rec-frente="${esc(f.id)}">Ver recados</button>
      <button type="button" class="btn primario" data-rec-frente="${esc(f.id)}" data-novo="1">Escrever ao gerente</button></div>`;
  }
  function telaFrente(f) {
    if (!f) return '';
    const itens = S.itens[f.id] || [], dec = S.decF[f.id] || {};
    const recados = barraRecados(f);
    if (!itens.length) return recados + `<div class="vazio">Nada esperando revisão em ${esc(f.nome)}.</div>`;
    return recados + itens.map(i => { const d = dec[i.id] || {};
      const midias = (i.midias || []).map((m, k) => {
        if (m.arquivo && /^frentes\/[a-z0-9-]+\/midia\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/.test(m.arquivo))
          return `<figure><div class="ph"><img data-arquivo="${esc(m.arquivo)}" alt="${esc(m.legenda || '')}"></div><figcaption>${esc(m.legenda || m.tipo || '')}</figcaption></figure>`;
        if (/^https:\/\//.test(m.url || '')) return `<figure><figcaption><a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${esc(m.legenda || 'Abrir ' + (m.tipo || 'link'))}</a></figcaption></figure>`;
        return '';
      }).join('');
      return `<article class="card ${d.status ? 'marcado' : ''}" data-frente="${esc(f.id)}" data-item="${esc(i.id)}">
        <div class="card-h"><h3>${esc(i.titulo)}</h3><span class="esp"></span><span class="chip">${esc(i.tipo || '')}</span>${i.versao > 1 ? `<span class="chip">versão ${esc(i.versao)}</span>` : ''}${d.status ? `<span class="chip ${esc(d.status)}">${esc(d.status)}</span>` : ''}</div>
        <div class="card-b"><div class="fraco">${esc(i.criado_por || '')}${i.criado_em ? ' · ' + esc(new Date(i.criado_em).toLocaleString('pt-BR')) : ''}${i.prazo ? ' · prazo ' + esc(i.prazo) : ''}</div>
          ${i.resumo ? `<div>${esc(i.resumo)}</div>` : ''}
          ${midias ? `<div class="gal">${midias}</div>` : ''}
          ${i.html ? `<div class="desc">${descricaoSegura(i.html)}</div>` : (i.texto ? `<div class="desc texto">${esc(i.texto)}</div>` : '')}
          ${(i.perguntas || []).length ? `<div class="obs"><strong>Perguntas do gerente:</strong><br>${i.perguntas.map(esc).join('<br>')}</div>` : ''}
          ${i.obs ? `<div class="obs">${esc(i.obs)}</div>` : ''}
          <div class="decidir"><button type="button" class="btn ok" data-fst="aprovado" aria-pressed="${d.status === 'aprovado'}">Aprovar</button>
          <button type="button" class="btn aj" data-fst="ajustar" aria-pressed="${d.status === 'ajustar'}">Ajustar</button>
          <button type="button" class="btn bad" data-fst="rejeitado" aria-pressed="${d.status === 'rejeitado'}">Rejeitar</button>
          <textarea data-fnota maxlength="4000" placeholder="Resposta / o que ajustar">${esc(d.nota || '')}</textarea></div></div></article>`; }).join('');
  }
  async function carregarMidias() {
    for (const img of document.querySelectorAll('img[data-arquivo]')) {
      try { const r = await gh(repo('contents/' + img.dataset.arquivo), { accept: 'application/vnd.github.raw+json' });
        if (r.ok) img.src = URL.createObjectURL(await r.blob()); } catch { /* sem miniatura */ }
    }
  }
  // ---------------- recados ----------------
  // Recado: { id, de, texto, em, lido, importancia: alta|media|baixa, tipo, prazo: AAAA-MM-DD, resposta_a, resolvido, resolvido_em, resolvido_por }
  // A urgência não é gravada: sai do prazo, para não envelhecer.
  const IMP = { alta: 'Importante', media: 'Normal', baixa: 'Pode esperar' };
  const TIPO = { decisao: 'Decisão', tarefa: 'Tarefa', duvida: 'Dúvida', aviso: 'Aviso' };
  const URG = { urgente: 'Urgente', semana: 'Esta semana', depois: 'Mais adiante', sem: 'Sem prazo' };
  const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
  const idRec = m => m.id || (m.em + '|' + String(m.texto).slice(0, 40)); // recados antigos não têm id
  const impRec = m => IMP[m.importancia] ? m.importancia : 'media';
  const novoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  function diasPrazo(m) {
    if (!RE_DATA.test(m.prazo || '')) return null;
    const [a, me, d] = m.prazo.split('-').map(Number), h = new Date();
    return Math.round((Date.UTC(a, me - 1, d) - Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())) / 864e5);
  }
  const urgencia = m => { const d = diasPrazo(m); return d === null ? 'sem' : d <= 2 ? 'urgente' : d <= 7 ? 'semana' : 'depois'; };
  function textoPrazo(m) {
    const d = diasPrazo(m); if (d === null) return '';
    const dt = m.prazo.split('-').reverse().slice(0, 2).join('/');
    return d < 0 ? `Atrasado (${dt})` : d === 0 ? 'Vence hoje' : d === 1 ? 'Vence amanhã' : `Prazo ${dt} (${d} dias)`;
  }
  function todasConversas() {
    return S.frentesRec.flatMap(f => {
      const l = S.recados[f.id] || [], raizes = new Map();
      l.forEach(m => { if (!m.resposta_a || !l.some(x => idRec(x) === m.resposta_a)) raizes.set(idRec(m), { fid: f.id, frente: f.nome, id: idRec(m), raiz: m, resp: [] }); });
      l.forEach(m => { const c = m.resposta_a && raizes.get(m.resposta_a); if (c && c.raiz !== m) c.resp.push(m); });
      return [...raizes.values()];
    });
  }
  const msgs = c => [c.raiz, ...c.resp];
  const naoLida = c => msgs(c).some(m => m.de === 'gerente' && !m.lido);
  const comGerente = c => !c.raiz.resolvido && msgs(c).at(-1).de === 'usuario';
  const chave = c => c.fid + '/' + c.id;
  const PESO_I = ['alta', 'media', 'baixa'];
  function ordemRec(a, b) {
    const u = c => { const x = urgencia(c.raiz); return x === 'urgente' ? 0 : x === 'semana' ? 1 : 2; };
    return u(a) - u(b) || PESO_I.indexOf(impRec(a.raiz)) - PESO_I.indexOf(impRec(b.raiz))
      || (diasPrazo(a.raiz) ?? 9999) - (diasPrazo(b.raiz) ?? 9999) || String(b.raiz.em).localeCompare(String(a.raiz.em));
  }
  const ABAS_REC = { abertos: ['Em aberto', c => !c.raiz.resolvido], naolidos: ['Não lidos', naoLida],
    gerente: ['Esperando o gerente', comGerente], resolvidos: ['Resolvidos', c => !!c.raiz.resolvido], todos: ['Todos', () => true] };
  function filtradas() {
    const R = S.rec, b = R.busca.toLowerCase();
    return todasConversas().filter(c => (!R.frente || c.fid === R.frente) && (!R.imp || impRec(c.raiz) === R.imp) && (!R.urg || urgencia(c.raiz) === R.urg)
      && (!R.tipo || (c.raiz.tipo || 'aviso') === R.tipo) && (!b || msgs(c).some(m => String(m.texto).toLowerCase().includes(b))));
  }
  const opcoes = (o, sel, vazio) => (vazio ? `<option value="">${vazio}</option>` : '') + Object.entries(o).map(([v, n]) => `<option value="${esc(v)}" ${sel === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
  function telaRecados() {
    const R = S.rec, base = filtradas(), fr = Object.fromEntries(S.frentesRec.map(f => [f.id, f.nome])), n = R.rasc.novo || {};
    return `<nav class="subabas">${Object.entries(ABAS_REC).map(([id, [nome, f]]) => { const q = base.filter(f).length;
        return `<button type="button" class="subaba" data-rec-aba="${id}" aria-selected="${R.aba === id}">${nome}${q ? ` (${q})` : ''}</button>`; }).join('')}</nav>
      <div class="barra filtros">
        <select data-rec-f="frente" aria-label="Frente">${opcoes(fr, R.frente, 'Todas as frentes')}</select>
        <select data-rec-f="urg" aria-label="Urgência">${opcoes(URG, R.urg, 'Qualquer urgência')}</select>
        <select data-rec-f="imp" aria-label="Importância">${opcoes(IMP, R.imp, 'Qualquer importância')}</select>
        <select data-rec-f="tipo" aria-label="Tipo">${opcoes(TIPO, R.tipo, 'Todos os tipos')}</select>
        <input type="text" data-rec-f="busca" placeholder="Buscar nos recados" aria-label="Buscar nos recados" value="${esc(R.busca)}">
        ${R.frente || R.urg || R.imp || R.tipo || R.busca ? '<button type="button" class="btn" data-rec-limpar>Limpar filtros</button>' : ''}
        <span class="esp"></span>
        <button type="button" class="btn" data-rec-lidos>Marcar estes como lidos</button>
        <button type="button" class="btn primario" data-rec-novo>${R.novo ? 'Fechar' : 'Novo recado'}</button></div>
      ${R.novo ? `<div class="card"><div class="card-h"><h3>Novo recado para o gerente</h3></div><div class="card-b" data-rasc="novo">
        <div class="linha"><label>Frente <select data-r="frente">${opcoes(fr, n.frente || R.frente, 'Escolha')}</select></label>
        <label>Importância <select data-r="importancia">${opcoes(IMP, n.importancia || 'media')}</select></label>
        <label>Tipo <select data-r="tipo">${opcoes(TIPO, n.tipo || 'tarefa')}</select></label>
        <label>Prazo (opcional) <input type="date" data-r="prazo" value="${esc(n.prazo || '')}"></label></div>
        <textarea data-r="texto" maxlength="4000" rows="3" placeholder="O mensageiro leva na próxima passada">${esc(n.texto || '')}</textarea>
        <div><button type="button" class="btn primario" data-rec-enviar>Enviar</button></div></div></div>` : ''}
      ${listaRecados()}`;
  }
  function listaRecados() {
    const f = ABAS_REC[S.rec.aba][1];
    // o recado que está aberto na tela não some ao ser lido; só sai ao trocar de aba ou filtro
    const l = filtradas().filter(c => f(c) || (S.rec.aba === 'naolidos' && S.rec.abertos.has(chave(c)))).sort(S.rec.aba === 'resolvidos'
      ? (a, b) => String(b.raiz.resolvido_em || b.raiz.em).localeCompare(String(a.raiz.resolvido_em || a.raiz.em)) : ordemRec);
    return l.length ? l.map(cartaoRecado).join('') : '<div class="vazio">Nenhum recado aqui.</div>';
  }
  function cartaoRecado(c) {
    const m = c.raiz, k = chave(c), ab = S.rec.abertos.has(k), nl = naoLida(c), u = urgencia(m), i = impRec(m), r = S.rec.rasc[k] || {};
    const estado = m.resolvido ? '<span class="chip aprovado">Resolvido</span>' : comGerente(c) ? `<span class="chip">${msgs(c).at(-1).lido ? 'Entregue ao gerente' : 'Aguardando o mensageiro'}</span>` : '';
    return `<article class="card rec u-${u} ${nl ? 'naolido' : ''} ${m.resolvido ? 'feito' : ''}" data-rec="${esc(c.id)}" data-fid="${esc(c.fid)}">
      <button type="button" class="rec-h" data-rec-abrir aria-expanded="${ab}">
        <span class="rec-chips">${nl ? '<span class="ponto" role="img" aria-label="Não lido"></span>' : ''}<span class="chip">${esc(c.frente)}</span>
        ${i !== 'media' ? `<span class="chip imp-${i}">${IMP[i]}</span>` : ''}${m.prazo && !m.resolvido && textoPrazo(m) ? `<span class="chip urg-${u}">${esc(textoPrazo(m))}</span>` : ''}
        <span class="chip">${esc(TIPO[m.tipo] || TIPO.aviso)}</span>${estado}${c.resp.length ? `<span class="chip">${c.resp.length} resposta${c.resp.length > 1 ? 's' : ''}</span>` : ''}
        <span class="fraco">${m.de === 'usuario' ? 'Você' : 'Gerente'} · ${esc(new Date(m.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}</span></span>
        <span class="rec-txt ${ab ? '' : 'curto'}">${esc(m.texto)}</span></button>
      ${ab ? `<div class="card-b">
        ${c.resp.map(x => `<div class="${x.de === 'usuario' ? 'minha' : 'obs'}"><strong>${x.de === 'usuario' ? 'Você' : 'Gerente'}</strong> <span class="fraco">${esc(new Date(x.em).toLocaleString('pt-BR'))}</span><div class="rec-txt">${esc(x.texto)}</div></div>`).join('')}
        <div data-rasc="${esc(k)}"><textarea data-r="texto" maxlength="4000" rows="2" placeholder="Responder ao gerente">${esc(r.texto || '')}</textarea></div>
        <div class="linha"><button type="button" class="btn primario" data-rec-responder>Responder</button>
          <button type="button" class="btn ok" data-rec-resolver>${m.resolvido ? 'Reabrir' : 'Marcar como resolvido'}</button>
          ${msgs(c).some(x => x.de === 'gerente') ? '<button type="button" class="btn" data-rec-naolido>Marcar como não lido</button>' : ''}<span class="esp"></span>
          <label>Importância <select data-rec-campo="importancia">${opcoes(IMP, i)}</select></label>
          <label>Prazo <input type="date" data-rec-campo="prazo" value="${esc(RE_DATA.test(m.prazo || '') ? m.prazo : '')}"></label></div></div>` : ''}</article>`;
  }
  function mudarRec(fid, m, campos) {
    Object.assign(m, campos); const p = S.mudouR[fid], k = idRec(m); p[k] = { ...p[k], ...campos }; marcarMudanca('r', null);
  }
  const lerConversa = (c, lido) => msgs(c).forEach(m => { if (m.de === 'gerente' && !!m.lido !== lido) mudarRec(c.fid, m, { lido }); });
  async function gravarRecados(fid, mexer, msg) {
    const cam = 'frentes/' + fid + '/recados.json';
    for (let i = 0; i < 4; i++) {
      const { dado, sha } = await lerJsonSha(cam); const lista = Array.isArray(dado) ? dado : [];
      mexer(lista);
      const r = await gh(repo('contents/' + cam), { method: 'PUT', body: JSON.stringify({ message: `${msg} (${login || 'usuário'})`,
        content: b64enc(JSON.stringify(lista, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
      if (r.ok) { lista.forEach(m => Object.assign(m, S.mudouR[fid][idRec(m)] || {})); S.recados[fid] = lista; return true; }
      if (![409, 422].includes(r.status)) return false;
    }
    return false;
  }
  function enviarRecado(fid, campos) {
    const m = { id: novoId(), de: 'usuario', por: login, em: new Date().toISOString(), lido: false, ...campos, texto: campos.texto.slice(0, 4000) };
    return gravarRecados(fid, l => { if (!l.some(x => x.id === m.id)) l.push(m); }, 'Recado para o gerente');
  }
  async function cliqueRecado(t) {
    const R = S.rec, ds = t.dataset;
    if (ds.recFrente) { Object.assign(R, { aba: 'abertos', frente: ds.recFrente, imp: '', urg: '', tipo: '', busca: '', novo: !!ds.novo }); if (ds.novo) R.rasc.novo = { ...R.rasc.novo, frente: ds.recFrente }; S.aba = 'recados'; render(); return true; }
    if (ds.recAba) { R.aba = ds.recAba; R.abertos.clear(); render(); return true; }
    if ('recLimpar' in ds) { Object.assign(R, { frente: '', imp: '', urg: '', tipo: '', busca: '' }); render(); return true; }
    if ('recNovo' in ds) { R.novo = !R.novo; render(); return true; }
    if ('recLidos' in ds) { filtradas().filter(ABAS_REC[R.aba][1]).forEach(c => lerConversa(c, true)); render(); return true; }
    if ('recEnviar' in ds) {
      const n = R.rasc.novo || {}, fid = n.frente || R.frente, texto = (n.texto || '').trim();
      if (!fid || !texto) { $('#salvo').textContent = fid ? 'Escreva o recado' : 'Escolha a frente'; return true; }
      t.disabled = true; let ok = false;
      try { ok = await enviarRecado(fid, { texto, importancia: n.importancia || 'media', tipo: n.tipo || 'tarefa', ...(RE_DATA.test(n.prazo || '') ? { prazo: n.prazo } : {}) }); } catch { /* aviso abaixo */ }
      $('#salvo').textContent = ok ? 'Recado enviado' : 'Recado não foi enviado; o texto continua aqui';
      if (ok) { delete R.rasc.novo; R.novo = false; } render(); return true;
    }
    const el = t.closest('[data-rec]'); if (!el) return false;
    const c = todasConversas().find(x => x.fid === el.dataset.fid && x.id === el.dataset.rec); if (!c) return false;
    const k = chave(c);
    if ('recAbrir' in ds) { if (R.abertos.has(k)) R.abertos.delete(k); else { R.abertos.add(k); lerConversa(c, true); } render(); return true; }
    if ('recNaolido' in ds) { lerConversa(c, false); R.abertos.delete(k); render(); return true; }
    if ('recResolver' in ds) { const v = !c.raiz.resolvido; lerConversa(c, true);
      mudarRec(c.fid, c.raiz, { resolvido: v, resolvido_por: login || 'usuario', resolvido_em: new Date().toISOString(), resolvido_entregue: false }); R.abertos.delete(k); render(); return true; }
    if ('recResponder' in ds) {
      const texto = ((R.rasc[k] || {}).texto || '').trim(); if (!texto) return true;
      t.disabled = true; let ok = false;
      try { ok = await enviarRecado(c.fid, { texto, resposta_a: c.id, importancia: impRec(c.raiz) }); } catch { /* aviso abaixo */ }
      $('#salvo').textContent = ok ? 'Resposta enviada' : 'Resposta não foi enviada; o texto continua aqui';
      if (ok) delete R.rasc[k]; render(); return true;
    }
    return false;
  }

  async function carregarHistorico() {
    try {
      if (!S.histArq.length) {
        const pastas = ['historico', ...S.frentes.map(f => 'frentes/' + f.id + '/historico')];
        const listas = await Promise.all(pastas.map(async p => { const r = await gh(repo('contents/' + p)); return r.ok ? (await r.json()).filter(f => f.name.endsWith('.jsonl')).map(f => f.path) : []; }));
        S.histArq = listas.flat().sort((a, b) => b.split('/').pop().localeCompare(a.split('/').pop()) || a.localeCompare(b));
        S.histSel = S.histArq[0] || '';
      }
      const txt = S.histSel ? await lerTexto(S.histSel) : '';
      S.hist = (txt || '').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
    } catch (e) { S.hist = []; }
    if (S.aba !== 'historico') return;
    const b = S.busca.toLowerCase();
    const linhas = S.hist.filter(h => !b || JSON.stringify(h).toLowerCase().includes(b));
    $('#conteudo').innerHTML = `<div class="barra"><select id="hist-arq">${S.histArq.map(f => `<option ${f === S.histSel ? 'selected' : ''} value="${esc(f)}">${esc((f.startsWith('frentes/') ? (S.frentes.find(x => f.startsWith('frentes/' + x.id + '/')) || {}).nome : 'Produtos') + ' · ' + f.split('/').pop().replace('.jsonl', ''))}</option>`).join('')}</select>
      <input type="text" id="hist-busca" placeholder="Filtrar (produto, status, pessoa…)" value="${esc(S.busca)}"></div>
      ${linhas.length ? `<table class="lista-hist"><thead><tr><th>Quando</th><th>Quem</th><th>Área</th><th>Item</th><th>Decisão</th><th>O que foi feito</th></tr></thead><tbody>
      ${linhas.map(h => `<tr><td>${esc(new Date(h.quando).toLocaleString('pt-BR'))}</td><td>${esc(h.por)}</td><td>${esc(h.modulo)}</td>
        <td>${esc(h.titulo || h.identificador || h.pid || h.id)}${h.resposta ? `<div>${esc(h.resposta)}</div>` : ''}${h.nota ? `<div class="fraco">${esc(h.nota)}</div>` : ''}</td><td>${esc(h.status)}</td>
        <td>${(h.operacoes || []).map(esc).join('<br>')}${h.erro ? `<div class="erro">${esc(h.erro)}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="vazio">Nada registrado ainda.</div>'}`;
  }

  // ---------------- eventos ----------------
  document.addEventListener('click', async e => {
    const t = e.target.closest('button, [data-zoom]'); if (!t) return;
    if (t.dataset.sub) { S.sub = t.dataset.sub; render(); return; }
    if (t.matches('.aba')) { S.aba = t.dataset.aba; if (S.aba === 'historico') { S.histArq = []; } render(); return; }
    if (t.dataset.ir) { S.aba = t.dataset.ir; if (t.dataset.irSub) S.sub = t.dataset.irSub; render(); window.scrollTo(0, 0); return; }
    if (await cliqueRecado(t)) return;
    const fc = t.closest('[data-item]');
    if (fc && t.dataset.fst) {
      const fid = fc.dataset.frente, id = fc.dataset.item, d = { ...(S.decF[fid][id] || { nota: '' }) };
      d.status = d.status === t.dataset.fst ? null : t.dataset.fst; d.por = login; d.em = new Date().toISOString();
      if (!d.status && !d.nota) delete S.decF[fid][id]; else S.decF[fid][id] = d;
      S.mudouF[fid].add(id); marcarMudanca('f', null); render(); return;
    }
    if (t.id === 'btn-sair') { sair(''); return; }
    if (t.id === 'btn-aplicar') { aplicar(); return; }
    if (t.matches('[data-fechar]')) { $('#zoom').close(); return; }
    if (t.dataset.zoom !== undefined && !t.matches('button')) {
      if (!t.dataset.zoom) return; const z = $('#zoom'); $('img', z).src = t.dataset.zoom; $('p', z).textContent = t.dataset.legenda || ''; z.showModal(); return; }
    const card = t.closest('[data-pid]');
    if (card && (t.dataset.st || t.dataset.img)) {
      const pid = card.dataset.pid; const d = S.dados.dec[pid] ? { ...S.dados.dec[pid], imgs: { ...(S.dados.dec[pid].imgs || {}) } } : { status: null, nota: '', imgs: {} };
      if (t.dataset.st) d.status = d.status === t.dataset.st ? null : t.dataset.st;
      else {
        const m = t.dataset.media, a = t.dataset.img;
        if (a === 'capa') Object.keys(d.imgs).forEach(k => { if (d.imgs[k] === 'capa') delete d.imgs[k]; });
        if (d.imgs[m] === a) delete d.imgs[m]; else d.imgs[m] = a;
      }
      d.por = login; d.em = new Date().toISOString();
      if (!d.status && !Object.keys(d.imgs).length && !d.nota) delete S.dados.dec[pid]; else S.dados.dec[pid] = d;
      marcarMudanca('dec', pid); render(); return;
    }
    if (t.dataset.massa) {
      // todos do lote, menos os marcados como Ajustar ou Rejeitar; mantém fotos e notas já marcadas
      const alvo = (S.atual.produtos || []).filter(p => { const d = S.dados.dec[p.pid]; return !d || !['ajustar', 'rejeitado', 'aprovado'].includes(d.status); });
      const fora = (S.atual.produtos || []).filter(p => ['ajustar', 'rejeitado'].includes((S.dados.dec[p.pid] || {}).status)).length;
      if (!alvo.length) { aviso('Todos os produtos já estão marcados.', ''); return; }
      if (!confirm(`Aprovar ${alvo.length} produtos?${fora ? ` (${fora} marcados como Ajustar ou Rejeitar ficam como estão)` : ''}`)) return;
      alvo.forEach(p => { const d = S.dados.dec[p.pid] || { nota: '', imgs: {} };
        S.dados.dec[p.pid] = { ...d, status: 'aprovado', por: login, em: new Date().toISOString() }; marcarMudanca('dec', p.pid); });
      render(); return;
    }
    if (t.dataset.massaAgr) {
      const alvo = (S.atual.agrupamentos || []).filter(g => !S.dados.agr[g.id]);
      if (!alvo.length) { aviso('Todos os agrupamentos já estão marcados.', ''); return; }
      if (!confirm(`Marcar ${alvo.length} agrupamentos para criar? (os marcados como Ignorar ficam como estão)`)) return;
      alvo.forEach(g => { S.dados.agr[g.id] = { status: 'criar', origem_pid: g.origem_pid, por: login, em: new Date().toISOString() }; marcarMudanca('agr', g.id); });
      render(); return;
    }
    const ag = t.closest('[data-agr]');
    if (ag && t.dataset.ag) {
      const id = ag.dataset.agr, atual = S.dados.agr[id];
      if (atual && atual.status === t.dataset.ag) delete S.dados.agr[id];
      else S.dados.agr[id] = { status: t.dataset.ag, origem_pid: ag.dataset.origem, por: login, em: new Date().toISOString() };
      marcarMudanca('agr', id); render(); return;
    }
    const av = t.closest('[data-aval]');
    if (av && t.dataset.av) {
      const pid = av.dataset.aval, p = S.atual.produtos.find(x => x.pid === pid), d = avalDe(p);
      d.status = d.status === t.dataset.av ? null : t.dataset.av; d.por = login; d.em = new Date().toISOString();
      S.dados.ava[pid] = d; marcarMudanca('ava', pid); render(); return;
    }
    if (t.dataset.baixar) {
      const txt = await lerTexto(t.dataset.baixar); if (txt == null) return;
      const url = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = t.dataset.baixar.split('/').pop(); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.r) { const k = t.closest('[data-rasc]').dataset.rasc; S.rec.rasc[k] = { ...S.rec.rasc[k], [t.dataset.r]: t.value }; return; }
    if (t.dataset.recF === 'busca') { S.rec.busca = t.value; const pos = t.selectionStart; render(); const n = $('[data-rec-f=busca]'); n.focus(); n.setSelectionRange(pos, pos); return; }
    if (t.matches('[data-nota]')) {
      const pid = t.closest('[data-pid]').dataset.pid;
      const d = { status: null, imgs: {}, ...(S.dados.dec[pid] || {}) }; d.nota = t.value; d.por = login; d.em = new Date().toISOString();
      S.dados.dec[pid] = d; marcarMudanca('dec', pid);
    } else if (t.matches('[data-af]')) {
      const pid = t.closest('[data-aval]').dataset.aval, p = S.atual.produtos.find(x => x.pid === pid);
      const d = avalDe(p); const it = d.itens.map(x => ({ ...x })); const i = +t.dataset.i, f = t.dataset.af;
      it[i][f] = f === 'excluir' ? t.checked : (f === 'nota' ? +t.value : t.value);
      d.itens = it; S.dados.ava[pid] = d; marcarMudanca('ava', pid);
      if (f === 'excluir') render();
    } else if (t.matches('[data-fnota]')) {
      const fc = t.closest('[data-item]'), fid = fc.dataset.frente, id = fc.dataset.item;
      const d = { status: null, ...(S.decF[fid][id] || {}) }; d.nota = t.value; d.por = login; d.em = new Date().toISOString();
      S.decF[fid][id] = d; S.mudouF[fid].add(id); marcarMudanca('f', null);
    } else if (t.id === 'hist-busca') { S.busca = t.value; clearTimeout(t._t); t._t = setTimeout(carregarHistorico, 300); }
  });
  document.addEventListener('change', e => {
    const tr = e.target;
    if (tr.dataset.recF) { S.rec[tr.dataset.recF] = tr.value; S.rec.abertos.clear(); render(); return; }
    if (tr.dataset.recCampo) {
      const el = tr.closest('[data-rec]'), c = todasConversas().find(x => x.fid === el.dataset.fid && x.id === el.dataset.rec);
      if (c) mudarRec(c.fid, c.raiz, { [tr.dataset.recCampo]: tr.value }); render(); return;
    }
    if (e.target.id === 'filtro') { S.filtro = e.target.value; render(); }
    if (e.target.id === 'hist-arq') { S.histSel = e.target.value; carregarHistorico(); }
  });
  window.addEventListener('beforeunload', e => { if (['dec', 'agr', 'ava'].some(k => S.mudou[k].size) || Object.values(S.mudouF).some(x => x.size) || Object.values(S.mudouR).some(x => Object.keys(x).length)) { e.preventDefault(); } });

  $('#form-login').addEventListener('submit', e => { e.preventDefault(); entrar($('#token').value, $('#lembrar').checked); });
  const t = guardado();
  if (t) entrar(t, !!localStorage.getItem('rv_token')); else sair('');
})();
