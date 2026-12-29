var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/react/cjs/react.production.min.js
var require_react_production_min = __commonJS({
  "node_modules/react/cjs/react.production.min.js"(exports) {
    "use strict";
    var l = /* @__PURE__ */ Symbol.for("react.element");
    var n = /* @__PURE__ */ Symbol.for("react.portal");
    var p = /* @__PURE__ */ Symbol.for("react.fragment");
    var q = /* @__PURE__ */ Symbol.for("react.strict_mode");
    var r = /* @__PURE__ */ Symbol.for("react.profiler");
    var t = /* @__PURE__ */ Symbol.for("react.provider");
    var u = /* @__PURE__ */ Symbol.for("react.context");
    var v = /* @__PURE__ */ Symbol.for("react.forward_ref");
    var w = /* @__PURE__ */ Symbol.for("react.suspense");
    var x = /* @__PURE__ */ Symbol.for("react.memo");
    var y = /* @__PURE__ */ Symbol.for("react.lazy");
    var z = Symbol.iterator;
    function A(a) {
      if (null === a || "object" !== typeof a) return null;
      a = z && a[z] || a["@@iterator"];
      return "function" === typeof a ? a : null;
    }
    var B = { isMounted: function() {
      return false;
    }, enqueueForceUpdate: function() {
    }, enqueueReplaceState: function() {
    }, enqueueSetState: function() {
    } };
    var C = Object.assign;
    var D = {};
    function E(a, b, e) {
      this.props = a;
      this.context = b;
      this.refs = D;
      this.updater = e || B;
    }
    E.prototype.isReactComponent = {};
    E.prototype.setState = function(a, b) {
      if ("object" !== typeof a && "function" !== typeof a && null != a) throw Error("setState(...): takes an object of state variables to update or a function which returns an object of state variables.");
      this.updater.enqueueSetState(this, a, b, "setState");
    };
    E.prototype.forceUpdate = function(a) {
      this.updater.enqueueForceUpdate(this, a, "forceUpdate");
    };
    function F() {
    }
    F.prototype = E.prototype;
    function G(a, b, e) {
      this.props = a;
      this.context = b;
      this.refs = D;
      this.updater = e || B;
    }
    var H = G.prototype = new F();
    H.constructor = G;
    C(H, E.prototype);
    H.isPureReactComponent = true;
    var I = Array.isArray;
    var J = Object.prototype.hasOwnProperty;
    var K = { current: null };
    var L = { key: true, ref: true, __self: true, __source: true };
    function M(a, b, e) {
      var d, c = {}, k = null, h = null;
      if (null != b) for (d in void 0 !== b.ref && (h = b.ref), void 0 !== b.key && (k = "" + b.key), b) J.call(b, d) && !L.hasOwnProperty(d) && (c[d] = b[d]);
      var g = arguments.length - 2;
      if (1 === g) c.children = e;
      else if (1 < g) {
        for (var f = Array(g), m = 0; m < g; m++) f[m] = arguments[m + 2];
        c.children = f;
      }
      if (a && a.defaultProps) for (d in g = a.defaultProps, g) void 0 === c[d] && (c[d] = g[d]);
      return { $$typeof: l, type: a, key: k, ref: h, props: c, _owner: K.current };
    }
    function N(a, b) {
      return { $$typeof: l, type: a.type, key: b, ref: a.ref, props: a.props, _owner: a._owner };
    }
    function O(a) {
      return "object" === typeof a && null !== a && a.$$typeof === l;
    }
    function escape(a) {
      var b = { "=": "=0", ":": "=2" };
      return "$" + a.replace(/[=:]/g, function(a2) {
        return b[a2];
      });
    }
    var P = /\/+/g;
    function Q(a, b) {
      return "object" === typeof a && null !== a && null != a.key ? escape("" + a.key) : b.toString(36);
    }
    function R(a, b, e, d, c) {
      var k = typeof a;
      if ("undefined" === k || "boolean" === k) a = null;
      var h = false;
      if (null === a) h = true;
      else switch (k) {
        case "string":
        case "number":
          h = true;
          break;
        case "object":
          switch (a.$$typeof) {
            case l:
            case n:
              h = true;
          }
      }
      if (h) return h = a, c = c(h), a = "" === d ? "." + Q(h, 0) : d, I(c) ? (e = "", null != a && (e = a.replace(P, "$&/") + "/"), R(c, b, e, "", function(a2) {
        return a2;
      })) : null != c && (O(c) && (c = N(c, e + (!c.key || h && h.key === c.key ? "" : ("" + c.key).replace(P, "$&/") + "/") + a)), b.push(c)), 1;
      h = 0;
      d = "" === d ? "." : d + ":";
      if (I(a)) for (var g = 0; g < a.length; g++) {
        k = a[g];
        var f = d + Q(k, g);
        h += R(k, b, e, f, c);
      }
      else if (f = A(a), "function" === typeof f) for (a = f.call(a), g = 0; !(k = a.next()).done; ) k = k.value, f = d + Q(k, g++), h += R(k, b, e, f, c);
      else if ("object" === k) throw b = String(a), Error("Objects are not valid as a React child (found: " + ("[object Object]" === b ? "object with keys {" + Object.keys(a).join(", ") + "}" : b) + "). If you meant to render a collection of children, use an array instead.");
      return h;
    }
    function S(a, b, e) {
      if (null == a) return a;
      var d = [], c = 0;
      R(a, d, "", "", function(a2) {
        return b.call(e, a2, c++);
      });
      return d;
    }
    function T(a) {
      if (-1 === a._status) {
        var b = a._result;
        b = b();
        b.then(function(b2) {
          if (0 === a._status || -1 === a._status) a._status = 1, a._result = b2;
        }, function(b2) {
          if (0 === a._status || -1 === a._status) a._status = 2, a._result = b2;
        });
        -1 === a._status && (a._status = 0, a._result = b);
      }
      if (1 === a._status) return a._result.default;
      throw a._result;
    }
    var U = { current: null };
    var V = { transition: null };
    var W = { ReactCurrentDispatcher: U, ReactCurrentBatchConfig: V, ReactCurrentOwner: K };
    function X() {
      throw Error("act(...) is not supported in production builds of React.");
    }
    exports.Children = { map: S, forEach: function(a, b, e) {
      S(a, function() {
        b.apply(this, arguments);
      }, e);
    }, count: function(a) {
      var b = 0;
      S(a, function() {
        b++;
      });
      return b;
    }, toArray: function(a) {
      return S(a, function(a2) {
        return a2;
      }) || [];
    }, only: function(a) {
      if (!O(a)) throw Error("React.Children.only expected to receive a single React element child.");
      return a;
    } };
    exports.Component = E;
    exports.Fragment = p;
    exports.Profiler = r;
    exports.PureComponent = G;
    exports.StrictMode = q;
    exports.Suspense = w;
    exports.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED = W;
    exports.act = X;
    exports.cloneElement = function(a, b, e) {
      if (null === a || void 0 === a) throw Error("React.cloneElement(...): The argument must be a React element, but you passed " + a + ".");
      var d = C({}, a.props), c = a.key, k = a.ref, h = a._owner;
      if (null != b) {
        void 0 !== b.ref && (k = b.ref, h = K.current);
        void 0 !== b.key && (c = "" + b.key);
        if (a.type && a.type.defaultProps) var g = a.type.defaultProps;
        for (f in b) J.call(b, f) && !L.hasOwnProperty(f) && (d[f] = void 0 === b[f] && void 0 !== g ? g[f] : b[f]);
      }
      var f = arguments.length - 2;
      if (1 === f) d.children = e;
      else if (1 < f) {
        g = Array(f);
        for (var m = 0; m < f; m++) g[m] = arguments[m + 2];
        d.children = g;
      }
      return { $$typeof: l, type: a.type, key: c, ref: k, props: d, _owner: h };
    };
    exports.createContext = function(a) {
      a = { $$typeof: u, _currentValue: a, _currentValue2: a, _threadCount: 0, Provider: null, Consumer: null, _defaultValue: null, _globalName: null };
      a.Provider = { $$typeof: t, _context: a };
      return a.Consumer = a;
    };
    exports.createElement = M;
    exports.createFactory = function(a) {
      var b = M.bind(null, a);
      b.type = a;
      return b;
    };
    exports.createRef = function() {
      return { current: null };
    };
    exports.forwardRef = function(a) {
      return { $$typeof: v, render: a };
    };
    exports.isValidElement = O;
    exports.lazy = function(a) {
      return { $$typeof: y, _payload: { _status: -1, _result: a }, _init: T };
    };
    exports.memo = function(a, b) {
      return { $$typeof: x, type: a, compare: void 0 === b ? null : b };
    };
    exports.startTransition = function(a) {
      var b = V.transition;
      V.transition = {};
      try {
        a();
      } finally {
        V.transition = b;
      }
    };
    exports.unstable_act = X;
    exports.useCallback = function(a, b) {
      return U.current.useCallback(a, b);
    };
    exports.useContext = function(a) {
      return U.current.useContext(a);
    };
    exports.useDebugValue = function() {
    };
    exports.useDeferredValue = function(a) {
      return U.current.useDeferredValue(a);
    };
    exports.useEffect = function(a, b) {
      return U.current.useEffect(a, b);
    };
    exports.useId = function() {
      return U.current.useId();
    };
    exports.useImperativeHandle = function(a, b, e) {
      return U.current.useImperativeHandle(a, b, e);
    };
    exports.useInsertionEffect = function(a, b) {
      return U.current.useInsertionEffect(a, b);
    };
    exports.useLayoutEffect = function(a, b) {
      return U.current.useLayoutEffect(a, b);
    };
    exports.useMemo = function(a, b) {
      return U.current.useMemo(a, b);
    };
    exports.useReducer = function(a, b, e) {
      return U.current.useReducer(a, b, e);
    };
    exports.useRef = function(a) {
      return U.current.useRef(a);
    };
    exports.useState = function(a) {
      return U.current.useState(a);
    };
    exports.useSyncExternalStore = function(a, b, e) {
      return U.current.useSyncExternalStore(a, b, e);
    };
    exports.useTransition = function() {
      return U.current.useTransition();
    };
    exports.version = "18.3.1";
  }
});

