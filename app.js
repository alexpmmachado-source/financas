import {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail,
  signOut, reload, getIdToken, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch
} from './fb.js';

/* ---------- Firebase ---------- */
const fbApp = initializeApp({
  apiKey: 'AIzaSyBmqBc4b0IPQ4gyTmSNhmhppUJgDYACQ8w',
  authDomain: 'financas-casal-d3abb.firebaseapp.com',
  projectId: 'financas-casal-d3abb',
  storageBucket: 'financas-casal-d3abb.firebasestorage.app',
  messagingSenderId: '41717691298',
  appId: '1:41717691298:web:11b6625307fcde232138fb'
});
const auth = initializeAuth(fbApp, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
auth.languageCode = 'pt-BR';
let fs;
try { fs = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch (_) { fs = initializeFirestore(fbApp, {}); }

/* ---------- constants (lists come from the database: config/listas) ---------- */
const ABAS = ['Casal', 'Alex', 'Mari'];
const QUEM = ['Alex', 'Mari', 'Os dois'];
const QUEM_PADRAO = { Casal: 'Os dois', Alex: 'Alex', Mari: 'Mari' };
/* Pagador "Bayer" (só no perfil do Alex): o Alex paga e a Bayer devolve. Conta como dinheiro do Alex
   (fatura e saldo), mas não entra em nenhum orçamento; uma Entrada com pagador Bayer é o reembolso. */
const BAYER = 'Bayer';
const qConta = q => q === BAYER ? 'Alex' : q;   // de quem sai o dinheiro
let LISTAS = { Casal: { quem: 'Os dois', cats: [], pags: [] }, Alex: { quem: 'Alex', cats: [], pags: [] }, Mari: { quem: 'Mari', cats: [], pags: [] } };
let COR = {}, CARTOES = [], GRAD = {}, ORC_CATS = { casal: [], Alex: [], Mari: [] }, PESSOAS = {};
let pessoasCarregadas = false, listasDoc = null;
/* Categorias fixas x variáveis (só muda a arrumação na hora de lançar).
   base = como fica uma categoria nova; excecoes = as que fogem da base. Grupo sem entrada (Mari, por enquanto)
   continua separado pela caixinha. Fica salvo em config/listas.classe quando as categorias mudam. */
const CLASSE_PADRAO = {
  casal: { base: 'variavel', excecoes: ['Aluguel', 'Internet', 'Casamento', 'Casa', 'Viagem', 'Lazer Casal'] },
  Alex: { base: 'fixo', excecoes: ['Lazer Individual'] }
};
let CLASSE = CLASSE_PADRAO;
const ehFixo = (g, c) => { const k = CLASSE[g]; if (!k) return null; const e = (k.excecoes || []).includes(c); return k.base === 'fixo' ? !e : e; };
let CAIXINHAS = { Casal: [], Alex: [], Mari: [] }, cxLoaded = false;
// Fixo ou variável sempre com resposta: grupo sem classificação salva segue a regra do Lançar (com caixinha = variável)
function fixoDe(g, c) {
  const f = ehFixo(g, c); if (f !== null) return f;
  const cx = new Set([...(CAIXINHAS.Casal || []), ...(g !== 'casal' ? (CAIXINHAS[g] || []) : [])]);
  return !cx.has(c);
}
const dosNome = k => k === 'casal' ? 'do casal' : k === 'Alex' ? 'do Alex' : 'da Mari';
const movs = new Map();
const cx = { visao: null, aberta: null, form: null, del: null, edit: null };
let saldoVisao = null;
/* Perfil = o seletor do saldo no topo. Começa em quem entrou no app; trocar pede confirmação.
   Nas outras telas só aparece Casal ou a pessoa do perfil; Alex/Mari guardados nas telas valem como "a pessoa do perfil". */
const perfil = () => saldoVisao || (me === 'Mari' ? 'Mari' : 'Alex');
const naVisao = v => v === 'Casal' ? 'Casal' : perfil();
const orcV = () => naVisao(state.ovisao || perfil()), cxV = () => naVisao(cx.visao || perfil());
const corPag = p => COR[p] || (String(p).startsWith('Pagar') ? '#c62828' : '#607d8b');
const fgPag = p => p === 'Resgatar' ? '#14161a' : '#fff';
const gradCartao = c => GRAD[c] || 'linear-gradient(180deg,#90a4ae,#37474f 55%,#546e7a)';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const COL = new Intl.Collator('pt-BR'), COLB = new Intl.Collator('pt-BR', { sensitivity: 'base' });
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const num2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const hoje = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const ehGasto = r => !['Entrada', 'Guardar', 'Resgatar'].includes(r.pagamento) && !String(r.pagamento).startsWith('Pagar');
function num(s) {
  s = String(s ?? '').replace(/R\$|\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
function nomeMes(m) { const [y, mm] = m.split('-').map(Number); const n = MESES[mm - 1]; return n.charAt(0).toUpperCase() + n.slice(1) + ' ' + y; }
function somaMes(m, k) { let [y, mm] = m.split('-').map(Number); mm += k; while (mm < 1) { mm += 12; y--; } while (mm > 12) { mm -= 12; y++; } return y + '-' + pad(mm); }

let divisao = { padrao: 0.5, categorias: {} };
/* Salário de cada um (config/salarios): padrao = todos os meses; meses['AAAA-MM'] = valor só daquele mês */
let SAL = { padrao: {}, meses: {}, auto: {} };
function salarioDe(P, mes) {
  const m = SAL.meses && SAL.meses[mes] && SAL.meses[mes][P];
  if (typeof m === 'number') return { v: m, mes: true, def: true };
  const p = SAL.padrao && SAL.padrao[P];
  return typeof p === 'number' ? { v: p, mes: false, def: true } : { v: 0, mes: false, def: false };
}
const orc = { padrao: {}, meses: {} }, orcDocs = new Map();
let orcLoaded = false;
let me = null, canWrite = true, loaded = false, pendente = false, acessoNegado = false;
let RENDE = {};   // rendimento automático: 'dono|caixinha' → [{ de: 'AAAA-MM-DD', pct: % do CDI }] (0 = não rende)
const rend = { servidor: false, movOk: false, cdi: null, buscando: null, timer: 0, ed: null, forcou: 0, escritas: [] };
let unsubs = [];
const rows = new Map();
const filtVazio = () => ({ categoria: null, quem: null, pagamento: null, vmin: '', vmax: '', de: '', ate: '' });
const state = { mes: hoje().slice(0, 7), filtro: null, edit: null, form: null, ovisao: null, sel: null, selDel: false, busca: '', bescopo: 'mes', filt: filtVazio(), fAberto: null };
function novoForm(aba) {
  aba = LISTAS[aba] ? aba : perfil();
  return { aba, valor: '', cat: '', pag: '', quem: '', data: hoje(), nota: '', parcelas: 1, passo: 'valor', ok: { valor: false, cat: false, pag: false, quem: false } };
}
/* Fluxo do lançamento: valor → categoria → pagamento → quem → finalizar */
const PASSOS = ['valor', 'cat', 'pag', 'quem'];
const proxPasso = f => PASSOS.find(p => !f.ok[p]) || 'fim';
const podeIr = (f, p) => p === 'fim' ? PASSOS.every(q => f.ok[q]) : (f.ok[p] || p === proxPasso(f));

/* ---------- render ---------- */
function segHTML(items, sel) {
  return items.map(v => `<button type="button" data-v="${esc(v)}" aria-pressed="${v === sel}">${esc(v)}</button>`).join('');
}
function renderForm() {
  const f = state.form, L = LISTAS[f.aba];
  $('aba').innerHTML = segHTML([perfil(), 'Casal', ...(f.aba !== 'Casal' && f.aba !== perfil() ? [f.aba] : [])], f.aba);   // editando lançamento da outra pessoa: a lista dela aparece só nessa hora
  const colunas = cols => `<div class="cols" style="--n:${cols.length}">` + cols.map(([tit, itens]) => `<div class="col"><p class="ctit">${esc(tit)}</p>${itens || '<p class="cvazio">Nenhuma</p>'}</div>`).join('') + `</div>`;
  const btnCat = c => `<button type="button" data-v="${esc(c)}" aria-pressed="${c === f.cat}">${esc(c)}</button>`;
  // Duas colunas sem título: fixas à esquerda, variáveis à direita (grupo sem classificação: pela caixinha, como antes)
  // Duas colunas, fixas à esquerda e variáveis à direita, com a mesma etiqueta do Orçamento; seguem a classificação de lá (fixoDe)
  const etiqueta = fx => `<p class="ctipo"><b class="tpill ${fx ? 'ofx' : 'ovr'}">${fx ? 'Fixos' : 'Variáveis'}</b></p>`;
  const coluna = (fx, cs) => `<div class="col">${etiqueta(fx)}${cs.length ? cs.map(btnCat).join('') : '<p class="cvazio">Nenhuma</p>'}</div>`;
  const porTipo = (g, cats) => `<div class="cols" style="--n:2">${coluna(true, cats.filter(c => fixoDe(g, c)))}${coluna(false, cats.filter(c => !fixoDe(g, c)))}</div>`;
  if (f.aba === 'Casal') $('cats').innerHTML = porTipo('casal', L.cats);
  else {
    const doCasal = new Set(LISTAS.Casal.cats);
    $('cats').innerHTML = `<p class="ptit">Individuais</p>` + porTipo(f.aba, L.cats.filter(c => !doCasal.has(c))) +
      `<p class="ptit p2">Do casal</p>` + porTipo('casal', L.cats.filter(c => doCasal.has(c)));
  }
  const grupoPag = p => p === 'Guardar' || p === 'Resgatar' ? 0 : CARTOES.includes(p) ? 2 : 1;
  const posConta = p => p === 'Entrada' ? 0 : p === 'Débito' ? 1 : 2;
  const gp = [[], [], []];
  // pagamento de fatura agora é feito no próprio cartão (aba Saldo); aqui só aparece ao editar um lançamento antigo de "Pagar"
  for (const p of L.pags) if (!String(p).startsWith('Pagar ') || p === f.pag) gp[grupoPag(p)].push(p);
  gp[0].sort((a, b) => (a === 'Guardar' ? 0 : 1) - (b === 'Guardar' ? 0 : 1));
  gp[1].sort((a, b) => posConta(a) - posConta(b) || COL.compare(a, b));
  gp[2].sort((a, b) => CARTOES.indexOf(a) - CARTOES.indexOf(b));
  const btnPag = p => `<button type="button" data-v="${esc(p)}" aria-pressed="${p === f.pag}" style="--c:${esc(corPag(p))};--fg:${fgPag(p)}">${esc(p)}</button>`;
  $('pags').innerHTML = colunas([['Conta', gp[1].map(btnPag).join('')], ['Cartões', gp[2].map(btnPag).join('')], ['Caixinhas', gp[0].map(btnPag).join('')]]);
  $('quem').innerHTML = segHTML([...QUEM, ...(perfil() === 'Alex' || f.quem === BAYER ? [BAYER] : [])], f.ok.quem ? f.quem : '');
  $('semcat').setAttribute('aria-pressed', String(f.ok.cat && !f.cat));
  if ($('valor').value !== f.valor) $('valor').value = f.valor;
  if ($('data').value !== f.data) $('data').value = f.data;
  if ($('nota').value !== f.nota) $('nota').value = f.nota;
  const ed = state.edit && rows.get(state.edit);
  $('ftitle').textContent = ed ? 'Editar lançamento' : 'Novo lançamento';
  $('fsub').textContent = ed ? 'de ' + ed.data.slice(8) + '/' + ed.data.slice(5, 7) + ' · ' + brl.format(Number(ed.valor) || 0) + (ed.parcelas > 1 ? ' · parcela ' + ed.parcela + '/' + ed.parcelas : '') : '';
  $('fsub').hidden = !ed;

  atualizaCancelar();
  $('ro').hidden = canWrite;
  for (const b of $('formcard').querySelectorAll('button,input')) b.disabled = !canWrite;
  const resumo = { valor: brl.format(num(f.valor) || 0), cat: f.cat || 'Sem categoria', pag: f.pag, quem: f.quem };
  for (const p of [...PASSOS, 'fim']) {
    const li = $('p-' + p), ativo = f.passo === p, ok = p !== 'fim' && !!f.ok[p], bloq = !ativo && !podeIr(f, p);
    li.classList.toggle('ativo', ativo); li.classList.toggle('ok', ok); li.classList.toggle('bloq', bloq);
    li.querySelector('.pno').textContent = ok ? '✓' : String(p === 'fim' ? 5 : PASSOS.indexOf(p) + 1);
    li.querySelector('.pv').textContent = p === 'fim' ? (bloq ? 'Libera depois de escolher quem' : '') : (ok && !ativo ? resumo[p] : '');
    const btn = li.querySelector('button.pbtn');
    if (btn) { btn.disabled = !canWrite || bloq; btn.setAttribute('aria-expanded', String(ativo)); }
  }
  $('p-pag').style.setProperty('--pc', f.pag ? corPag(f.pag) : 'transparent');
  // parcelas (só compra no cartão, lançamento novo)
  const mostraParc = CARTOES.includes(f.pag) && !ed;
  $('parc').hidden = !mostraParc;
  if (mostraParc) {
    const n = f.parcelas || 1;
    $('parcn').textContent = n + 'x';
    $('parcinfo').textContent = n > 1 ? infoParcelas(num(f.valor), n, f.data) : 'À vista';
    $('parcmenos').disabled = !canWrite || n <= 1; $('parcmais').disabled = !canWrite || n >= MAX_PARC;
  }
  const av = avisoResgate(f);
  $('faviso').textContent = av; $('faviso').hidden = !av;
  $('salvar').textContent = rotuloLancar();
}
/* ---------- parcelas ---------- */
const MAX_PARC = 24;
const parcelasAtivas = f => CARTOES.includes(f.pag) && !state.edit ? Math.max(1, f.parcelas || 1) : 1;
function dividirParcelas(total, n) {           // centavos que sobram vão para as primeiras parcelas
  const c = Math.round(total * 100), base = Math.floor(c / n), resto = c - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < resto ? 1 : 0)) / 100);
}
function somaMesesData(d, k) {                 // mesma data k meses depois (31/01 + 1 mês = 28/02)
  let y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 + k;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  const ult = new Date(y, m + 1, 0).getDate();
  return y + '-' + pad(m + 1) + '-' + pad(Math.min(Number(d.slice(8, 10)), ult));
}
const mesCurto = d => MESES[Number(d.slice(5, 7)) - 1].slice(0, 3) + '/' + d.slice(2, 4);
function infoParcelas(v, n, data) {
  if (!(v > 0)) return n + 'x';
  const vs = dividirParcelas(v, n), fim = somaMesesData(data, n - 1);
  return n + 'x de ' + brl.format(vs[n - 1]) + (vs[0] !== vs[n - 1] ? ' (1ª de ' + brl.format(vs[0]) + ')' : '') + ' · ' + mesCurto(data) + ' a ' + mesCurto(fim);
}
function rotuloLancar() {
  const f = state.form, v = num(f.valor);
  if (state.edit && rows.get(state.edit)) return 'Salvar alteração';
  if (avisoResgate(f)) return 'Lançar mesmo assim';
  if (!(v > 0)) return 'Lançar';
  const n = parcelasAtivas(f);
  return n > 1 ? 'Lançar ' + n + 'x de ' + brl.format(dividirParcelas(v, n)[n - 1]) : 'Lançar ' + brl.format(v);
}
$('parcmenos').addEventListener('click', () => { const f = state.form; if ((f.parcelas || 1) > 1) { f.parcelas--; renderForm(); } });
$('parcmais').addEventListener('click', () => { const f = state.form; if ((f.parcelas || 1) < MAX_PARC) { f.parcelas = (f.parcelas || 1) + 1; renderForm(); } });
/* ---------- resgate maior que o saldo da caixinha ---------- */
function caixasDoLanc(f) {                     // caixinhas que um Guardar/Resgatar desta lista e categoria movimenta
  const res = [], q = f.quem || QUEM_PADRAO[f.aba] || 'Os dois';
  if ((CAIXINHAS.Casal || []).includes(f.cat)) res.push({ dono: 'Casal', nome: f.cat, w: 1 });
  for (const P of ['Alex', 'Mari']) if ((CAIXINHAS[P] || []).includes(f.cat)) {
    const w = f.aba === P ? 1 : f.aba === 'Casal' ? (q === P ? 1 : q === 'Os dois' ? share(P, f.cat, String(f.data || '').slice(0, 7) || state.mes) : 0) : 0;
    if (w) res.push({ dono: P, nome: f.cat, w });
  }
  return res;
}
function textoAvisoCx(dono, nome, sai, semId) {
  const tem = Math.max(0, saldoCx(dono, nome, semId).saldo);
  if (sai <= tem + 0.005) return '';
  return 'A caixinha ' + nome + (dono === 'Casal' ? ' do casal' : dono !== me ? ' da ' + dono : '') + ' tem ' + brl.format(tem) +
    '. Esse resgate passa ' + brl.format(sai - tem) + ' do que tem nela.';
}
function avisoResgate(f) {
  if (!f || f.pag !== 'Resgatar' || !f.cat) return '';
  const v = num(f.valor); if (!(v > 0)) return '';
  for (const c of caixasDoLanc(f)) { const t = textoAvisoCx(c.dono, c.nome, v * c.w, state.edit); if (t) return t; }
  return '';
}
/* Ao avançar, o passo novo entra no lugar do anterior: a tela só desce, sempre o mesmo tanto (a altura do resumo
   do passo que terminou). Se o passo novo não cabe, sobe mais um pouco para mostrar tudo, nunca volta para cima. */
const LEITURA = 12, calmo = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function mostraPasso(yAntes) {
  requestAnimationFrame(() => {
    const el = $('p-' + state.form.passo); if (!el || $('v-lancar').hidden) return;
    if (yAntes != null) {
      el.classList.remove('entra'); void el.offsetWidth; el.classList.add('entra');
      const r = el.getBoundingClientRect(), tecla = document.body.classList.contains('com-teclado') ? $('teclado').offsetHeight : 0;
      const vh = (window.visualViewport ? visualViewport.height : innerHeight) - tecla;
      if (yAntes < LEITURA) { window.scrollTo({ top: Math.max(0, scrollY + r.top - LEITURA), behavior: 'auto' }); return; }   // estava rolado dentro do passo: troca no lugar, sem subir a tela
      const alvo = Math.max(LEITURA, Math.min(yAntes, vh - r.height - 8)), d = r.top - alvo;
      if (Math.abs(d) > 2) window.scrollTo({ top: Math.max(0, scrollY + d), behavior: d > 0 && !calmo() ? 'smooth' : 'auto' });
      return;
    }
    const r = el.getBoundingClientRect(), topo = $('formcard').getBoundingClientRect().top;
    if (topo >= 0 && r.bottom <= innerHeight - 8) return;
    const alvo = r.bottom - topo + 24 <= innerHeight ? topo - 12 : r.top - 12;
    if (Math.abs(alvo) > 4) window.scrollTo({ top: Math.max(0, scrollY + alvo), behavior: 'smooth' });
  });
}
function avanca() {
  const f = state.form, ant = $('p-' + f.passo), y = ant ? ant.getBoundingClientRect().top : null;
  f.passo = proxPasso(f); renderForm(); mostraPasso(y);
}
function erroValor(t) { $('verr').textContent = t; $('verr').hidden = !t; }
/* Cancelar: aparece no topo do formulário assim que há algo preenchido (ou numa edição) */
function atualizaCancelar() {
  const f = state.form;
  $('fcancel').hidden = !(state.edit || num(f.valor) > 0 || PASSOS.some(p => f.ok[p]) || f.nota.trim());
}
function cancelarLanc() {
  const ed = !!state.edit;
  fechaTeclado();
  const a = document.activeElement; if (a && a.blur && $('formcard').contains(a)) a.blur();
  state.edit = null; state.form = novoForm(state.form.aba); erro(''); erroValor('');
  renderForm(); mostraPasso();
  toast(ed ? 'Edição cancelada' : 'Lançamento cancelado');
}
function doMes() { return [...rows.values()].filter(r => r.mes === state.mes); }
function renderTopo() {
  $('mes').textContent = nomeMes(state.mes);
  // saldo de quem está usando o app (antes ficava na aba Saldo): em conta, faturas a pagar e caixinhas
  const P = saldoVisao || (me === 'Mari' ? 'Mari' : 'Alex'), sd = calcSaldo(P, state.mes);   // começa em quem está logado; Alex | Mari troca
  $('stog').innerHTML = segHTML(['Alex', 'Mari'], P);
  const box = (rot, v, neg, ir) => ir   // Faturas e Nas caixinhas levam para a aba delas
    ? `<button type="button" class="ir" data-ir="${ir}" aria-label="${rot}: ${esc(num2.format(v))} — abrir ${ir === 'cartoes' ? 'Cartões' : 'Caixinhas'}"><span>${rot}</span><b>${esc(num2.format(v))}</b></button>`
    : `<div><span>${rot}</span><b class="${neg && v < -0.004 ? 'neg' : ''}">${esc(num2.format(v))}</b></div>`;
  $('sum').innerHTML = box('Em conta', sd.conta, true) + box('Faturas', sd.faturas, false, 'cartoes') + box('Nas caixinhas', sd.caixinhas, false, 'caixinhas');
  $('me').textContent = me ? 'Você: ' + me : 'Conta';
}
$('stog').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; pedeTrocaPerfil(b.dataset.v); });
$('sum').addEventListener('click', e => { const b = e.target.closest('button[data-ir]'); if (b) trocaAba(b.dataset.ir); });
/* Busca: sem diferença de maiúsculas e acentos; cada palavra precisa aparecer em algum lugar do lançamento
   (categoria, anotação, pagamento, quem, lista, valor, data ou nome do mês). */
const semAcento = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function textoBusca(r) {
  const v = Number(r.valor) || 0, dd = String(r.data || ''), m = Number(dd.slice(5, 7));
  return semAcento([r.categoria, r.nota, r.pagamento, r.quem, r.aba === 'Casal' ? 'lista do casal' : 'lista ' + (r.aba === 'Alex' ? 'do Alex' : 'da Mari'),
    num2.format(v), v.toFixed(2), v.toFixed(2).replace('.', ','), String(v).replace('.', ','),
    dd.slice(8) + '/' + dd.slice(5, 7) + '/' + dd.slice(0, 4), m ? MESES[m - 1] : '', r.parcelas > 1 ? 'parcelado parcela ' + r.parcela + '/' + r.parcelas : ''].join(' | '));
}
/* ---------- filtros da tabela de lançamentos (computador) ---------- */
const SEMCAT = 'Fora do orçamento';   // entradas, pagamento de fatura e compras sem categoria
const FKEY = { categoria: r => r.categoria || SEMCAT, quem: r => r.quem || '—', pagamento: r => r.pagamento || '—' };
const FNOME = { de: 'Data', categoria: 'Categoria do orçamento', quem: 'Quem', pagamento: 'Pagamento', valor: 'Valor' };
let baseFiltro = [], fTimer = 0;
function filtrosAtivos() { const F = state.filt; return !!(F.categoria || F.quem || F.pagamento || F.vmin || F.vmax || F.de || F.ate); }
function aplicaFiltros(list, exceto) {
  const F = state.filt;
  for (const c of ['categoria', 'quem', 'pagamento']) if (c !== exceto && F[c]) { const s = new Set(F[c]); list = list.filter(r => s.has(FKEY[c](r))); }
  if (exceto !== 'valor') {
    const a = F.vmin ? num(F.vmin) : NaN, b = F.vmax ? num(F.vmax) : NaN;
    if (a >= 0) list = list.filter(r => (Number(r.valor) || 0) >= a - 1e-9);
    if (b >= 0) list = list.filter(r => (Number(r.valor) || 0) <= b + 1e-9);
  }
  if (exceto !== 'de') { if (F.de) list = list.filter(r => r.data >= F.de); if (F.ate) list = list.filter(r => r.data <= F.ate); }
  return list;
}
function resumoFiltro(c) {
  const F = state.filt, d = x => x.slice(8, 10) + '/' + x.slice(5, 7);
  if (c === 'de') return F.de && F.ate ? d(F.de) + ' a ' + d(F.ate) : F.de ? 'desde ' + d(F.de) : F.ate ? 'até ' + d(F.ate) : '';
  if (c === 'valor') { const a = F.vmin ? brl.format(num(F.vmin)) : '', b = F.vmax ? brl.format(num(F.vmax)) : ''; return a && b ? a + ' a ' + b : a ? 'a partir de ' + a : b ? 'até ' + b : ''; }
  const v = F[c]; return !v ? '' : v.length === 1 ? v[0] : v.length + ' itens';
}
function renderFiltros() {
  const ativo = filtrosAtivos(), el = $('filtros');
  el.classList.toggle('tem', ativo);
  el.innerHTML = ['de', 'categoria', 'quem', 'pagamento', 'valor'].map(c => {
    const r = resumoFiltro(c), ab = state.fAberto === c;
    return `<button type="button" class="fbt${r ? ' on' : ''}${ab ? ' aberto' : ''}" data-f="${c}" aria-expanded="${ab}">${FNOME[c]}${r ? ': <b>' + esc(r) + '</b>' : ''}<i aria-hidden="true">▾</i></button>`;
  }).join('') + (ativo ? `<button type="button" class="flimpa" data-f="limpar">Limpar filtros</button>` : '');
  if (state.fAberto) posicionaFiltro();   // o que está em cima pode ter mudado de altura (ex.: "Todos os meses" aparece)
}
function posicionaFiltro() {
  const pop = $('fpop'), bt = $('filtros').querySelector(`[data-f="${state.fAberto}"]`);
  if (pop.hidden || !bt) return;
  if (matchMedia('(max-width: 959px)').matches) { pop.style.left = pop.style.top = ''; return; }   // celular: abre como painel de baixo (CSS)
  const card = pop.offsetParent || document.body;
  pop.style.left = Math.max(8, Math.min(bt.offsetLeft, card.clientWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = (bt.offsetTop + bt.offsetHeight + 6) + 'px';
}
function opcoesFiltro(c) {   // valores da coluna, já com os outros filtros aplicados (como no Excel)
  const cont = new Map();
  for (const r of aplicaFiltros(baseFiltro, c)) { const k = FKEY[c](r); cont.set(k, (cont.get(k) || 0) + 1); }
  for (const v of state.filt[c] || []) if (!cont.has(v)) cont.set(v, 0);
  return [...cont].sort((a, b) => (a[0] === SEMCAT) - (b[0] === SEMCAT) || COL.compare(a[0], b[0]));
}
function conteudoFiltro(c) {
  const F = state.filt, rod = `<div class="fprod"><button type="button" data-fp="limpar">Limpar</button><button type="button" class="primary" data-fp="ok">OK</button></div>`;
  if (c === 'de') return `<p class="fptit">Data</p><div class="fpval"><label>De<input type="date" id="fde" value="${esc(F.de)}"></label><label>Até<input type="date" id="fate" value="${esc(F.ate)}"></label></div>` + rod;
  if (c === 'valor') return `<p class="fptit">Valor</p><div class="fpval"><label>De<input id="fvmin" inputmode="decimal" autocomplete="off" placeholder="R$ 0,00" value="${esc(F.vmin)}"></label><label>Até<input id="fvmax" inputmode="decimal" autocomplete="off" placeholder="sem limite" value="${esc(F.vmax)}"></label></div>` + rod;
  const ops = opcoesFiltro(c), sel = F[c] ? new Set(F[c]) : null;
  return `<p class="fptit">${FNOME[c]}</p>` + (ops.length > 8 ? `<input type="search" class="fpbusca" id="fpbusca" placeholder="Procurar" autocomplete="off">` : '') +
    `<div class="fpacoes"><button type="button" data-fp="todos">Marcar todos</button><button type="button" data-fp="nenhum">Desmarcar todos</button></div>` +
    `<div class="fplista">${ops.map(([v, n]) => `<label><input type="checkbox" value="${esc(v)}"${!sel || sel.has(v) ? ' checked' : ''}><span>${esc(v)}</span><small>${n}</small></label>`).join('') || '<p class="nota">Nada para filtrar.</p>'}</div>` + rod;
}
function abreFiltro(c) {
  if (state.fAberto === c) { fechaFiltro(); return; }
  const pop = $('fpop');
  pop.innerHTML = conteudoFiltro(c); pop.dataset.f = c; pop.hidden = false;
  state.fAberto = c; renderFiltros(); document.body.classList.add('com-filtro');
  const f = pop.querySelector('#fpbusca, #fde, #fvmin'); if (f && !TOQUE) f.focus();   // no celular não abre o teclado sozinho
}
function fechaFiltro() { if (!state.fAberto) return; state.fAberto = null; $('fpop').hidden = true; document.body.classList.remove('com-filtro'); renderFiltros(); }
function marcaFiltro() {
  const c = $('fpop').dataset.f, caixas = [...$('fpop').querySelectorAll('.fplista input[type=checkbox]')], marcados = caixas.filter(x => x.checked).map(x => x.value);
  state.filt[c] = marcados.length === caixas.length ? null : marcados;
  state.sel = null; state.selDel = false; renderLista();
}
$('filtros').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return;
  if (b.dataset.f === 'limpar') { state.filt = filtVazio(); state.sel = null; fechaFiltro(); renderLista(); return; }
  abreFiltro(b.dataset.f);
});
$('fpop').addEventListener('change', e => {
  const t = e.target;
  if (t.type === 'checkbox') marcaFiltro();
  else if (t.id === 'fde' || t.id === 'fate') { state.filt[t.id === 'fde' ? 'de' : 'ate'] = t.value; state.sel = null; renderLista(); }
});
$('fpop').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'fvmin' || t.id === 'fvmax') { state.filt[t.id === 'fvmin' ? 'vmin' : 'vmax'] = t.value.trim(); clearTimeout(fTimer); fTimer = setTimeout(() => { state.sel = null; renderLista(); }, 200); }
  else if (t.id === 'fpbusca') { const q = semAcento(t.value.trim()); for (const l of $('fpop').querySelectorAll('.fplista label')) l.hidden = !!q && !semAcento(l.textContent).includes(q); }
});
$('fpop').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); fechaFiltro(); } });
$('fpop').addEventListener('click', e => {
  const b = e.target.closest('[data-fp]'); if (!b) return;
  const c = $('fpop').dataset.f, a = b.dataset.fp;
  if (a === 'ok') { fechaFiltro(); return; }
  if (a === 'limpar') {
    if (c === 'de') state.filt.de = state.filt.ate = ''; else if (c === 'valor') state.filt.vmin = state.filt.vmax = ''; else state.filt[c] = null;
    state.sel = null; fechaFiltro(); renderLista(); return;
  }
  if (a === 'todos' || a === 'nenhum') { for (const x of $('fpop').querySelectorAll('.fplista label:not([hidden]) input')) x.checked = a === 'todos'; marcaFiltro(); }
});
document.addEventListener('click', e => {   // o caminho do clique é guardado na hora, mesmo que o botão tenha sido redesenhado
  if (state.fAberto && !e.composedPath().some(el => el.id === 'fpop' || el.id === 'filtros')) fechaFiltro();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.fAberto) fechaFiltro(); });

