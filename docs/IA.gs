/**
 * Boletim de Campo – IA (piloto) · NI²AD / FE-SEDEC
 * ------------------------------------------------------------------
 * Arquivo NOVO, colado ao lado de uma CÓPIA do Code-BoletimDeCampo.gs,
 * no Apps Script da planilha "Boletim de Campo – IA (piloto)".
 * Não usar na planilha de produção.
 *
 * Única mudança no código copiado: renomear  function doPost(e)
 *                                       para  function doPost_base(e)
 * O doPost abaixo atende a IA e repassa todo o resto para o doPost_base.
 *
 * Propriedades do script (Configurações do projeto ▸ Propriedades do script):
 *   GROQ_API_KEY   (obrigatória)  chave criada em console.groq.com/keys
 *   IA_MODELOS     (opcional)     lista separada por vírgula, na ordem de uso.
 *                                 Padrão: openai/gpt-oss-120b,openai/gpt-oss-20b,qwen/qwen3.8-27b
 *   IA_LIMITE_CODIGO (opcional)   chamadas por código de acesso a cada 10 min (padrão 30)
 *
 * Modos: 'novo' (boletim de REDEC), 'atualizacao' (saída em andamento) e 'orgao'
 * (rio, meteorologia, resposta, SISGEO e energia; os tipos vêm do perfil na aba ACESSO).
 * Testes no editor: testarIA, testarIAOrgaos e verLimitesGroq.
 */

var IA_URL = 'https://api.groq.com/openai/v1/chat/completions';
var IA_MODELOS_PADRAO = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
// Parâmetros extras por família de modelo (raciocínio curto = menos tokens e menos espera).
// Se o Groq recusar algum, a chamada é repetida sem eles.
var IA_EXTRAS = {
  'openai/gpt-oss': { reasoning_effort: 'low', include_reasoning: false },
  'qwen/': { reasoning_effort: 'none' }
};
var IA_MAX_SAIDA = 1400;      // tokens de resposta (o JSON costuma usar 300–700)
var IA_TEMPO_TOTAL_MS = 40000; // desiste antes do app (45 s)

/* ============================ roteador ============================ */

