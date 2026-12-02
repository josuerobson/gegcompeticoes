// Regra oficial de apuração acumulada de campeonatos (G&G Competições):
// 1. O campeonato define a quantidade total de etapas (qtdEtapasConsideradas / stagesCount),
//    a quantidade de piores resultados a descartar (qtdPioresDescartar) e a quantidade de
//    melhores resultados a descartar (qtdMelhoresDescartar).
// 2. O descarte entra em vigor a partir da homologação da penúltima etapa (homologarResultado === 'sim'),
//    aplicando-se exclusivamente às etapas da penúltima para trás (etapas 1 .. N-1).
// 3. Etapas sem participação (ausência) dentro do bloco descartável contam como pontuação 0 e entram
//    como piores resultados. Se o atleta participou de apenas 1 etapa nesse bloco e há descarte de
//    1 melhor, essa nota é eliminada e ele fica apenas com a última etapa multiplicada.
// 4. Os critérios de desempate (X, 10, 9) das etapas descartadas NÃO entram na somatória acumulada.
// 5. Na última etapa (e em qualquer etapa configurada com fatorMultiplicacaoResultados != 1),
//    aplica-se o fator de multiplicação sobre a nota da etapa, sem sujeitá-la ao descarte.

export interface ScoringChampionshipConfig {
  stagesCount?: number;
  qtdEtapasConsideradas?: number;
  qtdPioresDescartar?: number;
  qtdMelhoresDescartar?: number;
}

export interface ScoringStageInfo {
  id?: string;
  stageNum: number;
  title?: string;
  homologarResultado?: 'sim' | 'nao' | string;
  fatorMultiplicacaoResultados?: number;
}

export interface AthleteStageScoreEntry {
  stageNum: number;
  score: number;
  timeSeconds?: number;
  hitFactor?: number;
  scoreX?: number;
  scoreP10?: number;
  scoreP9?: number;
}

export type StageDropReason = 'best' | 'worst' | null;

export interface ComputedStageCell {
  stageNum: number;
  hasScore: boolean;
  rawScore: number;
  multiplier: number;
  effectiveScore: number;
  timeSeconds: number;
  hitFactor: number;
  scoreX: number;
  scoreP10: number;
  scoreP9: number;
  dropped: StageDropReason;
  isFinalStage: boolean;
}

export interface ChampionshipScoringMeta {
  totalExpectedStages: number;
  sortedStages: ScoringStageInfo[];
  penultimateStage: ScoringStageInfo | null;
  finalStage: ScoringStageInfo | null;
  droppableStageNums: number[];
  isPenultimateHomologated: boolean;
  dropBestCount: number;
  dropWorstCount: number;
  dropActive: boolean;
  multipliersByStageNum: Record<number, number>;
  hasAnyMultiplier: boolean;
}

export interface AthleteAccumulatedScoreResult {
  totalScore: number;
  totalTime: number;
  hitFactor: number;
  scoreX: number;
  scoreP10: number;
  scoreP9: number;
  stageCells: Record<number, ComputedStageCell>;
  droppedBestStageNums: number[];
  droppedWorstStageNums: number[];
}

const isStageHomologated = (stage: ScoringStageInfo | null | undefined): boolean =>
  Boolean(stage && String(stage.homologarResultado || '').trim().toLowerCase() === 'sim');

const roundScore = (value: number): number => Number(value.toFixed(2));