// node_modules/react/index.js
var require_react = __commonJS({
  "node_modules/react/index.js"(exports, module) {
    "use strict";
    if (true) {
      module.exports = require_react_production_min();
    } else {
      module.exports = null;
    }
  }
});

// supabase/functions/notas-por-email/index.ts
import { createClient } from "npm:@supabase/supabase-js@2";
import { DOMParser as DOMParser2 } from "npm:@xmldom/xmldom@0.8.15";

// lib/lojas.ts
var import_react = __toESM(require_react());
var LojaContext = (0, import_react.createContext)(null);
var LOJA_DO_CNPJ = {
  "00591651000101": "Taguatinga",
  "00591651000446": "Planaltina",
  "00591651000365": "N\xFAcleo Bandeirante",
  "55442442000180": "Distribuidora"
};
var lojaDoCnpj = (cnpj) => LOJA_DO_CNPJ[cnpj] ?? null;
function empresaDaNota(nota) {
  const de = lojaDoCnpj(nota.emitente);
  const para = lojaDoCnpj(nota.destinatario);
  const empresa = de ?? para;
  if (!empresa) return null;
  if (de && para && de !== para) {
    return nota.deEntrada ? { operacao: "Transfer\xEAncia", empresa: para, destino: de } : { operacao: "Transfer\xEAncia", empresa: de, destino: para };
  }
  const entra = de ? nota.deEntrada : true;
  return { operacao: entra ? "Entrada" : "Sa\xEDda", empresa, destino: "" };
}