function renderLista() {
  const filtroV = state.filtro === 'Todos' ? 'Todos' : naVisao(state.filtro || perfil());   // começa na pessoa do perfil
  $('filtro').innerHTML = segHTML([perfil(), 'Casal', 'Todos'], filtroV);
  const termos = semAcento(state.busca).replace(/r\$/g, ' ').split(/\s+/).filter(Boolean), buscando = termos.length > 0, amplo = buscando || filtrosAtivos();
  $('blimpa').hidden = !state.busca; $('bescopo').hidden = !amplo;
  $('ltitle').textContent = amplo && state.bescopo === 'tudo' ? 'Todos os lançamentos' : 'Lançamentos do mês';
  if (amplo) $('bescopo').innerHTML = segHTML(['Este mês', 'Todos os meses'], state.bescopo === 'tudo' ? 'Todos os meses' : 'Este mês');
  let list = amplo && state.bescopo === 'tudo' ? [...rows.values()] : doMes();
  // Lista de uma pessoa: o que está na lista dela e também o que ela divide (Os dois) ou paga (quem = ela) nas outras listas
  const P = filtroV === 'Alex' || filtroV === 'Mari' ? filtroV : null;
  const parteDe = r => !P ? 1 : r.aba !== P ? partePessoa(r, P)
    : (r.quem || QUEM_PADRAO[r.aba]) === 'Os dois' ? share(P, r.categoria, r.mes) : 1;   // na própria lista, "Os dois" também mostra só a parte
  if (filtroV !== 'Todos') list = list.filter(r => r.aba === filtroV || (P && parteDe(r) > 0));
  if (buscando) list = list.filter(r => { const t = textoBusca(r); return termos.every(x => t.includes(x)); });
  baseFiltro = list; list = aplicaFiltros(list);
  const o = state.ordem || { c: 'data', d: -1 };
  const CHAVE = { categoria: r => r.categoria || '\uffff', nota: r => r.nota || '', aba: r => r.aba || '', quem: r => r.quem || '', pagamento: r => r.pagamento || '' }[o.c];
  list.sort(o.c === 'valor' ? (a, b) => o.d * ((Number(a.valor) || 0) - (Number(b.valor) || 0)) || cmp(b.data, a.data)
    : CHAVE ? (a, b) => o.d * COL.compare(CHAVE(a), CHAVE(b)) || cmp(b.data, a.data)
    : (a, b) => o.d * (cmp(a.data, b.data) || (a.criado || 0) - (b.criado || 0)));
  if (amplo) {
    $('cnt').textContent = list.length ? list.length + (list.length === 1 ? ' resultado' : ' resultados') : '';
    $('vazio').textContent = state.bescopo === 'tudo' ? 'Nada encontrado.' : 'Nada encontrado neste mês. Tente em "Todos os meses".';
  } else {
    $('cnt').textContent = list.length ? list.length + (list.length === 1 ? ' lançamento' : ' lançamentos') : '';
    $('vazio').textContent = 'Nenhum lançamento neste mês.';
  }
  $('vazio').hidden = !(loaded && list.length === 0);
  const LIM = 200, total = list.length;
  if (total > LIM) list = list.slice(0, LIM);
  const COLS = [['data', 'Data'], ['categoria', 'Categoria'], ['nota', 'Anotação'], ['aba', 'Lista'], ['quem', 'Quem'], ['pagamento', 'Pagamento'], ['valor', 'Valor']];
  const FF = state.filt, filtCol = { data: !!(FF.de || FF.ate), categoria: !!FF.categoria, quem: !!FF.quem, pagamento: !!FF.pagamento, valor: !!(FF.vmin || FF.vmax) };
  const cab = list.length ? `<li class="lhead">${COLS.map(([c, t]) => `<button type="button" data-ord="${c}" class="${o.c === c ? 'on' : ''}${filtCol[c] ? ' filt' : ''}">${t}${o.c === c ? (o.d < 0 ? ' ↓' : ' ↑') : ''}</button>`).join('')}</li>` : '';
  $('lista').innerHTML = cab + list.map(r => {
    const d = new Date(Number(r.data.slice(0, 4)), Number(r.data.slice(5, 7)) - 1, Number(r.data.slice(8, 10)));
    const outroMes = r.mes !== state.mes, embaixo = outroMes ? MESES[d.getMonth()].slice(0, 3) + '/' + String(d.getFullYear()).slice(2) : SEM[d.getDay()];
    const tit = r.categoria || r.pagamento;
    const mais = r.pagamento === 'Entrada' || r.pagamento === 'Resgatar';
    const aberto = state.sel === r.id;
    return `<li class="${aberto ? 'sel' : ''}"><button type="button" class="lrow" data-id="${esc(r.id)}" aria-expanded="${aberto}"><span class="dia"><b>${esc(r.data.slice(8))}</b><span>${esc(embaixo)}</span></span>` +
      `<span class="mid"><b>${esc(tit)}</b>${r.nota ? `<span class="lnota">${esc(r.nota)}</span>` : ''}<span class="lmeta">${esc(metaLanc(r))}</span></span>` +
      `<span class="dk c-cat">${r.categoria ? esc(r.categoria) : '<i class="semcat">—</i>'}</span><span class="dk c-nota">${esc([r.nota, r.parcelas > 1 ? 'parcela ' + r.parcela + '/' + r.parcelas : ''].filter(Boolean).join(' · '))}</span>` +
      `<span class="dk c-aba">${esc(r.aba || '')}</span><span class="dk c-quem">${esc(r.quem || '')}</span>` +
      `<span class="val"><b class="${mais ? 'entra' : ''}">${(() => {   // parte de quem está sendo visto: valor cheio riscado e, embaixo, a parte (como na fatura)
        const v = Number(r.valor) || 0, k = parteDe(r);
        return k < 1 ? `<s>${esc(brl.format(v))}</s>${esc(brl.format(v * k))}` : (mais ? '+ ' : '') + esc(brl.format(v));
      })()}</b>` +
      `<span class="tag" style="--c:${esc(corPag(r.pagamento))};--fg:${fgPag(r.pagamento)}">${esc(r.pagamento)}</span></span></button>` +
      (aberto ? acoesLanc(r) : '') + `</li>`;
  }).join('') + (total > LIM ? `<li class="lmais">Mostrando ${LIM} de ${total}. Use a busca ou os filtros para ver menos.</li>` : '');
  renderFiltros();   // por último: o painel aberto se posiciona com a tela já montada
}
/* quem lançou: 'por' é quem criou; 'editPor'/'editEm', quem mudou por último pelo formulário.
   Os lançados antes disso guardavam só 'pessoa' (quem salvou); os que vieram da planilha têm origem 'planilha'. */