export function getChampionshipScoringMeta(
  championship: ScoringChampionshipConfig | null | undefined,
  targetStages: ScoringStageInfo[]
): ChampionshipScoringMeta {
  const sortedStages = [...targetStages].sort((a, b) => a.stageNum - b.stageNum);
  const configuredCount = Math.max(
    0,
    Math.floor(Number(championship?.qtdEtapasConsideradas) || Number(championship?.stagesCount) || 0)
  );
  const totalExpectedStages = Math.max(configuredCount, sortedStages.length);

  const dropBestCount = Math.max(0, Math.floor(Number(championship?.qtdMelhoresDescartar) || 0));
  const dropWorstCount = Math.max(0, Math.floor(Number(championship?.qtdPioresDescartar) || 0));

  let penultimateStage: ScoringStageInfo | null = null;
  let finalStage: ScoringStageInfo | null = null;
  let droppableStages: ScoringStageInfo[] = [];

  if (totalExpectedStages >= 2 && sortedStages.length > 0) {
    if (sortedStages.length >= totalExpectedStages) {
      penultimateStage = sortedStages[totalExpectedStages - 2] || null;
      finalStage = sortedStages[totalExpectedStages - 1] || null;
      droppableStages = sortedStages.slice(0, totalExpectedStages - 1);
    } else {
      finalStage = sortedStages.find(s => s.stageNum === totalExpectedStages) || null;
      penultimateStage =
        sortedStages.find(s => s.stageNum === totalExpectedStages - 1) ||
        (sortedStages.length === totalExpectedStages - 1 && !finalStage
          ? sortedStages[sortedStages.length - 1]
          : null);
      if (penultimateStage) {
        const penNum = penultimateStage.stageNum;
        const finNum = finalStage?.stageNum;
        droppableStages = sortedStages.filter(
          s => s.stageNum <= penNum && (finNum === undefined || s.stageNum !== finNum)
        );
      }
    }
  }

  const isPenultimateHomologated = isStageHomologated(penultimateStage) || isStageHomologated(finalStage);
  const dropActive =
    isPenultimateHomologated &&
    (dropBestCount > 0 || dropWorstCount > 0) &&
    droppableStages.length > 0;

  const multipliersByStageNum: Record<number, number> = {};
  let hasAnyMultiplier = false;
  for (const stg of sortedStages) {
    const rawFactor = Number(stg.fatorMultiplicacaoResultados);
    const factor = Number.isFinite(rawFactor) && rawFactor > 0 ? rawFactor : 1;
    multipliersByStageNum[stg.stageNum] = factor;
    if (factor !== 1) hasAnyMultiplier = true;
  }

  return {
    totalExpectedStages,
    sortedStages,
    penultimateStage,
    finalStage,
    droppableStageNums: droppableStages.map(s => s.stageNum),
    isPenultimateHomologated,
    dropBestCount,
    dropWorstCount,
    dropActive,
    multipliersByStageNum,
    hasAnyMultiplier,
  };
}