// lib/nfe.ts
var semRepetir = (series) => Array.from(new Set(series));
var seriesDoItem = (detalhe) => Array.from(detalhe.matchAll(/(?<![\w.,/-])\d{9}(?![\w/-]|[.,]\d)/g)).map((a) => a[0]);
function seriesDoComplemento(complemento) {
  const listas = Array.from(complemento.matchAll(
    /(?:s[ée]ries?|chassis?|lotes?|\bs\/n|\bn\/s)(?:\s+n[ºo°.]*)?[\s:.=#-]*(\d{9}(?:(?:\s*[,;/|]\s*|\s+e\s+|\s+)\d{9})*)(?!\d)/gi
  ));
  const fim = (n) => (listas[n].index ?? 0) + listas[n][0].length;
  return listas.flatMap((l, n) => {
    const antes = complemento.slice(n ? fim(n - 1) : 0, l.index);
    const depois = complemento.slice(fim(n), listas[n + 1]?.index);
    return semRepetir(l[1].match(/\d{9}/g) ?? []).map((serie) => ({ serie, antes, depois }));
  });
}
function lerNumeradas(complemento) {
  const grupos = complemento.matchAll(/\*\s*([^*]{2,40}?)\s*\*\s*(\d{9}(?:\s+\d{9})*)(?!\d)/g);
  return Array.from(grupos).flatMap(
    ([, modelo, series]) => series.split(/\s+/).map((serie) => ({ serie, modelo: modelo.replace(/\s+/g, " ") }))
  );
}
function lerNota(xml) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return null;
  const inf = doc.getElementsByTagName("infNFe")[0];
  if (!inf) return null;
  const texto = (pai, nome) => pai.getElementsByTagName(nome)[0]?.textContent?.trim() ?? "";
  const cnpj = (nome) => {
    const parte = inf.getElementsByTagName(nome)[0];
    return parte ? texto(parte, "CNPJ") : "";
  };
  const complemento = texto(inf, "infCpl");
  const protocolo = doc.getElementsByTagName("infProt")[0];
  const retorno = protocolo ? texto(protocolo, "cStat") : "";
  const semValor = texto(inf, "tpAmb") === "2" ? "Nota de teste, sem valor fiscal" : retorno && !["100", "150"].includes(retorno) ? "Nota cancelada ou n\xE3o autorizada pela Sefaz" : "";
  const itens = Array.from(inf.getElementsByTagName("det")).map((d) => {
    const descricao = texto(d, "xProd");
    const detalhe = [
      texto(d, "infAdProd"),
      ...Array.from(d.getElementsByTagName("nLote")).map((n) => n.textContent ?? "")
    ].join(" ");
    return {
      numero: d.getAttribute("nItem") ?? "",
      descricao,
      texto: `${descricao} ${detalhe}`,
      series: semRepetir(seriesDoItem(detalhe))
    };
  });
  const numeradas = lerNumeradas(complemento);
  const repetidas = [itens.flatMap((i) => i.series), numeradas.map((m) => m.serie)].flatMap(
    (lista) => lista.filter((serie, n) => lista.indexOf(serie) !== n)
  );
  return {
    emitente: cnpj("emit"),
    destinatario: cnpj("dest"),
    deEntrada: texto(inf, "tpNF") === "0",
    natureza: texto(inf, "natOp"),
    semValor,
    vendedor: (complemento.match(/\bvendedor(?:\(?a\)?)?\s*:\s*(.*?)\s*(?:\s-\s|[;|\r\n]|$)/i)?.[1] ?? "").slice(0, 80),
    numeradas,
    numero: texto(inf, "nNF"),
    chave: (inf.getAttribute("Id") ?? "").replace(/\D/g, ""),
    data: (texto(inf, "dhEmi") || texto(inf, "dEmi")).slice(0, 10),
    emissao: texto(inf, "dhEmi") || texto(inf, "dEmi"),
    itens,
    avulsas: seriesDoComplemento(complemento),
    repetidas: semRepetir(repetidas),
    complemento
  };
}
function acharModelo(texto, modelos) {
  return [...modelos].sort((a, b) => b.length - a.length).find((modelo) => {
    const partes = modelo.toUpperCase().match(/[A-Z]+|[\d.]+/g) ?? [];
    const padrao = partes.map((p) => p.replace(/\./g, "\\.")).join("[\\s-]*");
    return new RegExp(`(^|[^A-Z0-9])${padrao}(?![A-Z0-9])`).test(texto.toUpperCase());
  });
}
function modeloStihl(texto) {
  const achado = texto.toUpperCase().match(
    /(?:^|[^A-Z0-9])(MSA|MSE|MS|FSA|FSE|FS|FR|KMA|KM|KA|HTA|HT|HSA|HSE|HS|HLA|HL|BGA|BGE|BG|BRA|BR|BT|SR|SGA|SG|RMA|RM|REA|RE|TS|SHE|SHA|SH|ASA|GTA)[\s-]*(\d{2,3})(?:\s*(C|D|R|L|T))?(?![A-Z0-9])/
  );
  if (achado) return [achado[1], achado[2], achado[3]].filter(Boolean).join(" ");
  const bateria = texto.toUpperCase().match(/\b(?:BATERIA|CARREGADOR).*?\b(AP|AK|AS|AL|AR)[\s-]*(\d{1,4})(?:\s*(S|L))?(?![A-Z0-9])/);
  return bateria ? [bateria[1], bateria[2], bateria[3]].filter(Boolean).join(" ") : void 0;
}
var modeloDoItem = (texto, modelos) => acharModelo(texto, modelos) ?? modeloStihl(texto);
function maquinasDaNota(nota, modelos) {
  const itens = nota.itens.flatMap((i) => {
    const modelo = modeloDoItem(i.descricao, modelos);
    return modelo ? [{ modelo, series: i.series }] : [];
  });
  const semSerie = semRepetir(itens.filter((i) => !i.series.length).map((i) => i.modelo));
  const todas = /* @__PURE__ */ new Map();
  const juntar = (serie, modelo) => {
    if (!todas.get(serie)?.modelo) todas.set(serie, { serie, modelo });
  };
  nota.numeradas.forEach((m) => juntar(m.serie, m.modelo));
  itens.forEach((i) => i.series.forEach((serie) => juntar(serie, i.modelo)));
  if (itens.length) {
    const daNota = semRepetir(itens.map((i) => i.modelo));
    const citado = (texto) => {
      const achados = daNota.filter((m) => acharModelo(texto, [m]));
      return achados.length === 1 ? achados[0] : "";
    };
    const todosAntes = nota.avulsas.every((a) => citado(a.antes));
    const todosDepois = nota.avulsas.every((a) => citado(a.depois));
    nota.avulsas.forEach(
      (a) => juntar(
        a.serie,
        todosAntes !== todosDepois ? citado(todosAntes ? a.antes : a.depois) : semSerie.length === 1 ? semSerie[0] : ""
      )
    );
  }
  itens.forEach(
    (i) => i.series.forEach((serie) => {
      if (itens.some((o) => o.modelo !== i.modelo && o.series.includes(serie))) {
        todas.set(serie, { serie, modelo: "" });
      }
    })
  );
  return Array.from(todas.values());
}