const dois = n => String(n).padStart(2, '0');
function autorQuando(t, comAs) {
  const d = new Date(Number(t)); if (!t || isNaN(d)) return '';
  const dia = dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + (d.getFullYear() !== new Date().getFullYear() ? '/' + String(d.getFullYear()).slice(2) : '');
  return dia + (comAs ? ' às ' : ' ') + dois(d.getHours()) + ':' + dois(d.getMinutes());
}
function autoria(r) {
  if (r.auto) return { tipo: 'auto', nome: 'Automático', quando: r.criado };
  if (r.origem === 'planilha') return { tipo: 'planilha', nome: 'Planilha' };
  return { nome: r.por || r.pessoa || '', quando: r.criado, edit: r.editPor ? { nome: r.editPor, quando: r.editEm } : null };
}
function autoriaLinhas(r) {   // texto do balão que aparece ao passar o mouse num lançamento (computador)
  const a = autoria(r), em = t => t ? ' em ' + autorQuando(t, true) : '';
  if (a.tipo === 'planilha') return ['Veio da planilha'];
  if (a.tipo === 'auto') return ['Lançado automaticamente' + em(a.quando)];
  const l = [(a.nome ? 'Lançado por ' + a.nome : 'Lançado') + em(a.quando)];
  if (a.edit) l.push('Editado por ' + (a.edit.nome || '—') + em(a.edit.quando));
  return l;
}
/* Lista no celular: anotação numa linha própria (até 2 linhas) e, embaixo, lista e pagador sempre à vista */
const nomeLista = a => a === 'Casal' ? 'Lista do casal' : 'Lista ' + (a === 'Mari' ? 'da Mari' : 'do Alex');
function rotuloQuem(r) {
  const q = r.quem || QUEM_PADRAO[r.aba] || 'Os dois', p = String(r.pagamento || '');
  if (q === BAYER) return p === 'Entrada' ? ['Reembolso', 'Bayer'] : ['Pagador', 'Bayer (reembolso)'];
  if (p === 'Entrada') return ['Recebe', q];
  if (p.startsWith('Pagar')) return ['Parte de', q];
  return ['Pagador', q];
}
function metaLanc(r) {
  const [rot, q] = rotuloQuem(r);
  return [nomeLista(r.aba), rot + ': ' + q, r.parcelas > 1 ? 'parcela ' + r.parcela + '/' + r.parcelas : ''].filter(Boolean).map(t => t.replace(/ /g, '\u00a0')).join(' · ');   // quebra só entre um item e outro
}
function detalhesLanc(r) {   // ao tocar num lançamento: tudo por extenso (no computador largo a tabela já mostra)
  const d = new Date(Number(r.data.slice(0, 4)), Number(r.data.slice(5, 7)) - 1, Number(r.data.slice(8, 10)));
  const v = Number(r.valor) || 0, [rot, q] = rotuloQuem(r);
  let quem = q;
  if (q === 'Os dois' && rot === 'Pagador') { const a = share('Alex', r.categoria, r.mes); quem = `Os dois — Alex ${brl.format(v * a)} · Mari ${brl.format(v * (1 - a))}`; }
  const linhas = [['Data', SEM[d.getDay()] + ', ' + r.data.slice(8) + '/' + r.data.slice(5, 7) + '/' + r.data.slice(0, 4)], ['Categoria', r.categoria || '—'],
    ...(r.nota ? [['Anotação', r.nota]] : []), ['Lista', nomeLista(r.aba).replace('Lista ', '')], [rot, quem], ['Pagamento', r.pagamento || '—'],
    ...(r.parcelas > 1 ? [['Parcela', r.parcela + ' de ' + r.parcelas]] : []), ['Valor', brl.format(v)]];
  return `<dl class="ldet">${linhas.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${esc(x)}</dd>`).join('')}</dl>`;
}
function partePessoa(r, P) {   // quanto de um lançamento de outra lista é de P: Os dois = a % da categoria; quem = P = tudo
  const q = qConta(r.quem || QUEM_PADRAO[r.aba] || 'Os dois');
  if (q === P) return 1;
  if (q !== 'Os dois' || r.aba === P) return 0;
  return share(P, r.categoria, r.mes);
}
function acoesLanc(r) {
  const irmas = r.grupo ? [...rows.values()].filter(x => x.grupo === r.grupo).length : 0, id = esc(r.id);
  if (state.selDel && irmas > 1) return detalhesLanc(r) + `<div class="lacoes"><button type="button" class="lex conf" data-acao="excluir" data-id="${id}">Só esta parcela</button>` +
    `<button type="button" class="lex conf" data-acao="excluirtodas" data-id="${id}">Todas as ${irmas} parcelas</button></div>`;
  return detalhesLanc(r) + `<div class="lacoes"><button type="button" class="led" data-acao="editar" data-id="${id}">Editar</button>` +
    `<button type="button" class="lex${state.selDel ? ' conf' : ''}" data-acao="excluir" data-id="${id}">${state.selDel ? 'Toque de novo para excluir' : 'Excluir'}</button></div>`;
}
/* balão de quem lançou: aparece ao parar o mouse sobre um lançamento e some ao tirar */
const MOUSE = matchMedia('(hover: hover) and (pointer: fine)');
let balaoT = 0, balaoRow = null;
function escondeBalao() { clearTimeout(balaoT); balaoT = 0; balaoRow = null; $('balao').hidden = true; }
function mostraBalao(btn, x) {
  const r = rows.get(btn.dataset.id), el = $('balao'); if (!r || !btn.isConnected) return;
  el.innerHTML = autoriaLinhas(r).map(t => `<span>${esc(t)}</span>`).join('');
  el.hidden = false;
  const b = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, m = 8;
  const left = Math.max(m, Math.min(innerWidth - w - m, x - w / 2)), cima = b.top - h - 8 >= m;
  el.style.left = left + 'px'; el.style.top = (cima ? b.top - h - 8 : b.bottom + 8) + 'px';
  el.classList.toggle('baixo', !cima); el.style.setProperty('--sx', Math.max(12, Math.min(w - 12, x - left)) + 'px');
}
$('lista').addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || !MOUSE.matches) return;
  const btn = e.target.closest('button.lrow');
  if (btn !== balaoRow) {
    escondeBalao();
    if (!btn) return;
    balaoRow = btn; const x = e.clientX;
    balaoT = setTimeout(() => { if (balaoRow === btn) mostraBalao(btn, x); }, 350);
  }
});
$('lista').addEventListener('pointerleave', escondeBalao);
$('lista').addEventListener('pointerdown', escondeBalao);
addEventListener('scroll', () => { if (balaoRow) escondeBalao(); }, { passive: true, capture: true });
function limpaBusca() { state.busca = ''; $('busca').value = ''; state.sel = null; state.selDel = false; renderLista(); }
$('busca').addEventListener('input', e => { state.busca = e.target.value; state.sel = null; state.selDel = false; renderLista(); });
$('busca').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } else if (e.key === 'Escape') { e.stopPropagation(); limpaBusca(); } });
$('busca').addEventListener('search', e => { if (!e.target.value) limpaBusca(); });
$('blimpa').addEventListener('click', () => { limpaBusca(); $('busca').focus(); });
$('bescopo').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.bescopo = b.dataset.v === 'Todos os meses' ? 'tudo' : 'mes'; state.sel = null; state.selDel = false; renderLista(); });
const zero = x => Math.abs(x) < 0.005 ? 0 : x;
function pctAlexDe(d, cat, mes) {
  const m = mes || state.mes, x = d.meses && d.meses[cat] ? d.meses[cat][m] : undefined;
  if (typeof x === 'number') return x;                                   // ajuste só deste mês
  const v = (d.categorias || {})[cat];
  return typeof v === 'number' ? v : (typeof d.padrao === 'number' ? d.padrao : 0.5);
}
function pctAlex(cat, mes) { return pctAlexDe(divisao, cat, mes); }
function calcFaturas(mes) {
  const res = {};
  for (const c of CARTOES) res[c] = { Alex: 0, Mari: 0, compras: 0, pagos: 0, itens: [] };
  for (const r of rows.values()) {
    if (r.mes !== mes) continue;
    const pag = String(r.pagamento || '');
    let c = null, s = 0;
    if (CARTOES.includes(pag)) { c = pag; s = 1; }
    else if (pag.startsWith('Pagar ') && CARTOES.includes(pag.slice(6))) { c = pag.slice(6); s = -1; }
    if (!c) continue;
    const v = Number(r.valor) || 0, q = qConta(r.quem || QUEM_PADRAO[r.aba] || 'Os dois');
    const pa = q === 'Alex' ? 1 : q === 'Os dois' ? pctAlex(r.categoria, r.mes) : 0;
    const pm = q === 'Mari' ? 1 : q === 'Os dois' ? 1 - pctAlex(r.categoria, r.mes) : 0;
    res[c].Alex += v * s * pa; res[c].Mari += v * s * pm;
    if (s > 0) res[c].compras += v; else res[c].pagos += v;
    res[c].itens.push({ r, s });
  }
  return res;
}
function calcSaldo(P, mes) {
  const O = P === 'Alex' ? 'Mari' : 'Alex', ate = mes + '-31';
  const casalCats = ordem('casal').filter(c => c !== 'Outros Casal');
  const parte = (cat, m) => casalCats.includes(cat) ? share(P, cat, m) : share(P, 'Outros Casal', m);
  let conta = 0;
  for (const r of rows.values()) {
    if (!(String(r.data) <= ate)) continue;
    const p = String(r.pagamento || ''), v = Number(r.valor) || 0, quem = qConta(r.quem || QUEM_PADRAO[r.aba] || 'Os dois');
    const sai = p === 'Débito' || p.startsWith('Pagar');
    if (r.aba === P) {
      if (p === 'Entrada') conta += v;
      if (sai) conta -= v;
      if (p === 'Acerto') conta -= v;
      if (p === 'Guardar') conta -= v; else if (p === 'Resgatar') conta += v;
    } else if (r.aba === O) {
      if (p === 'Acerto') conta += v;
    } else if (r.aba === 'Casal') {
      if (sai) conta -= quem === P ? v : quem === O ? 0 : v * parte(r.categoria, r.mes);
      if (p === 'Guardar' || p === 'Resgatar') {
        const carga = quem === P ? 1 : quem === 'Os dois' ? share(P, r.categoria, r.mes) : 0;
        conta += (p === 'Resgatar' ? 1 : -1) * v * carga;
      }
    }
  }
  for (const m of movs.values()) {
    if (!(String(m.data) <= ate)) continue;
    const efeito = m.tipo === 'Resgatei' ? 1 : m.tipo === 'Guardei' ? -1 : 0;
    if (!efeito) continue;
    const v = Number(m.valor) || 0;
    if (m.dono === P) conta += efeito * v;
    else if (m.dono === 'Casal' && (CAIXINHAS.Casal || []).includes(m.caixinha)) conta += efeito * v * share(P, m.caixinha, m.mes || String(m.data).slice(0, 7));
  }
  const f = calcFaturas(mes);
  let faturas = 0;
  for (const c of CARTOES) faturas += Math.round(zero(f[c][P]) * 100) / 100;   // parte de cada cartão já em centavos: sobras de arredondamento do rateio não viram ±0,01
  let caixinhas = 0;
  const liqCx = (d, n) => { const l = liquidoCx(d, n); return l ? l.liq : saldoCx(d, n).saldo; };   // líquido, igual ao da aba Caixinhas
  for (const n of CAIXINHAS[P] || []) caixinhas += liqCx(P, n);
  for (const n of CAIXINHAS.Casal || []) caixinhas += share(P, n, mes) * liqCx('Casal', n);
  return { conta: zero(conta), faturas: zero(faturas), livre: zero(conta - faturas), caixinhas: zero(caixinhas) };
}
const NFC = '<svg class="nfc" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 7.5a6 6 0 0 1 0 9M12 5a9.5 9.5 0 0 1 0 14M15.5 2.8a13 13 0 0 1 0 18.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
function renderFaturas() {
  const f = calcFaturas(state.mes), mesNome = nomeMes(state.mes);
  $('ftot').textContent = 'Faturas de ' + mesNome.split(' ')[0].toLowerCase();
  const tot = { Alex: 0, Mari: 0 };
  const cent = x => Math.round(zero(x) * 100) / 100;   // soma das partes como aparecem nos cartões (mesmo número do topo)
  for (const c of CARTOES) { tot.Alex += cent(f[c].Alex); tot.Mari += cent(f[c].Mari); }
  $('fpess').innerHTML = ['Alex', 'Mari'].map(p => `<div class="${p === me ? 'eu' : ''}"><span>${esc(p)}${p === me ? ' (você)' : ''}</span><b>${esc(brl.format(zero(tot[p])))}</b></div>`).join('');
  $('fcards').innerHTML = CARTOES.map(c => {
    const x = f[c], total = zero(x.Alex + x.Mari);
    const itens = x.itens.slice().sort((a, b) => cmp(a.r.data, b.r.data) || (a.r.criado || 0) - (b.r.criado || 0));
    const aberto = fatAberta && fatAberta.startsWith(c + '|') ? fatAberta.slice(c.length + 1) : '';
    const num = (quem, val, cls, rot) => `<button type="button" class="${cls}" data-fat="${esc(c + '|' + quem)}" aria-expanded="${aberto === quem}"` +
      ` aria-label="${esc(rot + ': ' + brl.format(val) + ' — ver lançamentos')}">${rot !== 'Total' ? `<span>${esc(rot)}</span>` : ''}<b>${esc(brl.format(val))}<i class="chev" aria-hidden="true"></i></b></button>`;
    return `<article class="cc"><div class="plast" style="--g:${esc(gradCartao(c))}">` +   // a frente do cartão, no formato de um cartão de crédito
      `<div class="ptopo"><i class="chip" aria-hidden="true"></i>${NFC}</div>` +
      `<div class="pmeio"><span class="prot">Fatura de ${esc(mesNome.split(' ')[0].toLowerCase())}</span>${num('total', total, 'fnum big', 'Total')}` +
      `<span class="sub">Compras ${esc(brl.format(x.compras))} · Pagamentos ${esc(brl.format(x.pagos))}</span></div>` +
      `<div class="pbase"><div class="sp">${num('Alex', zero(x.Alex), 'fpes', 'Alex')}${num('Mari', zero(x.Mari), 'fpes', 'Mari')}</div><h3>${esc(c)}</h3></div></div>` +
      (total > 0.004 ? `<button type="button" class="fpagar" data-pagar="${esc(c)}">Pagar fatura</button>` : x.compras > 0.004 ? '<span class="fpaga">✓ Fatura paga</span>' : '') +
      (aberto ? listaFatura(itens, aberto, aberto === 'total' ? total : zero(x[aberto])) : '') + `</article>`;
  }).join('');
}
/* Lançamentos que formam o número tocado (total do cartão, ou a parte do Alex/da Mari).
   Gasto dividido entre os dois: valor cheio riscado e, na frente, a parte de quem está sendo visto. */
let fatAberta = null;
function listaFatura(itens, V, soma) {
  const lis = itens.map(({ r, s }) => {
    const q0 = r.quem || QUEM_PADRAO[r.aba] || 'Os dois', v = Number(r.valor) || 0, q = qConta(q0);
    const parte = V === 'total' ? 1 : V === 'Alex' ? (q === 'Alex' ? 1 : q === 'Os dois' ? pctAlex(r.categoria, r.mes) : 0) : (q === 'Mari' ? 1 : q === 'Os dois' ? 1 - pctAlex(r.categoria, r.mes) : 0);
    if (!parte) return '';
    const lista = r.aba === 'Casal' ? 'Lista do casal' : 'Lista ' + (r.aba === 'Alex' ? 'do Alex' : 'da Mari');
    const outro = (r.aba === 'Alex' || r.aba === 'Mari') && (q === 'Alex' || q === 'Mari') && q !== r.aba;
    const pagador = q0 === BAYER ? 'Pagador: Bayer (reembolso)' : q === 'Os dois' ? 'Pagador: os dois (dividido)' : 'Pagador: ' + q;
    const desc = ([r.nota, r.categoria].filter(Boolean).join(' · ') || (s < 0 ? 'Pagamento da fatura' : r.pagamento)) + (r.parcelas > 1 ? ' (' + r.parcela + '/' + r.parcelas + ')' : '');
    const sn = s < 0 ? '− ' : '';
    const valor = parte < 1 ? `<s>${sn}${esc(brl.format(v))}</s><b>${sn}${esc(brl.format(v * parte))}</b>` : `<b>${sn}${esc(brl.format(v))}</b>`;
    return `<li><span class="fd">${esc(r.data.slice(8))}/${esc(r.data.slice(5, 7))}</span>` +
      `<span class="fdesc"><b>${esc(desc)}</b><small>${esc(lista)} · <span class="${outro ? 'fout' : ''}">${esc(pagador)}</span></small></span>` +
      `<span class="fv">${valor}</span></li>`;
  }).join('');
  if (!lis) return `<p class="fvazio">Nenhum lançamento ${V === 'total' ? 'neste cartão' : 'de ' + esc(V) + ' neste cartão'} no mês.</p>`;
  return `<ul class="flista">${lis}<li class="fsoma"><span></span><span>Soma</span><b>${esc(brl.format(soma))}</b></li></ul>`;
}
$('fcards').addEventListener('click', e => {
  const pg = e.target.closest('[data-pagar]'); if (pg) { abrirPagar(pg.dataset.pagar); return; }
  const b = e.target.closest('[data-fat]'); if (!b) return;
  fatAberta = fatAberta === b.dataset.fat ? null : b.dataset.fat;
  renderFaturas();
});

/* ---------- pagar fatura direto no cartão ----------
   Grava o mesmo lançamento "Pagar <cartão>" que antes se fazia no Lançar: aba = de quem é a conta que paga,
   quem = de quem é a parte da fatura que está sendo paga. "Total" vira dois lançamentos (parte do Alex e parte da Mari). */
const pf = { c: null, parte: 'total', conta: 'Alex', partes: { total: 0, Alex: 0, Mari: 0 } };
const valTxt = n => n > 0.004 ? n.toFixed(2).replace('.', ',') : '';
function dataPadraoMes(mes) {
  const h = hoje();
  if (mes === h.slice(0, 7)) return h;
  if (mes < h.slice(0, 7)) { const [y, m] = mes.split('-').map(Number); return mes + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0'); }
  return mes + '-01';
}
function abrirPagar(c) {
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  const x = calcFaturas(state.mes)[c]; if (!x) return;
  const pos = v => Math.max(0, zero(v));
  pf.c = c; pf.partes = { Alex: pos(x.Alex), Mari: pos(x.Mari) }; pf.partes.total = zero(pf.partes.Alex + pf.partes.Mari);
  pf.parte = pf.partes.Alex > 0 && pf.partes.Mari > 0 ? 'total' : pf.partes.Mari > 0 ? 'Mari' : pf.partes.Alex > 0 ? 'Alex' : 'total';
  pf.conta = /Mari/.test(c) ? 'Mari' : /Alex/.test(c) ? 'Alex' : (me === 'Mari' ? 'Mari' : 'Alex');
  $('pft').textContent = 'Pagar fatura do ' + c;
  $('pfp').textContent = 'Fatura de ' + nomeMes(state.mes).split(' ')[0].toLowerCase() + ': falta pagar ' + brl.format(pf.partes.total) + '.';
  $('pfval').value = valTxt(pf.partes[pf.parte]);
  $('pfdata').value = dataPadraoMes(state.mes);
  $('pferr').hidden = true;
  renderPagar(); $('pfat').hidden = false;
}
function renderPagar() {
  const op = (k, rot) => `<button type="button" data-parte="${k}" aria-pressed="${pf.parte === k}"${k !== 'total' && pf.partes[k] <= 0.004 ? ' disabled' : ''}><span>${rot}</span><b>${esc(brl.format(pf.partes[k]))}</b></button>`;
  $('pfpartes').innerHTML = op('total', 'Total') + op('Alex', 'Parte do Alex') + op('Mari', 'Parte da Mari');
  $('pfconta').innerHTML = segHTML(['Alex', 'Mari'], pf.conta);
}
function fecharPagar() { fechaTeclado(); $('pfat').hidden = true; }
$('pfpartes').addEventListener('click', e => { const b = e.target.closest('button[data-parte]'); if (!b) return; pf.parte = b.dataset.parte; $('pfval').value = valTxt(pf.partes[pf.parte]); renderPagar(); });
$('pfconta').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; pf.conta = b.dataset.v; renderPagar(); });
$('pfcancel').addEventListener('click', fecharPagar);
$('pfat').addEventListener('click', e => { if (e.target === $('pfat')) fecharPagar(); });
$('pfok').addEventListener('click', pagarFatura);
$('pfval').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); pagarFatura(); } });
function pagarFatura() {
  const erroPf = t => { $('pferr').textContent = t; $('pferr').hidden = false; };
  const v = num($('pfval').value), d = $('pfdata').value;
  if (!(v > 0)) return erroPf('Digite o valor do pagamento.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return erroPf('Escolha a data do pagamento.');
  const val = Math.round(v * 100) / 100, c = pf.c, agora = Date.now();
  let partes;
  if (pf.parte === 'Alex' || pf.parte === 'Mari') partes = [[pf.parte, val]];
  else {
    const A = pf.partes.Alex, M = pf.partes.Mari, T = A + M;
    if (T <= 0.004) partes = [[pf.conta, val]];
    else { const a = Math.round(val * A / T * 100) / 100; partes = [['Alex', a], ['Mari', Math.round((val - a) * 100) / 100]].filter(p => p[1] > 0.004); }
  }
  const base = { aba: pf.conta, data: d, mes: d.slice(0, 7), pagamento: 'Pagar ' + c, categoria: '', nota: 'Pagamento da fatura', pessoa: me || '', por: me || '', atualizado: agora };
  const b = writeBatch(fs), ids = [];
  partes.forEach(([q, x], i) => { const ref = doc(collection(fs, 'lancamentos')); ids.push(ref.id); b.set(ref, { ...base, quem: q, valor: x, criado: agora + i }); });
  grava(b.commit());
  fecharPagar();
  ofereceDesfazer('Pagamento de ' + brl.format(val) + ' no ' + c + ' lançado', () => { const bd = writeBatch(fs); for (const id of ids) bd.delete(doc(fs, 'lancamentos', id)); grava(bd.commit()); });
}

/* ---------- orçamento ---------- */
const ordem = g => ORC_CATS[g] || [];
const slug = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const orcRef = (escopo, g, cat) => doc(fs, 'orcamentos', [escopo, slug(g), slug(cat)].join('-'));
function rebuildOrc() {
  orc.padrao = {}; orc.meses = {};
  for (const d of orcDocs.values()) {
    if (!d || typeof d.valor !== 'number' || !(d.g in ORC_CATS) || typeof d.cat !== 'string') continue;
    const alvo = d.escopo === 'padrao' ? orc.padrao : /^\d{4}-\d{2}$/.test(d.escopo || '') ? (orc.meses[d.escopo] = orc.meses[d.escopo] || {}) : null;
    if (alvo) (alvo[d.g] = alvo[d.g] || {})[d.cat] = d.valor;
  }
}
const valPadrao = (g, cat) => { const p = orc.padrao[g] && orc.padrao[g][cat]; return typeof p === 'number' ? p : 0; };
function orcEf(g, cat) {
  const m = orc.meses[state.mes] && orc.meses[state.mes][g];
  if (m && typeof m[cat] === 'number') return { v: m[cat], mes: true };
  return { v: valPadrao(g, cat), mes: false };
}
const share = (P, cat, mes) => P === 'Alex' ? pctAlex(cat, mes) : 1 - pctAlex(cat, mes);
function calcGastos(mes, ate) {
  const list = [...rows.values()].filter(r => r.mes === mes && (!ate || String(r.data) <= ate));
  const casalCats = ordem('casal').filter(c => c !== 'Outros Casal');
  const sg = r => r.pagamento === 'Resgatar' ? -1 : 1, val = r => Number(r.valor) || 0, q = r => r.quem || QUEM_PADRAO[r.aba] || 'Os dois';
  const G = { casal: {}, Alex: {}, Mari: {} };
  const cxMes = (dono, nome) => {
    if (!(CAIXINHAS[dono] || []).includes(nome)) return 0;
    let x = 0;
    for (const m of movs.values()) if (m.dono === dono && m.caixinha === nome && String(m.data).slice(0, 7) === mes && (!ate || String(m.data) <= ate)) { if (m.tipo === 'Guardei') x += Number(m.valor) || 0; else if (m.tipo === 'Resgatei') x -= Number(m.valor) || 0; }
    return x;
  };
  // Gasto de uma categoria = compras + o que foi guardado na caixinha no mês (já descontado o que foi resgatado).
  // O resgate só desconta o que foi guardado: ele não "apaga" compras, que continuam sendo consumo (vão para a fatura).
  const caixa = r => r.pagamento === 'Guardar' || r.pagamento === 'Resgatar';
  const gasto = (compras, guardado) => compras + Math.max(0, guardado);
  for (const cat of casalCats) {
    const cxv = cxMes('Casal', cat);
    const C = { all: 0, dois: 0, Alex: 0, Mari: 0 }, S = { all: cxv, dois: cxv, Alex: 0, Mari: 0 };
    for (const r of list) if (r.categoria === cat && q(r) !== BAYER) {
      const alvo = caixa(r) ? S : C, x = sg(r) * val(r), w = q(r);
      alvo.all += x; if (w === 'Os dois') alvo.dois += x; else if (w === 'Alex' || w === 'Mari') alvo[w] += x;
    }
    G.casal[cat] = gasto(C.all, S.all);
    for (const P of ['Alex', 'Mari']) G[P][cat] = gasto(C[P] + share(P, cat, mes) * C.dois, S[P] + share(P, cat, mes) * S.dois);
  }
  { let tot = 0, dois = 0; const meu = { Alex: 0, Mari: 0 };
    for (const r of list) if (r.aba === 'Casal' && q(r) !== BAYER && !String(r.pagamento).startsWith('Pagar') && !casalCats.includes(r.categoria)) { const x = val(r); tot += x; const w = q(r); if (w === 'Os dois') dois += x; else if (w in meu) meu[w] += x; }
    G.casal['Outros Casal'] = tot; G.Alex['Outros Casal'] = meu.Alex + share('Alex', 'Outros Casal', mes) * dois; G.Mari['Outros Casal'] = meu.Mari + share('Mari', 'Outros Casal', mes) * dois; }
  for (const P of ['Alex', 'Mari']) {
    const O = P === 'Alex' ? 'Mari' : 'Alex', dele = r => q(r) !== BAYER && ((r.aba === P && q(r) !== O) || (r.aba === O && q(r) === P));
    const ind = ordem(P).filter(c => c !== 'Outros Individual');
    for (const cat of ind) {
      let c = 0, g = cxMes(P, cat);
      for (const r of list) if (r.categoria === cat && dele(r)) { if (caixa(r)) g += sg(r) * val(r); else c += val(r); }
      G[P][cat] = gasto(c, g);
    }
    if (ordem(P).includes('Outros Individual')) {
      const excl = new Set([...ind, ...casalCats]); let x = 0;
      for (const r of list) { const pg = String(r.pagamento); if (pg === 'Entrada' || pg === 'Acerto' || pg.startsWith('Pagar')) continue; if (dele(r) && !excl.has(r.categoria)) x += val(r); }
      G[P]['Outros Individual'] = x;
    }
  }
  return G;
}
const LAPIS = '<svg class="lapis" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ehBalde = cat => cat === 'Outros Casal' || cat === 'Outros Individual';
let orcSel = null, orcSelDel = false;
function linhaOrc(g, cat, o, gasto) {
  // todas as linhas no mesmo formato (com ou sem gasto); amarelo só perto do limite, não quando bateu exatamente o orçado
  const passou = gasto > o.v + 0.004, cheio = o.v > 0 && Math.abs(gasto - o.v) < 0.005;
  const pct = o.v > 0 ? Math.min(100, gasto / o.v * 100) : (gasto > 0 ? 100 : 0);
  const cls = passou ? 'passou' : pct >= 85 && !cheio ? 'alto' : '';
  const aberto = orcSel === g + '|' + cat, mudou = orcFlash === g + '|' + cat;
  return `<li class="${aberto ? 'sel' : ''}${mudou ? ' mudou' : ''}"><button type="button" class="orow" data-g="${esc(g)}" data-cat="${esc(cat)}" aria-expanded="${aberto}">` +
    `<span class="o1"><b>${esc(cat)}</b>` +
    `<span class="ov"><span><span class="${passou ? 'neg' : ''}">${esc(brl.format(zero(gasto)))}</span> de <b>${esc(brl.format(o.v))}</b></span>` +
    `${o.mes ? '<span class="mes">valor só deste mês</span>' : ''}</span></span>` +
    // barra: degradê verde → azul → amarelo preso ao trilho inteiro, então quanto mais gasta, mais cores aparecem; passou do orçado: vermelho
    (o.v > 0 || gasto > 0.004 ? `<span class="barra fina"><i class="${passou ? 'passou' : 'grad'}" style="width:${pct.toFixed(1)}%${!passou && pct > 0.5 ? ';background-size:' + (10000 / pct).toFixed(1) + '% 100%' : ''}"></i></span>` : '') + `</button>` +   // sem orçamento e sem gasto: sem barra
    (aberto ? `<div class="lacoes"><button type="button" class="led" data-lin="editar" data-g="${esc(g)}" data-c="${esc(cat)}">Editar</button>` +
      (ehBalde(cat) ? '' : `<button type="button" class="lex${orcSelDel ? ' conf' : ''}" data-lin="excluir" data-g="${esc(g)}" data-c="${esc(cat)}">${orcSelDel ? 'Toque de novo para excluir' : 'Excluir'}</button>`) + `</div>` : '') + `</li>`;
}
let gid = 0;
const grupo = (titulo, corpo, orcado) => { const id = 'gt' + (++gid); return `<section class="card og" aria-labelledby="${id}"><h3 class="ogt" id="${id}"><span>${esc(titulo)}</span><span>${esc(brl.format(orcado))}</span></h3>${corpo}</section>`; };
function renderOrcamento(forcar) {
  if (arr) return;   // arrastando uma categoria: desenha de novo quando soltar
  const V = orcV();
  $('otit').textContent = 'Orçamento de ' + nomeMes(state.mes).split(' ')[0].toLowerCase();
  $('ovisao').innerHTML = segHTML([perfil(), 'Casal'], V);
  if (!orcLoaded) { $('otot').textContent = '–'; $('osub').textContent = 'Carregando…'; $('ogrupos').innerHTML = '<section class="card"><p class="vazio">Carregando orçamento…</p></section>'; return; }
  const G = calcGastos(state.mes);
  let tO = 0, tG = 0, html = '';
  const LIN = [];
  const item = (g, cat, o, gasto) => { tO += o.v; tG += gasto; const r = { g, cat, o: o.v, gasto, fixo: fixoDe(g, cat), html: linhaOrc(g, cat, o, gasto) }; LIN.push(r); return r; };
  const bloco = (titulo, key, its) => {
    const parte = fx => {
      const sub = its.filter(r => r.fixo === fx), t = sub.reduce((x, r) => x + r.o, 0), nome = fx ? 'fixa' : 'variável';
      return `<div class="osec ${fx ? 'sfx' : 'svr'}"><div class="osh ${fx ? 'ofx' : 'ovr'}"><b>${fx ? 'Fixos' : 'Variáveis'}</b><span>${esc(brl.format(t))}</span></div>` +
        `<ul class="orc" data-fixo="${fx ? 1 : 0}">${sub.map(r => r.html).join('')}</ul>` + (sub.length ? '' : `<p class="ovz">Nenhuma categoria ${nome}.</p>`) + `</div>`;
    };
    return grupo(titulo, parte(true) + '<div class="odivisor" aria-hidden="true"></div>' + parte(false) +
      `<div class="edfoot"><button type="button" class="mais" data-nova="${esc(key)}" aria-label="Adicionar categoria ${esc(dosNome(key))}">+</button></div>`, its.reduce((x, r) => x + r.o, 0));
  };
  if (V === 'Casal') {
    html = bloco('Despesas do casal', 'casal', ordem('casal').map(cat => item('casal', cat, orcEf('casal', cat), G.casal[cat] || 0)));
  } else {
    const ind = ordem(V).map(cat => item(V, cat, orcEf(V, cat), G[V][cat] || 0));
    const cas = ordem('casal').map(cat => { const ot = orcEf('casal', cat); return item('casal', cat, { v: ot.v * share(V, cat, state.mes), mes: ot.mes }, G[V][cat] || 0); });
    html = bloco('Individual', V, ind) + bloco('Casal, parte ' + dosNome(V), 'casal', cas);
  }
  $('ogrupos').innerHTML = html;
  const sobra = zero(tO - tG);
  $('olbl').textContent = sobra < 0 ? 'Passou do orçamento' : 'Posso gastar';
  $('otot').textContent = brl.format(Math.abs(sobra)); $('otot').className = sobra < 0 ? 'neg' : '';
  $('osub').textContent = 'Gasto ' + brl.format(zero(tG)) + ' de ' + brl.format(tO);
  const pct = tO > 0 ? Math.min(100, tG / tO * 100) : 0;
  $('obar').style.width = pct.toFixed(1) + '%'; $('obar').className = tG > tO + 0.004 ? 'passou' : pct >= 85 ? 'alto' : '';
  $('oresumo').innerHTML = painelOrc(LIN, V, tO);   // resumo no fim da página: salário, orçamento total e não gasto
}
/* Resumo do orçamento (fim da página): salário, orçamento total e o que ainda não foi gasto nas categorias */
let orcSobrasAberto = false;
function painelOrc(L, V, tO) {
  const mesNome = nomeMes(state.mes).split(' ')[0].toLowerCase();
  const sobras = L.filter(r => (V === 'Casal' ? r.g === 'casal' : r.g === V) && r.o - r.gasto > 0.004).map(r => ({ cat: r.cat, x: r.o - r.gasto })).sort((a, b) => b.x - a.x);
  const naoGasto = sobras.reduce((t, r) => t + r.x, 0);
  const listaSobras = sobras.length ? sobras.slice(0, 3).map(r => esc(r.cat) + ' ' + esc(brl.format(r.x))).join(' · ') + (sobras.length > 3 ? ' e mais ' + (sobras.length - 3) : '') : 'Tudo o que foi orçado já foi gasto';
  const it = (cls, rot, val, det) => `<div class="pit ${cls}"><div class="pt1"><span>${rot}</span><b>${val}</b></div>${det ? `<small>${det}</small>` : ''}</div>`;
  let sal, tot;
  if (V === 'Casal') {
    const A = salarioDe('Alex', state.mes), M = salarioDe('Mari', state.mes);
    sal = it('', 'Salários', esc(brl.format(A.v + M.v)), A.def || M.def ? 'Alex ' + esc(brl.format(A.v)) + ' · Mari ' + esc(brl.format(M.v)) : 'Informe na visão do Alex e da Mari');
    tot = it('', 'Orçamento total', esc(brl.format(tO)), '');
  } else {
    const S = salarioDe(V, state.mes), dif = S.v - tO;
    sal = `<button type="button" class="pit pbt" id="osal" aria-label="Mudar o salário ${esc(dosNome(V))}"><div class="pt1"><span>Salário${LAPIS}</span><b>${S.def ? esc(brl.format(S.v)) : '<em>Informar</em>'}</b></div>` +
      (S.mes ? `<small><span class="mes">valor só de ${esc(mesNome)}</span></small>` : !S.def ? '<small>Toque para informar quanto entra por mês</small>' : '') +
      ((x => x ? `<small>Entra sozinho · próximo ${esc(x.data.slice(8))}/${esc(x.data.slice(5, 7))}: ${esc(brl.format(x.valor))}</small>` : '')(proxSalario(V))) + `</button>`;
    tot = it('', 'Orçamento total', esc(brl.format(tO)), S.def && S.v > 0 ? (dif >= -0.004 ? 'Sobram ' + esc(brl.format(dif)) + ' do salário' : '<span class="neg">Passa ' + esc(brl.format(-dif)) + ' do salário</span>') : '');
  }
  // não gasto: toca e abre a lista de quanto ainda falta gastar em cada categoria
  const ng = sobras.length
    ? `<button type="button" class="pit pbt ngbt" id="onaog" aria-expanded="${orcSobrasAberto}"><div class="pt1"><span>Orçamento não gasto ${V === 'Casal' ? 'casal' : 'individual'}</span><b>${esc(brl.format(naoGasto))}</b></div>` +
      (orcSobrasAberto ? '' : `<small>${listaSobras}</small>`) +
      `<span class="ngver">${orcSobrasAberto ? 'Ocultar' : 'Ver por categoria'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span></button>` +
      (orcSobrasAberto ? `<ul class="ngl">${sobras.map(r => `<li><span>${esc(r.cat)}</span><b>${esc(brl.format(r.x))}</b></li>`).join('')}</ul>` : '')
    : it('', 'Orçamento não gasto ' + (V === 'Casal' ? 'casal' : 'individual'), esc(brl.format(naoGasto)), listaSobras);
  let bay = '';
  if (V === 'Alex') {   // quanto a Bayer ainda deve (tudo até o fim do mês que está aberto)
    const ate = state.mes + '-31'; let gastos = 0, devolvido = 0;
    for (const r of rows.values()) {
      if (r.quem !== BAYER || !(String(r.data) <= ate)) continue;
      const pg = String(r.pagamento || ''), v = Number(r.valor) || 0;
      if (pg === 'Entrada') devolvido += v; else if (!pg.startsWith('Pagar') && pg !== 'Acerto') gastos += v;
    }
    const falta = gastos - devolvido;
    if (gastos > 0.004 || devolvido > 0.004) bay = it('', 'A receber da Bayer', `<span class="${falta < -0.004 ? 'neg' : ''}">${esc(brl.format(zero(falta)))}</span>`,
      'Gastos ' + esc(brl.format(gastos)) + ' · já devolvido ' + esc(brl.format(devolvido)) + (falta > 0.004 ? ' · lance o reembolso como Entrada com pagador Bayer' : ''));
  }
  return `<h3 class="ogt"><span>Resumo de ${esc(mesNome)}</span></h3><div class="painel">` + sal + tot + ng + bay + `</div>`;
}
/* Resumo: fixos x variáveis do mês e comparação com o mês anterior */
function totalVisao(G, V) {
  const m = new Map(), add = (c, x) => m.set(c, (m.get(c) || 0) + x);
  for (const c of ordem('casal')) add(c, V === 'Casal' ? (G.casal[c] || 0) : (G[V][c] || 0));
  if (V !== 'Casal') for (const c of ordem(V)) add(c, G[V][c] || 0);
  let t = 0; for (const x of m.values()) t += x;
  return { t, m };
}
function resumoOrc(V, FV) {
  const barra = (g, o) => { const p = o > 0 ? Math.min(100, g / o * 100) : (g > 0 ? 100 : 0); return `<div class="barra"><i class="${g > o + 0.004 ? 'passou' : p >= 85 ? 'alto' : ''}" style="width:${p.toFixed(1)}%"></i></div>`; };
  const linha = (rot, g, o, falta) => `<div class="ofv"><div class="ofv-t"><b>${rot}</b><span>${esc(brl.format(zero(g)))} de ${esc(brl.format(zero(o)))}</span></div>${barra(g, o)}` +
    `<small>${g > o + 0.004 ? 'passou ' + esc(brl.format(g - o)) : esc(falta(o - g))}</small></div>`;
  const passado = state.mes < hoje().slice(0, 7);
  let h = `<div class="ores">` +
    linha('Fixos', FV.fG, FV.fO, r => r < 0.005 ? 'tudo lançado' : passado ? brl.format(r) + ' do previsto não foi lançado' : 'faltam ' + brl.format(r) + ' pra lançar') +
    linha('Variáveis', FV.vG, FV.vO, r => (passado ? 'sobraram ' : 'sobram ') + brl.format(r)) + `</div>`;
  // comparação: no mês atual, até o mesmo dia; nos outros, o mês inteiro
  const ant = somaMes(state.mes, -1), nAnt = MESES[Number(ant.slice(5)) - 1], nEste = MESES[Number(state.mes.slice(5)) - 1];
  const atual = state.mes === hoje().slice(0, 7), dia = hoje().slice(8);
  const agora = totalVisao(atual ? calcGastos(state.mes, hoje()) : calcGastos(state.mes), V);
  const antes = totalVisao(atual ? calcGastos(ant, ant + '-' + dia) : calcGastos(ant), V);
  const inteiro = atual ? totalVisao(calcGastos(ant), V).t : antes.t;
  h += `<div class="ocomp"><p class="ocomp-t">Comparado a ${nAnt}</p>`;
  if (inteiro < 0.005) h += `<p>Nada lançado em ${nAnt}.</p>`;
  else {
    const dif = agora.t - antes.t, pct = antes.t > 0.005 ? Math.round(dif / antes.t * 100) : null;
    const tag = pct === null ? '' : ` <span class="${dif > 0.004 ? 'sobe' : dif < -0.004 ? 'desce' : ''}">${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%</span>`;
    h += atual
      ? `<p>Até o dia ${Number(dia)}: <b>${esc(brl.format(zero(agora.t)))}</b> agora e ${esc(brl.format(zero(antes.t)))} em ${nAnt}${tag}.</p><p>${nAnt.charAt(0).toUpperCase() + nAnt.slice(1)} fechou em ${esc(brl.format(zero(inteiro)))}.</p>`
      : `<p>${nEste.charAt(0).toUpperCase() + nEste.slice(1)}: <b>${esc(brl.format(zero(agora.t)))}</b> · ${nAnt}: ${esc(brl.format(zero(antes.t)))}${tag}.</p>`;
    const difs = [];
    for (const c of new Set([...agora.m.keys(), ...antes.m.keys()])) { const d = (agora.m.get(c) || 0) - (antes.m.get(c) || 0); if (Math.abs(d) >= 10) difs.push([c, d]); }
    const sobe = difs.filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3), desce = difs.filter(x => x[1] < 0).sort((a, b) => a[1] - b[1]).slice(0, 2);
    const fmt = l => l.map(([c, d]) => `${esc(c)} <span class="${d > 0 ? 'sobe' : 'desce'}">${d > 0 ? '+' : '−'}${esc(brl.format(Math.abs(d)))}</span>`).join(' · ');
    if (sobe.length) h += `<p class="ocat">Gastou mais: ${fmt(sobe)}</p>`;
    if (desce.length) h += `<p class="ocat">Gastou menos: ${fmt(desce)}</p>`;
  }
  return h + `</div>`;
}
$('ovisao').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.ovisao = b.dataset.v; orcSel = null; orcSelDel = false; renderOrcamento(true); escolhePessoa(b.dataset.v); });
const oed = { g: null, cat: null, esc: 'mes', btn: null };
function fecharOed() { fechaTeclado(); $('oed').hidden = true; oed.sal = null; if (oed.btn && oed.btn.isConnected) oed.btn.focus(); else { const b = $('ogrupos').querySelector(`button[data-g="${CSS.escape(oed.g || '')}"][data-cat="${CSS.escape(oed.cat || '')}"]`); if (b) b.focus(); } }
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('pfat').hidden) fecharPagar();
  else if (!$('oed').hidden) fecharOed();
  else if (cx.edit) { cx.edit = null; renderCaixinhas(true); }
  else if (!$('conta').hidden) $('conta').hidden = true;
  else if (!$('trocap').hidden) fechaTrocaPerfil();
});
$('ogrupos').addEventListener('click', e => {
  const lin = e.target.closest('button[data-lin]');
  if (lin) {
    const g = lin.dataset.g, cat = lin.dataset.c;
    if (lin.dataset.lin === 'editar') { orcSel = null; orcSelDel = false; renderOrcamento(true); abrirOed(g, cat); return; }
    if (!orcSelDel) { orcSelDel = true; renderOrcamento(true); return; }
    const nomes = gruposCats()[g].filter(c => c !== cat), antes = listasDoc ? JSON.parse(JSON.stringify(listasDoc)) : null;
    aplicarCategorias(g, nomes, new Map());
    orcSel = null; orcSelDel = false;
    ofereceDesfazer('Categoria ' + cat + ' excluída', () => { if (antes) grava(setDoc(doc(fs, 'config', 'listas'), antes)); });
    renderOrcamento(true); renderForm();
    return;
  }
  const b = e.target.closest('button[data-cat]'); if (!b) return;
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  const id = b.dataset.g + '|' + b.dataset.cat;
  orcSel = orcSel === id ? null : id; orcSelDel = false;
  renderOrcamento(true);
});
/* ---------- segurar e arrastar a categoria: muda a ordem e passa entre fixos e variáveis ---------- */
let orcFlash = null, flashT = 0, lp = null, arr = null;
function ajustaClasse(cl, g, cat, fixo, cats) {
  if (!cl[g]) cl[g] = { base: 'fixo', excecoes: cats.filter(c => c !== cat && !fixoDe(g, c)) };
  const k = cl[g], ex = (k.excecoes || []).filter(c => c !== cat);
  if ((k.base === 'fixo') !== fixo) ex.push(cat);
  k.excecoes = ex;
}
function lpFim() {   // soltou ou mexeu antes de pegar: não é arrasto
  if (!lp) return;
  clearTimeout(lp.t); lp.b.classList.remove('segura');
  if (lp.feito) lp.ate = Date.now() + 600; else lp = null;
}
const ordemCard = card => { const c = [...card.querySelectorAll('ul.orc[data-fixo] > li > button.orow')].map(b => b.dataset.cat); return [...c.filter(x => !ehBalde(x)), ...c.filter(ehBalde)]; };
$('ogrupos').addEventListener('pointerdown', e => {
  const b = e.target.closest('button.orow'); if (!b || arr || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (lp) { clearTimeout(lp.t); lp.b.classList.remove('segura'); }
  const at = { b, x0: e.clientX, y0: e.clientY, y: e.clientY, feito: false, ate: Infinity };
  at.t = setTimeout(() => { at.feito = true; b.classList.remove('segura'); pegaCategoria(b, at.y); }, 450);
  lp = at; b.classList.add('segura');
});
$('ogrupos').addEventListener('pointermove', e => {
  if (!lp || lp.feito) return;
  if (Math.hypot(e.clientX - lp.x0, e.clientY - lp.y0) > 10) lpFim(); else lp.y = e.clientY;
});
for (const ev of ['pointerup', 'pointercancel']) $('ogrupos').addEventListener(ev, () => { if (!arr) lpFim(); });
addEventListener('scroll', () => { if (lp && !lp.feito) lpFim(); }, { passive: true, capture: true });
$('ogrupos').addEventListener('contextmenu', e => { if (e.target.closest('button.orow')) e.preventDefault(); });
document.addEventListener('touchmove', e => { if (arr) e.preventDefault(); }, { passive: false });   // arrastando: a tela não rola com o dedo
function pegaCategoria(b, y) {
  if (!canWrite || !listasDoc || !b.isConnected) { if (!canWrite) toast('Este e-mail não tem acesso para mudar.'); lp = null; return; }
  const li = b.closest('li'), card = li.closest('.og'); if (!card) { lp = null; return; }
  li.classList.remove('sel'); const ac = li.querySelector('.lacoes'); if (ac) ac.remove(); orcSel = null; orcSelDel = false;
  const r = li.getBoundingClientRect(), ul = document.createElement('ul'), fant = li.cloneNode(true);
  fant.className = ''; ul.className = 'orc fantul'; ul.append(fant);
  Object.assign(ul.style, { left: (r.left - 8) + 'px', top: r.top + 'px', width: (r.width + 16) + 'px' });
  document.body.append(ul);
  li.classList.add('arrastando'); card.classList.add('arr'); document.body.classList.add('arrastando');
  arr = { li, card, g: b.dataset.g, cat: b.dataset.cat, fant: ul, dy: y - r.top, y, fixo0: fixoDe(b.dataset.g, b.dataset.cat), dom0: ordemCard(card), raf: 0 };
  // marca de saída: fica no lugar de onde a categoria saiu, enquanto ela estiver sobre a outra parte
  const orig = document.createElement('li'); orig.className = 'origem'; orig.hidden = true;
  orig.innerHTML = `<span>${esc(b.dataset.cat)}</span><small>saindo daqui</small>`;
  li.after(orig); arr.orig = orig;
  arr.sec0 = li.closest('.osec'); if (arr.sec0) arr.sec0.classList.add('saida');   // a parte de onde ela sai fica contornada o tempo todo
  if (navigator.vibrate) navigator.vibrate(15);
  addEventListener('pointermove', arrMove); addEventListener('pointerup', arrFim); addEventListener('pointercancel', arrCancela);
  posiciona(); arr.raf = requestAnimationFrame(arrRola);
}
function arrMove(e) { if (arr) { arr.y = e.clientY; posiciona(); } }
function posiciona() {
  const { li, card, y } = arr;
  arr.fant.style.top = (y - arr.dy) + 'px';
  const secs = [...card.querySelectorAll('.osec')];
  let sec = secs[0];
  for (const s of secs) if (y >= s.getBoundingClientRect().top) sec = s;
  const ul = sec.querySelector('ul.orc');
  const antes = [...ul.children].filter(x => x !== li).find(x => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
  if (li.parentNode !== ul || li.nextSibling !== antes) ul.insertBefore(li, antes);
  const outra = (ul.dataset.fixo === '1') !== arr.fixo0;   // em cima da outra parte: ela se expande, como pasta no iPhone
  for (const s of secs) { const vz = s.querySelector('.ovz'); if (vz) vz.hidden = !!s.querySelector('ul.orc > li'); s.classList.toggle('recebe', outra && s === sec); }
  // a categoria arrastada mostra para onde vai: borda e etiqueta na cor da parte de destino
  const destino = outra ? (ul.dataset.fixo === '1' ? 'Fixos' : 'Variáveis') : '', aqui = ul.dataset.fixo === '1';
  arr.fant.classList.toggle('pfx', aqui); arr.fant.classList.toggle('pvr', !aqui);   // a borda tem sempre a cor da parte em que ela está
  if (arr.orig) arr.orig.hidden = !outra;
  if (arr.dest !== destino) {
    arr.dest = destino; arr.fant.dataset.destino = destino; arr.fant.classList.toggle('vai', !!destino);
    if (destino && navigator.vibrate) navigator.vibrate(12);
  }
}
function arrRola() {   // perto da borda da tela, rola sozinho
  if (!arr) return;
  const m = 80, y = arr.y, h = innerHeight;
  const v = y < m ? -Math.ceil((m - y) / 6) : y > h - m ? Math.ceil((y - (h - m)) / 6) : 0;
  if (v) { scrollBy(0, v); posiciona(); }
  arr.raf = requestAnimationFrame(arrRola);
}
function limpaArr() {
  cancelAnimationFrame(arr.raf); arr.fant.remove(); if (arr.orig) arr.orig.remove(); if (arr.sec0) arr.sec0.classList.remove('saida');
  arr.li.classList.remove('arrastando'); arr.card.classList.remove('arr'); document.body.classList.remove('arrastando');
  removeEventListener('pointermove', arrMove); removeEventListener('pointerup', arrFim); removeEventListener('pointercancel', arrCancela);
  arr = null; if (lp) lp.ate = Date.now() + 600;
}
function arrCancela() { if (!arr) return; limpaArr(); renderOrcamento(true); }
function arrFim() {
  if (!arr) return;
  const { li, card, g, cat, fixo0, dom0 } = arr;
  const ul = li.closest('ul.orc'), fixo = !!ul && ul.dataset.fixo === '1', nova = ordemCard(card);
  limpaArr();
  const ordem0 = ordem(g), mesmas = nova.length === ordem0.length && ordem0.every(c => nova.includes(c));
  const mudouClasse = fixo !== fixo0, mudouOrdem = nova.join('|') !== dom0.join('|');
  if (!mesmas || !listasDoc || (!mudouClasse && !mudouOrdem)) { renderOrcamento(true); return; }
  const antes = JSON.parse(JSON.stringify(listasDoc)), novo = JSON.parse(JSON.stringify(listasDoc));
  novo.orcCats = { casal: [], Alex: [], Mari: [], ...(novo.orcCats || {}), [g]: nova };
  if (mudouClasse) { const cl = JSON.parse(JSON.stringify(CLASSE)); ajustaClasse(cl, g, cat, fixo, [...new Set([...gruposCats()[g], ...ordem0])]); novo.classe = cl; }
  orcFlash = g + '|' + cat; clearTimeout(flashT); flashT = setTimeout(() => { orcFlash = null; }, 1500);
  grava(setDoc(doc(fs, 'config', 'listas'), novo));
  if (mudouClasse) ofereceDesfazer(cat + ' agora é ' + (fixo ? 'fixo' : 'variável'), () => grava(setDoc(doc(fs, 'config', 'listas'), antes)));
  renderOrcamento(true);
}
// o toque que terminou o "segurar" não abre a categoria
$('ogrupos').addEventListener('click', e => { if (lp && lp.feito) { const vale = Date.now() < lp.ate; lp = null; if (vale) { e.preventDefault(); e.stopPropagation(); } } }, true);
$('ogrupos').addEventListener('click', e => { const b = e.target.closest('button[data-nova]'); if (b) abrirNova(b.dataset.nova, b.dataset.tipo); });
function abrirNova(key, tipo) {
  oed.sal = null; $('oautow').hidden = true;
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  orcSel = null; orcSelDel = false; renderOrcamento(true);
  oed.nova = true; oed.g = key; oed.cat = ''; oed.esc = 'todos'; oed.v0 = 0; oed.mes0 = false; oed.btn = null;
  oed.tipo = tipo === 'fixo' || tipo === 'variavel' ? tipo : (CLASSE[key] && CLASSE[key].base === 'fixo' ? 'fixo' : 'variavel');
  $('oedt').textContent = 'Nova categoria ' + dosNome(key);
  $('otipow').hidden = false; renderOtipo();
  $('onomel').hidden = false; $('ocatx').value = '';
  $('oedp').textContent = key === 'casal' ? 'Orçamento total do casal (pode deixar 0 e definir depois).' : 'Orçamento (pode deixar 0 e definir depois).';
  $('oval').value = '';
  $('opadrao').hidden = true; $('oerr').hidden = true;
  mostraDivisao(); renderOesc(); $('oed').hidden = false; $('ocatx').focus({ preventScroll: true });
}
/* ---------- divisão Alex × Mari (barra no editor da categoria do casal) ---------- */
function mostraDivisao() {
  const casal = oed.g === 'casal';
  $('odiv').hidden = !casal; if (!casal) return;
  const p = oed.nova ? (typeof divisao.padrao === 'number' ? divisao.padrao : 0.5) : pctAlex(oed.cat, state.mes);
  $('odr').value = String(Math.round(p * 100)); oed.div0 = Math.round(p * 100); oed.divMexeu = false;
  pintaDivisao();
}
function pintaDivisao() {
  const a = Number($('odr').value), v = num($('oval').value) || 0;
  $('odr').style.setProperty('--p', a + '%');
  $('odr').setAttribute('aria-valuetext', 'Alex ' + a + '%, Mari ' + (100 - a) + '%');
  $('odA').textContent = 'Alex ' + a + '%'; $('odM').textContent = 'Mari ' + (100 - a) + '%';
  $('odAv').textContent = brl.format(v * a / 100); $('odMv').textContent = brl.format(v * (100 - a) / 100);
}
$('odr').addEventListener('input', () => { oed.divMexeu = true; pintaDivisao(); });
$('oval').addEventListener('input', () => { if (oed.g === 'casal') pintaDivisao(); });
function salvaDivisao(cat, antigo, pct, esc) {   // grava a divisão como o valor: só neste mês ou em todos os meses
  const mes = state.mes;
  const d = { padrao: typeof divisao.padrao === 'number' ? divisao.padrao : 0.5, categorias: { ...(divisao.categorias || {}) }, meses: JSON.parse(JSON.stringify(divisao.meses || {})) };
  if (antigo && antigo !== cat) {
    if (antigo in d.categorias) { d.categorias[cat] = d.categorias[antigo]; delete d.categorias[antigo]; }
    if (antigo in d.meses) { d.meses[cat] = d.meses[antigo]; delete d.meses[antigo]; }
  }
  const tira = () => { if (d.meses[cat]) { delete d.meses[cat][mes]; if (!Object.keys(d.meses[cat]).length) delete d.meses[cat]; } };
  if (esc === 'todos') { d.categorias[cat] = pct; tira(); }
  else {
    const padraoCat = typeof d.categorias[cat] === 'number' ? d.categorias[cat] : d.padrao;
    if (Math.abs(padraoCat - pct) < 0.001) tira(); else { d.meses[cat] = d.meses[cat] || {}; d.meses[cat][mes] = pct; }
  }
  grava(setDoc(doc(fs, 'config', 'divisao'), d));
}
function abrirOed(g, cat) {
  oed.sal = null; oed.nova = false; $('otipow').hidden = true; $('oautow').hidden = true;
  oed.g = g; oed.cat = cat; oed.esc = 'mes';
  const o = orcEf(g, cat); oed.v0 = o.v; oed.mes0 = o.mes;
  const balde = ehBalde(cat);
  $('oedt').textContent = balde ? cat : 'Editar categoria';
  $('onomel').hidden = balde; $('ocatx').value = cat;
  const mesNome = nomeMes(state.mes).split(' ')[0].toLowerCase();
  $('oedp').textContent = (g === 'casal' ? 'Orçamento total do casal. ' : 'Orçamento. ') + (o.mes
    ? 'Em ' + mesNome + ' vale ' + brl.format(o.v) + ' só neste mês; o padrão dos outros meses é ' + brl.format(valPadrao(g, cat)) + '.'
    : 'Vale ' + brl.format(o.v) + ' em todos os meses (padrão).');
  oed.btn = null;
  $('oval').value = String(o.v).replace('.', ',');
  const divMes = g === 'casal' && divisao.meses && divisao.meses[cat] && typeof divisao.meses[cat][state.mes] === 'number';
  $('opadrao').hidden = !(o.mes || divMes); $('oerr').hidden = true;
  mostraDivisao(); renderOesc(); $('oed').hidden = false;
  focaValor();
}
// Põe o cursor no valor já selecionado (digitar substitui). setSelectionRange é o que funciona no iPhone.
function focaValor() { ativaValor($('oval')); }
function renderOtipo() {
  $('otipo').innerHTML = `<button type="button" data-v="fixo" aria-pressed="${oed.tipo === 'fixo'}">Fixa</button><button type="button" data-v="variavel" aria-pressed="${oed.tipo === 'variavel'}">Variável</button>`;
}
$('otipo').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; oed.tipo = b.dataset.v; renderOtipo(); });
function renderOesc() {
  const mesNome = nomeMes(state.mes).split(' ')[0].toLowerCase();
  $('oesc').innerHTML = `<button type="button" data-v="mes" aria-pressed="${oed.esc === 'mes'}">Só em ${esc(mesNome)}</button><button type="button" data-v="todos" aria-pressed="${oed.esc === 'todos'}">Todos os meses</button>`;
}
$('oesc').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; oed.esc = b.dataset.v; renderOesc(); });
$('ocancel').addEventListener('click', fecharOed);
$('oed').addEventListener('click', e => { if (e.target === $('oed')) fecharOed(); });
$('oval').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); salvarOrc(); } });
$('ocatx').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); focaValor(); } });
$('osalvar').addEventListener('click', salvarOrc);
$('oresumo').addEventListener('click', e => {
  if (e.target.closest('#osal')) abrirSalario(orcV());
  else if (e.target.closest('#onaog')) { orcSobrasAberto = !orcSobrasAberto; renderOrcamento(true); }
});
/* ---------- salário automático: entra como "Entrada" no 5º dia útil de cada mês ----------
   Dia útil = segunda a sexta, sem feriado nacional nem os dias em que os bancos fecham (Carnaval, Sexta-feira Santa,
   Corpus Christi). Um lançamento por mês com id fixo (sal-Alex-AAAA-MM), para dois aparelhos não lançarem em dobro;
   o mês fica anotado em config/salarios.auto, então se o lançamento for apagado ele não volta sozinho. */
const salAuto = { servidor: false, rodando: false, postados: new Set() };   // postados: o que este aparelho já lançou nesta sessão
const feriadosCache = {};
function feriados(ano) {
  if (feriadosCache[ano]) return feriadosCache[ano];
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mp = Math.floor((h + l - 7 * m + 114) / 31), dp = ((h + l - 7 * m + 114) % 31) + 1;
  const pascoa = ano + '-' + String(mp).padStart(2, '0') + '-' + String(dp).padStart(2, '0');
  const fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map(x => ano + '-' + x);
  return (feriadosCache[ano] = new Set([...fixos, ...[-48, -47, -2, 60].map(n => somaDias(pascoa, n))]));   // Carnaval (seg e ter), Sexta Santa, Corpus Christi
}
function quintoDiaUtil(mes) {
  const fer = feriados(Number(mes.slice(0, 4)));
  let d = mes + '-01', n = 0;
  for (;;) { const wd = new Date(d + 'T12:00:00Z').getUTCDay(); if (wd !== 0 && wd !== 6 && !fer.has(d) && ++n === 5) return d; d = somaDias(d, 1); }
}
const autoSal = P => (SAL.auto && SAL.auto[P] && SAL.auto[P].ativo) ? SAL.auto[P] : null;
function diaUtilAntes(d) {   // o próprio dia, se for útil; senão o dia útil anterior mais próximo
  for (;;) { const wd = new Date(d + 'T12:00:00Z').getUTCDay(); if (wd !== 0 && wd !== 6 && !feriados(Number(d.slice(0, 4))).has(d)) return d; d = somaDias(d, -1); }
}
/* Pagamentos de um mês. Sem "parcelas": tudo no 5º dia útil (Alex). Com parcelas (Mari: 3.800 no dia 15 e o resto do
   salário no último dia), cada parte cai no dia marcado ou é antecipada para o dia útil anterior. */
function pagamentosSal(P, mes, a) {
  const sal = salarioDe(P, mes).v;
  if (!a || !Array.isArray(a.parcelas) || !a.parcelas.length) return [{ k: mes, id: 'sal-' + P + '-' + mes, data: quintoDiaUtil(mes), valor: sal, nota: 'Salário' }];
  const [y, m] = mes.split('-').map(Number), ult = new Date(y, m, 0).getDate(), n = a.parcelas.length;
  const fixo = a.parcelas.filter(x => !x.resto).reduce((t, x) => t + (Number(x.valor) || 0), 0);
  return a.parcelas.map((x, i) => {
    const dia = x.dia === 'fim' ? ult : Math.min(ult, Number(x.dia) || 1);
    return { k: mes + '#' + (i + 1), id: 'sal-' + P + '-' + mes + '-' + (i + 1), data: diaUtilAntes(mes + '-' + String(dia).padStart(2, '0')),
      valor: Math.round((x.resto ? Math.max(0, sal - fixo) : Number(x.valor) || 0) * 100) / 100, nota: 'Salário (' + (i + 1) + '/' + n + ')' };
  });
}
function proxSalarioDe(P, a) {   // próximo pagamento que entra sozinho
  if (!a || !a.ativo) return null;
  let mes = hoje().slice(0, 7); if (a.desde && mes < a.desde) mes = a.desde;
  for (let i = 0; i < 3; i++, mes = somaMes(mes, 1)) for (const x of pagamentosSal(P, mes, a)) if (!(a.feitos || []).includes(x.k)) return x;
  return null;
}
const proxSalario = P => proxSalarioDe(P, autoSal(P));
function descSal(a) {
  if (!a || !Array.isArray(a.parcelas) || !a.parcelas.length) return 'no 5º dia útil de cada mês';
  return a.parcelas.map(x => (x.resto ? 'o restante' : brl.format(Number(x.valor) || 0)) + (x.dia === 'fim' ? ' no último dia' : ' no dia ' + x.dia)).join(' e ') + ' (antecipa se não for dia útil)';
}
function lancaSalarios() {
  if (!canWrite || !loaded || !salAuto.servidor || !SAL.auto || salAuto.rodando) return;
  salAuto.rodando = true;
  try { lancaSalariosAgora(); } finally { salAuto.rodando = false; }
}
function lancaSalariosAgora() {
  const h = hoje(), b = writeBatch(fs), novo = JSON.parse(JSON.stringify(SAL)), agora = Date.now();
  let n = 0;
  for (const P of ['Alex', 'Mari']) {
    const a = autoSal(P); if (!a || !/^\d{4}-\d{2}$/.test(a.desde || '')) continue;
    for (let mes = a.desde, i = 0; mes <= h.slice(0, 7) && i < 24; mes = somaMes(mes, 1), i++) for (const x of pagamentosSal(P, mes, novo.auto[P])) {
      if ((novo.auto[P].feitos || []).includes(x.k) || salAuto.postados.has(P + '|' + x.k)) continue;
      if (x.data > h || !(x.valor > 0)) continue;
      b.set(doc(fs, 'lancamentos', x.id), { aba: P, data: x.data, mes: x.data.slice(0, 7), pagamento: 'Entrada', categoria: '', valor: x.valor,
        quem: P, nota: x.nota, pessoa: '', auto: 'salario', criado: agora + n, atualizado: agora });
      novo.auto[P].feitos = [...(novo.auto[P].feitos || []), x.k].slice(-72); salAuto.postados.add(P + '|' + x.k); n++;
    }
  }
  if (!n) return;
  b.set(doc(fs, 'config', 'salarios'), novo);
  grava(b.commit());
}
setInterval(lancaSalarios, 30 * 60 * 1000);   // app aberto de um dia para o outro
function abrirSalario(P) {
  if (P !== 'Alex' && P !== 'Mari') return;
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  orcSel = null; orcSelDel = false;
  const S = salarioDe(P, state.mes), mesNome = nomeMes(state.mes).split(' ')[0].toLowerCase();
  $('otipow').hidden = true;
  oed.sal = P; oed.nova = false; oed.g = null; oed.cat = null; oed.btn = $('osal'); oed.esc = S.mes ? 'mes' : 'todos';
  $('oedt').textContent = 'Salário ' + dosNome(P);
  $('onomel').hidden = true; $('odiv').hidden = true;
  const pad = SAL.padrao && typeof SAL.padrao[P] === 'number' ? SAL.padrao[P] : null;
  $('oedp').textContent = !S.def ? 'Quanto entra por mês. Serve de base para comparar com o orçamento.'
    : S.mes ? 'Em ' + mesNome + ' vale ' + brl.format(S.v) + ' só neste mês' + (pad !== null ? '; nos outros meses, ' + brl.format(pad) + '.' : '.')
    : 'Vale ' + brl.format(S.v) + ' em todos os meses.';
  $('oval').value = S.def ? String(S.v).replace('.', ',') : '';
  $('opadrao').hidden = !S.mes; $('oerr').hidden = true;
  $('oauto').checked = !!autoSal(P); $('oautow').hidden = false;
  $('oautot').textContent = 'Lançar sozinho como Entrada: ' + descSal(SAL.auto && SAL.auto[P]);
  renderOesc(); $('oed').hidden = false; focaValor();
}
function salvaSalario() {
  const P = oed.sal, v = num($('oval').value), mes = state.mes;
  if (!(v >= 0)) { $('oerr').textContent = 'Digite um valor.'; $('oerr').hidden = false; return; }
  const val = Math.round(v * 100) / 100, antes = JSON.parse(JSON.stringify(SAL));
  const d = { padrao: { ...(SAL.padrao || {}) }, meses: JSON.parse(JSON.stringify(SAL.meses || {})), auto: JSON.parse(JSON.stringify(SAL.auto || {})) };
  const tiraMes = () => { if (d.meses[mes]) { delete d.meses[mes][P]; if (!Object.keys(d.meses[mes]).length) delete d.meses[mes]; } };
  if (oed.esc === 'todos') { d.padrao[P] = val; tiraMes(); } else (d.meses[mes] = d.meses[mes] || {})[P] = val;
  // lançar sozinho no 5º dia útil: ao ligar, começa neste mês se o dia ainda não passou; senão, no mês que vem
  const ant = d.auto[P] || null, liga = $('oauto').checked;
  if (liga) { const atual = hoje().slice(0, 7), cfg = { ...(ant || {}), ativo: true, desde: atual, feitos: (ant && ant.feitos) || [] }; d.auto[P] = { ...cfg, desde: ant && ant.ativo && ant.desde ? ant.desde : (pagamentosSal(P, atual, cfg).some(x => x.data >= hoje()) ? atual : somaMes(atual, 1)) }; }
  else if (ant) d.auto[P] = { ...ant, ativo: false };
  grava(setDoc(doc(fs, 'config', 'salarios'), d));
  const esc = oed.esc; oed.sal = null; fecharOed();
  let prox = '';
  if (liga) { const q = proxSalarioDe(P, d.auto[P]); if (q) prox = ' · entra sozinho dia ' + q.data.slice(8) + '/' + q.data.slice(5, 7); }
  ofereceDesfazer('Salário ' + dosNome(P) + ': ' + brl.format(val) + (esc === 'todos' ? '' : ' só em ' + nomeMes(mes).split(' ')[0].toLowerCase()) + prox, () => grava(setDoc(doc(fs, 'config', 'salarios'), antes)));
}
$('opadrao').addEventListener('click', () => {
  if (oed.sal) {
    const P = oed.sal, mes = state.mes, antes = JSON.parse(JSON.stringify(SAL)), d = JSON.parse(JSON.stringify({ padrao: SAL.padrao || {}, meses: SAL.meses || {}, auto: SAL.auto || {} }));
    if (d.meses[mes]) { delete d.meses[mes][P]; if (!Object.keys(d.meses[mes]).length) delete d.meses[mes]; }
    grava(setDoc(doc(fs, 'config', 'salarios'), d)); oed.sal = null; fecharOed();
    ofereceDesfazer('Salário ' + dosNome(P) + ' voltou ao padrão', () => grava(setDoc(doc(fs, 'config', 'salarios'), antes)));
    return;
  }
  const ref = orcRef(state.mes, oed.g, oed.cat), antes = orcDocs.get(ref.id), cat = oed.cat;
  if (oed.g === 'casal' && divisao.meses && divisao.meses[cat] && typeof divisao.meses[cat][state.mes] === 'number') {
    const p = typeof (divisao.categorias || {})[cat] === 'number' ? divisao.categorias[cat] : divisao.padrao;
    salvaDivisao(cat, null, p, 'mes');
  }
  if (antes) grava(deleteDoc(ref)); fecharOed();
  if (antes) ofereceDesfazer(cat + ' voltou ao padrão', () => grava(setDoc(ref, { ...antes }))); else toast(cat + ' voltou ao padrão');
});
function salvarOrc() {
  if (oed.sal) return salvaSalario();
  const erroOed = t => { $('oerr').textContent = t; $('oerr').hidden = false; };
  if (oed.nova) {
    const nome = limpaNome($('ocatx').value);
    if (!nome) return erroOed('Digite o nome da categoria.');
    const txt = String($('oval').value).trim(), vn = txt ? num(txt) : 0;
    if (!(vn >= 0)) return erroOed('Confira o valor.');
    const nomes = [...gruposCats()[oed.g], nome];
    const erroNomes = checarNomes(oed.g, nomes);
    if (erroNomes) return erroOed(erroNomes);
    aplicarCategorias(oed.g, nomes, new Map(), { cat: nome, fixo: oed.tipo === 'fixo' });
    if (oed.g === 'casal' && Number($('odr').value) !== oed.div0) salvaDivisao(nome, null, Number($('odr').value) / 100, 'todos');
    const val = Math.round(vn * 100) / 100;
    if (val > 0) {
      const base = { g: oed.g, cat: nome, valor: val, por: me || '', atualizado: new Date().toISOString() };
      if (oed.esc === 'todos') grava(setDoc(orcRef('padrao', oed.g, nome), { escopo: 'padrao', ...base }));
      else grava(setDoc(orcRef(state.mes, oed.g, nome), { escopo: state.mes, ...base }));
    }
    oed.nova = false; oed.cat = nome;
    toast('Categoria ' + nome + ' criada');
    fecharOed(); renderOrcamento(true); renderForm();
    return;
  }
  const v = num($('oval').value);
  if (!(v >= 0)) return erroOed('Digite um valor.');
  const val = Math.round(v * 100) / 100;
  let cat = oed.cat, renomeou = false;
  if (!ehBalde(cat)) {
    const novo = limpaNome($('ocatx').value);
    if (!novo) return erroOed('Digite o nome da categoria.');
    if (novo !== cat) {
      const nomes = gruposCats()[oed.g].map(c => c === cat ? novo : c);
      const erroNomes = checarNomes(oed.g, nomes);
      if (erroNomes) return erroOed(erroNomes);
      aplicarCategorias(oed.g, nomes, new Map([[cat, novo]]));
      cat = novo; renomeou = true;
    }
  }
  const mudouValor = Math.abs(val - oed.v0) > 0.004 || (oed.esc === 'todos' && oed.mes0);
  const novaDiv = oed.g === 'casal' ? Number($('odr').value) : null;
  const divMes = oed.g === 'casal' && divisao.meses && divisao.meses[oed.cat] && typeof divisao.meses[oed.cat][state.mes] === 'number';
  const mudouDiv = novaDiv != null && (novaDiv !== oed.div0 || (oed.esc === 'todos' && divMes));
  if (mudouDiv) salvaDivisao(cat, oed.cat, novaDiv / 100, oed.esc);
  if (mudouValor) {
    const base = { g: oed.g, cat, valor: val, por: me || '', atualizado: new Date().toISOString() };
    if (oed.esc === 'todos') {
      grava(setDoc(orcRef('padrao', oed.g, cat), { escopo: 'padrao', ...base }));
      if (oed.mes0) grava(deleteDoc(orcRef(state.mes, oed.g, cat)));
    } else grava(setDoc(orcRef(state.mes, oed.g, cat), { escopo: state.mes, ...base }));
  }
  const mesNome = nomeMes(state.mes).split(' ')[0].toLowerCase();
  const quando = oed.esc === 'todos' ? ' em todos os meses' : ' só em ' + mesNome;
  toast(renomeou && !mudouValor && !mudouDiv ? 'Categoria renomeada para ' + cat
    : !mudouValor && mudouDiv ? cat + ': Alex ' + novaDiv + '% e Mari ' + (100 - novaDiv) + '%' + quando
    : cat + ': ' + brl.format(val) + (mudouDiv ? ' (Alex ' + novaDiv + '% e Mari ' + (100 - novaDiv) + '%)' : '') + quando);
  oed.cat = cat;
  fecharOed();
  if (renomeou) { renderOrcamento(true); renderForm(); }
}

/* ---------- views ---------- */
const abaAtual = () => ({ '#faturas': 'cartoes', '#cartoes': 'cartoes', '#orcamento': 'orcamento', '#caixinhas': 'caixinhas' })[location.hash] || 'lancar';
const ORDEM = ['lancar', 'cartoes', 'orcamento', 'caixinhas'];
const tr = { ocupado: false, ind: 0, sw: null, semClique: 0 };
const MOVE_OK = !matchMedia('(prefers-reduced-motion: reduce)').matches, CELULAR = matchMedia('(max-width: 959px)');
const CHAVE_ABA = { lancar: 'lista', cartoes: 'faturas', orcamento: 'orcamento', caixinhas: 'caixinhas' };
function desenhaAba(v, soSeMudou) {   // conteúdo da tela; soSeMudou: já estava desenhada, só desenha de novo se algo mudou
  if (v === 'lancar') { if (sujo.delete('lista')) renderLista(); return; }
  if (soSeMudou && !sujo.has(CHAVE_ABA[v])) return;
  sujo.delete(CHAVE_ABA[v]);
  if (v === 'cartoes') renderFaturas(); else if (v === 'orcamento') renderOrcamento(); else renderCaixinhas(true);
}
function renderView(jaDesenhada) {
  const v = abaAtual();
  if (!tr.ocupado) {   // no meio de um arrasto as duas telas ficam à mostra: quem decide é o fim do gesto
    for (const k of ORDEM) { $('v-' + k).hidden = v !== k; $('t-' + k).setAttribute('aria-current', v === k ? 'page' : 'false'); }
    if (!tr.ind) indicadorEm(ORDEM.indexOf(v));
  }
  desenhaAba(v, jaDesenhada === true);
}
addEventListener('hashchange', () => renderView());

/* ---------- troca de tela: arrastar para o lado (a tela segue o dedo) ou tocar na aba; o destaque da aba desliza junto ---------- */
const saiDe = t => 1 - Math.pow(1 - t, 3);
function tween(dur, f, fim) {
  const t0 = performance.now(); let id = 0;
  const q = now => { const t = Math.min(1, (now - t0) / dur); f(saiDe(t)); if (t < 1) id = requestAnimationFrame(q); else { id = 0; if (fim) fim(); } };
  id = requestAnimationFrame(q);
  return () => { if (id) cancelAnimationFrame(id); id = 0; };
}
const medeAbas = () => ORDEM.map(v => { const a = $('t-' + v); return { a, x: a.offsetLeft, w: a.offsetWidth }; });
function indicadorEm(p, abas = medeAbas()) {   // p: posição na ordem das abas (0 = Lançar … 1.5 = entre Cartões e Orçamento)
  p = Math.max(0, Math.min(ORDEM.length - 1, p));
  const i = Math.min(ORDEM.length - 2, Math.floor(p)), t = p - i, A = abas[i], B = abas[i + 1];
  const x = A.x + (B.x - A.x) * t, w = A.w + (B.w - A.w) * t, nav = $('tabs');
  if (!w) return;
  const c = `inset(4px ${(nav.clientWidth - x - w).toFixed(2)}px 4px ${x.toFixed(2)}px round 9px)`, st = $('tabind').style;
  st.clipPath = c; st.webkitClipPath = c;
  nav.classList.add('pronta');
}
new ResizeObserver(() => { if (!tr.ind && !tr.sw) indicadorEm(ORDEM.indexOf(abaAtual())); }).observe($('tabs'));

function trocaAba(nv) {   // toque na aba
  const de = abaAtual(); if (nv === de || tr.ocupado) return;
  const i = ORDEM.indexOf(de), j = ORDEM.indexOf(nv);
  history.replaceState(null, '', '#' + nv);   // sem criar histórico: o gesto de voltar do iPhone não fica trocando de tela
  fechaTeclado();
  if (tr.ind) tr.ind();
  tr.ind = MOVE_OK ? tween(300, k => indicadorEm(i + (j - i) * k), () => { tr.ind = 0; indicadorEm(j); }) : 0;
  renderView();
  if (MOVE_OK) $('v-' + nv).animate([{ transform: `translate3d(${(j > i ? 1 : -1) * 40}px,0,0)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.22,.8,.3,1)' });
}
$('tabs').addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]'); if (!a) return;
  e.preventDefault();
  const v = a.id.slice(2); if (ORDEM.includes(v)) trocaAba(v);
});