export function computeAthleteAccumulatedScore(
  meta: ChampionshipScoringMeta,
  athleteStageMap: Record<number, AthleteStageScoreEntry>,
  evaluationType?: string
): AthleteAccumulatedScoreResult {
  const evalType = evaluationType || 'pontuacao';
  const droppedMap: Record<number, StageDropReason> = {};
  const droppedBestStageNums: number[] = [];
  const droppedWorstStageNums: number[] = [];

  if (meta.dropActive && meta.droppableStageNums.length > 0) {
    interface DroppableEntry {
      stageNum: number;
      hasScore: boolean;
      rawScore: number;
      timeSeconds: number;
      hitFactor: number;
      scoreX: number;
      scoreP10: number;
      scoreP9: number;
    }

    const entries: DroppableEntry[] = meta.droppableStageNums.map(stageNum => {
      const s = athleteStageMap[stageNum];
      if (!s) {
        return {
          stageNum,
          hasScore: false,
          rawScore: 0,
          timeSeconds: Number.POSITIVE_INFINITY,
          hitFactor: 0,
          scoreX: 0,
          scoreP10: 0,
          scoreP9: 0,
        };
      }
      return {
        stageNum,
        hasScore: true,
        rawScore: Number(s.score) || 0,
        timeSeconds: Number(s.timeSeconds) || 0,
        hitFactor: Number(s.hitFactor) || 0,
        scoreX: Number(s.scoreX) || 0,
        scoreP10: Number(s.scoreP10) || 0,
        scoreP9: Number(s.scoreP9) || 0,
      };
    });

    // Ordenar do PIOR para o MELHOR desempenho
    entries.sort((a, b) => {
      if (evalType === 'tempo') {
        if (a.hasScore !== b.hasScore) return a.hasScore ? 1 : -1;
        if (a.timeSeconds !== b.timeSeconds) return b.timeSeconds - a.timeSeconds;
        return a.stageNum - b.stageNum;
      }
      if (evalType === 'pontuacao_tempo') {
        if (a.hasScore !== b.hasScore) return a.hasScore ? 1 : -1;
        if (a.hitFactor !== b.hitFactor) return a.hitFactor - b.hitFactor;
        if (a.rawScore !== b.rawScore) return a.rawScore - b.rawScore;
        return a.stageNum - b.stageNum;
      }
      // Padrão: pontuacao (maior é melhor; ausência = 0 e fica antes de 0 real)
      if (a.rawScore !== b.rawScore) return a.rawScore - b.rawScore;
      if (a.hasScore !== b.hasScore) return a.hasScore ? 1 : -1;
      if (a.scoreX !== b.scoreX) return a.scoreX - b.scoreX;
      if (a.scoreP10 !== b.scoreP10) return a.scoreP10 - b.scoreP10;
      if (a.scoreP9 !== b.scoreP9) return a.scoreP9 - b.scoreP9;
      return a.stageNum - b.stageNum;
    });

    const totalDroppable = entries.length;
    const actualDropWorst = Math.min(meta.dropWorstCount, totalDroppable);
    for (let i = 0; i < actualDropWorst; i++) {
      const stgNum = entries[i].stageNum;
      droppedMap[stgNum] = 'worst';
      droppedWorstStageNums.push(stgNum);
    }

    const remainingAfterWorst = totalDroppable - actualDropWorst;
    const actualDropBest = Math.min(meta.dropBestCount, remainingAfterWorst);
    for (let i = totalDroppable - actualDropBest; i < totalDroppable; i++) {
      const stgNum = entries[i].stageNum;
      droppedMap[stgNum] = 'best';
      droppedBestStageNums.push(stgNum);
    }
  }

  // Coleta todos os stageNums relevantes (etapas cadastradas + eventuais scores fora do range)
  const allStageNums = new Set<number>();
  for (const stg of meta.sortedStages) allStageNums.add(stg.stageNum);
  for (const key of Object.keys(athleteStageMap)) allStageNums.add(Number(key));

  const stageCells: Record<number, ComputedStageCell> = {};
  let totalScore = 0;
  let totalTime = 0;
  let maxHitFactor = 0;
  let totalScoreX = 0;
  let totalScoreP10 = 0;
  let totalScoreP9 = 0;

  for (const stageNum of allStageNums) {
    const s = athleteStageMap[stageNum];
    const hasScore = Boolean(s);
    const rawScore = hasScore ? (Number(s.score) || 0) : 0;
    const multiplier = meta.multipliersByStageNum[stageNum] ?? 1;
    const dropped: StageDropReason = droppedMap[stageNum] ?? null;
    const isFinalStage = Boolean(meta.finalStage && meta.finalStage.stageNum === stageNum);

    const effectiveScore = dropped ? 0 : roundScore(rawScore * multiplier);
    const timeSeconds = hasScore ? (Number(s.timeSeconds) || 0) : 0;
    const hitFactor = hasScore ? (Number(s.hitFactor) || 0) : 0;
    const scoreX = hasScore ? (Number(s.scoreX) || 0) : 0;
    const scoreP10 = hasScore ? (Number(s.scoreP10) || 0) : 0;
    const scoreP9 = hasScore ? (Number(s.scoreP9) || 0) : 0;

    stageCells[stageNum] = {
      stageNum,
      hasScore,
      rawScore,
      multiplier,
      effectiveScore,
      timeSeconds,
      hitFactor,
      scoreX,
      scoreP10,
      scoreP9,
      dropped,
      isFinalStage,
    };

    if (!dropped && hasScore) {
      totalScore += effectiveScore;
      totalTime += timeSeconds;
      if (hitFactor > 0) {
        maxHitFactor = Math.max(maxHitFactor, roundScore(hitFactor * multiplier));
      }
      totalScoreX += scoreX;
      totalScoreP10 += scoreP10;
      totalScoreP9 += scoreP9;
    }
  }

  return {
    totalScore: roundScore(totalScore),
    totalTime: roundScore(totalTime),
    hitFactor: maxHitFactor,
    scoreX: totalScoreX,
    scoreP10: totalScoreP10,
    scoreP9: totalScoreP9,
    stageCells,
    droppedBestStageNums,
    droppedWorstStageNums,
  };
}

export function formatStageCellForExport(cell: ComputedStageCell | undefined): string | number {
  if (!cell) return '-';
  if (cell.dropped === 'best') {
    return `${cell.hasScore ? cell.rawScore : 0} (desc +)`;
  }
  if (cell.dropped === 'worst') {
    return `${cell.hasScore ? cell.rawScore : 0} (desc -)`;
  }
  if (!cell.hasScore) return '-';
  if (cell.multiplier !== 1) {
    return `${cell.effectiveScore} (${cell.rawScore}×${cell.multiplier})`;
  }
  return cell.rawScore;
}
