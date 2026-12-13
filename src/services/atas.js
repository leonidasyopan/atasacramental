import { serializeAtaForFirestore, deserializeAtaFromFirestore } from './ataData';
export { DEFAULT_ATA, serializeAtaForFirestore, deserializeAtaFromFirestore } from './ataData';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { findMemberId } from '../utils/speakerHelpers';

/**
 * Formats a list of recognition rows [[name, calling], ...] into a fluid readable string
 * for print and digital views (e.g. "Nome — Chamado; Nome 2 — Chamado 2").
 */
export function formatReconhecimentos(rowsRec) {
  if (!Array.isArray(rowsRec) || rowsRec.length === 0) return '';
  const entries = rowsRec
    .map((r) => {
      const nome = (Array.isArray(r) ? r[0] : r?.c0 || r?.name || '').trim();
      const chamado = (Array.isArray(r) ? r[1] : r?.c1 || r?.calling || '').trim();
      if (!nome) return '';
      return chamado ? `${nome} — ${chamado}` : nome;
    })
    .filter(Boolean);
  return entries.join('; ');
}

export function atasRef(unitId) {
  return collection(db, 'units', unitId, 'atas');
}

function speakerLogRef(unitId) {
  return collection(db, 'units', unitId, 'speakerLog');
}

/**
 * Returns the current active draft for a unit, or null.
 * Policy: at most one draft at a time per unit.
 */
export async function getCurrentDraft(unitId) {
  const q = query(
    atasRef(unitId),
    where('status', '==', 'draft'),
    orderBy('updatedAt', 'desc'),
    limit(1),
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...deserializeAtaFromFirestore(d.data()) };
}

/**
 * Save the draft. Upserts into a single document per unit.
 * @param {string} unitId
 * @param {object} data - form fields
 * @param {string|null} existingId - if provided, updates; otherwise creates
 * @returns {Promise<string>} the draft document id
 */
export async function saveDraft(unitId, data, existingId = null) {
  const payload = {
    ...serializeAtaForFirestore(data),
    status: 'draft',
    updatedAt: serverTimestamp(),
  };
  if (existingId) {
    await setDoc(doc(atasRef(unitId), existingId), payload, { merge: true });
    return existingId;
  }
  const newRef = await addDoc(atasRef(unitId), {
    ...payload,
    createdAt: serverTimestamp(),
  });
  return newRef.id;
}

export async function getAta(unitId, ataId) {
  const snap = await getDoc(doc(atasRef(unitId), ataId));
  return snap.exists()
    ? { id: snap.id, ...deserializeAtaFromFirestore(snap.data()) }
    : null;
}

/**
 * List all finalized atas for a unit, most recent first.
 */
export async function getAtaHistory(unitId, { max = 200 } = {}) {
  const q = query(
    atasRef(unitId),
    where('status', '==', 'finalized'),
    orderBy('data', 'desc'),
    limit(max),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...deserializeAtaFromFirestore(d.data()) }));
}

/**
 * Finalize an ata. Logs speaker entries if the meeting had discursantes.
 */
export async function finalizarAta(unitId, ataId, userId, { members = [] } = {}) {
  const ata = await getAta(unitId, ataId);
  if (!ata) throw new Error('Ata não encontrada.');
  if (ata.status === 'finalized') return ata;

  const batch = writeBatch(db);
  const ataDocRef = doc(atasRef(unitId), ataId);
  batch.update(ataDocRef, {
    status: 'finalized',
    finalizedAt: serverTimestamp(),
    finalizedBy: userId || null,
  });

  // If meeting had discursantes, log each speaker
  if (ata.mode === 'disc' && Array.isArray(ata.rowsDisc)) {
    const dataISO = ata.data || null;
    for (const row of ata.rowsDisc) {
      const [nome, tema, duracao] = row || [];
      if (!nome) continue;
      const memberId = findMemberId(nome, members);
      const entryRef = doc(speakerLogRef(unitId));
      batch.set(entryRef, {
        ataId,
        data: dataISO,
        name: nome,
        memberId: memberId || null,
        topic: tema || null,
        duration: duracao ? Number(duracao) : null,
        createdAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();
  return getAta(unitId, ataId);
}

export async function deleteAta(unitId, ataId) {
  await deleteDoc(doc(atasRef(unitId), ataId));
}

export async function updateAtaFields(unitId, ataId, data) {
  await updateDoc(doc(atasRef(unitId), ataId), {
    ...serializeAtaForFirestore(data),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Returns the draft for a specific Sunday (status='draft' AND data===dateISO),
 * or null. Used by the date-keyed Ata editor and by inviteSync.
 */
export async function getDraftByDate(unitId, dateISO) {
  if (!unitId || !dateISO) return null;
  const q = query(
    atasRef(unitId),
    where('status', '==', 'draft'),
    where('data', '==', dateISO),
    limit(1),
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...deserializeAtaFromFirestore(d.data()) };
}

/**
 * Returns any Ata (draft or finalized) for a specific date, or null.
 */
export async function getAtaByDate(unitId, dateISO) {
  if (!unitId || !dateISO) return null;
  const q = query(
    atasRef(unitId),
    where('data', '==', dateISO),
    limit(1),
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...deserializeAtaFromFirestore(d.data()) };
}

/**
 * Returns finalized atas for a list of specific dates.
 */
export async function getFinalizedAtasForDates(unitId, datesISO) {
  if (!unitId || !datesISO || datesISO.length === 0) return [];
  const results = [];
  for (let i = 0; i < datesISO.length; i += 30) {
    const chunk = datesISO.slice(i, i + 30);
    const q = query(
      atasRef(unitId),
      where('status', '==', 'finalized'),
      where('data', 'in', chunk),
    );
    const snap = await getDocs(q);
    results.push(...snap.docs.map((d) => ({ id: d.id, ...deserializeAtaFromFirestore(d.data()) })));
  }
  return results;
}

/**
 * List all drafts for a unit, optionally filtered by date range (inclusive).
 * Used by the dashboard to populate upcoming-Sunday cards.
 */
export async function listDrafts(unitId, { fromDate = null, toDate = null } = {}) {
  if (!unitId) return [];
  const constraints = [where('status', '==', 'draft')];
  if (fromDate) constraints.push(where('data', '>=', fromDate));
  if (toDate) constraints.push(where('data', '<=', toDate));
  constraints.push(orderBy('data'));
  const q = query(atasRef(unitId), ...constraints);
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...deserializeAtaFromFirestore(d.data()) }));
}

/**
 * List the most-recent finalized atas for a unit. Used by the dashboard's
 * "Atividade Recente" section.
 */
export async function getRecentFinalized(unitId, max = 3) {
  if (!unitId) return [];
  const q = query(
    atasRef(unitId),
    where('status', '==', 'finalized'),
    orderBy('data', 'desc'),
    limit(max),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...deserializeAtaFromFirestore(d.data()) }));
}