/* arrastar: só no celular, com o dedo, começando dentro da tela aberta e fora de campos, filtros e janelas */
const SW_FORA = 'input,textarea,select,[contenteditable],.filtros,.fpop';
const janelaAberta = () => document.body.classList.contains('com-filtro') || !!document.querySelector('.ed:not([hidden]),.pick:not([hidden]),.login:not([hidden]),.conta:not([hidden]),#hud:not([hidden])');
document.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || !e.isPrimary || !CELULAR.matches || tr.sw || tr.ocupado || arr) return;
  const main = e.target.closest('main.wrap');
  if (!main || main.id !== 'v-' + abaAtual() || e.target.closest(SW_FORA) || janelaAberta()) return;
  tr.sw = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, ativo: false, pts: [[e.timeStamp, e.clientX]] };
}, true);
addEventListener('pointermove', e => {
  const s = tr.sw; if (!s || e.pointerId !== s.id) return;
  if (arr) { soltaSwipe(null); return; }   // virou o arrasto de categoria do Orçamento
  const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
  if (!s.ativo) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.2) { tr.sw = null; return; }   // mais para cima/baixo: é rolagem
    comecaSwipe(s); s.ox = dx;   // conta a partir daqui: a tela não dá um salto ao começar
  }
  s.pts.push([e.timeStamp, e.clientX]); if (s.pts.length > 8) s.pts.shift();
  moveSwipe(s, dx - s.ox);
}, { passive: true });
addEventListener('pointerup', e => { if (tr.sw && e.pointerId === tr.sw.id) soltaSwipe(e); });
addEventListener('pointercancel', e => { if (tr.sw && e.pointerId === tr.sw.id) soltaSwipe(null); });
document.addEventListener('touchmove', e => { if (tr.sw && tr.sw.ativo) e.preventDefault(); }, { passive: false });   // arrastando para o lado: a página não rola
document.addEventListener('click', e => { if (performance.now() < tr.semClique) { e.preventDefault(); e.stopPropagation(); } }, true);

