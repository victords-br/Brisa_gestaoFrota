// ============================================
// MANUTENÇÃO PREVENTIVA POR QUILOMETRAGEM
// ============================================
(async function () {
  let tentativas = 0;
  while (!window.db && tentativas < 50) {
    await new Promise(r => setTimeout(r, 100)); tentativas++;
  }
  if (!window.db) return;

  const { data: { session } } = await window.db.auth.getSession();
  if (!session) { window.location.replace('login.html'); return; }

  const { data: perfil } = await window.db
    .from('profiles').select('role').eq('id', session.user.id).single();
  if (!['admin', 'manutencao'].includes(perfil?.role)) {
    window.location.replace(perfil?.role === 'porteiro' ? 'portaria.html' : 'index.html');
    return;
  }

  const escapeHTML = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const num = (v, c = 0) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
  const dataBR = (iso) => { if (!iso) return '—'; const [a, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
  const badge = (s) => {
    const map = { 'Vencido': 'bg-danger', 'Próximo': 'bg-warning text-dark', 'Em dia': 'bg-success', 'Sem dados': 'bg-secondary' };
    return `<span class="badge ${map[s] || 'bg-secondary'}">${escapeHTML(s || '—')}</span>`;
  };
  const msg = (t, tipo) => {
    const el = document.getElementById('msg-preventiva');
    el.textContent = t; el.className = `form-feedback ${tipo ? 'is-' + tipo : ''}`;
  };

  let revisoesCache = [];
  let componentesCache = [];
  let osCache = [];
  let veiculosCache = [];

  async function carregar() {
    const os = await window.db.from('vw_os_preventiva').select('*').order('data_abertura', { ascending: false });
    osCache = os.data || [];

    const vei = await window.db.from('veiculos').select('placa').order('placa');
    veiculosCache = vei.data || [];
    popularFiltroVeiculo();

    const [vencRev, proxRev, vencComp, proxComp, semRev] = await Promise.all([
      window.db.from('vw_manutencao_status').select('*', { count: 'exact', head: true }).eq('status', 'Vencido'),
      window.db.from('vw_manutencao_status').select('*', { count: 'exact', head: true }).eq('status', 'Próximo'),
      window.db.from('vw_componentes_status').select('*', { count: 'exact', head: true }).eq('status', 'Vencido'),
      window.db.from('vw_componentes_status').select('*', { count: 'exact', head: true }).eq('status', 'Próximo'),
      window.db.from('vw_manutencao_status').select('*', { count: 'exact', head: true }).eq('status', 'Sem dados')
    ]);
    document.getElementById('kpi-rev-venc').textContent = num(vencRev.count || 0);
    document.getElementById('kpi-rev-prox').textContent = num(proxRev.count || 0);
    document.getElementById('kpi-comp-venc').textContent = num(vencComp.count || 0);
    document.getElementById('kpi-comp-prox').textContent = num(proxComp.count || 0);
    document.getElementById('kpi-sem-dados').textContent = num(semRev.count || 0);

    const _filtro = document.getElementById('filtro-veiculo')?.value || '';
    const _sit = document.getElementById('filtro-situacao')?.value || '';
    if (_filtro || _sit) {
      const montar = (tabela) => {
        let q = window.db.from(tabela).select('*');
        if (_filtro) q = q.eq('placa', _filtro);
        if (_sit === 'Pendentes') q = q.in('status', ['Vencido', 'Próximo']);
        else if (_sit) q = q.eq('status', _sit);
        return q.order('placa').limit(1000);
      };
      const [rev, comp] = await Promise.all([
        montar('vw_manutencao_status'),
        montar('vw_componentes_status')
      ]);
      revisoesCache = rev.data || [];
      componentesCache = comp.data || [];
    } else {
      revisoesCache = [];
      componentesCache = [];
    }
    const revLista = revisoesCache;
    const compLista = componentesCache;

    document.getElementById('tabela-revisoes').innerHTML = revLista.length
      ? revLista.map(r => `<tr>
          <td><strong>${escapeHTML(r.placa)}</strong> <small class="text-muted">${escapeHTML(r.modelo)}</small></td>
          <td><small>${escapeHTML(String(r.codigo).padStart(3, '0'))} · ${escapeHTML(r.descricao)}</small></td>
          <td class="text-end">${num(r.intervalo_km)}</td>
          <td class="text-end">${num(r.km_atual)}</td>
          <td class="text-end">${r.ultima_km == null ? '—' : num(r.ultima_km)}</td>
          <td class="text-end">${dataBR(r.ultima_data)}</td>
          <td class="text-end">${r.proxima_km == null ? '—' : num(r.proxima_km)}</td>
          <td class="text-end ${r.excesso_km != null && Number(r.excesso_km) >= 0 ? 'text-danger fw-bold' : ''}">${r.excesso_km == null ? '—' : num(r.excesso_km)}</td>
          <td>${badge(r.status)}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary btn-editar-rev" data-v="${r.veiculo_id}" data-c="${r.codigo}" title="Lançar / ajustar"><i class="bi bi-pencil"></i></button>
            <button class="btn btn-sm btn-outline-success btn-executar-rev" data-v="${r.veiculo_id}" data-c="${r.codigo}" title="Registrar execução"><i class="bi bi-check2"></i></button>
          </td>
        </tr>`).join('')
      : `<tr><td colspan="10" class="text-center text-muted py-4">${(_filtro || _sit) ? 'Nenhuma revisão encontrada para este filtro.' : 'Escolha um veículo ou uma situação para ver as revisões.'}</td></tr>`;

    document.getElementById('tabela-componentes').innerHTML = compLista.length
      ? compLista.map(c => `<tr>
          <td><strong>${escapeHTML(c.placa)}</strong> <small class="text-muted">${escapeHTML(c.modelo)}</small></td>
          <td><small>${escapeHTML(c.codigo || '')} · ${escapeHTML(c.descricao)}</small></td>
          <td>${escapeHTML(c.posicao || '—')}</td>
          <td>${escapeHTML(c.marca || '—')}</td>
          <td class="text-end">${num(c.km_atual)}<br><small class="text-muted">${c.km_data ? dataBR(c.km_data) : 'sem abastec.'}</small></td>
          <td class="text-end">${num(c.km_colocacao)}</td>
          <td class="text-end">${num(c.vida_util_km)}</td>
          <td class="text-end">${num(c.km_rodado)}</td>
          <td class="text-end ${Number(c.diferenca_km) < 0 ? 'text-danger fw-bold' : ''}">${num(c.diferenca_km)}</td>
          <td>${badge(c.status)}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary btn-editar-comp" data-id="${c.id}" title="Editar"><i class="bi bi-pencil"></i></button>
          </td>
        </tr>`).join('')
      : `<tr><td colspan="11" class="text-center text-muted py-4">${(_filtro || _sit) ? 'Nenhum componente encontrado para este filtro.' : 'Escolha um veículo ou uma situação para ver os componentes.'}</td></tr>`;

    document.getElementById('tabela-os').innerHTML = osCache.length
      ? osCache.map(o => `<tr>
          <td><strong>${escapeHTML(o.placa)}</strong> <small class="text-muted">${escapeHTML(o.modelo)}</small></td>
          <td><small>${escapeHTML(String(o.plano_codigo).padStart(3,'0'))} · ${escapeHTML(o.plano)}</small></td>
          <td class="text-end">${num(o.marco_km)}</td>
          <td class="text-end">${num(o.sequencia)}</td>
          <td class="text-end">${num(o.ok_itens)} / ${num(o.total_itens)}</td>
          <td>${o.status === 'Aberta' ? '<span class="badge bg-warning text-dark">Aberta</span>' : '<span class="badge bg-success">' + escapeHTML(o.status) + '</span>'}</td>
          <td class="text-end"><button class="btn btn-sm btn-outline-primary btn-abrir-os" data-id="${o.id}"><i class="bi bi-clipboard-check"></i></button></td>
        </tr>`).join('')
      : `<tr><td colspan="7" class="text-center text-muted py-4">Nenhuma OS gerada. Use "Gerar OS".</td></tr>`;

    document.querySelectorAll('.btn-editar-rev').forEach(b => b.addEventListener('click', () => abrirEdicaoRevisao(Number(b.dataset.v), Number(b.dataset.c))));
    document.querySelectorAll('.btn-editar-comp').forEach(b => b.addEventListener('click', () => abrirEdicaoComponente(Number(b.dataset.id))));
    document.querySelectorAll('.btn-executar-rev').forEach(b => b.addEventListener('click', () => registrarExecucao(Number(b.dataset.v), Number(b.dataset.c))));
    document.querySelectorAll('.btn-abrir-os').forEach(b => b.addEventListener('click', () => abrirOS(Number(b.dataset.id))));
  }

  // ---------- Filtro por veículo ----------
  function popularFiltroVeiculo() {
    const sel = document.getElementById('filtro-veiculo');
    if (!sel) return;
    const atual = sel.value;
    const placas = [...new Set(veiculosCache.map(v => v.placa))].sort();
    sel.innerHTML = '<option value="">— Selecione o veículo —</option>' +
      placas.map(p => `<option value="${escapeHTML(p)}">${escapeHTML(p)}</option>`).join('');
    if (atual && placas.includes(atual)) sel.value = atual;
  }
  document.getElementById('filtro-veiculo').addEventListener('change', (e) => {
    if (e.target.value) document.getElementById('filtro-situacao').value = '';
    carregar();
  });
  document.getElementById('filtro-situacao').addEventListener('change', (e) => {
    if (e.target.value) document.getElementById('filtro-veiculo').value = '';
    carregar();
  });

  const irParaAlertas = (sit, tab) => {
    document.getElementById('filtro-situacao').value = sit;
    const btn = document.querySelector(`[data-bs-target="#${tab}"]`);
    if (btn) new bootstrap.Tab(btn).show();
    carregar();
  };
  document.getElementById('kpi-rev-venc').closest('.warehouse-kpi')?.addEventListener('click', () => irParaAlertas('Vencido', 'aba-revisoes'));
  document.getElementById('kpi-rev-prox').closest('.warehouse-kpi')?.addEventListener('click', () => irParaAlertas('Próximo', 'aba-revisoes'));
  document.getElementById('kpi-comp-venc').closest('.warehouse-kpi')?.addEventListener('click', () => irParaAlertas('Vencido', 'aba-componentes'));
  document.getElementById('kpi-comp-prox').closest('.warehouse-kpi')?.addEventListener('click', () => irParaAlertas('Próximo', 'aba-componentes'));
  document.getElementById('kpi-sem-dados').closest('.warehouse-kpi')?.addEventListener('click', () => irParaAlertas('Sem dados', 'aba-revisoes'));

  // ---------- Edição de revisão ----------
  function abrirEdicaoRevisao(v, c) {
    const rev = revisoesCache.find(r => Number(r.veiculo_id) === v && Number(r.codigo) === c);
    if (!rev) return;
    document.getElementById('modal-editar-titulo').textContent = `${rev.placa} · ${rev.descricao}`;
    document.getElementById('modal-editar-corpo').innerHTML = `
      <div class="mb-2"><label class="form-label">Última data</label>
        <input type="date" class="form-control" id="edit-data" value="${rev.ultima_data || ''}"></div>
      <div class="mb-2"><label class="form-label">Última km</label>
        <input type="number" class="form-control" id="edit-km" value="${rev.ultima_km || ''}"></div>
      <p class="small text-muted mb-0">Km atual do veículo (do abastecimento): <strong>${num(rev.km_atual)}</strong></p>`;
    document.getElementById('btn-salvar-edicao').onclick = () => salvarEdicaoRevisao(v, c);
    new bootstrap.Modal(document.getElementById('modal-editar')).show();
  }

  async function salvarEdicaoRevisao(v, c) {
    const rev = revisoesCache.find(r => Number(r.veiculo_id) === v && Number(r.codigo) === c);
    if (!rev) return;
    const data = document.getElementById('edit-data').value;
    const km = document.getElementById('edit-km').value;
    const { error } = await window.db.from('manutencao_veiculo')
      .upsert({
        veiculo_id: rev.veiculo_id, plano_id: rev.plano_id,
        ultima_data: data || null, ultima_km: km ? Number(km) : null,
        updated_at: new Date().toISOString()
      }, { onConflict: 'veiculo_id,plano_id' });
    if (error) { msg('Erro ao salvar: ' + error.message, 'erro'); return; }
    await window.db.from('manutencoes_realizadas').insert({
      veiculo_id: rev.veiculo_id, plano_id: rev.plano_id, data: data || new Date().toISOString().slice(0, 10),
      km: km ? Number(km) : 0, observacao: 'Ajuste manual'
    });
    bootstrap.Modal.getInstance(document.getElementById('modal-editar')).hide();
    msg('Revisão atualizada.', 'sucesso');
    carregar();
  }

  async function registrarExecucao(v, c) {
    const rev = revisoesCache.find(r => Number(r.veiculo_id) === v && Number(r.codigo) === c);
    if (!rev) return;
    const hoje = new Date().toISOString().slice(0, 10);
    const kmAtual = Number(rev.km_atual || 0);
    if (!confirm(`Registrar execução de "${rev.descricao}" no veículo ${rev.placa} hoje (${dataBR(hoje)}) com km ${num(kmAtual)}?`)) return;
    await window.db.from('manutencao_veiculo')
      .upsert({ veiculo_id: rev.veiculo_id, plano_id: rev.plano_id, ultima_data: hoje, ultima_km: kmAtual, updated_at: new Date().toISOString() }, { onConflict: 'veiculo_id,plano_id' });
    await window.db.from('manutencoes_realizadas').insert({
      veiculo_id: rev.veiculo_id, plano_id: rev.plano_id, data: hoje, km: kmAtual, observacao: 'Execução registrada'
    });
    msg('Execução registrada; próxima revisão recalculada.', 'sucesso');
    carregar();
  }

  // ---------- Edição de componente ----------
  function abrirEdicaoComponente(id) {
    const c = componentesCache.find(x => Number(x.id) === id);
    if (!c) return;
    document.getElementById('modal-editar-titulo').textContent = `${c.placa} · ${c.descricao}`;
    document.getElementById('modal-editar-corpo').innerHTML = `
      <div class="row g-2">
        <div class="col-6"><label class="form-label">Posição</label>
          <input type="text" class="form-control" id="ced-posicao" value="${escapeHTML(c.posicao || '')}"></div>
        <div class="col-6"><label class="form-label">Marca</label>
          <input type="text" class="form-control" id="ced-marca" value="${escapeHTML(c.marca || '')}"></div>
        <div class="col-6"><label class="form-label">Data colocação</label>
          <input type="date" class="form-control" id="ced-data" value="${c.data_colocacao || ''}"></div>
        <div class="col-6"><label class="form-label">Km colocação</label>
          <input type="number" class="form-control" id="ced-km" value="${c.km_colocacao || ''}"></div>
      </div>`;
    document.getElementById('btn-salvar-edicao').onclick = () => salvarEdicaoComponente(id);
    new bootstrap.Modal(document.getElementById('modal-editar')).show();
  }

  async function salvarEdicaoComponente(id) {
    const payload = {
      posicao: document.getElementById('ced-posicao').value || null,
      marca: document.getElementById('ced-marca').value || null,
      data_colocacao: document.getElementById('ced-data').value || null,
      km_colocacao: document.getElementById('ced-km').value ? Number(document.getElementById('ced-km').value) : null,
      updated_at: new Date().toISOString()
    };
    const { error } = await window.db.from('componentes_veiculo').update(payload).eq('id', id);
    if (error) { msg('Erro ao salvar: ' + error.message, 'erro'); return; }
    bootstrap.Modal.getInstance(document.getElementById('modal-editar')).hide();
    msg('Componente atualizado.', 'sucesso');
    carregar();
  }

  // ---------- Novo componente (instalar peça) ----------
  async function abrirNovoComponente() {
    const [{ data: veics }, { data: pecas }] = await Promise.all([
      window.db.from('veiculos').select('id, placa').order('placa'),
      window.db.from('pecas').select('id, codigo, nome').eq('ativo', true).order('nome')
    ]);
    const optV = (veics || []).map(v => `<option value="${v.id}">${escapeHTML(v.placa)}</option>`).join('');
    const optP = (pecas || []).map(p => `<option value="${p.id}" data-cod="${escapeHTML(p.codigo)}">${escapeHTML(p.codigo)} · ${escapeHTML(p.nome)}</option>`).join('');
    document.getElementById('modal-editar-titulo').textContent = 'Instalar componente';
    document.getElementById('modal-editar-corpo').innerHTML = `
      <div class="row g-2">
        <div class="col-6"><label class="form-label">Veículo</label>
          <select class="form-select" id="nc-veiculo"><option value="">— Selecione —</option>${optV}</select></div>
        <div class="col-6"><label class="form-label">Peça do estoque</label>
          <select class="form-select" id="nc-peca"><option value="">— Selecione —</option>${optP}</select></div>
        <div class="col-4"><label class="form-label">Posição</label>
          <input type="text" class="form-control" id="nc-posicao" placeholder="Ex.: 002-PADRAO"></div>
        <div class="col-4"><label class="form-label">Marca</label>
          <input type="text" class="form-control" id="nc-marca"></div>
        <div class="col-4"><label class="form-label">Vida útil (km)</label>
          <input type="number" class="form-control" id="nc-vida" placeholder="Ex.: 30000"></div>
        <div class="col-6"><label class="form-label">Data colocação</label>
          <input type="date" class="form-control" id="nc-data" value="${new Date().toISOString().slice(0,10)}"></div>
        <div class="col-6"><label class="form-label">Km colocação</label>
          <input type="number" class="form-control" id="nc-km"></div>
      </div>
      <p class="small text-muted mb-0 mt-2">A peça precisa existir no almoxarifado. Se informar a vida útil, ela é atualizada no catálogo (pecas_vida_util).</p>`;
    document.getElementById('btn-salvar-edicao').onclick = salvarNovoComponente;
    new bootstrap.Modal(document.getElementById('modal-editar')).show();
  }

  async function salvarNovoComponente() {
    const veiculoId = document.getElementById('nc-veiculo').value;
    const pecaId = document.getElementById('nc-peca').value;
    if (!veiculoId || !pecaId) { msg('Escolha o veículo e a peça.', 'erro'); return; }
    const codigo = document.getElementById('nc-peca').selectedOptions[0]?.dataset.cod;
    const vida = Number(document.getElementById('nc-vida').value);
    if (codigo && !isNaN(vida) && vida > 0) {
      await window.db.from('pecas_vida_util').upsert({ codigo, vida_util_km: vida }, { onConflict: 'codigo' });
    }
    const km = document.getElementById('nc-km').value;
    const payload = {
      veiculo_id: Number(veiculoId), peca_id: Number(pecaId),
      posicao: document.getElementById('nc-posicao').value || null,
      marca: document.getElementById('nc-marca').value || null,
      data_colocacao: document.getElementById('nc-data').value || null,
      km_colocacao: km ? Number(km) : null
    };
    const { error } = await window.db.from('componentes_veiculo').insert(payload);
    if (error) { msg('Erro ao instalar: ' + error.message, 'erro'); return; }
    bootstrap.Modal.getInstance(document.getElementById('modal-editar')).hide();
    msg('Componente instalado.', 'sucesso');
    carregar();
  }
  document.getElementById('btn-novo-componente').addEventListener('click', abrirNovoComponente);

  // ---------- Importar CSV ----------
  document.getElementById('btn-importar-csv').addEventListener('click', () => document.getElementById('input-csv').click());
  document.getElementById('input-csv').addEventListener('change', async (e) => {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    const texto = await arquivo.text();
    const linhas = texto.split(/\r?\n/).filter(l => l.trim());
    if (linhas.length < 2) { msg('CSV vazio ou inválido.', 'erro'); return; }
    const cab = linhas[0].split(';').map(h => h.trim().toLowerCase());
    const idx = (n) => cab.indexOf(n);

    let ok = 0;
    for (let i = 1; i < linhas.length; i++) {
      const col = linhas[i].split(';');
      const placa = col[idx('placa')]?.trim();
      const codigo = col[idx('codigo')]?.trim();
      const data = col[idx('ultima_data')]?.trim().split('/').reverse().join('-');
      const km = Number((col[idx('ultima_km')] || '').replace(',', '.'));

      const veiculo = (await window.db.from('veiculos').select('id').eq('placa', placa).maybeSingle()).data;
      const plano = (await window.db.from('manutencao_planos').select('id').eq('codigo', Number(codigo)).maybeSingle()).data;
      if (!veiculo || !plano) continue;

      const { error } = await window.db.from('manutencao_veiculo').upsert(
        { veiculo_id: veiculo.id, plano_id: plano.id, ultima_data: data || null, ultima_km: isNaN(km) ? null : km },
        { onConflict: 'veiculo_id,plano_id' }
      );
      if (!error) ok++;
    }
    msg(`Importação concluída: ${ok} linha(s).`, 'sucesso');
    e.target.value = '';
    carregar();
  });

  // ---------- Importar componentes CSV ----------
  document.getElementById('btn-importar-comp').addEventListener('click', () => document.getElementById('input-comp').click());
  document.getElementById('input-comp').addEventListener('change', async (e) => {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    const texto = await arquivo.text();
    const linhas = texto.split(/\r?\n/).filter(l => l.trim());
    if (linhas.length < 2) { msg('CSV vazio ou inválido.', 'erro'); return; }
    const cab = linhas[0].split(';').map(h => h.trim().toLowerCase());
    const idx = (n) => cab.indexOf(n);

    let ok = 0;
    for (let i = 1; i < linhas.length; i++) {
      const col = linhas[i].split(';');
      const placa = col[idx('placa')]?.trim();
      const codigo = col[idx('codigo')]?.trim();
      if (!placa || !codigo) continue;

      const veiculo = (await window.db.from('veiculos').select('id').eq('placa', placa).maybeSingle()).data;
      if (!veiculo) continue;
      // A peça vem do almoxarifado (código = SKU)
      const peca = (await window.db.from('pecas').select('id').eq('codigo', codigo).maybeSingle()).data;
      if (!peca) continue;

      const vida = Number((col[idx('vida_util_km')] || '').replace(',', '.'));
      if (!isNaN(vida) && vida > 0) {
        await window.db.from('pecas_vida_util').upsert(
          { codigo, vida_util_km: vida }, { onConflict: 'codigo' }
        );
      }

      const data = col[idx('data_colocacao')]?.trim().split('/').reverse().join('-');
      const km = Number((col[idx('km_colocacao')] || '').replace(',', '.'));

      const { error } = await window.db.from('componentes_veiculo').insert({
        veiculo_id: veiculo.id,
        peca_id: peca.id,
        posicao: col[idx('posicao')]?.trim() || null,
        marca: col[idx('marca')]?.trim() || null,
        data_colocacao: data || null,
        km_colocacao: isNaN(km) ? null : km
      });
      if (!error) ok++;
    }
    msg(`Importação de componentes concluída: ${ok} linha(s).`, 'sucesso');
    e.target.value = '';
    carregar();
  });

  // ---------- OS Preventiva ----------
  document.getElementById('btn-gerar-os').addEventListener('click', async () => {
    const { data: planos } = await window.db.from('manutencao_planos').select('codigo');
    if (!planos?.length) { msg('Nenhum plano cadastrado.', 'erro'); return; }
    let total = 0;
    for (const p of planos) {
      const { data, error } = await window.db.rpc('gerar_os_preventiva', { p_codigo: p.codigo });
      if (!error) total += Number(data || 0);
    }
    msg(`OS geradas: ${total}.`, total ? 'sucesso' : 'erro');
    carregar();
  });

  async function abrirOS(id) {
    const os = osCache.find(o => Number(o.id) === id);
    if (!os) return;
    document.getElementById('modal-os-titulo').textContent = `OS ${String(os.plano_codigo).padStart(3,'0')} · ${os.placa} · marco ${num(os.marco_km)} km`;
    const corpo = document.getElementById('modal-os-corpo');
    corpo.innerHTML = '<div class="text-center text-muted py-4">Carregando itens...</div>';
    new bootstrap.Modal(document.getElementById('modal-os')).show();

    const { data: itens } = await window.db.from('os_preventiva_itens')
      .select('id, aprovado, reprovado, matricula, observacao, item:checklist_itens(codigo, nome, grupo:checklist_grupos(codigo, nome))')
      .eq('os_id', id).order('id');

    if (!itens?.length) {
      corpo.innerHTML = '<p class="text-muted">Esta OS não tem itens. Verifique o checklist do plano (plano_itens).</p>';
      return;
    }
    const grupos = {};
    itens.forEach(i => {
      const g = i.item?.grupo || { codigo: '?', nome: 'SEM GRUPO' };
      const key = String(g.codigo).padStart(3,'0') + ' - ' + g.nome;
      (grupos[key] = grupos[key] || []).push(i);
    });
    corpo.innerHTML = Object.entries(grupos).map(([g, arr]) => `
      <h6 class="mt-3 mb-2 text-uppercase small text-muted">Grupo ${escapeHTML(g)}</h6>
      ${arr.map(i => `<div class="d-flex align-items-center gap-2 border-bottom py-1" data-item="${i.id}">
        <span class="flex-grow-1 small">${escapeHTML(String(i.item?.codigo).padStart(3,'0'))}-${escapeHTML(i.item?.nome || '')}</span>
        <div class="btn-group btn-group-sm" role="group">
          <input type="radio" class="btn-check os-v" name="os-${i.id}" id="v-${i.id}" ${i.aprovado ? 'checked' : ''}>
          <label class="btn btn-outline-success" for="v-${i.id}">V</label>
          <input type="radio" class="btn-check os-r" name="os-${i.id}" id="r-${i.id}" ${i.reprovado ? 'checked' : ''}>
          <label class="btn btn-outline-danger" for="r-${i.id}">R</label>
        </div>
        <input type="text" class="form-control form-control-sm os-mat" style="width:90px" placeholder="Matr." value="${escapeHTML(i.matricula || '')}">
        <input type="text" class="form-control form-control-sm os-obs" style="width:160px" placeholder="Obs." value="${escapeHTML(i.observacao || '')}">
      </div>`).join('')}
    `).join('');

    const salvarItem = async (row) => {
      await window.db.rpc('validar_os_item', {
        p_item_id: Number(row.dataset.item),
        p_aprovado: row.querySelector('.os-v').checked,
        p_reprovado: row.querySelector('.os-r').checked,
        p_matricula: row.querySelector('.os-mat').value || null,
        p_obs: row.querySelector('.os-obs').value || null
      });
    };
    corpo.querySelectorAll('[data-item]').forEach(row => {
      row.querySelectorAll('.os-v, .os-r').forEach(r => r.addEventListener('change', () => salvarItem(row).then(() => msg('Item validado.', 'sucesso'))));
      row.querySelector('.os-mat').addEventListener('blur', () => salvarItem(row));
      row.querySelector('.os-obs').addEventListener('blur', () => salvarItem(row));
    });
    document.getElementById('btn-imprimir-os').onclick = () => imprimirOS(os, grupos);
  }

  function imprimirOS(os, grupos) {
    const w = window.open('', '_blank');
    const linhas = Object.entries(grupos).map(([g, arr]) => `
      <h4>Grupo ${escapeHTML(g)}</h4>
      <table>${arr.map(i => `<tr>
        <td>${escapeHTML(String(i.item?.codigo).padStart(3,'0'))}-${escapeHTML(i.item?.nome || '')}</td>
        <td>${i.aprovado ? 'V(X)' : 'V( )'}</td>
        <td>${i.reprovado ? 'R(X)' : 'R( )'}</td>
        <td>${escapeHTML(i.matricula || '')}</td></tr>`).join('')}</table>
    `).join('');
    w.document.write(`<html><head><title>OS ${os.placa}</title><style>body{font-family:Arial;font-size:12px}h4{margin:10px 0 2px;text-transform:uppercase}table{border-collapse:collapse;width:100%}td{border:1px solid #999;padding:2px 4px}</style></head><body>
      <h3>Brisa Transporte — OS Preventiva</h3>
      <p><b>Veículo:</b> ${escapeHTML(os.placa)} ${escapeHTML(os.modelo)} &nbsp; <b>Plano:</b> ${escapeHTML(String(os.plano_codigo).padStart(3,'0'))} ${escapeHTML(os.plano)} &nbsp; <b>Marco:</b> ${num(os.marco_km)} km &nbsp; <b>Seq.:</b> ${num(os.sequencia)}</p>
      ${linhas}
      <p style="margin-top:16px">DATA DA EXECUCAO: ___/___/_____ &nbsp;&nbsp; HORA DO TERMINO: ___:___</p></body></html>`);
    w.document.close(); w.print();
  }

  // ---------- Gerar PDF ----------
  document.getElementById('btn-gerar-pdf').addEventListener('click', () => {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(11);
    doc.text('Brisa Transporte — Manutenção Preventiva (Revisões)', 14, 12);
    doc.autoTable({
      startY: 18, styles: { fontSize: 7 },
      head: [['Veículo', 'Plano', 'Intervalo', 'Km atual', 'Últ. km', 'Últ. data', 'Próxima km', 'Excesso km', 'Status']],
      body: revisoesCache.map(r => [r.placa, `${String(r.codigo).padStart(3, '0')} ${r.descricao}`, num(r.intervalo_km),
        num(r.km_atual), num(r.ultima_km), dataBR(r.ultima_data), num(r.proxima_km), num(r.excesso_km), r.status])
    });
    doc.addPage('a4', 'landscape');
    doc.text('Brisa Transporte — Manutenção Preventiva (Componentes)', 14, 12);
    doc.autoTable({
      startY: 18, styles: { fontSize: 7 },
      head: [['Veículo', 'Componente', 'Posição', 'Km atual', 'Km coloc.', 'Vida útil', 'Rodado', 'Diferença', 'Status']],
      body: componentesCache.map(c => [c.placa, `${c.codigo || ''} ${c.descricao}`, c.posicao || '—',
        num(c.km_atual), num(c.km_colocacao), num(c.vida_util_km), num(c.km_rodado), num(c.diferenca_km), c.status])
    });
    doc.save(`manutencao-preventiva-${new Date().toISOString().slice(0, 10)}.pdf`);
  });

  document.getElementById('btn-sair').addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  await carregar();
})();