function doPost(e) {
  var b = {};
  try { b = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { b = {}; }
  if (b && b.acao === 'estruturar') return iaJson_(iaEstruturar_(b));
  if (b && b.acao === 'ia_status') return iaJson_(iaStatus_(b));
  if (typeof doPost_base === 'function') return doPost_base(e);
  return iaJson_({ ok: false, erro: 'Falta o código base: renomeie o doPost do Code-BoletimDeCampo.gs para doPost_base.' });
}

function iaJson_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ======================= acesso (aba ACESSO) ======================= */
// Lê a aba ACESSO sem depender do código base: procura a coluna de código
// (cabeçalho "código", "token" ou "senha"), e, se existirem, "ativo"/"situação",
// "perfil" e "redec". Linha com ativo = Não/Inativo/Bloqueado fica de fora.
function iaAcesso_(token) {
  token = String(token || '').trim();
  if (!token) return null;
  var cache = CacheService.getScriptCache();
  var ck = 'ia_ac_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  var c = cache.get(ck);
  if (c) return c === '-' ? null : JSON.parse(c);
  var sh = SpreadsheetApp.getActive().getSheetByName('ACESSO');
  if (!sh) return null;
  var v = sh.getDataRange().getDisplayValues();
  var res = null;
  for (var h = 0; h < Math.min(v.length, 5) && !res; h++) {
    var cab = v[h].map(function (x) { return iaNorm_(x); });
    var cCod = cab.findIndex(function (x) { return /codigo|token|senha/.test(x); });
    if (cCod < 0) continue;
    var cAt = cab.findIndex(function (x) { return /^(ativo|situacao|status)/.test(x); });
    var cPf = cab.findIndex(function (x) { return /perfil|orgao/.test(x); });
    var cRd = cab.findIndex(function (x) { return /^redec/.test(x); });
    for (var i = h + 1; i < v.length; i++) {
      if (String(v[i][cCod]).trim() !== token) continue;
      if (cAt >= 0 && /^(nao|inativ|bloq|suspen|desativ)/.test(iaNorm_(v[i][cAt]))) break;
      res = { perfil: cPf >= 0 ? String(v[i][cPf]).trim() : '', redec: cRd >= 0 ? String(v[i][cRd]).replace(/\D/g, '') : '' };
      break;
    }
  }
  cache.put(ck, res ? JSON.stringify(res) : '-', 300);
  return res;
}

function iaNorm_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// Freio por código: evita que um aparelho com defeito (ou um código vazado) gaste a cota do dia.
function iaFreio_(token) {
  var lim = +PropertiesService.getScriptProperties().getProperty('IA_LIMITE_CODIGO') || 30;
  var cache = CacheService.getScriptCache();
  var k = 'ia_fr_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, token)) + '_' + Math.floor(Date.now() / 600000);
  var n = +(cache.get(k) || 0) + 1;
  cache.put(k, String(n), 700);
  return n <= lim;
}

/* ============================ estruturar ============================ */

function iaEstruturar_(b) {
  var t0 = Date.now();
  var ac = iaAcesso_(b.token);
  if (!ac) return { ok: false, codigo: 'acesso', erro: 'Código de acesso inválido para a IA.' };
  if (/painel/i.test(ac.perfil)) return { ok: false, codigo: 'acesso', erro: 'Este código é só de leitura (painel).' };
  // o teste de estresse (teste:true) com código de administrador não passa pelo freio por código
  var admTeste = b.teste && /admin|fesedec|ni2ad/.test(iaNorm_(ac.perfil));
  if (!admTeste && !iaFreio_(String(b.token))) return { ok: false, codigo: 'limite', espera: 120, erro: 'Muitas chamadas seguidas com este código. Tente em 2 minutos.' };

  var texto = String(b.texto || '').trim();
  if (texto.length < 8) return { ok: false, codigo: 'texto', erro: 'Escreva o que aconteceu.' };
  if (texto.length > 6000) texto = texto.slice(0, 6000);
  var modo = b.modo === 'atualizacao' ? 'atualizacao' : b.modo === 'orgao' ? 'orgao' : 'novo';
  // dados de órgão: os tipos saem do perfil do código (aba ACESSO), não do que o aparelho pede
  var tipos = modo === 'orgao' ? iaTiposDoPerfil_(ac.perfil) : null;
  if (modo === 'orgao' && !tipos.length) return { ok: false, codigo: 'acesso', erro: 'Este código não lança dados de órgão.' };

  var chave = PropertiesService.getScriptProperties().getProperty('GROQ_API_KEY');
  if (!chave) return { ok: false, codigo: 'config', erro: 'Falta a GROQ_API_KEY nas Propriedades do script.' };

  var msgs = [
    { role: 'system', content: modo === 'orgao' ? iaPromptOrgao_(tipos, ac.perfil, b.contexto || {}) : iaPrompt_(modo, b.contexto || {}) },
    { role: 'user', content: texto }
  ];
  var schema = modo === 'atualizacao' ? IA_SCHEMA_ATU : modo === 'orgao' ? iaSchemaOrgao_(tipos) : IA_SCHEMA_NOVO;
  var modelos = iaModelos_();
  var cache = CacheService.getScriptCache();
  var tentativas = [], esperaMin = 0;

  for (var i = 0; i < modelos.length; i++) {
    var m = modelos[i];
    var bloqueio = +(cache.get('ia_429_' + m) || 0);
    if (bloqueio > Date.now()) { tentativas.push(m + ': em pausa'); esperaMin = iaMin_(esperaMin, Math.ceil((bloqueio - Date.now()) / 1000)); continue; }
    if (Date.now() - t0 > IA_TEMPO_TOTAL_MS) break;

    var r = iaChamar_(chave, m, msgs, schema, true);
    if (r.status === 400 && /reasoning|include_reasoning|unsupported|not supported|unknown/i.test(r.texto)) r = iaChamar_(chave, m, msgs, schema, false);

    if (r.status === 200) {
      var j, dados;
      try {
        j = JSON.parse(r.texto);
        dados = iaCoordRJ_(JSON.parse(j.choices[0].message.content));
      } catch (err) {
        tentativas.push(m + ': resposta ilegível');
        iaLog_(b, ac, modo, m, 'ilegivel', r, null, String(err));
        continue;
      }
      var u = j.usage || {};
      iaLog_(b, ac, modo, m, 'ok', r, u, '', tentativas.length + 1);
      return { ok: true, modo: modo, dados: dados, modelo: m, reserva: i > 0, ms: Date.now() - t0, tokens: u.total_tokens || 0,
               restante_dia: r.cab['x-ratelimit-remaining-requests'] || '', restante_tokens_min: r.cab['x-ratelimit-remaining-tokens'] || '' };
    }
    if (r.status === 429) {
      var ra = iaSegundos_(r.cab['retry-after']) || 20;
      cache.put('ia_429_' + m, String(Date.now() + ra * 1000), Math.min(21600, Math.max(5, ra + 1)));
      esperaMin = iaMin_(esperaMin, ra);
      tentativas.push(m + ': limite (' + ra + ' s)');
      iaLog_(b, ac, modo, m, '429', r, null, 'retry-after ' + ra + ' s');
      continue;
    }
    // 400 de schema, 5xx, rede: tenta o próximo modelo
    tentativas.push(m + ': ' + r.status);
    iaLog_(b, ac, modo, m, 'erro ' + r.status, r, null, iaDetalheErro_(r.texto));
  }
  var todosLimite = tentativas.length && tentativas.every(function (x) { return /limite|pausa/.test(x); });
  return { ok: false, codigo: todosLimite ? 'limite' : 'ia', espera: todosLimite ? Math.max(5, Math.min(esperaMin || 30, 600)) : 0,
           erro: todosLimite ? 'A IA atingiu o limite gratuito agora. Tente de novo em instantes.' : 'A IA não respondeu (' + tentativas.join('; ') + ').',
           tentativas: tentativas, ms: Date.now() - t0 };
}

// No RJ latitude e longitude são negativas. Se o modelo esquecer o sinal (22.5, 44.1), corrige.
// Valores fora da faixa do estado ficam como vieram (a conferência do app avisa).
function iaCoordRJ_(o) {
  if (Array.isArray(o)) { o.forEach(iaCoordRJ_); return o; }
  if (o && typeof o === 'object') {
    if (typeof o.lat === 'number' && o.lat >= 20 && o.lat <= 24) o.lat = -o.lat;
    if (typeof o.lon === 'number' && o.lon >= 40 && o.lon <= 46) o.lon = -o.lon;
    for (var k in o) if (o[k] && typeof o[k] === 'object') iaCoordRJ_(o[k]);
  }
  return o;
}

// Mensagem curta do erro + o começo do que o modelo tentou gerar (o Groq manda em failed_generation)
function iaDetalheErro_(t) {
  try {
    var e = JSON.parse(t).error || {};
    var g = e.failed_generation ? ' | gerou: ' + String(e.failed_generation).replace(/\s+/g, ' ') : '';
    return (String(e.message || '').split('.')[0] + g).slice(0, 900);
  } catch (err) { return String(t).slice(0, 900); }
}

function iaMin_(a, b) { return a ? Math.min(a, b) : b; }
function iaSegundos_(v) { var n = parseFloat(v); return isFinite(n) ? Math.ceil(n) : 0; }

function iaModelos_() {
  var p = PropertiesService.getScriptProperties().getProperty('IA_MODELOS');
  var L = p ? p.split(',').map(function (s) { return s.trim(); }).filter(String) : IA_MODELOS_PADRAO;
  return L.length ? L : IA_MODELOS_PADRAO;
}

function iaChamar_(chave, modelo, msgs, schema, comExtras) {
  var corpo = {
    model: modelo,
    messages: msgs,
    temperature: 0.1,
    max_completion_tokens: IA_MAX_SAIDA,
    response_format: { type: 'json_schema', json_schema: { name: schema.nome, strict: true, schema: schema.schema } }
  };
  if (comExtras) for (var pre in IA_EXTRAS) if (modelo.indexOf(pre) === 0) for (var k in IA_EXTRAS[pre]) corpo[k] = IA_EXTRAS[pre][k];
  var t = Date.now();
  try {
    var resp = UrlFetchApp.fetch(IA_URL, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + chave },
      payload: JSON.stringify(corpo)
    });
    var cab = {}, h = resp.getAllHeaders();
    for (var x in h) cab[String(x).toLowerCase()] = String(h[x]);
    return { status: resp.getResponseCode(), texto: resp.getContentText(), cab: cab, ms: Date.now() - t };
  } catch (err) {
    return { status: 0, texto: String(err), cab: {}, ms: Date.now() - t };
  }
}

