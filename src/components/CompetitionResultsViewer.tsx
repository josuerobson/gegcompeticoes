import React, { useState, useEffect } from 'react';
import { Championship, Stage, Modality, Registration, StageScore, Club, User } from '../types';
import { Trophy, Calendar, Activity, ArrowLeft, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { computeRevenueBreakdown, computeTodasEtapasPrize } from '../utils/championshipFinance';
import {
  AthleteStageScoreEntry,
  ComputedStageCell,
  computeAthleteAccumulatedScore,
  formatStageCellForExport,
  getChampionshipScoringMeta,
} from '../utils/championshipScoring';
import { exportResultsToExcel, exportResultsToPdf, exportAllModalitiesResultsToPdf, ModalityPdfSection } from '../utils/resultsExport';
import { formatDisplayDate, getDateYear } from '../utils/dateUtils';

const sanitizeSlug = (str: string) => (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').slice(0, 35);

export interface CompetitionResultsViewerProps {
  championships: Championship[];
  stages: Stage[];
  modalities: Modality[];
  registrations: Registration[];
  stageScores: StageScore[];
  clubs: Club[];
  users?: User[];
  currentUser?: User | null;
  initialChampId?: string | null;
  initialStageId?: string | null;
  initialModalityId?: string | null;
}

export function CompetitionResultsViewer({
  championships,
  stages,
  modalities,
  registrations,
  stageScores,
  clubs,
  users = [],
  currentUser,
  initialChampId = null,
  initialStageId = null,
  initialModalityId = null,
}: CompetitionResultsViewerProps) {
  const [selectedResultChampId, setSelectedResultChampId] = useState<string | null>(initialChampId);
  const [selectedResultStageId, setSelectedResultStageId] = useState<string | null>(initialStageId);
  const [selectedResultModalityId, setSelectedResultModalityId] = useState<string | null>(initialModalityId);
  const [selectedMedalFilter, setSelectedMedalFilter] = useState<'geral' | 'ouro' | 'prata' | 'bronze'>('geral');
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>(() => String(new Date().getFullYear()));
  const [prizeStats, setPrizeStats] = useState<Record<string, { totalArrecadado: number; pool: number; prizes: number[] }>>({});
  const [isExportingAllPdf, setIsExportingAllPdf] = useState(false);

  // Reset medal filter when selection changes
  useEffect(() => {
    setSelectedMedalFilter('geral');
  }, [selectedResultChampId, selectedResultStageId, selectedResultModalityId]);

  // Carrega os dados oficiais de premiação do campeonato (acessível com segurança para atletas sem expor inscrições de outros)
  useEffect(() => {
    if (!selectedResultChampId) {
      setPrizeStats({});
      return;
    }
    fetch(`/api/championships/${selectedResultChampId}/prize-stats`)
      .then(r => r.json())
      .then(data => {
        if (data.modalityPrizes) {
          setPrizeStats(data.modalityPrizes);
        }
      })
      .catch(() => {});
  }, [selectedResultChampId]);

  const currentChamp = championships.find(c => c.id === selectedResultChampId);
  const currentStage = stages.find(s => s.id === selectedResultStageId);
  const currentMod = modalities.find(m => m.id === selectedResultModalityId);

  // 1. Sem campeonato selecionado: exibe a lista de campeonatos em cards
  if (!selectedResultChampId) {
    const clubChamps = championships.filter(c => !c.clubId || !currentUser?.clubId || c.clubId === currentUser?.clubId);
    const allDisplayChamps = clubChamps.length > 0 ? clubChamps : championships;

    const availableYears = Array.from(
      new Set(allDisplayChamps.map(c => getDateYear(c.startDate)).filter((y): y is number => y !== null))
    ).sort((a, b) => b - a);
    const displayChamps = selectedYearFilter === 'todos'
      ? allDisplayChamps
      : allDisplayChamps.filter(c => getDateYear(c.startDate)?.toString() === selectedYearFilter);

    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
        <div className="flex justify-between items-center pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display font-bold text-slate-900 text-base">Resultados de Campeonatos</h3>
            <p className="text-xs text-slate-400">Selecione um campeonato para visualizar notas, passagens de pista e rankings.</p>
          </div>
          <Trophy className="w-5 h-5 text-blue-600" />
        </div>

        {/* Filtro por ano */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            onClick={() => setSelectedYearFilter('todos')}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${selectedYearFilter === 'todos' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            Todos
          </button>
          {availableYears.map(year => (
            <button
              key={year}
              onClick={() => setSelectedYearFilter(year.toString())}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${selectedYearFilter === year.toString() ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {year}
            </button>
          ))}
        </div>

        {displayChamps.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs">
            Nenhum campeonato encontrado {selectedYearFilter !== 'todos' ? `em ${selectedYearFilter}` : 'no sistema ainda'}.
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {displayChamps.map((champ) => {
              const totalInscritos = registrations.filter(r => r.championshipId === champ.id).length;
              return (
                <div
                  key={champ.id}
                  onClick={() => setSelectedResultChampId(champ.id)}
                  className="group border border-slate-200 rounded-xl p-3 bg-slate-50/30 hover:bg-white hover:border-blue-400 hover:shadow-md transition duration-200 cursor-pointer flex flex-col justify-between space-y-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex justify-between items-center gap-1">
                      <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded uppercase ${champ.status === 'open' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'}`}>
                        {champ.status === 'open' ? 'Aberto' : champ.status === 'completed' ? 'Finalizado' : 'Rascunho'}
                      </span>
                    </div>
                    <h4 className="font-bold text-slate-800 text-xs group-hover:text-blue-600 transition line-clamp-2 mt-1 leading-snug">
                      {champ.title}
                    </h4>
                  </div>

                  <div className="flex justify-between items-center text-[9.5px] text-slate-500 pt-2 border-t border-slate-100 font-mono">
                    <span>Etapas: <strong className="text-slate-700">{champ.stagesCount}</strong></span>
                    <span>Inscritos: <strong className="text-slate-700">{totalInscritos}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // 2. Com campeonato selecionado, mas sem etapa selecionada: exibe a lista de etapas
  if (!selectedResultStageId) {
    const champStages = stages.filter(s => s.championshipId === selectedResultChampId);
    const hasMasculino = champStages.some(s => (s.sexo || 'misto') === 'masculino');
    const hasFeminino = champStages.some(s => (s.sexo || 'misto') === 'feminino');
    const hasMisto = champStages.some(s => (s.sexo || 'misto') === 'misto');

    const allOptions = [
      hasMasculino && { id: 'all_masculino', title: 'Todas as etapas Masculinas', badge: 'Masculino', color: 'bg-blue-600', hoverBg: 'hover:bg-blue-50/50 hover:border-blue-400' },
      hasFeminino && { id: 'all_feminino', title: 'Todas as etapas Femininas', badge: 'Feminino', color: 'bg-pink-600', hoverBg: 'hover:bg-pink-50/50 hover:border-pink-400' },
      hasMisto && { id: 'all_misto', title: 'Todas as etapas Mistas', badge: 'Misto', color: 'bg-purple-600', hoverBg: 'hover:bg-purple-50/50 hover:border-purple-400' },
      (!hasMasculino && !hasFeminino && !hasMisto) && { id: 'all', title: 'Todas as etapas', badge: 'Geral', color: 'bg-slate-700', hoverBg: 'hover:bg-slate-50 hover:border-slate-400' }
    ].filter(Boolean) as Array<{ id: string; title: string; badge: string; color: string; hoverBg: string }>;

    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedResultChampId(null)}
              className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 hover:text-blue-800 border border-blue-200 transition cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" strokeWidth={2.5} />
            </button>
            <div>
              <h3 className="font-display font-bold text-slate-900 text-base">Selecione a Etapa</h3>
              <p className="text-xs text-slate-400">Campeonato: <strong className="text-slate-700">{currentChamp?.title}</strong></p>
            </div>
          </div>
          <Calendar className="w-5 h-5 text-blue-600" />
        </div>

        {champStages.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs space-y-3">
            <p>Nenhuma etapa cadastrada para este campeonato ainda.</p>
            <button
              onClick={() => setSelectedResultChampId(null)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer"
            >
              Voltar aos Campeonatos
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {allOptions.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 uppercase tracking-wider text-[10px]">Resultados Acumulados (Todas as Etapas):</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {allOptions.map((opt) => (
                    <div
                      key={opt.id}
                      onClick={() => setSelectedResultStageId(opt.id)}
                      className={`border border-slate-200 ${opt.hoverBg} rounded-xl p-4 transition duration-150 cursor-pointer space-y-2 flex flex-col justify-between shadow-2xs group bg-slate-50/40`}
                    >
                      <div>
                        <span className={`${opt.color} text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider`}>
                          {opt.badge}
                        </span>
                        <h4 className="font-bold text-slate-900 text-xs mt-2 group-hover:text-blue-600 transition">{opt.title}</h4>
                      </div>
                      <p className="text-[10px] text-slate-400 font-mono">Consolidado de todas as etapas</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-600 uppercase tracking-wider text-[10px]">Ou selecione uma etapa individual:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {champStages.map((stage) => (
                  <div
                    key={stage.id}
                    onClick={() => setSelectedResultStageId(stage.id)}
                    className="border border-slate-200 hover:border-blue-400 hover:bg-blue-50/5 rounded-xl p-4 transition duration-150 cursor-pointer space-y-2 flex flex-col justify-between"
                  >
                    <div>
                      <span className="bg-blue-100 text-blue-800 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                        {stage.title || `${stage.stageNum}ª ETAPA`}
                      </span>
                      {stage.title && stage.title !== (stage.title || `${stage.stageNum}ª ETAPA`) && (
                        <h4 className="font-bold text-slate-800 text-xs mt-2">{stage.title}</h4>
                      )}
                      {stage.description && (
                        <p className="text-[10px] text-slate-400 mt-1 line-clamp-2">{stage.description}</p>
                      )}
                    </div>
                    <div className="text-[9px] font-mono text-slate-500 pt-2 border-t border-slate-100 flex justify-between">
                      <span>Realização:</span>
                      <strong className="text-slate-700">{formatDisplayDate(stage.date)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. Com campeonato e etapa selecionados: lógica de etapas e modalidades
  const isAllOption = selectedResultStageId?.startsWith('all');
  const stageTitle = selectedResultStageId === 'all_masculino'
    ? 'Todas as etapas Masculinas'
    : selectedResultStageId === 'all_feminino'
    ? 'Todas as etapas Femininas'
    : selectedResultStageId === 'all_misto'
    ? 'Todas as etapas Mistas'
    : selectedResultStageId === 'all'
    ? 'Todas as etapas'
    : currentStage?.title || `Etapa ${currentStage?.stageNum}`;

  const champStages = stages.filter(s => s.championshipId === selectedResultChampId);
  let targetStages: Stage[] = [];
  if (selectedResultStageId === 'all_masculino') {
    targetStages = champStages.filter(s => (s.sexo || 'misto') === 'masculino');
  } else if (selectedResultStageId === 'all_feminino') {
    targetStages = champStages.filter(s => (s.sexo || 'misto') === 'feminino');
  } else if (selectedResultStageId === 'all_misto') {
    targetStages = champStages.filter(s => (s.sexo || 'misto') === 'misto');
  } else if (selectedResultStageId === 'all') {
    targetStages = champStages;
  } else if (currentStage) {
    targetStages = [currentStage];
  }
  targetStages = [...targetStages].sort((a, b) => a.stageNum - b.stageNum);
  const targetStageNums = new Set(targetStages.map(s => s.stageNum));
  const scoringMeta = getChampionshipScoringMeta(currentChamp, targetStages);

  type ConsolidatedScoreRow = {
    userId: string;
    shooterName: string;
    clubName: string;
    totalScore: number;
    totalTime: number;
    hitFactor: number;
    scoreX: number;
    scoreP10: number;
    scoreP9: number;
    stageCells: Record<number, ComputedStageCell>;
  };

  const buildConsolidatedList = (mod: Modality | undefined): ConsolidatedScoreRow[] => {
    const scoresForMod = stageScores.filter(score =>
      score.championshipId === selectedResultChampId &&
      (score.modalityId ? score.modalityId === mod?.id : score.modality === mod?.name) &&
      targetStageNums.has(score.stageNum)
    );

    const athleteStageBestMap: Record<string, Record<number, StageScore>> = {};
    for (const score of scoresForMod) {
      const uId = score.userId || (score.shooterName ? score.shooterName.trim().toLowerCase() : 'unknown');
      if (!athleteStageBestMap[uId]) athleteStageBestMap[uId] = {};
      const existing = athleteStageBestMap[uId][score.stageNum];
      if (!existing || compareScorePerformance(score, existing, mod?.evaluationType) < 0) {
        athleteStageBestMap[uId][score.stageNum] = score;
      }
    }

    const rows: ConsolidatedScoreRow[] = [];
    for (const [, stageMap] of Object.entries(athleteStageBestMap)) {
      const bestStageList = Object.values(stageMap);
      if (bestStageList.length === 0) continue;

      const firstScore = bestStageList[0];
      const u = users.find(usr => usr.id === firstScore.userId);
      const cName = clubs.find(c => c.id === u?.clubId)?.name || '-';

      const entryMap: Record<number, AthleteStageScoreEntry> = {};
      for (const score of bestStageList) {
        const reg = registrations.find(r => r.id === score.registrationId);
        entryMap[score.stageNum] = {
          stageNum: score.stageNum,
          score: score.score || 0,
          timeSeconds: score.timeSeconds || 0,
          hitFactor: score.hitFactor || 0,
          scoreX: reg?.scoreX || 0,
          scoreP10: reg?.scoreP10 || 0,
          scoreP9: reg?.scoreP9 || 0,
        };
      }

      const computed = computeAthleteAccumulatedScore(scoringMeta, entryMap, mod?.evaluationType);
      rows.push({
        userId: firstScore.userId,
        shooterName: firstScore.shooterName,
        clubName: cName,
        totalScore: computed.totalScore,
        totalTime: computed.totalTime,
        hitFactor: computed.hitFactor,
        scoreX: computed.scoreX,
        scoreP10: computed.scoreP10,
        scoreP9: computed.scoreP9,
        stageCells: computed.stageCells,
      });
    }

    return rows.sort((a, b) => {
      if (mod?.evaluationType === 'tempo') {
        return a.totalTime - b.totalTime;
      } else if (mod?.evaluationType === 'pontuacao_tempo') {
        return b.hitFactor - a.hitFactor;
      } else {
        if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
        if (b.scoreX !== a.scoreX) return b.scoreX - a.scoreX;
        if (b.scoreP10 !== a.scoreP10) return b.scoreP10 - a.scoreP10;
        if (b.scoreP9 !== a.scoreP9) return b.scoreP9 - a.scoreP9;
        return 0;
      }
    });
  };

  const formatStageHeaderForExport = (stg: Stage) => {
    const base = stg.title || `${stg.stageNum}ª ET`;
    const mult = scoringMeta.multipliersByStageNum[stg.stageNum] ?? 1;
    return mult !== 1 ? `${base} (×${mult})` : base;
  };

  // Medal determination
// getAthleteMedal definido acima no escopo compartilhado

  // Performance comparator
  const compareScorePerformance = (a: StageScore, b: StageScore, evalType?: string): number => {
    const eType = evalType || currentMod?.evaluationType || 'pontuacao';
    if (eType === 'tempo') {
      return (a.timeSeconds || 0) - (b.timeSeconds || 0);
    } else if (eType === 'pontuacao_tempo') {
      return (b.hitFactor || 0) - (a.hitFactor || 0);
    } else {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      const regA = registrations.find(r => r.id === a.registrationId);
      const regB = registrations.find(r => r.id === b.registrationId);
      if (regA && regB) {
        if ((regB.scoreX || 0) !== (regA.scoreX || 0)) {
          return (regB.scoreX || 0) - (regA.scoreX || 0);
        }
        if ((regB.scoreP10 || 0) !== (regA.scoreP10 || 0)) {
          return (regB.scoreP10 || 0) - (regA.scoreP10 || 0);
        }
        if ((regB.scoreP9 || 0) !== (regA.scoreP9 || 0)) {
          return (regB.scoreP9 || 0) - (regA.scoreP9 || 0);
        }
      }
      return 0;
    }
  };

  // Modalidades ativas com resultado na(s) etapa(s)
  let champModIds: string[] = [];
  if (currentChamp?.modalities) {
    if (Array.isArray(currentChamp.modalities)) {
      champModIds = currentChamp.modalities;
    } else if (typeof currentChamp.modalities === 'string') {
      try {
        champModIds = JSON.parse(currentChamp.modalities);
      } catch (_) {}
    }
  }
  const scopeStages = stages
    .filter(s => s.championshipId === selectedResultChampId)
    .filter(s => {
      if (selectedResultStageId === 'all') return true;
      if (selectedResultStageId === 'all_masculino') return (s.sexo || 'misto') === 'masculino';
      if (selectedResultStageId === 'all_feminino') return (s.sexo || 'misto') === 'feminino';
      if (selectedResultStageId === 'all_misto') return (s.sexo || 'misto') === 'misto';
      return s.id === selectedResultStageId;
    });
  const scopeStageIds = new Set(scopeStages.map(s => s.id));
  const scopeStageNums = new Set(scopeStages.map(s => s.stageNum));
  const scopedScores = stageScores.filter(sc => sc.championshipId === selectedResultChampId && scopeStageNums.has(sc.stageNum));
  const modalityIdsWithResults = new Set(scopedScores.map(sc => sc.modalityId).filter(Boolean));
  const modalityNamesWithResults = new Set(scopedScores.filter(sc => !sc.modalityId).map(sc => sc.modality));
  const usedModIds = new Set(
    registrations
      .filter(r => r.championshipId === selectedResultChampId && scopeStageIds.has(r.stageId))
      .map(r => r.modalityId)
  );
  const champModalities = modalities.filter(
    m => (modalityIdsWithResults.has(m.id) || modalityNamesWithResults.has(m.name)) && (champModIds.includes(m.id) || usedModIds.has(m.id))
  );

  const handleExportAllModalitiesPdf = async () => {
    if (!currentChamp || champModalities.length === 0) return;
    setIsExportingAllPdf(true);
    try {
      const isLandscape = Boolean(isAllOption);
      const sections: ModalityPdfSection[] = [];

      for (const mod of champModalities) {
        if (isAllOption) {
          // Lógica acumulada para esta modalidade (com descartes e fator de multiplicação)
          const consolidatedList = buildConsolidatedList(mod);

          const targetStageIds = targetStages.map(s => s.id);
          const stageModRegs = registrations.filter(
            r => r.championshipId === selectedResultChampId && r.modalityId === mod.id && targetStageIds.includes(r.stageId)
          );
          const { vPremiacaoAtleta } = computeRevenueBreakdown(currentChamp, stageModRegs);
          const todasEtapasPrize = computeTodasEtapasPrize(currentChamp, vPremiacaoAtleta);
          const modPrizeStats = mod.id ? prizeStats[mod.id] : undefined;
          const prizeForPos = (idx: number) => {
            if (modPrizeStats?.prizes && idx >= 0 && idx < modPrizeStats.prizes.length) return modPrizeStats.prizes[idx];
            return idx >= 0 && idx < todasEtapasPrize.prizes.length ? todasEtapasPrize.prizes[idx].value : 0;
          };
          const fmtBRL = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

          const headers = [
            'Pos',
            'Atleta',
            'Clube',
            ...targetStages.map(formatStageHeaderForExport),
            'Resultado Acumulado',
            'Desempates',
            'Premiação'
          ];

          const rows = consolidatedList.map((item, index) => {
            const prizeVal = prizeForPos(index);
            return [
              `${index + 1}º`,
              item.shooterName,
              item.clubName,
              ...targetStages.map(stg => formatStageCellForExport(item.stageCells[stg.stageNum])),
              mod.evaluationType === 'tempo'
                ? `${item.totalTime}s`
                : mod.evaluationType === 'pontuacao_tempo'
                ? `Fator ${item.hitFactor.toFixed(4)}`
                : `${item.totalScore} pts`,
              `X:${item.scoreX} • 10:${item.scoreP10} • 9:${item.scoreP9}`,
              prizeVal > 0 ? fmtBRL(prizeVal) : '-'
            ];
          });

          sections.push({
            modalityName: mod.name,
            headers,
            rows
          });
        } else {
          // Lógica de etapa individual para esta modalidade
          const filteredScores = stageScores.filter(score =>
            score.championshipId === selectedResultChampId &&
            score.stageNum === currentStage?.stageNum &&
            (score.modalityId ? score.modalityId === mod.id : score.modality === mod.name)
          );

          const athleteBestScoresMap: Record<string, StageScore> = {};
          for (const score of filteredScores) {
            const uId = score.userId || (score.shooterName ? score.shooterName.trim().toLowerCase() : 'unknown');
            const existing = athleteBestScoresMap[uId];
            if (!existing || compareScorePerformance(score, existing, mod.evaluationType) < 0) {
              athleteBestScoresMap[uId] = score;
            }
          }

          const sortedScores = Object.values(athleteBestScoresMap).sort((a, b) => compareScorePerformance(a, b, mod.evaluationType));

          const headers = [
            'Pos',
            'Medalha',
            'Atleta',
            'Clube',
            ...(mod.evaluationType !== 'pontuacao' ? ['Tempo'] : []),
            'Pontos',
            ...(mod.evaluationType === 'pontuacao_tempo' ? ['Fator'] : []),
            'Desempates'
          ];

          const rows = sortedScores.map((score, index) => {
            const reg = registrations.find(r => r.id === score.registrationId);
            const athleteMedal = getAthleteMedal(score.score);
            const medalha = athleteMedal === 'ouro' ? '🥇 Ouro' : athleteMedal === 'prata' ? '🥈 Prata' : athleteMedal === 'bronze' ? '🥉 Bronze' : '-';
            const atleta = score.shooterName;
            const clube = clubs.find(c => c.id === (users.find(u => u.id === score.userId)?.clubId))?.name || '-';
            const tempo = score.timeSeconds ? `${score.timeSeconds}s` : '-';
            const pontos = `${score.score}${reg && (reg.penalty || 0) > 0 ? ` (-${reg.penalty} pen)` : ''}`;
            const fator = score.hitFactor ? score.hitFactor.toFixed(4) : '-';
            const desempates = reg ? `X:${reg.scoreX || 0} • 10:${reg.scoreP10 || 0} • 9:${reg.scoreP9 || 0}` : '-';

            return [
              `${index + 1}º`,
              medalha,
              atleta,
              clube,
              ...(mod.evaluationType !== 'pontuacao' ? [tempo] : []),
              pontos,
              ...(mod.evaluationType === 'pontuacao_tempo' ? [fator] : []),
              desempates
            ];
          });

          sections.push({
            modalityName: mod.name,
            headers,
            rows
          });
        }
      }

      const pdfFilename = isAllOption
        ? `resultado_acumulado_todas_modalidades_${sanitizeSlug(currentChamp.title)}_${sanitizeSlug(stageTitle)}.pdf`
        : `resultado_todas_modalidades_${sanitizeSlug(currentChamp.title)}_${sanitizeSlug(stageTitle)}.pdf`;

      await exportAllModalitiesResultsToPdf({
        title: isAllOption ? 'Resultado Geral Acumulado — Todas as Modalidades' : 'Resultados da Competição — Todas as Modalidades',
        championshipTitle: currentChamp.title,
        stageTitle,
        sections,
        isLandscape
      }, pdfFilename);
    } catch (err) {
      console.error('Erro ao gerar PDF de todas as modalidades:', err);
    } finally {
      setIsExportingAllPdf(false);
    }
  };

  if (!selectedResultModalityId) {

    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedResultStageId(null)}
              className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 hover:text-blue-800 border border-blue-200 transition cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" strokeWidth={2.5} />
            </button>
            <div>
              <h3 className="font-display font-bold text-slate-900 text-base">Selecione a Modalidade</h3>
              <p className="text-xs text-slate-400">
                Campeonato: <strong className="text-slate-700">{currentChamp?.title}</strong> • {stageTitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportAllModalitiesPdf}
              disabled={isExportingAllPdf || champModalities.length === 0}
              className="bg-yellow-500 hover:bg-yellow-600 disabled:opacity-50 text-slate-950 font-bold text-xs py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
              title="Baixar arquivo PDF com todas as modalidades em um único arquivo"
            >
              {isExportingAllPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Gerando PDF...</span>
                </>
              ) : (
                <>
                  <FileText className="w-4 h-4" />
                  <span>Baixar PDF (Todas as Modalidades)</span>
                </>
              )}
            </button>
            <Activity className="w-5 h-5 text-blue-600 hidden sm:block" />
          </div>
        </div>

        {champModalities.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs space-y-3">
            <p>Nenhuma modalidade com resultado lançado {isAllOption ? 'nesta seleção' : 'nesta etapa'} ainda.</p>
            <button
              onClick={() => setSelectedResultStageId(null)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer"
            >
              Voltar às Etapas
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {champModalities.map((mod) => (
              <div
                key={mod.id}
                onClick={() => setSelectedResultModalityId(mod.id)}
                className="border border-slate-200 hover:border-blue-400 hover:bg-blue-50/5 rounded-xl p-4 transition duration-150 cursor-pointer space-y-2 flex flex-col justify-between"
              >
                <div>
                  <h4 className="font-bold text-slate-800 text-xs">{mod.name}</h4>
                  {mod.discipline && (
                    <p className="text-[10px] text-slate-400 mt-1">{mod.discipline}</p>
                  )}
                </div>
                <div className="text-[9px] font-mono text-slate-500 pt-2 border-t border-slate-100 space-y-1">
                  <div className="flex justify-between">
                    <span>Avaliação:</span>
                    <span className="font-bold text-slate-700 capitalize">
                      {mod.evaluationType === 'pontuacao' ? 'Pontos' : mod.evaluationType === 'tempo' ? 'Tempo' : 'Fator (Pontos/Tempo)'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Séries / Tiros:</span>
                    <span className="font-bold text-slate-700">
                      {mod.seriesCount} séries × {mod.shotsPerSeries} tiros
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 4. Com tudo selecionado: exibe a tabela de resultados (Individual ou Acumulada "Todas as Etapas")

  // --- Lógica para opção Acumulada "Todas as Etapas" ---
  if (isAllOption) {
    const consolidatedList = buildConsolidatedList(currentMod);

    // Premiação por colocação no acumulado "Todas as Etapas" — mesma fórmula
    // usada no modal de Premiação em ChampionshipsView.tsx (mantém alinhado
    // para não haver dois cálculos de prêmio divergentes no sistema).
    const targetStageIds = targetStages.map(s => s.id);
    const stageModRegs = registrations.filter(
      r => r.championshipId === selectedResultChampId && r.modalityId === currentMod?.id && targetStageIds.includes(r.stageId)
    );
    const { totalArrecadado, vPremiacaoAtleta } = computeRevenueBreakdown(currentChamp, stageModRegs);
    const todasEtapasPrize = computeTodasEtapasPrize(currentChamp, vPremiacaoAtleta);

    // Se temos estatísticas oficiais do endpoint de premiações (disponível para atletas), usa elas;
    // senão faz o fallback para o cálculo local a partir das registrations carregadas na sessão.
    const modPrizeStats = currentMod?.id ? prizeStats[currentMod.id] : undefined;
    const prizeForPosition = (index: number) => {
      if (modPrizeStats?.prizes && index >= 0 && index < modPrizeStats.prizes.length) {
        return modPrizeStats.prizes[index];
      }
      return index >= 0 && index < todasEtapasPrize.prizes.length ? todasEtapasPrize.prizes[index].value : 0;
    };
    const fmtBRL = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const handleExportConsolidatedExcel = () => {
      const headers = [
        'Pos',
        'Atleta',
        'Clube',
        ...targetStages.map(formatStageHeaderForExport),
        'Resultado Acumulado',
        'Desempates',
        'Premiação'
      ];
      const rows = consolidatedList.map((item, index) => {
        const prizeVal = prizeForPosition(index);
        return [
          `${index + 1}º`,
          item.shooterName,
          item.clubName,
          ...targetStages.map(stg => formatStageCellForExport(item.stageCells[stg.stageNum])),
          currentMod?.evaluationType === 'tempo'
            ? `${item.totalTime}s`
            : currentMod?.evaluationType === 'pontuacao_tempo'
            ? `Fator ${item.hitFactor.toFixed(4)}`
            : `${item.totalScore} pts`,
          `X:${item.scoreX} • 10:${item.scoreP10} • 9:${item.scoreP9}`,
          prizeVal > 0 ? fmtBRL(prizeVal) : '-'
        ];
      });

      const filename = `resultado_acumulado_${sanitizeSlug(currentChamp?.title || 'campeonato')}_${sanitizeSlug(currentMod?.name || 'modalidade')}.xls`;

      exportResultsToExcel({
        title: 'Resultado Geral Acumulado',
        championshipTitle: currentChamp?.title || 'Campeonato',
        stageTitle: stageTitle,
        modalityName: currentMod?.name || 'Modalidade',
        headers,
        rows
      }, filename);
    };

    const handleExportConsolidatedPdf = () => {
      const headers = [
        'Pos',
        'Atleta',
        'Clube',
        ...targetStages.map(formatStageHeaderForExport),
        'Resultado Acumulado',
        'Desempates',
        'Premiação'
      ];
      const rows = consolidatedList.map((item, index) => {
        const prizeVal = prizeForPosition(index);
        return [
          `${index + 1}º`,
          item.shooterName,
          item.clubName,
          ...targetStages.map(stg => formatStageCellForExport(item.stageCells[stg.stageNum])),
          currentMod?.evaluationType === 'tempo'
            ? `${item.totalTime}s`
            : currentMod?.evaluationType === 'pontuacao_tempo'
            ? `Fator ${item.hitFactor.toFixed(4)}`
            : `${item.totalScore} pts`,
          `X:${item.scoreX} • 10:${item.scoreP10} • 9:${item.scoreP9}`,
          prizeVal > 0 ? fmtBRL(prizeVal) : '-'
        ];
      });

      const pdfFilename = `resultado_acumulado_${sanitizeSlug(currentChamp?.title || 'campeonato')}_${sanitizeSlug(currentMod?.name || 'modalidade')}.pdf`;

      exportResultsToPdf({
        title: 'Resultado Geral Acumulado',
        championshipTitle: currentChamp?.title || 'Campeonato',
        stageTitle: stageTitle,
        modalityName: currentMod?.name || 'Modalidade',
        headers,
        rows,
        isLandscape: true
      }, pdfFilename);
    };

    const multipliedStages = targetStages.filter(
      stg => (scoringMeta.multipliersByStageNum[stg.stageNum] ?? 1) !== 1
    );
    const penultimateLabel = scoringMeta.penultimateStage
      ? (scoringMeta.penultimateStage.title || `${scoringMeta.penultimateStage.stageNum}ª Etapa`)
      : `${Math.max(1, scoringMeta.totalExpectedStages - 1)}ª Etapa`;

    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
        {/* Header / Breadcrumb navigation */}
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedResultModalityId(null)}
              className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 hover:text-blue-800 border border-blue-200 transition cursor-pointer"
              title="Voltar para modalidades"
            >
              <ArrowLeft className="w-5 h-5" strokeWidth={2.5} />
            </button>
            <div>
              <h3 className="font-display font-bold text-slate-900 text-base">Resultado Geral Acumulado</h3>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-450 mt-0.5">
                <span className="hover:underline cursor-pointer" onClick={() => { setSelectedResultChampId(null); setSelectedResultStageId(null); setSelectedResultModalityId(null); }}>{currentChamp?.title}</span>
                <span>/</span>
                <span className="hover:underline cursor-pointer font-bold text-blue-600" onClick={() => { setSelectedResultStageId(null); setSelectedResultModalityId(null); }}>{stageTitle}</span>
                <span>/</span>
                <span className="font-semibold text-slate-700">{currentMod?.name}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportConsolidatedExcel}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
              title="Exportar planilha formatada para Excel"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exportar Excel</span>
            </button>
            <button
              onClick={handleExportConsolidatedPdf}
              className="bg-yellow-500 hover:bg-yellow-600 text-slate-950 text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
              title="Baixar arquivo PDF da modalidade atual direto na pasta de downloads"
            >
              <FileText className="w-4 h-4" />
              <span>Baixar PDF (Esta Modalidade)</span>
            </button>
            <button
              onClick={handleExportAllModalitiesPdf}
              disabled={isExportingAllPdf}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
              title="Baixar arquivo PDF com todas as modalidades juntas"
            >
              {isExportingAllPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              <span>PDF (Todas as Modalidades)</span>
            </button>
            <button
              onClick={() => {
                setSelectedResultChampId(null);
                setSelectedResultStageId(null);
                setSelectedResultModalityId(null);
              }}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer"
            >
              Limpar Filtros
            </button>
          </div>
        </div>

        {/* Resumo das Regras de Descarte e Multiplicação */}
        {(scoringMeta.dropBestCount > 0 || scoringMeta.dropWorstCount > 0 || multipliedStages.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-[11px]">
            {scoringMeta.dropActive ? (
              <>
                <span className="font-bold text-slate-700">Regras de Apuração Ativas:</span>
                {scoringMeta.dropWorstCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 border border-orange-300 text-orange-700 font-bold">
                    <span>DESC −</span> {scoringMeta.dropWorstCount} {scoringMeta.dropWorstCount === 1 ? 'menor descartado' : 'menores descartados'}
                  </span>
                )}
                {scoringMeta.dropBestCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                    <span>DESC +</span> {scoringMeta.dropBestCount} {scoringMeta.dropBestCount === 1 ? 'maior descartado' : 'maiores descartados'}
                  </span>
                )}
                <span className="text-slate-500">
                  (da 1ª até {penultimateLabel}; ausências = 0 pts; notas excluídas não contam nos desempates X/10/9)
                </span>
              </>
            ) : (scoringMeta.dropBestCount > 0 || scoringMeta.dropWorstCount > 0) ? (
              <span className="text-slate-600">
                <strong>Descarte configurado</strong> ({scoringMeta.dropWorstCount} {scoringMeta.dropWorstCount === 1 ? 'menor' : 'menores'} / {scoringMeta.dropBestCount} {scoringMeta.dropBestCount === 1 ? 'maior' : 'maiores'}) — entrará em vigor após a homologação da <strong>{penultimateLabel}</strong>.
              </span>
            ) : null}

            {multipliedStages.map(stg => {
              const mult = scoringMeta.multipliersByStageNum[stg.stageNum] ?? 1;
              return (
                <span
                  key={stg.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold"
                >
                  {stg.title || `${stg.stageNum}ª Etapa`}: peso ×{mult}
                </span>
              );
            })}
          </div>
        )}

        {/* Results Table for All Stages */}
        {consolidatedList.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-xs">
            Nenhum resultado homologado para {stageTitle.toLowerCase()} nesta modalidade ainda.
          </div>
        ) : (
          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[300px] border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 shadow-2xs">
                <tr className="text-slate-500 font-mono text-[10px] uppercase">
                  <th className="py-3 px-2 text-center w-12 bg-slate-50">Pos</th>
                  <th className="py-3 px-2 bg-slate-50">Atleta</th>
                  <th className="py-3 px-2 text-center bg-slate-50">Clube</th>
                  {targetStages.map(stg => {
                    const mult = scoringMeta.multipliersByStageNum[stg.stageNum] ?? 1;
                    return (
                      <th key={stg.id} className="py-3 px-2 text-center font-mono bg-slate-50">
                        <div>{stg.title || `${stg.stageNum}ª ET`}</div>
                        {mult !== 1 && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 font-bold text-[9px]">
                            ×{mult}
                          </span>
                        )}
                      </th>
                    );
                  })}
                  <th className="py-3 px-2 text-right font-bold text-slate-800 bg-slate-50">Resultado Acumulado</th>
                  <th className="py-3 px-2 text-center w-24 bg-slate-50">Desempates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {consolidatedList.map((item, index) => {
                  return (
                    <tr key={item.userId || index} className="hover:bg-slate-50/50">
                      <td className="py-3 px-2 text-center font-bold font-mono">
                        {index === 0 ? (
                          <span className="inline-block bg-amber-100 text-amber-800 text-[10px] font-bold w-5 h-5 rounded-full leading-5 text-center">1º</span>
                        ) : index === 1 ? (
                          <span className="inline-block bg-slate-100 text-slate-800 text-[10px] font-bold w-5 h-5 rounded-full leading-5 text-center">2º</span>
                        ) : index === 2 ? (
                          <span className="inline-block bg-amber-50 text-amber-700 text-[10px] font-bold w-5 h-5 rounded-full leading-5 text-center">3º</span>
                        ) : (
                          `${index + 1}º`
                        )}
                      </td>
                      <td className="py-3 px-2 font-bold text-slate-800">
                        {item.shooterName}
                        {prizeForPosition(index) > 0 && (
                          <div className="text-[10px] font-bold text-emerald-600 mt-0.5">
                            Prêmio: {fmtBRL(prizeForPosition(index))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2 text-center text-slate-500 font-mono text-[10px]">
                        {item.clubName}
                      </td>
                      {targetStages.map(stg => {
                        const cell = item.stageCells[stg.stageNum];
                        if (cell?.dropped === 'best') {
                          return (
                            <td
                              key={stg.id}
                              className="py-2.5 px-2 text-center font-mono bg-amber-50/80"
                              title="Maior resultado descartado conforme regulamento (não computado na soma nem nos desempates)"
                            >
                              <span className="line-through font-semibold text-amber-700/80">
                                {cell.hasScore ? cell.rawScore : 0}
                              </span>
                              <div className="text-[8.5px] font-bold text-amber-600 leading-tight mt-0.5 whitespace-nowrap">DESC +</div>
                            </td>
                          );
                        }
                        if (cell?.dropped === 'worst') {
                          return (
                            <td
                              key={stg.id}
                              className="py-2.5 px-2 text-center font-mono bg-orange-50/90"
                              title={cell.hasScore ? 'Menor resultado descartado conforme regulamento (não computado na soma nem nos desempates)' : 'Ausência (0 pts) descartada como menor resultado'}
                            >
                              <span className="line-through font-semibold text-orange-700/80">
                                {cell.hasScore ? cell.rawScore : 0}
                              </span>
                              <div className="text-[8.5px] font-bold text-orange-600 leading-tight mt-0.5 whitespace-nowrap">DESC −</div>
                            </td>
                          );
                        }
                        if (cell?.hasScore && cell.multiplier !== 1) {
                          return (
                            <td
                              key={stg.id}
                              className="py-2.5 px-2 text-center font-mono bg-indigo-50/70"
                              title={`Nota ${cell.rawScore} × fator ${cell.multiplier} = ${cell.effectiveScore}`}
                            >
                              <span className="font-bold text-indigo-700">{cell.effectiveScore}</span>
                              <div className="text-[8.5px] font-semibold text-indigo-500 leading-tight mt-0.5">
                                {cell.rawScore}×{cell.multiplier}
                              </div>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={stg.id}
                            className="py-3 px-2 text-center font-mono font-semibold text-slate-600"
                            title={!cell?.hasScore && scoringMeta.dropActive && scoringMeta.droppableStageNums.includes(stg.stageNum) ? 'Ausente (0 pts)' : undefined}
                          >
                            {cell?.hasScore ? cell.rawScore : '-'}
                          </td>
                        );
                      })}
                      <td className="py-3 px-2 text-right font-bold font-mono text-blue-700">
                        {currentMod?.evaluationType === 'tempo'
                          ? `${item.totalTime}s`
                          : currentMod?.evaluationType === 'pontuacao_tempo'
                          ? `Fator ${item.hitFactor.toFixed(4)}`
                          : `${item.totalScore} pts`}
                      </td>
                      <td className="py-3 px-2 text-center text-slate-400 font-mono text-[10px]">
                        X:{item.scoreX} • 10:{item.scoreP10} • 9:{item.scoreP9}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // --- Lógica para Etapa Individual ---
  const filteredScores = stageScores.filter(score =>
    score.championshipId === selectedResultChampId &&
    score.stageNum === currentStage?.stageNum &&
    (score.modalityId ? score.modalityId === currentMod?.id : score.modality === currentMod?.name)
  );

  // Agrupamento por atleta único: Mantém apenas a melhor participação do atleta na etapa (Regra de Reinscrições)
  const bestScoresByAthlete: Record<string, StageScore> = {};
  for (const score of filteredScores) {
    const athleteKey = score.userId || (score.shooterName ? score.shooterName.trim().toLowerCase() : 'unknown');
    const currentBest = bestScoresByAthlete[athleteKey];
    if (!currentBest) {
      bestScoresByAthlete[athleteKey] = score;
    } else {
      if (compareScorePerformance(score, currentBest) < 0) {
        bestScoresByAthlete[athleteKey] = score;
      }
    }
  }

  const sortedScores = Object.values(bestScoresByAthlete).sort(compareScorePerformance);

  const goldMin = currentChamp?.pontuacaoMinimaAtletaOuro || 0;
  const silverMin = currentChamp?.pontuacaoMinimaAtletaPrata || 0;
  const bronzeMin = currentChamp?.pontuacaoMinimaAtletaBronze || 0;

  const getAthleteMedal = (scoreValue: number): 'ouro' | 'prata' | 'bronze' | null => {
    if (goldMin > 0 && scoreValue >= goldMin) return 'ouro';
    if (silverMin > 0 && (goldMin > 0 ? scoreValue < goldMin : true) && scoreValue >= silverMin) return 'prata';
    if (
      bronzeMin > 0 &&
      (silverMin > 0 ? scoreValue < silverMin : goldMin > 0 ? scoreValue < goldMin : true) &&
      scoreValue >= bronzeMin
    ) return 'bronze';
    return null;
  };

  let finalScores = [...sortedScores];
  if (selectedMedalFilter === 'ouro' && goldMin > 0) {
    finalScores = finalScores.filter(s => getAthleteMedal(s.score) === 'ouro');
  } else if (selectedMedalFilter === 'prata' && silverMin > 0) {
    finalScores = finalScores.filter(s => getAthleteMedal(s.score) === 'prata');
  } else if (selectedMedalFilter === 'bronze' && bronzeMin > 0) {
    finalScores = finalScores.filter(s => getAthleteMedal(s.score) === 'bronze');
  }

  const handleExportStageExcel = () => {
    const medalLabel = selectedMedalFilter === 'ouro'
      ? 'Categoria Ouro'
      : selectedMedalFilter === 'prata'
      ? 'Categoria Prata'
      : selectedMedalFilter === 'bronze'
      ? 'Categoria Bronze'
      : 'Classificação Geral';

    const headers = [
      'Pos',
      'Medalha',
      'Atleta',
      'Clube',
      ...(currentMod?.evaluationType !== 'pontuacao' ? ['Tempo'] : []),
      'Pontos',
      ...(currentMod?.evaluationType === 'pontuacao_tempo' ? ['Fator'] : []),
      'Desempates'
    ];

    const rows = finalScores.map((score, index) => {
      const reg = registrations.find(r => r.id === score.registrationId);
      const overallIndex = sortedScores.findIndex(s => s.id === score.id);
      const displayPosIndex = selectedMedalFilter === 'geral' ? overallIndex : index;
      const athleteMedal = getAthleteMedal(score.score);
      const medalha = athleteMedal === 'ouro' ? '🥇 Ouro' : athleteMedal === 'prata' ? '🥈 Prata' : athleteMedal === 'bronze' ? '🥉 Bronze' : '-';
      const atleta = score.shooterName;
      const clube = clubs.find(c => c.id === (users.find(u => u.id === score.userId)?.clubId))?.name || '-';
      const tempo = score.timeSeconds ? `${score.timeSeconds}s` : '-';
      const pontos = `${score.score}${reg && (reg.penalty || 0) > 0 ? ` (-${reg.penalty} pen)` : ''}`;
      const fator = score.hitFactor ? score.hitFactor.toFixed(4) : '-';
      const desempates = reg ? `X:${reg.scoreX || 0} • 10:${reg.scoreP10 || 0} • 9:${reg.scoreP9 || 0}` : '-';

      return [
        `${displayPosIndex + 1}º`,
        medalha,
        atleta,
        clube,
        ...(currentMod?.evaluationType !== 'pontuacao' ? [tempo] : []),
        pontos,
        ...(currentMod?.evaluationType === 'pontuacao_tempo' ? [fator] : []),
        desempates
      ];
    });

    const slug = (str: string) => str.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 35);
    const filename = `resultado_${sanitizeSlug(currentChamp?.title || 'campeonato')}_${sanitizeSlug(currentStage?.title || 'etapa')}_${sanitizeSlug(currentMod?.name || 'modalidade')}.xls`;

    exportResultsToExcel({
      title: 'Resultados da Competição',
      championshipTitle: currentChamp?.title || 'Campeonato',
      stageTitle: currentStage?.title || `Etapa ${currentStage?.stageNum}`,
      modalityName: currentMod?.name || 'Modalidade',
      categoryFilter: medalLabel,
      headers,
      rows
    }, filename);
  };

  const handleExportStagePdf = () => {
    const medalLabel = selectedMedalFilter === 'ouro'
      ? 'Categoria Ouro'
      : selectedMedalFilter === 'prata'
      ? 'Categoria Prata'
      : selectedMedalFilter === 'bronze'
      ? 'Categoria Bronze'
      : 'Classificação Geral';

    const headers = [
      'Pos',
      'Medalha',
      'Atleta',
      'Clube',
      ...(currentMod?.evaluationType !== 'pontuacao' ? ['Tempo'] : []),
      'Pontos',
      ...(currentMod?.evaluationType === 'pontuacao_tempo' ? ['Fator'] : []),
      'Desempates'
    ];

    const rows = finalScores.map((score, index) => {
      const reg = registrations.find(r => r.id === score.registrationId);
      const overallIndex = sortedScores.findIndex(s => s.id === score.id);
      const displayPosIndex = selectedMedalFilter === 'geral' ? overallIndex : index;
      const athleteMedal = getAthleteMedal(score.score);
      const medalha = athleteMedal === 'ouro' ? '🥇 Ouro' : athleteMedal === 'prata' ? '🥈 Prata' : athleteMedal === 'bronze' ? '🥉 Bronze' : '-';
      const atleta = score.shooterName;
      const clube = clubs.find(c => c.id === (users.find(u => u.id === score.userId)?.clubId))?.name || '-';
      const tempo = score.timeSeconds ? `${score.timeSeconds}s` : '-';
      const pontos = `${score.score}${reg && (reg.penalty || 0) > 0 ? ` (-${reg.penalty} pen)` : ''}`;
      const fator = score.hitFactor ? score.hitFactor.toFixed(4) : '-';
      const desempates = reg ? `X:${reg.scoreX || 0} • 10:${reg.scoreP10 || 0} • 9:${reg.scoreP9 || 0}` : '-';

      return [
        `${displayPosIndex + 1}º`,
        medalha,
        atleta,
        clube,
        ...(currentMod?.evaluationType !== 'pontuacao' ? [tempo] : []),
        pontos,
        ...(currentMod?.evaluationType === 'pontuacao_tempo' ? [fator] : []),
        desempates
      ];
    });

    const pdfFilename = `resultado_${sanitizeSlug(currentChamp?.title || 'campeonato')}_${sanitizeSlug(currentStage?.title || 'etapa')}_${sanitizeSlug(currentMod?.name || 'modalidade')}.pdf`;

    exportResultsToPdf({
      title: 'Resultados da Competição',
      championshipTitle: currentChamp?.title || 'Campeonato',
      stageTitle: currentStage?.title || `Etapa ${currentStage?.stageNum}`,
      modalityName: currentMod?.name || 'Modalidade',
      categoryFilter: medalLabel,
      headers,
      rows,
      isLandscape: false
    }, pdfFilename);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      {/* Header / Breadcrumb navigation */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSelectedResultModalityId(null)}
            className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 hover:text-blue-800 border border-blue-200 transition cursor-pointer"
            title="Voltar para modalidades"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2.5} />
          </button>
          <div>
            <h3 className="font-display font-bold text-slate-900 text-base">Resultados da Competição</h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-450 mt-0.5">
              <span className="hover:underline cursor-pointer" onClick={() => { setSelectedResultChampId(null); setSelectedResultStageId(null); setSelectedResultModalityId(null); }}>{currentChamp?.title}</span>
              <span>/</span>
              <span className="hover:underline cursor-pointer" onClick={() => { setSelectedResultStageId(null); setSelectedResultModalityId(null); }}>{currentStage?.title || `Etapa ${currentStage?.stageNum}`}</span>
              <span>/</span>
              <span className="font-semibold text-slate-700">{currentMod?.name}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportStageExcel}
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
            title="Exportar planilha formatada para Excel"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Exportar Excel</span>
          </button>
          <button
            onClick={handleExportStagePdf}
            className="bg-yellow-500 hover:bg-yellow-600 text-slate-950 text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
            title="Baixar arquivo PDF da modalidade atual direto na pasta de downloads"
          >
            <FileText className="w-4 h-4" />
            <span>Baixar PDF (Esta Modalidade)</span>
          </button>
          <button
            onClick={handleExportAllModalitiesPdf}
            disabled={isExportingAllPdf}
            className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
            title="Baixar arquivo PDF com todas as modalidades juntas"
          >
            {isExportingAllPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
            <span>PDF (Todas as Modalidades)</span>
          </button>
          <button
            onClick={() => {
              setSelectedResultChampId(null);
              setSelectedResultStageId(null);
              setSelectedResultModalityId(null);
            }}
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] px-3 py-1.5 rounded-xl font-bold transition cursor-pointer"
          >
            Limpar Filtros
          </button>
        </div>
      </div>

      {/* Filtros de Medalhas / Índices de Pontuação */}
      {(goldMin > 0 || silverMin > 0 || bronzeMin > 0) && (
        <div className="flex flex-wrap gap-2 items-center bg-slate-50/60 p-3 rounded-xl border border-slate-150">
          <span className="text-[10px] uppercase font-bold text-slate-450 tracking-wider mr-1">Filtrar por Medalha:</span>
          <button
            onClick={() => setSelectedMedalFilter('geral')}
            className={`text-[10px] font-bold px-3 py-1.5 rounded-lg transition border cursor-pointer ${
              selectedMedalFilter === 'geral'
                ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                : 'bg-white border-slate-200 text-slate-650 hover:bg-slate-50'
            }`}
          >
            Classificação Geral
          </button>
          {goldMin > 0 && (
            <button
              onClick={() => setSelectedMedalFilter('ouro')}
              className={`text-[10px] font-bold px-3 py-1.5 rounded-lg transition border cursor-pointer flex items-center gap-1 ${
                selectedMedalFilter === 'ouro'
                  ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
                  : 'bg-white border-slate-200 text-slate-650 hover:bg-slate-50'
              }`}
            >
              🥇 Ouro (≥ {goldMin} pts)
            </button>
          )}
          {silverMin > 0 && (
            <button
              onClick={() => setSelectedMedalFilter('prata')}
              className={`text-[10px] font-bold px-3 py-1.5 rounded-lg transition border cursor-pointer flex items-center gap-1 ${
                selectedMedalFilter === 'prata'
                  ? 'bg-slate-400 border-slate-400 text-white shadow-xs'
                  : 'bg-white border-slate-200 text-slate-650 hover:bg-slate-50'
              }`}
            >
              🥈 Prata (≥ {silverMin} pts)
            </button>
          )}
          {bronzeMin > 0 && (
            <button
              onClick={() => setSelectedMedalFilter('bronze')}
              className={`text-[10px] font-bold px-3 py-1.5 rounded-lg transition border cursor-pointer flex items-center gap-1 ${
                selectedMedalFilter === 'bronze'
                  ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                  : 'bg-white border-slate-200 text-slate-650 hover:bg-slate-50'
              }`}
            >
              🥉 Bronze (≥ {bronzeMin} pts)
            </button>
          )}
        </div>
      )}

      {/* Results Table */}
      {finalScores.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-xs">
          {selectedMedalFilter !== 'geral'
            ? `Nenhum atleta atingiu a pontuação mínima para a categoria ${
                selectedMedalFilter === 'ouro' ? 'Ouro' : selectedMedalFilter === 'prata' ? 'Prata' : 'Bronze'
              } nesta etapa.`
            : 'Nenhum resultado homologado para este campeonato, etapa e modalidade ainda.'}
        </div>
      ) : (
        <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[300px] border border-slate-200 rounded-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 shadow-2xs">
              <tr className="text-slate-500 font-mono text-[10px] uppercase">
                <th className="py-3 px-2 text-center w-12 bg-slate-50">Pos</th>
                <th className="py-3 px-2 bg-slate-50">Atleta</th>
                <th className="py-3 px-2 text-center bg-slate-50">Clube</th>
                {currentMod?.evaluationType !== 'pontuacao' && (
                  <th className="py-3 px-2 text-right bg-slate-50">Tempo</th>
                )}
                <th className="py-3 px-2 text-right bg-slate-50">Pontos</th>
                {currentMod?.evaluationType === 'pontuacao_tempo' && (
                  <th className="py-3 px-2 text-right bg-slate-50">Fator</th>
                )}
                <th className="py-3 px-2 text-center w-24 bg-slate-50">Desempates</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {finalScores.map((score, index) => {
                const reg = registrations.find(r => r.id === score.registrationId);
                const overallIndex = sortedScores.findIndex(s => s.id === score.id);
                const displayPosIndex = selectedMedalFilter === 'geral' ? overallIndex : index;
                const athleteMedal = getAthleteMedal(score.score);
                return (
                  <tr key={score.id} className="hover:bg-slate-50/50">
                    <td className="py-3 px-2 text-center font-bold font-mono">
                      {displayPosIndex === 0 ? (
                        <span className="inline-block bg-amber-100 text-amber-800 text-[10px] font-bold w-5 h-5 rounded-full leading-5 text-center">1º</span>
                      ) : displayPosIndex === 1 ? (
                        <span className="inline-block bg-slate-100 text-slate-800 text-[10px] font-bold w-5 h-5 rounded-full leading-5 text-center">2º</span>
                      ) : displayPosIndex === 2 ? (
                        <span className="inline-block bg-amber-50 text-amber-700 text-[10px] font-bold w-5 h-5 rounded-full leading-5 text-center">3º</span>
                      ) : (
                        `${displayPosIndex + 1}º`
                      )}
                    </td>
                    <td className="py-3 px-2 font-bold text-slate-800">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{score.shooterName}</span>
                        {athleteMedal === 'ouro' && (
                          <span className="inline-flex items-center bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full select-none" title="Índice Ouro">
                            🥇 Ouro
                          </span>
                        )}
                        {athleteMedal === 'prata' && (
                          <span className="inline-flex items-center bg-slate-50 text-slate-800 border border-slate-200 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full select-none" title="Índice Prata">
                            🥈 Prata
                          </span>
                        )}
                        {athleteMedal === 'bronze' && (
                          <span className="inline-flex items-center bg-amber-50/50 text-amber-950 border border-amber-250 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full select-none" title="Índice Bronze">
                            🥉 Bronze
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-2 text-center text-slate-500 font-mono text-[10px]">
                      {clubs.find(c => c.id === (users.find(u => u.id === score.userId)?.clubId))?.name || '-'}
                    </td>
                    {currentMod?.evaluationType !== 'pontuacao' && (
                      <td className="py-3 px-2 text-right font-mono">{score.timeSeconds ? `${score.timeSeconds}s` : '-'}</td>
                    )}
                    <td className="py-3 px-2 text-right font-bold font-mono text-slate-850">
                      <span>{score.score}</span>
                      {reg && (reg.penalty || 0) > 0 && (
                        <span className="block text-[8.5px] font-normal text-red-500 font-sans" title={`Penalidade de ${reg.penalty} pts deduzida`}>
                          (-{reg.penalty} pen)
                        </span>
                      )}
                    </td>
                    {currentMod?.evaluationType === 'pontuacao_tempo' && (
                      <td className="py-3 px-2 text-right font-bold font-mono text-emerald-600">{score.hitFactor ? score.hitFactor.toFixed(4) : '-'}</td>
                    )}
                    <td className="py-3 px-2 text-center text-slate-400 font-mono text-[10px]">
                      {reg ? `X:${reg.scoreX || 0} • 10:${reg.scoreP10 || 0} • 9:${reg.scoreP9 || 0}` : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
