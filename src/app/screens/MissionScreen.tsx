import React, { useEffect, useState } from 'react';
import { ProgressBar } from '../components/ProgressBar';
import { ArrowRight, ArrowLeft } from 'lucide-react';
import { motion } from 'motion/react';
import { getAnswerValidationMessage } from '../utils/answerValidation';
import { AnswerImprover } from '../components/AnswerImprover';
import { clearPendingDraft, readPendingDraft, refreshPendingDraft, savePendingDraft } from '../utils/pendingDraft';
import { warmUpAgentsApi } from '../services/agentsApi';

interface Mission {
  id: number;
  etapa: number;
  etapaLabel: string;
  title: string;
  intro: string;
  question: string;
  placeholder: string;
  xpReward: number;
}

interface MissionScreenProps {
  mission: Mission;
  progress: number;
  totalMissions: number;
  currentMissionNumber: number;
  totalModules: number;
  currentModuleNumber: number;
  totalModuleMissions: number;
  currentModuleMissionNumber: number;
  draftKey: string;
  moduleId: number;
  projectId: string | null;
  isAuthenticated: boolean;
  isLoadingProject: boolean;
  onRequireLogin: () => void;
  initialAnswer?: string;
  isEditing?: boolean;
  canGoBackQuestion?: boolean;
  pageBackLabel?: string;
  onNext: (answer: string) => void;
  onBackQuestion: () => void;
  onBackPage: () => void;
}

