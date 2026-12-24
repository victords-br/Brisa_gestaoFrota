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

  const ROTULO_CONDICAO = { a_vista: 'À vista', a_prazo: 'A prazo' };
  let pecasCache = [];

  async function carregarPecasNF() {
    const { data } = await window.db.from('pecas').select('id, codigo, nome').eq('ativo', true).order('nome');
    pecasCache = data || [];
  }

  function opcoesPecas() {
    return '<option value="">Selecione a peça...</option>' + pecasCache.map(p =>
      `<option value="${p.id}">${escapeHTML(p.codigo)} · ${escapeHTML(p.nome)}</option>`).join('');
  }

  function criarLinhaNF() {
    const linha = document.createElement('div');
    linha.className = 'row g-2 align-items-end nf-item-line';
    linha.innerHTML = `
      <div class="col-6 col-md-3"><label class="form-label small mb-1">Tipo</label><select class="form-select form-select-sm nf-item-tipo"><option value="peca">Peça</option><option value="combustivel">Combustível</option></select></div>
      <div class="col-6 col-md-4 nf-campo-peca"><label class="form-label small mb-1">Peça</label><select class="form-select form-select-sm nf-item-peca">${opcoesPecas()}</select></div>
      <div class="col-6 col-md-4 nf-campo-comb d-none"><label class="form-label small mb-1">Combustível</label><select class="form-select form-select-sm nf-item-comb"><option value="DIESEL S10">DIESEL S10</option><option value="DIESEL S500">DIESEL S500</option></select></div>
      <div class="col-4 col-md-2 nf-campo-peca"><label class="form-label small mb-1">Qtd.</label><input class="form-control form-control-sm nf-item-qtd" type="number" min="0.001" step="0.001"></div>
      <div class="col-4 col-md-2 nf-campo-comb d-none"><label class="form-label small mb-1">Litros</label><input class="form-control form-control-sm nf-item-litros" type="number" min="0.001" step="0.001"></div>
      <div class="col-4 col-md-2"><label class="form-label small mb-1">Custo un.</label><input class="form-control form-control-sm nf-item-custo" type="number" min="0" step="0.0001"></div>
      <div class="col-4 col-md-1 text-end"><button type="button" class="btn btn-sm btn-outline-danger nf-item-remover"><i class="bi bi-x-lg"></i></button></div>`;
    linha.querySelector('.nf-item-tipo').addEventListener('change', e => {
      const comb = e.target.value === 'combustivel';
      linha.querySelectorAll('.nf-campo-peca').forEach(el => el.classList.toggle('d-none', comb));
      linha.querySelectorAll('.nf-campo-comb').forEach(el => el.classList.toggle('d-none', !comb));
      recalcularTotalNF();
    });
    linha.querySelector('.nf-item-remover').addEventListener('click', () => { linha.remove(); recalcularTotalNF(); });
    linha.addEventListener('input', recalcularTotalNF);
    return linha;
  }

  function recalcularTotalNF() {
    let total = 0, count = 0;
    document.querySelectorAll('#nf-itens-linhas .nf-item-line').forEach(linha => {
      count++;
      const comb = linha.querySelector('.nf-item-tipo').value === 'combustivel';
      const qtd = Number(comb ? linha.querySelector('.nf-item-litros').value : linha.querySelector('.nf-item-qtd').value);
      const custo = Number(linha.querySelector('.nf-item-custo').value);
      if (Number.isFinite(qtd) && Number.isFinite(custo)) total += qtd * custo;
    });
    document.getElementById('nf-itens-total').textContent = formatarMoeda(total);
    document.getElementById('nf-itens-count').textContent = count;
  }

  function coletarItens() {
    const pecas = [], combs = [];
    document.querySelectorAll('#nf-itens-linhas .nf-item-line').forEach(linha => {
      const custo = Number(linha.querySelector('.nf-item-custo').value);
      if (linha.querySelector('.nf-item-tipo').value === 'peca') {
        const peca_id = Number(linha.querySelector('.nf-item-peca').value);
        const quantidade = Number(linha.querySelector('.nf-item-qtd').value);
        if (peca_id && quantidade > 0 && Number.isFinite(custo)) pecas.push({ peca_id, quantidade, custo_unitario: custo });
      } else {
        const tipo = linha.querySelector('.nf-item-comb').value;
        const litros = Number(linha.querySelector('.nf-item-litros').value);
        if (litros > 0 && Number.isFinite(custo)) combs.push({ tipo, litros, custo_unitario: custo });
      }
    });
    return { pecas, combs };
  }

  async function carregarNotas() {
    const tbody = document.getElementById('tabela-notas');
    const dataInicio = document.getElementById('filtro-data-inicio').value;
    const dataFim = document.getElementById('filtro-data-fim').value;
    const tipo = document.getElementById('filtro-tipo').value;
    const fornecedor = document.getElementById('filtro-fornecedor').value.trim().toLowerCase();

    let query = window.db
      .from('vw_notas_fiscais')
      .select('id, tipo, referencia_id, arquivo_nome, storage_path, fornecedor, valor_total, data_upload, item_descricao, quantidade, data_emissao, condicao_pagamento')
      .order('data_upload', { ascending: false });

    if (dataInicio) query = query.gte('data_upload', `${dataInicio}T00:00:00`);
    if (dataFim) query = query.lte('data_upload', `${dataFim}T23:59:59`);
    if (tipo) query = query.eq('tipo', tipo);

    const { data: notas, error } = await query;

    if (error) {
      tbody.innerHTML = `<tr><td colspan="10" class="text-center text-danger">Erro: ${escapeHTML(error.message)}</td></tr>`;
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
      tbody.innerHTML = `<tr><td colspan="10" class="text-center text-muted">Nenhuma nota fiscal encontrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtradas.map(n => {
      const badge = n.tipo === 'peca' ? 'nf-badge-peca' : 'nf-badge-combustivel';
      const tipoLabel = n.tipo === 'peca' ? 'Peça' : 'Combustível';
      const qtd = n.tipo === 'combustivel'
        ? `${formatarLitros(n.quantidade)} L`
        : formatarLitros(n.quantidade);
      const condicaoCel = n.condicao_pagamento
        ? `<span class="nf-badge ${n.condicao_pagamento === 'a_vista' ? 'nf-badge-peca' : 'nf-badge-combustivel'}">${ROTULO_CONDICAO[n.condicao_pagamento] || n.condicao_pagamento}</span>`
        : '—';
      return `<tr>
        <td>${escapeHTML(new Date(n.data_upload).toLocaleDateString('pt-BR'))}</td>
        <td>${n.data_emissao ? escapeHTML(new Date(n.data_emissao).toLocaleDateString('pt-BR')) : '—'}</td>
        <td><span class="nf-badge ${badge}">${tipoLabel}</span></td>
        <td><strong>${escapeHTML(n.item_descricao || '—')}</strong></td>
        <td>${qtd}</td>
        <td>${escapeHTML(n.fornecedor || '—')}</td>
        <td><strong>${formatarMoeda(n.valor_total)}</strong></td>
        <td>${condicaoCel}</td>
        <td><small>${escapeHTML(n.arquivo_nome || '—')}</small></td>
        <td>
          ${n.storage_path
            ? `<button class="btn btn-sm btn-outline-primary btn-ver-nf" data-path="${escapeHTML(n.storage_path)}" data-nome="${escapeHTML(n.arquivo_nome)}"><i class="bi bi-file-earmark-pdf me-1"></i>Ver NF</button>`
            : (perfil.role === 'admin'
                ? `<button class="btn btn-sm btn-outline-warning btn-anexar-nf" data-item="${escapeHTML(n.referencia_id)}"><i class="bi bi-paperclip me-1"></i>Anexar NF</button>`
                : '<span class="text-muted small">Sem NF</span>')}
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

  // ---------- Lançamento de nota ----------
  document.getElementById('btn-nf-itens')?.addEventListener('click', () => {
    if (!document.querySelector('#nf-itens-linhas .nf-item-line')) {
      document.getElementById('nf-itens-linhas').appendChild(criarLinhaNF());
    }
    recalcularTotalNF();
  });
  document.getElementById('btn-nf-add-linha')?.addEventListener('click', () => {
    document.getElementById('nf-itens-linhas').appendChild(criarLinhaNF());
    recalcularTotalNF();
  });

  document.getElementById('form-lancar-nf')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const botao = document.getElementById('btn-salvar-nf');
    const msg = document.getElementById('msg-nf');
    const mostrar = (texto, erro) => { msg.textContent = texto; msg.className = 'form-feedback ' + (erro ? 'is-error' : 'is-success'); };

    const fornecedor = document.getElementById('nf-fornecedor').value.trim();
    const numero = document.getElementById('nf-numero').value.trim();
    const emissao = document.getElementById('nf-emissao').value || null;
    const condicao = document.getElementById('nf-condicao').value;
    const observacao = document.getElementById('nf-observacao').value.trim();
    const arquivo = document.getElementById('nf-arquivo').files?.[0];

    const { pecas, combs } = coletarItens();
    if (!pecas.length && !combs.length) { mostrar('Adicione ao menos um item na nota (botão "Itens da nota").', true); return; }
    if (!fornecedor) { mostrar('Informe o fornecedor.', true); return; }
    if (!emissao) { mostrar('Informe a data de emissão.', true); return; }

    botao.disabled = true;
    mostrar('Gravando nota...', false);
    try {
      const caminhos = [];

      // Peças -> notas_fiscais + itens
      if (pecas.length) {
        const { data: notaId, error } = await window.db.rpc('registrar_entrada_estoque_lote', {
          p_fornecedor: fornecedor, p_numero_nf: numero || null,
          p_data_nota: emissao, p_observacao: observacao || null, p_itens: pecas
        });
        if (error) throw error;
        await window.db.rpc('definir_condicao_nota', { p_nota_id: notaId, p_condicao: condicao });
        if (arquivo) {
          const nomeSeguro = arquivo.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._ -]+/g, '_');
          const caminho = `notas/${notaId}/${Date.now()}-${nomeSeguro}`;
          const { error: erroUpload } = await window.db.storage.from('notas-fiscais').upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
          if (erroUpload) throw erroUpload;
          await window.db.rpc('definir_arquivo_nota', { p_nota_id: notaId, p_storage_path: caminho, p_arquivo_nome: arquivo.name });
          caminhos.push(caminho);
        }
      }

      // Combustível -> combustivel_entradas + anexo
      for (const c of combs) {
        const { data: entradaId, error } = await window.db.rpc('registrar_entrada_combustivel', {
          p_tipo: c.tipo, p_quantidade_litros: c.litros, p_valor_unitario: c.custo_unitario,
          p_fornecedor: fornecedor, p_nota_fiscal: numero || null, p_data_entrada: emissao
        });
        if (error) throw error;
        await window.db.rpc('definir_condicao_combustivel', { p_id: entradaId, p_condicao: condicao });

        let caminhoComb = null;
        if (arquivo) {
          const nomeSeguro = arquivo.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._ -]+/g, '_');
          caminhoComb = `combustivel/${entradaId}/${Date.now()}-${nomeSeguro}`;
          const { error: erroUpload } = await window.db.storage.from('notas-fiscais').upload(caminhoComb, arquivo, { contentType: arquivo.type, upsert: false });
          if (erroUpload) throw erroUpload;
          caminhos.push(caminhoComb);
        }
        await window.db.from('anexos_notas_fiscais').insert({
          tipo: 'combustivel', referencia_id: entradaId,
          arquivo_nome: arquivo ? arquivo.name : 'sem-arquivo',
          storage_path: caminhoComb || '',
          fornecedor: fornecedor, valor_total: c.litros * c.custo_unitario
        });
      }

      event.target.reset();
      document.getElementById('nf-itens-linhas').innerHTML = '';
      recalcularTotalNF();
      mostrar('Nota registrada com sucesso.', false);
      await carregarNotas();
    } catch (err) {
      mostrar('Erro: ' + (err.message || err), true);
    } finally {
      botao.disabled = false;
    }
  });

  await carregarPecasNF();
  await carregarNotas();
})();
