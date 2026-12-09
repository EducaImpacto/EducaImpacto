// Texto de quem ainda não entrou e pediu ajuda da IA. A chave do rascunho muda
// no login (e o cadastro por e-mail pode recarregar a página), então ele é
// guardado à parte até ser restaurado ou a pessoa escolher o que fazer.
const KEY = 'educa-impacto-pending-draft';
// Curto o bastante para não reaparecer dias depois em um aparelho compartilhado.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingDraft(missionId: number, text: string): void {
  localStorage.setItem(KEY, JSON.stringify({ missionId, text, savedAt: Date.now() }));
}

/** Texto guardado para esta missão, se ainda for válido. Não apaga. */
export function readPendingDraft(missionId: number): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!stored || stored.missionId !== missionId) return null;
    if (Date.now() - stored.savedAt < MAX_AGE_MS && typeof stored.text === 'string') return stored.text;
  } catch {
    // conteúdo corrompido: descartar abaixo
  }
  localStorage.removeItem(KEY);
  return null;
}

/** Acompanha o que o visitante continua escrevendo, para não restaurar texto velho. */
export function refreshPendingDraft(missionId: number, text: string): void {
  if (readPendingDraft(missionId) !== null) savePendingDraft(missionId, text);
}

export function clearPendingDraft(missionId: number): void {
  if (readPendingDraft(missionId) !== null) localStorage.removeItem(KEY);
}
