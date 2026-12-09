import React from 'react';
import { Button } from '../components/Button';
import { ModuleCard } from '../components/ModuleCard';
import { LevelIndicator } from '../components/LevelIndicator';
import { ProgressBar } from '../components/ProgressBar';
import { BarChart3, FileDown, History, Sparkles } from 'lucide-react';
import type { Module } from '../App';

export interface BusinessPlanHistoryItem {
  id: string;
  version: number;
  title: string;
  status: string;
  /** Recusado pela política da plataforma (não é uma falha técnica). */
  refused?: boolean;
  createdAt: string;
}

interface DashboardScreenProps {
  level: number;
  xp: number;
  nextLevelXp: number;
  overallProgress: number;
  modules: Module[];
  totalMissions: number;
  completedMissions: number;
  canGeneratePlan: boolean;
  businessPlanHistory: BusinessPlanHistoryItem[];
  onModuleClick: (moduleId: number) => void;
  onOpenPlan: (id: string) => void;
  onGeneratePlan: () => void;
}

export function DashboardScreen({
  level,
  xp,
  nextLevelXp,
  overallProgress,
  modules,
  totalMissions,
  completedMissions,
  canGeneratePlan,
  businessPlanHistory,
  onModuleClick,
  onOpenPlan,
  onGeneratePlan,
}: DashboardScreenProps) {
  const completedModules = modules.filter((module) => module.completed).length;
  const nextModule = modules.find((module) => !module.completed && !module.locked);
  const statusLabels: Record<string, string> = {
    draft: 'Preparado',
    generated: 'Gerado',
    approved: 'Aprovado',
    archived: 'Arquivado',
    processing: 'Gerando',
    failed: 'Falhou',
  };

  return (
    <div className="min-h-screen bg-[#f5faf7]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <div
              className={`rounded-lg border border-[#d8e7df] p-8 text-white ${
                canGeneratePlan
                  ? 'bg-[#0A5740]'
                  : 'bg-orange-800'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  {canGeneratePlan ? (
                    <>
                      <h2 className="text-2xl font-bold mb-2">
                        Plano de Negócios desbloqueado
                      </h2>

                      <p className="text-[#e5f0ea] mb-6">
                        Você completou todas as missões! A IA vai organizar suas respostas em um plano estruturado.
                      </p>

                      <Button
                        variant="secondary"
                        size="lg"
                        onClick={onGeneratePlan}
                        className="!bg-white !text-[#329314] hover:!bg-[#f5faf7]"
                      >
                        <FileDown className="w-5 h-5 mr-2 inline" />
                        Gerar Plano de Negócios
                      </Button>
                    </>
                  ) : (
                    <>
                      <h2 className="text-2xl font-bold mb-2">
                        Plano de Negócios bloqueado
                      </h2>

                      <p className="text-[#e5f0ea]">
                        Responda todas as missões da trilha para desbloquear a geração automática do Plano de Negócios. Você já concluiu <strong>{completedMissions}</strong> de <strong>{totalMissions}</strong> missões.
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="bg-white rounded-lg border border-[#d8e7df] p-6">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-xl font-bold text-gray-900">Progresso Geral</h2>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-bold text-[#052254]">{overallProgress}%</div>
                  <div className="text-xs text-gray-500">da trilha</div>
                </div>
              </div>
              <ProgressBar progress={overallProgress} height="lg" />
              <div className="mt-4 flex items-center justify-between text-sm">
                <span className="text-gray-600">{completedMissions} de {totalMissions} missões concluídas</span>
                <span className="font-semibold text-[#052254]">{completedModules} de {modules.length} etapas completas</span>
              </div>
            </div>

            {nextModule && (
              <div className="border-l-4 border-[#0A5740] bg-[#f2f8f4] p-5 text-[#052254] sm:p-7">
                <p className="mb-2 text-sm font-semibold text-[#0A5740]">Seu próximo módulo</p>
                <h2 className="mb-2 text-2xl font-bold">{nextModule.title}</h2>
                <p className="mb-5 text-[#50635b]">{nextModule.description}</p>
                <Button
                  size="lg"
                  onClick={() => onModuleClick(nextModule.id)}
                >
                  Abrir módulo
                </Button>
              </div>
            )}

            <div className="bg-white rounded-lg border border-[#d8e7df] p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-6">Etapas da Trilha Iniciante</h2>
              <div className="space-y-4">
                {modules.map((module) => (
                  <ModuleCard
                    key={module.id}
                    title={module.title}
                    description={`${module.description} (${module.missions.length} missões)`}
                    completed={module.completed}
                    locked={module.locked}
                    onClick={() => onModuleClick(module.id)}
                  />
                ))}
              </div>
            </div>


          </div>

          <div className="space-y-6">
            <LevelIndicator level={level} xp={xp} nextLevelXp={nextLevelXp} />

            <div className="bg-white rounded-lg border border-[#d8e7df] p-6">
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 className="w-5 h-5 text-[#052254]" />
                <h3 className="font-bold text-gray-900">Resumo da trilha</h3>
              </div>
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <span className="text-gray-600 text-sm">Missões concluídas</span>
                  <span className="font-bold text-[#329314]">{completedMissions}</span>
                </div>
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <span className="text-gray-600 text-sm">Missões pendentes</span>
                  <span className="font-bold text-[#329314]">{totalMissions - completedMissions}</span>
                </div>
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <span className="text-gray-600 text-sm">Nível atual</span>
                  <span className="font-bold text-[#052254]">{level}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600 text-sm">XP acumulado</span>
                  <span className="font-bold text-[#0A5740]">{xp}</span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-lg border border-[#d8e7df] p-6">
              <div className="flex items-center gap-2 mb-4">
                <History className="w-5 h-5 text-gray-600" />
                <h3 className="font-bold text-gray-900">Planos salvos</h3>
              </div>
              {businessPlanHistory.length > 0 ? (
                <div className="space-y-3">
                  {businessPlanHistory.map((plan) => (
                    <div key={plan.id} className="rounded-xl border border-gray-100 bg-[#f5faf7] p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-[#06173C]">Versão {plan.version}</div>
                          <div className="text-xs text-gray-500">{plan.title}</div>
                        </div>
                        <span className="rounded-full bg-white px-2 py-1 text-[11px] font-bold text-[#329314]">
                          {plan.refused ? 'Recusado' : statusLabels[plan.status] ?? plan.status}
                        </span>
                      </div>
                      {plan.refused && <button className="mt-2 font-semibold text-[#052254] underline" onClick={() => onOpenPlan(plan.id)}>Ver motivo</button>}
                      {plan.status === 'generated' && <button className="mt-2 font-semibold text-[#052254] underline" onClick={() => onOpenPlan(plan.id)}>Abrir plano</button>}
                      <div className="mt-2 text-xs text-gray-500">
                        {new Intl.DateTimeFormat('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        }).format(new Date(plan.createdAt))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 text-center py-8">
                  Nenhum plano salvo ainda
                </p>
              )}
            </div>

            <div className="bg-[#e5f0ea] rounded-lg p-6 border-2 border-[#B2C9BF]">
              <div className="flex items-start gap-3">
                <Sparkles className="w-6 h-6 text-[#052254] flex-shrink-0 mt-1" />
                <div>
                  <h4 className="font-bold text-[#06173C] mb-2">Dica</h4>
                  <p className="text-sm text-[#06173C]">
                    Responda com exemplos concretos. Isso ajuda a gerar um plano mais claro, profissional e útil.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