/* ============================== prompt ============================== */

function iaPrompt_(modo, ctx) {
  var hoje = ctx.hoje || Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy');
  var agora = ctx.agora || Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'HH:mm');
  var base = [
    'Você estrutura relatos de campo da Defesa Civil do Estado do Rio de Janeiro (SEDEC-RJ) para o Boletim de Campo.',
    'Hoje é ' + hoje + ', agora são ' + agora + '.',
    ctx.redec ? 'Quem escreve é da REDEC ' + ctx.redec + (ctx.redec_nome ? ' – ' + ctx.redec_nome : '') + (ctx.municipios ? '. Municípios da REDEC: ' + ctx.municipios : '') + '.' : '',
    'Regras:',
    '- Não invente nada. O que o texto não diz fica null (ou lista vazia). Não estime números.',
    '- Corrija erros de ditado: municípios, bairros, siglas e postos (TC BM, MAJ BM, CAP BM, 1º TEN BM, SUBTEN BM, SGT BM, CB BM, SD BM).',
    '- Horas no formato HH:MM (24 h). "agora" = ' + agora + '. Datas dd/mm/aaaa.',
    '- Frases curtas, tom institucional, terceira pessoa, sem emojis e sem markdown.',
    '- Coordenadas em graus decimais, só se estiverem no texto (graus/minutos/segundos ou link de mapa: converta). No RJ latitude e longitude são negativas. Nunca estime pelo nome do lugar.',
    '- COBRADE com código e nome (ex.: 1.3.2.1.4 – Chuvas Intensas), só se o tipo de desastre estiver claro no texto. Na dúvida, null. Com mais de um tipo de desastre, cobrade = o principal (o de mais danos às pessoas) e os outros vão em evento, com a localidade.',
    '- se, ajuda_humanitaria e ocorrencias_atendidas: só preencha se o texto falar disso. se = "Não", "Em avaliação", "Decretada", "Decretada – SE Nível I", "Decretada – SE Nível II" ou "Desistiu". "Decretada" só quando o texto disser que o município já decretou (decretou, decreto publicado, decreto nº). "Vai decretar", "pretende", "tem intenção" ou "estuda decretar" = "Em avaliação". "Desistiu de decretar", "não vai mais decretar" ou "revogou" = "Desistiu". Nunca escolha um nível de SE que não foi dito. ajuda_humanitaria e ocorrencias_atendidas = "Sim", "Não" ou "Em avaliação".',
    '- se_decreto, se_data, se_prazo, se_sei e se_s2id: só com o que estiver no texto, senão null. se_decreto = número do decreto de SE (ex.: "1.234/2026"); se_data = data do decreto em AAAA-MM-DD; se_prazo = prazo de vigência do decreto em dias (inteiro: "180 dias" = 180, "90 dias" = 90); se_sei = número do processo SEI (Sistema Eletrônico de Informações); se_s2id = número do protocolo aberto no S2iD, no formato UF-F-código IBGE do município-COBRADE sem pontos-data AAAAMMDD (ex.: RJ-F-3304508-13214-20261129); copie exatamente como está no texto.',
    '- desabrigados, desalojados e afetados são números diferentes: nunca copie um no outro.',
    '- Esses três campos contam PESSOAS. Quando o texto der FAMÍLIAS, ponha o número de famílias em desabrigados_familias, desalojados_familias ou afetados_familias e só as pessoas citadas no campo de pessoas (o app converte família em 4 pessoas). Nunca some famílias com pessoas.',
    '- Com várias localidades, some os números de todas elas. Faixa ("cerca de 40 a 50"): use o menor número. "Cerca de 18" = 18.',
    '- Casas ou imóveis interditados, danificados ou destruídos vão em danos_materiais (e na ocorrência).',
    '- ocorrencias (e novas_ocorrencias) = só danos ou eventos no terreno (deslizamento, alagamento, inundação, queda de árvore, imóvel interditado, via bloqueada…), com o local quando houver. Nunca cabeçalho, data de envio ou recebimento, pedido de confirmação ou observação geral.',
    '- fonte = quem passou a informação (ex.: "Coordenador municipal de Defesa Civil"), só se o texto disser. Nunca a própria REDEC.',
    '- Nomes de pessoas podem vir trocados por marcadores como [P1]; copie os marcadores exatamente como estão.',
    '- Em "faltando", liste em até 5 itens curtos o que um boletim completo precisaria e o texto não trouxe. Não liste nomes de pessoas nem coordenadas.'
  ];
  if (modo === 'atualizacao') {
    var s = ctx.saida || {};
    base.push(
      'O texto é uma ATUALIZAÇÃO de uma saída já registrada' + (s.municipio ? ' (' + s.municipio + (s.vtr ? ', VTR ' + s.vtr : '') + (s.data ? ', ' + s.data : '') + ')' : '') + '.',
      s.ultimo ? 'Último registro: ' + s.ultimo + '.' : '',
      'Separe: fatos novos para a linha do tempo (cada um com hora; sem hora, use ' + (ctx.hora_fato || agora) + '), números e campos que mudaram (só os citados), novas ocorrências e coordenadas novas.',
      'encerrada = true só se o texto disser que a equipe retornou à base ou a missão foi encerrada.'
    );
  } else {
    base.push(
      'Monte os campos de um boletim. tipo = "Mobilização" ou "Informe": "Mobilização" quando uma equipe da REDEC se desloca (VTR, equipe, saída da base); "Informe" quando é só um relato recebido da Defesa Civil municipal.',
      'linha_do_tempo: um item por fato, em ordem de hora. Para Mobilização, o primeiro item é a saída da base (ex.: "Saída da equipe da base da REDEC 5, em deslocamento para Barra Mansa").',
      'situacao_atual: uma frase sobre onde a equipe está e o que faz agora (Mobilização) ou sobre o status da área (Informe).'
    );
  }
  return base.filter(String).join('\n');
}

