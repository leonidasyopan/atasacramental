// Shared by browser services and the MCP backend. No Firebase or browser dependencies.
export const DEFAULT_ATA = {
  data: '',
  frequencia: '',
  presidida: '',
  presididaOutro: '',
  dirigida: '',
  dirigidaOutro: '',
  regente: '',
  pianista: '',
  hAberNum: '',
  oracao1: '',
  anuncios: '',
  rowsRec: [],
  rowsApoios: [],
  rowsOrd: [],
  rowsConf: [],
  rowsBencao: [],
  hSacrNum: '',
  bencaoPao: '',
  bencaoAgua: '',
  mode: 'disc', // 'test' | 'disc'
  conviteTest: '',
  obsTest: '',
  rowsDisc: [],
  rowsDiscOwners: [],
  numMusResp: '',
  numMusTitulo: '',
  hEncNum: '',
  oracaoEnc: '',
  sectionEnabled: {
    abertura: true,
    apoios: false,
    ordenacoes: false,
    confirmacoes: false,
    bencao: false,
    assinaturas: false,
  },
};

// Firestore cannot store nested arrays; convert table rows at the database boundary.
const ROW_FIELDS = ['rowsApoios', 'rowsOrd', 'rowsConf', 'rowsBencao', 'rowsDisc', 'rowsRec'];

function rowsToObjects(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    const arr = Array.isArray(r) ? r : [];
    const obj = {};
    for (let i = 0; i < arr.length; i += 1) obj[`c${i}`] = arr[i] ?? '';
    return obj;
  });
}

function rowsToArrays(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    if (Array.isArray(r)) return r;
    if (r && typeof r === 'object') {
      const keys = Object.keys(r)
        .filter((k) => /^c\d+$/.test(k))
        .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
      return keys.map((k) => r[k] ?? '');
    }
    return [];
  });
}

export function serializeAtaForFirestore(data) {
  const out = { ...data };
  for (const key of ROW_FIELDS) {
    if (out[key] !== undefined) out[key] = rowsToObjects(out[key]);
  }
  return out;
}

export function deserializeAtaFromFirestore(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  for (const key of ROW_FIELDS) {
    if (out[key] !== undefined) out[key] = rowsToArrays(out[key]);
  }
  return out;
}