export function MissionScreen({
  mission,
  progress,
  totalModules,
  currentModuleNumber,
  totalModuleMissions,
  currentModuleMissionNumber,
  draftKey,
  moduleId,
  projectId,
  isAuthenticated,
  isLoadingProject,
  onRequireLogin,
  initialAnswer = '',
  isEditing = false,
  canGoBackQuestion = false,
  pageBackLabel = 'Voltar aos módulos',
  onNext,
  onBackQuestion,
  onBackPage,
}: MissionScreenProps) {
  const [answer, setAnswer] = useState(initialAnswer);
  // Texto de antes do login que difere do que já estava salvo: a pessoa escolhe.
  const [recovered, setRecovered] = useState<string | null>(null);
  const updateDraft = (value: string) => {
    setAnswer(value);
    localStorage.setItem(draftKey, value);
    if (!isAuthenticated) refreshPendingDraft(mission.id, value);
  };
  const validationMessage = getAnswerValidationMessage(answer);

  useEffect(() => {
    setAnswer(localStorage.getItem(draftKey) ?? initialAnswer);
  }, [draftKey, initialAnswer]);

  // O servidor da IA hiberna: acordar antes de a pessoa precisar dele.
  useEffect(() => {
    void warmUpAgentsApi();
  }, []);

  const discardPending = () => {
    clearPendingDraft(mission.id);
    localStorage.removeItem(['educa-impacto-draft', 'guest', mission.id].join(':'));
    setRecovered(null);
  };

  // Declarado depois do efeito acima para ter a última palavra sobre o texto.
  const projectReady = isAuthenticated && Boolean(projectId) && !isLoadingProject;
  useEffect(() => {
    if (!projectReady) return;
    const pending = readPendingDraft(mission.id);
    if (pending === null) return;
    const existing = (localStorage.getItem(draftKey) ?? initialAnswer).trim();
    if (!existing || existing === pending.trim()) {
      updateDraft(pending);
      discardPending();
    } else {
      // Só apagar depois da escolha: recarregar ou voltar não pode perder o texto.
      setRecovered(pending);
    }
  }, [projectReady, mission.id]);

  const requireLogin = () => {
    if (!isAuthenticated) savePendingDraft(mission.id, answer);
    onRequireLogin();
  };

  const handleNext = () => {
    if (!validationMessage) {
      localStorage.removeItem(draftKey);
      onNext(answer.trim());
    }
  };

  return (
    <div className="min-h-screen bg-[#f5faf7]">
      <div className="bg-white shadow-sm sticky top-16 z-40">
        <div className="max-w-2xl mx-auto px-4 py-3">
          <div className="flex items-center gap-3 mb-1">
            <span className="text-xs font-semibold text-gray-500">
              Módulo {currentModuleNumber} de {totalModules}
            </span>
            <span className="text-xs font-semibold text-gray-500">
              Pergunta {currentModuleMissionNumber} de {totalModuleMissions}
            </span>
            <span className="ml-auto text-xs font-bold text-[#052254]">{progress}%</span>
          </div>
          <ProgressBar progress={progress} showLabel={false} height="sm" />
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-8">
        <motion.div
          initial={{ y: -12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="mb-6"
        >
          <div className="inline-flex items-center gap-2 bg-[#e5f0ea] text-[#052254] text-xs font-bold px-3 py-1.5 rounded-full">
            Etapa {mission.etapa} - {mission.etapaLabel}
          </div>
        </motion.div>

        <motion.div
          key={mission.id}
          initial={{ x: 20, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.25 }}
          className="bg-white rounded-lg border border-[#d8e7df] p-6 md:p-8 mb-4"
        >
          <h2 className="text-xl font-bold text-gray-900 mb-1">
            Missão - {mission.title}
          </h2>

          <p className="text-gray-500 text-sm mb-6 leading-relaxed">{mission.intro}</p>

          <label htmlFor="mission-answer" className="mb-3 block font-semibold text-[#052254]">{mission.question}</label>

          <textarea id="mission-answer"
            value={answer}
            disabled={isLoadingProject}
            onChange={(e) => updateDraft(e.target.value)}
            placeholder={mission.placeholder}
            rows={5}
            className={`w-full p-4 border-2 focus-visible:ring-2 focus-visible:ring-[#0A5740] rounded-lg text-gray-800 text-sm leading-relaxed resize-none transition-colors placeholder:text-gray-400 ${
              validationMessage && answer.trim()
                ? 'border-red-200 focus:border-red-400'
                : 'border-gray-200 focus:border-[#7CAF70]'
            }`}
          />

          <div className="mt-3 flex flex-col gap-2 text-xs">
            {validationMessage && answer.trim() && (
              <span className="font-medium text-red-600">{validationMessage}</span>
            )}
            {recovered !== null && (
              <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <p className="mb-2">Antes de entrar você tinha escrito: “{recovered}”</p>
                <button
                  type="button"
                  onClick={() => { updateDraft(recovered); discardPending(); }}
                  className="mr-4 font-semibold underline"
                >
                  Usar esse texto
                </button>
                <button type="button" onClick={discardPending} className="font-semibold underline">
                  Manter o atual
                </button>
              </div>
            )}
          </div>
        </motion.div>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={onBackQuestion}
              disabled={!canGoBackQuestion}
              className="w-full flex items-center justify-center gap-2 border-2 border-gray-200 hover:border-gray-300 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-gray-700 font-semibold py-3.5 rounded-lg transition-all duration-150 text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              Voltar pergunta
            </button>

            <button
              type="button"
              onClick={onBackPage}
              className="w-full flex items-center justify-center gap-2 border-2 border-gray-200 hover:border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold py-3.5 rounded-lg transition-all duration-150 text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              {pageBackLabel}
            </button>
          </div>

          <button
            onClick={handleNext}
            disabled={Boolean(validationMessage)}
            className="w-full flex items-center justify-center gap-2 bg-[#052254] hover:bg-[#06173C] disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold py-4 rounded-lg transition-all duration-150 shadow hover:shadow-sm text-base"
          >
            {isEditing ? 'Salvar resposta' : 'Avançar missão'}
            <ArrowRight className="w-5 h-5" />
          </button>

          <AnswerImprover
            moduleId={moduleId}
            missionId={mission.id}
            question={mission.question}
            answer={answer}
            projectId={isLoadingProject ? null : projectId}
            isAuthenticated={isAuthenticated}
            isAnswerInvalid={Boolean(validationMessage)}
            onApply={updateDraft}
            onRequireLogin={requireLogin}
            onEditAnswer={() => document.getElementById('mission-answer')?.focus()}
          />
        </div>

        <p className="text-center text-xs text-gray-400 mt-5">
          Suas respostas constroem seu plano de negócios
        </p>
      </div>
    </div>
  );
}
