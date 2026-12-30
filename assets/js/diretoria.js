// ============================================
// PAINEL DA DIRETORIA (somente leitura)
// ============================================
(async function () {
  let tentativas = 0;
  while (!window.db && tentativas < 50) {
    await new Promise(r => setTimeout(r, 100));
    tentativas++;
  }
  if (!window.db) return;

  const { data: { session } } = await window.db.auth.getSession();
  if (!session) { window.location.replace('login.html'); return; }

  const { data: perfil } = await window.db
    .from('profiles').select('role').eq('id', session.user.id).single();
  if (!['admin', 'diretoria'].includes(perfil?.role)) {
    if (perfil?.role === 'porteiro') window.location.replace('portaria.html');
    else if (perfil?.role === 'frentista') window.location.replace('abastecimento.html');
    else if (perfil?.role === 'rh') window.location.replace('notas-fiscais.html');
    else if (perfil?.role === 'manutencao') window.location.replace('dashboard.html');
    else window.location.replace('index.html');
    return;
  }

  const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const podeEditarCategoria = ['admin', 'diretoria'].includes(perfil?.role);
  const litros = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const PALETA = ['#075da7', '#f97316', '#10b981', '#ef4444', '#8b5cf6', '#eab308', '#0ea5e9', '#64748b'];

  const charts = {};
  function desenhar(id, config, pequeno) {
    const el = document.getElementById(id);
    if (!el) return;
    if (charts[id]) charts[id].destroy();
    if (pequeno) el.closest('.dir-chart')?.classList.add('is-sm');
    charts[id] = new Chart(el, config);
  }

  async function carregar() {
    const [resumo, osStatus, osMes, osVeic, custoSetor, combMes] = await Promise.all([
      window.db.rpc('painel_resumo'),
      window.db.rpc('painel_os_status'),
      window.db.rpc('painel_os_mes'),
      window.db.rpc('painel_os_veiculo'),
      window.db.rpc('painel_custo_setor'),
      window.db.rpc('painel_combustivel_mes')
    ]);

    const k = resumo.data || {};
    document.getElementById('kpi-os').textContent = k.total_os ?? 0;
    document.getElementById('kpi-os-pend').textContent = k.os_pendentes ?? 0;
    document.getElementById('kpi-os-conc').textContent = k.os_concluidas ?? 0;
    document.getElementById('kpi-veic').textContent = k.total_veiculos ?? 0;
    document.getElementById('kpi-check').textContent = k.checklists ?? 0;
    document.getElementById('kpi-estoque').textContent = moeda(k.valor_estoque);
    document.getElementById('kpi-minimo').textContent = k.pecas_abaixo_minimo ?? 0;
    document.getElementById('kpi-comb').textContent = moeda(k.custo_combustivel);

    const st = osStatus.data || [];
    desenhar('ch-os-status', {
      type: 'doughnut',
      data: { labels: st.map(r => r.rotulo), datasets: [{ data: st.map(r => r.total), backgroundColor: PALETA, borderWidth: 0 }] },
      options: { plugins: { legend: { position: 'bottom' } }, maintainAspectRatio: false }
    }, true);

    const mes = (osMes.data || []).slice().reverse();
    desenhar('ch-os-mes', {
      type: 'line',
      data: { labels: mes.map(r => r.rotulo), datasets: [{ label: 'OS', data: mes.map(r => r.total), borderColor: '#075da7', backgroundColor: 'rgba(7,93,167,.15)', fill: true, tension: .35 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } }, maintainAspectRatio: false }
    });

    const veic = osVeic.data || [];
    desenhar('ch-os-veiculo', {
      type: 'bar',
      data: { labels: veic.map(r => r.rotulo), datasets: [{ label: 'OS', data: veic.map(r => r.total), backgroundColor: '#f97316', borderRadius: 6 }] },
      options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } }, maintainAspectRatio: false }
    });

    const set = custoSetor.data || [];
    desenhar('ch-custo-setor', {
      type: 'bar',
      data: { labels: set.map(r => r.rotulo), datasets: [{ label: 'R$', data: set.map(r => r.total), backgroundColor: '#10b981', borderRadius: 6 }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => moeda(c.raw) } } }, scales: { y: { beginAtZero: true } }, maintainAspectRatio: false }
    });

    const cmb = (combMes.data || []).slice().reverse();
    desenhar('ch-combustivel', {
      data: {
        labels: cmb.map(r => r.rotulo),
        datasets: [
          { type: 'bar', label: 'Litros', data: cmb.map(r => r.litros), backgroundColor: 'rgba(7,93,167,.65)', borderRadius: 6, yAxisID: 'y' },
          { type: 'line', label: 'Custo (R$)', data: cmb.map(r => r.custo), borderColor: '#ef4444', tension: .35, yAxisID: 'y1' }
        ]
      },
      options: { scales: { y: { beginAtZero: true, position: 'left' }, y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false } } }, maintainAspectRatio: false }
    });

    desenhar('ch-custo-total', {
      type: 'doughnut',
      data: {
        labels: ['Manutenção', 'Combustível'],
        datasets: [{ data: [Number(k.custo_manutencao || 0), Number(k.custo_combustivel || 0)], backgroundColor: ['#8b5cf6', '#eab308'], borderWidth: 0 }]
      },
      options: { plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => moeda(c.raw) } } }, maintainAspectRatio: false }
    }, true);
  }

  // ---------- Relatórios replicados ----------
  const dataBR = (v) => v ? new Date(v).toLocaleDateString('pt-BR') : '—';

  function popularCategoriasEntradas(linhas) {
    const sel = document.getElementById('rel-entradas-categoria');
    if (!sel) return;
    const atual = sel.value;
    const cats = [...new Set(linhas.map(r => (r.categoria || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    sel.innerHTML = '<option value="">Todas</option>' + cats.map(c => `<option value="${c}">${c}</option>`).join('');
    if (atual && cats.includes(atual)) sel.value = atual;
    const dl = document.getElementById('categorias-list');
    if (dl) dl.innerHTML = cats.map(c => `<option value="${c}"></option>`).join('');
  }

  async function carregarRelEntradas() {
    const tbody = document.getElementById('tabela-rel-entradas');
    const painelTotal = document.getElementById('total-rel-entradas');
    tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">Carregando...</td></tr>';
    if (painelTotal) { painelTotal.classList.add('d-none'); painelTotal.innerHTML = ''; }
    const inicio = document.getElementById('rel-entradas-inicio').value || null;
    const fim = document.getElementById('rel-entradas-fim').value || null;
    const tipoFiltro = document.getElementById('rel-entradas-tipo')?.value || '';
    const catFiltro = document.getElementById('rel-entradas-categoria')?.value || '';
    const { data, error } = await window.db.rpc('relatorio_entradas', { p_inicio: inicio, p_fim: fim });
    if (error) { tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">${error.message}</td></tr>`; return; }
    const todas = data || [];
    popularCategoriasEntradas(todas);
    const linhas = todas.filter(r => {
      if (tipoFiltro) {
        const devolucao = (r.tipo || '').toLowerCase().startsWith('devolu');
        if (tipoFiltro === 'devolucao' ? !devolucao : devolucao) return false;
      }
      if (catFiltro && (r.categoria || '') !== catFiltro) return false;
      return true;
    });
    const totalCompras = linhas
      .filter(r => !(r.tipo || '').toLowerCase().startsWith('devolu'))
      .reduce((s, r) => s + Number(r.custo_total || 0), 0);
    if (painelTotal) {
      painelTotal.classList.remove('d-none');
      painelTotal.innerHTML = `
        <div><small class="text-muted d-block">Total das compras</small><strong class="fs-5 text-success">${moeda(totalCompras)}</strong></div>
        <div class="text-end"><small class="text-muted d-block">Lançamentos exibidos</small><strong class="fs-5">${linhas.length.toLocaleString('pt-BR')}</strong></div>`;
    }
    tbody.innerHTML = linhas.length ? linhas.map(r => {
      const devolucao = (r.tipo || '').toLowerCase().startsWith('devolu');
      const badge = devolucao ? 'bg-warning text-dark' : 'bg-success';
      return `<tr>
        <td class="text-nowrap">${dataBR(r.data)}</td>
        <td><span class="badge ${badge}">${r.tipo}</span></td>
        <td>${r.peca}</td>
        <td>${podeEditarCategoria && r.peca_id
          ? `<span class="cat-view" role="button" tabindex="0" data-peca-id="${r.peca_id}" data-valor="${escapeHTML(r.categoria || '')}" title="Clique para editar a categoria">${r.categoria ? escapeHTML(r.categoria) : '<span class="text-muted fst-italic">Definir categoria</span>'}</span>`
          : (r.categoria || '—')}</td>
        <td class="text-end">${Number(r.quantidade).toLocaleString('pt-BR')}</td>
        <td class="text-end">${moeda(r.custo_unitario)}</td>
        <td class="text-end fw-bold">${moeda(r.custo_total)}</td>
        <td>${r.usuario}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="8" class="text-center text-muted py-4">Nenhuma entrada no período para o tipo selecionado.</td></tr>';
  }

  async function carregarRelParadas() {
    const tbody = document.getElementById('tabela-rel-paradas');
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">Carregando...</td></tr>';
    const dias = Number(document.getElementById('rel-paradas-dias').value) || 90;
    const { data, error } = await window.db.rpc('relatorio_pecas_paradas', { p_dias: dias });
    if (error) { tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-4">${error.message}</td></tr>`; return; }
    tbody.innerHTML = data?.length ? data.map(r => `<tr>
        <td>${r.peca}</td>
        <td class="text-end">${Number(r.saldo).toLocaleString('pt-BR')}</td>
        <td class="text-end">${r.ultima_saida ? dataBR(r.ultima_saida) : 'Nunca'}</td>
        <td class="text-end">${Number(r.dias_parado).toLocaleString('pt-BR')}</td>
        <td class="text-end fw-bold">${moeda(r.valor_parado)}</td>
      </tr>`).join('') : '<tr><td colspan="5" class="text-center text-muted py-4">Nenhuma peça parada no critério.</td></tr>';
  }

  async function carregarRelABC() {
    const tbody = document.getElementById('tabela-rel-abc');
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Carregando...</td></tr>';
    const { data, error } = await window.db.rpc('relatorio_curva_abc');
    if (error) { tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">${error.message}</td></tr>`; return; }
    const itens = (data || []).map(p => ({ nome: `${p.codigo} · ${p.nome}`, saldo: Number(p.saldo), valor: Number(p.valor) }))
      .sort((a, b) => b.valor - a.valor);
    const total = itens.reduce((s, i) => s + i.valor, 0);
    let acumulado = 0;
    tbody.innerHTML = itens.length ? itens.map(i => {
      const pct = total ? (i.valor / total) * 100 : 0;
      acumulado += pct;
      const classe = acumulado <= 80 ? 'A' : acumulado <= 95 ? 'B' : 'C';
      const badge = classe === 'A' ? 'bg-danger' : classe === 'B' ? 'bg-warning text-dark' : 'bg-secondary';
      return `<tr>
          <td><span class="badge ${badge}">${classe}</span></td>
          <td>${i.nome}</td>
          <td class="text-end">${i.saldo.toLocaleString('pt-BR')}</td>
          <td class="text-end fw-bold">${moeda(i.valor)}</td>
          <td class="text-end">${pct.toFixed(1)}%</td>
          <td class="text-end">${acumulado.toFixed(1)}%</td>
        </tr>`;
    }).join('') : '<tr><td colspan="6" class="text-center text-muted py-4">Nenhuma peça com valor em estoque.</td></tr>';
  }

  async function carregarRelConsumo() {
    const tbodySetor = document.getElementById('tabela-rel-consumo-setor');
    const tbodyMes = document.getElementById('tabela-rel-consumo-mensal');
    tbodySetor.innerHTML = '<tr><td colspan="3" class="text-center text-muted py-4">Carregando...</td></tr>';
    tbodyMes.innerHTML = '<tr><td colspan="2" class="text-center text-muted py-4">Carregando...</td></tr>';
    const inicio = document.getElementById('rel-consumo-inicio').value || null;
    const fim = document.getElementById('rel-consumo-fim').value || null;
    const [{ data: setores, error: e1 }, { data: meses, error: e2 }] = await Promise.all([
      window.db.rpc('relatorio_consumo_setor', { p_inicio: inicio, p_fim: fim }),
      window.db.rpc('relatorio_custo_mensal', { p_meses: 12 })
    ]);
    if (e1) tbodySetor.innerHTML = `<tr><td colspan="3" class="text-center text-danger py-4">${e1.message}</td></tr>`;
    else tbodySetor.innerHTML = setores?.length ? setores.map(s => `<tr><td class="fw-bold">${s.setor}</td><td class="text-end">${Number(s.saidas).toLocaleString('pt-BR')}</td><td class="text-end fw-bold">${moeda(s.total)}</td></tr>`).join('') : '<tr><td colspan="3" class="text-center text-muted py-4">Sem saídas no período.</td></tr>';
    if (e2) tbodyMes.innerHTML = `<tr><td colspan="2" class="text-center text-danger py-4">${e2.message}</td></tr>`;
    else tbodyMes.innerHTML = meses?.length ? meses.map(m => `<tr><td>${m.mes}</td><td class="text-end fw-bold">${moeda(m.total)}</td></tr>`).join('') : '<tr><td colspan="2" class="text-center text-muted py-4">Sem dados.</td></tr>';
  }

  document.getElementById('btn-rel-entradas')?.addEventListener('click', carregarRelEntradas);
  document.getElementById('tabela-rel-entradas')?.addEventListener('click', (e) => {
    const span = e.target.closest('.cat-view');
    if (!span) return;
    const input = document.createElement('input');
    input.className = 'form-control form-control-sm cat-input';
    input.setAttribute('list', 'categorias-list');
    input.dataset.pecaId = span.dataset.pecaId;
    input.value = span.dataset.valor || '';
    span.replaceWith(input);
    input.focus();
  });
  document.getElementById('tabela-rel-entradas')?.addEventListener('change', async (e) => {
    const input = e.target.closest('.cat-input');
    if (!input) return;
    input.disabled = true;
    const { error } = await window.db.rpc('atualizar_categoria_peca', {
      p_peca_id: Number(input.dataset.pecaId), p_categoria: input.value.trim() || null
    });
    input.disabled = false;
    if (error) { input.classList.add('is-invalid'); alert('Erro ao salvar categoria: ' + error.message); return; }
    input.classList.remove('is-invalid'); input.classList.add('is-valid');
    setTimeout(() => input.classList.remove('is-valid'), 1200);
    carregarRelEntradas();
  });
  document.getElementById('btn-rel-paradas')?.addEventListener('click', carregarRelParadas);
  document.getElementById('btn-rel-consumo')?.addEventListener('click', carregarRelConsumo);
  document.getElementById('modal-rel-entradas')?.addEventListener('shown.bs.modal', carregarRelEntradas);
  document.getElementById('modal-rel-paradas')?.addEventListener('shown.bs.modal', carregarRelParadas);
  document.getElementById('modal-rel-abc')?.addEventListener('shown.bs.modal', carregarRelABC);
  document.getElementById('modal-rel-consumo')?.addEventListener('shown.bs.modal', carregarRelConsumo);

  document.getElementById('btn-sair').addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  await carregar();
})();