import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Loader2, X } from 'lucide-react';
import {
  getImproveUsage,
  improveAnswer,
  ImproveError,
  type FollowUp,
  type ImproveSuggestion,
  type ImproveUsage,
} from '../services/agentsApi';

// Mesmos limites do backend (src/schemas/answer_improvement.py).
export const MAX_IMPROVE_CHARS = 1500;
const MAX_FOLLOW_UP_CHARS = 500;
const MAX_FOLLOW_UPS = 4;
// O crédito grátis vale 30 min no banco; a tela desiste um pouco antes.
const FREE_CREDIT_MS = 29 * 60 * 1000;

interface AnswerImproverProps {
  moduleId: number;
  missionId: number;
  question: string;
  answer: string;
  /** `null` enquanto o projeto não carregou. */
  projectId: string | null;
  isAuthenticated: boolean;
  /** Há um problema de validação no texto: o botão fica desativado. */
  isAnswerInvalid: boolean;
  onApply: (text: string) => void;
  onRequireLogin: () => void;
  /** Leva a pessoa de volta à caixa de resposta. */
  onEditAnswer: () => void;
}

export function AnswerImprover({
  moduleId,
  missionId,
  question,
  answer,
  projectId,
  isAuthenticated,
  isAnswerInvalid,
  onApply,
  onRequireLogin,
  onEditAnswer,
}: AnswerImproverProps) {
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<ImproveSuggestion | null>(null);
  const [error, setError] = useState('');
  const [usage, setUsage] = useState<ImproveUsage | null>(null);
  const [replies, setReplies] = useState<string[]>([]);
  const [sentAnswer, setSentAnswer] = useState('');
  // Informações já enviadas que ainda não estão no texto: seguem no próximo pedido.
  const [informed, setInformed] = useState<FollowUp[]>([]);
  const [applied, setApplied] = useState<{ before: string; after: string } | null>(null);
  // Até quando a rodada grátis vale (0 = sem crédito).
  const [freeUntil, setFreeUntil] = useState(0);
  const request = useRef<AbortController | null>(null);

  // Sair da pergunta cancela o pedido: a resposta não pode cair em outra missão.
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    setUsage(null);
    setSuggestion(null);
    setError('');
    setApplied(null);
    setReplies([]);
    setInformed([]);
    setFreeUntil(0);
    setLoading(false);
    const controller = new AbortController();
    if (projectId && isAuthenticated) {
      getImproveUsage(projectId, controller.signal)
        .then(setUsage)
        .catch(() => {}); // o saldo é informativo: sem ele o botão continua funcionando
    }
    return () => {
      controller.abort();
      request.current?.abort(); // pedido de outro projeto não pode aparecer neste
    };
  }, [projectId, isAuthenticated]);

  const exhausted = usage !== null && (usage.project_remaining <= 0 || usage.daily_remaining <= 0);
  const tooLong = answer.trim().length > MAX_IMPROVE_CHARS;
  const preparing = isAuthenticated && !projectId;
  const busy = loading || isAnswerInvalid || tooLong || preparing;
  const blocked = busy || exhausted;
  // A versão com as respostas às perguntas sai grátis: o saldo esgotado não a impede.
  const freeFollowUp = suggestion?.free_follow_up === true && Date.now() < freeUntil;

  const generate = async (newFollowUps: FollowUp[] = [], free = false) => {
    if (free ? busy : blocked) return;
    if (!isAuthenticated || !projectId) {
      onRequireLogin();
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const sent = answer;
    const followUps = [...informed, ...newFollowUps].slice(-MAX_FOLLOW_UPS);
    setLoading(true);
    setError('');
    try {
      const result = await improveAnswer(
        {
          project_id: projectId,
          module_id: moduleId,
          mission_id: missionId,
          question,
          answer: sent.trim(),
          follow_ups: followUps,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setSuggestion(result);
      setSentAnswer(sent);
      setUsage(result.usage);
      setReplies([]);
      setInformed(result.status === 'blocked' ? [] : followUps);
      // Crédito novo vem de uma sugestão paga; num pedido grátis é o mesmo crédito, com o mesmo prazo.
      setFreeUntil((current) =>
        !result.free_follow_up ? 0 : free && current > Date.now() ? current : Date.now() + FREE_CREDIT_MS
      );
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure instanceof ImproveError ? failure.message : 'Não foi possível gerar a sugestão.');
      if (failure instanceof ImproveError) {
        if (failure.status === 401) onRequireLogin();
        if (failure.code === 'project_limit' || failure.code === 'daily_limit') setFreeUntil(0);
        if (failure.code === 'project_limit') setUsage((u) => u && { ...u, project_remaining: 0 });
        if (failure.code === 'daily_limit') setUsage((u) => u && { ...u, daily_remaining: 0 });
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const followUps: FollowUp[] = (suggestion?.follow_up_questions ?? [])
    .map((text, index) => ({ question: text, answer: (replies[index] ?? '').trim() }))
    .filter((item) => item.answer);
  const changedSinceRequest = answer !== sentAnswer;
  const hasQuestions = (suggestion?.follow_up_questions.length ?? 0) > 0;
  const complete = suggestion?.status === 'ok' && !!suggestion.improved_answer && !hasQuestions;

  const apply = () => {
    if (!suggestion?.improved_answer) return;
    // Aplicar em sequência mantém o primeiro original para o Desfazer.
    const before = applied && answer === applied.after ? applied.before : answer;
    setApplied({ before, after: suggestion.improved_answer });
    setInformed([]);
    setSentAnswer(suggestion.improved_answer);
    onApply(suggestion.improved_answer);
  };

  const undo = () => {
    if (!applied) return;
    onApply(applied.before);
    setSentAnswer(applied.before);
    setApplied(null);
  };

  return (
    <div className="space-y-3">
      <div aria-live="polite">
        {suggestion?.status === 'blocked' && (
          <section aria-label="Não podemos ajudar com esta ideia" className="rounded-lg border border-amber-300 bg-amber-50 p-5">
            <p className="mb-1 text-sm font-bold text-amber-900">Não podemos ajudar com esta ideia</p>
            <p className="mb-3 text-sm leading-relaxed text-amber-900">{suggestion.feedback}</p>
            <button
              type="button"
              onClick={() => {
                setSuggestion(null);
                onEditAnswer();
              }}
              className="text-sm font-semibold text-amber-900 underline"
            >
              Editar minha resposta
            </button>
          </section>
        )}
        {suggestion && suggestion.status !== 'blocked' && (
          <section aria-label="Sugestão da IA" className="bg-[#f5faf7] border border-[#B2C9BF] rounded-lg p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#329314] flex-shrink-0" />
                <span className="text-sm font-bold text-[#0A5740]">Sugestão da IA</span>
              </div>
              <button
                type="button"
                aria-label="Fechar sugestão"
                onClick={() => setSuggestion(null)}
                className="text-[#0A5740] hover:text-[#329314]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-[#50635b] mb-3">{suggestion.feedback}</p>
            {complete && answer !== suggestion.improved_answer && (
              <p className="mb-3 text-sm font-semibold text-[#0A5740]">
                Sua resposta está completa. Aplique a versão melhorada para usá-la.
              </p>
            )}

            {suggestion.improved_answer && (
              <>
                <p className="rounded-lg bg-white border border-[#d8e7df] p-4 text-sm leading-relaxed text-[#06173C] whitespace-pre-line mb-3">
                  {suggestion.improved_answer}
                </p>
                {answer === suggestion.improved_answer ? (
                  <p className="mb-3 text-sm text-[#0A5740]">Texto aplicado.</p>
                ) : (
                  <div className="mb-3">
                    {changedSinceRequest && (
                      <p className="text-xs text-amber-700 mb-2">
                        Você mudou o texto depois de pedir a sugestão. Aplicar vai substituir o que está na caixa.
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={apply}
                      className={
                        complete
                          ? 'text-sm font-semibold text-white bg-[#0A5740] hover:bg-[#084431] px-4 py-2 rounded-lg transition-colors'
                          : 'text-sm font-semibold text-[#0A5740] border border-[#7CAF70] hover:bg-[#e5f0ea] px-4 py-2 rounded-lg transition-colors'
                      }
                    >
                      {changedSinceRequest ? 'Substituir meu texto' : 'Aplicar versão melhorada'}
                    </button>
                  </div>
                )}
              </>
            )}

            {suggestion.follow_up_questions.length > 0 && (
              <form
                className="space-y-3 border-t border-[#d8e7df] pt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (followUps.length) void generate(followUps, freeFollowUp);
                }}
              >
                <p className="text-sm text-[#50635b]">
                  {suggestion.improved_answer
                    ? 'Opcional: responda para deixar a resposta ainda mais completa. Você também pode aplicar a versão acima.'
                    : 'Responda para a IA conseguir melhorar sua resposta.'}
                </p>
                {informed.length > 0 && (
                  <p className="text-xs text-[#50635b]">
                    Já vão junto: {informed.map((item) => item.answer).join('; ')}
                  </p>
                )}
                {suggestion.follow_up_questions.map((text, index) => (
                  <label key={text + index} className="block text-sm font-medium text-[#052254]">
                    {text}
                    <input
                      type="text"
                      value={replies[index] ?? ''}
                      maxLength={MAX_FOLLOW_UP_CHARS}
                      onChange={(event) => {
                        const value = event.target.value;
                        setReplies((current) => {
                          const next = [...current];
                          next[index] = value;
                          return next;
                        });
                      }}
                      className="mt-1 w-full rounded-lg border-2 border-gray-200 bg-white p-3 text-sm font-normal text-gray-800 focus:border-[#7CAF70] focus-visible:ring-2 focus-visible:ring-[#0A5740]"
                    />
                  </label>
                ))}
                <button
                  type="submit"
                  disabled={(freeFollowUp ? busy : blocked) || followUps.length === 0}
                  className="text-sm font-semibold text-white bg-[#0A5740] hover:bg-[#084431] disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 rounded-lg"
                >
                  {freeFollowUp ? 'Gerar versão final (grátis)' : 'Gerar com essas informações'}
                </button>
              </form>
            )}
          </section>
        )}
        {applied && answer === applied.after && (
          <p className="mt-2 text-sm text-[#0A5740]">
            Sua resposta foi substituída.{' '}
            <button type="button" onClick={undo} className="font-semibold underline">
              Desfazer
            </button>
          </p>
        )}
        {error && <p className="mt-2 text-sm font-medium text-red-600">{error}</p>}
      </div>

      <button
        type="button"
        onClick={() => void generate()}
        disabled={blocked}
        aria-describedby="ai-notice"
        className="w-full flex items-center justify-center gap-2 border-2 border-[#B2C9BF] hover:border-[#329314] hover:bg-[#f5faf7] disabled:opacity-40 disabled:cursor-not-allowed text-[#0A5740] font-semibold py-3.5 rounded-lg transition-all duration-150 text-sm"
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Analisando sua resposta...
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4" />
            Melhorar minha resposta com IA
          </>
        )}
      </button>

      <p id="ai-notice" className="text-center text-xs text-gray-500">
        Para sugerir melhorias, sua resposta e as outras respostas da trilha são enviadas a uma IA. Evite informar
        dados pessoais.
      </p>

      {tooLong && (
        <p className="text-center text-xs text-amber-700">
          A IA lê até {MAX_IMPROVE_CHARS} caracteres ({answer.trim().length} agora). Você pode avançar normalmente.
        </p>
      )}
      {usage && (
        <p className="text-center text-xs text-gray-500">
          {exhausted
            ? usage.project_remaining <= 0
              ? 'Você já usou todas as melhorias deste negócio.'
              : 'Você já usou as melhorias de hoje. Amanhã tem mais.'
            : `Restam ${usage.project_remaining} melhorias neste negócio e ${usage.daily_remaining} hoje.`}
        </p>
      )}
      {suggestion?.free && (
        <p className="text-center text-xs text-gray-500">Esta versão não descontou do seu saldo.</p>
      )}
    </div>
  );
}