function comecaSwipe(s) {
  s.ativo = true; tr.ocupado = true;
  if (tr.ind) { tr.ind(); tr.ind = 0; }
  s.de = abaAtual(); s.i = ORDEM.indexOf(s.de); s.cur = $('v-' + s.de);
  s.W = document.documentElement.clientWidth;
  s.topDoc = s.cur.getBoundingClientRect().top + scrollY;
  s.topo = Math.max(s.topDoc, scrollY);   // a tela que entra começa do topo dela: no topo da tela se a página já desceu
  s.abas = medeAbas(); s.dir = 0; s.nb = null;
  s.cur.style.willChange = 'transform';
  document.body.classList.add('swipando');
}
const limpaTela = el => { for (const k of ['position', 'top', 'left', 'right', 'transform', 'willChange', 'zIndex']) el.style[k] = ''; };
function vizinha(s, dir) {   // põe a tela do lado pronta para entrar
  if (s.nb) { limpaTela(s.nb); s.nb.hidden = true; s.nb = null; }
  s.dir = dir; const j = s.i + dir;
  if (j < 0 || j >= ORDEM.length) return;
  const v = ORDEM[j], el = $('v-' + v);
  Object.assign(el.style, { position: 'absolute', top: s.topo + 'px', left: '0', right: '0', willChange: 'transform', transform: `translate3d(${s.dir * s.W}px,0,0)` });
  el.hidden = false;
  desenhaAba(v);
  s.nb = el; s.nv = v;
}
function poeSwipe(s, dx) {
  s.cur.style.transform = `translate3d(${dx.toFixed(1)}px,0,0)`;
  if (s.nb) s.nb.style.transform = `translate3d(${(dx + s.dir * s.W).toFixed(1)}px,0,0)`;
  indicadorEm(s.i - dx / s.W, s.abas);
}
function moveSwipe(s, dx) {
  const dir = dx < 0 ? 1 : -1;
  if (dir !== s.dir) vizinha(s, dir);
  if (!s.nb) dx = Math.sign(dx) * (1 - 1 / (Math.abs(dx) * 0.55 / s.W + 1)) * s.W;   // não tem tela desse lado: resiste, como elástico
  s.dx = dx; poeSwipe(s, dx);
}
function soltaSwipe(e) {
  const s = tr.sw; tr.sw = null;
  if (!s || !s.ativo) return;
  tr.semClique = performance.now() + 400;
  let v = 0;   // velocidade nos últimos ~100 ms (px/ms)
  const fimP = s.pts[s.pts.length - 1], iniP = s.pts.find(p => fimP[0] - p[0] <= 100) || fimP;
  if (fimP[0] > iniP[0]) v = (fimP[1] - iniP[1]) / (fimP[0] - iniP[0]);
  const vai = !!e && !!s.nb && (Math.abs(s.dx) > s.W * 0.3 || (Math.abs(v) > 0.3 && Math.sign(v) === Math.sign(s.dx) && Math.abs(s.dx) > 24));
  const alvo = vai ? -s.dir * s.W : 0, de = s.dx, resto = Math.abs(alvo - de);
  let dur = Math.max(160, Math.min(360, resto / s.W * 420));
  if (vai && Math.abs(v) > 0.6) dur = Math.max(140, Math.min(dur, resto / Math.abs(v) * 1.5));
  const fim = () => vai ? concluiSwipe(s) : desfazSwipe(s);
  if (!resto) { fim(); return; }
  tween(dur, k => poeSwipe(s, de + (alvo - de) * k), fim);
}
function encerra() { document.body.classList.remove('swipando'); tr.ocupado = false; }
function desfazSwipe(s) {
  limpaTela(s.cur); if (s.nb) { limpaTela(s.nb); s.nb.hidden = true; }
  encerra(); indicadorEm(s.i);
}
function concluiSwipe(s) {
  const telaY = s.topo - scrollY;   // onde o topo da tela nova está agora, para ela não pular depois
  limpaTela(s.cur); limpaTela(s.nb);
  history.replaceState(null, '', '#' + s.nv);
  encerra(); fechaTeclado();
  renderView(true);
  scrollTo(0, Math.max(0, s.topDoc - telaY));
}
/* Desenho agendado: várias mudanças no mesmo instante viram um desenho só, e as abas escondidas
   ficam marcadas para desenhar quando forem abertas. */
const sujo = new Set(['lista', 'faturas', 'orcamento', 'caixinhas']);
const ABA_DE = { lista: 'lancar', faturas: 'faturas', orcamento: 'orcamento', caixinhas: 'caixinhas' };
const DESENHO = { lista: () => renderLista(), faturas: () => renderFaturas(), orcamento: () => renderOrcamento(), caixinhas: () => renderCaixinhas() };
let quadro = 0;
function agenda(...partes) { for (const p of partes) { sujo.add(p); if (p === 'faturas' || p === 'caixinhas') sujo.add('topo'); } if (!quadro) quadro = requestAnimationFrame(desenha); }
function desenha() {
  if (quadro) { cancelAnimationFrame(quadro); quadro = 0; }
  if (!state.form) return;
  const v = abaAtual();
  if (sujo.delete('topo')) renderTopo();
  if (sujo.delete('form')) renderForm();
  for (const p of ['lista', 'faturas', 'orcamento', 'caixinhas']) if ((ABA_DE[p] === v || (p === 'faturas' && v === 'cartoes')) && sujo.delete(p)) DESENHO[p]();
}
function renderAll() { agenda('topo', 'form', 'lista', 'faturas', 'orcamento', 'caixinhas'); renderView(); }
function status(t) { $('status').textContent = t; }
function atualizaStatus() {
  let t = '';
  if (acessoNegado) t = 'Este e-mail não tem acesso aos dados. Fale com o Alex.';
  else if (!navigator.onLine) t = 'Sem internet. O que você lançar fica guardado neste aparelho e sobe quando a conexão voltar.';
  else if (pendente) t = 'Enviando alterações…';
  else if (!loaded) t = 'Carregando lançamentos…';
  status(t);
  $('csync').textContent = pendente ? (navigator.onLine ? 'Enviando alterações…' : 'Há alterações guardadas neste aparelho esperando a internet.') : 'Tudo sincronizado.';
}
addEventListener('online', atualizaStatus);
addEventListener('offline', atualizaStatus);
let toastT = 0;
function toast(t) { $('toast').textContent = t; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').textContent = ''; }, 3200); }
function erro(t) { $('ferr').textContent = t; $('ferr').hidden = !t; }
function grava(p) {
  p.catch(e => {
    console.error(e);
    if (e && e.code === 'permission-denied') { acessoNegado = true; canWrite = false; renderForm(); atualizaStatus(); }
    toast('Não deu para salvar' + (e && e.code ? ' (' + e.code + ')' : '') + '.');
  });
}

/* ---------- form events ---------- */
function trocaListaForm(aba) {
  const f = state.form, L = LISTAS[aba]; if (!f || !L) return;
  f.aba = aba;
  if (f.cat && !L.cats.includes(f.cat)) { f.cat = ''; f.ok.cat = false; }
  if (f.pag && !L.pags.includes(f.pag)) { f.pag = ''; f.ok.pag = false; }
  if (f.passo !== 'valor' && !podeIr(f, f.passo)) f.passo = proxPasso(f);
}
$('aba').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  trocaListaForm(b.dataset.v); renderForm(); escolhePessoa(b.dataset.v);
});
/* A pessoa escolhida numa tela vale para todas: lista do novo lançamento e filtro da lista (Lançar), Orçamento,
   Caixinhas e o saldo do topo. "Todos" (só existe no filtro) e "Casal" (o saldo é só de Alex ou Mari) não mexem onde não cabem.
   O formulário só muda se não tiver nada preenchido, para não trocar a lista de um lançamento no meio. */
function escolhePessoa(p) {
  if (!ABAS.includes(p)) return;
  if (orcV() !== p) { state.ovisao = p; orcSel = null; orcSelDel = false; agenda('orcamento'); }
  if (cxV() !== p) { cx.visao = p; cx.aberta = null; cx.edit = null; cx.del = null; rend.ed = null; agenda('caixinhas'); }
  if ((state.filtro || perfil()) !== p) { state.filtro = p; state.sel = null; state.selDel = false; agenda('lista'); }
  const f = state.form;
  if (f && f.aba !== p && !state.edit && !(num(f.valor) > 0) && !PASSOS.some(q => f.ok[q]) && !f.nota.trim()) { trocaListaForm(p); agenda('form'); }
}
/* trocar o perfil no seletor do saldo: pergunta antes */
let perfilPedido = null;
function pedeTrocaPerfil(novo) {
  if (novo === perfil()) return;
  perfilPedido = novo;
  $('tptxt').textContent = 'O saldo, o orçamento, as caixinhas e os lançamentos passam a mostrar ' + (novo === 'Mari' ? 'a Mari' : 'o Alex') + '.';
  $('tpsim').textContent = 'Trocar para ' + novo;
  $('trocap').hidden = false;
}
function fechaTrocaPerfil() { $('trocap').hidden = true; perfilPedido = null; }
function trocaPerfil(novo) {
  const velho = perfil(); if (novo === velho) return;
  saldoVisao = novo;
  const f = state.form;
  if (f && f.aba === velho && !state.edit) trocaListaForm(novo);
  orcSel = null; orcSelDel = false; cx.aberta = null; cx.edit = null; cx.del = null; rend.ed = null; state.sel = null; state.selDel = false;
  renderAll();
}
$('tpsim').addEventListener('click', () => { const n = perfilPedido; fechaTrocaPerfil(); if (n) trocaPerfil(n); });
$('tpnao').addEventListener('click', fechaTrocaPerfil);
$('trocap').addEventListener('click', e => { if (e.target === $('trocap')) fechaTrocaPerfil(); });
let escolhendo = false;
function escolhe(passo, b, aplica) {
  if (escolhendo || !b || b.disabled) return;
  escolhendo = true;
  for (const x of $('p-' + passo).querySelectorAll('button[aria-pressed]')) x.setAttribute('aria-pressed', String(x === b));
  aplica();
  setTimeout(() => { escolhendo = false; if (state.form.passo === passo) avanca(); else renderForm(); }, 190);
}
$('cats').addEventListener('click', e => { const b = e.target.closest('button'); escolhe('cat', b, () => { state.form.cat = b.dataset.v; state.form.ok.cat = true; }); });
$('semcat').addEventListener('click', e => escolhe('cat', e.currentTarget, () => { state.form.cat = ''; state.form.ok.cat = true; }));
$('pags').addEventListener('click', e => { const b = e.target.closest('button'); escolhe('pag', b, () => { state.form.pag = b.dataset.v; state.form.ok.pag = true; erro(''); }); });
$('quem').addEventListener('click', e => { const b = e.target.closest('button'); escolhe('quem', b, () => { state.form.quem = b.dataset.v; state.form.ok.quem = true; }); });
$('valor').addEventListener('input', e => { state.form.valor = e.target.value; erroValor(''); atualizaCancelar(); $('salvar').textContent = rotuloLancar(); });
function continuar() {
  const f = state.form;
  if (!(num(f.valor) > 0)) { erroValor('Digite o valor.'); ativaValor($('valor')); return; }
  erroValor(''); f.ok.valor = true; fechaTeclado(); $('valor').blur(); avanca();
}
$('valor').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); continuar(); } });
$('vok').addEventListener('click', continuar);
$('fluxo').addEventListener('click', e => {
  const b = e.target.closest('button.pbtn'); if (!b) return;
  const f = state.form, p = b.dataset.ir;
  if (!p || p === f.passo) return;
  if (f.passo === 'valor') f.ok.valor = num(f.valor) > 0;
  if (!podeIr(f, p)) { renderForm(); return; }
  f.passo = p; erroValor(''); renderForm(); mostraPasso();
  if (p === 'valor') ativaValor($('valor'));
});
$('data').addEventListener('input', e => { state.form.data = e.target.value; });
$('nota').addEventListener('input', e => { state.form.nota = e.target.value; atualizaCancelar(); });
$('nota').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
$('salvar').addEventListener('click', salvar);
$('cancelar').addEventListener('click', cancelarLanc);
$('fcancel').addEventListener('click', cancelarLanc);

