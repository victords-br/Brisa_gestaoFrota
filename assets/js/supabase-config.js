// ============================================
// CONFIGURAÇÃO DO SUPABASE
// ============================================
(function () {
  if (typeof window.supabase === 'undefined') {
    console.error('❌ CDN do Supabase não carregado. Confira o Head Content.');
    return;
  }

  const SUPABASE_URL = 'https://supabase.brisatransportes.com';
  const SUPABASE_ANON_KEY = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJzdXBhYmFzZSIsImlhdCI6MTc5NjQzMjc2MCwiZXhwIjo0OTUyMTA2MzYwLCJyb2xlIjoiYW5vbiJ9._NjJqXPjczBTh5mAWydxPymBrV0oeMMg85F1ojXyG6o';

  const { createClient } = window.supabase;

  // Interceptador global: garante que toda requisição REST envie Accept-Profile: gestaofrota
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = function (input, init = {}) {
    const url = typeof input === 'string' ? input : input.url;
    if (url && url.includes('/rest/v1/')) {
      init.headers = new Headers(init.headers || {});
      init.headers.set('Accept-Profile', 'gestaofrota');
      init.headers.set('Content-Profile', 'gestaofrota');
    }
    return fetchOriginal(input, init);
  };

  window.db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    db: { schema: 'gestaofrota' },
    global: {
      headers: {
        'Accept-Profile': 'gestaofrota',
        'Content-Profile': 'gestaofrota'
      }
    }
  });
  console.log('✅ Supabase conectado com sucesso.');

  // ---- Número de WhatsApp de destino ----
  window.WHATSAPP_DESTINO = '5573981747651'; // ← troque pelo seu número

  // ---- Itens do checklist ----
  window.ITENS_CHECKLIST = [
    { id: 'farol',        label: 'Faróis (baixo e alto) funcionando' },
    { id: 'lanterna',     label: 'Lanternas traseiras funcionando' },
    { id: 'freio_luz',    label: 'Luz de freio funcionando' },
    { id: 're',           label: 'Luz de ré funcionando' },
    { id: 'seta',         label: 'Setas / pisca funcionando' },
    { id: 'pisca_alerta', label: 'Pisca-alerta funcionando' },
    { id: 'buzina',       label: 'Buzina funcionando' },
    { id: 'pneus',        label: 'Pneus em bom estado e calibrados' },
    { id: 'estepe',       label: 'Estepe presente e em bom estado' },
    { id: 'lataria',      label: 'Lataria sem danos aparentes' },
    { id: 'retrovisor',   label: 'Retrovisores íntegros e ajustados' },
    { id: 'parabrisa',    label: 'Para-brisa sem trincas' },
    { id: 'limpador',     label: 'Limpador de para-brisa funcionando' },
    { id: 'placa',        label: 'Placas legíveis e fixadas' },
    { id: 'cintos',       label: 'Cintos de segurança funcionando' },
    { id: 'extintor',     label: 'Extintor na validade' },
    { id: 'triangulo',    label: 'Triângulo de sinalização presente' },
    { id: 'documento',    label: 'Documentação em dia' },
    { id: 'oleo',         label: 'Nível de óleo adequado' },
    { id: 'agua',         label: 'Nível de água do radiador adequado' },
    { id: 'combustivel',  label: 'Combustível suficiente' },
    { id: 'freio',        label: 'Freios funcionando' }
  ];

  // ---- Flag persistente (não depende de evento) ----
  window.__SUPABASE_PRONTO__ = true;

  // ---- Dispara o evento (compatibilidade) ----
  window.dispatchEvent(new Event('supabase-ready'));
})();