/* ============================== schemas ============================== */
// Modo estrito do Groq: todo campo em "required" (opcional = aceita null) e additionalProperties:false.

function iaS_(t) { return { type: [t, 'null'] }; }
var IA_OCORRENCIA = {
  type: 'object', additionalProperties: false,
  required: ['descricao', 'lat', 'lon'],
  properties: { descricao: { type: 'string' }, lat: iaS_('number'), lon: iaS_('number') }
};
// "objeto ou nada" e "lista fechada ou nada" vão como anyOf (forma aceita no modo estrito)
var IA_COORD = { anyOf: [
  { type: 'object', additionalProperties: false, required: ['lat', 'lon'], properties: { lat: { type: 'number' }, lon: { type: 'number' } } },
  { type: 'null' }
] };
var IA_FATO = {
  type: 'object', additionalProperties: false,
  required: ['hora', 'fato'], properties: { hora: iaS_('string'), fato: { type: 'string' } }
};
// Sem listas fechadas com acento ou travessão: no modo estrito, "Sim - SE Nível 1" no lugar de
// "Sim – SE Nível I" fazia o Groq recusar a resposta (erro 400). Os valores vão no prompt e o app normaliza.
var IA_ENUM_SE = iaS_('string');
var IA_ENUM_SN = iaS_('string');

