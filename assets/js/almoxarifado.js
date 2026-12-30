// ============================================
// ALMOXARIFADO
// ============================================
(async function () {
  let tentativas = 0;
  while (!window.db && tentativas < 50) {
    await new Promise(resolve => setTimeout(resolve, 100));
    tentativas++;
  }

  if (!window.db) return;

  const { data: { session } } = await window.db.auth.getSession();
  if (!session) {
    window.location.replace('login.html');
    return;
  }

  const { data: perfil } = await window.db
    .from('profiles')
    .select('role')
    .eq('id', session.user.id)
    .single();
  if (!['admin', 'manutencao'].includes(perfil?.role)) {
    if (perfil?.role === 'porteiro') window.location.replace('portaria.html');
    else if (perfil?.role === 'frentista') window.location.replace('abastecimento.html');
    else if (perfil?.role === 'rh') window.location.replace('notas-fiscais.html');
    else window.location.replace('index.html');
    return;
  }
  if (perfil.role === 'admin') {
    document.getElementById('bloco-novo-setor')?.classList.remove('d-none');
  }
  const podeEditarCategoria = perfil?.role === 'admin';

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const moeda = (value) => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  let pecasCache = [];
  let setoresCache = [];

  function mensagem(id, texto, tipo) {
    const elemento = document.getElementById(id);
    elemento.textContent = texto;
    elemento.className = `form-feedback ${tipo ? `is-${tipo}` : ''}`;
  }

  async function carregarPecas() {
    const tbody = document.getElementById('tabela-pecas');
    const { data, error } = await window.db.from('pecas').select('*').eq('ativo', true).order('nome');
    if (error) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-4">Erro ao carregar estoque. Confira a migração e as permissões no Supabase.</td></tr>';
      return;
    }

    pecasCache = data || [];
    const { data: vidasUtil } = await window.db.from('pecas_vida_util').select('codigo, vida_util_km');
    const vidaUtilPorCodigo = new Map((vidasUtil || []).map(v => [v.codigo, Number(v.vida_util_km)]));
    const abaixoMinimo = pecasCache.filter(peca => Number(peca.saldo_estoque) <= Number(peca.estoque_minimo));
    const valorTotal = pecasCache.reduce((total, peca) => total + Number(peca.saldo_estoque) * Number(peca.custo_medio), 0);
    document.getElementById('kpi-pecas').textContent = pecasCache.length;
    document.getElementById('kpi-baixo').textContent = abaixoMinimo.length;
    document.getElementById('kpi-valor').textContent = moeda(valorTotal);
    const atalhoPecas = document.getElementById('atalho-pecas');
    if (atalhoPecas) atalhoPecas.textContent = pecasCache.length;
    const atalhoBaixo = document.getElementById('atalho-baixo');
    if (atalhoBaixo) atalhoBaixo.textContent = abaixoMinimo.length;

    tbody.innerHTML = pecasCache.length ? pecasCache.map(peca => {
      const saldo = Number(peca.saldo_estoque);
      const minimo = Number(peca.estoque_minimo);
      const baixo = saldo <= minimo;
      return `<tr data-peca-busca="${escapeHTML(`${peca.codigo} ${peca.nome}`.toLocaleLowerCase('pt-BR'))}">
        <td class="fw-bold">${escapeHTML(peca.codigo)}</td>
        <td>${escapeHTML(peca.nome)}${peca.descricao ? `<small class="d-block text-muted">${escapeHTML(peca.descricao)}</small>` : ''}</td>
        <td>${saldo.toLocaleString('pt-BR')} ${escapeHTML(peca.unidade)}</td>
        <td>${minimo.toLocaleString('pt-BR')} ${escapeHTML(peca.unidade)}</td>
        <td>${moeda(peca.custo_medio)}</td>
        <td>${moeda(saldo * Number(peca.custo_medio))}</td>
        <td class="text-end">${vidaUtilPorCodigo.has(peca.codigo) ? `${Number(vidaUtilPorCodigo.get(peca.codigo)).toLocaleString('pt-BR')} km` : '<span class="text-muted">—</span>'}</td>
        <td><span class="badge ${baixo ? 'stock-low' : 'stock-ok'}">${baixo ? 'Repor' : 'Normal'}</span></td>
      </tr>`;
    }).join('') : '<tr><td colspan="8" class="text-center text-muted py-4">Nenhuma peça cadastrada.</td></tr>';

    document.querySelectorAll('#form-entrada .entrada-peca').forEach(sel => {
      const atual = sel.value;
      sel.innerHTML = opcoesEntradaItens();
      if (atual) sel.value = atual;
    });
    if (!document.querySelector('#form-entrada .entrada-line')) adicionarLinhaEntrada();
    atualizarLinhasSaida();
    aplicarFiltro();
  }

  // Saída para setor: monta as linhas de item a partir do estoque com saldo.
  function opcoesItens(selecionado) {
    const disponiveis = pecasCache.filter(peca => Number(peca.saldo_estoque) > 0);
    return '<option value="">Selecione o item...</option>' + disponiveis.map(peca =>
      `<option value="${escapeHTML(peca.id)}" data-saldo="${escapeHTML(peca.saldo_estoque)}"${String(peca.id) === String(selecionado) ? ' selected' : ''}>${escapeHTML(peca.codigo)} · ${escapeHTML(peca.nome)} (${Number(peca.saldo_estoque).toLocaleString('pt-BR')} ${escapeHTML(peca.unidade)})</option>`
    ).join('');
  }

  function adicionarLinhaSaida() {
    const container = document.querySelector('#form-saida-setor .saida-lines');
    if (!container) return;
    const linha = document.createElement('div');
    linha.className = 'row g-2 align-items-center saida-line';
    linha.innerHTML = `<div class="col-7"><label class="visually-hidden">Item</label><select class="form-select saida-item" required>${opcoesItens()}</select></div>
      <div class="col-4"><label class="visually-hidden">Quantidade</label><input class="form-control saida-quantity" type="number" min="0.001" step="0.001" placeholder="Qtd." required></div>
      <div class="col-1"><button type="button" class="btn btn-outline-danger btn-sm remove-saida-item" aria-label="Remover item"><i class="bi bi-x-lg"></i></button></div>`;
    linha.querySelector('.remove-saida-item').addEventListener('click', () => linha.remove());
    container.appendChild(linha);
  }

  function atualizarLinhasSaida() {
    const disponiveis = pecasCache.some(peca => Number(peca.saldo_estoque) > 0);
    const botao = document.getElementById('btn-add-saida-item');
    if (botao) botao.disabled = !disponiveis;
    document.querySelectorAll('#form-saida-setor .saida-line .saida-item').forEach(select => {
      const selecionado = select.value;
      select.innerHTML = opcoesItens(selecionado);
    });
    if (disponiveis && !document.querySelector('#form-saida-setor .saida-line')) adicionarLinhaSaida();
  }

  async function carregarSetores() {
    const select = document.getElementById('saida-setor');
    if (!select) return;
    const anterior = select.value;
    const { data, error } = await window.db
      .from('setores')
      .select('id, nome_setor')
      .not('nome_setor', 'is', null)
      .order('nome_setor');
    if (error) {
      select.innerHTML = '<option value="">Erro ao carregar setores</option>';
      mensagem('msg-saida', error.message, 'error');
      return;
    }
    setoresCache = data || [];
    select.innerHTML = '<option value="">Selecione o setor...</option>' + setoresCache.map(setor =>
      `<option value="${escapeHTML(setor.id)}">${escapeHTML(setor.nome_setor)}</option>`
    ).join('');
    if (anterior) select.value = anterior;
  }

  async function carregarMovimentacoes() {
    const tbody = document.getElementById('tabela-movimentos');
    const { data, error } = await window.db
      .from('movimentacoes_estoque')
      .select('id, tipo, quantidade, custo_total, observacao, created_at, pecas(codigo, nome), setores(nome_setor)')
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger py-4">Erro ao carregar movimentações.</td></tr>';
      return;
    }
    tbody.innerHTML = data?.length ? data.map(item => {
      const rotulo = item.tipo === 'entrada'
        ? (item.observacao?.includes('Devolução') ? 'Devolução' : 'Entrada')
        : (item.setores?.nome_setor ? 'Saída setor' : 'Liberada');
      const destino = item.tipo === 'entrada'
        ? 'Estoque'
        : (item.setores?.nome_setor ? `Setor · ${item.setores.nome_setor}` : 'Ordem de serviço');
      return `
      <tr>
        <td class="text-nowrap">${escapeHTML(new Date(item.created_at).toLocaleString('pt-BR'))}</td>
        <td><span class="badge ${item.tipo === 'entrada' ? 'stock-ok' : 'stock-low'}">${escapeHTML(rotulo)}</span></td>
        <td>${escapeHTML(item.pecas?.codigo || '')} · ${escapeHTML(item.pecas?.nome || 'Peça')}</td>
        <td>${escapeHTML(destino)}</td>
        <td>${Number(item.quantidade).toLocaleString('pt-BR')}</td>
        <td class="text-end">${moeda(item.custo_total)}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="6" class="text-center text-muted py-4">Nenhuma movimentação registrada.</td></tr>';
  }

  async function carregarCustosPorVeiculo() {
    const tbody = document.getElementById('tabela-custo-veiculo');
    const { data, error } = await window.db
      .from('itens_ordem_servico')
      .select('quantidade, quantidade_utilizada, custo_unitario, ordens_servico!inner(status, veiculos(placa, modelo))');
    if (error) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center text-danger py-4">Erro ao calcular custos por veículo.</td></tr>';
      return;
    }

    const totais = new Map();
    (data || []).forEach(movimento => {
      const ordem = movimento.ordens_servico;
      const veiculo = ordem?.veiculos;
      if (!veiculo) return;
      const nome = `${veiculo.placa} · ${veiculo.modelo}`;
      const total = totais.get(nome) || { real: 0, estimado: 0 };
      if (ordem.status === 'Concluída') {
        total.real += Number(movimento.quantidade_utilizada || 0) * Number(movimento.custo_unitario || 0);
      } else {
        total.estimado += Number(movimento.quantidade || 0) * Number(movimento.custo_unitario || 0);
      }
      totais.set(nome, total);
    });
    const linhas = [...totais.entries()].sort((a, b) => (b[1].real + b[1].estimado) - (a[1].real + a[1].estimado));
    tbody.innerHTML = linhas.length ? linhas.map(([veiculo, custos]) =>
      `<tr><td class="fw-bold">${escapeHTML(veiculo)}</td><td class="text-end fw-bold">${moeda(custos.real)}</td><td class="text-end fw-bold">${moeda(custos.estimado)}</td></tr>`
    ).join('') : '<tr><td colspan="3" class="text-center text-muted py-4">Ainda não há peças liberadas para ordens vinculadas a veículos.</td></tr>';
  }

  async function carregarCustosPorSetor() {
    const tbody = document.getElementById('tabela-custo-setor');
    if (!tbody) return;
    const { data, error } = await window.db
      .from('movimentacoes_estoque')
      .select('custo_total, setores(nome_setor)')
      .eq('tipo', 'saida')
      .not('setor_id', 'is', null);
    if (error) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center text-danger py-4">Erro ao calcular custos por setor.</td></tr>';
      return;
    }

    const totais = new Map();
    (data || []).forEach(movimento => {
      const nome = movimento.setores?.nome_setor?.trim() || 'Sem nome';
      const atual = totais.get(nome) || { saidas: 0, total: 0 };
      atual.saidas += 1;
      atual.total += Number(movimento.custo_total || 0);
      totais.set(nome, atual);
    });
    const linhas = [...totais.entries()].sort((a, b) => b[1].total - a[1].total);
    tbody.innerHTML = linhas.length ? linhas.map(([setor, dados]) =>
      `<tr><td class="fw-bold">${escapeHTML(setor)}</td><td class="text-end">${dados.saidas.toLocaleString('pt-BR')}</td><td class="text-end fw-bold">${moeda(dados.total)}</td></tr>`
    ).join('') : '<tr><td colspan="3" class="text-center text-muted py-4">Ainda não há saídas registradas para setores.</td></tr>';
    const rodape = document.getElementById('total-custo-setor');
    if (rodape) rodape.textContent = moeda(linhas.reduce((soma, [, dados]) => soma + dados.total, 0));
  }

  async function carregarOrdensLiberacao() {
    const containerPendentes = document.getElementById('lista-os-liberacao');
    const containerLiberadas = document.getElementById('lista-os-liberadas');
    if (!containerPendentes && !containerLiberadas) return;
    const [{ data: ordens, error: erroOrdens }] = await Promise.all([
      window.db.from('ordens_servico')
        .select('id, descricao, created_at, status, veiculos(placa, modelo), mecanico_id, mecanico_funcionario:funcionarios!ordens_servico_mecanico_id_fkey(nome_funcionario), ordens_servico_mecanicos(funcionario_id, especialidade, mecanico:funcionarios!ordens_servico_mecanicos_funcionario_id_fkey(nome_funcionario, cod_funcionario)), itens_ordem_servico(id, quantidade, quantidade_utilizada, pecas(codigo, nome, unidade))')
        .eq('status', 'Pendente')
        .order('created_at', { ascending: true })
    ]);

    if (erroOrdens) {
      const detalhes = `OS: ${erroOrdens.message}`;
      const erroHtml = `<p class="text-danger">Erro ao carregar dados: ${escapeHTML(detalhes)}</p>`;
      if (containerPendentes) containerPendentes.innerHTML = erroHtml;
      if (containerLiberadas) containerLiberadas.innerHTML = erroHtml;
      return;
    }

    const pecaOptions = pecasCache.filter(peca => Number(peca.saldo_estoque) > 0).map(peca =>
      `<option value="${escapeHTML(peca.id)}" data-saldo="${escapeHTML(peca.saldo_estoque)}">${escapeHTML(peca.codigo)} · ${escapeHTML(peca.nome)} (${Number(peca.saldo_estoque).toLocaleString('pt-BR')} ${escapeHTML(peca.unidade)})</option>`
    ).join('');

    const montarCard = (os) => {
      const placa = os.veiculos ? `${os.veiculos.placa} (${os.veiculos.modelo})` : 'Veículo não identificado';
      const itens = os.itens_ordem_servico || [];
      const itensHtml = itens.length ? itens.map(item =>
        `${escapeHTML(item.pecas?.nome || 'Peça')} × ${Number(item.quantidade).toLocaleString('pt-BR')} ${escapeHTML(item.pecas?.unidade || '')}`
      ).join('<br>') : 'Nenhuma peça liberada ainda.';
      const equipe = os.ordens_servico_mecanicos || [];
      const equipeHtml = equipe.length
        ? equipe.map(item => `<span class="badge text-bg-light border me-1 mb-1">${escapeHTML(item.mecanico?.nome_funcionario || 'Membro')} · ${escapeHTML(item.especialidade)}</span>`).join('')
        : '<span class="text-muted">Nenhum membro associado (a equipe será definida pela Manutenção).</span>';
      const dataAbertura = os.created_at ? new Date(os.created_at).toLocaleString('pt-BR') : '—';
      return `<article class="warehouse-release-card">
        <h3>${escapeHTML(placa)}</h3>
        <p class="small text-muted mb-1">OS #${escapeHTML(String(os.id).slice(-8))} · Aberta em ${escapeHTML(dataAbertura)}</p>
        <p class="small mb-2">${escapeHTML(os.descricao)}</p>
        <div class="small mb-2"><strong>Equipe:</strong><div>${equipeHtml}</div></div>
        <div class="warehouse-release-items"><strong>Peças liberadas</strong><br>${itensHtml}</div>
        <form class="warehouse-release-form" data-release-os="${escapeHTML(os.id)}">
          <label class="form-label">Peças para esta OS</label>
          <div class="release-lines d-flex flex-column gap-2"></div>
          <div class="d-flex gap-2 mt-2">
            <button type="button" class="btn btn-sm btn-outline-secondary btn-add-release" ${pecaOptions ? '' : 'disabled'}><i class="bi bi-plus-lg me-1"></i>Adicionar peça</button>
            <button type="submit" class="btn btn-sm btn-warehouse">Liberar peças</button>
          </div>
          <span class="form-feedback" aria-live="polite"></span>
        </form>
      </article>`;
    };

    const lista = ordens || [];
    const pendentes = lista.filter(os => !(os.itens_ordem_servico || []).length);
    const liberadas = lista.filter(os => (os.itens_ordem_servico || []).length);

    if (containerPendentes) {
      containerPendentes.innerHTML = pendentes.length
        ? pendentes.map(montarCard).join('')
        : '<p class="text-muted">Não há ordens pendentes aguardando separação de peças.</p>';
    }
    if (containerLiberadas) {
      containerLiberadas.innerHTML = liberadas.length
        ? liberadas.map(montarCard).join('')
        : '<p class="text-muted">Nenhuma ordem liberada aguardando confirmação da manutenção.</p>';
    }
    const atalhoPendentes = document.getElementById('atalho-os-pendentes');
    if (atalhoPendentes) atalhoPendentes.textContent = pendentes.length;
    const atalhoLiberadas = document.getElementById('atalho-os-liberadas');
    if (atalhoLiberadas) atalhoLiberadas.textContent = liberadas.length;
  }

  const dentroDasListasOS = (alvo) => alvo instanceof Element && !!alvo.closest('#lista-os-liberacao, #lista-os-liberadas');

  document.addEventListener('click', event => {
    if (!dentroDasListasOS(event.target)) return;
    const button = event.target.closest('.btn-add-release');
    if (!button) return;
    const linha = document.createElement('div');
    linha.className = 'row g-2 align-items-center release-line';
    const options = pecasCache.filter(peca => Number(peca.saldo_estoque) > 0).map(peca =>
      `<option value="${escapeHTML(peca.id)}" data-saldo="${escapeHTML(peca.saldo_estoque)}">${escapeHTML(peca.codigo)} · ${escapeHTML(peca.nome)} (${Number(peca.saldo_estoque).toLocaleString('pt-BR')})</option>`
    ).join('');
    linha.innerHTML = `<div class="col-7"><select class="form-select release-part" required><option value="">Selecione a peça...</option>${options}</select></div>
      <div class="col-4"><input class="form-control release-quantity" type="number" min="0.001" step="0.001" placeholder="Qtd." required></div>
      <div class="col-1"><button type="button" class="btn btn-outline-danger btn-sm remove-release" aria-label="Remover peça"><i class="bi bi-x-lg"></i></button></div>`;
    linha.querySelector('.remove-release').addEventListener('click', () => linha.remove());
    button.closest('form').querySelector('.release-lines').appendChild(linha);
  });

  document.addEventListener('submit', async event => {
    if (!dentroDasListasOS(event.target)) return;
    const form = event.target.closest('[data-release-os]');
    if (!form) return;
    event.preventDefault();
    const itens = [];
    for (const linha of form.querySelectorAll('.release-line')) {
      const select = linha.querySelector('.release-part');
      const quantidade = Number(linha.querySelector('.release-quantity').value);
      const saldo = Number(select.selectedOptions[0]?.dataset.saldo || 0);
      if (!select.value || !Number.isFinite(quantidade) || quantidade <= 0 || quantidade > saldo) {
        form.querySelector('.form-feedback').textContent = 'Informe peça e quantidade dentro do saldo disponível.';
        return;
      }
      itens.push({ peca_id: Number(select.value), quantidade });
    }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    form.querySelector('.form-feedback').textContent = '';
    const { error } = await window.db.rpc('registrar_saida_estoque_os', {
      p_ordem_id: form.dataset.releaseOs,
      p_mecanicos: [],
      p_itens: itens
    });
    if (error) {
      form.querySelector('.form-feedback').textContent = error.message;
      button.disabled = false;
      return;
    }
    await carregarPecas();
    await Promise.all([carregarMovimentacoes(), carregarOrdensLiberacao(), carregarCustosPorVeiculo(), carregarCustosPorSetor()]);
  });

  function aplicarFiltro() {
    const termo = document.getElementById('filtro-pecas').value.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('#tabela-pecas tr[data-peca-busca]').forEach(linha => {
      linha.hidden = !linha.dataset.pecaBusca.includes(termo);
    });
  }

  document.getElementById('form-peca').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = document.getElementById('btn-cadastrar-peca');
    button.disabled = true;
    mensagem('msg-peca', '', '');
    const { error } = await window.db.from('pecas').insert({
      codigo: document.getElementById('peca-codigo').value.trim(),
      nome: document.getElementById('peca-nome').value.trim(),
      unidade: document.getElementById('peca-unidade').value,
      estoque_minimo: Number(document.getElementById('peca-minimo').value),
      descricao: document.getElementById('peca-descricao').value.trim() || null
    });
    if (error) mensagem('msg-peca', error.message, 'error');
    else {
      event.target.reset();
      document.getElementById('peca-minimo').value = '0';
      mensagem('msg-peca', 'Peça cadastrada.', 'success');
      await carregarPecas();
    }
    button.disabled = false;
  });

  // Mostra o nome do arquivo selecionado
  document.getElementById('entrada-nf')?.addEventListener('change', (e) => {
    const nome = e.target.files?.[0]?.name || '';
    document.getElementById('entrada-nf-nome').textContent = nome;
  });

  function opcoesEntradaItens() {
    return '<option value="">Selecione a peça...</option>' + pecasCache.map(peca =>
      `<option value="${escapeHTML(peca.id)}">${escapeHTML(peca.codigo)} · ${escapeHTML(peca.nome)} (${Number(peca.saldo_estoque).toLocaleString('pt-BR')} ${escapeHTML(peca.unidade)})</option>`
    ).join('');
  }

  function adicionarLinhaEntrada() {
    const container = document.querySelector('#form-entrada .entrada-lines');
    const linha = document.createElement('div');
    linha.className = 'row g-2 align-items-center entrada-line';
    linha.innerHTML = `<div class="col-md-6"><select class="form-select entrada-peca" required>${opcoesEntradaItens()}</select></div>
      <div class="col-md-3"><input class="form-control entrada-quantidade" type="number" min="0.001" step="0.001" placeholder="Qtd." required></div>
      <div class="col-md-2"><input class="form-control entrada-custo" type="number" min="0" step="0.0001" placeholder="Custo un." required></div>
      <div class="col-md-1 text-end"><button type="button" class="btn btn-outline-danger btn-sm remove-entrada" aria-label="Remover peça"><i class="bi bi-x-lg"></i></button></div>`;
    linha.querySelector('.remove-entrada').addEventListener('click', () => linha.remove());
    container.appendChild(linha);
  }

  document.getElementById('btn-add-entrada-item')?.addEventListener('click', adicionarLinhaEntrada);
  adicionarLinhaEntrada();

  document.getElementById('form-entrada').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = document.getElementById('btn-registrar-entrada');
    button.disabled = true;
    mensagem('msg-entrada', '', '');

    const itens = [];
    for (const linha of event.target.querySelectorAll('.entrada-line')) {
      const pecaId = Number(linha.querySelector('.entrada-peca').value);
      const quantidade = Number(linha.querySelector('.entrada-quantidade').value);
      const custo = Number(linha.querySelector('.entrada-custo').value);
      if (!pecaId || !Number.isFinite(quantidade) || quantidade <= 0 || !Number.isFinite(custo) || custo < 0) {
        mensagem('msg-entrada', 'Preencha peça, quantidade e custo de cada item.', 'error');
        button.disabled = false;
        return;
      }
      itens.push({ peca_id: pecaId, quantidade, custo_unitario: custo });
    }
    if (!itens.length) {
      mensagem('msg-entrada', 'Adicione ao menos uma peça à nota.', 'error');
      button.disabled = false;
      return;
    }

    const arquivo = document.getElementById('entrada-nf').files?.[0];
    if (!arquivo) {
      mensagem('msg-entrada', 'Selecione a nota fiscal para continuar.', 'error');
      button.disabled = false;
      return;
    }
    if (arquivo.size > 10 * 1024 * 1024) {
      mensagem('msg-entrada', 'O arquivo deve ter no máximo 10MB.', 'error');
      button.disabled = false;
      return;
    }
    const ext = (arquivo.name.split('.').pop() || '').toLowerCase();
    if (!['pdf','jpg','jpeg','png'].includes(ext)) {
      mensagem('msg-entrada', 'Formato inválido. Use PDF, JPG ou PNG.', 'error');
      button.disabled = false;
      return;
    }

    const fornecedor = document.getElementById('entrada-fornecedor').value.trim();
    const numeroNf = document.getElementById('entrada-numero-nf').value.trim();
    const dataNota = document.getElementById('entrada-data').value || null;
    const condicao = document.getElementById('entrada-condicao').value || null;
    const observacao = document.getElementById('entrada-observacao').value.trim();

    // 1) Cria a nota + itens + movimentacoes
    const { data: notaId, error } = await window.db.rpc('registrar_entrada_estoque_lote', {
      p_fornecedor: fornecedor || null,
      p_numero_nf: numeroNf || null,
      p_data_nota: dataNota,
      p_observacao: observacao || null,
      p_itens: itens
    });
    if (error) {
      mensagem('msg-entrada', error.message, 'error');
      button.disabled = false;
      return;
    }

    // 1.1) Grava a condicao de pagamento (a_vista / a_prazo)
    if (condicao) {
      await window.db.rpc('definir_condicao_nota', { p_nota_id: notaId, p_condicao: condicao });
    }

    // 2) Upload único do PDF (Storage exige chave ASCII: remover acentos)
    const nomeSeguro = arquivo.name
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._ -]+/g, '_');
    const caminho = `notas/${notaId}/${Date.now()}-${nomeSeguro}`;
    const { error: erroUpload } = await window.db.storage
      .from('notas-fiscais')
      .upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
    if (erroUpload) {
      mensagem('msg-entrada', 'Entrada registrada, mas falha ao enviar NF: ' + erroUpload.message, 'error');
      button.disabled = false;
      return;
    }

    // 3) Vincula o arquivo à nota
    const { error: erroArquivo } = await window.db.rpc('definir_arquivo_nota', {
      p_nota_id: notaId,
      p_storage_path: caminho,
      p_arquivo_nome: arquivo.name
    });
    if (erroArquivo) {
      mensagem('msg-entrada', 'Entrada e NF enviadas, mas falha ao vincular arquivo: ' + erroArquivo.message, 'error');
    } else {
      event.target.reset();
      document.getElementById('entrada-nf-nome').textContent = '';
      document.querySelector('#form-entrada .entrada-lines').innerHTML = '';
      adicionarLinhaEntrada();
      mensagem('msg-entrada', 'Nota registrada com os itens e arquivo enviados.', 'success');
      await Promise.all([carregarPecas(), carregarMovimentacoes(), carregarCustosPorVeiculo(), carregarCustosPorSetor()]);
    }
    button.disabled = false;
  });

  document.getElementById('btn-add-saida-item').addEventListener('click', adicionarLinhaSaida);

  document.getElementById('form-saida-setor').addEventListener('submit', async (event) => {
    event.preventDefault();
    const setorId = document.getElementById('saida-setor').value;
    if (!setorId) {
      mensagem('msg-saida', 'Selecione o setor de destino.', 'error');
      return;
    }
    const itens = [];
    for (const linha of event.target.querySelectorAll('.saida-line')) {
      const select = linha.querySelector('.saida-item');
      const quantidade = Number(linha.querySelector('.saida-quantity').value);
      const saldo = Number(select.selectedOptions[0]?.dataset.saldo || 0);
      if (!select.value || !Number.isFinite(quantidade) || quantidade <= 0 || quantidade > saldo) {
        mensagem('msg-saida', 'Informe item e quantidade dentro do saldo disponível.', 'error');
        return;
      }
      itens.push({ peca_id: Number(select.value), quantidade });
    }
    if (!itens.length) {
      mensagem('msg-saida', 'Adicione pelo menos um item à saída.', 'error');
      return;
    }
    const button = document.getElementById('btn-registrar-saida');
    button.disabled = true;
    mensagem('msg-saida', '', '');
    const { error } = await window.db.rpc('registrar_saida_estoque_setor', {
      p_setor_id: setorId,
      p_itens: itens,
      p_observacao: document.getElementById('saida-observacao').value.trim() || null
    });
    if (error) {
      mensagem('msg-saida', error.message, 'error');
      button.disabled = false;
      return;
    }
    event.target.querySelectorAll('.saida-line').forEach(linha => linha.remove());
    document.getElementById('saida-observacao').value = '';
    await Promise.all([carregarPecas(), carregarMovimentacoes(), carregarCustosPorSetor()]);
    mensagem('msg-saida', 'Saída registrada para o setor.', 'success');
    button.disabled = false;
  });

  document.getElementById('btn-novo-setor').addEventListener('click', async () => {
    const button = document.getElementById('btn-novo-setor');
    const input = document.getElementById('novo-setor');
    const nome = input.value.trim();
    if (!nome) {
      mensagem('msg-setor', 'Informe o nome do setor.', 'error');
      return;
    }
    button.disabled = true;
    mensagem('msg-setor', '', '');
    const { data, error } = await window.db.rpc('criar_setor', { p_nome: nome });
    if (error) mensagem('msg-setor', error.message, 'error');
    else {
      input.value = '';
      await carregarSetores();
      document.getElementById('saida-setor').value = String(data);
      mensagem('msg-setor', `Setor "${nome}" disponível.`, 'success');
    }
    button.disabled = false;
  });

  // ---------- Relatórios ----------
  const dataBR = (v) => v ? new Date(v).toLocaleDateString('pt-BR') : '—';

  function popularCategoriasEntradas(linhas) {
    const sel = document.getElementById('rel-entradas-categoria');
    if (!sel) return;
    const atual = sel.value;
    const cats = [...new Set(linhas.map(r => (r.categoria || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    sel.innerHTML = '<option value="">Todas</option>' + cats.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    if (atual && cats.includes(atual)) sel.value = atual;
    const dl = document.getElementById('categorias-list');
    if (dl) dl.innerHTML = cats.map(c => `<option value="${escapeHTML(c)}"></option>`).join('');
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
    if (error) { tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">${escapeHTML(error.message)}</td></tr>`; return; }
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
      const badge = devolucao ? 'stock-low' : 'stock-ok';
      return `<tr>
        <td class="text-nowrap">${escapeHTML(dataBR(r.data))}</td>
        <td><span class="badge ${badge}">${escapeHTML(r.tipo)}</span></td>
        <td>${escapeHTML(r.peca)}</td>
        <td>${podeEditarCategoria && r.peca_id
          ? `<span class="cat-view" role="button" tabindex="0" data-peca-id="${r.peca_id}" data-valor="${escapeHTML(r.categoria || '')}" title="Clique para editar a categoria">${r.categoria ? escapeHTML(r.categoria) : '<span class="text-muted fst-italic">Definir categoria</span>'}</span>`
          : escapeHTML(r.categoria || '—')}</td>
        <td class="text-end">${Number(r.quantidade).toLocaleString('pt-BR')}</td>
        <td class="text-end">${moeda(r.custo_unitario)}</td>
        <td class="text-end fw-bold">${moeda(r.custo_total)}</td>
        <td>${escapeHTML(r.usuario)}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="8" class="text-center text-muted py-4">Nenhuma entrada no período para o tipo selecionado.</td></tr>';
  }

  async function carregarRelParadas() {
    const tbody = document.getElementById('tabela-rel-paradas');
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">Carregando...</td></tr>';
    const dias = Number(document.getElementById('rel-paradas-dias').value) || 90;
    const { data, error } = await window.db.rpc('relatorio_pecas_paradas', { p_dias: dias });
    if (error) { tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-4">${escapeHTML(error.message)}</td></tr>`; return; }
    tbody.innerHTML = data?.length ? data.map(r => `<tr>
        <td>${escapeHTML(r.peca)}</td>
        <td class="text-end">${Number(r.saldo).toLocaleString('pt-BR')}</td>
        <td class="text-end">${r.ultima_saida ? escapeHTML(dataBR(r.ultima_saida)) : 'Nunca'}</td>
        <td class="text-end">${r.dias_parado >= 99999 ? '—' : Number(r.dias_parado).toLocaleString('pt-BR')}</td>
        <td class="text-end fw-bold">${moeda(r.valor_parado)}</td>
      </tr>`).join('') : '<tr><td colspan="5" class="text-center text-muted py-4">Nenhuma peça parada no critério.</td></tr>';
  }

  async function carregarRelABC() {
    const tbody = document.getElementById('tabela-rel-abc');
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Carregando...</td></tr>';
    const { data, error } = await window.db.from('pecas').select('codigo, nome, saldo_estoque, custo_medio').eq('ativo', true);
    if (error) { tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">${escapeHTML(error.message)}</td></tr>`; return; }
    const itens = (data || []).map(p => ({ nome: `${p.codigo} · ${p.nome}`, saldo: Number(p.saldo_estoque), valor: Number(p.saldo_estoque) * Number(p.custo_medio) }))
      .filter(i => i.valor > 0).sort((a, b) => b.valor - a.valor);
    const total = itens.reduce((s, i) => s + i.valor, 0);
    let acumulado = 0;
    tbody.innerHTML = itens.length ? itens.map(i => {
      const pct = total ? (i.valor / total) * 100 : 0;
      acumulado += pct;
      const classe = acumulado <= 80 ? 'A' : acumulado <= 95 ? 'B' : 'C';
      const badge = classe === 'A' ? 'stock-low' : classe === 'B' ? 'stock-ok' : 'bg-secondary';
      return `<tr>
          <td><span class="badge ${badge}">${classe}</span></td>
          <td>${escapeHTML(i.nome)}</td>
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
    if (e1) tbodySetor.innerHTML = `<tr><td colspan="3" class="text-center text-danger py-4">${escapeHTML(e1.message)}</td></tr>`;
    else tbodySetor.innerHTML = setores?.length ? setores.map(s => `<tr><td class="fw-bold">${escapeHTML(s.setor)}</td><td class="text-end">${Number(s.saidas).toLocaleString('pt-BR')}</td><td class="text-end fw-bold">${moeda(s.total)}</td></tr>`).join('') : '<tr><td colspan="3" class="text-center text-muted py-4">Sem saídas no período.</td></tr>';
    if (e2) tbodyMes.innerHTML = `<tr><td colspan="2" class="text-center text-danger py-4">${escapeHTML(e2.message)}</td></tr>`;
    else tbodyMes.innerHTML = meses?.length ? meses.map(m => `<tr><td>${escapeHTML(m.mes)}</td><td class="text-end fw-bold">${moeda(m.total)}</td></tr>`).join('') : '<tr><td colspan="2" class="text-center text-muted py-4">Sem dados.</td></tr>';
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

  document.getElementById('filtro-pecas').addEventListener('input', aplicarFiltro);
  document.getElementById('btn-sair').addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  const cargas = [carregarPecas(), carregarMovimentacoes(), carregarCustosPorVeiculo(), carregarCustosPorSetor(), carregarSetores()];
  await Promise.all(cargas);
  await carregarOrdensLiberacao();
})();
