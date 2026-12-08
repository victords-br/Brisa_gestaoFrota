// ============================================
// DASHBOARD
// ============================================
(async function () {
  console.log('🟢 dashboard.js iniciado');

  // ---- Espera o Supabase estar disponível ----
  let tentativas = 0;
  while (!window.db && tentativas < 50) {
    await new Promise(r => setTimeout(r, 100));
    tentativas++;
  }

  if (!window.db) {
    console.error('❌ Supabase não ficou disponível.');
    return;
  }

  // ---- Verifica sessão ----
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

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  console.log('✅ Dashboard iniciado para:', session.user.email);

  // ---- Equipe de manutenção (função de oficina) ----
  let usuariosCache = [];
  let funcionariosCache = [];
  let funcoesCache = [];

  const rotuloFuncionario = (funcionario) => `${funcionario.nome_funcionario} (${funcionario.cod_funcionario})`;

  function mensagem(id, texto, tipo) {
    const elemento = document.getElementById(id);
    if (!elemento) return;
    elemento.textContent = texto;
    elemento.className = `form-feedback ${tipo ? `is-${tipo}` : ''}`;
  }

  function atualizarOpcoesUsuarios() {
    const selectUsuario = document.getElementById('usuario-vinculo');
    const selectFuncionario = document.getElementById('funcionario-mecanico');
    if (!selectUsuario || !selectFuncionario) return;
    const funcionarioId = selectFuncionario.value;
    const funcionarioSelecionado = funcionariosCache.find(item => item.id === funcionarioId);
    const desejado = funcionarioSelecionado?.user_id || '';
    const vinculos = new Map(funcionariosCache.filter(funcionario => funcionario.user_id).map(funcionario => [funcionario.user_id, funcionario]));
    selectUsuario.innerHTML = '<option value="">Sem vínculo</option>' + usuariosCache.map(usuario => {
      const dono = vinculos.get(usuario.id);
      const sufixo = dono && dono.id !== funcionarioId ? ` • vinculado a ${dono.nome_funcionario}` : '';
      return `<option value="${escapeHTML(usuario.id)}">${escapeHTML(usuario.nome)} (${escapeHTML(usuario.role)})${escapeHTML(sufixo)}</option>`;
    }).join('');
    selectUsuario.value = desejado;
  }

  function aplicarSelecaoFuncionario() {
    const busca = document.getElementById('funcionario-mecanico-busca');
    const funcionarioId = document.getElementById('funcionario-mecanico');
    if (!busca || !funcionarioId) return;
    const termo = busca.value.trim().toLocaleLowerCase('pt-BR');
    const funcionario = funcionariosCache.find(item =>
      rotuloFuncionario(item).toLocaleLowerCase('pt-BR') === termo
    );
    funcionarioId.value = funcionario?.id || '';
    const selectFuncao = document.getElementById('funcao-oficina');
    if (selectFuncao) selectFuncao.value = funcionario?.funcao_id || '';
    atualizarOpcoesUsuarios();
  }

  async function carregarFuncoes() {
    const select = document.getElementById('funcao-oficina');
    if (!select) return;
    const anterior = select.value;
    const { data, error } = await window.db
      .from('funcoes_oficina')
      .select('id, nome')
      .eq('ativo', true)
      .order('nome');
    if (error) { mensagem('msg-mecanico', error.message, 'error'); return; }
    funcoesCache = data || [];
    select.innerHTML = '<option value="">Sem função (fora da manutenção)</option>' + funcoesCache.map(funcao =>
      `<option value="${escapeHTML(funcao.id)}">${escapeHTML(funcao.nome)}</option>`
    ).join('');
    if (anterior) select.value = anterior;
  }

  async function carregarUsuarios() {
    const select = document.getElementById('usuario-vinculo');
    if (!select) return;
    const { data, error } = await window.db.rpc('listar_usuarios_app');
    if (error) {
      select.innerHTML = '<option value="">Erro ao carregar usuários</option>';
      mensagem('msg-vinculo', error.message, 'error');
      return;
    }
    usuariosCache = data || [];
    atualizarOpcoesUsuarios();
  }

  async function carregarFuncionarios() {
    const busca = document.getElementById('funcionario-mecanico-busca');
    const funcionarioId = document.getElementById('funcionario-mecanico');
    const lista = document.getElementById('funcionarios-oficina-lista');
    if (!busca || !funcionarioId || !lista) return;
    const anterior = funcionarioId.value;
    const { data, error } = await window.db
      .from('funcionarios')
      .select('id, cod_funcionario, nome_funcionario, funcao_id, user_id')
      .order('nome_funcionario');
    if (error) {
      busca.placeholder = 'Erro ao carregar funcionários';
      mensagem('msg-mecanico', error.message, 'error');
      return;
    }
    funcionariosCache = data || [];
    lista.innerHTML = funcionariosCache.map(funcionario =>
      `<option value="${escapeHTML(rotuloFuncionario(funcionario))}"></option>`
    ).join('');
    busca.oninput = aplicarSelecaoFuncionario;
    busca.onchange = aplicarSelecaoFuncionario;
    const selecionado = funcionariosCache.find(item => item.id === anterior);
    busca.value = selecionado ? rotuloFuncionario(selecionado) : '';
    funcionarioId.value = selecionado?.id || '';
    aplicarSelecaoFuncionario();
  }

  document.getElementById('form-mecanico')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = document.getElementById('btn-salvar-mecanico');
    const funcionarioId = document.getElementById('funcionario-mecanico').value;
    if (!funcionarioId) {
      mensagem('msg-mecanico', 'Digite e selecione um funcionário cadastrado na lista.', 'error');
      document.getElementById('funcionario-mecanico-busca').focus();
      return;
    }
    const funcaoSelecionada = document.getElementById('funcao-oficina').value;
    button.disabled = true;
    mensagem('msg-mecanico', '', '');
    const { error } = await window.db.rpc('definir_funcionario_funcao', {
      p_funcionario_id: funcionarioId,
      p_funcao_id: funcaoSelecionada ? Number(funcaoSelecionada) : null
    });
    if (error) mensagem('msg-mecanico', error.message, 'error');
    else { mensagem('msg-mecanico', 'Função atualizada.', 'success'); await carregarFuncionarios(); }
    button.disabled = false;
  });

  document.getElementById('btn-nova-funcao')?.addEventListener('click', async () => {
    const button = document.getElementById('btn-nova-funcao');
    const input = document.getElementById('nova-funcao');
    const nome = input.value.trim();
    if (!nome) { mensagem('msg-funcao', 'Informe o nome da função.', 'error'); return; }
    button.disabled = true;
    mensagem('msg-funcao', '', '');
    const { data, error } = await window.db.rpc('criar_funcao_oficina', { p_nome: nome });
    if (error) mensagem('msg-funcao', error.message, 'error');
    else {
      input.value = '';
      await carregarFuncoes();
      document.getElementById('funcao-oficina').value = String(data);
      mensagem('msg-funcao', `Função "${nome}" disponível. Selecione o funcionário e clique em Salvar.`, 'success');
    }
    button.disabled = false;
  });

  document.getElementById('btn-vincular-usuario')?.addEventListener('click', async () => {
    const button = document.getElementById('btn-vincular-usuario');
    const funcionarioId = document.getElementById('funcionario-mecanico').value;
    if (!funcionarioId) { mensagem('msg-vinculo', 'Selecione um funcionário acima.', 'error'); return; }
    button.disabled = true;
    mensagem('msg-vinculo', '', '');
    const { error } = await window.db.rpc('definir_funcionario_vinculo', {
      p_funcionario_id: funcionarioId,
      p_user_id: document.getElementById('usuario-vinculo').value || null
    });
    if (error) mensagem('msg-vinculo', error.message, 'error');
    else { mensagem('msg-vinculo', 'Vínculo atualizado.', 'success'); await carregarFuncionarios(); }
    button.disabled = false;
  });

  async function carregarEquipe() {
    const cargas = [carregarFuncoes()];
    if (perfil.role === 'admin') {
      document.getElementById('bloco-vinculo-usuario')?.classList.remove('d-none');
      cargas.push(carregarUsuarios());
    }
    cargas.push(carregarFuncionarios());
    await Promise.all(cargas);
  }

  // ---- KPIs (Ordens de Serviço) ----
  async function carregarKPIs() {
    const { data: osList, error } = await window.db
      .from('ordens_servico')
      .select('*, veiculos(placa)');

    if (error || !osList) {
      console.error('Erro ao carregar KPIs de OS:', error);
      return;
    }

    const totalOS = osList.length;
    const pendentesOS = osList.filter(o => o.status !== 'Concluída').length;
    const concluidasOS = osList.filter(o => o.status === 'Concluída').length;

    // Calcular veículo com mais OS
    const contagemVeiculos = {};
    osList.forEach(o => {
      const placa = o.veiculos?.placa || o.veiculo || 'Desconhecido';
      contagemVeiculos[placa] = (contagemVeiculos[placa] || 0) + 1;
    });

    let veiculoMaisProblematico = '—';
    let maxOS = 0;
    for (const [placa, qtd] of Object.entries(contagemVeiculos)) {
      if (qtd > maxOS) {
        maxOS = qtd;
        veiculoMaisProblematico = placa;
      }
    }

    document.getElementById('kpi-total').textContent = totalOS;
    document.getElementById('kpi-ok').textContent = pendentesOS;
    document.getElementById('kpi-naook').textContent = concluidasOS;
    document.getElementById('kpi-veiculo').textContent = veiculoMaisProblematico;
  }

  // ---- Logout ----
  document.getElementById('btn-sair').addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  // ---- Start ----
  // ---- Tabela de Manutenção / Ordens de Serviço ----
  async function carregarOrdensServicoManutencao() {
    const tbody = document.getElementById('tabela-manutencao-os');
    if (!tbody) return;

    const { data, error } = await window.db
      .from('ordens_servico')
      .select('*, veiculos(placa, modelo), grupo_problemas(nome), motorista:funcionarios!fk_ordens_servico_funcionario(cod_funcionario, nome_funcionario), mecanico_funcionario:funcionarios!ordens_servico_mecanico_id_fkey(nome_funcionario), ordens_servico_mecanicos(funcionario_id, especialidade, horas_trabalhadas, mecanico:funcionarios!ordens_servico_mecanicos_funcionario_id_fkey(nome_funcionario)), itens_ordem_servico(id, quantidade, quantidade_utilizada, custo_unitario, pecas(nome, unidade))')
      .order('created_at', { ascending: false });

    if (error) {
      console.error(error);
      tbody.innerHTML = `<p class="ops-empty text-danger">Erro ao carregar ordens de serviço: ${escapeHTML(error.message)}</p>`;
      return;
    }

    if (!data || data.length === 0) {
      tbody.innerHTML = '<p class="ops-empty">Nenhuma ordem de serviço registrada.</p>';
      return;
    }

    tbody.innerHTML = data.map(os => {
      const dataF = new Date(os.created_at).toLocaleString('pt-BR');
      const veiculoStr = os.veiculos ? `${os.veiculos.placa} (${os.veiculos.modelo})` : '—';
      const motorista = os.motorista
        ? `${os.motorista.nome_funcionario} (${os.motorista.cod_funcionario})`
        : os.motorista_nome || '—';
      const grupoNome = os.grupo_problemas ? os.grupo_problemas.nome : (os.grupo || 'Geral');
      const isConcluida = os.status === 'Concluída';
      const prioridade = os.prioridade || 'Normal';
      const itens = os.itens_ordem_servico || [];
      const equipe = os.ordens_servico_mecanicos || [];
      const custoPecas = itens.reduce((total, item) => {
        const quantidadeCobrada = isConcluida ? item.quantidade_utilizada : item.quantidade;
        return total + Number(quantidadeCobrada || 0) * Number(item.custo_unitario || 0);
      }, 0);
      const itensHtml = itens.length
        ? `${itens.map(item => `${escapeHTML(item.pecas?.nome || 'Peça')} · liberada ${Number(item.quantidade).toLocaleString('pt-BR')} ${escapeHTML(item.pecas?.unidade || '')}${isConcluida ? ` · usada ${Number(item.quantidade_utilizada || 0).toLocaleString('pt-BR')}` : ' · uso a confirmar'}`).join('<br>')}<br><strong>${isConcluida ? 'Custo real das peças' : 'Custo estimado das peças liberadas'}: ${custoPecas.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>`
        : '—';
      const dataConclusao = os.data_conclusao ? new Date(os.data_conclusao).toLocaleString('pt-BR') : '—';
      const mecanicoNome = equipe.length
        ? equipe.map(item => {
          const horas = Number(item.horas_trabalhadas || 0);
          const detalheHoras = isConcluida
            ? ` · ${horas.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`
            : '';
          return `${item.mecanico?.nome_funcionario || 'Mecânico'} (${item.especialidade}${detalheHoras})`;
        }).join(', ')
        : os.mecanico_funcionario?.nome_funcionario || os.mecanico || '—';
      const horasTrabalhadas = equipe.reduce((total, item) => total + Number(item.horas_trabalhadas || 0), 0);
      const status = os.status || 'Pendente';
      const busca = `${veiculoStr} ${motorista} ${grupoNome} ${os.descricao}`.toLocaleLowerCase('pt-BR');

      let acoesHtml = '';
      if (status === 'Pendente') {
        acoesHtml = `
          <button class="btn btn-sm btn-success fw-bold btn-tratar-os" data-id="${escapeHTML(os.id)}" data-placa="${escapeHTML(os.veiculos?.placa || '')}">
            <i class="bi bi-check2-circle me-1"></i> Tratar OS
          </button>
        `;
      }

      return `
        <article class="ops-card ${isConcluida ? 'is-complete' : status === 'Pendente' ? 'is-pending' : ''} ${prioridade.includes('Imediata') || prioridade.includes('Urgente') ? 'is-urgent' : ''}"
          data-status="${escapeHTML(status)}" data-search="${escapeHTML(busca)}">
          <header class="ops-card-header">
            <span class="ops-card-reference">OS #${escapeHTML(String(os.id).slice(-8))}</span>
            <span class="ops-card-badges">
              <span class="badge ${isConcluida ? 'bg-success' : status === 'Pendente' ? 'bg-warning text-dark' : 'bg-secondary'}">${escapeHTML(status)}</span>
              <span class="badge ${prioridade.includes('Imediata') || prioridade.includes('Urgente') ? 'bg-danger' : 'bg-light text-dark border'}">${escapeHTML(prioridade)}</span>
            </span>
          </header>
          <div class="ops-card-vehicle">
            <span class="ops-card-vehicle-icon"><i class="bi bi-truck-front"></i></span>
            <div><span class="ops-card-vehicle-label">Veículo</span><strong>${escapeHTML(veiculoStr)}</strong></div>
            <time class="ops-card-time">${escapeHTML(dataF)}</time>
          </div>
          <div class="ops-card-facts">
            <div class="ops-card-fact"><span class="ops-card-label">Motorista</span><strong>${escapeHTML(motorista)}</strong></div>
            <div class="ops-card-fact"><span class="ops-card-label">Grupo</span><strong>${escapeHTML(grupoNome)}</strong></div>
            <div class="ops-card-fact"><span class="ops-card-label">Equipe</span><strong>${escapeHTML(mecanicoNome)}</strong></div>
            <div class="ops-card-fact"><span class="ops-card-label">Horas trabalhadas</span><strong>${isConcluida ? `${horasTrabalhadas.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h` : 'A calcular ao concluir'}</strong></div>
          </div>
          <p class="ops-card-description">${escapeHTML(os.descricao)}</p>
          <div class="ops-card-parts"><span class="ops-card-label">Peças e custo</span>${itensHtml}</div>
          <footer class="ops-card-footer">
            <small>${isConcluida ? `Concluída ${escapeHTML(dataConclusao)} · Equipe: ${escapeHTML(mecanicoNome)}` : 'Aguardando tratamento da manutenção'}</small>
            ${acoesHtml}
          </footer>
        </article>
      `;
    }).join('');
    aplicarFiltrosOrdens();
  }

  function aplicarFiltrosOrdens() {
    const statusSelecionado = document.querySelector('[data-os-status].active')?.dataset.osStatus || 'Todas';
    const termo = document.getElementById('filtro-os').value.trim().toLocaleLowerCase('pt-BR');
    document.querySelectorAll('#tabela-manutencao-os .ops-card').forEach(card => {
      card.hidden = (statusSelecionado !== 'Todas' && card.dataset.status !== statusSelecionado)
        || !card.dataset.search.includes(termo);
    });
  }

  document.querySelectorAll('[data-os-status]').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-os-status]').forEach(filter => {
        const active = filter === button;
        filter.classList.toggle('active', active);
        filter.setAttribute('aria-pressed', String(active));
      });
      aplicarFiltrosOrdens();
    });
  });
  document.getElementById('filtro-os').addEventListener('input', aplicarFiltrosOrdens);

  document.getElementById('tabela-manutencao-os').addEventListener('click', (event) => {
    const button = event.target.closest('.btn-tratar-os');
    if (button) window.abrirModalEquipeOS(button.dataset.id, button.dataset.placa);
  });

  // Função global para abrir modal de associação de equipe à OS (passo 1)
  window.abrirModalEquipeOS = async function(osId, placa) {
    const modalAntigo = document.getElementById('modal-equipe-os');
    if (modalAntigo) modalAntigo.remove();

    // Carrega a OS (equipe já associada) + lista de mecânicos
    const [{ data: ordem, error: erroOS }, { data: mecanicos, error: erroMecanicos }] = await Promise.all([
      window.db.from('ordens_servico')
        .select('descricao, ordens_servico_mecanicos(funcionario_id, especialidade), itens_ordem_servico(id, quantidade, pecas(nome, unidade))')
        .eq('id', osId)
        .single(),
      window.db.from('funcionarios')
        .select('id, cod_funcionario, nome_funcionario, funcoes_oficina(nome)')
        .not('funcao_id', 'is', null)
        .order('nome_funcionario')
    ]);

    if (erroOS) { alert('Não foi possível carregar a OS: ' + erroOS.message); return; }
    if (erroMecanicos) { alert('Não foi possível carregar a equipe: ' + erroMecanicos.message); return; }

    const equipe = ordem.ordens_servico_mecanicos || [];
    const itens = ordem.itens_ordem_servico || [];

    const mecanicoOptions = (mecanicos || []).map(m =>
      `<option value="${escapeHTML(m.id)}" data-especialidade="${escapeHTML(m.funcoes_oficina?.nome || '')}">${escapeHTML(m.nome_funcionario)} (${escapeHTML(m.cod_funcionario)})</option>`
    ).join('');

    const linhasEquipe = equipe.length
      ? equipe.map(item => `
          <div class="row g-2 align-items-end equipe-line mb-2">
            <div class="col-7"><label class="form-label small">Membro da equipe</label><select class="form-select equipe-mecanico" required><option value="">Selecione...</option>${mecanicoOptions}</select></div>
            <div class="col-4"><label class="form-label small">Especialidade</label><input class="form-control equipe-especialidade" maxlength="80" required value="${escapeHTML(item.especialidade)}" placeholder="Ex.: Eletricista"></div>
            <div class="col-1"><button type="button" class="btn btn-outline-danger btn-sm remove-equipe" aria-label="Remover"><i class="bi bi-x-lg"></i></button></div>
          </div>`)
      : `
          <div class="row g-2 align-items-end equipe-line mb-2">
            <div class="col-7"><label class="form-label small">Membro da equipe</label><select class="form-select equipe-mecanico" required><option value="">Selecione...</option>${mecanicoOptions}</select></div>
            <div class="col-4"><label class="form-label small">Especialidade</label><input class="form-control equipe-especialidade" maxlength="80" required placeholder="Ex.: Eletricista"></div>
            <div class="col-1"><button type="button" class="btn btn-outline-danger btn-sm remove-equipe" aria-label="Remover"><i class="bi bi-x-lg"></i></button></div>
          </div>`;

    const pecasExistentesHtml = itens.length
      ? `<div class="mb-3"><small class="text-muted">Peças liberadas pelo Almoxarifado para esta OS:</small><div class="mt-1">${itens.map(item => `<span class="badge text-bg-light border me-1 mb-1">${escapeHTML(item.pecas?.nome || 'Peça')} × ${Number(item.quantidade).toLocaleString('pt-BR')} ${escapeHTML(item.pecas?.unidade || '')}</span>`).join('')}</div></div>`
      : `<div class="mb-3"><small class="text-muted">Nenhuma peça liberada ainda. O Almoxarifado libera as peças para esta OS.</small></div>`;

    const modalHtml = `
      <div class="modal fade" id="modal-equipe-os" tabindex="-1">
        <div class="modal-dialog">
          <div class="modal-content">
            <div class="modal-header bg-primary text-white">
              <h5 class="modal-title"><i class="bi bi-people me-2"></i>Associar equipe à OS — Veículo ${escapeHTML(placa)}</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body">
              <p class="small text-muted">${escapeHTML(ordem.descricao || '')}</p>
              <form id="form-equipe-os">
                <div class="mb-3">
                  <label class="form-label fw-bold">Equipe (mínimo 1 membro)</label>
                  <div id="equipe-lines">${linhasEquipe}</div>
                  <button type="button" class="btn btn-sm btn-outline-secondary" id="btn-add-equipe"><i class="bi bi-plus-lg me-1"></i>Adicionar membro</button>
                </div>
                ${pecasExistentesHtml}
                <div id="equipe-feedback" class="form-feedback" aria-live="polite"></div>
                <button type="submit" class="btn btn-primary w-100 fw-bold mt-3" id="btn-salvar-equipe">Salvar equipe</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
    const modalEl = document.getElementById('modal-equipe-os');
    const modalBS = new bootstrap.Modal(modalEl);
    modalBS.show();

    // Pré-seleciona mecânicos já associados
    equipe.forEach((item, index) => {
      const select = modalEl.querySelectorAll('.equipe-mecanico')[index];
      if (select) select.value = item.funcionario_id;
    });

    // Auto-preenche especialidade ao selecionar mecânico
    modalEl.addEventListener('change', (event) => {
      const select = event.target.closest('.equipe-mecanico');
      if (!select) return;
      const especialidade = select.selectedOptions[0]?.dataset.especialidade || '';
      if (especialidade) select.closest('.equipe-line').querySelector('.equipe-especialidade').value = especialidade;
    });

    // Adicionar membro
    modalEl.querySelector('#btn-add-equipe').addEventListener('click', () => {
      const base = modalEl.querySelector('.equipe-line');
      const linha = base.cloneNode(true);
      linha.querySelector('.equipe-mecanico').value = '';
      linha.querySelector('.equipe-especialidade').value = '';
      modalEl.querySelector('#equipe-lines').appendChild(linha);
    });

    // Remover linha de membro da equipe (mantém pelo menos 1)
    modalEl.addEventListener('click', (event) => {
      const removeBtn = event.target.closest('.remove-equipe');
      if (!removeBtn) return;
      const linha = removeBtn.closest('.equipe-line');
      if (!linha) return;
      const totalEquipe = modalEl.querySelectorAll('#equipe-lines .equipe-line').length;
      if (totalEquipe > 1) linha.remove();
    });

    // Submit: salva apenas a equipe (peças são liberadas pelo Almoxarifado)
    modalEl.querySelector('#form-equipe-os').addEventListener('submit', async (e) => {
      e.preventDefault();
      const feedback = modalEl.querySelector('#equipe-feedback');
      feedback.textContent = '';
      feedback.className = 'form-feedback';

      const linhasEquipe = [...modalEl.querySelectorAll('.equipe-line')];
      const mecanicos = linhasEquipe.map(linha => ({
        funcionario_id: linha.querySelector('.equipe-mecanico').value,
        especialidade: linha.querySelector('.equipe-especialidade').value.trim()
      }));
      if (mecanicos.some(item => !item.funcionario_id || !item.especialidade)) {
        feedback.textContent = 'Selecione cada membro e informe sua especialidade.';
        feedback.className = 'form-feedback is-error';
        return;
      }
      if (new Set(mecanicos.map(item => item.funcionario_id)).size !== mecanicos.length) {
        feedback.textContent = 'Não repita o mesmo membro na equipe.';
        feedback.className = 'form-feedback is-error';
        return;
      }

      const botao = modalEl.querySelector('#btn-salvar-equipe');
      botao.disabled = true;
      botao.textContent = 'Salvando...';

      const { error } = await window.db.rpc('registrar_saida_estoque_os', {
        p_ordem_id: osId,
        p_mecanicos: mecanicos,
        p_itens: []
      });

      if (error) {
        feedback.textContent = error.message;
        feedback.className = 'form-feedback is-error';
        botao.disabled = false;
        botao.textContent = 'Salvar equipe';
        return;
      }

      modalBS.hide();
      carregarOrdensServicoManutencao();
      carregarKPIs();
      // Abre o modal de conclusão (horas + confirmação de peças)
      window.abrirModalConcluirOS(osId, placa);
    });
  };

  // Função global para abrir modal de conclusão de OS
  window.abrirModalConcluirOS = async function(osId, placa) {
    const modalAntigo = document.getElementById('modal-concluir-os');
    if (modalAntigo) modalAntigo.remove();

    const { data: ordem, error } = await window.db
      .from('ordens_servico')
      .select('mecanico_id, mecanico_funcionario:funcionarios!ordens_servico_mecanico_id_fkey(nome_funcionario), ordens_servico_mecanicos(funcionario_id, especialidade, inicio_em, fim_em, mecanico:funcionarios!ordens_servico_mecanicos_funcionario_id_fkey(nome_funcionario)), itens_ordem_servico(id, quantidade, quantidade_utilizada, custo_unitario, pecas(nome, unidade))')
      .eq('id', osId)
      .single();
    if (error) {
      alert('Não foi possível carregar as peças liberadas para esta OS: ' + error.message);
      return;
    }
    const equipe = ordem.ordens_servico_mecanicos || [];
    if (!equipe.length) {
      alert('Associe a equipe à OS antes de concluir. Clique em "Tratar OS" para definir a equipe.');
      return;
    }

    const itensLiberados = ordem.itens_ordem_servico || [];
    const itensHtml = itensLiberados.length ? itensLiberados.map(item => `
      <div class="row g-2 align-items-center mb-2 linha-confirmacao-peca" data-item-id="${escapeHTML(item.id)}">
        <div class="col-7"><strong>${escapeHTML(item.pecas?.nome || 'Peça')}</strong><small class="d-block text-muted">Liberada: ${Number(item.quantidade).toLocaleString('pt-BR')} ${escapeHTML(item.pecas?.unidade || '')}</small></div>
        <div class="col-5"><label class="visually-hidden" for="usada-${escapeHTML(item.id)}">Quantidade utilizada</label><input id="usada-${escapeHTML(item.id)}" class="form-control quantidade-utilizada" type="number" min="0" max="${escapeHTML(item.quantidade)}" step="0.001" required placeholder="Qtd. utilizada" aria-label="Quantidade utilizada"></div>
      </div>`).join('') : '<p class="text-muted mb-0">Nenhuma peça liberada para esta OS. Ela será concluída sem consumo de peças.</p>';
    const dataLocal = (valor) => {
      if (!valor) return '';
      const data = new Date(valor);
      data.setMinutes(data.getMinutes() - data.getTimezoneOffset());
      return data.toISOString().slice(0, 16);
    };
    const equipeHtml = equipe.map(item => `
      <div class="border rounded p-2 mb-2 linha-horas-mecanico" data-mecanico-id="${escapeHTML(item.funcionario_id)}">
        <strong>${escapeHTML(item.mecanico?.nome_funcionario || 'Mecânico')}</strong>
        <span class="text-muted"> · ${escapeHTML(item.especialidade)}</span>
        <div class="row g-2 mt-1">
          <div class="col-6"><label class="form-label small">Início</label><input class="form-control inicio-mecanico" type="datetime-local" required value="${escapeHTML(dataLocal(item.inicio_em))}"></div>
          <div class="col-6"><label class="form-label small">Fim</label><input class="form-control fim-mecanico" type="datetime-local" required value="${escapeHTML(dataLocal(item.fim_em))}"></div>
        </div>
        <small class="text-muted horas-mecanico-preview">Informe o início e o fim.</small>
      </div>`).join('');

    const modalHtml = `
      <div class="modal fade" id="modal-concluir-os" tabindex="-1">
        <div class="modal-dialog">
          <div class="modal-content">
            <div class="modal-header bg-success text-white">
              <h5 class="modal-title"><i class="bi bi-tools me-2"></i>Concluir OS — Veículo ${escapeHTML(placa)}</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body">
              <form id="form-concluir-os">
                <div class="mb-3">
                  <label class="form-label fw-bold">1. Confirmar quantidade utilizada das peças</label>
                  <p class="small text-muted">Informe a quantidade utilizada de cada peça liberada. Use 0 quando a peça não foi consumida — o restante volta ao estoque. Este passo é obrigatório para concluir a OS.</p>
                  <div id="itens-pecas-os">${itensHtml}</div>
                </div>
                <div class="mb-3">
                  <span class="form-label fw-bold d-block">2. Equipe e horas trabalhadas</span>
                  <p class="small text-muted">Informe o horário de início e fim de cada membro. As horas são calculadas individualmente e somadas na OS.</p>
                  <div id="equipe-horas-os">${equipeHtml}</div>
                  <strong>Total da equipe: <span id="total-horas-equipe">0,00 h</span></strong>
                </div>
                <div class="mb-3">
                  <label class="form-label fw-bold">Observações do Reparo</label>
                  <textarea class="form-control" id="mecanico-obs" rows="3" placeholder="Peças trocadas, serviço realizado..."></textarea>
                </div>
                <button type="submit" class="btn btn-success w-100 fw-bold mt-3" id="btn-concluir-os">Confirmar uso e concluir OS</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
    const modalEl = document.getElementById('modal-concluir-os');
    const modalBS = new bootstrap.Modal(modalEl);
    modalBS.show();

    const atualizarHoras = () => {
      let total = 0;
      modalEl.querySelectorAll('.linha-horas-mecanico').forEach(linha => {
        const inicio = linha.querySelector('.inicio-mecanico').value;
        const fim = linha.querySelector('.fim-mecanico').value;
        const preview = linha.querySelector('.horas-mecanico-preview');
        if (!inicio || !fim || new Date(fim) <= new Date(inicio)) {
          preview.textContent = inicio && fim ? 'O fim deve ser depois do início.' : 'Informe o início e o fim.';
          return;
        }
        const horas = (new Date(fim) - new Date(inicio)) / 3600000;
        total += horas;
        preview.textContent = `${horas.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h trabalhadas`;
      });
      document.getElementById('total-horas-equipe').textContent = `${total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`;
    };
    modalEl.querySelectorAll('.inicio-mecanico, .fim-mecanico').forEach(input => input.addEventListener('input', atualizarHoras));
    atualizarHoras();

    modalEl.querySelector('#form-concluir-os').addEventListener('submit', async (e) => {
      e.preventDefault();
      const obs = document.getElementById('mecanico-obs').value.trim();
      const itens = [...modalEl.querySelectorAll('#itens-pecas-os .linha-confirmacao-peca')].map(linha => {
        const campo = linha.querySelector('.quantidade-utilizada');
        return {
          item_id: Number(linha.dataset.itemId),
          quantidade_utilizada: campo.value.trim()
        };
      });
      for (const item of itens) {
        const linha = modalEl.querySelector(`[data-item-id="${item.item_id}"]`);
        const campo = linha.querySelector('.quantidade-utilizada');
        const limite = Number(campo.max);
        const valor = Number(item.quantidade_utilizada);
        if (item.quantidade_utilizada === '' || !Number.isFinite(valor) || valor < 0 || valor > limite) {
          alert('Confirme a quantidade utilizada de cada peça liberada (informe 0 se não houve consumo). A OS só é concluída com as peças conferidas e as horas do mecânico informadas.');
          campo.focus();
          return;
        }
        item.quantidade_utilizada = valor;
      }
      const mecanicos = [...modalEl.querySelectorAll('.linha-horas-mecanico')].map(linha => {
        const inicio = linha.querySelector('.inicio-mecanico').value;
        const fim = linha.querySelector('.fim-mecanico').value;
        return {
          funcionario_id: linha.dataset.mecanicoId,
          inicio_em: inicio && Number.isFinite(new Date(inicio).getTime()) ? new Date(inicio).toISOString() : '',
          fim_em: fim && Number.isFinite(new Date(fim).getTime()) ? new Date(fim).toISOString() : ''
        };
      });
      if (mecanicos.some(item => !item.inicio_em || !item.fim_em || new Date(item.fim_em) <= new Date(item.inicio_em))) {
        alert('Informe horários válidos para todos os mecânicos. O fim deve ser depois do início.');
        return;
      }

      const botao = document.getElementById('btn-concluir-os');
      botao.disabled = true;
      botao.textContent = 'Confirmando uso e concluindo...';
      const { error } = await window.db.rpc('finalizar_ordem_servico', {
        p_ordem_id: osId,
        p_obs: obs,
        p_itens: itens,
        p_mecanicos: mecanicos
      });

      if (error) {
        alert('Erro ao concluir OS: ' + error.message);
        botao.disabled = false;
        botao.textContent = 'Confirmar uso e concluir OS';
        return;
      }

      modalBS.hide();
      carregarOrdensServicoManutencao();
      carregarKPIs();
    });
  };

  // ---- Geração de PDF ----
  async function gerarPdfOS(tipoFiltro) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape' });

    const titulo = tipoFiltro === 'Concluída' ? 'Relatório de Ordens de Serviço - Concluídas' : 'Relatório de Ordens de Serviço - Pendentes';
    const corCabecalho = tipoFiltro === 'Concluída' ? [40, 167, 69] : [255, 193, 7];

    const { data, error } = await window.db
      .from('ordens_servico')
      .select('*, veiculos(placa, modelo), grupo_problemas(nome), motorista:funcionarios!fk_ordens_servico_funcionario(cod_funcionario, nome_funcionario)')
      .eq('status', tipoFiltro)
      .order('created_at', { ascending: false });

    if (error) {
      alert('Erro ao carregar dados para o PDF: ' + error.message);
      return;
    }

    if (!data || data.length === 0) {
      alert(`Nenhuma Ordem de Serviço encontrada com o status "${tipoFiltro}".`);
      return;
    }

    // Cabeçalho no PDF
    doc.setFontSize(16);
    doc.setTextColor(40, 40, 40);
    doc.text(titulo, 14, 18);
    
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, 14, 25);

    const corpoTabela = data.map(os => {
      const dataF = new Date(os.created_at).toLocaleString('pt-BR');
      const veiculoStr = os.veiculos ? `${os.veiculos.placa} (${os.veiculos.modelo})` : '—';
      const motoristaNome = os.motorista
        ? `${os.motorista.nome_funcionario} (${os.motorista.cod_funcionario})`
        : os.motorista_nome || '—';
      const grupoNome = os.grupo_problemas ? os.grupo_problemas.nome : (os.grupo || 'Geral');

      if (tipoFiltro === 'Concluída') {
        const dataFim = os.data_conclusao ? new Date(os.data_conclusao).toLocaleString('pt-BR') : '—';
        return [
          dataF,
          veiculoStr,
          motoristaNome,
          grupoNome,
          os.prioridade,
          os.descricao,
          os.mecanico || '—',
          dataFim
        ];
      } else {
        return [
          dataF,
          veiculoStr,
          motoristaNome,
          grupoNome,
          os.prioridade,
          os.descricao
        ];
      }
    });

    const colunas = tipoFiltro === 'Concluída' 
      ? ['Data/Hora', 'Veículo', 'Motorista', 'Grupo', 'Prioridade', 'Problema', 'Mecânico', 'Data Conclusão']
      : ['Data/Hora', 'Veículo', 'Motorista', 'Grupo', 'Prioridade', 'Problema'];

    doc.autoTable({
      startY: 32,
      head: [colunas],
      body: corpoTabela,
      theme: 'grid',
      headStyles: { fillColor: corCabecalho, textColor: tipoFiltro === 'Concluída' ? 255 : 40 },
      styles: { fontSize: 9, cellPadding: 4 }
    });

    doc.save(`os_${tipoFiltro.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.pdf`);
  }

  document.getElementById('btn-pdf-pendentes').addEventListener('click', () => gerarPdfOS('Pendente'));
  document.getElementById('btn-pdf-concluidas').addEventListener('click', () => gerarPdfOS('Concluída'));

  carregarKPIs();
  carregarOrdensServicoManutencao();
  carregarEquipe();
})();