var IA_CAMPOS_NUM = ['desabrigados', 'desalojados', 'afetados', 'obitos', 'feridos', 'desaparecidos', 'pontos_apoio', 'abrigos',
  'desabrigados_familias', 'desalojados_familias', 'afetados_familias'];

var IA_SCHEMA_NOVO = (function () {
  var p = {
    tipo: { type: 'string' },
    redec: iaS_('integer'),
    data: iaS_('string'),
    vtr: iaS_('string'),
    equipe: iaS_('string'),
    municipio: iaS_('string'),
    locais_afetados: iaS_('string'),
    evento: iaS_('string'),
    cobrade: iaS_('string'),
    cenario: iaS_('string'),
    linha_do_tempo: { type: 'array', items: IA_FATO },
    ocorrencias: { type: 'array', items: IA_OCORRENCIA },
    ocorrencias_atendidas: IA_ENUM_SN,
    danos_materiais: iaS_('string'),
    se: IA_ENUM_SE,
    se_decreto: iaS_('string'), se_data: iaS_('string'), se_prazo: iaS_('integer'), se_sei: iaS_('string'), se_s2id: iaS_('string'),
    ajuda_humanitaria: IA_ENUM_SN,
    sisgeo_evento: iaS_('string'),
    sisgeo_ocorrencia: iaS_('string'),
    coordenadas: IA_COORD,
    situacao_atual: iaS_('string'),
    encerrada: { type: 'boolean' },
    fonte: iaS_('string'),
    faltando: { type: 'array', items: { type: 'string' } }
  };
  IA_CAMPOS_NUM.forEach(function (k) { p[k] = iaS_('integer'); });
  return { nome: 'boletim_campo', schema: { type: 'object', additionalProperties: false, required: Object.keys(p), properties: p } };
})();

var IA_SCHEMA_ATU = (function () {
  var mud = {
    cobrade: iaS_('string'), evento: iaS_('string'), locais_afetados: iaS_('string'),
    ocorrencias_atendidas: IA_ENUM_SN, se: IA_ENUM_SE, ajuda_humanitaria: IA_ENUM_SN,
    se_decreto: iaS_('string'), se_data: iaS_('string'), se_prazo: iaS_('integer'), se_sei: iaS_('string'), se_s2id: iaS_('string'),
    sisgeo_evento: iaS_('string'), sisgeo_ocorrencia: iaS_('string'), danos_materiais: iaS_('string'),
    fonte: iaS_('string'), vtr: iaS_('string'), equipe: iaS_('string')
  };
  IA_CAMPOS_NUM.forEach(function (k) { mud[k] = iaS_('integer'); });
  var p = {
    fatos: { type: 'array', items: IA_FATO },
    mudou: { type: 'object', additionalProperties: false, required: Object.keys(mud), properties: mud },
    novas_ocorrencias: { type: 'array', items: IA_OCORRENCIA },
    coordenadas: IA_COORD,
    situacao_atual: iaS_('string'),
    encerrada: { type: 'boolean' },
    faltando: { type: 'array', items: { type: 'string' } }
  };
  return { nome: 'atualizacao_saida', schema: { type: 'object', additionalProperties: false, required: Object.keys(p), properties: p } };
})();

/* ========================= dados dos órgãos ========================= */
// Mesmos campos dos prompts do app (CEMADEN-RJ, rios, CESTAD, SISGEO, CGREE). O app transforma o JSON
// no mesmo bloco #DADOS que esses prompts produzem e abre a conferência dos órgãos de sempre.

var IA_TIPOS_PERFIL = {
  cemaden: ['rio', 'meteorologia'],
  cestad: ['resposta', 'sisgeo'],
  cgree: ['energia'],
  redec: ['sisgeo']
};
function iaTiposDoPerfil_(perfil) {
  var p = iaNorm_(perfil);
  if (/admin|fesedec|fe-sedec|ni2ad|ni²ad|teste/.test(p)) return ['rio', 'meteorologia', 'resposta', 'sisgeo', 'energia'];
  for (var k in IA_TIPOS_PERFIL) if (p.indexOf(k) >= 0) return IA_TIPOS_PERFIL[k];
  return [];
}