/* Confirmação animada (círculo verde com ✓ no meio da tela) */
let hudT = null;
const resumoFeito = d => [brl.format(d.valor), d.categoria || d.pagamento].join(' · ') + (d.mes !== state.mes ? ' · em ' + nomeMes(d.mes).split(' ')[0].toLowerCase() : '');
function mostraFeito(titulo, sub, nota) {
  const h = $('hud'); clearTimeout(hudT);
  $('hudt').textContent = titulo; $('huds').textContent = sub; $('hudn').textContent = nota || ''; $('hudn').hidden = !nota;
  const mostra = () => {
    h.classList.remove('sai'); h.hidden = false;
    hudT = setTimeout(() => { h.classList.add('sai'); hudT = setTimeout(() => { h.hidden = true; h.classList.remove('sai'); }, 260); }, nota ? 2200 : 1500);
  };
  if (h.hidden) mostra(); else { h.hidden = true; requestAnimationFrame(() => requestAnimationFrame(mostra)); }
}
function salvar() {
  if (!canWrite) return;
  const f = state.form, v = num(f.valor);
  if (!(v > 0)) { f.ok.valor = false; f.passo = 'valor'; renderForm(); erroValor('Digite o valor.'); mostraPasso(); return; }
  if (!f.pag) { f.ok.pag = false; f.passo = proxPasso(f); renderForm(); mostraPasso(); return; }
  if (!PASSOS.every(q => f.ok[q])) { f.passo = proxPasso(f); renderForm(); mostraPasso(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) { erro('Escolha a data.'); return; }
  const dados = { aba: f.aba, data: f.data, mes: f.data.slice(0, 7), pagamento: f.pag, categoria: f.cat, valor: Math.round(v * 100) / 100,
    quem: f.quem, nota: f.nota.trim(), pessoa: me || '', atualizado: Date.now() };
  const offline = navigator.onLine ? '' : 'Sobe quando a internet voltar.';
  erro('');
  if (state.edit) {
    const old = rows.get(state.edit) || {};
    const { id, ...resto } = old;
    const mudou = ['aba', 'data', 'pagamento', 'categoria', 'valor', 'quem', 'nota'].some(k => String(old[k] ?? '') !== String(dados[k] ?? ''));
    if (mudou) { dados.editPor = me || ''; dados.editEm = Date.now(); }   // quem mudou por último (só se mudou algo)
    grava(setDoc(doc(fs, 'lancamentos', state.edit), { ...resto, ...dados }));
    mostraFeito('Alteração salva', resumoFeito(dados), offline);
    state.edit = null;
  } else if (parcelasAtivas(f) > 1) {
    const n = parcelasAtivas(f), vals = dividirParcelas(dados.valor, n), b = writeBatch(fs), grupo = doc(collection(fs, 'lancamentos')).id, agora = Date.now();
    for (let i = 0; i < n; i++) {
      const data = somaMesesData(f.data, i);
      b.set(i === 0 ? doc(fs, 'lancamentos', grupo) : doc(collection(fs, 'lancamentos')),
        { ...dados, data, mes: data.slice(0, 7), valor: vals[i], parcela: i + 1, parcelas: n, grupo, por: me || '', criado: agora + i });
    }
    grava(b.commit());
    mostraFeito('Lançado!', n + 'x de ' + brl.format(vals[n - 1]) + ' · ' + (dados.categoria || dados.pagamento) + ' · até ' + mesCurto(somaMesesData(f.data, n - 1)), offline);
  } else {
    dados.criado = Date.now(); dados.por = me || '';
    grava(setDoc(doc(collection(fs, 'lancamentos')), dados));
    mostraFeito('Lançado!', resumoFeito(dados), offline);
  }
  const keep = { aba: f.aba, data: f.data };
  state.form = novoForm(keep.aba); state.form.data = keep.data;
  renderForm(); mostraPasso();
}

/* ---------- list / month ---------- */
$('lista').addEventListener('click', e => {
  const h = e.target.closest('[data-ord]');
  if (h) {
    const o = state.ordem || { c: 'data', d: -1 }, c = h.dataset.ord;
    state.ordem = o.c === c ? { c, d: -o.d } : { c, d: c === 'data' || c === 'valor' ? -1 : 1 };
    renderLista(); return;
  }
  const b = e.target.closest('button'); if (!b) return;
  const r = rows.get(b.dataset.id); if (!r) return;
  if (!b.dataset.acao) {
    if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
    state.sel = state.sel === r.id ? null : r.id; state.selDel = false; renderLista(); return;
  }
  if (b.dataset.acao === 'excluirtodas') {
    const todas = [...rows.values()].filter(x => r.grupo && x.grupo === r.grupo), bt = writeBatch(fs), copias = todas.map(x => ({ ...x }));
    for (const x of todas) bt.delete(doc(fs, 'lancamentos', x.id));
    grava(bt.commit());
    if (state.edit && todas.some(x => x.id === state.edit)) { state.edit = null; state.form = novoForm(state.form.aba); renderForm(); }
    state.sel = null; state.selDel = false; ofereceDesfazer(todas.length + ' parcelas excluídas', () => restauraDocs('lancamentos', copias)); renderLista(); return;
  }
  if (b.dataset.acao === 'excluir') {
    if (!state.selDel) { state.selDel = true; renderLista(); return; }
    const copia = { ...r };
    grava(deleteDoc(doc(fs, 'lancamentos', r.id)));
    if (state.edit === r.id) { state.edit = null; state.form = novoForm(state.form.aba); renderForm(); }
    state.sel = null; state.selDel = false; ofereceDesfazer('Lançamento excluído', () => restauraDocs('lancamentos', [copia])); renderLista(); return;
  }
  state.sel = null; state.selDel = false; renderLista();
  state.edit = r.id;
  state.form = { aba: LISTAS[r.aba] ? r.aba : 'Casal', valor: String(r.valor).replace('.', ','), cat: r.categoria || '', pag: r.pagamento || '', quem: r.quem || 'Os dois', data: r.data, nota: r.nota || '',
    passo: 'fim', ok: { valor: true, cat: true, pag: !!r.pagamento, quem: true } };
  if (!state.form.ok.pag) state.form.passo = 'pag';
  erro(''); erroValor(''); renderForm();
  $('formcard').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('filtro').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.filtro = b.dataset.v; state.sel = null; state.selDel = false; renderLista(); escolhePessoa(b.dataset.v); });
function mudaMes(k) { state.mes = somaMes(state.mes, k); orcSel = null; agenda('topo', 'lista', 'faturas', 'orcamento', 'caixinhas'); desenha(); }
$('prev').addEventListener('click', () => mudaMes(-1));
$('next').addEventListener('click', () => mudaMes(1));

/* ---------- who am I ---------- */
const chaveMe = () => 'fc-me:' + ((auth.currentUser && auth.currentUser.email) || '').toLowerCase();
function defineMe() {
  let m = null;
  try { m = localStorage.getItem(chaveMe()); } catch (_) {}
  if (!LISTAS[m] || m === 'Casal') m = PESSOAS[((auth.currentUser && auth.currentUser.email) || '').toLowerCase()] || null;
  if (!LISTAS[m] || m === 'Casal') m = null;
  const mudou = m !== me;
  me = m;
  if (mudou) saldoVisao = null;   // o perfil volta para quem entrou
  if (mudou && !state.edit && !num(state.form.valor)) state.form = novoForm(perfil());
  renderAll();
  if (!me && pessoasCarregadas && auth.currentUser) $('pick').hidden = false;
}
$('me').addEventListener('click', () => {
  $('cemail').textContent = auth.currentUser ? 'Entrou como ' + auth.currentUser.email : '';
  atualizaStatus();
  $('conta').hidden = false;
});
$('cfechar').addEventListener('click', () => { $('conta').hidden = true; });
$('conta').addEventListener('click', e => { if (e.target === $('conta')) $('conta').hidden = true; });
$('ctroca').addEventListener('click', () => { $('conta').hidden = true; $('pick').hidden = false; });
$('csair').addEventListener('click', async () => {
  $('conta').hidden = true;
  pararDados();
  try { await signOut(auth); } catch (_) {}
});
$('pick').addEventListener('click', e => {
  const b = e.target.closest('button[data-me]');
  if (!b) { if (e.target === $('pick') && me) $('pick').hidden = true; return; }
  try { localStorage.setItem(chaveMe(), b.dataset.me); } catch (_) {}
  $('pick').hidden = true;
  defineMe();
});

/* ---------- categorias (editadas dentro do orçamento) ---------- */
const ordAlfa = a => a.slice().sort((x, y) => COL.compare(x, y));
const mesmoNome = (a, b) => COLB.compare(a, b) === 0;
const limpaNome = t => String(t || '').trim().replace(/\s+/g, ' ');
function gruposCats() {
  const casal = LISTAS.Casal.cats.slice();
  const ind = P => LISTAS[P].cats.filter(c => !casal.includes(c));
  return { casal, Alex: ind('Alex'), Mari: ind('Mari') };
}
function checarNomes(key, nomes) {
  if (nomes.some(n => !n)) return 'Tem uma categoria sem nome.';
  for (let a = 0; a < nomes.length; a++) for (let b = a + 1; b < nomes.length; b++) if (mesmoNome(nomes[a], nomes[b])) return nomes[a] + ' aparece duas vezes.';
  const g = gruposCats();
  const outros = key === 'casal' ? [...g.Alex, ...g.Mari] : g.casal;
  for (const n of nomes) {
    if (['Outros Casal', 'Outros Individual'].some(c => mesmoNome(c, n))) return n + ' é um nome usado pelo orçamento. Escolha outro.';
    if (outros.some(c => mesmoNome(c, n))) return n + (key === 'casal' ? ' já existe como categoria individual.' : ' já existe nas categorias do casal.');
  }
  return '';
}
function aplicarCategorias(key, nomes, ren, classeNova) {
  const g = gruposCats();
  g[key] = nomes;
  const base = listasDoc ? JSON.parse(JSON.stringify(listasDoc)) : { listas: {}, cartoes: CARTOES, cores: COR, gradientes: GRAD, orcCats: ORC_CATS };
  base.listas = base.listas || {};
  base.listas.Casal = { quem: 'Os dois', pags: [], ...(base.listas.Casal || {}), cats: ordAlfa(g.casal) };
  for (const P of ['Alex', 'Mari']) base.listas[P] = { quem: P, pags: [], ...(base.listas[P] || {}), cats: ordAlfa([...g.casal, ...g[P]]) };
  base.orcCats = { casal: [], Alex: [], Mari: [], ...(base.orcCats || {}) };
  const atual = base.orcCats[key] || [], outrosNome = key === 'casal' ? 'Outros Casal' : 'Outros Individual';
  const nova = atual.filter(c => c !== outrosNome).map(c => ren.get(c) || c).filter(c => nomes.includes(c));
  for (const c of nomes) if (!nova.includes(c)) nova.push(c);
  if (atual.includes(outrosNome)) nova.push(outrosNome);
  base.orcCats[key] = nova;
  // fixas/variáveis acompanham renomear e excluir
  const cl = JSON.parse(JSON.stringify(CLASSE));
  if (cl[key]) cl[key].excecoes = (cl[key].excecoes || []).map(c => ren.get(c) || c).filter(c => nomes.includes(c));
  if (classeNova) ajustaClasse(cl, key, classeNova.cat, classeNova.fixo, nomes);
  base.classe = cl;
  const ops = [['set', doc(fs, 'config', 'listas'), base]];
  if (ren.size) {
    const O = key === 'Alex' ? 'Mari' : 'Alex', q = r => r.quem || QUEM_PADRAO[r.aba] || 'Os dois';
    const noEscopo = r => key === 'casal' || (r.aba === key && q(r) !== O) || (r.aba === O && q(r) === key);
    for (const r of rows.values()) {
      const nn = ren.get(r.categoria);
      if (nn && noEscopo(r)) { const { id, ...resto } = r; ops.push(['set', doc(fs, 'lancamentos', id), { ...resto, categoria: nn, atualizado: Date.now() }]); }
    }
    for (const [id, d] of orcDocs) {
      if (d && d.g === key && ren.has(d.cat)) { const nn = ren.get(d.cat); ops.push(['set', orcRef(d.escopo, key, nn), { ...d, cat: nn }]); ops.push(['del', doc(fs, 'orcamentos', id)]); }
    }
    const dono = key === 'casal' ? 'Casal' : key;
    const cxLista = CAIXINHAS[dono] || [];
    if (cxLista.some(c => ren.has(c))) {
      ops.push(['set', doc(fs, 'config', 'caixinhas'), { ...CAIXINHAS, [dono]: cxLista.map(c => ren.get(c) || c) }]);
      for (const m of movs.values()) if (m.dono === dono && ren.has(m.caixinha)) { const { id, ...resto } = m; ops.push(['set', doc(fs, 'movimentos', id), { ...resto, caixinha: ren.get(m.caixinha) }]); }
      const rk = Object.keys(RENDE).filter(k => k.startsWith(dono + '|') && ren.has(k.slice(dono.length + 1)));
      if (rk.length) {
        const itens = { ...RENDE };
        for (const k of rk) { itens[dono + '|' + ren.get(k.slice(dono.length + 1))] = itens[k]; delete itens[k]; }
        ops.push(['set', doc(fs, 'config', 'rendimentos'), { itens }]);
      }
    }
    if (key === 'casal') {
      const cats = { ...(divisao.categorias || {}) }, meses = JSON.parse(JSON.stringify(divisao.meses || {})); let mudou = false;
      for (const [a, b] of ren) {
        if (a in cats) { cats[b] = cats[a]; delete cats[a]; mudou = true; }
        if (a in meses) { meses[b] = meses[a]; delete meses[a]; mudou = true; }
      }
      if (mudou) ops.push(['set', doc(fs, 'config', 'divisao'), { padrao: divisao.padrao, categorias: cats, meses }]);
    }
  }
  for (let i = 0; i < ops.length; i += 450) {
    const b = writeBatch(fs);
    for (const [k, ref, d] of ops.slice(i, i + 450)) { if (k === 'set') b.set(ref, d); else b.delete(ref); }
    grava(b.commit());
  }
  if (ren.has(state.form.cat)) state.form.cat = ren.get(state.form.cat);
  else if (state.form.cat && ![...g.casal, ...g.Alex, ...g.Mari].includes(state.form.cat)) state.form.cat = '';
}
/* ---------- caixinhas ---------- */
const TIPOS_CX = ['Guardei', 'Resgatei', 'Rendeu', 'Saldo inicial'];
const donoNome = d => d === 'Casal' ? 'do casal' : d === 'Alex' ? 'do Alex' : 'da Mari';
function saldoCx(dono, nome, semId) {
  const b = itensCxBase(dono, nome, semId), sim = rendSim(dono, nome);
  if (!sim) return { saldo: b.saldo, itens: b.itens };
  const lancados = b.itens.filter(it => it.auto).reduce((t, it) => t + it.valor, 0);
  return { saldo: b.saldo - lancados + sim.total, itens: b.itens };   // rendimento pela conta do banco, mês a mês
}
function itensCxBase(dono, nome, semId) {
  let saldo = 0; const itens = [];
  for (const m of movs.values()) {
    if (m.dono !== dono || m.caixinha !== nome) continue;
    const v = (m.tipo === 'Resgatei' ? -1 : 1) * (Number(m.valor) || 0);
    saldo += v; itens.push({ id: m.id, tipo: m.tipo, data: m.data, nota: m.nota, valor: v, criado: m.criado || 0, manual: !m.auto, auto: !!m.auto, ref: m.ref || (m.auto ? m.mes : '') });
  }
  for (const r of rows.values()) {
    if (r.categoria !== nome || (r.pagamento !== 'Guardar' && r.pagamento !== 'Resgatar') || (semId && r.id === semId)) continue;
    let w = 0;
    if (dono === 'Casal' || r.aba === dono) w = 1;
    else if (r.aba === 'Casal') { const q = r.quem || 'Os dois'; w = q === dono ? 1 : q === 'Os dois' ? share(dono, nome, r.mes) : 0; }
    if (!w) continue;
    const v = (r.pagamento === 'Guardar' ? 1 : -1) * (Number(r.valor) || 0) * w;
    saldo += v; itens.push({ tipo: r.pagamento === 'Guardar' ? 'Guardei' : 'Resgatei', data: r.data, nota: r.nota, valor: v, criado: r.criado || 0, lanc: true });
  }
  return { saldo, itens };
}
function detalheCx(nome, itens, V) {
  const f = cx.form, ed = rend.ed && rend.ed.k === V + '|' + nome;
  const lista = itens.filter(it => !it.auto).sort((a, b) => cmp(String(b.data), String(a.data)) || b.criado - a.criado).map(it =>
    `<li><span class="cxd">${esc(String(it.data).slice(8))}/${esc(String(it.data).slice(5, 7))}</span>` +
    `<span class="cxn">${esc(it.tipo)}${it.nota ? ' · ' + esc(it.nota) : ''}${it.lanc ? '<i class="cxtag">lançamento</i>' : ''}</span>` +
    `<b class="${it.valor < 0 ? 'neg' : ''}">${it.valor < 0 ? '− ' : '+ '}${esc(brl.format(Math.abs(it.valor)))}</b>` +
    (it.manual ? `<button type="button" class="cxdel${cx.del === it.id ? ' conf' : ''}" data-del="${esc(it.id)}" aria-label="${cx.del === it.id ? 'Confirmar: apagar movimento' : 'Apagar movimento'}">${cx.del === it.id ? 'Apagar' : '×'}</button>` : '<span></span>') + `</li>`).join('');
  const movsTxt = lista ? `<p class="lbl">Movimentos</p><ul class="cxmov">${lista}</ul>` : '<p class="nota">Nenhum movimento ainda.</p>';
  const rendTxt = blocoRendimentos(V, nome, itens);
  if (ed) return `<div class="cxdet"><div class="cxform">${editorRend()}</div><div class="cxlistas">${movsTxt}${rendTxt}</div></div>`;
  return `<div class="cxdet"><div class="cxform">${linhaRend(V, nome)}` +
    `<div class="chips cxtipos" role="group" aria-label="Movimento">${TIPOS_CX.map(t => `<button type="button" data-tipo="${t}" aria-pressed="${f.tipo === t}">${t}</button>`).join('')}</div>` +
    `<label class="money"><span>R$</span><button type="button" class="vin" id="cxvalor" value="${esc(f.valor)}" data-ph="0,00" data-ok="Salvar" aria-label="Valor"></button></label>` +
    `<div class="two"><label>Data<input type="date" id="cxdata" value="${esc(f.data)}"></label><label>Anotação<input id="cxnota" autocomplete="off" autocapitalize="sentences" autocorrect="on" enterkeyhint="done" placeholder="Opcional" value="${esc(f.nota)}"></label></div>` +
    `<p class="aviso" id="cxaviso" hidden></p>` +
    `<div class="actions"><button class="primary" type="button" id="cxsalvarbtn" data-acao="cxsalvar">Salvar movimento</button></div></div>` +
    `<div class="cxlistas">${movsTxt}${rendTxt}</div></div>`;
}
function corpoEdicaoCx(dono) {
  const e = cx.edit, g = gruposCats();
  const abas = `<div class="seg cxabas" role="group" aria-label="Editar caixinhas"><button type="button" data-cxaba="lista" aria-pressed="${e.aba !== 'nova'}">Minhas caixinhas</button><button type="button" data-cxaba="nova" aria-pressed="${e.aba === 'nova'}">+ Nova caixinha</button></div>`;
  if (e.aba === 'nova') return `<div class="cedit">${abas}${formNovaCx(dono)}</div>`;
  const usadas = e.itens.filter(it => !it.del).map(it => it.nome);
  const livres = (dono === 'Casal' ? g.casal : g[dono]).filter(c => !usadas.includes(c));
  const linhas = e.itens.map((it, i) => it.del
    ? `<li class="edel"><s>${esc(it.nome)}</s><button type="button" data-acao="cxdesfazer" data-i="${i}">Desfazer</button></li>`
    : `<li><span>${esc(it.nome)}${it.nova ? ' <i class="cxtag">nova</i>' : ''}${(dono === 'Casal' ? g.casal : g[dono]).includes(it.nome) ? '' : ' <i class="cxtag">fora do orçamento</i>'}</span><button type="button" data-acao="cxexcluir" data-i="${i}">Excluir</button></li>`).join('');
  return `<div class="cedit">${abas}${linhas ? `<ul class="cedl">${linhas}</ul>` : '<p class="nota">Nenhuma caixinha ainda.</p>'}` +
    `<div class="cxadd"><p class="lbl">Transformar categoria em caixinha</p>${livres.length ? `<div class="chips">${livres.map(c => `<button type="button" data-add="${esc(c)}">+ ${esc(c)}</button>`).join('')}</div>` : '<p class="nota" style="margin:0">Todas as categorias já viraram caixinha.</p>'}</div>` +
    `<p class="nota">Para uma caixinha com outro nome, use + Nova caixinha. Excluir tira a caixinha da lista, mas os movimentos ficam guardados.</p>` +
    `<div class="edbar"><button type="button" data-acao="cxcancelar">Cancelar</button><button type="button" class="primary" data-acao="cxsalvarlista">Salvar</button></div></div>`;
}
const keyDono = d => d === 'Casal' ? 'casal' : d;
function novaCxVazia(dono) { const k = CLASSE[keyDono(dono)]; return { nome: '', orc: true, tipo: k && k.base === 'variavel' ? 'variavel' : 'fixo', erro: '' }; }
function formNovaCx(dono) {
  const n = cx.edit.nv || (cx.edit.nv = novaCxVazia(dono));
  const sim = (v, rot, attr) => `<button type="button" ${attr}="${v}" aria-pressed="${String(attr === 'data-cxorc' ? n.orc === (v === '1') : n.tipo === v)}">${rot}</button>`;
  return `<div class="cxnova">` +
    `<label class="onome">Nome da caixinha<input id="cxnnome" maxlength="30" autocomplete="off" autocapitalize="sentences" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="Ex.: Viagem de férias" value="${esc(n.nome)}"></label>` +
    `<div class="tipol"><span>Entra no orçamento?</span><div class="seg" role="group" aria-label="Entra no orçamento">${sim('1', 'Sim', 'data-cxorc')}${sim('0', 'Não', 'data-cxorc')}</div></div>` +
    (n.orc ? `<div class="tipol"><span>Tipo da categoria</span><div class="seg" role="group" aria-label="Fixa ou variável">${sim('fixo', 'Fixa', 'data-cxtipo')}${sim('variavel', 'Variável', 'data-cxtipo')}</div></div>` : '') +
    `<p class="nota">${n.orc ? 'Vira também uma categoria ' + esc(donoNome(dono)) + ' no Orçamento, começando com R$ 0 (o valor você define lá). O que for guardado nela conta como gasto da categoria.'
      : 'Fica só aqui nas Caixinhas: o que você guardar nela não entra no orçamento e ela não aparece como categoria no Lançar.'}</p>` +
    (n.erro ? `<p class="err">${esc(n.erro)}</p>` : '') +
    `<div class="edbar"><button type="button" data-cxaba="lista">Voltar</button><button type="button" class="primary" data-acao="cxcriar">Criar caixinha</button></div></div>`;
}
function criarCaixinha(dono) {
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  const n = cx.edit.nv, nome = limpaNome(n.nome), key = keyDono(dono), cats = gruposCats()[key];
  const erro = t => { n.erro = t; renderCaixinhas(true); };
  if (!nome) return erro('Digite o nome da caixinha.');
  const atuais = CAIXINHAS[dono] || [];
  if (atuais.some(c => mesmoNome(c, nome)) || cx.edit.itens.some(it => mesmoNome(it.nome, nome))) return erro('Já existe uma caixinha com esse nome.');
  if (cats.some(c => mesmoNome(c, nome))) return erro('Já existe a categoria ' + nome + ' no orçamento. Para usá-la, volte e toque nela em "Transformar categoria em caixinha".');
  const antesCx = JSON.parse(JSON.stringify(CAIXINHAS)), antesL = listasDoc ? JSON.parse(JSON.stringify(listasDoc)) : null;
  if (n.orc) {
    const nomes = [...cats, nome], e2 = checarNomes(key, nomes); if (e2) return erro(e2);
    aplicarCategorias(key, nomes, new Map(), { cat: nome, fixo: n.tipo === 'fixo' });
  }
  grava(setDoc(doc(fs, 'config', 'caixinhas'), { ...CAIXINHAS, [dono]: [...atuais, nome] }));
  const noOrc = n.orc;
  cx.edit.itens.push({ nome, del: false }); cx.edit.aba = 'lista'; cx.edit.nv = novaCxVazia(dono);
  ofereceDesfazer('Caixinha ' + nome + ' criada' + (noOrc ? ' (e a categoria no orçamento)' : ''), () => {
    grava(setDoc(doc(fs, 'config', 'caixinhas'), antesCx));
    if (noOrc && antesL) grava(setDoc(doc(fs, 'config', 'listas'), antesL));
    if (cx.edit) { cx.edit.itens = cx.edit.itens.filter(it => it.nome !== nome); renderCaixinhas(true); }
  });
  renderCaixinhas(true);
}
function renderCaixinhas(forcar) {
  const V = cxV();
  $('cxvisao').innerHTML = segHTML([perfil(), 'Casal'], V);
  if (!cxLoaded) { $('cxtot').textContent = '–'; $('cxgrupos').innerHTML = '<section class="card"><p class="vazio">Carregando caixinhas…</p></section>'; return; }
  const nomes = CAIXINHAS[V] || [];
  let total = 0, impostos = 0;
  const cor = v => v < -0.004 ? 'neg' : v > 0.004 ? 'pos' : '';
  const lis = nomes.map(n => {
    const { saldo, itens } = saldoCx(V, n), l = liquidoCx(V, n);   // líquido = o que sai se resgatar hoje (sem IR e IOF), pela conta do banco
    const bruto = l ? l.bruto : saldo, liq = l ? l.liq : saldo, imp = bruto - liq;
    total += bruto; impostos += imp;
    const aberta = !cx.edit && cx.aberta === V + '|' + n;
    return `<li><button type="button" class="cxrow" data-cx="${esc(n)}" aria-expanded="${aberta}"><b>${esc(n)}</b>` +
      `<span class="cxval"><b class="${cor(liq)}">${esc(brl.format(zero(liq)))}</b></span></button>${aberta ? detalheCx(n, itens, V) : ''}</li>`;   // só o líquido (o que sai num resgate hoje)
  }).join('');
  $('cxtot').textContent = brl.format(zero(total - impostos));
  $('cxtot').className = cor(total - impostos);
  const foco = document.activeElement;
  if (!forcar && foco && foco.tagName === 'INPUT' && $('cxgrupos').contains(foco)) return;
  const corpo = cx.edit && cx.edit.dono === V ? corpoEdicaoCx(V)
    : (lis ? `<ul class="cxl">${lis}</ul>` : '<p class="nota">Nenhuma caixinha ainda. Toque em "Editar caixinhas" para criar.</p>') +
      `<div class="edfoot"><button type="button" class="btn2" data-acao="cxeditar">Editar caixinhas</button></div>`;
  $('cxgrupos').innerHTML = `<section class="card" aria-labelledby="cxgt"><h3 class="ogt cxgt" id="cxgt"><span>Caixinhas ${esc(donoNome(V))}</span></h3>${corpo}</section>`;
  atualizaAvisoCx();
}
$('cxvisao').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cx.visao = b.dataset.v; cx.aberta = null; cx.edit = null; cx.del = null; rend.ed = null; renderCaixinhas(true); escolhePessoa(b.dataset.v); });
function atualizaAvisoCx() {
  const el = $('cxaviso'); if (!el) return;
  const V = cxV(), nome = cx.aberta && cx.aberta.startsWith(V + '|') ? cx.aberta.slice(V.length + 1) : null;
  const v = num(cx.form && cx.form.valor);
  const t = nome && cx.form.tipo === 'Resgatei' && v > 0 ? textoAvisoCx(V, nome, v) : '';
  el.textContent = t; el.hidden = !t;
  const b = $('cxsalvarbtn'); if (b) b.textContent = t ? 'Resgatar mesmo assim' : 'Salvar movimento';
}
function salvarMov(dono, nome) {
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  const f = cx.form, v = num(f.valor);
  if (!(v > 0)) { toast('Digite o valor.'); ativaValor($('cxvalor')); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) { toast('Escolha a data.'); return; }
  const d = { dono, caixinha: nome, tipo: f.tipo, valor: Math.round(v * 100) / 100, data: f.data, mes: f.data.slice(0, 7), nota: f.nota.trim(), pessoa: me || '', criado: Date.now() };
  grava(setDoc(doc(collection(fs, 'movimentos')), d));
  toast(f.tipo + ' ' + brl.format(d.valor) + ' · ' + nome + (navigator.onLine ? '' : ' (sobe quando a internet voltar)'));
  cx.form = { tipo: f.tipo, valor: '', data: f.data, nota: '' };
  renderCaixinhas(true);
}
$('cxgrupos').addEventListener('click', e => {
  const V = cxV();
  const row = e.target.closest('.cxrow');
  if (row) {
    const id = V + '|' + row.dataset.cx;
    cx.aberta = cx.aberta === id ? null : id; cx.del = null; rend.ed = null; cx.rendTodos = false;
    cx.form = { tipo: 'Guardei', valor: '', data: hoje(), nota: '' };
    renderCaixinhas(true); return;
  }
  const b = e.target.closest('button'); if (!b) return;
  const aberta = cx.aberta && cx.aberta.startsWith(V + '|') ? cx.aberta.slice(V.length + 1) : null;
  if (b.dataset.tipo) { cx.form.tipo = b.dataset.tipo; renderCaixinhas(true); return; }
  if (b.dataset.del) {
    if (cx.del !== b.dataset.del) { cx.del = b.dataset.del; renderCaixinhas(true); return; }
    const m = movs.get(b.dataset.del), copia = m ? { ...m } : null;
    grava(deleteDoc(doc(fs, 'movimentos', b.dataset.del))); cx.del = null;
    ofereceDesfazer('Movimento apagado', () => { if (copia) restauraDocs('movimentos', [copia]); }); return;
  }
  if (b.dataset.add) { cx.edit.itens.push({ nome: b.dataset.add, del: false, nova: true }); renderCaixinhas(true); return; }
  if (b.dataset.cxaba && cx.edit) { cx.edit.aba = b.dataset.cxaba; if (cx.edit.nv) cx.edit.nv.erro = ''; renderCaixinhas(true); if (cx.edit.aba === 'nova' && !TOQUE) { const i = $('cxnnome'); if (i) i.focus(); } return; }
  if (b.dataset.cxorc && cx.edit && cx.edit.nv) { cx.edit.nv.orc = b.dataset.cxorc === '1'; renderCaixinhas(true); return; }
  if (b.dataset.cxtipo && cx.edit && cx.edit.nv) { cx.edit.nv.tipo = b.dataset.cxtipo; renderCaixinhas(true); return; }
  if (b.dataset.acao === 'cxcriar' && cx.edit) { criarCaixinha(cx.edit.dono); return; }
  if (b.dataset.rendp && rend.ed) { rend.ed.modo = b.dataset.rendp; renderCaixinhas(true); if (rend.ed.modo === 'outro') ativaValor($('rendpct')); return; }
  if (b.dataset.acao === 'rendmudar' && aberta) { abreEditorRend(V, aberta); return; }
  if (b.dataset.acao === 'rendtodos') { cx.rendTodos = !cx.rendTodos; renderCaixinhas(true); return; }
  if (b.dataset.acao === 'rendcancelar') { rend.ed = null; renderCaixinhas(true); return; }
  if (b.dataset.acao === 'rendsalvar') { salvaRend(); return; }
  const acao = b.dataset.acao, i = Number(b.dataset.i);
  if (acao === 'cxsalvar' && aberta) salvarMov(V, aberta);
  else if (acao === 'cxeditar') {
    if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
    cx.edit = { dono: V, aba: 'lista', nv: null, itens: (CAIXINHAS[V] || []).map(n => ({ nome: n, del: false })) }; cx.aberta = null; renderCaixinhas(true);
  }
  else if (acao === 'cxexcluir') { const it = cx.edit.itens[i]; if (it.nova) cx.edit.itens.splice(i, 1); else it.del = true; renderCaixinhas(true); }
  else if (acao === 'cxdesfazer') { cx.edit.itens[i].del = false; renderCaixinhas(true); }
  else if (acao === 'cxcancelar') { cx.edit = null; renderCaixinhas(true); }
  else if (acao === 'cxsalvarlista') {
    const lista = cx.edit.itens.filter(it => !it.del).map(it => it.nome), antes = JSON.parse(JSON.stringify(CAIXINHAS));
    const tirou = (CAIXINHAS[cx.edit.dono] || []).some(n => !lista.includes(n));
    grava(setDoc(doc(fs, 'config', 'caixinhas'), { ...CAIXINHAS, [cx.edit.dono]: lista }));
    cx.edit = null;
    if (tirou) ofereceDesfazer('Caixinhas salvas', () => grava(setDoc(doc(fs, 'config', 'caixinhas'), antes))); else toast('Caixinhas salvas');
    renderCaixinhas(true);
  }
});
$('cxgrupos').addEventListener('input', e => {
  if (e.target.id === 'cxnnome' && cx.edit && cx.edit.nv) { cx.edit.nv.nome = e.target.value; return; }
  if (!cx.form) return;
  if (e.target.id === 'cxvalor') { cx.form.valor = e.target.value; atualizaAvisoCx(); }
  else if (e.target.id === 'cxdata') cx.form.data = e.target.value;
  else if (e.target.id === 'cxnota') cx.form.nota = e.target.value;
  else if (e.target.id === 'rendpct' && rend.ed) rend.ed.pct = e.target.value;
  else if (e.target.id === 'renddata' && rend.ed) rend.ed.de = e.target.value;
});
$('cxgrupos').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'cxnnome' && cx.edit) { e.preventDefault(); criarCaixinha(cx.edit.dono); return; }
  if (e.key === 'Enter' && e.target.id === 'rendpct') { e.preventDefault(); salvaRend(); return; }
  if (e.key !== 'Enter' || !(e.target.id === 'cxvalor' || e.target.id === 'cxnota')) return;
  e.preventDefault();
  const V = cxV();
  if (cx.aberta && cx.aberta.startsWith(V + '|')) salvarMov(V, cx.aberta.slice(V.length + 1));
});

