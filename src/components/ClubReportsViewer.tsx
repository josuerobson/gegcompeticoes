import React, { useState, useMemo, useEffect } from 'react';
import { Calendar, Users, Filter, Download, Loader2, CheckCircle, ShieldAlert, FileSpreadsheet, Search, X, FileText, AlertTriangle, MessageCircle, Copy, Check } from 'lucide-react';
import { downloadPdfFromHtml, downloadMultiSectionPdfFromHtml, sanitizePdfFilename } from '../utils/pdfDownloader';
import { exportClubHabitualitiesSummaryToExcel, exportClubHabitualitiesCompleteToExcel, exportIndividualHabitualityToExcel, formatExitAndDuration, WeaponHabitualitySummary } from '../utils/habitualitiesExport';
import { downloadCsv } from '../utils/financeReports';
import { formatDisplayDate } from '../utils/dateUtils';
import { normalizeSearchText, resolveWeaponSerial } from '../utils/textSearch';
import { User, Club, TrainingSession, Registration, StageScore, Stage, Championship, Weapon, Modality } from '../types';

const MIN_HABITUALITIES_PER_WEAPON = 8;
const INVALID_WEAPON_CODES = new Set(['S/N', 'N/A', 'SN', '-', '--', '—']);

function normalizeWeaponCode(value?: string | null): string {
  const cleaned = (value || '').trim().toUpperCase();
  if (!cleaned || INVALID_WEAPON_CODES.has(cleaned)) return '';
  return cleaned;
}

function formatWhatsAppPhone(raw?: string | null): string | null {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits || digits.length < 10) return null;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

interface ClubReportsViewerProps {
  currentUser: User | null;
  clubs: Club[];
  users: User[];
  trainings?: TrainingSession[];
  registrations: Registration[];
  stageScores: StageScore[];
  stages: Stage[];
  championships: Championship[];
  weapons: Weapon[];
  modalities: Modality[];
}

interface HabitualityItem {
  id: string;
  rawDate: Date;
  dateFormatted: string;
  timeFormatted: string;
  exitTimeFormatted?: string;
  durationFormatted?: string;
  eventType: 'Treinamento' | 'Competição';
  eventName: string;
  modality: string;
  stageNum?: number;
  score: number | string;
  weaponId?: string;
  weaponClass: string;
  model: string;
  weaponNumber: string;
  manufacturer: string;
  caliber: string;
  permissionStatus: string;
  sigma: string;
  shotsCount: number;
  weaponOwnerText: string;
  ammoOwnerText: string;
}