function iaItem_(tipo, props) {
  var p = { tipo: { type: 'string', enum: [tipo] }, municipio: iaS_('string'), data: iaS_('string'), hora: iaS_('string') };
  for (var k in props) p[k] = props[k];
  p.observacao = iaS_('string');
  return { type: 'object', additionalProperties: false, required: Object.keys(p), properties: p };
}
var IA_ITENS_ORGAO = {
  rio: iaItem_('rio', { rio: iaS_('string'), estacao: iaS_('string'), codigo_estacao: iaS_('string'), fonte: iaS_('string'),
    nivel_m: iaS_('number'), cota_atencao_m: iaS_('number'), cota_alerta_m: iaS_('number'), cota_alerta_maximo_m: iaS_('number'),
    cota_transbordamento_m: iaS_('number'), cota_inundacao_severa_m: iaS_('number') }),
  meteorologia: iaItem_('meteorologia', { estacao: iaS_('string'), chuva_1h_mm: iaS_('number'), chuva_24h_mm: iaS_('number'),
    rajada_kmh: iaS_('number'), temperatura_max_c: iaS_('number'), umidade_min_pct: iaS_('number') }),
  resposta: iaItem_('resposta', {
    categoria: { type: 'string' },
    situacao: { type: 'string' },
    descricao: { type: 'string' }, quantidade: iaS_('string') }),
  sisgeo: iaItem_('sisgeo', { evento: iaS_('string'), ocorrencia: iaS_('string'),
    classe: { type: 'string' },
    subtipo: iaS_('string'), endereco: iaS_('string'), lat: iaS_('number'), lon: iaS_('number'), situacao: iaS_('string'), vitimas: iaS_('integer') }),
  energia: iaItem_('energia', { regiao: iaS_('string'), distribuidora: iaS_('string'), ucs_sem_energia: iaS_('integer'), percentual_ucs: iaS_('number'), previsao: iaS_('string') })
};
function iaSchemaOrgao_(tipos) {
  var itens = tipos.map(function (t) { return IA_ITENS_ORGAO[t]; });
  return { nome: 'dados_orgao', schema: { type: 'object', additionalProperties: false, required: ['itens', 'faltando'], properties: {
    itens: { type: 'array', items: itens.length === 1 ? itens[0] : { anyOf: itens } },
    faltando: { type: 'array', items: { type: 'string' } } } } };
}

var IA_DESC_TIPO = {
  rio: 'rio = nível de um rio numa estação (INEA, SGB/SACE ou ANA). Níveis e cotas em METROS: se a fonte estiver em centímetros, divida por 100 (310 cm = 3.10). Data e hora são as da leitura na fonte. Cotas do INEA: atenção, alerta, alerta máximo e transbordamento. Do SGB: atenção, alerta, inundação (vai em cota_transbordamento_m) e inundação severa.',
  meteorologia: 'meteorologia = chuva na última hora e acumulada em 24 h (mm), rajada máxima de vento (km/h), temperatura máxima (°C) e umidade relativa mínima (%), por estação ou município.',
  resposta: 'resposta = deslocamento de equipe, ajuda humanitária, recurso financeiro, material ou equipamento enviado a um município. categoria: Ajuda humanitária, Deslocamento de equipe, Recurso financeiro, Material ou equipamento ou Outro. situacao: Solicitado, Autorizado, Em deslocamento, Entregue (ajuda, material ou recurso que chegou), Concluído (deslocamento de equipe que chegou ou terminou) ou Cancelado (se o texto não disser, Solicitado). descricao = o que foi (ex.: "Kits de ajuda humanitária"); quantidade = com unidade (ex.: "200 kits").',
  sisgeo: 'sisgeo = ocorrência do SISGEO (número da ocorrência como C20260012345, número do evento, classe, endereço). classe: Alagamento, Inundação, Deslizamento, Ameaça de deslizamento, Desabamento, Ameaça de desabamento, Queda de árvore, Risco de queda de árvore ou Outro. Coordenadas só se estiverem no texto.',
  energia: 'energia = unidades consumidoras (UCs) sem energia por distribuidora (Light, Enel RJ…) e município, com % das UCs do município e previsão de restabelecimento. "Clientes afetados" ou "clientes sem energia" = UCs sem energia; "314 mil" = 314000. Total da distribuidora no estado (ex.: "Light 314 mil clientes afetados") = um item com municipio null. Município citado com número (ex.: "São Gonçalo 195 mil") = um item desse município, com a distribuidora do contexto. Região citada com número (Baixada Fluminense, Região Serrana, Zona Oeste, Região dos Lagos…) = um item com municipio null e regiao = nome da região, com a distribuidora do contexto. regiao só para energia; nos outros itens, null. Nível operacional da CGREE e locais sensíveis sem energia (hospital, presídio, clínica, escola) também vão na observacao do item do estado. Exemplo: "Light 314 mil clientes afetados / área mais afetada - Baixada Fluminense 117 mil / Enel 365 mil / área mais afetada - São Gonçalo 195 mil" = 4 itens: {municipio null, regiao null, Light, 314000}, {municipio null, regiao "Baixada Fluminense", Light, 117000}, {municipio null, regiao null, Enel RJ, 365000}, {São Gonçalo, Enel RJ, 195000}. O total da distribuidora nunca vai para o município.'
};
function iaPromptOrgao_(tipos, perfil, ctx) {
  var hoje = ctx.hoje || Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy');
  var agora = ctx.agora || Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'HH:mm');
  return [
    'Você estrutura informações para o Painel Situacional da Defesa Civil do Estado do Rio de Janeiro (SEDEC-RJ)' + (perfil ? ', enviadas por ' + perfil : '') + '.',
    'Hoje é ' + hoje + ', agora são ' + agora + '.',
    'Tipos que este código lança:',
    tipos.map(function (t) { return '- ' + IA_DESC_TIPO[t]; }).join('\n'),
    'Regras:',
    '- Não invente nada. O que o texto não diz fica null. Não estime números.',
    '- Um item por estação, por município, por resposta ou por ocorrência. Dois rios no mesmo município = dois itens.',
    '- Ignore o que não for de um desses tipos.',
    '- municipio = nome oficial do município do Estado do RJ (corrija erros de ditado). Se for o estado todo, null.',
    '- Horas HH:MM (24 h), datas dd/mm/aaaa. Se a hora não estiver no texto, null.',
    '- Números com ponto decimal, sem unidade. Coordenadas em graus decimais (no RJ são negativas).',
    '- observacao = detalhe útil que não coube nos campos (bairros, causa, situação), frase curta.',
    '- Em "faltando", liste em até 5 itens curtos o que ficou sem informação importante.'
  ].join('\n');
}