/* ---------- Excel ---------- */
let xlsxP = null;
function carregaXLSX() {
  return xlsxP || (xlsxP = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = './xlsx.mini.min.js';
    s.onload = () => ok(window.XLSX); s.onerror = () => { xlsxP = null; no(new Error('xlsx')); };
    document.head.appendChild(s);
  }));
}
const serial = d => (Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
function baixar(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  toast('Arquivo pronto');
}
async function exportar(soMes) {
  let X;
  try { X = await carregaXLSX(); } catch (_) { toast('Não consegui preparar o Excel. Tente de novo.'); return; }
  const wb = X.utils.book_new();
  for (const aba of ABAS) {
    const list = [...rows.values()].filter(r => r.aba === aba && (!soMes || r.mes === state.mes))
      .sort((a, b) => cmp(a.data, b.data) || (a.criado || 0) - (b.criado || 0));
    const ws = X.utils.aoa_to_sheet([['Data', 'Pagamento', 'Categoria', 'Valor', 'Quem', 'Anotação'],
      ...list.map(r => [serial(r.data), r.pagamento, r.categoria || '', Number(r.valor) || 0, r.quem || '', [r.nota, r.parcelas > 1 ? '(' + r.parcela + '/' + r.parcelas + ')' : ''].filter(Boolean).join(' ')])]);
    list.forEach((r, i) => { ws['A' + (i + 2)].z = 'dd/mm/yy'; ws['D' + (i + 2)].z = '"R$" #,##0.00'; });
    ws['!cols'] = [{ wch: 10 }, { wch: 18 }, { wch: 22 }, { wch: 12 }, { wch: 9 }, { wch: 34 }];
    X.utils.book_append_sheet(wb, ws, aba);
  }
  const buf = X.write(wb, { bookType: 'xlsx', type: 'array' });
  const nome = soMes ? 'Lançamentos ' + nomeMes(state.mes).toLowerCase() + '.xlsx' : 'Lançamentos completos.xlsx';
  const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const blob = new Blob([buf], { type: tipo });
  const toque = matchMedia('(pointer: coarse)').matches;
  let file = null;
  try { file = new File([blob], nome, { type: tipo }); } catch (_) {}
  if (toque && file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: nome }); }
    catch (e) { if (!e || e.name !== 'AbortError') baixar(blob, nome); }
  } else baixar(blob, nome);
}
$('xmes').addEventListener('click', () => exportar(true));
$('xtudo').addEventListener('click', () => exportar(false));

/* ---------- data ---------- */
function erroDados(e) {
  if (e && e.code === 'permission-denied') { acessoNegado = true; canWrite = false; renderForm(); }
  else status('Os dados não puderam ser carregados' + (e && e.code ? ' (' + e.code + ')' : '') + '.');
  atualizaStatus();
}
function pararDados() {
  bk.indice = null; bk.servidor = false; bk.lancOk = false; bk.feita = ''; bk.aberta = false; bk.conf = null; clearTimeout(bk.timer);
  RENDE = {}; rend.servidor = false; rend.movOk = false; rend.ed = null; clearTimeout(rend.timer);
  for (const u of unsubs) { try { u(); } catch (_) {} }
  unsubs = [];
  rows.clear(); orcDocs.clear(); rebuildOrc(); movs.clear(); cxLoaded = false; cx.aberta = null; cx.edit = null;
  loaded = false; orcLoaded = false; pendente = false; acessoNegado = false; canWrite = true; me = null; pessoasCarregadas = false;
}
function conectar() {
  pararDados();
  const timer = setTimeout(() => { if (!loaded) status(rows.size ? 'Mostrando o que está guardado neste aparelho.' : 'Não consegui carregar ainda. Confira a internet.'); }, 10000);
  unsubs.push(onSnapshot(collection(fs, 'lancamentos'), { includeMetadataChanges: true }, snap => {
    const muds = snap.docChanges(), antes = loaded;
    for (const ch of muds) {
      if (ch.type === 'removed') rows.delete(ch.doc.id);
      else rows.set(ch.doc.id, { ...ch.doc.data(), id: ch.doc.id });
    }
    pendente = snap.metadata.hasPendingWrites; bk.lancOk = !snap.metadata.fromCache;
    if (!snap.metadata.fromCache || !navigator.onLine) { loaded = true; clearTimeout(timer); }
    if (state.edit && !rows.has(state.edit)) { state.edit = null; renderForm(); }
    if (state.sel && !rows.has(state.sel)) { state.sel = null; state.selDel = false; }
    atualizaStatus();
    if (muds.length || loaded !== antes) agenda('topo', 'lista', 'faturas', 'orcamento', 'caixinhas');
    if (loaded) { talvezCopia(); atualizaRend(); lancaSalarios(); }
  }, e => { clearTimeout(timer); loaded = true; erroDados(e); agenda('lista'); }));
  unsubs.push(onSnapshot(doc(fs, 'config', 'caixinhas'), s => {
    const d = s.exists() ? s.data() : null;
    CAIXINHAS = { Casal: [], Alex: [], Mari: [] };
    if (d) for (const k of ABAS) if (Array.isArray(d[k])) CAIXINHAS[k] = d[k];
    agenda('caixinhas', 'orcamento', 'faturas', 'form'); atualizaRend();
  }, erroDados));
  unsubs.push(onSnapshot(collection(fs, 'movimentos'), { includeMetadataChanges: true }, snap => {
    const muds = snap.docChanges(), antes = cxLoaded;
    for (const ch of muds) { if (ch.type === 'removed') movs.delete(ch.doc.id); else movs.set(ch.doc.id, { ...ch.doc.data(), id: ch.doc.id }); }
    rend.movOk = !snap.metadata.fromCache; cxLoaded = true;
    if (muds.length || !antes) agenda('caixinhas', 'orcamento', 'faturas');
    talvezCopia(); atualizaRend();
  }, e => { cxLoaded = true; agenda('caixinhas'); erroDados(e); }));
  unsubs.push(onSnapshot(doc(fs, 'config', 'rendimentos'), { includeMetadataChanges: true }, s => {
    const d = s.exists() ? s.data() : null;
    RENDE = d && d.itens && typeof d.itens === 'object' ? d.itens : {};
    if (!s.metadata.fromCache) rend.servidor = true;
    agenda('caixinhas'); atualizaRend();
  }, erroDados));
  unsubs.push(onSnapshot(doc(fs, 'config', 'salarios'), { includeMetadataChanges: true }, s => {
    const d = s.exists() ? s.data() : null;
    SAL = { padrao: d && d.padrao && typeof d.padrao === 'object' ? d.padrao : {}, meses: d && d.meses && typeof d.meses === 'object' ? d.meses : {}, auto: d && d.auto && typeof d.auto === 'object' ? d.auto : {} };
    if (!s.metadata.fromCache) salAuto.servidor = true;
    agenda('orcamento'); lancaSalarios();
  }, erroDados));
  unsubs.push(onSnapshot(doc(fs, 'config', 'divisao'), s => {
    const d = s.exists() ? s.data() : null;
    divisao = d && typeof d === 'object' ? { padrao: typeof d.padrao === 'number' ? d.padrao : 0.5, categorias: d.categorias || {}, meses: d.meses && typeof d.meses === 'object' ? d.meses : {} } : { padrao: 0.5, categorias: {}, meses: {} };
    agenda('faturas', 'orcamento', 'caixinhas');
    if (!$('oed').hidden && oed.g === 'casal' && !oed.divMexeu) mostraDivisao();
  }, erroDados));
  unsubs.push(onSnapshot(doc(fs, 'config', 'listas'), s => {
    const d = s.exists() ? s.data() : null;
    listasDoc = d;
    if (d && d.listas) {
      for (const a of ABAS) if (d.listas[a]) LISTAS[a] = { quem: d.listas[a].quem || QUEM_PADRAO[a], cats: d.listas[a].cats || [], pags: d.listas[a].pags || [] };
      CARTOES = Array.isArray(d.cartoes) ? d.cartoes : [];
      COR = d.cores || {}; GRAD = d.gradientes || {};
      ORC_CATS = { casal: [], Alex: [], Mari: [], ...(d.orcCats || {}) };
      CLASSE = d.classe && typeof d.classe === 'object' ? d.classe : CLASSE_PADRAO;
      rebuildOrc();
    }
    renderAll();
  }, erroDados));
  unsubs.push(onSnapshot(doc(fs, 'config', 'pessoas'), s => {
    const d = s.exists() ? s.data() : null;
    PESSOAS = {};
    if (d && d.porEmail) for (const [k, v] of Object.entries(d.porEmail)) PESSOAS[k.toLowerCase()] = v;
    if (!s.metadata.fromCache || s.exists()) pessoasCarregadas = true;
    defineMe();
  }, erroDados));
  unsubs.push(onSnapshot(doc(fs, 'config', 'backups'), { includeMetadataChanges: true }, s => {
    bk.indice = s.exists() ? s.data() : { lista: [] };
    if (!s.metadata.fromCache) bk.servidor = true;
    renderCopias(); talvezCopia();
  }, erroDados));
  unsubs.push(onSnapshot(collection(fs, 'orcamentos'), snap => {
    for (const ch of snap.docChanges()) { if (ch.type === 'removed') orcDocs.delete(ch.doc.id); else orcDocs.set(ch.doc.id, ch.doc.data()); }
    rebuildOrc(); orcLoaded = true; agenda('orcamento'); talvezCopia();
  }, e => { orcLoaded = true; agenda('orcamento'); erroDados(e); }));
  defineMe();
  atualizaStatus();
}

/* importar backup (usado uma vez para trazer os dados do app antigo) */
window.__importar = async (bk) => {
  if (typeof bk === 'string') bk = JSON.parse(bk);
  const ops = [];
  for (const [id, d] of Object.entries(bk.lancamentos || {})) ops.push([doc(fs, 'lancamentos', id), d]);
  for (const [id, d] of Object.entries(bk.orcamentos || {})) ops.push([doc(fs, 'orcamentos', id), d]);
  for (const [id, d] of Object.entries(bk.config || {})) ops.push([doc(fs, 'config', id), d]);
  for (const [id, d] of Object.entries(bk.movimentos || {})) ops.push([doc(fs, 'movimentos', id), d]);
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(fs);
    for (const [r, d] of ops.slice(i, i + 400)) b.set(r, d);
    await b.commit();
  }
  return ops.length;
};

/* ---------- login ---------- */
let modo = 'entrar';
const lMsg = (id, t) => { $(id).textContent = t || ''; $(id).hidden = !t; };
function msgAuth(e) {
  const c = (e && e.code) || '';
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'].includes(c)) return 'E-mail ou senha incorretos. Se é o seu primeiro acesso, toque em "Primeiro acesso? Criar minha senha".';
  if (c === 'auth/email-already-in-use') return 'Esse e-mail já tem senha. Use Entrar, ou "Esqueci a senha".';
  if (c === 'auth/weak-password' || c === 'auth/password-does-not-meet-requirements') return 'A senha precisa ter pelo menos 6 caracteres.';
  if (c === 'auth/invalid-email' || c === 'auth/missing-email') return 'Confira o e-mail.';
  if (c === 'auth/missing-password') return 'Digite a senha.';
  if (c === 'auth/network-request-failed') return 'Sem internet. Para entrar, o celular precisa estar conectado.';
  if (c === 'auth/too-many-requests') return 'Muitas tentativas. Espere alguns minutos e tente de novo.';
  return 'Não deu certo' + (c ? ' (' + c.replace('auth/', '') + ')' : '') + '. Tente de novo.';
}
function renderModo() {
  const criar = modo === 'criar';
  $('lsub').textContent = criar ? 'Primeiro acesso: use o seu e-mail e crie uma senha com pelo menos 6 caracteres.' : 'Entre com o seu e-mail e senha.';
  $('lbtn').textContent = criar ? 'Criar senha' : 'Entrar';
  $('lsenha').autocomplete = criar ? 'new-password' : 'current-password';
  $('lmodo').textContent = criar ? 'Já tenho senha: entrar' : 'Primeiro acesso? Criar minha senha';
  $('lesq').hidden = criar;
  lMsg('lerr'); lMsg('lok');
}
$('lmodo').addEventListener('click', () => { modo = modo === 'criar' ? 'entrar' : 'criar'; renderModo(); });
$('lform').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('lemail').value.trim(), senha = $('lsenha').value;
  lMsg('lerr'); lMsg('lok');
  if (!email) return lMsg('lerr', 'Digite o seu e-mail.');
  if (!senha) return lMsg('lerr', 'Digite a senha.');
  $('lbtn').disabled = true;
  try {
    if (modo === 'criar') {
      const cred = await createUserWithEmailAndPassword(auth, email, senha);
      try { await sendEmailVerification(cred.user); } catch (_) {}
    } else {
      await signInWithEmailAndPassword(auth, email, senha);
    }
    $('lsenha').value = '';
  } catch (err) { lMsg('lerr', msgAuth(err)); }
  finally { $('lbtn').disabled = false; }
});
$('lesq').addEventListener('click', async () => {
  const email = $('lemail').value.trim();
  lMsg('lerr'); lMsg('lok');
  if (!email) return lMsg('lerr', 'Digite o seu e-mail acima e toque de novo em "Esqueci a senha".');
  try { await sendPasswordResetEmail(auth, email); lMsg('lok', 'Se esse e-mail tiver conta, chegou um link para criar uma senha nova. Olhe também no spam.'); }
  catch (err) { lMsg('lerr', msgAuth(err)); }
});
$('vjafiz').addEventListener('click', async () => {
  const u = auth.currentUser; if (!u) return;
  lMsg('verr'); lMsg('vok');
  $('vjafiz').disabled = true;
  try {
    await reload(u);
    if (!u.emailVerified) { lMsg('verr', 'Ainda não aparece como confirmado. Toque no link do e-mail e tente de novo.'); return; }
    await getIdToken(u, true);
    $('verif').hidden = true;
    conectar();
  } catch (err) { lMsg('verr', msgAuth(err)); }
  finally { $('vjafiz').disabled = false; }
});
$('vreenv').addEventListener('click', async () => {
  const u = auth.currentUser; if (!u) return;
  lMsg('verr'); lMsg('vok');
  try { await sendEmailVerification(u); lMsg('vok', 'Mandei de novo. Olhe também no spam.'); }
  catch (err) { lMsg('verr', msgAuth(err)); }
});
$('vsair').addEventListener('click', async () => { try { await signOut(auth); } catch (_) {} });

onAuthStateChanged(auth, async user => {
  if (!user) {
    pararDados(); renderAll();
    $('verif').hidden = true; $('conta').hidden = true; $('pick').hidden = true; orcSel = null;
    modo = 'entrar'; renderModo(); $('login').hidden = false;
    return;
  }
  $('login').hidden = true;
  if (!user.emailVerified && navigator.onLine) {
    try { await reload(user); if (user.emailVerified) await getIdToken(user, true); } catch (_) {}
  }
  if (!user.emailVerified) {
    pararDados(); renderAll();
    $('vemail').textContent = user.email || '';
    lMsg('verr'); lMsg('vok');
    $('verif').hidden = false;
    return;
  }
  $('verif').hidden = true;
  conectar();
});

/* ---------- rendimento automático das caixinhas ----------
   Cada caixinha pode render um % do CDI a partir de uma data (config/rendimentos). O app pega o CDI de cada dia útil
   no Banco Central e grava um movimento "Rendeu" por mês e caixinha, com id fixo (rend-dono-caixinha-AAAA-MM),
   que ele mesmo vai atualizando. Os dois celulares fazem a mesma conta, então chegam ao mesmo valor. */
const CDI_KEY = 'financas-cdi', CDI_URL = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json';
try { rend.cdi = JSON.parse(localStorage.getItem(CDI_KEY) || 'null'); } catch (_) { rend.cdi = null; }
const somaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dm = d => String(d).slice(8, 10) + '/' + String(d).slice(5, 7);
const fmtPct = p => String(Math.round(p * 100) / 100).replace('.', ',');
const idRend = (dono, nome, mes) => 'rend-' + slug(dono) + '-' + slug(nome) + '-' + mes;
const dia10 = mes => { let [a, m] = mes.split('-').map(Number); if (++m > 12) { m = 1; a++; } return quintoDiaUtil(a + '-' + String(m).padStart(2, '0')); };   // o rendimento de um mês é lançado (somado, uma vez) no 5º dia útil do mês seguinte
const round2 = v => Math.round(v * 100) / 100;
function rendMeses(dono, nome) {
  const lista = listaRend(dono + '|' + nome);
  return lista.some(e => e.pct > 0) && rend.cdi && rend.cdi.ultimo ? calculaRend(dono, nome, lista, rend.cdi) : new Map();
}
function rendSim(dono, nome) {   // rendimento de cada mês pela conta do banco; lancado = já virou lançamento no 5º dia útil do mês seguinte
  const lista = listaRend(dono + '|' + nome);
  if (!lista.some(e => e.pct > 0) || !rend.cdi || !rend.cdi.ultimo) return null;
  const meses = [...rendMeses(dono, nome)].map(([mes, a]) => ({ mes, valor: a.valor, ate: a.data, lancado: movs.has(idRend(dono, nome, mes)) }));
  return { meses, total: meses.reduce((t, x) => t + x.valor, 0) };
}
const listaRend = k => (Array.isArray(RENDE[k]) ? RENDE[k] : []).filter(e => e && /^\d{4}-\d{2}-\d{2}$/.test(e.de)).slice().sort((a, b) => cmp(a.de, b.de));
function taxaEm(lista, d) { let p = 0; for (const e of lista) { if (e.de <= d) p = Number(e.pct) || 0; else break; } return p; }
function cdiAnual() { const c = rend.cdi, t = c && c.ultimo ? c.dias[c.ultimo] : null; return t == null ? null : (Math.pow(1 + t / 100, 252) - 1) * 100; }
function buscaCDI(de, forcar) {
  const c = rend.cdi;
  // o Banco Central publica o CDI de um dia útil só na manhã seguinte: enquanto falta o último dia útil, tenta de novo a cada 30 min
  let util = somaDias(hoje(), -1); while ([0, 6].includes(new Date(util + 'T12:00:00Z').getUTCDay())) util = somaDias(util, -1);
  const ttl = c && c.ultimo < util ? 30 * 60e3 : 3 * 3600e3;
  if (!forcar && c && c.de <= de && Date.now() - c.buscado < ttl) return Promise.resolve(c);
  if (rend.buscando) return rend.buscando;
  if (!navigator.onLine) return Promise.resolve(c);
  const ini = c && c.de < de ? c.de : de, br = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
  rend.buscando = (async () => {
    try {
      const r = await fetch(CDI_URL + '&dataInicial=' + br(ini) + '&dataFinal=' + br(hoje()), { cache: 'no-store' });
      if (!r.ok) throw new Error('BC ' + r.status);
      const dias = {};
      for (const x of await r.json()) {
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(x.data)), v = parseFloat(String(x.valor).replace(',', '.'));
        if (m && v >= 0 && v < 1) dias[m[3] + '-' + m[2] + '-' + m[1]] = v;
      }
      const ks = Object.keys(dias).sort();
      if (!ks.length) throw new Error('CDI vazio');
      rend.cdi = { de: ini, dias, ultimo: ks[ks.length - 1], buscado: Date.now() };
      try { localStorage.setItem(CDI_KEY, JSON.stringify(rend.cdi)); } catch (_) {}
    } catch (e) { console.warn('CDI', e); }
    rend.buscando = null;
    return rend.cdi;
  })();
  return rend.buscando;
}
/* Conta igual à do banco (conferida com o C6): cada entrada é uma aplicação com a própria data e todas rendem o mesmo %
   do CDI por dia útil. Bruto = soma de cada aplicação truncada no centavo. Líquido = cada aplicação arredondada no centavo,
   menos IOF e IR calculados sobre o rendimento já arredondado e truncados. O rendimento de cada mês é a diferença do bruto
   entre os fins de mês, então a soma dos "Rendeu" fecha exatamente com o bruto do banco. Resgates saem das mais antigas. */
