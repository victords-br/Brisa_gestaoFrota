// ============================================
// MAPA DE ABASTECIMENTO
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
  if (!['admin', 'manutencao', 'frentista'].includes(perfil?.role)) {
    window.location.replace(
      perfil?.role === 'porteiro' ? 'portaria.html'
        : perfil?.role === 'rh' ? 'notas-fiscais.html'
          : 'index.html'
    );
    return;
  }

  if (perfil.role === 'frentista') {
    document.getElementById('btn-nav-almoxarifado')?.classList.add('d-none');
    document.getElementById('btn-nav-manutencao')?.classList.add('d-none');
  }

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const numero = (value, casas = 0) => Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  const hojeISO = (data) => {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const dia = String(data.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
  };
  const formatarData = (iso) => {
    if (!iso) return '—';
    const [ano, mes, dia] = String(iso).slice(0, 10).split('-');
    return ano && mes && dia ? `${dia}/${mes}/${ano}` : iso;
  };

  let veiculosCache = [];
  let funcionariosCache = [];
  let linhasCache = [];
  let limite = 100;
  let totalRegistros = 0;

  function mensagem(texto, tipo) {
    const elemento = document.getElementById('msg-abastecimento');
    elemento.textContent = texto;
    elemento.className = `form-feedback ${tipo ? `is-${tipo}` : ''}`;
  }

  function rotuloVeiculo(veiculo) {
    return veiculo ? `${veiculo.placa} — ${veiculo.modelo}` : 'Veículo';
  }

  function nomeMotorista(funcionario) {
    return funcionario ? `${funcionario.nome_funcionario} (${funcionario.cod_funcionario})` : '';
  }

  function veiculoPorId(id) {
    return veiculosCache.find(veiculo => Number(veiculo.id) === Number(id));
  }

  // ---------- Combos ----------
  async function carregarCombos() {
    const [{ data: veiculos, error: erroVeiculos }, { data: funcionarios }, { data: linhas }] = await Promise.all([
      window.db.from('veiculos').select('id, placa, modelo').order('placa'),
      window.db.from('funcionarios').select('id, cod_funcionario, nome_funcionario').order('nome_funcionario'),
      window.db.from('linhas').select('id, nome').order('id')
    ]);

    if (erroVeiculos) {
      mensagem('Erro ao carregar veículos. Confira a migração e as permissões no Supabase.', 'erro');
    }

    veiculosCache = veiculos || [];
    funcionariosCache = funcionarios || [];
    linhasCache = linhas || [];

    const opcoesVeiculo = veiculosCache.map(veiculo =>
      `<option value="${escapeHTML(veiculo.id)}">${escapeHTML(rotuloVeiculo(veiculo))}</option>`
    ).join('');
    document.getElementById('abast-veiculo').innerHTML =
      '<option value="">Selecione o veículo...</option>' + opcoesVeiculo;
    document.getElementById('filtro-veiculo').innerHTML =
      '<option value="">Todos</option>' + opcoesVeiculo;

    const opcoesLinha = linhasCache.map(linha =>
      `<option value="${escapeHTML(linha.id)}">${escapeHTML(linha.nome || `Linha ${linha.id}`)}</option>`
    ).join('');
    document.getElementById('abast-linha').innerHTML =
      '<option value="">Sem linha</option>' + opcoesLinha;
    document.getElementById('filtro-linha').innerHTML =
      '<option value="">Todas</option>' + opcoesLinha;
  }

  // ---------- Combo pesquisável de motorista ----------
  const motoristaInput = document.getElementById('abast-motorista');
  const motoristaDropdown = document.getElementById('motorista-dropdown');
  const motoristaIdInput = document.getElementById('abast-func-id');
  const btnLimparMotorista = document.getElementById('btn-limpar-motorista');
  let motoristaIndiceAtivo = -1;

  function fecharDropdownMotoristas() {
    motoristaDropdown.classList.add('d-none');
    motoristaIndiceAtivo = -1;
  }

  function selecionarMotorista(funcionario) {
    motoristaInput.value = funcionario.nome_funcionario;
    motoristaIdInput.value = funcionario.id;
    btnLimparMotorista.classList.remove('d-none');
    fecharDropdownMotoristas();
  }

  function limparMotorista() {
    motoristaInput.value = '';
    motoristaIdInput.value = '';
    btnLimparMotorista.classList.add('d-none');
    fecharDropdownMotoristas();
  }

  function filtrarMotoristas() {
    const termo = motoristaInput.value.trim().toLowerCase();
    const lista = funcionariosCache.filter(funcionario =>
      funcionario.nome_funcionario.toLowerCase().includes(termo) ||
      String(funcionario.cod_funcionario).includes(termo)
    ).slice(0, 30);

    if (!lista.length) {
      motoristaDropdown.innerHTML = '<div class="motorista-empty">Nenhum motorista encontrado.</div>';
    } else {
      motoristaDropdown.innerHTML = lista.map((funcionario, indice) =>
        `<div class="motorista-option${indice === motoristaIndiceAtivo ? ' active' : ''}" data-indice="${indice}">
          <span class="m-nome">${escapeHTML(funcionario.nome_funcionario)}</span>
          <span class="m-cod">Cód. ${funcionario.cod_funcionario}</span>
        </div>`
      ).join('');
      motoristaDropdown.querySelectorAll('.motorista-option').forEach(item => {
        item.addEventListener('mousedown', (event) => {
          event.preventDefault();
          selecionarMotorista(lista[Number(item.dataset.indice)]);
        });
      });
    }
    motoristaDropdown.classList.remove('d-none');
  }

  motoristaInput.addEventListener('focus', filtrarMotoristas);
  motoristaInput.addEventListener('input', () => {
    motoristaIdInput.value = '';
    btnLimparMotorista.classList.add('d-none');
    motoristaIndiceAtivo = -1;
    filtrarMotoristas();
  });
  motoristaInput.addEventListener('keydown', (event) => {
    const opcoes = motoristaDropdown.querySelectorAll('.motorista-option');
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!opcoes.length) return;
      motoristaIndiceAtivo = (motoristaIndiceAtivo + 1) % opcoes.length;
      opcoes.forEach((item, i) => item.classList.toggle('active', i === motoristaIndiceAtivo));
      opcoes[motoristaIndiceAtivo].scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!opcoes.length) return;
      motoristaIndiceAtivo = motoristaIndiceAtivo <= 0 ? opcoes.length - 1 : motoristaIndiceAtivo - 1;
      opcoes.forEach((item, i) => item.classList.toggle('active', i === motoristaIndiceAtivo));
      opcoes[motoristaIndiceAtivo].scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && motoristaIndiceAtivo >= 0) {
      event.preventDefault();
      const lista = motoristaDropdown.querySelectorAll('.motorista-option');
      if (lista[motoristaIndiceAtivo]) lista[motoristaIndiceAtivo].dispatchEvent(new MouseEvent('mousedown'));
    } else if (event.key === 'Escape') {
      fecharDropdownMotoristas();
    }
  });

  btnLimparMotorista.addEventListener('click', limparMotorista);

  document.addEventListener('click', (event) => {
    if (!document.getElementById('motorista-combo').contains(event.target)) {
      fecharDropdownMotoristas();
    }
  });

  function resolverMotorista() {
    const id = motoristaIdInput.value;
    return { id: id || null };
  }

  // ---------- Prévia de consumo ----------
  function atualizarPreview() {
    const kmIni = Number(document.getElementById('abast-km-ini').value);
    const kmFim = Number(document.getElementById('abast-km-fim').value);
    const litros = Number(document.getElementById('abast-litros').value);
    const preview = document.getElementById('abast-preview');
    if (!(kmFim > 0) || !(kmIni >= 0) || !(litros > 0) || kmFim < kmIni) {
      preview.textContent = 'Informe km inicial, km final e litros para ver o consumo.';
      return;
    }
    const rodados = kmFim - kmIni;
    preview.textContent = `Rodados: ${numero(rodados, 1)} km · Consumo: ${numero(rodados / litros, 2)} km/l`;
  }

  // ---------- Km inicial automático (último km_fim do veículo) ----------
  async function carregarKmInicialDoVeiculo() {
    const id = document.getElementById('abast-id').value;
    if (id) return; // não sobrescreve ao editar
    const veiculoId = document.getElementById('abast-veiculo').value;
    const kmIniInput = document.getElementById('abast-km-ini');
    if (!veiculoId) {
      kmIniInput.value = '';
      atualizarPreview();
      return;
    }
    const dataRef = document.getElementById('abast-data').value;
    let consulta = window.db
      .from('mapa_abastecimento')
      .select('km_fim')
      .eq('veiculo_id', Number(veiculoId));
    if (dataRef) {
      consulta = consulta.lte('data', dataRef);
    }
    const { data, error } = await consulta
      .order('data', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error && data?.km_fim != null) {
      kmIniInput.value = data.km_fim;
    } else {
      kmIniInput.value = '';
    }
    atualizarPreview();
  }

  // ---------- Indicadores reativos ao filtro ----------
  async function carregarKpis() {
    const query = window.db
      .from('mapa_abastecimento')
      .select('km_ini, km_fim, qtd_litros, veiculo_id')
      .limit(10000);
    const { data, error } = await aplicarFiltros(query);
    const registros = error ? [] : (data || []);

    let litros = 0;
    let km = 0;
    const veiculos = new Set();
    registros.forEach((registro) => {
      const l = Number(registro.qtd_litros || 0);
      const rodados = Number(registro.km_fim) - Number(registro.km_ini);
      litros += l;
      if (rodados > 0) km += rodados;
      if (registro.veiculo_id != null) veiculos.add(Number(registro.veiculo_id));
    });

    const n = registros.length;
    document.getElementById('kpi-abastecimentos').textContent = numero(n);
    document.getElementById('kpi-litros').textContent = numero(litros);
    document.getElementById('kpi-km').textContent = numero(km);
    document.getElementById('kpi-consumo').textContent = litros > 0 ? `${numero(km / litros, 2)} km/l` : '—';
    document.getElementById('kpi-veiculos').textContent = numero(veiculos.size);
    document.getElementById('kpi-media-litros').textContent = n > 0 ? numero(litros / n, 1) : '—';
    document.getElementById('kpi-media-km').textContent = n > 0 ? numero(km / n, 1) : '—';
    document.getElementById('kpi-litros-100').textContent = km > 0 ? numero((litros / km) * 100, 2) : '—';
  }

  // ---------- Lista ----------
  function aplicarFiltros(query) {
    const veiculo = document.getElementById('filtro-veiculo').value;
    const linha = document.getElementById('filtro-linha').value;
    const tipo = document.getElementById('filtro-tipo').value;
    const de = document.getElementById('filtro-data-de').value;
    const ate = document.getElementById('filtro-data-ate').value;
    if (veiculo) query = query.eq('veiculo_id', Number(veiculo));
    if (linha) query = query.eq('linha_id', Number(linha));
    if (tipo) query = query.eq('tipo_abastecimento', tipo);
    if (de) query = query.gte('data', de);
    if (ate) query = query.lte('data', ate);
    return query;
  }

  async function carregarLista() {
    const tbody = document.getElementById('lista-abastecimentos');
    const query = window.db
      .from('mapa_abastecimento')
      .select('id, data, horario, km_ini, km_fim, qtd_litros, tipo_abastecimento, veiculo_id, func_id, linha_id, funcionarios(nome_funcionario, cod_funcionario), linhas(nome)', { count: 'exact' });

    const { data, error, count } = await aplicarFiltros(query)
      .order('data', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .range(0, limite - 1);

    if (error) {
      tbody.innerHTML = '<tr><td colspan="12" class="text-center text-danger py-4">Erro ao carregar abastecimentos. Confira a migração e as permissões no Supabase.</td></tr>';
      document.getElementById('contador-abastecimentos').textContent = '';
      return;
    }

    totalRegistros = count || 0;
    const registros = data || [];
    document.getElementById('btn-carregar-mais').classList.toggle('d-none', registros.length >= totalRegistros);
    document.getElementById('contador-abastecimentos').textContent = totalRegistros
      ? `Mostrando ${numero(registros.length)} de ${numero(totalRegistros)}`
      : '';

    tbody.innerHTML = registros.length ? registros.map((registro) => {
      const veiculo = registro.veiculos || veiculoPorId(registro.veiculo_id);
      const rodados = Number(registro.km_fim) - Number(registro.km_ini);
      const litros = Number(registro.qtd_litros);
      const consumo = litros > 0 && rodados > 0 ? rodados / litros : null;
      return `<tr>
        <td>${escapeHTML(formatarData(registro.data))}</td>
        <td>${escapeHTML(registro.horario || '—')}</td>
        <td class="fw-bold">${escapeHTML(veiculo?.placa || `#${registro.veiculo_id}`)}</td>
        <td>${escapeHTML(nomeMotorista(registro.funcionarios) || '—')}</td>
        <td>${escapeHTML(registro.linhas?.nome || '—')}</td>
        <td class="text-end">${numero(registro.km_ini, 1)}</td>
        <td class="text-end">${numero(registro.km_fim, 1)}</td>
        <td class="text-end">${rodados > 0 ? numero(rodados, 1) : '—'}</td>
        <td class="text-end">${numero(litros)}</td>
        <td class="text-end">${consumo ? numero(consumo, 2) : '—'}</td>
        <td>${escapeHTML(registro.tipo_abastecimento || '—')}</td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-secondary me-1" type="button" data-editar="${escapeHTML(registro.id)}" title="Editar"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-danger" type="button" data-excluir="${escapeHTML(registro.id)}" title="Excluir"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`;
    }).join('') : '<tr><td colspan="12" class="text-center text-muted py-4">Nenhum abastecimento encontrado.</td></tr>';
  }

  // ---------- Formulário ----------
  function limparFormulario() {
    document.getElementById('form-abastecimento').reset();
    document.getElementById('abast-id').value = '';
    document.getElementById('abast-tipo').value = 'DIESEL S10';
    limparMotorista();
    document.getElementById('titulo-form-abastecimento').textContent = 'Novo abastecimento';
    document.getElementById('btn-salvar-abastecimento').innerHTML = '<i class="bi bi-plus-lg me-1"></i>Cadastrar abastecimento';
    document.getElementById('btn-cancelar-edicao').classList.add('d-none');
    atualizarPreview();
  }

  function preencherFormulario(registro) {
    document.getElementById('abast-id').value = registro.id;
    document.getElementById('abast-data').value = registro.data ? String(registro.data).slice(0, 10) : '';
    document.getElementById('abast-horario').value = /^\d{2}:\d{2}/.test(registro.horario || '') ? registro.horario.slice(0, 5) : '';
    document.getElementById('abast-veiculo').value = registro.veiculo_id ?? '';
    if (registro.funcionarios) {
      motoristaInput.value = registro.funcionarios.nome_funcionario;
      motoristaIdInput.value = registro.func_id;
      btnLimparMotorista.classList.remove('d-none');
    } else {
      limparMotorista();
    }
    document.getElementById('abast-linha').value = registro.linha_id ?? '';
    document.getElementById('abast-tipo').value = ['GASOLINA', 'DIESEL S10', 'DIESEL S500'].includes(registro.tipo_abastecimento)
      ? registro.tipo_abastecimento
      : 'DIESEL S10';
    document.getElementById('abast-km-ini').value = registro.km_ini;
    document.getElementById('abast-km-fim').value = registro.km_fim;
    document.getElementById('abast-litros').value = registro.qtd_litros;
    document.getElementById('titulo-form-abastecimento').textContent = 'Editar abastecimento';
    document.getElementById('btn-salvar-abastecimento').innerHTML = '<i class="bi bi-check-lg me-1"></i>Salvar alterações';
    document.getElementById('btn-cancelar-edicao').classList.remove('d-none');
    atualizarPreview();
    document.getElementById('form-abastecimento').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function buscarRegistro(id) {
    const { data, error } = await window.db
      .from('mapa_abastecimento')
      .select('id, data, horario, km_ini, km_fim, qtd_litros, tipo_abastecimento, veiculo_id, func_id, linha_id, funcionarios(nome_funcionario, cod_funcionario)')
      .eq('id', id)
      .single();
    return error ? null : data;
  }

  // ---------- Eventos ----------
  document.getElementById('form-abastecimento').addEventListener('submit', async (event) => {
    event.preventDefault();
    const botao = document.getElementById('btn-salvar-abastecimento');
    const id = document.getElementById('abast-id').value;

    const motorista = resolverMotorista();

    const kmIni = Number(document.getElementById('abast-km-ini').value);
    const kmFim = Number(document.getElementById('abast-km-fim').value);
    const litros = Number(document.getElementById('abast-litros').value);
    if (kmFim < kmIni) {
      mensagem('O km final não pode ser menor que o km inicial.', 'erro');
      return;
    }
    if (litros <= 0) {
      mensagem('Informe uma quantidade de litros maior que zero.', 'erro');
      return;
    }

    const linha = document.getElementById('abast-linha').value;
    const payload = {
      data: document.getElementById('abast-data').value || null,
      horario: document.getElementById('abast-horario').value || null,
      veiculo_id: Number(document.getElementById('abast-veiculo').value),
      func_id: motorista.id,
      linha_id: linha ? Number(linha) : null,
      km_ini: kmIni,
      km_fim: kmFim,
      qtd_litros: litros,
      tipo_abastecimento: document.getElementById('abast-tipo').value
    };

    botao.disabled = true;
    const resposta = id
      ? await window.db.from('mapa_abastecimento').update(payload).eq('id', id)
      : await window.db.from('mapa_abastecimento').insert(payload);
    botao.disabled = false;

    if (resposta.error) {
      mensagem(`Erro ao salvar: ${resposta.error.message}`, 'erro');
      return;
    }

    mensagem(id ? 'Abastecimento atualizado.' : 'Abastecimento cadastrado.', 'sucesso');
    limparFormulario();
    await Promise.all([carregarLista(), carregarKpis()]);
  });

  document.getElementById('btn-cancelar-edicao').addEventListener('click', () => {
    limparFormulario();
    mensagem('', '');
  });

  document.getElementById('lista-abastecimentos').addEventListener('click', async (event) => {
    const editar = event.target.closest('[data-editar]');
    if (editar) {
      const registro = await buscarRegistro(editar.dataset.editar);
      if (registro) preencherFormulario(registro);
      return;
    }
    const excluir = event.target.closest('[data-excluir]');
    if (excluir) {
      if (!confirm('Excluir este abastecimento? Esta ação não pode ser desfeita.')) return;
      const { error } = await window.db.from('mapa_abastecimento').delete().eq('id', excluir.dataset.excluir);
      if (error) {
        mensagem(`Erro ao excluir: ${error.message}`, 'erro');
        return;
      }
      await Promise.all([carregarLista(), carregarKpis()]);
    }
  });

  document.getElementById('form-filtros').addEventListener('change', () => {
    limite = 100;
    Promise.all([carregarLista(), carregarKpis()]);
  });
  document.getElementById('form-filtros').addEventListener('submit', (event) => event.preventDefault());

  document.getElementById('btn-limpar-filtros').addEventListener('click', () => {
    document.getElementById('form-filtros').reset();
    limite = 100;
    Promise.all([carregarLista(), carregarKpis()]);
  });

  document.getElementById('btn-carregar-mais').addEventListener('click', () => {
    limite += 100;
    carregarLista();
  });

  ['abast-km-ini', 'abast-km-fim', 'abast-litros'].forEach(id => {
    document.getElementById(id).addEventListener('input', atualizarPreview);
  });

  document.getElementById('abast-veiculo').addEventListener('change', carregarKmInicialDoVeiculo);
  document.getElementById('abast-data').addEventListener('change', carregarKmInicialDoVeiculo);

  document.getElementById('btn-sair').addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  await carregarCombos();
  await Promise.all([carregarLista(), carregarKpis()]);
})();