/* ============================ registro de uso ============================ */

var IA_ABA_USO = 'USO_IA';
var IA_CAB_USO = ['quando', 'operador', 'redec', 'modo', 'modelo', 'resultado', 'ms_ia', 'tokens_entrada', 'tokens_saida', 'tokens_total',
                  'tentativa', 'req_restantes_dia', 'tokens_restantes_min', 'teste', 'detalhe'];

function iaLog_(b, ac, modo, modelo, resultado, r, u, detalhe, tentativa) {
  try {
    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(IA_ABA_USO);
    if (!sh) { sh = ss.insertSheet(IA_ABA_USO); sh.appendRow(IA_CAB_USO); sh.setFrozenRows(1); }
    u = u || {};
    sh.appendRow([new Date(), String(b.operador || '').slice(0, 80), ac.redec || '', modo, modelo, resultado, r.ms || '',
                  u.prompt_tokens || '', u.completion_tokens || '', u.total_tokens || '', tentativa || '',
                  r.cab['x-ratelimit-remaining-requests'] || '', r.cab['x-ratelimit-remaining-tokens'] || '',
                  b.teste ? 'sim' : '', String(detalhe || '').slice(0, 900)]);
  } catch (err) { /* o registro nunca derruba a resposta */ }
}

// Resumo do dia para o teste de estresse e para a apresentação.
function iaStatus_(b) {
  var ac = iaAcesso_(b.token);
  if (!ac) return { ok: false, codigo: 'acesso', erro: 'Código de acesso inválido.' };
  var sh = SpreadsheetApp.getActive().getSheetByName(IA_ABA_USO);
  var hoje = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd');
  var r = { ok: true, modelos: iaModelos_(), hoje: { chamadas: 0, ok: 0, limite429: 0, erros: 0, tokens: 0 }, por_modelo: {} };
  if (!sh) return r;
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    var d = v[i][0] instanceof Date ? Utilities.formatDate(v[i][0], 'America/Sao_Paulo', 'yyyy-MM-dd') : '';
    if (d !== hoje) continue;
    var m = v[i][4], res = String(v[i][5]);
    var pm = r.por_modelo[m] = r.por_modelo[m] || { ok: 0, limite429: 0, erros: 0, tokens: 0 };
    r.hoje.chamadas++;
    if (res === 'ok') { r.hoje.ok++; pm.ok++; r.hoje.tokens += +v[i][9] || 0; pm.tokens += +v[i][9] || 0; }
    else if (res === '429') { r.hoje.limite429++; pm.limite429++; }
    else { r.hoje.erros++; pm.erros++; }
  }
  return r;
}

/* ============================ testes manuais ============================ */
// Rode pelo editor (▶ Executar) depois de pôr a GROQ_API_KEY. O resultado aparece no "Registro de execução".