const tr2 = x => Math.floor(x * 100 + 1e-6) / 100;
function simulaCx(dono, nome, lista, cdi) {
  const out = { meses: new Map(), ap: [] }, ini = lista.find(e => e.pct > 0);
  if (!ini || !cdi || !cdi.ultimo) return out;
  const fl = itensCxBase(dono, nome).itens.filter(it => !it.auto).map(it => ({ d: String(it.data), v: round2(it.valor) }))
    .sort((a, b) => cmp(a.d, b.d) || b.v - a.v);
  const ap = out.ap;
  const mov = m => {
    if (m.v > 0) { ap.push({ d: m.d, prin: m.v, bruto: m.v }); return; }
    let r = -m.v;
    for (const a of ap) { if (r <= 0) break; if (a.bruto <= 0) continue; const t = Math.min(r, a.bruto); a.prin *= (a.bruto - t) / a.bruto; a.bruto -= t; r -= t; }
  };
  const G = () => ap.reduce((s, a) => s + (a.bruto > 0 ? tr2(a.bruto) : 0), 0);
  let i = 0;
  while (i < fl.length && fl[i].d < ini.de) mov(fl[i++]);
  let mes = ini.de.slice(0, 7), base = G(), fluxo = 0, ultimo = null;
  const fecha = () => { const y = round2(G() - base - fluxo); if (ultimo && y >= 0.01) out.meses.set(mes, { valor: y, data: ultimo }); };
  for (let d = ini.de; d <= cdi.ultimo; d = somaDias(d, 1)) {
    if (d.slice(0, 7) !== mes) { fecha(); base = G(); fluxo = 0; mes = d.slice(0, 7); ultimo = null; }
    while (i < fl.length && fl[i].d === d) { fluxo += fl[i].v; mov(fl[i++]); }
    const t = cdi.dias[d], p = taxaEm(lista, d);
    if (t != null && p > 0 && ap.some(a => a.bruto > 0.004)) { for (const a of ap) if (a.bruto > 0) a.bruto *= 1 + (t / 100) * (p / 100); ultimo = d; }
  }
  fecha();
  while (i < fl.length) mov(fl[i++]);
  return out;
}
function calculaRend(dono, nome, lista, cdi) { return simulaCx(dono, nome, lista, cdi).meses; }
function atualizaRend() {
  clearTimeout(rend.timer);
  rend.timer = setTimeout(async () => {
    if (!rend.servidor || !rend.movOk || !bk.lancOk || !loaded || !cxLoaded || !navigator.onLine || !canWrite || acessoNegado) return;
    const chaves = Object.keys(RENDE).filter(k => k.includes('|'));
    if (!chaves.length) return;
    const inicios = chaves.map(k => (listaRend(k).find(e => e.pct > 0) || {}).de).filter(Boolean).sort();
    const antes = rend.cdi && rend.cdi.ultimo;
    const cdi = inicios.length ? await buscaCDI(somaDias(inicios[0], -10)) : null;
    if (cdi && cdi.ultimo !== antes) agenda('caixinhas', 'faturas');   // saldo das caixinhas sobe com o CDI novo
    const ops = [], hj = hoje();
    for (const k of chaves) {
      const i = k.indexOf('|'), dono = k.slice(0, i), nome = k.slice(i + 1), lista = listaRend(k);
      if (!lista.length || !(CAIXINHAS[dono] || []).includes(nome)) continue;
      const precisa = lista.some(e => e.pct > 0);
      if (precisa && !(cdi && cdi.ultimo)) continue;                    // sem CDI agora: não mexe em nada
      const quer = precisa ? calculaRend(dono, nome, lista, cdi) : new Map(), mes0 = lista[0].de.slice(0, 7);
      const completo = mes => cdi && cdi.ultimo.slice(0, 7) > mes;      // este aparelho já tem o CDI do mês inteiro
      for (const [mes, a] of quer) {
        const post = dia10(mes), valor = round2(a.valor), id = idRend(dono, nome, mes), atual = movs.get(id);
        if (hj < post || !completo(mes) || valor < 0.01) continue;
        if (atual && Math.abs((Number(atual.valor) || 0) - valor) < 0.05 && atual.data === post && atual.ref === mes) continue;   // diferença de centavos: deixa (evita dois aparelhos regravando)
        ops.push(['set', doc(fs, 'movimentos', id), { dono, caixinha: nome, tipo: 'Rendeu', valor, data: post, mes: post.slice(0, 7), ref: mes, nota: '', auto: true, pessoa: '', criado: atual && atual.criado || Date.now() }]);
      }
      for (const m of movs.values()) {
        if (!m.auto || m.dono !== dono || m.caixinha !== nome) continue;
        const ref = String(m.ref || m.mes);
        if (ref < mes0) continue;
        const certo = m.id === idRend(dono, nome, ref), q = quer.get(ref);
        if (certo && q && round2(q.valor) >= 0.01 && hj >= dia10(ref) && completo(ref)) continue;
        if (certo && precisa && hj >= dia10(ref) && !completo(ref)) continue;   // falta CDI aqui: deixa como está
        ops.push(['del', doc(fs, 'movimentos', m.id)]);
      }
    }
    if (!ops.length) return;
    const agora = Date.now(); rend.escritas = rend.escritas.filter(t => agora - t < 600e3);
    if (rend.escritas.length > 40) { console.warn('rendimento: escritas demais, parei'); return; }   // trava de segurança
    rend.escritas.push(agora);
    for (let j = 0; j < ops.length; j += 450) {
      const b = writeBatch(fs);
      for (const [t, ref, d] of ops.slice(j, j + 450)) { if (t === 'set') b.set(ref, d); else b.delete(ref); }
      grava(b.commit());
    }
  }, 2500);
}
/* Valor líquido, como o banco mostra em "Disponível para resgate": cada entrada (Guardei, Saldo inicial, Guardar)
   é uma aplicação com a própria data. Todas rendem o mesmo % do CDI; o que muda é o desconto no resgate:
   IOF nos primeiros 30 dias e IR pela idade de cada aplicação. Resgates saem das aplicações mais antigas. */
const IOF_TAB = [100, 96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3];
const taxaIR = dias => dias <= 180 ? 0.225 : dias <= 360 ? 0.20 : dias <= 720 ? 0.175 : 0.15;
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
function liquidoCx(dono, nome) {
  const lista = listaRend(dono + '|' + nome);
  if (!lista.some(e => e.pct > 0) || !rend.cdi || !rend.cdi.ultimo) return null;
  const hj = hoje(); let bruto = 0, liq = 0, ir = 0, iof = 0;
  for (const a of simulaCx(dono, nome, lista, rend.cdi).ap) {
    if (a.bruto <= 0.004) continue;
    const n = Math.max(0, diasEntre(a.d, hj)), g = round2(a.bruto), y = Math.max(0, round2(g - round2(a.prin)));
    const vIof = n < 30 ? tr2(y * IOF_TAB[n] / 100) : 0, vIr = tr2((y - vIof) * taxaIR(n));
    bruto += tr2(a.bruto); liq += g - vIof - vIr; ir += vIr; iof += vIof;
  }
  return { bruto: round2(bruto), liq: round2(liq), ir: round2(ir), iof: round2(iof) };
}
function linhaRend(V, nome) {
  const lista = listaRend(V + '|' + nome), d0 = hoje(), p = taxaEm(lista, d0), prox = lista.find(e => e.de > d0);
  let txt, bt = 'Mudar';
  if (p > 0) txt = 'Rende ' + fmtPct(p) + '% do CDI';
  else if (prox && prox.pct > 0) txt = 'Vai render ' + fmtPct(prox.pct) + '% do CDI a partir de ' + dm(prox.de);
  else { txt = 'Rendimento automático desligado'; bt = 'Ligar'; }
  return `<div class="cxrend"><span>${esc(txt)}</span>${canWrite ? `<button type="button" class="lnk" data-acao="rendmudar">${bt}</button>` : ''}</div>`;
}
function blocoRendimentos(V, nome, itens) {   // rendimentos à parte, um por mês, longe dos guardar/resgatar
  const ligado = listaRend(V + '|' + nome).some(e => e.pct > 0);
  const sim = rendSim(V, nome);
  const meses = (sim ? sim.meses : itens.filter(it => it.auto).map(it => ({ mes: String(it.ref), valor: it.valor, lancado: true }))).slice().sort((a, b) => cmp(b.mes, a.mes));
  if (!meses.length && !ligado) return '';
  if (!meses.length) return `<div class="cxrendi"><p class="rendtg vazio"><span>Rendimentos</span><small>aparecem depois do próximo dia útil</small></p></div>`;
  // fechado: só o total, discreto; tocando abre a lista mês a mês. Valores líquidos: o bruto menos o IR/IOF que sairia num resgate hoje
  const bruto = meses.reduce((t, x) => t + x.valor, 0), l = liquidoCx(V, nome), aberto = !!cx.rendTodos;
  const total = l ? Math.max(0, round2(bruto - (l.bruto - l.liq))) : round2(bruto), f = bruto > 0 ? total / bruto : 1;
  const liq = meses.map(x => round2(x.valor * f));
  if (liq.length) liq[0] = round2(liq[0] + total - liq.reduce((t, v) => t + v, 0));   // a soma dos meses bate com o total (ajuste de centavos no mês mais recente)
  const li = meses.map((x, i) => `<li><span class="rm">${esc(mesCurto(x.mes + '-01'))}</span>` +
    `<span class="rn">${x.lancado ? '' : esc('até ' + dm(x.ate) + ' · entra em ' + dm(dia10(x.mes)))}</span><b>+ ${esc(brl.format(liq[i]))}</b></li>`).join('');
  return `<div class="cxrendi"><button type="button" class="rendtg" data-acao="rendtodos" aria-expanded="${aberto}"><span>Rendimentos</span><b>+ ${esc(brl.format(total))}</b><i aria-hidden="true">›</i></button>` +
    (aberto ? `<ul class="rendl">${li}</ul>` + (l && bruto - total >= 0.005 ? `<p class="nota">Valores líquidos, já sem o IR${l.iof >= 0.005 ? ' e o IOF' : ''} de um resgate hoje.</p>` : '') : '') + `</div>`;
}
function abreEditorRend(V, nome) {
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  const k = V + '|' + nome, p = taxaEm(listaRend(k), hoje());
  rend.ed = { k, modo: p === 0 || p === 100 ? '100' : 'outro', pct: p > 0 && p !== 100 ? fmtPct(p) : '', de: hoje() };
  renderCaixinhas(true);
  if (!rend.cdi) buscaCDI(somaDias(hoje(), -10)).then(() => agenda('caixinhas'));
}
function editorRend() {
  const e = rend.ed, a = cdiAnual();
  return `<div class="cxrend rended"><p class="lbl">Rendimento automático</p>` +
    `<div class="chips" role="group" aria-label="Rendimento">${[['0', 'Não rende'], ['100', '100% do CDI'], ['outro', 'Outro %']].map(([v, t]) => `<button type="button" data-rendp="${v}" aria-pressed="${e.modo === v}">${t}</button>`).join('')}</div>` +
    (e.modo === 'outro' ? `<label class="money rendpct"><button type="button" class="vin" id="rendpct" value="${esc(e.pct)}" data-ph="100" data-ok="Salvar" aria-label="Porcentagem do CDI"></button><span>% do CDI</span></label>` : '') +
    `<div class="two"><label>A partir de<input type="date" id="renddata" value="${esc(e.de)}"></label></div>` +
    `<p class="nota">Use o mesmo % que o banco paga. O app pega o CDI de cada dia útil no Banco Central${a ? ' (hoje ' + fmtPct(Math.round(a * 100) / 100) + '% ao ano)' : ''}. O saldo da caixinha sobe a cada dia útil, e o rendimento de cada mês entra em Rendimentos, somado, no 5º dia útil do mês seguinte. É o valor antes do imposto de renda, que o banco só desconta quando você resgata.</p>` +
    `<div class="actions"><button class="primary" type="button" data-acao="rendsalvar">Salvar</button><button type="button" data-acao="rendcancelar">Cancelar</button></div></div>`;
}
function salvaRend() {
  const e = rend.ed; if (!e) return;
  if (!canWrite) { toast('Este e-mail não tem acesso para mudar.'); return; }
  const pct = e.modo === '0' ? 0 : e.modo === '100' ? 100 : num(e.pct);
  if (!(pct >= 0) || pct > 300 || (e.modo === 'outro' && !(pct > 0))) { toast('Digite quantos % do CDI o banco paga.'); if (e.modo === 'outro') ativaValor($('rendpct')); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.de)) { toast('Escolha a data.'); return; }
  const antes = listaRend(e.k).filter(x => x.de < e.de);
  if (!antes.length && pct === 0 && !listaRend(e.k).length) { rend.ed = null; renderCaixinhas(true); return; }
  const nova = taxaEm(antes, e.de) === pct && antes.length ? antes : antes.concat({ de: e.de, pct: Math.round(pct * 100) / 100 });
  grava(setDoc(doc(fs, 'config', 'rendimentos'), { itens: { ...RENDE, [e.k]: nova } }));
  const nome = e.k.slice(e.k.indexOf('|') + 1), quando = e.de === hoje() ? 'a partir de hoje' : 'a partir de ' + dm(e.de);
  toast(pct > 0 ? nome + ' rende ' + fmtPct(pct) + '% do CDI ' + quando : nome + ' não rende ' + quando);
  rend.ed = null; renderCaixinhas(true);
}

/* ---------- desfazer (alguns segundos depois de excluir) ---------- */
let desfazT = 0, desfazFn = null;
function ofereceDesfazer(texto, fn) {
  desfazFn = fn; $('desfazt').textContent = texto; $('desfaz').hidden = false;
  clearTimeout(desfazT); desfazT = setTimeout(() => { $('desfaz').hidden = true; desfazFn = null; }, 7000);
}
$('desfazb').addEventListener('click', () => {
  const fn = desfazFn; desfazFn = null; clearTimeout(desfazT); $('desfaz').hidden = true;
  if (fn) { fn(); toast('Desfeito'); }
});
const semId = o => { const { id, ...r } = o; return r; };
function restauraDocs(col, lista) {
  for (let i = 0; i < lista.length; i += 450) {
    const b = writeBatch(fs);
    for (const x of lista.slice(i, i + 450)) b.set(doc(fs, col, x.id), semId(x));
    grava(b.commit());
  }
}

/* ---------- cópias de segurança ----------
   Uma por dia, feita sozinha quando o app abre com internet; guarda as 14 últimas dentro do próprio Firebase
   (config/backups = índice; config/bk-AAAA-MM-DD-N = conteúdo, em partes se ficar grande). */
const BK_MAX = 14, BK_PARTE = 300000;   // 300 mil caracteres ficam sempre abaixo do limite de 1 MB por documento
const bk = { indice: null, servidor: false, lancOk: false, feita: '', timer: 0, aberta: false, conf: null };
function dadosAtuais() {
  return { v: 1, quando: Date.now(), lancamentos: [...rows.values()], movimentos: [...movs.values()],
    orcamentos: [...orcDocs].map(([id, d]) => ({ id, ...d })),
    config: { listas: listasDoc, divisao, caixinhas: CAIXINHAS, rendimentos: RENDE, salarios: SAL } };
}
function salvaCopia(id, motivo) {
  const d = dadosAtuais(), txt = JSON.stringify(d), partes = Math.max(1, Math.ceil(txt.length / BK_PARTE));
  const lista = ((bk.indice && bk.indice.lista) || []).filter(x => x.id !== id);
  lista.unshift({ id, quando: d.quando, motivo, partes, por: me || '', n: { l: d.lancamentos.length, m: d.movimentos.length, o: d.orcamentos.length } });
  const fica = lista.slice(0, BK_MAX), sai = lista.slice(BK_MAX), b = writeBatch(fs);
  for (let i = 0; i < partes; i++) b.set(doc(fs, 'config', id + '-' + i), { txt: txt.slice(i * BK_PARTE, (i + 1) * BK_PARTE) });
  for (const x of sai) for (let i = 0; i < (x.partes || 1); i++) b.delete(doc(fs, 'config', x.id + '-' + i));
  b.set(doc(fs, 'config', 'backups'), { lista: fica });
  grava(b.commit());
  bk.indice = { lista: fica }; renderCopias();
}
function talvezCopia() {
  clearTimeout(bk.timer);
  bk.timer = setTimeout(() => {
    const id = 'bk-' + hoje();
    if (bk.feita === id || !bk.servidor || !bk.lancOk || !rend.movOk || !loaded || !orcLoaded || !cxLoaded || !listasDoc || !navigator.onLine || !canWrite || acessoNegado || !rows.size) return;
    bk.feita = id;
    if (!((bk.indice && bk.indice.lista) || []).some(x => x.id === id)) salvaCopia(id, 'automática');
  }, 4000);
}
function quandoTxt(ms) {
  const d = new Date(ms), dia = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), h = pad(d.getHours()) + ':' + pad(d.getMinutes());
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  const ont = ontem.getFullYear() + '-' + pad(ontem.getMonth() + 1) + '-' + pad(ontem.getDate());
  return (dia === hoje() ? 'hoje' : dia === ont ? 'ontem' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1)) + ' às ' + h;
}
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
function renderCopias() {
  const lista = (bk.indice && bk.indice.lista) || [];
  $('bkinfo').textContent = 'O app faz sozinho uma cópia por dia, quando abre com internet, e guarda as ' + BK_MAX + ' últimas. ' +
    (lista.length ? 'Última: ' + quandoTxt(lista[0].quando) + '.' : 'A primeira sai na próxima vez que o app abrir com internet.');
  $('bkver').hidden = !lista.length; $('bkver').setAttribute('aria-expanded', String(bk.aberta));
  $('bkver').textContent = bk.aberta ? 'Esconder cópias' : 'Ver cópias (' + lista.length + ')';
  $('bklista').hidden = !bk.aberta;
  if (!bk.aberta) return;
  $('bklista').innerHTML = lista.map(x => `<li><div><b>${esc(quandoTxt(x.quando))}</b><span>${esc(x.n ? plural(x.n.l, 'lançamento', 'lançamentos') + ' · ' + plural(x.n.m, 'movimento', 'movimentos') : '')}${x.motivo === 'antes de restaurar' ? ' · antes de restaurar' : ''}</span></div>` +
    (canWrite ? `<button type="button" class="${bk.conf === x.id ? 'conf' : ''}" data-bk="${esc(x.id)}">${bk.conf === x.id ? 'Toque de novo para restaurar' : 'Restaurar'}</button>` : '') + `</li>`).join('');
}
function lerDoc(id) {
  return new Promise((ok, no) => {
    let feito = false, u = null;
    u = onSnapshot(doc(fs, 'config', id), s => {
      if (feito || (s.metadata.fromCache && navigator.onLine && !s.exists())) return;
      feito = true; setTimeout(() => u && u(), 0); ok(s.exists() ? s.data() : null);
    }, e => { if (!feito) { feito = true; no(e); } });
  });
}
async function restaurarCopia(item) {
  if (!navigator.onLine) { toast('Precisa de internet para restaurar uma cópia.'); return; }
  toast('Lendo a cópia…');
  let txt = '';
  try {
    for (let i = 0; i < (item.partes || 1); i++) { const d = await lerDoc(item.id + '-' + i); if (!d || typeof d.txt !== 'string') throw new Error('parte'); txt += d.txt; }
  } catch (_) { toast('Não consegui ler essa cópia.'); return; }
  let d; try { d = JSON.parse(txt); } catch (_) { toast('Essa cópia está danificada.'); return; }
  salvaCopia('bk-' + hoje() + '-antes-' + Date.now().toString(36), 'antes de restaurar');   // dá para voltar atrás
  const ops = [];
  const sync = (col, atuais, novos) => {
    const ids = new Set(novos.map(x => x.id));
    for (const id of atuais) if (!ids.has(id)) ops.push(['del', doc(fs, col, id)]);
    for (const x of novos) ops.push(['set', doc(fs, col, x.id), semId(x)]);
  };
  sync('lancamentos', [...rows.keys()], d.lancamentos || []);
  sync('movimentos', [...movs.keys()], d.movimentos || []);
  sync('orcamentos', [...orcDocs.keys()], d.orcamentos || []);
  const c = d.config || {};
  if (c.listas) ops.push(['set', doc(fs, 'config', 'listas'), c.listas]);
  if (c.divisao) ops.push(['set', doc(fs, 'config', 'divisao'), c.divisao]);
  if (c.caixinhas) ops.push(['set', doc(fs, 'config', 'caixinhas'), c.caixinhas]);
  if (c.rendimentos) ops.push(['set', doc(fs, 'config', 'rendimentos'), { itens: c.rendimentos }]);
  if (c.salarios) ops.push(['set', doc(fs, 'config', 'salarios'), c.salarios]);
  for (let i = 0; i < ops.length; i += 450) {
    const b = writeBatch(fs);
    for (const [k, ref, x] of ops.slice(i, i + 450)) { if (k === 'set') b.set(ref, x); else b.delete(ref); }
    grava(b.commit());
  }
  bk.conf = null; renderCopias();
  toast('Cópia de ' + quandoTxt(item.quando) + ' restaurada. A situação anterior ficou guardada como cópia.');
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { talvezCopia(); atualizaRend(); lancaSalarios(); } });   // app que ficou aberto de um dia para o outro
$('bkver').addEventListener('click', () => { bk.aberta = !bk.aberta; bk.conf = null; renderCopias(); });
$('bklista').addEventListener('click', e => {
  const b = e.target.closest('button[data-bk]'); if (!b) return;
  const item = ((bk.indice && bk.indice.lista) || []).find(x => x.id === b.dataset.bk); if (!item) return;
  if (bk.conf !== item.id) { bk.conf = item.id; renderCopias(); return; }
  restaurarCopia(item);
});

/* ---------- teclado numérico do app ----------
   No celular, os campos de valor usam este teclado em vez do teclado do iPhone (que vem com a barra
   "Preencher automaticamente / ✓" por cima). No computador, digita-se direto pelo teclado físico. */
const TOQUE = matchMedia('(pointer: coarse)').matches;
const tec = { el: null, id: '', troca: false };
function alvoTec() {
  if (tec.el && !tec.el.isConnected) { tec.el = tec.id ? $(tec.id) : null; if (tec.el) tec.el.classList.add('ativo'); }
  return tec.el;
}
function ativaValor(el) {
  if (!el || el.disabled) return;
  const a = document.activeElement;
  if (a && a !== el && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur();
  if (tec.el && tec.el !== el && tec.el.isConnected) tec.el.classList.remove('ativo', 'sel');
  tec.el = el; tec.id = el.id; tec.troca = el.value !== '';   // com valor: o primeiro número digitado substitui
  el.classList.add('ativo'); el.classList.toggle('sel', tec.troca);
  if (!TOQUE) { el.focus(); return; }
  const t = $('teclado'), abrindo = t.hidden;
  $('tecok').textContent = el.dataset.ok || 'OK';
  t.hidden = false; document.body.classList.add('com-teclado');
  document.documentElement.style.setProperty('--tech', t.offsetHeight + 'px');
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect(), topoTec = innerHeight - t.offsetHeight;
    if (r.bottom > topoTec - 12 || r.top < 0) el.scrollIntoView({ block: 'center', behavior: abrindo ? 'smooth' : 'auto' });
  });
}
const milhar = v => { const [i, d] = String(v).split(','); return i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d !== undefined ? ',' + d : ''); };
function mostraVisores() { for (const el of document.querySelectorAll('.vin')) { const m = milhar(el.value || ''); if (el.dataset.show !== m) el.dataset.show = m; } }
new MutationObserver(mostraVisores).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['value'] });
mostraVisores();
function fechaTeclado() {
  const el = tec.el && tec.el.isConnected ? tec.el : (tec.id ? $(tec.id) : null);
  if (el) el.classList.remove('ativo', 'sel');
  tec.el = null; tec.id = ''; tec.troca = false;
  if (!$('teclado').hidden) { $('teclado').hidden = true; document.body.classList.remove('com-teclado'); }
}
function teclaValor(k) {
  const el = alvoTec(); if (!el) return;
  let v = tec.troca ? '' : String(el.value || '');
  if (tec.troca) { tec.troca = false; el.classList.remove('sel'); }
  if (k === 'apaga') v = v.slice(0, -1);
  else if (k === ',') { if (!v.includes(',')) v = (v || '0') + ','; }
  else if (/^\d$/.test(k)) {
    const i = v.indexOf(',');
    if (i >= 0) { if (v.length - i - 1 < 2) v += k; }
    else if (v.length < 9) v = (v === '0' ? '' : v) + k;
  } else return;
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function okTeclado() {
  const el = alvoTec(); if (!el) return;
  fechaTeclado();
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}
$('teclado').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'tecok') okTeclado(); else teclaValor(b.dataset.t);
});
document.addEventListener('click', e => {
  if (!$('teclado').hidden && !e.target.closest('#teclado, .vin, label.money')) fechaTeclado();
}, true);
document.addEventListener('click', e => { const v = e.target.closest('.vin'); if (v) ativaValor(v); });
document.addEventListener('keydown', e => {
  const el = e.target.closest && e.target.closest('.vin'); if (!el) return;
  if (tec.el !== el) { tec.el = el; tec.id = el.id; tec.troca = false; el.classList.add('ativo'); }
  if (/^\d$/.test(e.key)) { e.preventDefault(); teclaValor(e.key); }
  else if (e.key === ',' || e.key === '.') { e.preventDefault(); teclaValor(','); }
  else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); teclaValor('apaga'); }
});
document.addEventListener('focusout', e => {
  const el = e.target; if (TOQUE || !el.classList || !el.classList.contains('vin')) return;
  el.classList.remove('ativo', 'sel'); if (tec.el === el) { tec.el = null; tec.id = ''; tec.troca = false; }
});
addEventListener('hashchange', fechaTeclado);

/* ---------- toque ---------- */
document.addEventListener('touchstart', () => {}, { passive: true });
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-v]'); if (!b || b.disabled) return;
  const box = b.parentElement && b.parentElement.closest('[id]'); if (!box) return;
  const id = box.id, v = b.dataset.v;
  requestAnimationFrame(() => {
    const a = (document.getElementById(id) || document).querySelector('button[data-v="' + CSS.escape(v) + '"]'); if (!a) return;
    a.classList.remove('tocado'); requestAnimationFrame(() => a.classList.add('tocado'));
  });
}, true);
document.addEventListener('animationend', e => { if (e.animationName === 'tocou') e.target.classList.remove('tocado'); });

/* ---------- boot ---------- */
state.form = novoForm();
renderAll();
const MINHA_VERSAO = new URL(import.meta.url).searchParams.get('v') || '';
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.onmessage = e => { const d = e.data || {}; if (d.tipo === 'versao' && d.v && d.v !== MINHA_VERSAO) $('novav').hidden = false; };
  addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
  });
}
$('novavb').addEventListener('click', () => location.reload());
/* Botão de atualizar no topo: confere a versão publicada; se houver nova, baixa e recarrega o app */
function esperaAtivar(reg, ms) {
  return new Promise(ok => {
    const sw = reg.installing || reg.waiting; if (!sw) { ok(true); return; }
    const t = setTimeout(() => ok(false), ms);
    sw.addEventListener('statechange', () => { if (sw.state === 'activated') { clearTimeout(t); ok(true); } });
  });
}
async function atualizarApp() {
  const b = $('atualiza'); if (b.classList.contains('girando')) return;
  if (!navigator.onLine) { toast('Sem internet para atualizar.'); return; }
  b.classList.add('girando');
  try {
    const html = await fetch('./index.html?verifica=' + Date.now(), { cache: 'no-store' }).then(r => r.text());
    const nova = (html.match(/app\.js\?v=(\d+)/) || [])[1] || '';
    if (nova && nova === MINHA_VERSAO) { b.classList.remove('girando'); toast('O app já está na versão mais nova.'); return; }
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    let pronto = true;
    if (reg) { await reg.update().catch(() => {}); pronto = await esperaAtivar(reg, 10000); }
    if (!pronto && window.caches) for (const k of await caches.keys()) if (k.startsWith('financas-')) await caches.delete(k);   // demorou: busca tudo direto do servidor
    try { sessionStorage.setItem('fc-atualizou', '1'); } catch (_) {}
    location.reload();
  } catch (_) { b.classList.remove('girando'); toast('Não deu para atualizar agora. Tente de novo.'); }
}
$('atualiza').addEventListener('click', atualizarApp);
try { if (sessionStorage.getItem('fc-atualizou')) { sessionStorage.removeItem('fc-atualizou'); setTimeout(() => toast('App atualizado.'), 600); } } catch (_) {}
