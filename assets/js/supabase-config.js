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
    },
    auth: {
      storage: window.sessionStorage,
      persistSession: true,
      autoRefreshToken: true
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

  // ---- Auto-logout por inatividade (30 min, aviso 1 min antes) ----
  const INATIVIDADE_MS = 30 * 60 * 1000;
  const AVISO_MS = 60 * 1000;
  const CHAVE_ATIVIDADE = 'brisa_ultima_atividade';

  function registrarAtividade() {
    try { sessionStorage.setItem(CHAVE_ATIVIDADE, String(Date.now())); } catch (e) {}
  }

  function montarAviso() {
    if (document.getElementById('brisa-timeout-aviso')) return;
    const aviso = document.createElement('div');
    aviso.id = 'brisa-timeout-aviso';
    aviso.style.cssText = 'position:fixed;inset:0;z-index:20000;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);';
    aviso.innerHTML = '<div style="background:#fff;border-radius:12px;max-width:380px;padding:1.5rem;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.3);">' +
      '<h3 style="font-size:1.1rem;font-weight:700;margin:0 0 .5rem">Sessão prestes a expirar</h3>' +
      '<p style="margin:0 0 1rem;color:#555">Sua sessão será encerrada por inatividade em <strong id="brisa-timeout-contador">60</strong>s.</p>' +
      '<button type="button" id="brisa-timeout-continuar" style="background:#176b57;color:#fff;border:0;border-radius:8px;padding:.6rem 1.2rem;font-weight:700;cursor:pointer">Continuar conectado</button></div>';
    document.body.appendChild(aviso);
    document.getElementById('brisa-timeout-continuar').addEventListener('click', () => {
      registrarAtividade();
      aviso.style.display = 'none';
    });
  }

  async function encerrarPorInatividade() {
    try { await window.db.auth.signOut(); } catch (e) {}
    try { sessionStorage.removeItem(CHAVE_ATIVIDADE); } catch (e) {}
    window.location.replace('login.html');
  }

  if (!/login\.html$/.test(window.location.pathname)) {
    const armar = () => {
      registrarAtividade();
      ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'].forEach((evt) =>
        window.addEventListener(evt, registrarAtividade, { passive: true }));
      montarAviso();
      setInterval(() => {
        const ultima = Number(sessionStorage.getItem(CHAVE_ATIVIDADE)) || Date.now();
        const ocioso = Date.now() - ultima;
        const aviso = document.getElementById('brisa-timeout-aviso');
        if (ocioso >= INATIVIDADE_MS) { encerrarPorInatividade(); return; }
        if (ocioso >= INATIVIDADE_MS - AVISO_MS) {
          if (aviso && aviso.style.display !== 'flex') aviso.style.display = 'flex';
          const c = document.getElementById('brisa-timeout-contador');
          if (c) c.textContent = Math.ceil((INATIVIDADE_MS - ocioso) / 1000);
        } else if (aviso && aviso.style.display === 'flex') {
          aviso.style.display = 'none';
        }
      }, 1000);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armar);
    else armar();
  }

  // ---- Flag persistente (não depende de evento) ----
  window.__SUPABASE_PRONTO__ = true;

  // ---- Dispara o evento (compatibilidade) ----
  window.dispatchEvent(new Event('supabase-ready'));
})();