function testarIA() {
  var chave = PropertiesService.getScriptProperties().getProperty('GROQ_API_KEY');
  if (!chave) throw new Error('Ponha a GROQ_API_KEY em Configurações do projeto ▸ Propriedades do script.');
  var texto = 'Saímos 13h20 da base da redec 5 na vtr ABT-12 com cap bm Leonardo e sgt bm Souza para barra mansa, ' +
              'bairro Vila Nova. 14h05 chegamos, deslizamento na rua A (-22.54321, -44.17123), 3 casas interditadas, 12 desalojados. ' +
              'Coordenador municipal informou que vai decretar SE.';
  var msgs = [{ role: 'system', content: iaPrompt_('novo', { redec: 5, redec_nome: 'Sul I' }) }, { role: 'user', content: texto }];
  iaModelos_().forEach(function (m) {
    var r = iaChamar_(chave, m, msgs, IA_SCHEMA_NOVO, true);
    if (r.status === 400 && /reasoning|unsupported|not supported|unknown/i.test(r.texto)) r = iaChamar_(chave, m, msgs, IA_SCHEMA_NOVO, false);
    var info = r.status === 200 ? JSON.parse(r.texto) : null;
    if (info) info.choices[0].message.content = JSON.stringify(iaCoordRJ_(JSON.parse(info.choices[0].message.content)), null, 1);
    Logger.log('%s → HTTP %s em %s ms | tokens: %s | req restantes hoje: %s | tokens restantes no minuto: %s',
      m, r.status, r.ms, info ? info.usage.total_tokens : '-', r.cab['x-ratelimit-remaining-requests'], r.cab['x-ratelimit-remaining-tokens']);
    Logger.log(info ? info.choices[0].message.content : String(r.texto).slice(0, 600));
  });
}

// Testa os dados de órgão (CEMADEN-RJ e CESTAD) só com o modelo principal.
function testarIAOrgaos() {
  var chave = PropertiesService.getScriptProperties().getProperty('GROQ_API_KEY');
  if (!chave) throw new Error('Ponha a GROQ_API_KEY em Configurações do projeto ▸ Propriedades do script.');
  var casos = [
    ['CEMADEN-RJ', 'Rio Paraíba do Sul em Barra Mansa, estação Barra Mansa (INEA) às 14:15: 412 cm, cota de alerta 380 cm, transbordamento 450 cm. ' +
      'Rio Bananal em Barra Mansa 1,85 m. Chuva em Resende 32 mm na última hora, 96 mm em 24h. Rajada de 61 km/h em Itatiaia.'],
    ['CESTAD', 'Autorizados 200 kits de ajuda humanitária e 150 colchões para Petrópolis, saem 15h. Equipe do GSE em deslocamento para Teresópolis. ' +
      'Ocorrência SISGEO C20260012345, deslizamento na Rua Teresa 1200, Petrópolis, sem vítimas.']
  ];
  var m = iaModelos_()[0];
  casos.forEach(function (c) {
    var tipos = iaTiposDoPerfil_(c[0]);
    var msgs = [{ role: 'system', content: iaPromptOrgao_(tipos, c[0], {}) }, { role: 'user', content: c[1] }];
    var r = iaChamar_(chave, m, msgs, iaSchemaOrgao_(tipos), true);
    if (r.status === 400 && /reasoning|unsupported|not supported|unknown/i.test(r.texto)) r = iaChamar_(chave, m, msgs, iaSchemaOrgao_(tipos), false);
    var info = r.status === 200 ? JSON.parse(r.texto) : null;
    Logger.log('%s (%s) → HTTP %s em %s ms | tokens: %s', c[0], m, r.status, r.ms, info ? info.usage.total_tokens : '-');
    Logger.log(info ? JSON.stringify(iaCoordRJ_(JSON.parse(info.choices[0].message.content)), null, 1) : String(r.texto).slice(0, 800));
  });
}

// Mostra os limites que o Groq informa para esta chave (nos cabeçalhos de uma chamada mínima).
function verLimitesGroq() {
  var chave = PropertiesService.getScriptProperties().getProperty('GROQ_API_KEY');
  iaModelos_().forEach(function (m) {
    var resp = UrlFetchApp.fetch(IA_URL, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + chave },
      payload: JSON.stringify({ model: m, messages: [{ role: 'user', content: 'ok' }], max_completion_tokens: 1 }) });
    var h = resp.getAllHeaders(), g = function (k) { return h[k] || h[k.toLowerCase()] || '-'; };
    Logger.log('%s → HTTP %s | req/dia: %s (restam %s) | tokens/min: %s (restam %s)', m, resp.getResponseCode(),
      g('x-ratelimit-limit-requests'), g('x-ratelimit-remaining-requests'), g('x-ratelimit-limit-tokens'), g('x-ratelimit-remaining-tokens'));
  });
}
