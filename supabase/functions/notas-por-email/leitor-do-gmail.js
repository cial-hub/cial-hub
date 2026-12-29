// Leitor das notas do e-mail. Fica no Google Apps Script da própria conta que recebe as notas
// (script.google.com), então ninguém precisa passar a senha do e-mail.
// Colar, trocar a CHAVE pela que está no cofre do banco (serie_email_chave) e executar "instalar" uma vez.
const ENDERECO = 'https://quxgnxmorhbmauhrlkjc.supabase.co/functions/v1/notas-por-email';
const CHAVE = 'COLE_A_CHAVE_AQUI';

const DIA = 24 * 60 * 60 * 1000;
const POR_ENVIO = 20;

function instalar() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('lerNotas').timeBased().everyMinutes(10).create();
  lerNotas();
  console.log('Pronto! As notas deste e-mail já estão sendo lidas.');
}

// Só lê: não apaga, não responde e não muda nenhum e-mail
function lerNotas() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(1000)) return;
  try {
    const inicio = Date.now();
    const memoria = PropertiesService.getScriptProperties();
    const vistos = memoria.getProperties();
    // Volta 2 dias além da última leitura completa, para não perder e-mail atrasado; na primeira vez, 30
    const desde = vistos.ultima ? Number(vistos.ultima) - 2 * DIA : inicio - 30 * DIA;
    const busca = `has:attachment in:anywhere -in:trash -in:sent after:${Math.floor(desde / 1000)}`;

    const novas = [];
    for (let pagina = 0; ; pagina += 100) {
      const conversas = GmailApp.search(busca, pagina, 100);
      GmailApp.getMessagesForThreads(conversas).forEach((mensagens) =>
        mensagens.forEach((m) => {
          if (m.getDate().getTime() >= desde && !vistos['m_' + m.getId()]) novas.push(m);
        })
      );
      if (conversas.length < 100) break;
    }

    if (!novas.length) enviar([], []); // avisa que o leitor está funcionando
    for (let n = 0; n < novas.length; n += POR_ENVIO) {
      // O Google encerra em 6 minutos; o resto fica para a próxima vez
      if (Date.now() - inicio > 4 * 60 * 1000) return;
      const parte = novas.slice(n, n + POR_ENVIO);
      const xmls = [];
      const semXml = [];
      parte.forEach((m) => separar(m, xmls, semXml));
      enviar(xmls, semXml);
      const lidas = {};
      parte.forEach((m) => (lidas['m_' + m.getId()] = String(m.getDate().getTime())));
      memoria.setProperties(lidas);
    }

    memoria.setProperty('ultima', String(inicio));
    Object.keys(vistos).forEach((k) => {
      if (k.startsWith('m_') && Number(vistos[k]) < inicio - 5 * DIA && Number(vistos[k]) < desde) memoria.deleteProperty(k);
    });
  } finally {
    trava.releaseLock();
  }
}

function separar(mensagem, xmls, semXml) {
  const pdfs = [];
  let achou = false;
  const guardar = (arquivo) => {
    const nome = arquivo.getName() || '';
    if (/\.xml$/i.test(nome) || /xml/i.test(arquivo.getContentType() || '')) {
      achou = true;
      xmls.push({ nome, texto: arquivo.getDataAsString('UTF-8') });
    } else if (/\.pdf$/i.test(nome)) pdfs.push(nome);
  };
  mensagem.getAttachments({ includeInlineImages: false }).forEach((anexo) => {
    if (!/\.zip$/i.test(anexo.getName())) return guardar(anexo);
    try {
      Utilities.unzip(anexo.copyBlob().setContentType('application/zip')).forEach(guardar);
    } catch (e) {
      semXml.push(anexo.getName());
    }
  });
  // PDF de boleto ou propaganda não interessa; o de nota sem o XML, sim
  if (!achou) pdfs.filter((nome) => /nf|nota|danfe|\d{44}/i.test(nome)).forEach((nome) => semXml.push(nome));
}

function enviar(xmls, semXml) {
  const resposta = UrlFetchApp.fetch(ENDERECO, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-chave': CHAVE },
    payload: JSON.stringify({ xmls, semXml }),
    muteHttpExceptions: true,
  });
  if (resposta.getResponseCode() !== 200) {
    throw new Error('O sistema da CIAL não recebeu as notas (' + resposta.getResponseCode() + '). Tento de novo em 10 minutos.');
  }
}
