// ============================================
// CONTROLE DE COMBUSTÍVEL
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

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  const formatarMoeda = (valor) =>
    Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const formatarLitros = (valor) =>
    Number(valor || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

  const hoje = new Date().toISOString().slice(0, 10);
  document.getElementById('comb-data').value = hoje;

  // Cálculo automático do valor total
  const atualizarTotal = () => {
    const litros = Number(document.getElementById('comb-litros').value) || 0;
    const valor = Number(document.getElementById('comb-valor').value) || 0;
    document.getElementById('comb-total').value = formatarMoeda(litros * valor);
  };
  document.getElementById('comb-litros').addEventListener('input', atualizarTotal);
  document.getElementById('comb-valor').addEventListener('input', atualizarTotal);

  // Carregar saldo dos tanques
  async function carregarSaldo() {
    const { data: saldos, error } = await window.db
      .from('combustivel_saldo')
      .select('tipo_combustivel, saldo_atual, total_gasto, total_entrado, total_consumido');

    if (error) {
      console.error('Erro ao carregar saldo:', error.message);
      return;
    }

    const s10 = saldos.find(s => s.tipo_combustivel === 'DIESEL S10');
    const s500 = saldos.find(s => s.tipo_combustivel === 'DIESEL S500');

    document.getElementById('kpi-saldo-s10').textContent =
      `${formatarLitros(s10?.saldo_atual || 0)} L`;
    document.getElementById('kpi-saldo-s500').textContent =
      `${formatarLitros(s500?.saldo_atual || 0)} L`;

    // Gasto no mês corrente
    const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const { data: entradasMes, error: erroMes } = await window.db
      .from('combustivel_entradas')
      .select('valor_total')
      .gte('data_entrada', inicioMes);

    if (!erroMes) {
      const totalMes = entradasMes.reduce((soma, e) => soma + Number(e.valor_total || 0), 0);
      document.getElementById('kpi-gasto-mes').textContent = formatarMoeda(totalMes);
    }
  }

  // Carregar entradas recentes
  async function carregarEntradas() {
    const tbody = document.getElementById('tabela-entradas-comb');
    const { data: entradas, error } = await window.db
      .from('combustivel_entradas')
      .select('id, data_entrada, tipo_combustivel, quantidade_litros, valor_unitario, valor_total, fornecedor, nota_fiscal')
      .order('data_entrada', { ascending: false })
      .order('id', { ascending: false })
      .limit(50);

    if (error) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger">Erro: ${escapeHTML(error.message)}</td></tr>`;
      return;
    }

    if (!entradas.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">Nenhuma entrada registrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = entradas.map(e => {
      const badge = e.tipo_combustivel === 'DIESEL S10' ? 'combustivel-badge-s10' : 'combustivel-badge-s500';
      return `<tr>
        <td>${escapeHTML(new Date(e.data_entrada).toLocaleDateString('pt-BR'))}</td>
        <td><span class="combustivel-badge ${badge}">${escapeHTML(e.tipo_combustivel)}</span></td>
        <td>${formatarLitros(e.quantidade_litros)}</td>
        <td>${formatarMoeda(e.valor_unitario)}</td>
        <td><strong>${formatarMoeda(e.valor_total)}</strong></td>
        <td>${escapeHTML(e.fornecedor)}</td>
        <td>${escapeHTML(e.nota_fiscal || '—')}</td>
      </tr>`;
    }).join('');
  }

  // Carregar consumo por veículo (últimos 30 dias)
  async function carregarConsumoVeiculos() {
    const tbody = document.getElementById('tabela-consumo-veiculo');
    const trintaDiasAtras = new Date();
    trintaDiasAtras.setDate(trintaDiasAtras.getDate() - 30);
    const dataInicio = trintaDiasAtras.toISOString().slice(0, 10);

    const { data: abastecimentos, error } = await window.db
      .from('mapa_abastecimento')
      .select('veiculo_id, km_ini, km_fim, qtd_litros, tipo_abastecimento')
      .gte('data', dataInicio)
      .in('tipo_abastecimento', ['DIESEL S10', 'DIESEL S500']);

    if (error) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger">Erro: ${escapeHTML(error.message)}</td></tr>`;
      return;
    }

    if (!abastecimentos.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">Sem abastecimentos nos últimos 30 dias.</td></tr>`;
      return;
    }

    // Busca veículos separadamente (não há FK entre mapa_abastecimento e veiculos)
    const { data: veiculos } = await window.db
      .from('veiculos')
      .select('id, placa, modelo');
    const veiculosPorId = {};
    (veiculos || []).forEach(v => { veiculosPorId[v.id] = v; });

    // Custo médio por tipo (média ponderada das entradas)
    const { data: entradas } = await window.db
      .from('combustivel_entradas')
      .select('tipo_combustivel, quantidade_litros, valor_total');

    const custoMedioPorTipo = {};
    if (entradas?.length) {
      const porTipo = {};
      entradas.forEach(e => {
        if (!porTipo[e.tipo_combustivel]) porTipo[e.tipo_combustivel] = { litros: 0, valor: 0 };
        porTipo[e.tipo_combustivel].litros += Number(e.quantidade_litros || 0);
        porTipo[e.tipo_combustivel].valor += Number(e.valor_total || 0);
      });
      Object.entries(porTipo).forEach(([tipo, tot]) => {
        custoMedioPorTipo[tipo] = tot.litros > 0 ? tot.valor / tot.litros : 0;
      });
    }

    // Agrupar por veículo
    const porVeiculo = {};
    abastecimentos.forEach(a => {
      const vid = a.veiculo_id;
      if (!porVeiculo[vid]) {
        const v = veiculosPorId[vid];
        porVeiculo[vid] = {
          veiculo: v ? `${v.placa} (${v.modelo})` : `Veículo ${vid}`,
          km: 0,
          litros: 0,
          custo: 0
        };
      }
      const km = Number(a.km_fim || 0) - Number(a.km_ini || 0);
      const litros = Number(a.qtd_litros || 0);
      porVeiculo[vid].km += km > 0 ? km : 0;
      porVeiculo[vid].litros += litros;
      porVeiculo[vid].custo += litros * (custoMedioPorTipo[a.tipo_abastecimento] || 0);
    });

    const linhas = Object.values(porVeiculo)
      .sort((a, b) => b.km - a.km)
      .map(v => {
        const consumo = v.litros > 0 ? (v.km / v.litros).toFixed(2) : '—';
        return `<tr>
          <td><strong>${escapeHTML(v.veiculo)}</strong></td>
          <td>${formatarLitros(v.km)}</td>
          <td>${formatarLitros(v.litros)}</td>
          <td>${consumo !== '—' ? `${consumo} km/l` : '—'}</td>
          <td>${formatarMoeda(v.custo)}</td>
        </tr>`;
      }).join('');

    tbody.innerHTML = linhas;
  }

  // Mostra o nome do arquivo selecionado
  document.getElementById('comb-arquivo')?.addEventListener('change', (e) => {
    document.getElementById('comb-arquivo-nome').textContent = e.target.files?.[0]?.name || '';
  });

  // Submit do formulário de entrada
  document.getElementById('form-entrada-combustivel').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('msg-entrada-comb');
    feedback.textContent = '';
    feedback.className = 'form-feedback';

    const tipo = document.getElementById('comb-tipo').value;
    const litros = Number(document.getElementById('comb-litros').value);
    const valor = Number(document.getElementById('comb-valor').value);
    const fornecedor = document.getElementById('comb-fornecedor').value.trim();
    const nf = document.getElementById('comb-nf').value.trim();
    const data = document.getElementById('comb-data').value;
    const condicao = document.getElementById('comb-condicao').value || null;
    const arquivo = document.getElementById('comb-arquivo').files?.[0];

    if (!tipo || litros <= 0 || valor < 0 || !fornecedor || !data) {
      feedback.textContent = 'Preencha todos os campos obrigatórios.';
      feedback.className = 'form-feedback is-error';
      return;
    }
    if (!arquivo) {
      feedback.textContent = 'Selecione a nota fiscal para continuar.';
      feedback.className = 'form-feedback is-error';
      return;
    }
    if (arquivo.size > 10 * 1024 * 1024) {
      feedback.textContent = 'O arquivo deve ter no máximo 10MB.';
      feedback.className = 'form-feedback is-error';
      return;
    }
    const ext = (arquivo.name.split('.').pop() || '').toLowerCase();
    if (!['pdf','jpg','jpeg','png'].includes(ext)) {
      feedback.textContent = 'Formato inválido. Use PDF, JPG ou PNG.';
      feedback.className = 'form-feedback is-error';
      return;
    }

    const botao = document.getElementById('btn-entrada-comb');
    botao.disabled = true;
    botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Salvando...';

    // 1) Registra a entrada e pega o id
    const { data: entradaId, error } = await window.db.rpc('registrar_entrada_combustivel', {
      p_tipo: tipo,
      p_quantidade_litros: litros,
      p_valor_unitario: valor,
      p_fornecedor: fornecedor,
      p_nota_fiscal: nf || null,
      p_data_entrada: data
    });

    if (error) {
      feedback.textContent = error.message;
      feedback.className = 'form-feedback is-error';
      botao.disabled = false;
      botao.innerHTML = '<i class="bi bi-plus-lg me-1"></i>Registrar entrada';
      return;
    }

    // 1.1) Grava a condicao de pagamento (a_vista / a_prazo)
    if (condicao) {
      await window.db.rpc('definir_condicao_combustivel', { p_id: entradaId, p_condicao: condicao });
    }

    // 2) Faz upload da NF no storage
    const caminho = `combustivel/${entradaId}/${Date.now()}-${arquivo.name}`;
    const { error: erroUpload } = await window.db.storage
      .from('notas-fiscais')
      .upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });

    if (erroUpload) {
      feedback.textContent = 'Entrada registrada, mas falha ao enviar NF: ' + erroUpload.message;
      feedback.className = 'form-feedback is-error';
      botao.disabled = false;
      botao.innerHTML = '<i class="bi bi-plus-lg me-1"></i>Registrar entrada';
      return;
    }

    // 3) Registra o anexo na tabela
    const { error: erroAnexo } = await window.db
      .from('anexos_notas_fiscais')
      .insert({
        tipo: 'combustivel',
        referencia_id: entradaId,
        arquivo_nome: arquivo.name,
        storage_path: caminho,
        fornecedor: fornecedor,
        valor_total: litros * valor
      });

    if (erroAnexo) {
      feedback.textContent = 'Entrada e NF enviadas, mas falha ao registrar anexo: ' + erroAnexo.message;
      feedback.className = 'form-feedback is-error';
    } else {
      feedback.textContent = 'Entrada registrada e nota fiscal enviada!';
      feedback.className = 'form-feedback is-success';
      document.getElementById('form-entrada-combustivel').reset();
      document.getElementById('comb-data').value = hoje;
      document.getElementById('comb-total').value = '';
      document.getElementById('comb-arquivo-nome').textContent = '';
    }

    botao.disabled = false;
    botao.innerHTML = '<i class="bi bi-plus-lg me-1"></i>Registrar entrada';

    await Promise.all([carregarSaldo(), carregarEntradas(), carregarConsumoVeiculos()]);
  });

  // Botão sair
  document.getElementById('btn-sair')?.addEventListener('click', async () => {
    await window.db.auth.signOut();
    window.location.replace('login.html');
  });

  // Inicialização
  await Promise.all([carregarSaldo(), carregarEntradas(), carregarConsumoVeiculos()]);
})();