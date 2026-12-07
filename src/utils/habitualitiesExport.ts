import { User, Club } from '../types';

export interface HabitualityItemExport {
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

export interface WeaponHabitualitySummary {
  weaponId: string;
  model: string;
  manufacturer: string;
  caliber: string;
  serial: string;
  sigma: string;
  ownerLabel?: string;
  count: number;
  missing: number;
  isPending: boolean;
}

export interface GlobalHabitualityAthlete {
  athlete: User;
  activities: HabitualityItemExport[];
  weaponSummaries?: WeaponHabitualitySummary[];
  pendingWeaponsCount?: number;
}

export interface ClubExportInfo {
  name: string;
  fantasyName?: string;
  crNumber?: string;
  cnpj?: string;
  cityState?: string;
}

export function formatExitAndDuration(
  entryDate: Date,
  rawExit?: string,
  rawDurationMinutes?: number,
  rawDurationText?: string
): { exitTimeFormatted: string; durationFormatted: string } {
  let exitTimeFormatted = '-';
  let durationFormatted = '-';

  if (rawExit && rawExit.trim()) {
    const trimmed = rawExit.trim();
    if (trimmed.includes('T')) {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) {
        exitTimeFormatted = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
      }
    } else if (trimmed.includes(':')) {
      const parts = trimmed.split(':');
      if (parts.length >= 2) {
        exitTimeFormatted = `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
      }
    } else {
      exitTimeFormatted = trimmed;
    }
  }

  if (rawDurationText && rawDurationText.trim()) {
    durationFormatted = rawDurationText.trim();
  } else if (typeof rawDurationMinutes === 'number' && rawDurationMinutes > 0) {
    const h = Math.floor(rawDurationMinutes / 60);
    const m = rawDurationMinutes % 60;
    durationFormatted = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m} min`;
  } else if (exitTimeFormatted !== '-' && entryDate && !isNaN(entryDate.getTime())) {
    const entryH = entryDate.getHours();
    const entryM = entryDate.getMinutes();
    const [exitHStr, exitMStr] = exitTimeFormatted.split(':');
    const exitH = parseInt(exitHStr, 10);
    const exitM = parseInt(exitMStr, 10);
    if (!isNaN(exitH) && !isNaN(exitM)) {
      let diffMin = (exitH * 60 + exitM) - (entryH * 60 + entryM);
      if (diffMin > 0) {
        const h = Math.floor(diffMin / 60);
        const m = diffMin % 60;
        durationFormatted = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m} min`;
      }
    }
  }

  if (exitTimeFormatted === '-' && typeof rawDurationMinutes === 'number' && rawDurationMinutes > 0 && entryDate && !isNaN(entryDate.getTime())) {
    const exitD = new Date(entryDate.getTime() + rawDurationMinutes * 60000);
    exitTimeFormatted = exitD.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  }

  return { exitTimeFormatted, durationFormatted };
}

const slug = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function triggerExcelDownload(html: string, filename: string) {
  const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cleanFilename = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  a.download = cleanFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function wrapExcelHtml(title: string, content: string): string {
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <!--[if gte mso 9]>
  <xml>
    <x:ExcelWorkbook>
      <x:ExcelWorksheets>
        <x:ExcelWorksheet>
          <x:Name>${title.slice(0, 31)}</x:Name>
          <x:WorksheetOptions>
            <x:DisplayGridlines/>
          </x:WorksheetOptions>
        </x:ExcelWorksheet>
      </x:ExcelWorksheets>
    </x:ExcelWorkbook>
  </xml>
  <![endif]-->
  <style>
    body { font-family: Arial, sans-serif; }
    table { border-collapse: collapse; width: 100%; }
    th { font-family: Arial, sans-serif; }
    td { font-family: Arial, sans-serif; }
  </style>
</head>
<body>
  ${content}
</body>
</html>`;
}

/**
 * Exporta o resumo consolidado de atletas do clube (Atleta, CPF, CR, Telefone, Armas Utilizadas, Habitualidades, Status)
 */
export function exportClubHabitualitiesSummaryToExcel(params: {
  club: ClubExportInfo;
  startDate: string;
  endDate: string;
  globalData: GlobalHabitualityAthlete[];
  filterLabel?: string;
  onlyPendingWeaponsMode?: boolean;
}) {
  const { club, startDate, endDate, globalData, filterLabel, onlyPendingWeaponsMode } = params;
  const now = new Date().toLocaleString('pt-BR');
  const periodStr = `${startDate.split('-').reverse().join('/')} a ${endDate.split('-').reverse().join('/')}`;
  const totalActivities = globalData.reduce((acc, curr) => acc + curr.activities.length, 0);

  const headers = [
    'Nº',
    'Atleta',
    'CPF',
    'CR',
    'Telefone / WhatsApp',
    'Armas Utilizadas',
    'Armas < 8 Hab.',
    'Habitualidades',
    'Situação Regularidade',
    onlyPendingWeaponsMode ? 'Armas Abaixo de 8 Habitualidades (Período)' : 'Detalhamento por Arma Utilizada (Período)'
  ];

  const headerCells = headers
    .map(h => `<th style="background-color:#1e3a8a;color:#ffffff;font-weight:bold;padding:8px 10px;border:1px solid #94a3b8;text-align:center;font-size:11px;white-space:nowrap;">${h}</th>`)
    .join('');

  const sortedGlobalData = [...globalData].sort((a, b) =>
    (a.athlete.fullName || '').localeCompare(b.athlete.fullName || '')
  );

  const rowCells = sortedGlobalData
    .map((item, idx) => {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      const summaries = item.weaponSummaries || [];
      const pendingSummaries = summaries.filter(w => w.isPending);
      const pendingCount = item.pendingWeaponsCount ?? pendingSummaries.length;
      const hasWeapons = summaries.length > 0;
      const phoneText = item.athlete.cellPhone || item.athlete.phone || '—';

      let statusText: string;
      let statusColor: string;
      if (hasWeapons && pendingCount > 0) {
        statusText = `Pendente (${pendingCount}/${summaries.length} arma${summaries.length > 1 ? 's' : ''} < 8)`;
        statusColor = 'color:#b45309;font-weight:bold;';
      } else if (hasWeapons) {
        statusText = 'Regular (todas armas 8+)';
        statusColor = 'color:#047857;font-weight:bold;';
      } else if (item.activities.length >= 8) {
        statusText = 'Regular (8+ freq.)';
        statusColor = 'color:#047857;font-weight:bold;';
      } else if (item.activities.length > 0) {
        statusText = `${item.activities.length} freq.`;
        statusColor = 'color:#1d4ed8;font-weight:bold;';
      } else if (onlyPendingWeaponsMode) {
        statusText = 'Sem registros (0/8)';
        statusColor = 'color:#be123c;font-weight:bold;';
      } else {
        statusText = 'Sem registros';
        statusColor = 'color:#94a3b8;';
      }

      const listForExport = onlyPendingWeaponsMode ? pendingSummaries : summaries;
      const weaponsDetailText = listForExport.length > 0
        ? listForExport
            .map(w => {
              const ownerSuffix = w.ownerLabel && w.ownerLabel !== 'Própria' ? ` [${w.ownerLabel}]` : '';
              const label = `${w.manufacturer ? `${w.manufacturer} ` : ''}${w.model} (${w.caliber}) [Série: ${w.serial}]${ownerSuffix}`;
              return w.isPending
                ? `${label}: ${w.count}/8 (faltam ${w.missing})`
                : `${label}: ${w.count}/8 (OK)`;
            })
            .join(' | ')
        : 'Sem registros no período';

      return `<tr>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;">${idx + 1}</td>
        <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:11px;font-weight:bold;color:#0f172a;">${item.athlete.fullName || '—'}</td>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10.5px;font-family:monospace;">${item.athlete.cpf || '—'}</td>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10.5px;font-family:monospace;">${item.athlete.crNumber || '—'}</td>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10.5px;font-family:monospace;">${phoneText}</td>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:11px;font-weight:bold;color:#334155;">${summaries.length}</td>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:11px;font-weight:bold;color:${pendingCount > 0 ? '#b45309' : '#047857'};">${pendingCount}</td>
        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:11px;font-weight:bold;color:#1e40af;">${item.activities.length}</td>
        <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10.5px;${statusColor}">${statusText}</td>
        <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;color:#334155;">${weaponsDetailText}</td>
      </tr>`;
    })
    .join('');

  const content = `
    <table style="margin-bottom:14px;">
      <tr><td colspan="${headers.length}" style="font-size:16px;font-weight:bold;color:#1e3a8a;">G&G Competições — Relatório Consolidado de Habitualidades do Clube</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:13px;font-weight:bold;color:#0f172a;">${club.name} ${club.fantasyName ? `(${club.fantasyName})` : ''}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:11px;color:#334155;">CR: ${club.crNumber || 'N/A'} • CNPJ: ${club.cnpj || 'N/A'}${club.cityState ? ` • ${club.cityState}` : ''}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:11px;color:#475569;">Período: ${periodStr}${filterLabel ? ` • Filtro: ${filterLabel}` : ''} • Total de Atletas: ${globalData.length} • Total de Habitualidades Válidas: ${totalActivities}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:10px;color:#64748b;font-style:italic;">Emitido em: ${now}</td></tr>
    </table>

    <table>
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rowCells}</tbody>
    </table>

    <p style="font-size:9.5px;color:#94a3b8;margin-top:14px;font-style:italic;">
      Planilha oficial gerada automaticamente pelo sistema G&G Competições conforme Decreto nº 11.615/2023.
    </p>
  `;

  const filename = `relatorio_habitualidades_resumo_${slug(club.fantasyName || club.name)}_${startDate}_a_${endDate}.xls`;
  triggerExcelDownload(wrapExcelHtml('Resumo Habitualidades', content), filename);
}

/**
 * Exporta o relatório detalhado completo com todos os registros individuais de habitualidades de todos os atletas
 */
export function exportClubHabitualitiesCompleteToExcel(params: {
  club: ClubExportInfo;
  startDate: string;
  endDate: string;
  globalData: GlobalHabitualityAthlete[];
}) {
  const { club, startDate, endDate, globalData } = params;
  const now = new Date().toLocaleString('pt-BR');
  const periodStr = `${startDate.split('-').reverse().join('/')} a ${endDate.split('-').reverse().join('/')}`;

  // Flatten all activities
  const flatActivities: { athlete: User; activity: HabitualityItemExport }[] = [];
  globalData.forEach(({ athlete, activities }) => {
    activities.forEach(activity => {
      flatActivities.push({ athlete, activity });
    });
  });

  // Ordenação estritamente cronológica crescente por data e hora (desempate por nome do atleta)
  flatActivities.sort((a, b) => {
    const timeA = a.activity.rawDate instanceof Date ? a.activity.rawDate.getTime() : new Date(a.activity.rawDate).getTime();
    const timeB = b.activity.rawDate instanceof Date ? b.activity.rawDate.getTime() : new Date(b.activity.rawDate).getTime();
    if (timeA !== timeB) return timeA - timeB;
    return (a.athlete.fullName || '').localeCompare(b.athlete.fullName || '');
  });

  const headers = [
    'Ordem',
    'Data',
    'Hora Chegada',
    'Hora Saída',
    'Permanência',
    'Atleta',
    'CPF',
    'CR',
    'Tipo de Evento',
    'Nome do Evento / Prova',
    'Modalidade',
    'Classe da Arma',
    'Arma / Modelo',
    'Calibre',
    'Nº de Série / Registro',
    'SIGMA',
    'Qtd Tiros',
    'Pontuação',
    'Origem da Arma',
    'Origem da Munição'
  ];

  const headerCells = headers
    .map(h => `<th style="background-color:#0f766e;color:#ffffff;font-weight:bold;padding:8px 8px;border:1px solid #5eead4;text-align:center;font-size:10.5px;white-space:nowrap;">${h}</th>`)
    .join('');

  const rowCells = flatActivities
    .map((item, idx) => {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f0fdfa';
      const a = item.athlete;
      const act = item.activity;

      return `<tr>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;">${idx + 1}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;white-space:nowrap;">${act.dateFormatted}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.timeFormatted}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.exitTimeFormatted || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.durationFormatted || '—'}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10.5px;font-weight:bold;color:#0f172a;white-space:nowrap;">${a.fullName || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-family:monospace;white-space:nowrap;">${a.cpf || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-family:monospace;white-space:nowrap;">${a.crNumber || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:600;color:#0f766e;">${act.eventType}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;color:#334155;">${act.eventName}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;color:#334155;">${act.modality || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.weaponClass || '—'}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;font-weight:600;">${act.model || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;">${act.caliber || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-family:monospace;">${act.weaponNumber || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-family:monospace;">${act.sigma || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;color:#0f172a;">${act.shotsCount}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.score}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.weaponOwnerText}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.ammoOwnerText}</td>
      </tr>`;
    })
    .join('');

  const content = `
    <table style="margin-bottom:14px;">
      <tr><td colspan="${headers.length}" style="font-size:16px;font-weight:bold;color:#0f766e;">G&G Competições — Relatório Completo de Habitualidades do Clube</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:13px;font-weight:bold;color:#0f172a;">${club.name} ${club.fantasyName ? `(${club.fantasyName})` : ''}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:11px;color:#334155;">CR: ${club.crNumber || 'N/A'} • CNPJ: ${club.cnpj || 'N/A'}${club.cityState ? ` • ${club.cityState}` : ''}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:11px;color:#475569;">Período: ${periodStr} • Total de Registros de Habitualidade: ${flatActivities.length} • Total de Atletas: ${globalData.length}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:10px;color:#64748b;font-style:italic;">Emitido em: ${now}</td></tr>
    </table>

    <table>
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rowCells}</tbody>
    </table>

    <p style="font-size:9.5px;color:#94a3b8;margin-top:14px;font-style:italic;">
      Documento para auditoria e controle de comprovações de habitualidades de tiro desportivo conforme Decreto nº 11.615/2023.
    </p>
  `;

  const filename = `relatorio_habitualidades_completo_${slug(club.fantasyName || club.name)}_${startDate}_a_${endDate}.xls`;
  triggerExcelDownload(wrapExcelHtml('Detalhamento Habitualidades', content), filename);
}

/**
 * Exporta a declaração de habitualidade detalhada de um atleta específico
 */
export function exportIndividualHabitualityToExcel(params: {
  club: ClubExportInfo;
  startDate: string;
  endDate: string;
  athlete: User;
  activities: HabitualityItemExport[];
}) {
  const { club, startDate, endDate, athlete, activities } = params;
  const now = new Date().toLocaleString('pt-BR');
  const periodStr = `${startDate.split('-').reverse().join('/')} a ${endDate.split('-').reverse().join('/')}`;

  const headers = [
    'Ordem',
    'Data',
    'Hora Chegada',
    'Hora Saída',
    'Permanência',
    'Tipo de Evento',
    'Nome do Evento / Prova',
    'Modalidade',
    'Classe da Arma',
    'Arma / Modelo',
    'Calibre',
    'Nº de Série / Registro',
    'SIGMA',
    'Qtd Tiros',
    'Pontuação',
    'Origem da Arma',
    'Origem da Munição'
  ];

  const headerCells = headers
    .map(h => `<th style="background-color:#1e3a8a;color:#ffffff;font-weight:bold;padding:8px 8px;border:1px solid #94a3b8;text-align:center;font-size:10.5px;white-space:nowrap;">${h}</th>`)
    .join('');

  // Ordenação estritamente cronológica crescente por data e hora
  const sortedActivities = [...activities].sort((a, b) => {
    const timeA = a.rawDate instanceof Date ? a.rawDate.getTime() : new Date(a.rawDate).getTime();
    const timeB = b.rawDate instanceof Date ? b.rawDate.getTime() : new Date(b.rawDate).getTime();
    return timeA - timeB;
  });

  const rowCells = sortedActivities
    .map((act, idx) => {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';

      return `<tr>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;">${idx + 1}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;white-space:nowrap;">${act.dateFormatted}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.timeFormatted}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.exitTimeFormatted || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.durationFormatted || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:600;color:#1e40af;">${act.eventType}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;color:#334155;">${act.eventName}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;color:#334155;">${act.modality || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.weaponClass || '—'}</td>
        <td style="padding:5px 8px;border:1px solid #cbd5e1;text-align:left;background-color:${bg};font-size:10px;font-weight:600;">${act.model || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;">${act.caliber || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-family:monospace;">${act.weaponNumber || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-family:monospace;">${act.sigma || '—'}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;font-weight:bold;color:#0f172a;">${act.shotsCount}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.score}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.weaponOwnerText}</td>
        <td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center;background-color:${bg};font-size:10px;">${act.ammoOwnerText}</td>
      </tr>`;
    })
    .join('');

  const content = `
    <table style="margin-bottom:14px;">
      <tr><td colspan="${headers.length}" style="font-size:16px;font-weight:bold;color:#1e3a8a;">G&G Competições — Declaração de Habitualidade de Tiro Desportivo</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:13px;font-weight:bold;color:#0f172a;">Atleta: ${athlete.fullName || 'Não informado'} • CPF: ${athlete.cpf || 'Não informado'} • CR: ${athlete.crNumber || 'Emissão pendente'}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:11px;color:#334155;">Clube: ${club.name} ${club.fantasyName ? `(${club.fantasyName})` : ''} • CR: ${club.crNumber || 'N/A'} • CNPJ: ${club.cnpj || 'N/A'}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:11px;color:#475569;">Período: ${periodStr} • Total de Habitualidades: ${activities.length}</td></tr>
      <tr><td colspan="${headers.length}" style="font-size:10px;color:#64748b;font-style:italic;">Emitido em: ${now}</td></tr>
    </table>

    <table>
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${rowCells}</tbody>
    </table>

    <p style="font-size:9.5px;color:#94a3b8;margin-top:14px;font-style:italic;">
      Documento comprobatório de participações em treinamentos e/ou competições de tiro (art. 35 do Decreto nº 11.615/2023).
    </p>
  `;

  const filename = `declaracao_habitualidade_${slug(athlete.fullName || 'atleta')}_${startDate}_a_${endDate}.xls`;
  triggerExcelDownload(wrapExcelHtml('Habitualidades Atleta', content), filename);
}