// lib/notasEmLote.ts
var MB = 1024 * 1024;
var MAIOR_XML = 5 * MB;
var MAIOR_TOTAL = 300 * MB;
function chaveCancelada(xml) {
  if (!/<(\w+:)?(infEvento|infCanc|infInut)\b/.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const texto = (nome) => doc.getElementsByTagNameNS("*", nome)[0]?.textContent?.trim() ?? "";
  const cancela = ["110111", "110112"].includes(texto("tpEvento")) || /<(\w+:)?infCanc\b/.test(xml);
  if (!cancela) return "";
  const retornos = Array.from(doc.getElementsByTagNameNS("*", "cStat")).map((c) => c.textContent?.trim() ?? "");
  if (retornos.length && !retornos.some((c) => ["101", "135", "136", "151", "155"].includes(c))) return "";
  return texto("chNFe");
}
var costumaVoltar = (natureza) => /conserto|reparo|demonstra|empr[eé]stimo|comodato|exposi|feira|dep[oó]sito|armaz|loca[cç]/i.test(natureza);

// lib/notaPorEmail.ts
var MAQUINA = /^\s*(motosserra|ro[cç]adeira|soprador|pulverizador|lavadora|cortador de grama|perfurador|podador)\b/i;
function lerDoEmail(nome, xml, modelos) {
  const cancelada = chaveCancelada(xml);
  if (cancelada !== null) return cancelada.length === 44 ? [{ tipo: "cancelamento", chave: cancelada }] : [];
  const nota = lerNota(xml);
  if (!nota) return /<(\w+:)?infNFe\b/.test(xml) ? [{ tipo: "item", arquivo: nome, motivo: "XML COM DEFEITO" }] : [];
  if (nota.chave.length !== 44 || !/^\d+$/.test(nota.numero) || !/^\d{4}-\d{2}-\d{2}$/.test(nota.data)) {
    return [{ tipo: "item", arquivo: nome, motivo: "XML COM DEFEITO" }];
  }
  if (nota.semValor) return /teste/i.test(nota.semValor) ? [] : [{ tipo: "cancelamento", chave: nota.chave }];
  const daNota = empresaDaNota(nota);
  if (!daNota) return [];
  const base = {
    tipo: "item",
    chave: nota.chave,
    nf: nota.numero,
    data: nota.data,
    emissao: nota.emissao,
    operacao: daNota.operacao,
    empresa: daNota.empresa,
    ...daNota.destino && { destino: daNota.destino },
    natureza: nota.natureza,
    vendedor: nota.vendedor
  };
  const maquinas = maquinasDaNota(nota, modelos);
  if (!maquinas.length) {
    return nota.itens.some((i) => MAQUINA.test(i.descricao)) ? [{ ...base, motivo: "SEM S\xC9RIE NA NOTA" }] : [];
  }
  const motivo = !/<(\w+:)?infProt\b/.test(xml) ? "SEM AUTORIZA\xC7\xC3O DA SEFAZ" : daNota.operacao !== "Transfer\xEAncia" && costumaVoltar(nota.natureza) ? "COSTUMA VOLTAR" : void 0;
  return maquinas.map(({ serie, modelo }) => ({ ...base, serie, modelo, ...motivo && { motivo } }));
}

// supabase/functions/notas-por-email/index.ts
var Leitor = class {
  parseFromString(xml, tipo) {
    let defeito = false;
    const marcar = () => {
      defeito = true;
    };
    const doc = new DOMParser2({ errorHandler: { warning() {
    }, error: marcar, fatalError: marcar } }).parseFromString(xml, tipo);
    return defeito || !doc?.documentElement ? new DOMParser2().parseFromString("<parsererror/>", tipo) : doc;
  }
};
Object.assign(globalThis, { DOMParser: Leitor });
var MAIOR_ENVIO = 10 * 1024 * 1024;
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("n\xE3o permitido", { status: 405 });
  const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const segredo = req.headers.get("x-chave") ?? "";
  const receber = (itens) => db.rpc("serie_email_receber", { p_segredo: segredo, p_itens: itens });
  try {
    const entrada = await receber([]);
    if (entrada.error) throw entrada.error;
    if (entrada.data !== true) return new Response("n\xE3o autorizado", { status: 401 });
    const corpo = await req.text();
    if (corpo.length > MAIOR_ENVIO) return new Response("grande demais", { status: 413 });
    const { xmls = [], semXml = [] } = JSON.parse(corpo);
    const { data: lista, error } = await db.from("equipamentos").select("modelo").ilike("marca", "stihl%").eq("ativo", true).order("modelo");
    if (error) throw error;
    const modelos = lista.map((m) => m.modelo.trim());
    const itens = [
      ...xmls.flatMap(({ nome, texto }) => {
        try {
          return lerDoEmail(nome, texto, modelos);
        } catch {
          return [{ tipo: "item", arquivo: nome, motivo: "XML COM DEFEITO" }];
        }
      }),
      ...semXml.map((arquivo) => ({ tipo: "item", arquivo, motivo: "S\xD3 O PDF" }))
    ];
    if (itens.length) {
      const gravado = await receber(itens);
      if (gravado.error) throw gravado.error;
    }
    return Response.json({ lidos: xmls.length, itens: itens.length });
  } catch (e) {
    console.error(e);
    return Response.json({ erro: "falha ao receber" }, { status: 500 });
  }
});
/*! Bundled license information:

react/cjs/react.production.min.js:
  (**
   * @license React
   * react.production.min.js
   *
   * Copyright (c) Facebook, Inc. and its affiliates.
   *
   * This source code is licensed under the MIT license found in the
   * LICENSE file in the root directory of this source tree.
   *)
*/
