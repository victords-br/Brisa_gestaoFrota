// ============================================
// CONSULTA DE NOTAS FISCAIS (somente admin)
// ============================================
(async function () {
  let tentativas = 0;
  while (!window.db && tentativas < 50) {
    await new Promise(resolve => setTimeout(resolve, 100));
    tentativas++;
  }
  if (!window.db) return;

  const { data: { session } } = await window.db.auth.getSession();
  if (!session) { window.location.replace('login.html'); return; }

  const { data: perfil } = await window.db
    .from('profiles').select('role').eq('id', session.user.id).single();

  if (!['admin', 'rh'].includes(perfil?.role)) {
    if (perfil?.role === 'porteiro') window.location.replace('portaria.html');
    else if (perfil?.role === 'frentista') window.location.replace('abastecimento.html');
    else if (perfil?.role === 'manutencao') window.location.replace('dashboard.html');
    else window.location.replace('index.html');
    return;
  }

  const podeEditar = perfil?.role === 'admin';
  if (!podeEditar) document.getElementById('th-acao')?.classList.add('d-none');
  const colunas = podeEditar ? 11 : 10;

  if (perfil.role === 'rh') {
    document.querySelectorAll('.warehouse-nav .d-flex a').forEach(el => el.classList.add('d-none'));
    document.querySelector('.warehouse-nav .navbar-brand')?.setAttribute('href', 'notas-fiscais.html');
  }

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  const formatarMoeda = (valor) =>
    Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const formatarLitros = (valor) =>
    Number(valor || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

  const ROTULO_CONDICAO = { a_vista: 'À vista', a_prazo: 'A prazo' };

  async function carregarNotas() {
    const tbody = document.getElementById('tabela-notas');
    const dataInicio = document.getElementById('filtro-data-inicio').value;
    const dataFim = document.getElementById('filtro-data-fim').value;
    const tipo = document.getElementById('filtro-tipo').value;
    const numero = document.getElementById('filtro-numero').value.trim().toLowerCase();
    const fornecedor = document.getElementById('filtro-fornecedor').value.trim().toLowerCase();

    const painel = document.getElementById('painel-resultados');
    if (!dataInicio && !dataFim && !tipo && !numero && !fornecedor) {
      painel.hidden = true;
      return;
    }

    let query = window.db
      .from('vw_notas_fiscais')
      .select('id, tipo, referencia_id, arquivo_nome, storage_path, fornecedor, valor_total, data_upload, item_descricao, quantidade, data_emissao, condicao_pagamento, numero_nf, nota_id, origem')
      .order('data_emissao', { ascending: false });

    if (dataInicio) query = query.gte('data_emissao', dataInicio);
    if (dataFim) query = query.lte('data_emissao', dataFim);
    if (tipo) query = query.eq('tipo', tipo);

    const { data: notas, error } = await query;

    painel.hidden = false;
    if (error) {
      tbody.innerHTML = `<tr><td colspan="${colunas}" class="text-center text-danger">Erro: ${escapeHTML(error.message)}</td></tr>`;
      return;
    }

    let filtradas = notas || [];
    if (fornecedor) filtradas = filtradas.filter(n => (n.fornecedor || '').toLowerCase().includes(fornecedor));
    if (numero) filtradas = filtradas.filter(n => (n.numero_nf || '').toLowerCase().includes(numero));

    const totalFiltro = filtradas.reduce((s, n) => s + Number(n.valor_total || 0), 0);
    const totalPecas = filtradas.filter(n => n.tipo === 'peca').reduce((s, n) => s + Number(n.valor_total || 0), 0);
    const totalComb = filtradas.filter(n => n.tipo === 'combustivel').reduce((s, n) => s + Number(n.valor_total || 0), 0);
    document.getElementById('kpi-total-filtro').textContent = formatarMoeda(totalFiltro);
    document.getElementById('kpi-total-pecas').textContent = formatarMoeda(totalPecas);
    document.getElementById('kpi-total-comb').textContent = formatarMoeda(totalComb);

    if (!filtradas.length) {
      tbody.innerHTML = `<tr><td colspan="${colunas}" class="text-center text-muted">Nenhuma nota fiscal encontrada para o filtro.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtradas.map(n => {
      const badge = n.tipo === 'peca' ? 'nf-badge-peca' : 'nf-badge-combustivel';
      const tipoLabel = n.tipo === 'peca' ? 'Peça' : 'Combustível';
      const qtd = n.tipo === 'combustivel'
        ? `${formatarLitros(n.quantidade)} L`
        : formatarLitros(n.quantidade);
      const valorUn = Number(n.quantidade) ? Number(n.valor_total) / Number(n.quantidade) : 0;
      const condicaoCel = n.condicao_pagamento
        ? `<span class="nf-badge ${n.condicao_pagamento === 'a_vista' ? 'nf-badge-peca' : 'nf-badge-combustivel'}">${ROTULO_CONDICAO[n.condicao_pagamento] || n.condicao_pagamento}</span>`
        : '—';
      return `<tr>
        <td>${n.data_emissao ? escapeHTML(new Date(n.data_emissao).toLocaleDateString('pt-BR')) : '—'}</td>
        <td>${escapeHTML(n.numero_nf || '—')}</td>
        <td><span class="nf-badge ${badge}">${tipoLabel}</span></td>
        <td><strong>${escapeHTML(n.item_descricao || '—')}</strong></td>
        <td class="text-end">${qtd}</td>
        <td class="text-end">${formatarMoeda(valorUn)}</td>
        <td class="text-end fw-bold">${formatarMoeda(n.valor_total)}</td>
        <td>${escapeHTML(n.fornecedor || '—')}</td>
        <td>${condicaoCel}</td>
        <td>${n.storage_path
            ? `<button class="btn btn-sm btn-outline-primary btn-ver-nf" data-path="${escapeHTML(n.storage_path)}"><i class="bi bi-file-earmark-pdf me-1"></i>Ver</button>`
            : (perfil.role === 'admin'
                ? `<button class="btn btn-sm btn-outline-warning btn-anexar-nf" data-item="${escapeHTML(n.referencia_id)}"><i class="bi bi-paperclip me-1"></i>Anexar</button>`
                : '<span class="text-muted small">Sem NF</span>')}</td>
        <td>${podeEditar
            ? `<button class="btn btn-sm btn-outline-secondary btn-editar-nf" title="Editar nota" data-origem="${n.origem}" data-id="${escapeHTML(n.origem === 'avulso' ? n.id : (n.nota_id || ''))}" data-numero="${escapeHTML(n.numero_nf || '')}" data-emissao="${escapeHTML(n.data_emissao || '')}" data-condicao="${escapeHTML(n.condicao_pagamento || '')}"><i class="bi bi-pencil-square"></i></button>`
            : ''}</td>
      </tr>`;
    }).join('');

    // Gera URL assinada e abre em nova aba ao clicar
    document.querySelectorAll('.btn-ver-nf').forEach(btn => {
      btn.addEventListener('click', async () => {
        const path = btn.dataset.path;
        const { data, error } = await window.db.storage
          .from('notas-fiscais')
          .createSignedUrl(path, 60); // 60 segundos de validade
        if (error) { alert('Erro ao gerar link da NF: ' + error.message); return; }
        if (data?.signedUrl) window.open(data.signedUrl, '_blank');
      });
    });

    // Anexar NF em notas sem arquivo (modelo em lote)
    document.querySelectorAll('.btn-anexar-nf').forEach(btn => {
      btn.addEventListener('click', () => {
        const itemId = btn.dataset.item;
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.pdf,.jpg,.jpeg,.png';
        input.addEventListener('change', async () => {
          const arquivo = input.files?.[0];
          if (!arquivo) return;
          btn.disabled = true;
          const nomeSeguro = arquivo.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._ -]+/g, '_');
          const caminho = `notas/avulso/${Date.now()}-${nomeSeguro}`;
          const { error: erroUpload } = await window.db.storage
            .from('notas-fiscais').upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
          if (erroUpload) { alert('Erro ao enviar NF: ' + erroUpload.message); btn.disabled = false; return; }
          const { error: erroRpc } = await window.db.rpc('definir_arquivo_nota_por_item', {
            p_item_id: Number(itemId), p_storage_path: caminho, p_arquivo_nome: arquivo.name
          });
          if (erroRpc) { alert('Erro ao vincular NF: ' + erroRpc.message); btn.disabled = false; return; }
          carregarNotas();
        });
        input.click();
      });
    });
    // Editar nº/emissão das linhas legadas (somente almoxarifado)
    document.querySelectorAll('.btn-editar-nf').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById('edit-nf-id').value = btn.dataset.id;
        document.getElementById('edit-nf-origem').value = btn.dataset.origem;
        document.getElementById('edit-nf-numero').value = btn.dataset.numero;
        document.getElementById('edit-nf-emissao').value = btn.dataset.emissao;
        document.getElementById('edit-nf-condicao').value = btn.dataset.condicao || '';
        new bootstrap.Modal(document.getElementById('modal-editar-nf')).show();
      });
    });
  }

  document.getElementById('btn-salvar-edit-nf')?.addEventListener('click', async () => {
    const id = document.getElementById('edit-nf-id').value;
    const numero = document.getElementById('edit-nf-numero').value.trim();
    const emissao = document.getElementById('edit-nf-emissao').value || null;
    const condicao = document.getElementById('edit-nf-condicao').value || null;
    const origem = document.getElementById('edit-nf-origem').value;
    const botao = document.getElementById('btn-salvar-edit-nf');
    botao.disabled = true;
    const rpc = origem === 'lote' ? 'editar_nota_lote' : 'editar_nota_avulsa';
    const { error } = await window.db.rpc(rpc, {
      p_id: id, p_numero_nf: numero || null, p_data_emissao: emissao, p_condicao: condicao
    });
    botao.disabled = false;
    if (error) { alert('Erro ao salvar: ' + error.message); return; }
    bootstrap.Modal.getInstance(document.getElementById('modal-editar-nf'))?.hide();
    carregarNotas();
  });

  document.getElementById('form-filtros').addEventListener('submit', (e) => {
    e.preventDefault();
    carregarNotas();
  });

  document.getElementById('btn-limpar-filtros').addEventListener('click', () => {
    document.getElementById('form-filtros').reset();
    document.getElementById('painel-resultados').hidden = true;
    document.getElementById('tabela-notas').innerHTML = '';
  });

  document.getElementById('btn-exportar-nf')?.addEventListener('click', () => {
    const linhas = [...document.querySelectorAll('#tabela-notas tr')].map(tr =>
      [...tr.children].map(td => '"' + td.innerText.replace(/"/g, '""').trim() + '"').join(';')
    );
    if (!linhas.length) return;
    const cabecalho = ['Emissão','Nº nota','Tipo','Item','Qtd.','Valor un.','Valor total','Fornecedor','Condição','Arquivo'].join(';');
    const blob = new Blob(['\ufeff' + cabecalho + '\n' + linhas.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'notas-fiscais.csv'; a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('btn-sair')?.addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });
})();
