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

  async function carregarNotas() {
    const tbody = document.getElementById('tabela-notas');
    const dataInicio = document.getElementById('filtro-data-inicio').value;
    const dataFim = document.getElementById('filtro-data-fim').value;
    const tipo = document.getElementById('filtro-tipo').value;
    const fornecedor = document.getElementById('filtro-fornecedor').value.trim().toLowerCase();

    let query = window.db
      .from('vw_notas_fiscais')
      .select('id, tipo, referencia_id, arquivo_nome, storage_path, fornecedor, valor_total, data_upload, item_descricao, quantidade')
      .order('data_upload', { ascending: false });

    if (dataInicio) query = query.gte('data_upload', `${dataInicio}T00:00:00`);
    if (dataFim) query = query.lte('data_upload', `${dataFim}T23:59:59`);
    if (tipo) query = query.eq('tipo', tipo);

    const { data: notas, error } = await query;

    if (error) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger">Erro: ${escapeHTML(error.message)}</td></tr>`;
      return;
    }

    let filtradas = notas || [];
    if (fornecedor) {
      filtradas = filtradas.filter(n =>
        (n.fornecedor || '').toLowerCase().includes(fornecedor)
      );
    }

    document.getElementById('total-resultados').textContent = filtradas.length;

    if (!filtradas.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">Nenhuma nota fiscal encontrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtradas.map(n => {
      const badge = n.tipo === 'peca' ? 'nf-badge-peca' : 'nf-badge-combustivel';
      const tipoLabel = n.tipo === 'peca' ? 'Peça' : 'Combustível';
      const qtd = n.tipo === 'combustivel'
        ? `${formatarLitros(n.quantidade)} L`
        : formatarLitros(n.quantidade);
      return `<tr>
        <td>${escapeHTML(new Date(n.data_upload).toLocaleDateString('pt-BR'))}</td>
        <td><span class="nf-badge ${badge}">${tipoLabel}</span></td>
        <td><strong>${escapeHTML(n.item_descricao || '—')}</strong></td>
        <td>${qtd}</td>
        <td>${escapeHTML(n.fornecedor || '—')}</td>
        <td><strong>${formatarMoeda(n.valor_total)}</strong></td>
        <td><small>${escapeHTML(n.arquivo_nome)}</small></td>
        <td>
          <button class="btn btn-sm btn-outline-primary btn-ver-nf" data-path="${escapeHTML(n.storage_path)}" data-nome="${escapeHTML(n.arquivo_nome)}">
            <i class="bi bi-file-earmark-pdf me-1"></i>Ver NF
          </button>
        </td>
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
  }

  document.getElementById('form-filtros').addEventListener('submit', (e) => {
    e.preventDefault();
    carregarNotas();
  });

  document.getElementById('btn-limpar-filtros').addEventListener('click', () => {
    document.getElementById('form-filtros').reset();
    carregarNotas();
  });

  document.getElementById('btn-sair')?.addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  await carregarNotas();
})();