export default function ClubReportsViewer({
  currentUser,
  clubs,
  users,
  trainings,
  registrations,
  stageScores,
  stages,
  championships,
  weapons,
  modalities,
}: ClubReportsViewerProps) {
  const [activeTab, setActiveTab] = useState<'global_habitualidade' | 'individual'>('global_habitualidade');

  // Resolved Club
  const currentClub = useMemo(() => {
    if (currentUser?.clubId) {
      const found = clubs.find(c => c.id === currentUser.clubId);
      if (found) return found;
    }
    return clubs.find(c => c.id === 'club_aranas') || clubs[0];
  }, [clubs, currentUser?.clubId]);

  // Date filters (default: last 12 months)
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split('T')[0]);

  // Global filters
  const [onlyWithActivities, setOnlyWithActivities] = useState(false);
  const [onlyWithoutActivities, setOnlyWithoutActivities] = useState(false);
  const [onlyPendingWeapons, setOnlyPendingWeapons] = useState(false);
  const [expandedWeaponRows, setExpandedWeaponRows] = useState<Record<string, boolean>>({});
  const [copiedAthleteId, setCopiedAthleteId] = useState<string | null>(null);
  const [athleteSearchQuery, setAthleteSearchQuery] = useState('');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState('');

  // Individual declaration state
  const [selectedAthleteId, setSelectedAthleteId] = useState('');
  const [declarationType, setDeclarationType] = useState<'habitualidade' | 'filiacao'>('habitualidade');

  const [loadedTrainings, setLoadedTrainings] = useState<TrainingSession[]>(trainings || []);

  useEffect(() => {
    if (trainings && trainings.length > 0) {
      setLoadedTrainings(trainings);
      return;
    }
    const loadTrainings = async () => {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('gg_token') : null;
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (currentUser?.id) headers['x-user-id'] = currentUser.id;
        const res = await fetch('/api/trainings?all=true', {
          headers: Object.keys(headers).length > 0 ? headers : undefined
        });
        if (res.ok) {
          const data = await res.json();
          setLoadedTrainings(data.trainings || []);
        }
      } catch (e) {
        console.error('Error fetching trainings for reports:', e);
      }
    };
    loadTrainings();
  }, [trainings, currentUser?.id]);

  // All athletes belonging to current club (unfiltered total)
  const allClubAthletes = useMemo(() => {
    return users.filter(u => {
      return u.clubId === currentClub?.id || (!u.clubId && currentClub?.id === 'club_aranas');
    }).sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));
  }, [users, currentClub?.id]);

  // Athletes filtered by athleteSearchQuery (busca por Nome sem acento ou CPF com/sem pontuação ou CR)
  const clubAthletes = useMemo(() => {
    if (!athleteSearchQuery.trim()) return allClubAthletes;
    const qClean = normalizeSearchText(athleteSearchQuery.trim());
    const qDigits = athleteSearchQuery.replace(/\D/g, '');

    return allClubAthletes.filter(u => {
      const nameMatch = normalizeSearchText(u.fullName).includes(qClean);
      const crMatch = normalizeSearchText(u.crNumber).includes(qClean);
      const crDigitsMatch = qDigits.length >= 3 && (u.crNumber || '').replace(/\D/g, '').includes(qDigits);
      const cpfRawMatch = (u.cpf || '').toLowerCase().includes(qClean);
      const cpfDigitsMatch = qDigits.length >= 2 && (u.cpf || '').replace(/\D/g, '').includes(qDigits);
      return nameMatch || crMatch || crDigitsMatch || cpfRawMatch || cpfDigitsMatch;
    });
  }, [allClubAthletes, athleteSearchQuery]);

  // Helper to compute athlete habitualities (STRICTLY NO LEGACY DATA)
  const computeAthleteHabitualities = (athlete: User, sDate: Date, eDate: Date): HabitualityItem[] => {
    const items: HabitualityItem[] = [];
    const userRegs = (registrations || []).filter(r => r.userId === athlete.id);
    const userRegMap = new Map<string, Registration>();
    userRegs.forEach(r => {
      userRegMap.set(r.id, r);
      if ((r as any).legacyId) {
        userRegMap.set(String((r as any).legacyId), r);
      }
    });

    // 1. Real Trainings (comprovados com arma e tiros válidos)
    (loadedTrainings || []).forEach(t => {
      if (t.userId !== athlete.id || t.hidden || t.status === 'reprovado') return;
      const rawDateStr = t.dateTime || ((t as any).date ? `${(t as any).date}T15:00:00` : '') || t.createdAt || '';
      if (!rawDateStr) return;
      const rawDate = new Date(rawDateStr);
      if (isNaN(rawDate.getTime())) return;
      if (rawDate < sDate || rawDate > eDate) return;

      const w = t.selectedWeapon || (t.weaponId ? weapons.find(wpn => wpn.id === t.weaponId) : undefined);
      if (!w || !w.model || w.model.toLowerCase().includes('não identificada') || w.model.toLowerCase().includes('arma cadastrada')) {
        return;
      }

      let shotsCount: number | null = null;
      if (typeof t.totalShots === 'number' && !isNaN(t.totalShots)) {
        shotsCount = t.totalShots;
      } else if (t.totalShots != null && !isNaN(Number(t.totalShots))) {
        shotsCount = Number(t.totalShots);
      } else if (t.ownAmmoShots !== undefined || t.clubAmmoShots !== undefined) {
        shotsCount = (Number(t.ownAmmoShots) || 0) + (Number(t.clubAmmoShots) || 0);
      } else if (typeof (t as any).shots === 'number' && !isNaN((t as any).shots)) {
        shotsCount = (t as any).shots;
      }

      if (shotsCount === null || isNaN(shotsCount) || shotsCount <= 0) return;

      // Origem da arma do treino: prioridade máxima para a seleção informada ('propria' | 'clube')
      const isClubWeapon = t.weaponOwnerType
        ? t.weaponOwnerType === 'clube'
        : (w.ownerId === athlete.id ? false : (w.ownerId === athlete.clubId || (w.ownerId ? w.ownerId.startsWith('club_') : false)));

      const { exitTimeFormatted, durationFormatted } = formatExitAndDuration(
        rawDate,
        t.departureTime,
        t.durationMinutes
      );

      items.push({
        id: `tr_${t.id}`,
        rawDate,
        dateFormatted: rawDate.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
        timeFormatted: t.dateTime ? rawDate.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '15:00',
        exitTimeFormatted,
        durationFormatted,
        eventType: 'Treinamento',
        eventName: 'TREINAMENTO NO ESTANDE',
        modality: t.modality || 'Treinamento Livre',
        weaponId: w.id || t.weaponId || undefined,
        weaponClass: w.weaponClass || 'Pistola',
        model: w.model,
        weaponNumber: w.weaponNumber || w.serialNumber || 'N/A',
        manufacturer: w.manufacturer || 'Não informado',
        caliber: w.caliber || t.weaponCaliber || 'N/A',
        permissionStatus: w.permissionStatus || (w.caliber && (w.caliber.includes('45') || w.caliber.includes('9mm')) ? 'Restrita' : 'Permitida'),
        sigma: w.sigmaNumber || w.serialNumber || athlete.crNumber || 'N/A',
        shotsCount,
        score: t.score !== undefined && t.score !== null ? t.score : '-',
        weaponOwnerText: isClubWeapon ? 'Clube' : 'Própria',
        ammoOwnerText: (Number(t.clubAmmoShots) || 0) > 0 ? 'Clube' : 'Própria',
      });
    });

    // 2. Official Competitions (comprovadas com arma e tiros válidos)
    const includedRegIds = new Set<string>();

    (stageScores || []).forEach(s => {
      if (s.userId !== athlete.id) return;
      let reg = s.registrationId ? userRegMap.get(s.registrationId) : undefined;
      if (!reg && (s as any).legacyRegistrationId) {
        reg = userRegs.find(r => (r as any).legacyId === (s as any).legacyRegistrationId);
      }
      if (!reg && s.championshipId) {
        reg = userRegs.find(r => r.championshipId === s.championshipId && (s.stageNum ? (r as any).stageNum === s.stageNum : true));
      }
      if (reg) includedRegIds.add(reg.id);

      const stage = stages.find(st => (reg?.stageId && st.id === reg.stageId) || (st.championshipId === s.championshipId && (s.stageNum ? st.stageNum === s.stageNum : false)));
      const champ = championships.find(c => c.id === s.championshipId || c.id === reg?.championshipId);

      const rawDateStr = reg?.dataExecucao
        ? `${reg.dataExecucao}T${reg.horaExecucao || '00:00:00'}`
        : (stage?.date ? `${stage.date}T15:00:00` : (reg?.registeredAt || ''));
      if (!rawDateStr) return;
      const rawDate = new Date(rawDateStr);
      if (isNaN(rawDate.getTime())) return;
      if (rawDate < sDate || rawDate > eDate) return;

      const w = reg?.selectedWeapon || (reg?.weaponId ? weapons.find(wpn => wpn.id === reg.weaponId) : undefined);
      if (!w || !w.model || w.model.toLowerCase().includes('não identificada') || w.model.toLowerCase().includes('arma cadastrada')) return;

      let shotsCount: number | null = null;
      const scoreShotsSum = (Number(reg?.scoreX) || 0) + (Number(reg?.scoreP10) || 0) + (Number(reg?.scoreP9) || 0) +
        (Number(reg?.scoreP8) || 0) + (Number(reg?.scoreP7) || 0) + (Number(reg?.scoreP6) || 0) +
        (Number(reg?.scoreP5) || 0) + (Number(reg?.scoreP4) || 0) + (Number(reg?.scoreP3) || 0) +
        (Number(reg?.scoreP2) || 0) + (Number(reg?.scoreP1) || 0) + (Number(reg?.scoreP0) || 0);

      if (scoreShotsSum > 0) {
        shotsCount = scoreShotsSum;
      } else {
        const mod = (reg?.modalityId ? modalities.find(m => m.id === reg.modalityId) : undefined)
          || (s.modalityId ? modalities.find(m => m.id === s.modalityId) : undefined)
          || modalities.find(m => m.name === s.modality);
        if (mod && mod.seriesCount && mod.shotsPerSeries && (Number(mod.seriesCount) * Number(mod.shotsPerSeries) > 0)) {
          shotsCount = Number(mod.seriesCount) * Number(mod.shotsPerSeries);
        } else if (typeof (s as any)?.shotsCount === 'number' && (s as any).shotsCount > 0) {
          shotsCount = (s as any).shotsCount;
        } else if (typeof (reg as any)?.shotsCount === 'number' && (reg as any).shotsCount > 0) {
          shotsCount = (reg as any).shotsCount;
        }
      }

      if (shotsCount === null || isNaN(shotsCount) || shotsCount <= 0) return;

      // Origem da arma da competição: se definida na inscrição do atleta ('propria' | 'clube' | 'terceiro'), tem prioridade absoluta
      const weaponOwnerText = reg?.weaponSource === 'clube'
        ? 'Clube'
        : reg?.weaponSource === 'terceiro'
          ? 'Terceiro'
          : reg?.weaponSource === 'propria'
            ? 'Própria'
            : (w.ownerId === athlete.id ? 'Própria' : ((w.ownerId === athlete.clubId || (w.ownerId ? w.ownerId.startsWith('club_') : false)) ? 'Clube' : 'Própria'));

      const { exitTimeFormatted, durationFormatted } = formatExitAndDuration(
        rawDate,
        reg?.horaSaida,
        undefined,
        reg?.tempoPermanencia
      );

      items.push({
        id: `cmp_${s.id}`,
        rawDate,
        dateFormatted: rawDate.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
        timeFormatted: reg?.horaExecucao ? rawDate.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '15:54',
        exitTimeFormatted,
        durationFormatted,
        eventType: 'Competição',
        eventName: champ?.title?.toUpperCase() || 'CAMPEONATO DE TIRO ESPORTIVO',
        modality: s.modality || (reg?.modalityId ? (modalities.find(m => m.id === reg.modalityId)?.name || 'Modalidade Oficial') : (stage?.title || 'Modalidade Oficial')),
        stageNum: s.stageNum || stage?.stageNum,
        score: s.score !== undefined && s.score !== null ? s.score : (reg?.totalPoints ?? '-'),
        weaponId: w.id || reg?.weaponId || undefined,
        weaponClass: w.weaponClass || 'Pistola',
        model: w.model,
        weaponNumber: w.weaponNumber || w.serialNumber || 'N/A',
        manufacturer: w.manufacturer || 'Não informado',
        caliber: w.caliber || 'N/A',
        permissionStatus: w.permissionStatus || (w.caliber?.includes('45') || w.caliber?.includes('9mm') ? 'Restrita' : 'Permitida'),
        sigma: w.sigmaNumber || w.serialNumber || athlete.crNumber || 'N/A',
        shotsCount,
        weaponOwnerText,
        ammoOwnerText: (Number(reg?.clubAmmoShots) || 0) > 0 ? 'Clube' : 'Própria',
      });
    });

    userRegs.forEach(reg => {
      if (includedRegIds.has(reg.id)) return;
      if (reg.completionStatus !== 'completed' && !reg.dataExecucao) return;
      if (!reg.dataExecucao) return;

      const rawDate = new Date(`${reg.dataExecucao}T${reg.horaExecucao || '00:00:00'}`);
      if (isNaN(rawDate.getTime())) return;
      if (rawDate < sDate || rawDate > eDate) return;

      const champ = championships.find(c => c.id === reg.championshipId);
      const stage = stages.find(st => st.id === reg.stageId);

      const w = reg.selectedWeapon || (reg.weaponId ? weapons.find(wpn => wpn.id === reg.weaponId) : undefined);
      if (!w || !w.model || w.model.toLowerCase().includes('não identificada') || w.model.toLowerCase().includes('arma cadastrada')) return;

      let shotsCount: number | null = null;
      const scoreShotsSum = (Number(reg.scoreX) || 0) + (Number(reg.scoreP10) || 0) + (Number(reg.scoreP9) || 0) +
        (Number(reg.scoreP8) || 0) + (Number(reg.scoreP7) || 0) + (Number(reg.scoreP6) || 0) +
        (Number(reg.scoreP5) || 0) + (Number(reg.scoreP4) || 0) + (Number(reg.scoreP3) || 0) +
        (Number(reg.scoreP2) || 0) + (Number(reg.scoreP1) || 0) + (Number(reg.scoreP0) || 0);

      if (scoreShotsSum > 0) {
        shotsCount = scoreShotsSum;
      } else {
        const mod = reg.modalityId ? modalities.find(m => m.id === reg.modalityId) : undefined;
        if (mod && mod.seriesCount && mod.shotsPerSeries && (Number(mod.seriesCount) * Number(mod.shotsPerSeries) > 0)) {
          shotsCount = Number(mod.seriesCount) * Number(mod.shotsPerSeries);
        } else if (typeof (reg as any)?.shotsCount === 'number' && (reg as any).shotsCount > 0) {
          shotsCount = (reg as any).shotsCount;
        }
      }

      if (shotsCount === null || isNaN(shotsCount) || shotsCount <= 0) return;

      // Origem da arma da competição: se definida na inscrição do atleta ('propria' | 'clube' | 'terceiro'), tem prioridade absoluta
      const weaponOwnerText = reg.weaponSource === 'clube'
        ? 'Clube'
        : reg.weaponSource === 'terceiro'
          ? 'Terceiro'
          : reg.weaponSource === 'propria'
            ? 'Própria'
            : (w.ownerId === athlete.id ? 'Própria' : ((w.ownerId === athlete.clubId || (w.ownerId ? w.ownerId.startsWith('club_') : false)) ? 'Clube' : 'Própria'));

      const { exitTimeFormatted, durationFormatted } = formatExitAndDuration(
        rawDate,
        reg.horaSaida,
        undefined,
        reg.tempoPermanencia
      );

      items.push({
        id: `reg_${reg.id}`,
        rawDate,
        dateFormatted: rawDate.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
        timeFormatted: reg.horaExecucao ? rawDate.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '15:54',
        exitTimeFormatted,
        durationFormatted,
        eventType: 'Competição',
        eventName: champ?.title?.toUpperCase() || 'CAMPEONATO DE TIRO ESPORTIVO',
        modality: reg.modalityId ? (modalities.find(m => m.id === reg.modalityId)?.name || 'Modalidade Oficial') : (stage?.title || 'Modalidade Oficial'),
        stageNum: stage?.stageNum,
        score: reg.totalPoints !== undefined && reg.totalPoints !== null ? reg.totalPoints : '-',
        weaponId: w.id || reg.weaponId || undefined,
        weaponClass: w.weaponClass || 'Pistola',
        model: w.model,
        weaponNumber: w.weaponNumber || w.serialNumber || 'N/A',
        manufacturer: w.manufacturer || 'Não informado',
        caliber: w.caliber || 'N/A',
        permissionStatus: w.permissionStatus || (w.caliber?.includes('45') || w.caliber?.includes('9mm') ? 'Restrita' : 'Permitida'),
        sigma: w.sigmaNumber || w.serialNumber || athlete.crNumber || 'N/A',
        shotsCount,
        weaponOwnerText,
        ammoOwnerText: (Number(reg?.clubAmmoShots) || 0) > 0 ? 'Clube' : 'Própria',
      });
    });

    // Ordenação estritamente cronológica crescente por data e hora de participação
    return items.sort((a, b) => {
      const timeA = a.rawDate instanceof Date ? a.rawDate.getTime() : new Date(a.rawDate).getTime();
      const timeB = b.rawDate instanceof Date ? b.rawDate.getTime() : new Date(b.rawDate).getTime();
      return timeA - timeB;
    });
  };

  // Mapa O(1) de armas cadastradas por ID para enriquecer metadados (Série, SIGMA, fabricante)
  const weaponsById = useMemo(() => {
    const map = new Map<string, Weapon>();
    for (const w of weapons || []) {
      if (w?.id) map.set(w.id, w);
    }
    return map;
  }, [weapons]);

  // Agrupa TODAS as armas efetivamente utilizadas pelo atleta nas habitualidades do período selecionado
  // (independentemente de estarem vinculadas ao CPF) e contabiliza o total de registros por arma.
  const computeWeaponSummaries = (activities: HabitualityItem[]): WeaponHabitualitySummary[] => {
    if (!activities || activities.length === 0) return [];

    const grouped = new Map<
      string,
      {
        weaponId: string;
        model: string;
        manufacturer: string;
        caliber: string;
        serial: string;
        sigma: string;
        ownerCounts: Record<string, number>;
        count: number;
      }
    >();

    for (const act of activities) {
      const key = act.weaponId
        ? `id:${act.weaponId}`
        : `fallback:${normalizeWeaponCode(act.weaponNumber) || 'sn'}|${(act.model || '').trim().toUpperCase()}|${(act.caliber || '').trim().toUpperCase()}`;

      let entry = grouped.get(key);
      if (!entry) {
        const weaponObj = act.weaponId ? weaponsById.get(act.weaponId) : undefined;
        entry = {
          weaponId: act.weaponId || key,
          model: weaponObj?.model || act.model || 'Modelo N/I',
          manufacturer: weaponObj?.manufacturer || (act.manufacturer && act.manufacturer !== 'Não informado' ? act.manufacturer : ''),
          caliber: weaponObj?.caliber || act.caliber || 'N/A',
          serial: weaponObj ? resolveWeaponSerial(weaponObj) : (act.weaponNumber || 'S/N'),
          sigma: weaponObj ? ((weaponObj.sigmaNumber || '').trim() || 'N/A') : (act.sigma || 'N/A'),
          ownerCounts: {},
          count: 0,
        };
        grouped.set(key, entry);
      }

      entry.count += 1;
      const ownerKey = act.weaponOwnerText || 'Própria';
      entry.ownerCounts[ownerKey] = (entry.ownerCounts[ownerKey] || 0) + 1;
    }

    return Array.from(grouped.values())
      .map(entry => {
        const ownerLabel = Object.entries(entry.ownerCounts)
          .sort((a, b) => b[1] - a[1])[0]?.[0] || 'Própria';
        const missing = Math.max(0, MIN_HABITUALITIES_PER_WEAPON - entry.count);
        return {
          weaponId: entry.weaponId,
          model: entry.model,
          manufacturer: entry.manufacturer,
          caliber: entry.caliber,
          serial: entry.serial,
          sigma: entry.sigma,
          ownerLabel,
          count: entry.count,
          missing,
          isPending: entry.count < MIN_HABITUALITIES_PER_WEAPON,
        };
      })
      .sort((a, b) => {
        if (a.isPending !== b.isPending) return a.isPending ? -1 : 1;
        if (a.count !== b.count) return a.count - b.count;
        return a.model.localeCompare(b.model);
      });
  };

  // Pre-calculate habitualities and per-weapon compliance for all club athletes
  const startD = useMemo(() => new Date(`${startDate}T00:00:00`), [startDate]);
  const endD = useMemo(() => new Date(`${endDate}T23:59:59`), [endDate]);

  const evaluatedClubAthletes = useMemo(() => {
    return clubAthletes.map(athlete => {
      const activities = computeAthleteHabitualities(athlete, startD, endD);
      const weaponSummaries = computeWeaponSummaries(activities);
      const pendingWeaponsCount = weaponSummaries.filter(w => w.isPending).length;
      return { athlete, activities, weaponSummaries, pendingWeaponsCount };
    });
  }, [clubAthletes, startD, endD, loadedTrainings, registrations, stageScores, stages, championships, weapons, modalities, weaponsById]);

  const athletesWithPendingWeaponsCount = useMemo(() => {
    return evaluatedClubAthletes.filter(entry => entry.pendingWeaponsCount > 0 || entry.activities.length === 0).length;
  }, [evaluatedClubAthletes]);

  const globalData = useMemo(() => {
    return evaluatedClubAthletes.filter(entry => {
      if (onlyPendingWeapons) return entry.pendingWeaponsCount > 0 || entry.activities.length === 0;
      if (onlyWithActivities) return entry.activities.length > 0;
      if (onlyWithoutActivities) return entry.activities.length === 0;
      return true;
    });
  }, [evaluatedClubAthletes, onlyPendingWeapons, onlyWithActivities, onlyWithoutActivities]);

  const totalPendingWeaponsInView = useMemo(() => {
    return globalData.reduce((acc, curr) => acc + curr.pendingWeaponsCount, 0);
  }, [globalData]);

  const athletesWithPendingWeaponsOnlyInView = useMemo(() => {
    return globalData.filter(curr => curr.pendingWeaponsCount > 0).length;
  }, [globalData]);

  const athletesWithoutActivitiesInView = useMemo(() => {
    return globalData.filter(curr => curr.activities.length === 0).length;
  }, [globalData]);

  // Format extensive date
  const formatExtensiveDate = (dStr?: string) => {
    if (!dStr) return '01 de Setembro de 2021';
    const clean = dStr.includes('T') ? dStr.split('T')[0] : dStr;
    const parts = clean.split('-');
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      if (!isNaN(d.getTime())) {
        const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
        return `${String(d.getDate()).padStart(2, '0')} de ${months[d.getMonth()]} de ${d.getFullYear()}`;
      }
    }
    return dStr;
  };

  // Club details
  const clubName = currentClub?.name || 'Clube de Tiro & Caça Aranãs Ltda';
  const clubFantasy = currentClub?.fantasyName || currentClub?.name || 'G&G Competições';
  const clubCr = currentClub?.crNumber || '572103';
  const clubCnpj = currentClub?.cnpj || '37138741000143';
  const clubAddress = [
    currentClub?.address,
    currentClub?.addressNumber,
    currentClub?.neighborhood,
    currentClub?.city && currentClub?.state ? `${currentClub.city}, ${currentClub.state}` : (currentClub?.city || currentClub?.state || ''),
    currentClub?.cep ? `CEP: ${currentClub.cep}` : ''
  ].filter(Boolean).join(', ') || 'Estrada que liga Capelinha Novo Cruzeiro, 9999999999, Curral Velho, Capelinha, MG, CEP: 39680000';

  const clubCityState = currentClub?.city && currentClub?.state ? `${currentClub.city} - ${currentClub.state}` : (currentClub?.city || 'Capelinha - MG');

  // Single Athlete Declaration data
  const singleAthlete = useMemo(() => {
    return users.find(u => u.id === selectedAthleteId);
  }, [users, selectedAthleteId]);

  const singleAthleteActivities = useMemo(() => {
    if (!singleAthlete) return [];
    return computeAthleteHabitualities(singleAthlete, startD, endD);
  }, [singleAthlete, startD, endD, loadedTrainings, registrations, stageScores, stages, championships, weapons, modalities]);

  const singleAthleteWeaponSummaries = useMemo(() => {
    if (!singleAthlete) return [];
    return computeWeaponSummaries(singleAthleteActivities);
  }, [singleAthlete, singleAthleteActivities, weaponsById]);

  const buildPendingNotificationMessage = (athlete: User, pendingWeapons: WeaponHabitualitySummary[]) => {
    const periodStr = `${startDate.split('-').reverse().join('/')} a ${endDate.split('-').reverse().join('/')}`;

    if (pendingWeapons.length === 0) {
      return [
        `Olá, ${athlete.fullName}! Tudo bem?`,
        `Aqui é do ${clubFantasy || clubName}.`,
        '',
        `No período de ${periodStr}, não identificamos nenhum registro de habitualidade em seu cadastro (o Exército Brasileiro exige o mínimo de ${MIN_HABITUALITIES_PER_WEAPON} habitualidades anuais por arma).`,
        '',
        'Agende seus treinamentos ou competições no estande para manter sua regularidade em dia!'
      ].join('\n');
    }

    const weaponsLines = pendingWeapons.map(w => {
      const title = `${w.manufacturer ? `${w.manufacturer} ` : ''}${w.model} (${w.caliber})`;
      const idPart = w.sigma && w.sigma !== 'N/A' ? `Série: ${w.serial} | SIGMA: ${w.sigma}` : `Série: ${w.serial}`;
      return `• ${title} — ${idPart}: ${w.count}/${MIN_HABITUALITIES_PER_WEAPON} habitualidade(s) (faltam ${w.missing})`;
    }).join('\n');

    return [
      `Olá, ${athlete.fullName}! Tudo bem?`,
      `Aqui é do ${clubFantasy || clubName}.`,
      '',
      `No período de ${periodStr}, identificamos arma(s) utilizada(s) em suas habitualidades com menos de ${MIN_HABITUALITIES_PER_WEAPON} registros (mínimo anual exigido pelo Exército Brasileiro):`,
      '',
      weaponsLines,
      '',
      'Agende seus treinamentos ou competições no estande para manter sua regularidade em dia!'
    ].join('\n');
  };

  const handleCopyNotification = async (athlete: User, pendingWeapons: WeaponHabitualitySummary[]) => {
    const text = buildPendingNotificationMessage(athlete, pendingWeapons);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAthleteId(athlete.id);
      setTimeout(() => {
        setCopiedAthleteId(prev => (prev === athlete.id ? null : prev));
      }, 2200);
    } catch {
      alert(text);
    }
  };

  const totalClubActivities = useMemo(() => {
    return globalData.reduce((acc, curr) => acc + curr.activities.length, 0);
  }, [globalData]);

  const getAthleteAddress = (athlete: User) => {
    return [
      athlete.address,
      athlete.addressNumber,
      athlete.neighborhood,
      athlete.city && athlete.state ? `${athlete.city}, ${athlete.state}` : (athlete.city || athlete.state || ''),
      athlete.cep ? `CEP: ${athlete.cep}` : ''
    ].filter(Boolean).join(', ') || 'Não informado';
  };

  const getAthleteRegNum = (athlete: User) => {
    return athlete.bookNumber || (athlete.legacyId ? String(athlete.legacyId).padStart(4, '0') : (athlete.id ? athlete.id.replace(/\D/g, '').slice(-4).padStart(4, '0') : '0002'));
  };

  const slug = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

  // HTML Template Generators for direct PDF export (chunked to avoid browser max canvas height ~32,767px)
  const generateAthleteDeclarationSections = (athlete: User, activities: HabitualityItem[]): string[] => {
    const athleteAddr = getAthleteAddress(athlete);
    const athleteRegNum = getAthleteRegNum(athlete);
    const affiliationDateExtensive = formatExtensiveDate(athlete.clubAffiliationDate || athlete.memberSince || (athlete as any).createdAt);

    // Garante ordenação cronológica crescente em todas as páginas do PDF
    const sortedActivities = [...activities].sort((a, b) => {
      const timeA = a.rawDate instanceof Date ? a.rawDate.getTime() : new Date(a.rawDate).getTime();
      const timeB = b.rawDate instanceof Date ? b.rawDate.getTime() : new Date(b.rawDate).getTime();
      return timeA - timeB;
    });

    const renderActivityCard = (item: HabitualityItem, globalIdx: number) => `
        <div class="pdf-avoid-break" style="border: 1px solid #0f172a; margin-bottom: 8px; page-break-inside: avoid; break-inside: avoid; overflow: hidden; background-color: #ffffff;">
          <table style="width: 100%; border-collapse: collapse; font-size: 9.5px; color: #0f172a;">
            <tbody>
              <tr style="border-bottom: 1px solid #0f172a; background-color: #f8fafc;">
                <td colspan="8" style="padding: 4px 8px; font-weight: bold; text-transform: uppercase; font-size: 10px; text-align: left;">
                  Nome do evento: ${item.eventName}
                </td>
              </tr>
              <tr style="border-bottom: 1px solid #0f172a;">
                <td colspan="8" style="padding: 4px 8px; font-weight: 500; font-size: 9px; text-align: left; color: #334155;">
                  Arma utilizada: ${item.weaponClass} - ${item.model} - N° ${item.weaponNumber} - ${item.manufacturer} - Calibre: ${item.caliber} - ${item.permissionStatus}
                </td>
              </tr>
              <tr style="background-color: #f1f5f9; font-weight: bold; font-size: 8px; text-align: center; border-bottom: 1px solid #0f172a; text-transform: uppercase;">
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 35px;">Ordem</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 68px;">Data</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 48px;">Chegada</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 48px;">Saída</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 64px;">Permanência</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 85px;">Sigma</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; width: 65px;">Qtd Munições</td>
                <td style="padding: 4px 2px;">Tipo de Evento</td>
              </tr>
              <tr style="text-align: center; font-family: monospace; font-size: 9px; border-bottom: 1px solid #0f172a;">
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; font-weight: bold;">${String(globalIdx + 1).padStart(2, '0')}</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px;">${item.dateFormatted}</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px;">${item.timeFormatted}</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px;">${item.exitTimeFormatted || '-'}</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px;">${item.durationFormatted || '-'}</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px;">${item.sigma}</td>
                <td style="border-right: 1px solid #0f172a; padding: 4px 2px; font-weight: bold;">${item.shotsCount}</td>
                <td style="padding: 4px 2px; font-family: Arial, sans-serif; font-weight: 600; color: #1e293b;">${item.eventType}</td>
              </tr>
              <tr style="border-bottom: 1px solid #0f172a; font-size: 9px;">
                <td colspan="4" style="border-right: 1px solid #0f172a; padding: 3px 8px; font-weight: 500; text-align: left;">
                  Arma: ${item.weaponOwnerText}
                </td>
                <td colspan="4" style="padding: 3px 8px; font-weight: 500; text-align: left;">
                  Munições: ${item.ammoOwnerText}
                </td>
              </tr>
              <tr>
                <td colspan="8" style="padding: 3px 8px; font-weight: 500; text-transform: uppercase; font-size: 9px; text-align: left;">
                  Evento: ${item.eventName}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      `;

    const headerHtml = `
        <!-- Official Timbre Header -->
        <div class="pdf-avoid-break" style="text-align: center; border-bottom: 2px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 10px; page-break-inside: avoid; break-inside: avoid;">
          <h1 style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #0f172a; margin: 0; line-height: 1.3;">
            Declaração de habitualidade COMPROVAÇÃO DE PARTICIPAÇÕES EM TREINAMENTOS E/OU COMPETIÇÕES DE TIRO
          </h1>
          <p style="font-size: 10.5px; font-weight: bold; color: #334155; margin: 2px 0 0 0;">
            (art. 35 do Decreto nº 11.615/2023)
          </p>
        </div>

        <!-- Official Declaration Text -->
        <div class="pdf-avoid-break" style="text-align: justify; font-size: 10.5px; line-height: 1.5; color: #1e293b; margin-bottom: 12px; page-break-inside: avoid; break-inside: avoid;">
          <p style="margin: 0;">
            <strong>${clubName}</strong>, Nome Fantasia: <strong>${clubFantasy}</strong>, CR: Nº <strong>${clubCr}</strong> inscrito no CNPJ sob o nº <strong>${clubCnpj}</strong>, com endereço sede, na <strong>${clubAddress}</strong>, <strong>DECLARA</strong>, para fim de comprovação junto ao Exército Brasileiro e a Polícia Federal, que, <strong>${athlete.fullName}</strong>, CPF <strong>${athlete.cpf || 'Não informado'}</strong>, CR <strong>${athlete.crNumber || '000.330.311-00'}</strong>, com endereço: <strong>${athleteAddr}</strong> está regularmente inscrito nesta entidade sob o nº <strong>${athleteRegNum}</strong>, datado de <strong>${affiliationDateExtensive}</strong> e que participou de treinamentos/competições que justificam a aquisição de munição/insumos pleiteada/pleiteados. <strong>O TREINAMENTO FOI REALIZADO CONFORME DESCRIÇÕES</strong>
          </p>
        </div>
      `;

    const footerHtml = `
        <!-- Signatures & Footer -->
        <div class="pdf-avoid-break signature-block" style="margin-top: 16px; padding-top: 10px; border-top: 1px solid #cbd5e1; page-break-inside: avoid; break-inside: avoid; text-align: center;">
          <p style="font-size: 10px; color: #1e293b; margin: 0 0 3px 0; page-break-inside: avoid; break-inside: avoid;">Atestamos a veracidade e exatidão dos registros de habitualidade acima especificados.</p>
          <p style="font-size: 10px; color: #334155; margin: 0 0 16px 0;">${clubCityState}, ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.</p>

          <div style="display: inline-block; text-align: center; font-size: 9.5px; margin-top: 6px;">
            <div style="height: 1px; background-color: #475569; width: 250px; margin: 0 auto 5px auto;"></div>
            <span style="font-weight: bold; color: #0f172a; display: block;">Oficial de Segurança de Estande / Controle de Frequência</span>
            <span style="color: #64748b; display: block; margin-top: 2px;">Homologação de Frequência ${clubFantasy}</span>
            <span style="color: #94a3b8; font-family: monospace; font-size: 8px; display: block; margin-top: 3px;">
              Registro de Autenticidade: REG-GG-HAB-${currentClub?.id?.replace(/\D/g, '') || '01'}-${athlete.id.slice(0, 6).toUpperCase()}
            </span>
          </div>
        </div>
      `;

    const wrapSection = (inner: string) => `
      <div style="padding: 20px 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; background: #ffffff; box-sizing: border-box;">
        ${inner}
      </div>
    `;

    if (sortedActivities.length === 0) {
      const emptyHtml = `
        <div style="padding: 12px; border: 1px solid #cbd5e1; border-radius: 6px; text-align: center; font-size: 10.5px; color: #64748b; background-color: #f8fafc; margin-bottom: 12px;">
          Nenhum treinamento ou participação em competição registrado no período de ${startDate.split('-').reverse().join('/')} a ${endDate.split('-').reverse().join('/')}.
        </div>
      `;
      return [wrapSection(`${headerHtml}${emptyHtml}${footerHtml}`)];
    }

    const CHUNK_SIZE = 40;
    const sections: string[] = [];
    for (let i = 0; i < sortedActivities.length; i += CHUNK_SIZE) {
      const chunk = sortedActivities.slice(i, i + CHUNK_SIZE);
      const isFirst = i === 0;
      const isLast = i + CHUNK_SIZE >= sortedActivities.length;
      const cardsHtml = chunk.map((item, idx) => renderActivityCard(item, i + idx)).join('');
      sections.push(wrapSection(`${isFirst ? headerHtml : ''}${cardsHtml}${isLast ? footerHtml : ''}`));
    }
    return sections;
  };

  const generateFiliacaoDeclarationHtml = (athlete: User): string => {
    const athleteAddr = getAthleteAddress(athlete);
    const athleteRegNum = getAthleteRegNum(athlete);

    return `
      <div style="padding: 24px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; background: #ffffff; box-sizing: border-box;">
        <!-- Header -->
        <div class="pdf-avoid-break" style="text-align: center; border-bottom: 2px solid #cbd5e1; padding-bottom: 10px; margin-bottom: 20px; page-break-inside: avoid; break-inside: avoid;">
          <h1 style="font-size: 13.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #0f172a; margin: 0; line-height: 1.3;">
            DECLARAÇÃO DE FILIAÇÃO AO CLUBE DE TIRO
          </h1>
          <p style="font-size: 11px; font-weight: bold; color: #334155; margin: 4px 0 0 0;">
            Comprovação de Associação Ativa Regular
          </p>
        </div>

        <!-- Declaration Body -->
        <div class="pdf-avoid-break" style="text-align: justify; font-size: 11.5px; line-height: 1.8; color: #1e293b; margin: 24px 0 32px 0; page-break-inside: avoid; break-inside: avoid;">
          <p style="margin-bottom: 16px;">
            Declaramos, para os devidos fins de direito junto ao Sistema de Fiscalização de Produtos Controlados (SFPC) do Exército Brasileiro e à Polícia Federal, que <strong>${athlete.fullName}</strong>, inscrito no CPF sob o nº <strong>${athlete.cpf || 'Não informado'}</strong> e portador do Certificado de Registro (CR) nº <strong>${athlete.crNumber || 'Emissão pendente'}</strong>, é filiado ativo regular sob o registro nº <strong>${athleteRegNum}</strong> nesta entidade de tiro desportivo <strong>${clubName}</strong> (Nome Fantasia: <strong>${clubFantasy}</strong>), CNPJ: <strong>${clubCnpj}</strong>, CR nº <strong>${clubCr}</strong>.
          </p>
          <p style="margin-bottom: 16px;">
            O referido atleta encontra-se em dia com suas obrigações estatutárias, anuidade e normas de segurança estabelecidas pela legislação vigente.
          </p>
        </div>

        <!-- Signatures -->
        <div class="pdf-avoid-break signature-block" style="margin-top: 40px; padding-top: 16px; border-top: 1px solid #cbd5e1; page-break-inside: avoid; break-inside: avoid; text-align: center;">
          <p style="font-size: 11px; color: #1e293b; margin: 0 0 4px 0; page-break-inside: avoid; break-inside: avoid;">Atestamos a veracidade e exatidão das informações acima especificadas.</p>
          <p style="font-size: 11px; color: #334155; margin: 0 0 24px 0;">${clubCityState}, ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.</p>

          <div style="display: inline-block; text-align: center; font-size: 10px; margin-top: 10px;">
            <div style="height: 1px; background-color: #475569; width: 260px; margin: 0 auto 6px auto;"></div>
            <span style="font-weight: bold; color: #0f172a; display: block;">Diretoria / Oficial de Segurança do Clube</span>
            <span style="color: #64748b; display: block; margin-top: 2px;">Homologação Oficial ${clubFantasy}</span>
            <span style="color: #94a3b8; font-family: monospace; font-size: 8px; display: block; margin-top: 4px;">
              Registro de Autenticidade: REG-GG-DEC-${currentClub?.id?.replace(/\D/g, '') || '01'}-${athlete.id.slice(0, 6).toUpperCase()}
            </span>
          </div>
        </div>
      </div>
    `;
  };

  // Direct PDF Download Handlers (No preview modal, direct binary download to Downloads folder)
  const handleDirectDownloadGlobal = async () => {
    if (globalData.length === 0 || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    setPdfProgress('');
    try {
      const sortedGlobalData = [...globalData].sort((a, b) =>
        (a.athlete.fullName || '').localeCompare(b.athlete.fullName || '')
      );

      const sections = sortedGlobalData.flatMap(({ athlete, activities }) =>
        generateAthleteDeclarationSections(athlete, activities)
      );

      const filename = sanitizePdfFilename(`relatorio_global_habitualidades_${slug(clubFantasy)}_${startDate}_a_${endDate}`);

      await downloadMultiSectionPdfFromHtml(sections, {
        filename,
        orientation: 'portrait',
        margin: [6, 6, 6, 6],
        onProgress: (current, total) => {
          setPdfProgress(`Gerando PDF (${current}/${total} blocos)...`);
        }
      });
    } catch (err) {
      console.error('Erro ao gerar relatório global em PDF:', err);
      alert('Erro ao gerar o arquivo PDF. Por favor tente novamente.');
    } finally {
      setIsDownloadingPdf(false);
      setPdfProgress('');
    }
  };

  const handleDirectDownloadIndividual = async () => {
    if (!singleAthlete || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const filename = sanitizePdfFilename(`declaracao_${declarationType}_${slug(singleAthlete.fullName || 'atleta')}_${startDate}_a_${endDate}`);

      if (declarationType === 'habitualidade') {
        const sections = generateAthleteDeclarationSections(singleAthlete, singleAthleteActivities);
        await downloadMultiSectionPdfFromHtml(sections, {
          filename,
          orientation: 'portrait',
          margin: [6, 6, 6, 6]
        });
      } else {
        const pageHtml = generateFiliacaoDeclarationHtml(singleAthlete);
        await downloadPdfFromHtml(pageHtml, {
          filename,
          orientation: 'portrait',
          margin: [6, 6, 6, 6]
        });
      }
    } catch (err) {
      console.error('Erro ao gerar declaração em PDF:', err);
      alert('Erro ao gerar o arquivo PDF. Por favor tente novamente.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Direct Excel Export Handlers
  const handleExportSummaryExcel = () => {
    if (globalData.length === 0) return;
    const filterLabel = onlyPendingWeapons
      ? `Armas utilizadas com menos de ${MIN_HABITUALITIES_PER_WEAPON} habitualidades ou sem registros`
      : onlyWithActivities
        ? 'Apenas com habitualidades'
        : onlyWithoutActivities
          ? 'Apenas sem habitualidade'
          : undefined;
    exportClubHabitualitiesSummaryToExcel({
      club: {
        name: clubName,
        fantasyName: clubFantasy,
        crNumber: clubCr,
        cnpj: clubCnpj,
        cityState: clubCityState
      },
      startDate,
      endDate,
      globalData,
      filterLabel,
      onlyPendingWeaponsMode: onlyPendingWeapons
    });
  };

  const handleExportCompleteExcel = () => {
    if (globalData.length === 0) return;
    exportClubHabitualitiesCompleteToExcel({
      club: {
        name: clubName,
        fantasyName: clubFantasy,
        crNumber: clubCr,
        cnpj: clubCnpj,
        cityState: clubCityState
      },
      startDate,
      endDate,
      globalData
    });
  };

  // Relatório de Afiliados DPA Base (CSV)
  const [isDpaBaseModalOpen, setIsDpaBaseModalOpen] = useState(false);
  const [dpaMinHabitualities, setDpaMinHabitualities] = useState<string>('1');

  const dpaParsedMin = useMemo(() => {
    const trimmed = dpaMinHabitualities.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.floor(n);
  }, [dpaMinHabitualities]);

  const dpaMatchingAthletes = useMemo(() => {
    if (dpaParsedMin === null) return [];
    return evaluatedClubAthletes.filter(entry => entry.activities.length >= dpaParsedMin);
  }, [evaluatedClubAthletes, dpaParsedMin]);

  const handleGenerateDpaBaseCsv = () => {
    if (dpaParsedMin === null || dpaMatchingAthletes.length === 0) return;

    const extractPhoneParts = (athlete: User): { codArea: string; telefone: string } => {
      const raw = athlete.cellPhone || athlete.phone || '';
      let digits = raw.replace(/\D/g, '');
      if (digits.length >= 12 && digits.startsWith('55')) {
        digits = digits.slice(2);
      }
      if (digits.length >= 10) {
        return { codArea: digits.slice(0, 2), telefone: digits.slice(2) };
      }
      return { codArea: '', telefone: digits };
    };

    const header = [
      'CPF_FILIADO',
      'NOME_COMPLETO',
      'LOGRADOURO',
      'NUMERO',
      'UF',
      'MUNICIPIO',
      'BAIRRO',
      'COD_AREA',
      'TELEFONE',
      'DATA_FILIACAO',
      'CNPJ_ENTIDADE',
    ];

    const rows = dpaMatchingAthletes.map(({ athlete }) => {
      const { codArea, telefone } = extractPhoneParts(athlete);
      const athleteClub = athlete.clubId ? clubs.find(c => c.id === athlete.clubId) : currentClub;
      const entityCnpj = (athleteClub?.cnpj || clubCnpj || '').replace(/\D/g, '');
      const dataFiliacao = formatDisplayDate(athlete.clubAffiliationDate || athlete.memberSince || '', '');

      return [
        (athlete.cpf || '').replace(/\D/g, ''),
        athlete.fullName || '',
        athlete.address || '',
        athlete.addressNumber || '',
        (athlete.state || '').toUpperCase(),
        athlete.city || '',
        athlete.neighborhood || '',
        codArea,
        telefone,
        dataFiliacao,
        entityCnpj,
      ];
    });

    const todayStr = new Date().toISOString().split('T')[0];
    downloadCsv(`relatorio_afiliados_dpa_base_${todayStr}.csv`, header, rows);
    setIsDpaBaseModalOpen(false);
  };

  const handleExportIndividualExcel = () => {
    if (!singleAthlete || singleAthleteActivities.length === 0) return;
    exportIndividualHabitualityToExcel({
      club: {
        name: clubName,
        fantasyName: clubFantasy,
        crNumber: clubCr,
        cnpj: clubCnpj,
        cityState: clubCityState
      },
      startDate,
      endDate,
      athlete: singleAthlete,
      activities: singleAthleteActivities
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-4 border-b border-slate-100 gap-3">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-lg">Relatórios & Declarações Regulamentares</h3>
          <p className="text-xs text-slate-400">
            Geração de relatórios oficiais para o Exército Brasileiro (SFPC) e Polícia Federal — modelo individual e pacote global consolidado do clube.
          </p>
        </div>
        <div className="flex bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('global_habitualidade')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition duration-200 cursor-pointer ${activeTab === 'global_habitualidade' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
          >
            Relatório Global do Clube
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('individual')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition duration-200 cursor-pointer ${activeTab === 'individual' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
          >
            Declaração Individual
          </button>
        </div>
      </div>

      {/* Club Identity Banner */}
      <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm text-blue-950">{clubName}</span>
            {currentClub?.fantasyName && (
              <span className="text-xs font-medium text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded-md">
                Fantasia: {currentClub.fantasyName}
              </span>
            )}
          </div>
          <p className="text-[11px] text-blue-800 font-mono">
            CR: {clubCr} • CNPJ: {clubCnpj} • Sede: {clubAddress}
          </p>
        </div>
        <div className="text-right">
          <span className="text-xs font-bold text-blue-900 bg-white px-3 py-1.5 rounded-lg border border-blue-200 shadow-2xs">
            {allClubAthletes.length} Atleta(s) Vinculado(s)
          </span>
        </div>
      </div>

      {/* Date Range Selection (Universal) */}
      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wide">
          <Calendar className="w-4 h-4 text-blue-600" />
          Período do Relatório (Entre Datas)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Data Inicial</label>
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Data Final</label>
            <input
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Buscar Atleta</label>
              {athleteSearchQuery && (
                <span className="text-[9.5px] font-semibold text-blue-600">
                  {clubAthletes.length} encontrado(s)
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type="text"
                placeholder="Nome, CPF ou CR..."
                value={athleteSearchQuery}
                onChange={e => setAthleteSearchQuery(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-7 p-2 text-xs text-slate-800 outline-none focus:border-blue-500 font-medium"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              {athleteSearchQuery && (
                <button
                  type="button"
                  onClick={() => setAthleteSearchQuery('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  title="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          {activeTab === 'global_habitualidade' && (
            <div className="flex flex-col gap-1.5 pb-0.5">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer font-medium select-none">
                <input
                  type="checkbox"
                  checked={onlyWithActivities}
                  onChange={e => {
                    const checked = e.target.checked;
                    setOnlyWithActivities(checked);
                    if (checked) {
                      setOnlyWithoutActivities(false);
                      setOnlyPendingWeapons(false);
                    }
                  }}
                  className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                Apenas com habitualidades
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer font-medium select-none">
                <input
                  type="checkbox"
                  checked={onlyWithoutActivities}
                  onChange={e => {
                    const checked = e.target.checked;
                    setOnlyWithoutActivities(checked);
                    if (checked) {
                      setOnlyWithActivities(false);
                      setOnlyPendingWeapons(false);
                    }
                  }}
                  className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                Apenas sem habitualidade
              </label>
              <label
                className={`flex items-center gap-1.5 text-xs cursor-pointer font-semibold select-none ${
                  onlyPendingWeapons ? 'text-amber-800' : 'text-slate-700'
                }`}
                title="Consulta todas as armas com lançamentos de habitualidade do atleta no período (exibindo somente as abaixo de 8) e também inclui atletas sem nenhuma habitualidade no período"
              >
                <input
                  type="checkbox"
                  checked={onlyPendingWeapons}
                  onChange={e => {
                    const checked = e.target.checked;
                    setOnlyPendingWeapons(checked);
                    if (checked) {
                      setOnlyWithActivities(false);
                      setOnlyWithoutActivities(false);
                    }
                  }}
                  className="rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                />
                <span>Armas c/ menos de {MIN_HABITUALITIES_PER_WEAPON} habitualidades</span>
                {athletesWithPendingWeaponsCount > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 leading-none">
                    {athletesWithPendingWeaponsCount}
                  </span>
                )}
              </label>
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: RELATÓRIO GLOBAL DO CLUBE */}
      {activeTab === 'global_habitualidade' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white border border-slate-200 rounded-xl p-4 gap-3">
            <div>
              <h4 className="font-bold text-sm text-slate-900">Relatório Consolidado de Habitualidades do Clube</h4>
              <p className="text-xs text-slate-500">
                Empacota as declarações de todos os <strong>{globalData.length}</strong> atletas selecionados em um único arquivo PDF oficial para envio aos órgãos de fiscalização.
              </p>
              <div className="text-[11px] text-blue-700 font-semibold mt-1">
                {totalClubActivities} registro(s) de habitualidade válido(s) encontrados no período.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportSummaryExcel}
                disabled={globalData.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs py-2.5 px-3.5 rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                title="Exportar planilha resumo com atletas, CPF, CR, total de habitualidades e status de regularidade"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Exportar Excel (Resumo)
              </button>
              <button
                type="button"
                onClick={handleExportCompleteExcel}
                disabled={globalData.length === 0}
                className="bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-xs py-2.5 px-3.5 rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                title="Exportar planilha detalhada com todos os registros individuais de habitualidades, armas, calibres, tiros e eventos"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Exportar Excel (Completo)
              </button>
              <button
                type="button"
                onClick={handleDirectDownloadGlobal}
                disabled={globalData.length === 0 || isDownloadingPdf}
                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs py-2.5 px-4 rounded-xl transition flex items-center gap-2 shadow-xs cursor-pointer"
              >
                {isDownloadingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {pdfProgress || `Gerando PDF (${globalData.length} atletas)...`}
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Baixar Relatório Global (PDF)
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsDpaBaseModalOpen(true)}
                disabled={evaluatedClubAthletes.length === 0}
                className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs py-2.5 px-3.5 rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                title="Gerar arquivo CSV no layout DPA Base filtrando pela quantidade mínima de habitualidades"
              >
                <FileText className="w-4 h-4" />
                Relatório de Afiliados DPA Base
              </button>
            </div>
          </div>

          {/* Contextual Banner when filtering by pending weapons (< 8 per weapon) or zero habitualities */}
          {onlyPendingWeapons && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 leading-relaxed">
                  <span className="font-bold">
                    {globalData.length} atleta(s) pendente(s) no período
                  </span>{' '}
                  ({athletesWithPendingWeaponsOnlyInView} com {totalPendingWeaponsInView} arma(s) abaixo de {MIN_HABITUALITIES_PER_WEAPON} habitualidades e{' '}
                  {athletesWithoutActivitiesInView} sem nenhuma habitualidade entre{' '}
                  <span className="font-semibold">{startDate.split('-').reverse().join('/')}</span> e{' '}
                  <span className="font-semibold">{endDate.split('-').reverse().join('/')}</span>). Exibe somente as armas que ainda não atingiram {MIN_HABITUALITIES_PER_WEAPON} registros.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOnlyPendingWeapons(false)}
                className="text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-lg transition cursor-pointer shrink-0 self-start sm:self-center"
              >
                Limpar filtro
              </button>
            </div>
          )}

          {/* Athletes List Summary Table */}
          <div className="border border-slate-200 rounded-xl overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[260px]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 shadow-2xs">
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-3">Atleta</th>
                  <th className="py-2.5 px-3">CPF</th>
                  <th className="py-2.5 px-3">CR</th>
                  <th className="py-2.5 px-3">
                    {onlyPendingWeapons ? `Armas (< ${MIN_HABITUALITIES_PER_WEAPON} hab.)` : 'Armas Utilizadas'}
                  </th>
                  <th className="py-2.5 px-3 text-center">Habitualidades</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {globalData.map(({ athlete, activities, weaponSummaries, pendingWeaponsCount }) => {
                  const pendingWeapons = weaponSummaries.filter(w => w.isPending);
                  const weaponsToRender = onlyPendingWeapons ? pendingWeapons : weaponSummaries;
                  const showWeaponDetails = onlyPendingWeapons || Boolean(expandedWeaponRows[athlete.id]);
                  const canNotify = pendingWeapons.length > 0 || (onlyPendingWeapons && activities.length === 0);
                  const rawPhone = athlete.cellPhone || athlete.phone || '';
                  const waPhone = formatWhatsAppPhone(rawPhone);
                  const waHref = waPhone && canNotify
                    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(buildPendingNotificationMessage(athlete, pendingWeapons))}`
                    : null;

                  return (
                    <tr key={athlete.id} className="hover:bg-slate-50/70 transition align-top">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{athlete.fullName}</div>
                        {onlyPendingWeapons && rawPhone && (
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            Tel: {rawPhone}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">{athlete.cpf || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">{athlete.crNumber || '—'}</td>
                      <td className="py-2.5 px-3">
                        {weaponSummaries.length === 0 ? (
                          onlyPendingWeapons ? (
                            <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded inline-block">
                              Sem habitualidades no período
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400">Nenhuma</span>
                          )
                        ) : showWeaponDetails ? (
                          <div className="space-y-1 min-w-[240px]">
                            {weaponsToRender.map(w => (
                              <div
                                key={w.weaponId}
                                className={`text-[10.5px] px-2 py-1 rounded-md border flex items-center justify-between gap-2 ${
                                  w.isPending
                                    ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                                }`}
                              >
                                <span className="truncate" title={`${w.manufacturer ? `${w.manufacturer} ` : ''}${w.model} (${w.caliber}) • Série: ${w.serial} • SIGMA: ${w.sigma}${w.ownerLabel ? ` • Origem: ${w.ownerLabel}` : ''}`}>
                                  <strong className="font-semibold">{w.model}</strong>{' '}
                                  <span className="text-[10px] opacity-80">({w.caliber}) • {w.serial}</span>
                                  {w.ownerLabel && w.ownerLabel !== 'Própria' && (
                                    <span className="ml-1 text-[9.5px] font-semibold px-1 py-0.2 rounded bg-white/80 border border-current/20">
                                      {w.ownerLabel}
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={`font-mono font-bold text-[10px] shrink-0 whitespace-nowrap ${
                                    w.isPending ? 'text-amber-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {w.count}/{MIN_HABITUALITIES_PER_WEAPON}
                                  {w.isPending ? ` (faltam ${w.missing})` : ' ✓'}
                                </span>
                              </div>
                            ))}
                            {!onlyPendingWeapons && (
                              <button
                                type="button"
                                onClick={() => setExpandedWeaponRows(prev => ({ ...prev, [athlete.id]: false }))}
                                className="text-[10px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                              >
                                Ocultar armas
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setExpandedWeaponRows(prev => ({ ...prev, [athlete.id]: true }))}
                            className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-700 hover:text-blue-700 cursor-pointer text-left"
                            title={weaponSummaries.map(w => `${w.model} (${w.caliber}) [${w.serial}]: ${w.count}/${MIN_HABITUALITIES_PER_WEAPON}`).join('\n')}
                          >
                            <span>{weaponSummaries.length} arma{weaponSummaries.length > 1 ? 's' : ''}</span>
                            {pendingWeaponsCount > 0 ? (
                              <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                {pendingWeaponsCount} &lt; {MIN_HABITUALITIES_PER_WEAPON}
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                OK
                              </span>
                            )}
                          </button>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-blue-700 font-mono">{activities.length}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {weaponSummaries.length > 0 && pendingWeaponsCount > 0 ? (
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            Pendente ({pendingWeaponsCount}/{weaponSummaries.length} &lt; {MIN_HABITUALITIES_PER_WEAPON})
                          </span>
                        ) : weaponSummaries.length > 0 ? (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                            Regular (todas {MIN_HABITUALITIES_PER_WEAPON}+)
                          </span>
                        ) : activities.length >= MIN_HABITUALITIES_PER_WEAPON ? (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                            Regular ({MIN_HABITUALITIES_PER_WEAPON}+ freq.)
                          </span>
                        ) : activities.length > 0 ? (
                          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                            {activities.length} freq.
                          </span>
                        ) : onlyPendingWeapons ? (
                          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            Sem registros (0/{MIN_HABITUALITIES_PER_WEAPON})
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400">Sem registros</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canNotify && (
                            waHref ? (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-1 rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                                title={
                                  pendingWeapons.length > 0
                                    ? `Enviar aviso via WhatsApp (${rawPhone}) listando as armas abaixo de ${MIN_HABITUALITIES_PER_WEAPON} habitualidades`
                                    : `Enviar aviso via WhatsApp (${rawPhone}) informando ausência de habitualidades no período`
                                }
                              >
                                <MessageCircle className="w-3 h-3" />
                                Notificar
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCopyNotification(athlete, pendingWeapons)}
                                className="text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-1 rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                                title="Atleta sem telefone cadastrado — clique para copiar a mensagem de notificação"
                              >
                                {copiedAthleteId === athlete.id ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    Copiado
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    Copiar aviso
                                  </>
                                )}
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAthleteId(athlete.id);
                              setActiveTab('individual');
                            }}
                            className="text-[11px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2 py-1 rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                            title="Abrir Declaração Individual deste atleta"
                          >
                            <FileText className="w-3 h-3" />
                            Declaração
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {globalData.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-xs text-slate-400">
                      Nenhum atleta encontrado com os filtros aplicados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: DECLARAÇÃO INDIVIDUAL */}
      {activeTab === 'individual' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <div className="sm:col-span-2 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-slate-500 uppercase block">
                  Selecione o Atleta
                </label>
                <span className="text-[10px] text-slate-400 font-medium">
                  {clubAthletes.length} de {allClubAthletes.length} atletas disponíveis
                </span>
              </div>

              {!selectedAthleteId ? (
                <div className="space-y-2">
                  {/* Campo de pesquisa por Nome ou CPF */}
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Pesquisar atleta por Nome ou CPF..."
                      value={athleteSearchQuery}
                      onChange={e => setAthleteSearchQuery(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-8 py-2.5 outline-none focus:ring-2 focus:ring-blue-500 text-xs font-semibold text-slate-800 shadow-xs"
                    />
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    {athleteSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setAthleteSearchQuery('')}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                        title="Limpar pesquisa"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Seletor dropdown com as opções filtradas */}
                  <select
                    value={selectedAthleteId}
                    onChange={e => setSelectedAthleteId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-800 font-semibold focus:border-blue-500 cursor-pointer"
                  >
                    <option value="">
                      {clubAthletes.length === 0
                        ? 'Nenhum atleta encontrado para esta busca'
                        : `Selecione um atleta na lista (${clubAthletes.length} opções)...`}
                    </option>
                    {clubAthletes.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} {u.cpf ? `(CPF: ${u.cpf})` : ''} {u.crNumber ? `— CR: ${u.crNumber}` : ''}
                      </option>
                    ))}
                  </select>

                  {/* Sugestões rápidas com clique direto quando houver busca ativa */}
                  {athleteSearchQuery.trim() && clubAthletes.length > 0 && clubAthletes.length <= 6 && (
                    <div className="bg-white border border-blue-100 rounded-xl p-2 shadow-xs space-y-1">
                      <div className="text-[10px] font-bold text-blue-900 uppercase px-1">
                        Atletas Encontrados ({clubAthletes.length}):
                      </div>
                      <div className="divide-y divide-slate-100">
                        {clubAthletes.map(u => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setSelectedAthleteId(u.id);
                            }}
                            className="w-full text-left p-2 hover:bg-blue-50 rounded-lg transition flex items-center justify-between cursor-pointer group"
                          >
                            <div>
                              <div className="font-bold text-xs text-slate-900 group-hover:text-blue-700">
                                {u.fullName}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                CPF: {u.cpf || 'Não informado'} • CR: {u.crNumber || 'Não informado'}
                              </div>
                            </div>
                            <span className="text-[10px] font-bold px-2.5 py-1 rounded-md bg-blue-100 text-blue-800 group-hover:bg-blue-600 group-hover:text-white transition">
                              Selecionar
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {athleteSearchQuery.trim() && clubAthletes.length === 0 && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 font-medium">
                      Nenhum atleta vinculado encontrado para "{athleteSearchQuery}". Tente buscar por outros termos, apenas os números do CPF ou o primeiro nome.
                    </p>
                  )}
                </div>
              ) : (
                /* Card do atleta selecionado com destaque e botão de troca */
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-sm shadow-xs shrink-0">
                      {(singleAthlete?.fullName || 'A').slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-800 uppercase tracking-wide">
                        Atleta Selecionado
                      </div>
                      <div className="font-bold text-sm text-slate-900">
                        {singleAthlete?.fullName}
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                        CPF: <span className="font-semibold text-slate-800">{singleAthlete?.cpf || 'Não informado'}</span> • CR: <span className="font-semibold text-slate-800">{singleAthlete?.crNumber || 'Não informado'}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAthleteId('')}
                    className="text-xs text-blue-700 hover:text-blue-900 font-bold px-3 py-1.5 bg-white hover:bg-blue-100/70 border border-blue-200 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    Trocar Atleta
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Tipo de Declaração</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDeclarationType('habitualidade')}
                  className={`py-2 px-3 text-xs font-bold rounded-lg border transition ${declarationType === 'habitualidade' ? 'bg-blue-50 border-blue-600 text-blue-900' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
                >
                  Habitualidade
                </button>
                <button
                  type="button"
                  onClick={() => setDeclarationType('filiacao')}
                  className={`py-2 px-3 text-xs font-bold rounded-lg border transition ${declarationType === 'filiacao' ? 'bg-blue-50 border-blue-600 text-blue-900' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
                >
                  Filiação
                </button>
              </div>
            </div>
          </div>

          {selectedAthleteId && singleAthlete && (
            <div className="border border-slate-200 rounded-xl p-5 bg-slate-50 space-y-4">
              <div className="flex justify-between items-center pb-3 border-b border-slate-200">
                <div>
                  <h4 className="font-bold text-sm text-slate-900">{singleAthlete.fullName}</h4>
                  <p className="text-xs text-slate-500">
                    CPF: {singleAthlete.cpf || 'Não informado'} • CR: {singleAthlete.crNumber || 'Não informado'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {declarationType === 'habitualidade' && (
                    <button
                      type="button"
                      onClick={handleExportIndividualExcel}
                      disabled={singleAthleteActivities.length === 0}
                      className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs py-2 px-3.5 rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                      title="Exportar comprovações de habitualidade deste atleta em planilha Excel"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Exportar Excel
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDirectDownloadIndividual}
                    disabled={isDownloadingPdf}
                    className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs py-2 px-4 rounded-xl transition flex items-center gap-2 shadow-xs cursor-pointer"
                  >
                    {isDownloadingPdf ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Gerando PDF...
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        Baixar Declaração (PDF)
                      </>
                    )}
                  </button>
                </div>
              </div>

              {declarationType === 'habitualidade' ? (
                <div className="text-xs text-slate-600 space-y-3">
                  <div>
                    <p className="font-semibold text-slate-800">
                      {singleAthleteActivities.length} habitualidade(s) registrada(s) no período selecionado ({startDate.split('-').reverse().join('/')} a {endDate.split('-').reverse().join('/')}).
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      O documento gerado segue estritamente o cabeçalho oficial do Decreto nº 11.615/2023 com a tabela de comprovações.
                    </p>
                  </div>
                  {singleAthleteWeaponSummaries.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                        Habitualidades por Arma Utilizada (Mínimo {MIN_HABITUALITIES_PER_WEAPON} no período)
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {singleAthleteWeaponSummaries.map(w => (
                          <div
                            key={w.weaponId}
                            className={`text-[11px] px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                              w.isPending
                                ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                                : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold truncate">
                                {w.manufacturer ? `${w.manufacturer} ` : ''}{w.model} ({w.caliber})
                              </div>
                              <div className="text-[10px] font-mono opacity-80 truncate">
                                Série: {w.serial}{w.sigma !== 'N/A' ? ` • SIGMA: ${w.sigma}` : ''}
                              </div>
                            </div>
                            <span
                              className={`font-mono font-bold text-[10.5px] shrink-0 whitespace-nowrap ${
                                w.isPending ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {w.count}/{MIN_HABITUALITIES_PER_WEAPON}
                              {w.isPending ? ` (faltam ${w.missing})` : ' ✓'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-600 leading-relaxed">
                  <p>
                    Declaração de filiação ativa regular comprovando adimplência e vínculo do atleta ao clube.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {/* MODAL RELATÓRIO DE AFILIADOS DPA BASE */}
      {isDpaBaseModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsDpaBaseModalOpen(false);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-indigo-700 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-200" />
                <h3 className="font-bold text-sm">Relatório de Afiliados DPA Base</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDpaBaseModalOpen(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Informe a quantidade mínima de habitualidades que o atleta deve possuir no período selecionado (<strong>{startDate.split('-').reverse().join('/')}</strong> a <strong>{endDate.split('-').reverse().join('/')}</strong>) para constar no arquivo CSV.
              </p>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Quantas Habitualidades
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={dpaMinHabitualities}
                  onChange={(e) => setDpaMinHabitualities(e.target.value)}
                  placeholder="Ex: 1 ou 8"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold text-slate-800"
                  autoFocus
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between">
                <span>Atletas que atendem ao filtro:</span>
                <span className={`font-bold ${dpaMatchingAthletes.length > 0 ? 'text-indigo-700' : 'text-amber-600'}`}>
                  {dpaParsedMin === null ? '—' : `${dpaMatchingAthletes.length} atleta(s)`}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDpaBaseModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleGenerateDpaBaseCsv}
                  disabled={dpaParsedMin === null || dpaMatchingAthletes.length === 0}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Gerar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
