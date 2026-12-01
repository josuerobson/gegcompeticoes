/**
 * Utilitários para sincronização estrita com o fuso horário oficial de Brasília / São Paulo (America/Sao_Paulo - UTC-3).
 *
 * Evita bugs onde o horário UTC (GMT+0) grava treinos e competições após as 22:00
 * (horário em que os estandes de tiro obrigatoriamente já estão fechados pela regulamentação do Exército / SFPC).
 */

export const SAO_PAULO_TZ = 'America/Sao_Paulo';

/**
 * Retorna string YYYY-MM-DDTHH:mm estritamente no fuso horário de São Paulo (UTC-3),
 * ideal para inputs do tipo datetime-local.
 */
export function getLocalSaoPauloDateTime(date?: Date | string | null): string {
  const d = date ? (typeof date === 'string' ? new Date(date) : date) : new Date();
  if (isNaN(d.getTime())) return '';

  const formatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });

  const parts: Record<string, string> = {};
  formatter.formatToParts(d).forEach(p => { parts[p.type] = p.value; });
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/**
 * Retorna string YYYY-MM-DD estritamente no fuso horário de São Paulo.
 */
export function getLocalSaoPauloDate(date?: Date | string | null): string {
  const d = date ? (typeof date === 'string' ? new Date(date) : date) : new Date();
  if (isNaN(d.getTime())) return '';

  const formatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const parts: Record<string, string> = {};
  formatter.formatToParts(d).forEach(p => { parts[p.type] = p.value; });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Retorna string HH:mm estritamente no fuso horário de São Paulo.
 */
export function getLocalSaoPauloTime(date?: Date | string | null): string {
  const d = date ? (typeof date === 'string' ? new Date(date) : date) : new Date();
  if (isNaN(d.getTime())) return '';

  const formatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });

  return formatter.format(d);
}

/**
 * Formata qualquer data ou timestamp (mesmo que venha em UTC ISO do banco/backend)
 * para exibição em português no padrão DD/MM/AAAA às HH:mm no fuso de São Paulo.
 */
export function formatDisplayDateTime(val?: string | Date | null): string {
  if (!val) return 'Data não informada';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return 'Data não informada';
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: SAO_PAULO_TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(val).replace(',', ' às');
  }

  const str = String(val).trim();
  if (!str) return 'Data não informada';

  // Se for ISO completo com Z ou offset UTC ou horário UTC de banco
  if (str.includes('Z') || /[+-]\d{2}(?::?\d{2})?$/.test(str) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('pt-BR', {
        timeZone: SAO_PAULO_TZ,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(parsed).replace(',', ' às');
    }
  }

  // Se já for DD/MM/YYYY [HH:mm]
  const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (brMatch) {
    const [, d, m, y, hh, mm] = brMatch;
    const timePart = hh !== undefined ? ` às ${hh.padStart(2, '0')}:${mm.padStart(2, '0')}` : '';
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}${timePart}`;
  }

  // Se for YYYY-MM-DD ou YYYY-MM-DD HH:mm:ss sem timezone
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (isoMatch) {
    const [, y, m, d, hh, mm] = isoMatch;
    const timePart = hh !== undefined ? ` às ${hh.padStart(2, '0')}:${mm.padStart(2, '0')}` : '';
    return `${d}/${m}/${y}${timePart}`;
  }

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: SAO_PAULO_TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(parsed).replace(',', ' às');
  }

  return str;
}

/**
 * Formata uma data pura (YYYY-MM-DD) ou timestamp (ISO/Date) para exibição em português (DD/MM/AAAA)
 * SEM sofrer deslocamento de fuso horário (-1 dia) quando a string é apenas data ISO (ex: "2026-12-01").
 *
 * Por padrão do ECMAScript, `new Date("2026-12-01")` é interpretado como meia-noite UTC
 * (2026-12-01T00:00:00.000Z), que em America/Sao_Paulo (UTC-3) retrocede para 30/11/2026 21:00.
 * Esta função extrai dia/mês/ano diretamente quando não há fuso/horário, preservando a data exata cadastrada.
 */
export function formatDisplayDate(val?: string | Date | null, fallback = ''): string {
  if (!val) return fallback;
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return fallback;
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: SAO_PAULO_TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(val);
  }

  const str = String(val).trim();
  if (!str) return fallback;

  // Data pura ISO YYYY-MM-DD (sem horário/fuso): não passar por new Date() para evitar UTC-3 = dia anterior
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const [, y, m, d] = isoDateOnly;
    return `${d}/${m}/${y}`;
  }

  // Já está no padrão BR DD/MM/YYYY (com ou sem horário após espaço)
  const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
  if (brMatch) {
    const [, d, m, y] = brMatch;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }

  // ISO com horário explícito mas SEM timezone (ex: "2026-12-01T14:30:00" ou "2026-12-01 14:30:00")
  const hasExplicitTz = /[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(str) && /(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(str);
  if (!hasExplicitTz) {
    const isoNoTz = str.match(/^(\d{4})-(\d{2})-(\d{2})[T\s]/);
    if (isoNoTz) {
      const [, y, m, d] = isoNoTz;
      return `${d}/${m}/${y}`;
    }
  }

  // Timestamp completo com Z ou offset explícito (ex: created_at, checkin_at, registered_at)
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: SAO_PAULO_TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(parsed);
  }

  return str;
}

/**
 * Extrai o ano (4 dígitos) de uma data pura (YYYY-MM-DD) ou timestamp sem sofrer
 * deslocamento de fuso horário (evita que "2026-01-01" vire 2025 em UTC-3).
 */
export function getDateYear(val?: string | Date | null): number | null {
  if (!val) return null;
  if (typeof val === 'string') {
    const str = val.trim();
    const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDateOnly) {
      return Number(isoDateOnly[1]);
    }
    const hasExplicitTz = /[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(str) && /(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(str);
    const isoNoTz = !hasExplicitTz ? str.match(/^(\d{4})-(\d{2})-(\d{2})[T\s]/) : null;
    if (isoNoTz) {
      return Number(isoNoTz[1]);
    }
    const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brMatch) {
      return Number(brMatch[3]);
    }
  }
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return null;
  const yearStr = new Intl.DateTimeFormat('en-US', {
    timeZone: SAO_PAULO_TZ,
    year: 'numeric',
  }).format(d);
  const y = Number(yearStr);
  return isNaN(y) ? null : y;
}

/**
 * Calcula a quantidade de dias restantes até uma determinada data (positiva no futuro, negativa se vencida, 0 se hoje).
 */
export function getDaysUntilDate(dateStr?: string | Date | null): number | null {
  if (!dateStr) return null;
  let d: Date;
  if (dateStr instanceof Date) {
    d = new Date(dateStr.getTime());
  } else {
    const raw = String(dateStr).trim();
    if (!raw) return null;
    const parts = raw.includes('T') ? raw.split('T')[0] : raw;
    if (parts.includes('-')) {
      const [y, m, day] = parts.split('-').map(Number);
      d = new Date(y, m - 1, day);
    } else if (parts.includes('/')) {
      const [day, m, y] = parts.split('/').map(Number);
      d = new Date(y, m - 1, day);
    } else {
      d = new Date(raw);
    }
  }
  if (isNaN(d.getTime())) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);

  const diffTime = d.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

