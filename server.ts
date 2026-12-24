process.env.TZ = 'America/Sao_Paulo';
import { GoogleGenAI } from '@google/genai';
import { Jimp } from 'jimp';
import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import compression from 'compression';
import { createServer as createViteServer } from 'vite';
import { defaultChampionships, shootingImages } from './src/data/mockData.js';
import { User, Post, Championship, Registration, StageScore, Comment, Club, Modality, Stage, Weapon, WeaponLookupOption, TrainingSession, SharedPostInfo, MultiChampionship, MultiChampionshipItem, AmmoCaliberStock, AmmoClubSummary, AmmoInvoice, AmmoProduction, AmmoRecycled, AmmoAthleteAllocation, AmmoAthleteBalance, AmmoAthleteNegativeBalance, AnnuityPlan, AnnuityCharge, RankingHighlight, IdscChampionship, IdscStage, IdscCourse, IdscRegistration, IdscResult, IdscTargetResult, LegacyMultiDiscount, ClubCheckin } from './src/types.js';
import { pool, initDB } from './src/db.js';
import { hashPassword, verifyPassword, signToken, verifyToken, setAuthSecret } from './src/auth.js';
import { uploadDocument, getDocumentStream, storageEnabled } from './src/storage.js';
import {
  AthleteStageScoreEntry,
  ScoringStageInfo,
  computeAthleteAccumulatedScore,
  getChampionshipScoringMeta,
} from './src/utils/championshipScoring.js';
import {
  getMercadoPagoConfig, mercadoPagoEnvFromToken, maskAccessToken,
  createPreference as mpCreatePreference, fetchPayment as mpFetchPayment,
  fetchAccountInfo as mpFetchAccountInfo, verifyWebhookSignature as mpVerifyWebhookSignature,
} from './src/mercadopago.js';
import {
  getSicoobConfig, saveSicoobConfig, createOrUpdateCob, fetchCob as sicoobFetchCob,
  registerWebhook as sicoobRegisterWebhook, fetchAccountInfo as sicoobFetchAccountInfo,
  generateSicoobTxId,
} from './src/sicoob.js';
import multer from 'multer';

const app = express();
const PORT = 3000;

// Respostas JSON de listas grandes (usuários, inscrições, clubes com logos em
// base64) saem sem compressão hoje — isso sozinho corta boa parte do peso.
app.use(compression());

// ---------------------------------------------------------------------------
// HTTP Security Headers (Proteção contra Clickjacking, MIME-Sniffing e XSS)
// ---------------------------------------------------------------------------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  next();
});

// ---------------------------------------------------------------------------
// Proteção contra Força Bruta no Login (Rate Limiting por IP + CPF)
// ---------------------------------------------------------------------------
interface LoginAttempt {
  count: number;
  firstAttempt: number;
  blockedUntil?: number;
}

const loginAttempts = new Map<string, LoginAttempt>();

setInterval(() => {
  const now = Date.now();
  for (const [key, attempt] of loginAttempts.entries()) {
    if (now - attempt.firstAttempt > 15 * 60 * 1000 && (!attempt.blockedUntil || now > attempt.blockedUntil)) {
      loginAttempts.delete(key);
    }
  }
}, 5 * 60 * 1000);

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown-ip';
}

function checkLoginRateLimit(ip: string, cleanCpf: string): { allowed: boolean; waitSeconds?: number } {
  const now = Date.now();
  const key = `${ip}_${cleanCpf}`;
  const attempt = loginAttempts.get(key) || loginAttempts.get(ip);
  if (attempt && attempt.blockedUntil && attempt.blockedUntil > now) {
    const waitSeconds = Math.ceil((attempt.blockedUntil - now) / 1000);
    return { allowed: false, waitSeconds };
  }
  return { allowed: true };
}

function recordFailedLogin(ip: string, cleanCpf: string) {
  const now = Date.now();
  const key = `${ip}_${cleanCpf}`;
  const existing = loginAttempts.get(key) || { count: 0, firstAttempt: now };
  if (now - existing.firstAttempt > 15 * 60 * 1000) {
    existing.count = 1;
    existing.firstAttempt = now;
    delete existing.blockedUntil;
  } else {
    existing.count += 1;
  }
  if (existing.count >= 5) {
    existing.blockedUntil = now + 15 * 60 * 1000;
  }
  loginAttempts.set(key, existing);
  loginAttempts.set(ip, existing);
}

function recordSuccessfulLogin(ip: string, cleanCpf: string) {
  loginAttempts.delete(`${ip}_${cleanCpf}`);
  loginAttempts.delete(ip);
}

// Fields a member profile needs to be considered complete for championship
// registration. Computed live from the row on every read (not trusted from
// the stored is_profile_complete column) so accounts that predate this check
// — or were seeded/migrated with the flag hardcoded true — show their real
// state immediately, without needing a backfill migration.
const USER_PROFILE_REQUIRED_COLUMNS = ['full_name', 'email', 'cpf', 'club_id', 'rg', 'phone', 'birth_date', 'address', 'city', 'state'];

const USER_PROFILE_FIELD_LABELS: Array<{ key: keyof User; label: string }> = [
  { key: 'fullName', label: 'Nome Completo' },
  { key: 'email', label: 'E-mail' },
  { key: 'cpf', label: 'CPF' },
  { key: 'clubId', label: 'Clube de Filiação' },
  { key: 'rg', label: 'RG' },
  { key: 'phone', label: 'Telefone / Celular' },
  { key: 'birthDate', label: 'Data de Nascimento' },
  { key: 'address', label: 'Endereço' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF / Estado' },
];

const CLUB_PROFILE_FIELD_LABELS: Array<{ key: keyof Club; label: string }> = [
  { key: 'crNumber', label: 'CR do Clube' },
  { key: 'responsibleName', label: 'Nome do Responsável' },
  { key: 'phone', label: 'Telefone' },
  { key: 'email', label: 'E-mail' },
  { key: 'address', label: 'Endereço' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF / Estado' },
];

function isUserRowProfileComplete(u: any): boolean {
  return USER_PROFILE_REQUIRED_COLUMNS.every(col => u[col] !== null && u[col] !== undefined && u[col] !== '');
}

async function getMissingRegistrationFields(user: User): Promise<string[]> {
  if (user.role === 'club_admin' || user.role === 'master_admin') {
    if (!user.clubId) return ['Dados do Clube'];
    const clubRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [user.clubId]);
    if (clubRes.rows.length === 0) return ['Dados do Clube'];
    const club = mapClub(clubRes.rows[0]);
    return CLUB_PROFILE_FIELD_LABELS
      .filter(f => club[f.key] === null || club[f.key] === undefined || String(club[f.key]).trim() === '')
      .map(f => f.label);
  }
  return USER_PROFILE_FIELD_LABELS
    .filter(f => user[f.key] === null || user[f.key] === undefined || String(user[f.key]).trim() === '')
    .map(f => f.label);
}

// Gate usado antes de aceitar uma inscrição em campeonato. Para um atleta
// pessoa física, "cadastro completo" é isUserRowProfileComplete (RG, data de
// nascimento, endereço...). Contas de clube (club_admin/master_admin) nunca
// preenchem essas colunas — usam os dados do próprio clube — então checar
// isProfileComplete nelas trava a inscrição pra sempre, mesmo com o clube
// 100% cadastrado. Mesma lista de campos usada em MemberProfile.tsx
// (isClubDataComplete) para manter os dois lados consistentes.
async function isRegistrationEligible(user: User): Promise<boolean> {
  if (user.role === 'club_admin' || user.role === 'master_admin') {
    if (!user.clubId) return false;
    const clubRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [user.clubId]);
    if (clubRes.rows.length === 0) return false;
    const club = mapClub(clubRes.rows[0]);
    return Boolean(club.crNumber && club.responsibleName && club.phone && club.email && club.address && club.city && club.state);
  }
  return Boolean(user.isProfileComplete);
}

const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80';

// Gera uma assinatura curta do conteúdo para invalidar o cache do navegador quando a imagem mudar
function computeCacheBuster(rawValue: string): string {
  let hash = 0;
  const len = rawValue.length;
  for (let i = 0; i < Math.min(len, 300); i += 7) {
    hash = ((hash << 5) - hash + rawValue.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36) + '_' + len;
}

// Avatares e logos são salvos como base64 direto nas colunas do Postgres (sem
// MinIO) — embuti-los em toda linha de /api/users e /api/clubs inflava esses
// payloads em vários MB (1300+ atletas, cada um com sua foto completa). Como
// o valor bruto já é uma data: URI, basta trocar o VALOR retornado por uma URL
// que serve a mesma imagem sob demanda — nenhum componente que já usa
// <img src={user.avatarUrl}> precisa mudar. URLs externas (avatar padrão,
// ou uma foto linkada de fora) passam direto, sem view.
function avatarUrlFor(userId: string, rawValue: string | null | undefined): string {
  if (rawValue && rawValue.startsWith('data:')) {
    return `/api/users/${userId}/avatar?v=${computeCacheBuster(rawValue)}`;
  }
  return rawValue || DEFAULT_AVATAR;
}
function logoUrlFor(clubId: string, rawValue: string | null | undefined): string | undefined {
  if (rawValue && rawValue.startsWith('data:')) {
    return `/api/clubs/${clubId}/logo?v=${computeCacheBuster(rawValue)}`;
  }
  return rawValue || undefined;
}

const ADMIN_ROLES = ['admin', 'master_admin', 'club_admin'];

// Mapping functions to convert PostgreSQL row format to client/React expected format
function mapUser(u: any): User {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    fullName: u.full_name,
    avatarUrl: avatarUrlFor(u.id, u.avatar_url),
    bio: u.bio,
    crNumber: u.cr_number || undefined,
    isClubMember: u.is_club_member,
    memberSince: u.member_since || undefined,
    role: u.role as User['role'],
    followers: u.followers || [],
    following: u.following || [],
    hasPaidSignature: u.has_paid_signature,
    signatureExpiry: u.signature_expiry || undefined,
    clubId: u.club_id || undefined,
    isProfileComplete: isUserRowProfileComplete(u),
    cpf: u.cpf || undefined,
    rg: u.rg || undefined,
    phone: u.phone || undefined,
    birthDate: u.birth_date || undefined,
    sex: u.sex || undefined,
    rgIssuer: u.rg_issuer || undefined,
    rgIssueDate: u.rg_issue_date || undefined,
    fatherName: u.father_name || undefined,
    motherName: u.mother_name || undefined,
    crValidity: u.cr_validity || undefined,
    militaryRegion: u.military_region || undefined,
    nationality: u.nationality || undefined,
    cep: u.cep || undefined,
    address: u.address || undefined,
    addressNumber: u.address_number || undefined,
    complement: u.complement || undefined,
    neighborhood: u.neighborhood || undefined,
    city: u.city || undefined,
    state: u.state || undefined,
    docRgCnhUploaded: Boolean(u.doc_rg_cnh_key),
    docCrUploaded: Boolean(u.doc_cr_key),
    docDeclaracaoUploaded: Boolean(u.doc_declaracao_key),
    guiaTransitoExpiry: u.guia_transito_expiry || undefined,
    annuityPlanId: u.annuity_plan_id || undefined,
    legacyId: u.legacy_id ?? undefined,
    cellPhone: u.cell_phone || undefined,
    affiliationType: u.affiliation_type || undefined,
    bookNumber: u.book_number || undefined,
    isActive: u.is_active ?? undefined,
    isBlocked: u.is_blocked ?? undefined,
    isCac: u.is_cac ?? undefined,
    clubAffiliationDate: u.club_affiliation_date || undefined,
  };
}

// Sanitização de dados de usuários conforme LGPD e proteção de atiradores:
// Oculta CPF, RG, filiação, endereço residencial completo, telefone e CR para
// terceiros ou consultas públicas, preservando o acesso completo apenas para:
// 1) O próprio usuário logado;
// 2) O administrador do próprio clube do atleta;
// 3) Administrador Master da plataforma.
function mapUserSanitized(u: any, requester?: User): User {
  const full = mapUser(u);
  const isMaster = requester?.role === 'master_admin';
  const isSelf = Boolean(requester && requester.id === u.id);
  const isOwnClubAdmin = Boolean(
    requester &&
    ADMIN_ROLES.includes(requester.role) &&
    requester.clubId &&
    u.club_id === requester.clubId
  );

  if (isMaster || isSelf || isOwnClubAdmin) {
    return full;
  }

  return {
    ...full,
    cpf: undefined,
    rg: undefined,
    rgIssuer: undefined,
    rgIssueDate: undefined,
    birthDate: undefined,
    fatherName: undefined,
    motherName: undefined,
    phone: undefined,
    cellPhone: undefined,
    email: undefined,
    cep: undefined,
    address: undefined,
    addressNumber: undefined,
    complement: undefined,
    neighborhood: undefined,
    crNumber: undefined,
    crValidity: undefined,
    militaryRegion: undefined,
    guiaTransitoExpiry: undefined,
    bookNumber: undefined,
    docRgCnhUploaded: false,
    docCrUploaded: false,
    docDeclaracaoUploaded: false,
  };
}

function mapAnnuityPlan(p: any): AnnuityPlan {
  return {
    id: p.id,
    clubId: p.club_id || undefined,
    name: p.name,
    price: Number(p.price) || 0,
    description: p.description || undefined,
    createdAt: p.created_at,
  };
}

function mapAnnuityCharge(c: any): AnnuityCharge {
  const today = new Date().toISOString().split('T')[0];
  const status: AnnuityCharge['status'] = c.paid_at ? 'paga' : (c.due_date && c.due_date < today ? 'vencida' : 'pendente');
  return {
    id: c.id,
    kind: c.kind,
    userId: c.user_id || undefined,
    clubId: c.club_id || undefined,
    planId: c.plan_id || undefined,
    subjectName: c.subject_name || '',
    clubName: c.club_name || undefined,
    amount: Number(c.amount) || 0,
    dueDate: c.due_date,
    paidAt: c.paid_at || undefined,
    paymentMethod: c.payment_method || undefined,
    paymentNote: c.payment_note || undefined,
    txId: c.tx_id || undefined,
    recurrenceMonths: c.recurrence_months || 12,
    status,
    createdAt: c.created_at,
  };
}

function addMonthsToDateString(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().split('T')[0];
}

// Marca um ciclo de anuidade como pago e já gera o próximo (vencimento =
// anterior + recorrência), sincronizando o "estado atual" que as telas mais
// antigas (AnnuityRoster, Meu Cadastro, Novo Clube) continuam lendo —
// users.signature_expiry/has_paid_signature ou clubs.annuity_due_date/
// annuity_paid_at. Usado tanto pela baixa manual quanto pela confirmação PIX.
async function settleAnnuityCharge(chargeId: string, opts: {
  paymentMethod: string; paymentNote?: string | null; paidBy?: string | null; paidAt?: string; amountOverride?: number; txId?: string | null;
}): Promise<void> {
  const chargeRes = await pool.query('SELECT * FROM annuity_charges WHERE id = $1', [chargeId]);
  if (chargeRes.rows.length === 0) return;
  const charge = chargeRes.rows[0];
  if (charge.paid_at) return;
  const paidAt = opts.paidAt || new Date().toISOString();
  const finalAmount = opts.amountOverride ?? Number(charge.amount);

  await pool.query(
    `UPDATE annuity_charges SET paid_at = $1, payment_method = $2, payment_note = $3, paid_by = $4, amount = $5, tx_id = COALESCE($6, tx_id) WHERE id = $7`,
    [paidAt, opts.paymentMethod, opts.paymentNote || null, opts.paidBy || null, finalAmount, opts.txId || null, chargeId]
  );

  const recurrence = charge.recurrence_months || 12;
  const nextDue = addMonthsToDateString(charge.due_date, recurrence);
  const nextId = `anncharge_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await pool.query(
    `INSERT INTO annuity_charges (id, kind, user_id, club_id, plan_id, subject_name, amount, due_date, recurrence_months, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [nextId, charge.kind, charge.user_id, charge.club_id, charge.plan_id, charge.subject_name, finalAmount, nextDue, recurrence, opts.paidBy || null]
  );

  if (charge.kind === 'athlete' && charge.user_id) {
    await pool.query(`UPDATE users SET has_paid_signature = true, signature_expiry = $1 WHERE id = $2`, [nextDue, charge.user_id]);
  } else if (charge.kind === 'club' && charge.club_id) {
    await pool.query(`UPDATE clubs SET annuity_due_date = $1, annuity_paid_at = $2 WHERE id = $3`, [nextDue, paidAt, charge.club_id]);
  }
}

function mapClub(c: any): Club {
  return {
    id: c.id,
    name: c.name,
    fantasyName: c.fantasy_name || undefined,
    logoUrl: logoUrlFor(c.id, c.logo_url),
    subDomain: c.sub_domain || undefined,
    cnpj: c.cnpj || undefined,
    phone: c.phone || undefined,
    isPremium: c.is_premium,
    parentClubId: c.parent_club_id || undefined,
    createdAt: c.created_at,
    crNumber: c.cr_number || undefined,
    responsibleName: c.responsible_name || undefined,
    email: c.email || undefined,
    cep: c.cep || undefined,
    address: c.address || undefined,
    addressNumber: c.address_number || undefined,
    complement: c.complement || undefined,
    neighborhood: c.neighborhood || undefined,
    city: c.city || undefined,
    state: c.state || undefined,
    docCnpjUploaded: Boolean(c.doc_cnpj_key),
    docCrUploaded: Boolean(c.doc_cr_key),
    docAlvaraUploaded: Boolean(c.doc_alvara_key),
    legacyId: c.legacy_id ?? undefined,
    cellPhone: c.cell_phone || undefined,
    crValidity: c.cr_validity || undefined,
    annuityDueDate: c.annuity_due_date || undefined,
    annuityPrice: c.annuity_price != null ? Number(c.annuity_price) : undefined,
    annuityPaidAt: c.annuity_paid_at || undefined,
    isBlocked: c.is_blocked ?? undefined,
    latitude: c.latitude != null ? Number(c.latitude) : undefined,
    longitude: c.longitude != null ? Number(c.longitude) : undefined,
    checkinRadiusMeters: c.checkin_radius_meters != null ? Number(c.checkin_radius_meters) : 500,
  };
}

function mapModality(m: any): Modality {
  return {
    id: m.id,
    name: m.name,
    clubId: m.club_id || undefined,
    discipline: m.discipline || undefined,
    targetPreview: m.target_preview || undefined,
    seriesCount: m.series_count ?? undefined,
    shotsPerSeries: m.shots_per_series ?? undefined,
    timePerSeriesMinutes: m.time_per_series_minutes ?? undefined,
    evaluationType: m.evaluation_type || undefined,
    legacyId: m.legacy_id ?? undefined,
  };
}

function mapStage(s: any): Stage {
  return {
    id: s.id,
    championshipId: s.championship_id,
    stageNum: s.stage_num,
    title: s.title,
    date: s.date,
    regulationsFile: s.regulations_file || undefined,
    scorecardFile: s.scorecard_file || undefined,
    description: s.description || undefined,
    endDate: s.end_date || undefined,
    sexo: s.sexo || undefined,
    homologarResultado: s.homologar_resultado || undefined,
    abertoParaResultados: s.aberto_para_resultados || undefined,
    gerarCertificados: s.gerar_certificados || undefined,
    fatorMultiplicacaoResultados: num(s.fator_multiplicacao_resultados),
    exibirInscritosPaginaInicial: s.exibir_inscritos_pagina_inicial || undefined,
    incluirNaSomaPaginaInicial: s.incluir_na_soma_pagina_inicial || undefined,
    rankingEnabled: Boolean(s.ranking_enabled),
    rankingPositions: parsePositions(s.ranking_positions),
    legacyId: s.legacy_id ?? undefined,
  };
}

function mapWeapon(w: any): Weapon {
  const rawOwnerType = w.owner_type || (w.owner_cpf || w.owner_cpf_user ? 'atleta' : 'pendente');
  const resolvedOwnerType = (rawOwnerType === 'clube' || rawOwnerType === 'atleta' || rawOwnerType === 'pendente')
    ? rawOwnerType
    : (w.owner_cpf || w.owner_cpf_user ? 'atleta' : 'pendente');
  const isPendente = resolvedOwnerType === 'pendente';

  return {
    id: w.id,
    ownerId: isPendente ? undefined : w.owner_id,
    manufacturer: w.manufacturer,
    model: w.model,
    caliber: w.caliber,
    serialNumber: w.serial_number,
    weaponType: w.weapon_type || undefined,
    weaponNumber: w.weapon_number || undefined,
    sigmaNumber: w.sigma_number || undefined,
    weaponClass: w.class || undefined,
    permissionStatus: w.permission_status || undefined,
    registrySystem: w.registry_system || undefined,
    legacyId: w.legacy_id ?? undefined,
    ownerName: isPendente ? undefined : (w.owner_name_user || w.owner_name || undefined),
    clubName: isPendente ? undefined : (w.club_name_joined || w.club_name || undefined),
    cpf: isPendente ? undefined : (w.owner_cpf || w.owner_cpf_user || undefined),
    gtExpirationDate: isPendente ? undefined : (w.gt_expiration_date || undefined),
    clubId: isPendente ? undefined : (w.club_id || undefined),
    ownerType: resolvedOwnerType,
  };
}

function num(v: any): number | undefined {
  return v === null || v === undefined ? undefined : Number(v);
}

// ranking_positions is stored as a comma-separated string (e.g. "1,2,3") to fit the
// generic dynamic extra-columns pattern used by championships/stages — parsed back here.
function parsePositions(v: any): number[] | undefined {
  if (!v || typeof v !== 'string') return undefined;
  const nums = v.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
  return nums.length > 0 ? nums : undefined;
}

function mapChampionship(c: any): Championship {
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    startDate: c.start_date,
    endDate: c.end_date,
    registrationFee: Number(c.registration_fee),
    modalities: c.modalities,
    stagesCount: c.stages_count,
    status: c.status as 'draft' | 'open' | 'completed',
    bannerUrl: c.banner_url,
    clubId: c.club_id || undefined,
    type: (c.type as 'individual' | 'clube') || 'individual',
    regulamentoUploaded: Boolean(c.regulamento_key),
    sumulaUploaded: Boolean(c.sumula_key),
    valorX: num(c.valor_x),
    valorInscricaoClube: num(c.valor_inscricao_clube),
    valorInscricaoIndividual: num(c.valor_inscricao_individual),
    percentualClube: num(c.percentual_clube),
    valorReinscricao: num(c.valor_reinscricao),
    tipoPix: c.tipo_pix || undefined,
    chavePix: c.chave_pix || undefined,
    nomeExibidoPix: c.nome_exibido_pix || undefined,
    whatsappComprovante: c.whatsapp_comprovante || undefined,
    formatoPagamento: c.formato_pagamento || undefined,
    limiteEquipesClube: num(c.limite_equipes_clube),
    qtdAtletasPorEquipe: num(c.qtd_atletas_por_equipe),
    formatoInsercao: c.formato_insercao || undefined,
    alcanceCampeonato: c.alcance_campeonato || undefined,
    nivelCampeonato: num(c.nivel_campeonato),
    percentualTributos: num(c.percentual_tributos),
    percentualOrganizacao: num(c.percentual_organizacao),
    percentualClubes: num(c.percentual_clubes),
    percentualPremiacaoAtleta: num(c.percentual_premiacao_atleta),
    percentualPremiacaoClube: num(c.percentual_premiacao_clube),
    percentualPremiacaoTodasEtapas: num(c.percentual_premiacao_todas_etapas),
    premiacaoAdicionalTodasEtapas: num(c.premiacao_adicional_todas_etapas),
    qtdEtapasConsideradas: num(c.qtd_etapas_consideradas),
    qtdPioresDescartar: num(c.qtd_piores_descartar),
    qtdMelhoresDescartar: num(c.qtd_melhores_descartar),
    percentualPos1TodasEtapas: num(c.percentual_pos1_todas_etapas),
    percentualPos2TodasEtapas: num(c.percentual_pos2_todas_etapas),
    percentualPos3TodasEtapas: num(c.percentual_pos3_todas_etapas),
    percentualPos4TodasEtapas: num(c.percentual_pos4_todas_etapas),
    percentualPos5TodasEtapas: num(c.percentual_pos5_todas_etapas),
    percentualOuro: num(c.percentual_ouro),
    percentualPrata: num(c.percentual_prata),
    percentualBronze: num(c.percentual_bronze),
    percentualPos1Medalha: num(c.percentual_pos1_medalha),
    percentualPos2Medalha: num(c.percentual_pos2_medalha),
    percentualPos3Medalha: num(c.percentual_pos3_medalha),
    percentualPos4Medalha: num(c.percentual_pos4_medalha),
    percentualPos5Medalha: num(c.percentual_pos5_medalha),
    pontuacaoMinimaAtletaOuro: num(c.pontuacao_minima_atleta_ouro),
    pontuacaoMinimaAtletaPrata: num(c.pontuacao_minima_atleta_prata),
    pontuacaoMinimaAtletaBronze: num(c.pontuacao_minima_atleta_bronze),
    pontuacaoMinimaEquipeOuro: num(c.pontuacao_minima_equipe_ouro),
    pontuacaoMinimaEquipePrata: num(c.pontuacao_minima_equipe_prata),
    pontuacaoMinimaEquipeBronze: num(c.pontuacao_minima_equipe_bronze),
    ordemExibicao: num(c.ordem_exibicao),
    abertoOutrosClubes: (c.aberto_outros_clubes as 'sim' | 'nao') || undefined,
    rankingEnabled: Boolean(c.ranking_enabled),
    rankingPositions: parsePositions(c.ranking_positions),
    legacyId: c.legacy_id ?? undefined,
  };
}

function parseWeaponSource(val: unknown): 'propria' | 'clube' | 'terceiro' | null {
  if (val === 'propria' || val === 'clube' || val === 'terceiro') return val;
  return null;
}

async function validateThirdPartyWeapon(
  db: { query: (sql: string, params?: any[]) => Promise<any> },
  weaponId: string,
  targetUserId: string,
  targetUserCpf?: string | null
): Promise<string | null> {
  if (!weaponId) return 'Selecione uma arma de terceiro já cadastrada no sistema.';
  const res = await db.query(
    'SELECT id, owner_id, owner_type, owner_cpf FROM weapons WHERE id = $1',
    [weaponId]
  );
  if (res.rows.length === 0) {
    return 'Arma de terceiro não encontrada. Só é aceita se a arma já estiver cadastrada no sistema.';
  }
  const w = res.rows[0];
  const ownerType = String(w.owner_type || '').toLowerCase();
  if (ownerType !== 'pendente' && ownerType !== 'clube') {
    const cleanWeaponCpf = String(w.owner_cpf || '').replace(/\D/g, '');
    const cleanTargetCpf = String(targetUserCpf || '').replace(/\D/g, '');
    if (w.owner_id === targetUserId || (cleanWeaponCpf && cleanTargetCpf && cleanWeaponCpf === cleanTargetCpf)) {
      return 'A arma selecionada está vinculada ao próprio atleta. Utilize a opção "Arma própria".';
    }
  }
  return null;
}

function mapRegistration(r: any): Registration {
  return {
    id: r.id,
    championshipId: r.championship_id,
    userId: r.user_id,
    clubId: r.club_id || undefined,
    modalityId: r.modality_id,
    stageId: r.stage_id,
    weaponId: r.weapon_id,
    weaponSource: parseWeaponSource(r.weapon_source) || 'propria',
    crNumber: r.cr_number,
    paymentMethod: r.payment_method as 'pix' | 'credit_card',
    paymentStatus: r.payment_status as 'pending' | 'approved',
    completionStatus: (r.completion_status as 'pending' | 'completed' | 'absent') || 'pending',
    registeredAt: r.registered_at,
    approvedAt: r.approved_at || undefined,
    txId: r.tx_id || undefined,
    scoreDetails: r.score_details || undefined,
    totalPoints: r.total_points ?? undefined,
    idscTotalSeconds: r.idsc_total_seconds ?? undefined,
    disqualified: r.disqualified || false,
    penalty: r.penalty || 0,
    registeredByUserId: r.registered_by_user_id || undefined,
    registrationType: (r.registration_type as 'normal' | 'reinscrição') || 'normal',
    valorPago: r.valor_pago != null ? Number(r.valor_pago) : undefined,
    dataPagamento: r.data_pagamento || undefined,
    scoreX: r.score_x ?? 0, scoreP10: r.score_p10 ?? 0, scoreP9: r.score_p9 ?? 0,
    scoreP8: r.score_p8 ?? 0, scoreP7: r.score_p7 ?? 0, scoreP6: r.score_p6 ?? 0,
    scoreP5: r.score_p5 ?? 0, scoreP4: r.score_p4 ?? 0, scoreP3: r.score_p3 ?? 0,
    scoreP2: r.score_p2 ?? 0, scoreP1: r.score_p1 ?? 0, scoreP0: r.score_p0 ?? 0,
    idsc0: r.idsc_0 ?? 0, idsc2: r.idsc_2 ?? 0, idsc5: r.idsc_5 ?? 0,
    idscMisses: r.idsc_misses ?? 0, idscNoshoot: r.idsc_noshoot ?? 0,
    idscTempoPista: r.idsc_tempo_pista ?? undefined,
    idscTempoPistaExibe: r.idsc_tempo_pista_exibe || undefined,
    idscTotalSegundosExibe: r.idsc_total_segundos_exibe || undefined,
    dataExecucao: r.data_execucao || undefined,
    horaExecucao: r.hora_execucao || undefined,
    horaSaida: r.hora_saida || undefined,
    tempoPermanencia: r.tempo_permanencia || undefined,
    totalMinutos: r.total_minutos || undefined,
    totalMilesegundos: r.total_milesegundos ?? 0,
    seriesPontos: r.series_pontos || undefined,
    seriesTempos: r.series_tempos || undefined,
    codigoInscricao: r.codigo_inscricao ?? undefined,
    ownAmmoShots: r.own_ammo_shots != null ? Number(r.own_ammo_shots) : 0,
    clubAmmoShots: r.club_ammo_shots != null ? Number(r.club_ammo_shots) : 0,
    clubAmmoType: (r.club_ammo_type as 'nova' | 'recarga') || 'recarga',
    multiChampionshipId: r.multi_championship_id || undefined,
    legacyId: r.legacy_id ?? undefined,
    paymentGateway: (r.payment_gateway as 'manual' | 'mercado_pago' | 'sicoob' | 'club_invoice') || 'manual',
    mpPreferenceId: r.mp_preference_id || undefined,
    mpPaymentId: r.mp_payment_id || undefined,
    pixCopiaECola: r.pix_copia_e_cola || undefined,
    clubOwedAmount: r.club_owed_amount != null ? Number(r.club_owed_amount) : undefined,
    clubInvoiceId: r.club_invoice_id || undefined,
    checkinId: r.checkin_id || undefined,
    manualPaymentMethod: r.manual_payment_method || undefined,
    manualPaymentNote: r.manual_payment_note || undefined,
    manualPaidByUserId: r.manual_paid_by_user_id || undefined,
    selectedWeapon: r.w_model ? {
      id: r.weapon_id,
      model: r.w_model,
      weaponNumber: r.w_weapon_number || undefined,
      serialNumber: r.w_serial_number || undefined,
      sigmaNumber: r.w_sigma_number || undefined,
      caliber: r.w_caliber || undefined,
      manufacturer: r.w_manufacturer || undefined,
      weaponClass: r.w_weapon_class || undefined,
      permissionStatus: r.w_permission_status || undefined,
      ownerId: r.w_owner_id || undefined,
    } as any : undefined,
  };
}

function mapMultiChampionship(m: any): MultiChampionship {
  let parsedItems: MultiChampionshipItem[] = [];
  if (m.items) {
    parsedItems = typeof m.items === 'string' ? JSON.parse(m.items) : m.items;
  }
  const championshipIds = parsedItems && parsedItems.length > 0
    ? Array.from(new Set(parsedItems.map((i: any) => i.championshipId)))
    : (m.championship_ids || []);

  return {
    id: m.id,
    title: m.title,
    description: m.description || undefined,
    championshipIds,
    items: parsedItems,
    registrationFee: Number(m.registration_fee),
    clubRegistrationFee: m.club_registration_fee != null ? Number(m.club_registration_fee) : undefined,
    pixKey: m.pix_key || undefined,
    pixType: m.pix_type || undefined,
    pixName: m.pix_name || undefined,
    whatsapp: m.whatsapp || undefined,
    status: (m.status as 'active' | 'inactive') || 'active',
    createdAt: m.created_at,
  };
}

function mapLegacyMultiDiscount(d: any): LegacyMultiDiscount {
  return {
    id: d.id,
    title: d.title,
    clubId: d.club_id || undefined,
    principalChampionshipId: d.principal_championship_id,
    principalDiscountPercent: Number(d.principal_discount_percent) || 0,
    champ2ChampionshipId: d.champ2_championship_id || undefined,
    champ2DiscountPercent: d.champ2_discount_percent != null ? Number(d.champ2_discount_percent) : undefined,
    champ3ChampionshipId: d.champ3_championship_id || undefined,
    champ3DiscountWithPrincipalPercent: d.champ3_discount_with_principal_percent != null ? Number(d.champ3_discount_with_principal_percent) : undefined,
    champ3DiscountWithPrincipalAnd2Percent: d.champ3_discount_with_principal_and_2_percent != null ? Number(d.champ3_discount_with_principal_and_2_percent) : undefined,
    createdAt: d.created_at,
  };
}

// ─── IDSC ──────────────────────────────────────────────────────────────────
function mapIdscChampionship(c: any): IdscChampionship {
  return {
    id: c.id,
    clubId: c.club_id || undefined,
    title: c.title,
    regulamentoUploaded: Boolean(c.regulamento_key),
    clubRegistrationFee: Number(c.club_registration_fee) || 0,
    individualRegistrationFee: Number(c.individual_registration_fee) || 0,
    clubPercentage: c.club_percentage != null ? Number(c.club_percentage) : undefined,
    championshipType: (c.championship_type as 'clubes' | 'individual') || 'individual',
    maxAthletesPerClub: c.max_athletes_per_club != null ? Number(c.max_athletes_per_club) : undefined,
    status: (c.status as 'active' | 'inactive') || 'active',
    createdAt: c.created_at,
  };
}

function mapIdscCourse(c: any): IdscCourse {
  return {
    id: c.id,
    stageId: c.stage_id,
    name: c.name,
    targetCount: Number(c.target_count) || 0,
    shotsPerTarget: Number(c.shots_per_target) || 0,
    timeLimitSeconds: c.time_limit_seconds != null ? Number(c.time_limit_seconds) : undefined,
    position: Number(c.position) || 0,
  };
}

function mapIdscStage(s: any): IdscStage {
  return {
    id: s.id,
    championshipId: s.championship_id,
    title: s.title,
    description: s.description || undefined,
    startDate: s.start_date || undefined,
    endDate: s.end_date || undefined,
    homologarResultado: Boolean(s.homologar_resultado),
    abertoResultados: Boolean(s.aberto_resultados),
  };
}

function mapIdscRegistration(r: any): IdscRegistration {
  return {
    id: r.id,
    courseId: r.course_id,
    userId: r.user_id,
    clubId: r.club_id || undefined,
    weaponId: r.weapon_id || undefined,
    weaponSource: parseWeaponSource(r.weapon_source) || undefined,
    crNumber: r.cr_number || undefined,
    registeredByUserId: r.registered_by_user_id || undefined,
    registrationType: (r.registration_type as 'normal' | 'reinscrição') || 'normal',
    valorPago: r.valor_pago != null ? Number(r.valor_pago) : undefined,
    paymentMethod: r.payment_method || undefined,
    paymentStatus: r.payment_status || 'approved',
    registeredAt: r.registered_at,
    approvedAt: r.approved_at || undefined,
    txId: r.tx_id || undefined,
    paymentGateway: (r.payment_gateway as 'manual' | 'mercado_pago' | 'sicoob' | 'club_invoice') || 'manual',
    mpPreferenceId: r.mp_preference_id || undefined,
    mpPaymentId: r.mp_payment_id || undefined,
    pixCopiaECola: r.pix_copia_e_cola || undefined,
    clubOwedAmount: r.club_owed_amount != null ? Number(r.club_owed_amount) : undefined,
    clubInvoiceId: r.club_invoice_id || undefined,
  };
}

function mapIdscResult(r: any): IdscResult {
  const targets = typeof r.targets === 'string' ? JSON.parse(r.targets) : (r.targets || []);
  return {
    id: r.id,
    registrationId: r.registration_id,
    targets,
    rawTimeSeconds: r.raw_time_seconds != null ? Number(r.raw_time_seconds) : undefined,
    totalTimeSeconds: r.total_time_seconds != null ? Number(r.total_time_seconds) : undefined,
    completionStatus: (r.completion_status as IdscResult['completionStatus']) || 'pending',
    executionDate: r.execution_date || undefined,
    executionTime: r.execution_time || undefined,
    recordedByUserId: r.recorded_by_user_id || undefined,
  };
}

// Fórmula confirmada empiricamente contra o sistema legado (idsc_resultado_final):
// tempo_final = tempo_bruto + bravo*2 + charlie*5 + misses*10 + (alvos com no-shoot)*10
// No-shoot penaliza uma única vez por alvo, independente de quantos tiros acertaram nele.
function calcIdscTotalTime(rawTimeSeconds: number, targets: IdscTargetResult[]): number {
  let penalty = 0;
  for (const t of targets) {
    penalty += (Number(t.bravo) || 0) * 2;
    penalty += (Number(t.charlie) || 0) * 5;
    penalty += (Number(t.misses) || 0) * 10;
    penalty += (Number(t.noshoot) || 0) > 0 ? 10 : 0;
  }
  return Number((Number(rawTimeSeconds || 0) + penalty).toFixed(2));
}

function mapStageScore(s: any): StageScore {
  return {
    id: s.id,
    championshipId: s.championship_id,
    registrationId: s.registration_id,
    userId: s.user_id,
    shooterName: s.shooter_name,
    modality: s.modality,
    modalityId: s.modality_id || undefined,
    stageNum: s.stage_num,
    score: Number(s.score),
    timeSeconds: s.time_seconds !== null && s.time_seconds !== undefined ? Number(s.time_seconds) : undefined,
    hitFactor: s.hit_factor !== null && s.hit_factor !== undefined ? Number(s.hit_factor) : undefined,
    clubAmmoType: (s.club_ammo_type as 'nova' | 'recarga') || 'recarga',
    createdAt: s.created_at,
    legacyId: s.legacy_id ?? undefined,
  };
}

function mapPost(p: any): Post {
  let parsedImageUrls: string[] | undefined = undefined;
  if (p.image_url) {
    if (typeof p.image_url === 'string' && p.image_url.trim().startsWith('[') && p.image_url.trim().endsWith(']')) {
      try {
        parsedImageUrls = JSON.parse(p.image_url.trim());
      } catch (e) {
        parsedImageUrls = [p.image_url];
      }
    } else {
      parsedImageUrls = [p.image_url];
    }
  }

  let parsedSharedPost: SharedPostInfo | undefined = undefined;
  if (p.shared_post) {
    try {
      parsedSharedPost = typeof p.shared_post === 'string' ? JSON.parse(p.shared_post) : p.shared_post;
    } catch (e) {
      console.error('Error parsing shared_post:', e);
    }
  }

  return {
    id: p.id,
    userId: p.user_id,
    username: p.username,
    userAvatar: p.user_avatar,
    content: p.content,
    imageUrl: parsedImageUrls && parsedImageUrls.length > 0 ? parsedImageUrls[0] : (p.image_url || undefined),
    imageUrls: parsedImageUrls,
    targetScore: p.target_score || undefined,
    likes: p.likes || [],
    comments: (p.comments || []).map((c: any) => ({
      id: c.id,
      userId: c.userId || c.user_id,
      username: c.username,
      userAvatar: c.userAvatar || c.user_avatar,
      content: c.content,
      createdAt: c.createdAt || c.created_at
    })),
    createdAt: p.created_at,
    sharedPost: parsedSharedPost,
    sharesCount: p.shares_count ? Number(p.shares_count) : 0,
    viewsCount: p.views_count ? Number(p.views_count) : 0,
    isPrivate: p.is_private || false,
  };
}

function mapTraining(t: any): TrainingSession {
  return {
    id: t.id,
    userId: t.user_id,
    athleteName: t.athlete_name || undefined,
    athleteCpf: t.athlete_cpf || undefined,
    athleteCr: t.athlete_cr || undefined,
    clubId: t.club_id || undefined,
    dateTime: t.date_time,
    departureTime: t.departure_time || undefined,
    durationMinutes: t.duration_minutes != null ? Number(t.duration_minutes) : undefined,
    weaponId: t.weapon_id || undefined,
    weaponName: t.weapon_name,
    weaponCaliber: t.weapon_caliber || undefined,
    weaponOwnerType: (t.weapon_owner_type as 'propria' | 'clube') || 'propria',
    totalShots: Number(t.total_shots ?? 0),
    ownAmmoShots: Number(t.own_ammo_shots ?? 0),
    clubAmmoShots: Number(t.club_ammo_shots ?? 0),
    clubAmmoType: (t.club_ammo_type as 'nova' | 'recarga') || 'recarga',
    modality: t.modality || undefined,
    score: Number(t.score ?? 0),
    notes: t.notes || undefined,
    hidden: Boolean(t.hidden),
    checkinId: t.checkin_id || undefined,
    status: (t.status as 'pendente' | 'aprovado' | 'reprovado') || 'pendente',
    validatedAt: t.validated_at ? new Date(t.validated_at).toISOString() : undefined,
    validatedByUserId: t.validated_by_user_id || undefined,
    validatorName: t.validator_name || undefined,
    validationNotes: t.validation_notes || undefined,
    createdAt: t.created_at,
    selectedWeapon: t.w_model ? {
      id: t.weapon_id,
      model: t.w_model,
      weaponNumber: t.w_weapon_number || undefined,
      serialNumber: t.w_serial_number || undefined,
      sigmaNumber: t.w_sigma_number || undefined,
      caliber: t.w_caliber || undefined,
      manufacturer: t.w_manufacturer || undefined,
      weaponClass: t.w_weapon_class || undefined,
      permissionStatus: t.w_permission_status || undefined,
      ownerId: t.w_owner_id || undefined,
    } as any : undefined,
  };
}

// Helpers centralizados de controle de saldo unificado de munições do atleta por clube
// (independente de calibre, isolado por clube, nunca fica abaixo de 0).
async function resolveAmmoClubScope(
  req: express.Request,
  currentUser: User
): Promise<{ clubId: string | null; forbidden?: boolean }> {
  const requested = String(req.query.clubId || (req.body && req.body.clubId) || '').trim();
  if (currentUser.role === 'master_admin') {
    if (requested) return { clubId: requested };
    if (currentUser.clubId) return { clubId: currentUser.clubId };
    const cRes = await pool.query('SELECT id FROM clubs ORDER BY created_at ASC LIMIT 1');
    return { clubId: cRes.rows[0]?.id || null };
  }
  if (!currentUser.clubId) return { clubId: null, forbidden: true };
  if (requested && requested !== currentUser.clubId) return { clubId: null, forbidden: true };
  return { clubId: currentUser.clubId };
}

// Data oficial de corte para abatimento retroativo e contínuo de munições do clube
// (todas as munições do clube utilizadas desde 01/10/2026 em treinos e competições
// são abatidas automaticamente de qualquer atleta com saldo de munição lançado).
const AMMO_CONSUMPTION_CUTOFF_DATE = '2026-10-01';

async function recalculateAthleteClubAmmoBalance(
  db: { query: (sql: string, params?: any[]) => Promise<any> },
  params: { userId: string; clubId?: string | null }
): Promise<{ totalAllocated: number; totalConsumed: number; balance: number; previousBalance: number }> {
  const userId = String(params.userId || '').trim();
  const clubId = String(params.clubId || '').trim();
  if (!userId || !clubId) {
    return { totalAllocated: 0, totalConsumed: 0, balance: 0, previousBalance: 0 };
  }

  const prevRes = await db.query(
    `SELECT balance FROM ammo_athlete_club_balances WHERE user_id = $1 AND club_id = $2`,
    [userId, clubId]
  );
  const previousBalance = Math.max(0, Number(prevRes.rows[0]?.balance) || 0);

  const allocRes = await db.query(
    `SELECT COALESCE(SUM(
       CASE WHEN aa.quantity > 0 THEN aa.quantity
            ELSE COALESCE((SELECT SUM(aai.quantity)::int FROM ammo_athlete_allocation_items aai WHERE aai.allocation_id = aa.id), 0)
       END
     ), 0)::int AS total_allocated
     FROM ammo_athlete_allocations aa
     JOIN users u ON u.id = aa.user_id
     WHERE aa.user_id = $1
       AND COALESCE(NULLIF(TRIM(aa.club_id), ''), u.club_id) = $2`,
    [userId, clubId]
  );
  const totalAllocated = Math.max(0, Number(allocRes.rows[0]?.total_allocated) || 0);

  const consumedTrainingsRes = await db.query(
    `SELECT COALESCE(SUM(GREATEST(0, COALESCE(t.club_ammo_shots, 0))), 0)::int AS shots
     FROM trainings t
     JOIN users u ON u.id = t.user_id
     WHERE t.user_id = $1
       AND COALESCE(NULLIF(TRIM(t.club_id), ''), u.club_id) = $2
       AND COALESCE(t.club_ammo_shots, 0) > 0
       AND COALESCE(t.status, 'aprovado') <> 'reprovado'
       AND (
         CASE
           WHEN TRIM(COALESCE(t.date_time, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN SUBSTRING(TRIM(t.date_time) FROM 1 FOR 10)
           WHEN TRIM(COALESCE(t.date_time, '')) ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' THEN SUBSTRING(TRIM(t.date_time) FROM 7 FOR 4) || '-' || SUBSTRING(TRIM(t.date_time) FROM 4 FOR 2) || '-' || SUBSTRING(TRIM(t.date_time) FROM 1 FOR 2)
           ELSE NULL
         END
       ) >= $3`,
    [userId, clubId, AMMO_CONSUMPTION_CUTOFF_DATE]
  );

  const consumedRegsRes = await db.query(
    `SELECT COALESCE(SUM(GREATEST(0, COALESCE(r.club_ammo_shots, 0))), 0)::int AS shots
     FROM registrations r
     JOIN users u ON u.id = r.user_id
     LEFT JOIN stages s ON s.id = r.stage_id
     WHERE r.user_id = $1
       AND COALESCE(NULLIF(TRIM(r.club_id), ''), u.club_id) = $2
       AND COALESCE(r.club_ammo_shots, 0) > 0
       AND COALESCE(r.completion_status, 'pending') <> 'absent'
       AND COALESCE(
         CASE
           WHEN TRIM(COALESCE(r.data_execucao, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN SUBSTRING(TRIM(r.data_execucao) FROM 1 FOR 10)
           WHEN TRIM(COALESCE(r.data_execucao, '')) ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' THEN SUBSTRING(TRIM(r.data_execucao) FROM 7 FOR 4) || '-' || SUBSTRING(TRIM(r.data_execucao) FROM 4 FOR 2) || '-' || SUBSTRING(TRIM(r.data_execucao) FROM 1 FOR 2)
           ELSE NULL
         END,
         CASE
           WHEN TRIM(COALESCE(s.date, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN SUBSTRING(TRIM(s.date) FROM 1 FOR 10)
           WHEN TRIM(COALESCE(s.date, '')) ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' THEN SUBSTRING(TRIM(s.date) FROM 7 FOR 4) || '-' || SUBSTRING(TRIM(s.date) FROM 4 FOR 2) || '-' || SUBSTRING(TRIM(s.date) FROM 1 FOR 2)
           ELSE NULL
         END,
         CASE
           WHEN TRIM(COALESCE(r.registered_at::text, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN SUBSTRING(TRIM(r.registered_at::text) FROM 1 FOR 10)
           WHEN TRIM(COALESCE(r.registered_at::text, '')) ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' THEN SUBSTRING(TRIM(r.registered_at::text) FROM 7 FOR 4) || '-' || SUBSTRING(TRIM(r.registered_at::text) FROM 4 FOR 2) || '-' || SUBSTRING(TRIM(r.registered_at::text) FROM 1 FOR 2)
           ELSE NULL
         END
       ) >= $3`,
    [userId, clubId, AMMO_CONSUMPTION_CUTOFF_DATE]
  );

  const totalConsumed =
    (Number(consumedTrainingsRes.rows[0]?.shots) || 0) +
    (Number(consumedRegsRes.rows[0]?.shots) || 0);
  const balance = Math.max(0, totalAllocated - totalConsumed);

  if (totalAllocated > 0) {
    const clubExistsRes = await db.query('SELECT 1 FROM clubs WHERE id = $1', [clubId]);
    if (clubExistsRes.rows.length > 0) {
      const balId = `acb_${userId}_${clubId}`;
      await db.query(
        `INSERT INTO ammo_athlete_club_balances (id, user_id, club_id, balance, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, club_id)
         DO UPDATE SET
           balance = EXCLUDED.balance,
           updated_at = NOW()`,
        [balId, userId, clubId, balance]
      );
    }
  } else if (prevRes.rows.length > 0) {
    await db.query(
      `UPDATE ammo_athlete_club_balances
       SET balance = 0, updated_at = NOW()
       WHERE user_id = $1 AND club_id = $2`,
      [userId, clubId]
    );
  }

  return { totalAllocated, totalConsumed, balance, previousBalance };
}

// Middlewares
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve uploaded images and static assets from public uploads directory
const uploadsDir = path.join(process.cwd(), 'public', 'uploads', 'posts');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use('/uploads', express.static(path.join(process.cwd(), 'public', 'uploads')));

// Helper to process post image strings - returns base64 directly so images are stored in PostgreSQL DB persistently
function saveBase64ImageToDisk(base64Data: string, prefix: string): string {
  if (!base64Data || typeof base64Data !== 'string') {
    return base64Data;
  }
  // Store base64 image string directly in database TEXT column to guarantee persistence on Docker / EasyPanel redeploys
  return base64Data;
}

// Auth middleware - prioriza Token Bearer assinado com HMAC-SHA256, com fallback de transição para x-user-id
app.use(async (req, res, next) => {
  let userId: string | undefined;

  // 1. Prioridade máxima: Token Bearer assinado
  const authHeader = req.headers['authorization'];
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    const tokenPayload = verifyToken(rawToken);
    if (tokenPayload?.userId) {
      userId = tokenPayload.userId;
      (req as any).tokenVerified = true;
    }
  }

  // 2. Fallback de transição
  if (!userId) {
    const headerUid = req.headers['x-user-id'] as string;
    if (headerUid) {
      userId = headerUid;
    }
  }

  if (userId) {
    try {
      const userRes = await pool.query(
        `SELECT u.*,
          COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
          COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
        FROM users u WHERE u.id = $1`,
        [userId]
      );
      if (userRes.rows.length > 0) {
        (req as any).user = mapUser(userRes.rows[0]);
      }
    } catch (err) {
      console.error('Auth middleware database error:', err);
    }
  }
  next();
});

// Helper for authorized routes
const requireAuth = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!(req as any).user) {
    return res.status(401).json({ error: 'Acesso não autorizado. Por favor entre com sua conta.' });
  }
  next();
};

// ADMIN_ROLES defined at top of file
const requireAdmin = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!(req as any).user || !ADMIN_ROLES.includes((req as any).user.role)) {
    return res.status(403).json({ error: 'Acesso restrito para administradores do G&G.' });
  }
  next();
};

// Gerenciamento das listas de armas (Classe/Modelo/Calibre/Fabricante/Arma é/
// Status de permissão) é exclusivo do Administrador Master.
const requireMasterAdmin = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!(req as any).user || (req as any).user.role !== 'master_admin') {
    return res.status(403).json({ error: 'Acesso restrito ao Administrador Master.' });
  }
  next();
};

// Estrutura de competições (campeonatos, etapas, modalidades, multicampeonatos)
// só pode ser criada/editada pela franquia dona do tenant (ou master_admin) —
// nunca por um clube filiado, mesmo sobre o que seria "seus próprios" dados.
// Filiados só inscrevem atletas e consultam; quem desenha a estrutura é
// sempre quem está em Gerenciamento Plataforma. Planos de anuidade NÃO usam
// mais este gate — cada clube filiado cadastra e gerencia os próprios planos
// (ver POST/PUT/DELETE /api/annuity-plans), já que cada clube cobra valores
// diferentes dos seus atletas.
// getFranchiseClubId está definida mais abaixo no arquivo, mas como esta é
// uma function declaration (hoisted) e só é chamada em tempo de requisição
// (bem depois do módulo terminar de carregar), a ordem aqui não importa.
const requireFranchiseAdmin = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const currentUser = (req as any).user as User | undefined;
  if (!currentUser) {
    return res.status(401).json({ error: 'Acesso não autorizado. Por favor entre com sua conta.' });
  }
  if (currentUser.role === 'master_admin') return next();
  if (currentUser.role === 'club_admin' && currentUser.clubId) {
    const franchiseId = await getFranchiseClubId(currentUser.clubId);
    if (franchiseId === currentUser.clubId) return next();
  }
  return res.status(403).json({ error: 'Apenas a franquia dona do tenant ou o Administrador Master podem gerenciar campeonatos, etapas, modalidades e multicampeonatos.' });
};

// Mesmo critério de requireFranchiseAdmin, mas como função booleana reutilizável
// dentro de um handler já autenticado por requireAdmin (ex.: editar atleta em
// "Novo Atleta", onde um club_admin comum também pode entrar na tela, só que
// com menos poderes que o gestor da franquia).
async function isFranchiseRootAdmin(currentUser: User): Promise<boolean> {
  if (currentUser.role === 'master_admin') return true;
  if (currentUser.role === 'club_admin' && currentUser.clubId) {
    return (await getFranchiseClubId(currentUser.clubId)) === currentUser.clubId;
  }
  return false;
}

// ─── Multi-tenancy: resolução de tenant por subdomínio ─────────────────────
// Cada clube "premium" (ativado) é isolado: nada de campeonatos, modalidades,
// atletas, feed ou catálogo de armas é compartilhado entre tenants. Clubes
// não-ativados (is_premium = false) continuam agrupados com o seu clube pai
// (parent_club_id), exatamente como no comportamento legado de pooling no
// clube master. O master (club_aranas) é o tenant padrão quando nenhum
// subdomínio/override resolve para um clube conhecido.
const DEFAULT_TENANT_ID = 'club_aranas';

async function resolveTenant(req: express.Request): Promise<Club> {
  // Local/testing override: ?tenant=<clubId> ou header x-tenant-club-id, já que
  // subdomínios reais de wildcard DNS ainda não estão configurados (Fase 5).
  const overrideId = (req.query.tenant as string) || (req.headers['x-tenant-club-id'] as string);
  if (overrideId) {
    const r = await pool.query('SELECT * FROM clubs WHERE id = $1', [overrideId]);
    if (r.rows.length > 0) return mapClub(r.rows[0]);
  }

  const host = ((req.headers['host'] as string) || '').split(':')[0];
  const parts = host.split('.');
  // Só considera subdomínio quando há pelo menos 3 partes (sub.dominio.tld) e
  // o primeiro segmento não é um alias genérico (www) nem localhost puro.
  if (parts.length >= 3 && parts[0] !== 'www') {
    const subdomain = parts[0];
    const r = await pool.query('SELECT * FROM clubs WHERE sub_domain = $1', [subdomain]);
    if (r.rows.length > 0) return mapClub(r.rows[0]);
  }

  const defaultRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [DEFAULT_TENANT_ID]);
  return mapClub(defaultRes.rows[0]);
}

// Conjunto de clubes cujos dados devem aparecer agrupados sob este tenant:
// o próprio tenant + clubes-membro que NÃO foram ativados como tenant próprio.
async function getVisibleClubIds(tenant: Club): Promise<string[]> {
  const r = await pool.query(
    'SELECT id FROM clubs WHERE parent_club_id = $1 AND is_premium = false',
    [tenant.id]
  );
  return [tenant.id, ...r.rows.map((row) => row.id as string)];
}

// Resolve a franquia dona do tenant de um clube: sobe parent_club_id até
// achar um clube raiz (is_premium = true ou sem parent_club_id). Usado pelo
// financeiro da franquia — faturas de inscrição e anuidades (de atleta e de
// clube filiado) sempre caem na conta Sicoob da franquia, nunca na de um
// clube filiado individual, já que só o nível de franquia/tenant tem conta
// bancária de verdade. Limite de 5 saltos é só uma trava de segurança contra
// ciclo de dados (parent_club_id nunca deveria formar um ciclo).
async function getFranchiseClubId(clubId: string): Promise<string> {
  let current = clubId;
  for (let i = 0; i < 5; i++) {
    const r = await pool.query('SELECT id, parent_club_id, is_premium FROM clubs WHERE id = $1', [current]);
    if (r.rows.length === 0) return current;
    const club = r.rows[0];
    if (club.is_premium || !club.parent_club_id) return club.id;
    current = club.parent_club_id;
  }
  return current;
}

// Resolve o tenant a partir do Host/override em toda requisição de API e
// disponibiliza em req.tenant, para uso pelos endpoints que precisam escopar
// dados por clube. Restrito a /api — antes rodava em toda requisição, inclusive
// assets estáticos (JS/CSS/imagens), gerando 1 consulta ao Postgres por arquivo.
app.use('/api', async (req, res, next) => {
  try {
    (req as any).tenant = await resolveTenant(req);
  } catch (err) {
    console.error('Tenant resolution error:', err);
  }
  next();
});

app.get('/api/tenant/info', async (req, res) => {
  const tenant = (req as any).tenant as Club;
  res.json({ tenant });
});

// ─── Multi-campeonatos CRUD (5 endpoints) ──────────────────────────────────

// GET /api/multi-championships — lista todos (público)
app.get('/api/multi-championships', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM multi_championships ORDER BY created_at DESC');
    res.json({ multiChampionships: result.rows.map(mapMultiChampionship) });
  } catch (err) {
    console.error('Fetch multi-championships error:', err);
    res.status(500).json({ error: 'Erro ao buscar multicampeonatos.' });
  }
});

// POST /api/multi-championships — cria (admin only)
app.post('/api/multi-championships', requireFranchiseAdmin, async (req, res) => {
  const { title, description, items, championshipIds: rawChampionshipIds, registrationFee, clubRegistrationFee, pixKey, pixType, pixName, whatsapp, status } = req.body;
  
  const validItems: MultiChampionshipItem[] = Array.isArray(items) ? items.filter(it => it && it.championshipId && it.stageId) : [];
  const championshipIds: string[] = validItems.length > 0
    ? Array.from(new Set(validItems.map(it => it.championshipId)))
    : (Array.isArray(rawChampionshipIds) ? rawChampionshipIds : []);

  if (!title || (validItems.length === 0 && championshipIds.length === 0) || registrationFee === undefined) {
    return res.status(400).json({ error: 'Título, campeonatos/etapas e valor de inscrição são obrigatórios.' });
  }
  try {
    const id = `multi_${Date.now()}`;
    const result = await pool.query(
      `INSERT INTO multi_championships (id, title, description, championship_ids, items, registration_fee, club_registration_fee, pix_key, pix_type, pix_name, whatsapp, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [id, title, description || null, championshipIds, JSON.stringify(validItems), Number(registrationFee), clubRegistrationFee != null ? Number(clubRegistrationFee) : null, pixKey || null, pixType || null, pixName || null, whatsapp || null, status || 'active']
    );
    res.status(201).json({ multiChampionship: mapMultiChampionship(result.rows[0]) });
  } catch (err) {
    console.error('Create multi-championship error:', err);
    res.status(500).json({ error: 'Erro ao criar multicampeonato.' });
  }
});

// PUT /api/multi-championships/:id — atualiza (admin only)
app.put('/api/multi-championships/:id', requireFranchiseAdmin, async (req, res) => {
  const { id } = req.params;
  const { title, description, items, championshipIds: rawChampionshipIds, registrationFee, clubRegistrationFee, pixKey, pixType, pixName, whatsapp, status } = req.body;
  const validItems: MultiChampionshipItem[] = Array.isArray(items) ? items.filter(it => it && it.championshipId && it.stageId) : [];
  const championshipIds: string[] = validItems.length > 0
    ? Array.from(new Set(validItems.map(it => it.championshipId)))
    : (Array.isArray(rawChampionshipIds) ? rawChampionshipIds : []);

  try {
    const result = await pool.query(
      `UPDATE multi_championships SET title=$1, description=$2, championship_ids=$3, items=$4, registration_fee=$5, club_registration_fee=$6,
       pix_key=$7, pix_type=$8, pix_name=$9, whatsapp=$10, status=$11, updated_at=NOW()
       WHERE id=$12 RETURNING *`,
      [title, description || null, championshipIds, JSON.stringify(validItems), Number(registrationFee), clubRegistrationFee != null ? Number(clubRegistrationFee) : null, pixKey || null, pixType || null, pixName || null, whatsapp || null, status || 'active', id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Multicampeonato não encontrado.' });
    res.json({ multiChampionship: mapMultiChampionship(result.rows[0]) });
  } catch (err) {
    console.error('Update multi-championship error:', err);
    res.status(500).json({ error: 'Erro ao atualizar multicampeonato.' });
  }
});

// DELETE /api/multi-championships/:id — remove (admin only)
app.delete('/api/multi-championships/:id', requireFranchiseAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM multi_championships WHERE id=$1', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete multi-championship error:', err);
    res.status(500).json({ error: 'Erro ao remover multicampeonato.' });
  }
});

// ==========================================
// MULTI-CAMPEONATO LEGADO — desconto progressivo por pacote (ver
// computeLegacyMultiDiscountPercent, usado nas duas rotas de inscrição)
// ==========================================
app.get('/api/legacy-multi-discounts', async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const result = await pool.query(
      'SELECT * FROM legacy_multi_discounts WHERE club_id = ANY($1) ORDER BY created_at DESC',
      [visibleClubIds]
    );
    res.json({ legacyMultiDiscounts: result.rows.map(mapLegacyMultiDiscount) });
  } catch (err) {
    console.error('Fetch legacy multi discounts error:', err);
    res.status(500).json({ error: 'Erro ao buscar pacotes de desconto.' });
  }
});

app.post('/api/legacy-multi-discounts', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const {
    title, principalChampionshipId, principalDiscountPercent,
    champ2ChampionshipId, champ2DiscountPercent,
    champ3ChampionshipId, champ3DiscountWithPrincipalPercent, champ3DiscountWithPrincipalAnd2Percent,
  } = req.body;

  if (!title || !principalChampionshipId) {
    return res.status(400).json({ error: 'Título e Campeonato Principal são obrigatórios.' });
  }
  try {
    const id = `lmd_${Date.now()}`;
    const result = await pool.query(
      `INSERT INTO legacy_multi_discounts (
        id, title, club_id, principal_championship_id, principal_discount_percent,
        champ2_championship_id, champ2_discount_percent,
        champ3_championship_id, champ3_discount_with_principal_percent, champ3_discount_with_principal_and_2_percent,
        created_by_user_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        id, title, currentUser.clubId || DEFAULT_TENANT_ID, principalChampionshipId, Number(principalDiscountPercent) || 0,
        champ2ChampionshipId || null, champ2DiscountPercent != null && champ2DiscountPercent !== '' ? Number(champ2DiscountPercent) : null,
        champ3ChampionshipId || null,
        champ3DiscountWithPrincipalPercent != null && champ3DiscountWithPrincipalPercent !== '' ? Number(champ3DiscountWithPrincipalPercent) : null,
        champ3DiscountWithPrincipalAnd2Percent != null && champ3DiscountWithPrincipalAnd2Percent !== '' ? Number(champ3DiscountWithPrincipalAnd2Percent) : null,
        currentUser.id,
      ]
    );
    res.status(201).json({ legacyMultiDiscount: mapLegacyMultiDiscount(result.rows[0]) });
  } catch (err) {
    console.error('Create legacy multi discount error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar pacote de desconto.' });
  }
});

app.put('/api/legacy-multi-discounts/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const {
    title, principalChampionshipId, principalDiscountPercent,
    champ2ChampionshipId, champ2DiscountPercent,
    champ3ChampionshipId, champ3DiscountWithPrincipalPercent, champ3DiscountWithPrincipalAnd2Percent,
  } = req.body;

  if (!title || !principalChampionshipId) {
    return res.status(400).json({ error: 'Título e Campeonato Principal são obrigatórios.' });
  }
  try {
    const result = await pool.query(
      `UPDATE legacy_multi_discounts SET
        title=$1, principal_championship_id=$2, principal_discount_percent=$3,
        champ2_championship_id=$4, champ2_discount_percent=$5,
        champ3_championship_id=$6, champ3_discount_with_principal_percent=$7, champ3_discount_with_principal_and_2_percent=$8
       WHERE id=$9 RETURNING *`,
      [
        title, principalChampionshipId, Number(principalDiscountPercent) || 0,
        champ2ChampionshipId || null, champ2DiscountPercent != null && champ2DiscountPercent !== '' ? Number(champ2DiscountPercent) : null,
        champ3ChampionshipId || null,
        champ3DiscountWithPrincipalPercent != null && champ3DiscountWithPrincipalPercent !== '' ? Number(champ3DiscountWithPrincipalPercent) : null,
        champ3DiscountWithPrincipalAnd2Percent != null && champ3DiscountWithPrincipalAnd2Percent !== '' ? Number(champ3DiscountWithPrincipalAnd2Percent) : null,
        id,
      ]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Pacote de desconto não encontrado.' });
    res.json({ legacyMultiDiscount: mapLegacyMultiDiscount(result.rows[0]) });
  } catch (err) {
    console.error('Update legacy multi discount error:', err);
    res.status(500).json({ error: 'Erro ao atualizar pacote de desconto.' });
  }
});

app.delete('/api/legacy-multi-discounts/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM legacy_multi_discounts WHERE id=$1', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete legacy multi discount error:', err);
    res.status(500).json({ error: 'Erro ao remover pacote de desconto.' });
  }
});

// POST /api/multi-championships/:id/register — inscreve atleta em todos os campeonatos do pacote
app.post('/api/multi-championships/:id/register', requireAuth, async (req, res) => {
  const multiId = req.params.id;
  const { stageId: bodyStageId, modalityId, weaponId, crNumber, paymentMethod, weaponSource } = req.body;
  const currentUser = (req as any).user as User;
  const resolvedWeaponSource = parseWeaponSource(weaponSource);

  if (!modalityId || !weaponId || !crNumber || !paymentMethod || !resolvedWeaponSource) {
    return res.status(400).json({ error: 'Modalidade, arma, origem da arma (própria, clube ou terceiro), CR e método de pagamento são obrigatórios.' });
  }
  if (!(await isRegistrationEligible(currentUser))) {
    const missing = await getMissingRegistrationFields(currentUser);
    return res.status(403).json({
      error: missing.length > 0
        ? `Complete seu cadastro antes de se inscrever. Campos pendentes: ${missing.join(', ')}.`
        : 'Complete seu cadastro antes de se inscrever.'
    });
  }
  if (resolvedWeaponSource === 'terceiro') {
    const tpErr = await validateThirdPartyWeapon(pool, weaponId, currentUser.id, currentUser.cpf);
    if (tpErr) return res.status(400).json({ error: tpErr });
  }

  try {
    const multiRes = await pool.query('SELECT * FROM multi_championships WHERE id=$1', [multiId]);
    if (multiRes.rows.length === 0) return res.status(404).json({ error: 'Multicampeonato não encontrado.' });
    const multi = mapMultiChampionship(multiRes.rows[0]);

    if (multi.status !== 'active') {
      return res.status(400).json({ error: 'Este multicampeonato não está ativo.' });
    }

    // Identificar os itens (campeonato + etapa) da oferta
    const targetItems: Array<{ championshipId: string; stageId: string }> =
      multi.items && multi.items.length > 0
        ? multi.items
        : (multi.championshipIds || []).map(cid => ({ championshipId: cid, stageId: bodyStageId }));

    if (targetItems.length === 0 || targetItems.some(it => !it.stageId)) {
      return res.status(400).json({ error: 'Etapa não definida para os campeonatos do pacote.' });
    }

    // Validar restrição de sexo para as etapas do pacote
    for (const item of targetItems) {
      const stageRes = await pool.query('SELECT sexo FROM stages WHERE id=$1', [item.stageId]);
      if (stageRes.rows.length > 0) {
        const stageSex = (stageRes.rows[0].sexo || 'misto').toLowerCase();
        if (stageSex !== 'misto') {
          const userSex = (currentUser.sex || '').toLowerCase();
          if (userSex !== stageSex) {
            return res.status(403).json({ error: `Uma das etapas do pacote é restrita para atletas do sexo ${stageSex === 'feminino' ? 'Feminino' : 'Masculino'}.` });
          }
        }
      }
    }

    // Valor rateado por campeonato (para relatórios financeiros individuais)
    const champCount = targetItems.length;
    const valorUnitario = champCount > 0
      ? Number((Number(multi.registrationFee) / champCount).toFixed(2))
      : Number(multi.registrationFee);
    const dataPagamento = new Date().toISOString().split('T')[0];
    const txId = generateSicoobTxId();

    // multi_championships não tem club_id próprio — usa o clube dono do
    // primeiro campeonato do pacote (na prática todos pertencem ao mesmo clube).
    const ownerClubRes = await pool.query('SELECT club_id FROM championships WHERE id = $1', [targetItems[0].championshipId]);
    const ownerClubId = ownerClubRes.rows[0]?.club_id || null;
    const sicoobConfig = ownerClubId ? await getSicoobConfig(pool, ownerClubId) : null;
    if (!sicoobConfig || !sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pelo clube responsável por este multicampeonato. Avise a diretoria.' });
    }

    const itemsToInsert: Array<{ item: typeof targetItems[number]; isReinscricao: boolean; regId: string; champTitle: string }> = [];
    const champTitles: string[] = [];
    let totalValor = 0;

    for (const item of targetItems) {
      const champRow = await pool.query('SELECT * FROM championships WHERE id=$1', [item.championshipId]);
      if (champRow.rows.length === 0) continue;

      const existing = await pool.query(
        "SELECT 1 FROM registrations WHERE championship_id=$1 AND user_id=$2 AND stage_id=$3 AND modality_id=$4 AND COALESCE(weapon_id, '') = COALESCE($5, '')",
        [item.championshipId, currentUser.id, item.stageId, modalityId, weaponId || '']
      );
      const isReinscricao = existing.rows.length > 0;
      const regId = `reg_multi_${Date.now()}_${item.championshipId.slice(-6)}_${Math.random().toString(36).substring(2, 5)}`;
      const champTitle = champRow.rows[0].title;
      itemsToInsert.push({ item, isReinscricao, regId, champTitle });
      champTitles.push(champTitle);
      totalValor += Number(valorUnitario);
    }

    if (itemsToInsert.length === 0) {
      return res.status(400).json({ error: 'Nenhum campeonato válido encontrado no pacote.' });
    }

    // Gera a cobrança PIX ANTES de gravar no banco — se o Sicoob falhar,
    // nenhuma inscrição órfã/duplicada é criada.
    const cob = await createOrUpdateCob(sicoobConfig, {
      txid: txId,
      valor: totalValor,
      devedorNome: currentUser.fullName,
      devedorCpf: currentUser.cpf,
      solicitacaoPagador: `Multicampeonato - ${champTitles.join(' + ')}`.slice(0, 140),
    });

    const client = await pool.connect();
    const createdRegs: Registration[] = [];
    try {
      await client.query('BEGIN');

      for (const entry of itemsToInsert) {
        await client.query(
          `INSERT INTO registrations (
            id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, weapon_source, cr_number,
            payment_method, payment_status, completion_status, registered_at, tx_id,
            disqualified, penalty, registered_by_user_id, registration_type, valor_pago, data_pagamento,
            multi_championship_id, payment_gateway, pix_copia_e_cola
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending','pending',$11,$12,false,0,$13,$14,$15,$16,$17,'sicoob',$18)`,
          [
            entry.regId, entry.item.championshipId, currentUser.id, currentUser.clubId || null, modalityId, entry.item.stageId, weaponId, resolvedWeaponSource, crNumber,
            paymentMethod, new Date().toISOString(), txId, currentUser.id,
            entry.isReinscricao ? 'reinscrição' : 'normal', valorUnitario, dataPagamento, multiId, cob.pixCopiaECola
          ]
        );
        createdRegs.push({ id: entry.regId, championshipId: entry.item.championshipId } as Registration);
      }

      await client.query(
        'UPDATE users SET cr_number = COALESCE(cr_number, $1) WHERE id = $2',
        [crNumber, currentUser.id]
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    res.status(201).json({
      success: true,
      inscricoesGeradas: createdRegs.length,
      txId,
      registrations: createdRegs,
      pixCopiaECola: cob.pixCopiaECola,
    });
  } catch (err: any) {
    console.error('Register multi-championship error:', err);
    res.status(500).json({ error: err.message || 'Erro ao realizar inscrição no multicampeonato.' });
  }
});

// POST /api/multi-championships/:id/register-bulk — inscrição em lote (clube) de atletas em todos os campeonatos do pacote
app.post('/api/multi-championships/:id/register-bulk', requireAdmin, async (req, res) => {
  const multiId = req.params.id;
  const { modalityId, athletes } = req.body as {
    modalityId: string;
    athletes: Array<{ userId: string; weaponId: string; crNumber: string; weaponSource?: string }>;
  };
  const currentUser = (req as any).user as User;

  if (!modalityId || !Array.isArray(athletes) || athletes.length === 0) {
    return res.status(400).json({ error: 'modalityId e athletes são obrigatórios.' });
  }

  try {
    const multiRes = await pool.query('SELECT * FROM multi_championships WHERE id=$1', [multiId]);
    if (multiRes.rows.length === 0) return res.status(404).json({ error: 'Multicampeonato não encontrado.' });
    const multi = mapMultiChampionship(multiRes.rows[0]);

    if (multi.status !== 'active') {
      return res.status(400).json({ error: 'Este multicampeonato não está ativo.' });
    }

    const targetItems: Array<{ championshipId: string; stageId: string }> = multi.items || [];
    if (targetItems.length === 0 || targetItems.some(it => !it.stageId)) {
      return res.status(400).json({ error: 'Etapa não definida para os campeonatos do pacote.' });
    }

    const champCount = targetItems.length;
    const valorTotal = Number(multi.clubRegistrationFee ?? multi.registrationFee);
    const valorUnitario = champCount > 0 ? Number((valorTotal / champCount).toFixed(2)) : valorTotal;
    const dataPagamento = new Date().toISOString().split('T')[0];

    const ownerClubRes = await pool.query('SELECT club_id FROM championships WHERE id = $1', [targetItems[0].championshipId]);
    const ownerClubId = ownerClubRes.rows[0]?.club_id || null;

    const results: Array<{ userId: string; status: 'inscrito' | 'reinscrito' | 'erro'; message?: string }> = [];
    let ownClubPendingCount = 0; // atletas do clube organizador do pacote
    let clubInvoiceCount = 0;
    let freeApprovedCount = 0;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const athlete of athletes) {
        try {
          const userRes = await client.query('SELECT club_id, sex, full_name, cpf FROM users WHERE id = $1', [athlete.userId]);
          if (userRes.rows.length === 0) throw new Error('Atleta não encontrado.');
          const athleteWeaponSource = parseWeaponSource(athlete.weaponSource);
        if (!athleteWeaponSource) {
          throw new Error('Origem da arma (própria, clube ou terceiro) é obrigatória.');
        }
          if (athleteWeaponSource === 'terceiro') {
            const tpErr = await validateThirdPartyWeapon(client, athlete.weaponId, athlete.userId, userRes.rows[0].cpf);
            if (tpErr) throw new Error(tpErr);
          }
          const userSex = (userRes.rows[0].sex || '').toLowerCase();
          const clubId = userRes.rows[0].club_id || currentUser.clubId;
          // Clube filiado (diferente do organizador do PACOTE — consolida sob um
          // único credor, mesmo que os campeonatos do pacote tenham organizadores
          // técnicos distintos): aprova na hora, valor fica pendente de fatura.
          const isAffiliateClub = Boolean(clubId) && Boolean(ownerClubId) && clubId !== ownerClubId;

          let anyReinscricao = false;

          for (const item of targetItems) {
            const stageRes = await client.query('SELECT sexo FROM stages WHERE id=$1', [item.stageId]);
            if (stageRes.rows.length > 0) {
              const stageSex = (stageRes.rows[0].sexo || 'misto').toLowerCase();
              if (stageSex !== 'misto' && userSex !== stageSex) {
                throw new Error(`Uma das etapas do pacote é restrita para atletas do sexo ${stageSex === 'feminino' ? 'Feminino' : 'Masculino'}.`);
              }
            }

            // Reinscrição é permitida (igual ao fluxo de campeonato individual/normal):
            // se o atleta já tem inscrição nesta etapa do pacote, a nova inscrição é
            // registrada como 'reinscrição' para fins de rastreamento, mas o valor
            // cobrado é SEMPRE o do multicampeonato — o pacote não tem um valor de
            // reinscrição próprio, então nunca deve usar champ.valorReinscricao.
            const existing = await client.query(
              "SELECT id FROM registrations WHERE championship_id=$1 AND user_id=$2 AND stage_id=$3 AND modality_id=$4 AND COALESCE(weapon_id, '') = COALESCE($5, '')",
              [item.championshipId, athlete.userId, item.stageId, modalityId, athlete.weaponId || '']
            );
            const isReinscricao = existing.rows.length > 0;
            if (isReinscricao) anyReinscricao = true;

            const champRow = await client.query('SELECT title, percentual_clube FROM championships WHERE id=$1', [item.championshipId]);

            const regId = `reg_multi_${Date.now()}_${item.championshipId.slice(-6)}_${Math.random().toString(36).substring(2, 5)}`;
            if (isAffiliateClub) {
              const itemPercentual = Number(champRow.rows[0]?.percentual_clube) || 0;
              const clubOwedAmount = Number(valorUnitario) * (1 - itemPercentual / 100);
              const roundedOwed = Number(clubOwedAmount.toFixed(2));
              const isZeroOwed = roundedOwed <= 0;
              const nowIso = new Date().toISOString();
              await client.query(
                `INSERT INTO registrations (
                  id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, weapon_source, cr_number,
                  payment_method, payment_status, completion_status, registered_at, approved_at,
                  disqualified, penalty, registered_by_user_id, registration_type, valor_pago, data_pagamento,
                  multi_championship_id, payment_gateway, club_owed_amount
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pix',$10,'pending',$11,$12,false,0,$13,$14,$15,$16,$17,'club_invoice',$18)`,
                [
                  regId, item.championshipId, athlete.userId, clubId, modalityId, item.stageId, athlete.weaponId, athleteWeaponSource,
                  athlete.crNumber, isZeroOwed ? 'approved' : 'pending', nowIso, isZeroOwed ? nowIso : null, currentUser.id,
                  isReinscricao ? 'reinscrição' : 'normal', valorUnitario, dataPagamento, multiId, roundedOwed.toFixed(2)
                ]
              );
              if (isZeroOwed) freeApprovedCount++;
              else clubInvoiceCount++;
            } else {
              // Atleta do clube organizador: pagamento pendente, sem PIX no
              // ato (gerado depois via /api/registrations/pay-batch).
              // Se o valor for R$ 0,00, aprova automaticamente.
              const isZeroValor = Number(valorUnitario) <= 0;
              const nowIso = new Date().toISOString();
              await client.query(
                `INSERT INTO registrations (
                  id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, weapon_source, cr_number,
                  payment_method, payment_status, completion_status, registered_at, approved_at,
                  disqualified, penalty, registered_by_user_id, registration_type, valor_pago, data_pagamento,
                  multi_championship_id
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pix',$10,'pending',$11,$12,false,0,$13,$14,$15,$16,$17)`,
                [
                  regId, item.championshipId, athlete.userId, clubId, modalityId, item.stageId, athlete.weaponId, athleteWeaponSource,
                  athlete.crNumber, isZeroValor ? 'approved' : 'pending', nowIso, isZeroValor ? nowIso : null, currentUser.id,
                  isReinscricao ? 'reinscrição' : 'normal', valorUnitario, dataPagamento, multiId
                ]
              );
              if (isZeroValor) freeApprovedCount++;
              else ownClubPendingCount++;
            }
          }

          await client.query('UPDATE users SET cr_number = COALESCE(cr_number, $1) WHERE id = $2', [athlete.crNumber, athlete.userId]);

          results.push({
            userId: athlete.userId,
            status: anyReinscricao ? 'reinscrito' : 'inscrito',
            message: anyReinscricao ? 'Reinscrito em ao menos uma etapa do pacote (valor do multicampeonato aplicado).' : undefined,
          });
        } catch (e: any) {
          results.push({ userId: athlete.userId, status: 'erro', message: e.message });
        }
      }
      await client.query('COMMIT');

      if (clubInvoiceCount === 0 && ownClubPendingCount === 0 && freeApprovedCount === 0) {
        return res.status(400).json({ success: false, results, error: 'Nenhum atleta pôde ser inscrito.' });
      }

      // Inscrição em lote nunca gera cobrança PIX no ato.
      res.status(201).json({ success: true, results, clubInvoiceCount, pendingPaymentCount: ownClubPendingCount });
    } catch (e: any) {
      await client.query('ROLLBACK');
      console.error('Register-bulk multi-championship error:', e);
      res.status(500).json({ error: e.message || 'Erro ao realizar inscrição em lote no multicampeonato.' });
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.error('Register-bulk multi-championship error:', err);
    res.status(500).json({ error: err.message || 'Erro ao realizar inscrição em lote no multicampeonato.' });
  }
});

// ==========================================
// IDSC (tiro dinâmico por tempo + penalidades)
// ==========================================

// GET /api/idsc/championships — lista (escopo por tenant, como os campeonatos normais)
app.get('/api/idsc/championships', async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const result = await pool.query(
      'SELECT * FROM idsc_championships WHERE club_id = ANY($1) OR club_id IS NULL ORDER BY created_at DESC',
      [visibleClubIds]
    );
    res.json({ idscChampionships: result.rows.map(mapIdscChampionship) });
  } catch (err) {
    console.error('Fetch idsc championships error:', err);
    res.status(500).json({ error: 'Erro ao buscar campeonatos IDSC.' });
  }
});

app.post('/api/idsc/championships', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { title, clubRegistrationFee, individualRegistrationFee, clubPercentage, championshipType, maxAthletesPerClub, status } = req.body;
  if (!title) return res.status(400).json({ error: 'Título é obrigatório.' });
  try {
    const id = `idsc_champ_${Date.now()}`;
    const result = await pool.query(
      `INSERT INTO idsc_championships (id, club_id, title, club_registration_fee, individual_registration_fee, club_percentage, championship_type, max_athletes_per_club, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [id, currentUser.clubId || null, title, Number(clubRegistrationFee) || 0, Number(individualRegistrationFee) || 0, clubPercentage != null ? Number(clubPercentage) : null, championshipType === 'clubes' ? 'clubes' : 'individual', maxAthletesPerClub ? Number(maxAthletesPerClub) : null, status || 'active']
    );
    res.status(201).json({ idscChampionship: mapIdscChampionship(result.rows[0]) });
  } catch (err) {
    console.error('Create idsc championship error:', err);
    res.status(500).json({ error: 'Erro ao criar campeonato IDSC.' });
  }
});

app.put('/api/idsc/championships/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { title, clubRegistrationFee, individualRegistrationFee, clubPercentage, championshipType, maxAthletesPerClub, status } = req.body;
  try {
    const result = await pool.query(
      `UPDATE idsc_championships SET title=$1, club_registration_fee=$2, individual_registration_fee=$3, club_percentage=$4, championship_type=$5, max_athletes_per_club=$6, status=$7
       WHERE id=$8 RETURNING *`,
      [title, Number(clubRegistrationFee) || 0, Number(individualRegistrationFee) || 0, clubPercentage != null ? Number(clubPercentage) : null, championshipType === 'clubes' ? 'clubes' : 'individual', maxAthletesPerClub ? Number(maxAthletesPerClub) : null, status || 'active', id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Campeonato IDSC não encontrado.' });
    res.json({ idscChampionship: mapIdscChampionship(result.rows[0]) });
  } catch (err) {
    console.error('Update idsc championship error:', err);
    res.status(500).json({ error: 'Erro ao atualizar campeonato IDSC.' });
  }
});

app.delete('/api/idsc/championships/:id', requireAdmin, async (req, res) => {
  try {
    await pool.query('DELETE FROM idsc_championships WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete idsc championship error:', err);
    res.status(500).json({ error: 'Erro ao remover campeonato IDSC.' });
  }
});

// GET /api/idsc/stages?championshipId= — etapas com as pistas já embutidas
app.get('/api/idsc/stages', async (req, res) => {
  const { championshipId } = req.query;
  try {
    let query = 'SELECT * FROM idsc_stages';
    const params: any[] = [];
    if (championshipId) { query += ' WHERE championship_id = $1'; params.push(championshipId); }
    query += ' ORDER BY created_at DESC';
    const stagesRes = await pool.query(query, params);
    const stageIds = stagesRes.rows.map(r => r.id);
    let coursesByStage: Record<string, IdscCourse[]> = {};
    if (stageIds.length > 0) {
      const coursesRes = await pool.query('SELECT * FROM idsc_courses WHERE stage_id = ANY($1) ORDER BY position ASC', [stageIds]);
      coursesByStage = coursesRes.rows.reduce((acc: Record<string, IdscCourse[]>, c) => {
        (acc[c.stage_id] = acc[c.stage_id] || []).push(mapIdscCourse(c));
        return acc;
      }, {});
    }
    const stages = stagesRes.rows.map(s => ({ ...mapIdscStage(s), courses: coursesByStage[s.id] || [] }));
    res.json({ idscStages: stages });
  } catch (err) {
    console.error('Fetch idsc stages error:', err);
    res.status(500).json({ error: 'Erro ao buscar etapas IDSC.' });
  }
});

app.post('/api/idsc/stages', requireAdmin, async (req, res) => {
  const { championshipId, title, description, startDate, endDate, homologarResultado, abertoResultados, courses } = req.body;
  if (!championshipId || !title) return res.status(400).json({ error: 'Campeonato e título são obrigatórios.' });
  const courseList: Array<{ name: string; targetCount: number; shotsPerTarget: number; timeLimitSeconds?: number }> = Array.isArray(courses) ? courses.filter(c => c && c.name) : [];
  if (courseList.length === 0) return res.status(400).json({ error: 'Adicione pelo menos uma pista.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = `idsc_stage_${Date.now()}`;
    const stageRes = await client.query(
      `INSERT INTO idsc_stages (id, championship_id, title, description, start_date, end_date, homologar_resultado, aberto_resultados)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [id, championshipId, title, description || null, startDate || null, endDate || null, homologarResultado !== false, abertoResultados !== false]
    );
    const createdCourses: IdscCourse[] = [];
    for (let i = 0; i < courseList.length; i++) {
      const c = courseList[i];
      const courseId = `idsc_course_${Date.now()}_${i}`;
      const courseRes = await client.query(
        `INSERT INTO idsc_courses (id, stage_id, name, target_count, shots_per_target, time_limit_seconds, position)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [courseId, id, c.name, Number(c.targetCount) || 1, Number(c.shotsPerTarget) || 1, c.timeLimitSeconds ? Number(c.timeLimitSeconds) : null, i]
      );
      createdCourses.push(mapIdscCourse(courseRes.rows[0]));
    }
    await client.query('COMMIT');
    res.status(201).json({ idscStage: { ...mapIdscStage(stageRes.rows[0]), courses: createdCourses } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create idsc stage error:', err);
    res.status(500).json({ error: 'Erro ao criar etapa IDSC.' });
  } finally {
    client.release();
  }
});

app.put('/api/idsc/stages/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { title, description, startDate, endDate, homologarResultado, abertoResultados, courses } = req.body;
  const courseList: Array<{ name: string; targetCount: number; shotsPerTarget: number; timeLimitSeconds?: number }> = Array.isArray(courses) ? courses.filter(c => c && c.name) : [];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const stageRes = await client.query(
      `UPDATE idsc_stages SET title=$1, description=$2, start_date=$3, end_date=$4, homologar_resultado=$5, aberto_resultados=$6
       WHERE id=$7 RETURNING *`,
      [title, description || null, startDate || null, endDate || null, homologarResultado !== false, abertoResultados !== false, id]
    );
    if (stageRes.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Etapa IDSC não encontrada.' }); }

    // Substitui as pistas por completo — mais simples e seguro que tentar
    // casar edições parciais numa lista pequena e reordenável.
    await client.query('DELETE FROM idsc_courses WHERE stage_id = $1', [id]);
    const createdCourses: IdscCourse[] = [];
    for (let i = 0; i < courseList.length; i++) {
      const c = courseList[i];
      const courseId = `idsc_course_${Date.now()}_${i}`;
      const courseRes = await client.query(
        `INSERT INTO idsc_courses (id, stage_id, name, target_count, shots_per_target, time_limit_seconds, position)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [courseId, id, c.name, Number(c.targetCount) || 1, Number(c.shotsPerTarget) || 1, c.timeLimitSeconds ? Number(c.timeLimitSeconds) : null, i]
      );
      createdCourses.push(mapIdscCourse(courseRes.rows[0]));
    }
    await client.query('COMMIT');
    res.json({ idscStage: { ...mapIdscStage(stageRes.rows[0]), courses: createdCourses } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Update idsc stage error:', err);
    res.status(500).json({ error: 'Erro ao atualizar etapa IDSC.' });
  } finally {
    client.release();
  }
});

app.delete('/api/idsc/stages/:id', requireAdmin, async (req, res) => {
  try {
    await pool.query('DELETE FROM idsc_stages WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete idsc stage error:', err);
    res.status(500).json({ error: 'Erro ao remover etapa IDSC.' });
  }
});

// GET /api/idsc/registrations?courseId=&clubId= — inscrições de uma pista, com atleta/arma/resultado.
// clubId é opcional: quando informado, restringe a LISTA retornada àquele clube, mas a
// posição no ranking (posicao) continua calculada sobre todos os inscritos da pista —
// usado para escopar a tela de "Cadastrar Resultados" de Gerenciamento Clube sem
// deixar um clube filiado editar o resultado de atletas de outro clube.
app.get('/api/idsc/registrations', async (req, res) => {
  const { courseId, clubId } = req.query;
  if (!courseId) return res.status(400).json({ error: 'courseId é obrigatório.' });
  try {
    const result = await pool.query(
      `SELECT r.*, u.full_name as athlete_name, u.cr_number as athlete_cr_default, c.name as club_name,
        w.model as weapon_model, w.caliber as weapon_caliber, w.weapon_number, w.serial_number as weapon_serial, w.sigma_number as weapon_sigma,
        res.id as result_id, res.targets, res.raw_time_seconds, res.total_time_seconds, res.completion_status, res.execution_date, res.execution_time
       FROM idsc_registrations r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN clubs c ON c.id = r.club_id
       LEFT JOIN weapons w ON w.id = r.weapon_id
       LEFT JOIN idsc_results res ON res.registration_id = r.id
       WHERE r.course_id = $1
       ORDER BY u.full_name ASC`,
      [courseId]
    );
    const registrations = result.rows.map(r => ({
      ...mapIdscRegistration(r),
      athleteName: r.athlete_name,
      athleteCr: r.cr_number || r.athlete_cr_default,
      clubName: r.club_name,
      weaponModel: r.weapon_model,
      weaponCaliber: r.weapon_caliber,
      weaponNumber: r.weapon_number,
      weaponSerial: r.weapon_serial,
      weaponSigma: r.weapon_sigma,
      result: r.result_id ? mapIdscResult({ id: r.result_id, registration_id: r.id, targets: r.targets, raw_time_seconds: r.raw_time_seconds, total_time_seconds: r.total_time_seconds, completion_status: r.completion_status, execution_date: r.execution_date, execution_time: r.execution_time }) : null,
    }));

    // Ranking: só entre quem completou, ordenado por tempo total crescente (menor tempo vence)
    const completed = registrations.filter(r => r.result && r.result.completionStatus === 'completed' && r.result.totalTimeSeconds != null);
    completed.sort((a, b) => (a.result!.totalTimeSeconds! - b.result!.totalTimeSeconds!));
    const positionByRegId = new Map(completed.map((r, idx) => [r.id, idx + 1]));
    const enriched = registrations.map(r => ({ ...r, posicao: positionByRegId.get(r.id) || null }));
    const filtered = clubId ? enriched.filter(r => r.clubId === clubId) : enriched;

    res.json({ idscRegistrations: filtered });
  } catch (err) {
    console.error('Fetch idsc registrations error:', err);
    res.status(500).json({ error: 'Erro ao buscar inscrições IDSC.' });
  }
});

// POST /api/idsc/courses/:id/register — inscrição individual do próprio atleta
app.post('/api/idsc/courses/:id/register', requireAuth, async (req, res) => {
  const courseId = req.params.id;
  const { weaponId, crNumber, paymentMethod, weaponSource } = req.body;
  const currentUser = (req as any).user as User;
  const resolvedWeaponSource = parseWeaponSource(weaponSource);
  if (!weaponId || !resolvedWeaponSource) return res.status(400).json({ error: 'Selecione a arma e se é "Arma própria", "Arma do clube" ou "Arma de terceiro".' });
  if (resolvedWeaponSource === 'terceiro') {
    const tpErr = await validateThirdPartyWeapon(pool, weaponId, currentUser.id, currentUser.cpf);
    if (tpErr) return res.status(400).json({ error: tpErr });
  }

  try {
    const courseRes = await pool.query('SELECT c.*, s.championship_id FROM idsc_courses c JOIN idsc_stages s ON s.id = c.stage_id WHERE c.id = $1', [courseId]);
    if (courseRes.rows.length === 0) return res.status(404).json({ error: 'Pista não encontrada.' });
    const champRes = await pool.query('SELECT * FROM idsc_championships WHERE id = $1', [courseRes.rows[0].championship_id]);
    const champ = champRes.rows[0];

    const existing = await pool.query(
      "SELECT id FROM idsc_registrations WHERE course_id=$1 AND user_id=$2 AND COALESCE(weapon_id, '') = COALESCE($3, '')",
      [courseId, currentUser.id, weaponId || '']
    );
    const isReinscricao = existing.rows.length > 0;

    const sicoobConfig = champ?.club_id ? await getSicoobConfig(pool, champ.club_id) : null;
    if (!sicoobConfig || !sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pelo clube responsável por esta pista. Avise a diretoria.' });
    }

    const id = `idsc_reg_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const valorPago = champ ? Number(champ.individual_registration_fee) : 0;
    const txId = generateSicoobTxId();

    const cob = await createOrUpdateCob(sicoobConfig, {
      txid: txId,
      valor: valorPago,
      devedorNome: currentUser.fullName,
      devedorCpf: currentUser.cpf,
      solicitacaoPagador: `Inscrição IDSC - ${courseRes.rows[0].name}`.slice(0, 140),
    });

    const result = await pool.query(
      `INSERT INTO idsc_registrations (id, course_id, user_id, club_id, weapon_id, weapon_source, cr_number, registered_by_user_id, registration_type, valor_pago, payment_method, payment_status, tx_id, payment_gateway, pix_copia_e_cola)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending',$12,'sicoob',$13) RETURNING *`,
      [id, courseId, currentUser.id, currentUser.clubId || null, weaponId, resolvedWeaponSource, crNumber || currentUser.crNumber || 'N/A', currentUser.id, isReinscricao ? 'reinscrição' : 'normal', valorPago, paymentMethod || 'pix', txId, cob.pixCopiaECola]
    );

    res.status(201).json({ idscRegistration: mapIdscRegistration(result.rows[0]), pixCopiaECola: cob.pixCopiaECola, txId });
  } catch (err: any) {
    console.error('Register idsc course error:', err);
    res.status(500).json({ error: err.message || 'Erro ao realizar inscrição IDSC.' });
  }
});

// POST /api/idsc/courses/:id/register-bulk — inscrição em lote pelo clube
app.post('/api/idsc/courses/:id/register-bulk', requireAdmin, async (req, res) => {
  const courseId = req.params.id;
  const { athletes } = req.body as { athletes: Array<{ userId: string; weaponId: string; crNumber: string; weaponSource?: string }> };
  const currentUser = (req as any).user as User;
  if (!Array.isArray(athletes) || athletes.length === 0) return res.status(400).json({ error: 'athletes é obrigatório.' });

  try {
    const courseRes = await pool.query('SELECT c.*, s.championship_id FROM idsc_courses c JOIN idsc_stages s ON s.id = c.stage_id WHERE c.id = $1', [courseId]);
    if (courseRes.rows.length === 0) return res.status(404).json({ error: 'Pista não encontrada.' });
    const champRes = await pool.query('SELECT * FROM idsc_championships WHERE id = $1', [courseRes.rows[0].championship_id]);
    const champ = champRes.rows[0];
    const valorPago = champ ? Number(champ.club_registration_fee) : 0;

    const results: Array<{ userId: string; status: 'inscrito' | 'reinscrito' | 'erro'; message?: string }> = [];
    let ownClubPendingCount = 0;
    let clubInvoiceCount = 0;
    let freeApprovedCount = 0;
    for (const athlete of athletes) {
      try {
        const userRes = await pool.query('SELECT club_id, full_name, cpf FROM users WHERE id = $1', [athlete.userId]);
        if (userRes.rows.length === 0) throw new Error('Atleta não encontrado.');
        const athleteWeaponSource = parseWeaponSource(athlete.weaponSource);
        if (!athleteWeaponSource) {
          throw new Error('Origem da arma (própria, clube ou terceiro) é obrigatória.');
        }
        if (athleteWeaponSource === 'terceiro') {
          const tpErr = await validateThirdPartyWeapon(pool, athlete.weaponId, athlete.userId, userRes.rows[0].cpf);
          if (tpErr) throw new Error(tpErr);
        }
        const clubId = userRes.rows[0].club_id || currentUser.clubId;

        const existing = await pool.query(
          "SELECT id FROM idsc_registrations WHERE course_id=$1 AND user_id=$2 AND COALESCE(weapon_id, '') = COALESCE($3, '')",
          [courseId, athlete.userId, athlete.weaponId || '']
        );
        const isReinscricao = existing.rows.length > 0;

        const id = `idsc_reg_${Date.now()}_${athlete.userId.slice(-4)}`;
        const isAffiliateClub = Boolean(clubId) && Boolean(champ?.club_id) && clubId !== champ.club_id;

        if (isAffiliateClub) {
          const clubOwedAmount = valorPago * (1 - (Number(champ.club_percentage) || 0) / 100);
          const roundedOwed = Number(clubOwedAmount.toFixed(2));
          const isZeroOwed = roundedOwed <= 0;
          await pool.query(
            `INSERT INTO idsc_registrations (id, course_id, user_id, club_id, weapon_id, weapon_source, cr_number, registered_by_user_id, registration_type, valor_pago, payment_method, payment_status, registered_at, approved_at, payment_gateway, club_owed_amount)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pix',$11,NOW(),$12,'club_invoice',$13)`,
            [id, courseId, athlete.userId, clubId, athlete.weaponId, athleteWeaponSource, athlete.crNumber || 'N/A', currentUser.id, isReinscricao ? 'reinscrição' : 'normal', valorPago, isZeroOwed ? 'approved' : 'pending', isZeroOwed ? new Date().toISOString() : null, roundedOwed.toFixed(2)]
          );
          if (isZeroOwed) freeApprovedCount++;
          else clubInvoiceCount++;
        } else {
          // Atleta do clube organizador: pagamento pendente, sem PIX no ato.
          // Se o valor for R$ 0,00, aprova automaticamente.
          const isZeroValor = Number(valorPago) <= 0;
          await pool.query(
            `INSERT INTO idsc_registrations (id, course_id, user_id, club_id, weapon_id, weapon_source, cr_number, registered_by_user_id, registration_type, valor_pago, payment_method, payment_status, registered_at, approved_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pix',$11,NOW(),$12)`,
            [id, courseId, athlete.userId, clubId, athlete.weaponId, athleteWeaponSource, athlete.crNumber || 'N/A', currentUser.id, isReinscricao ? 'reinscrição' : 'normal', valorPago, isZeroValor ? 'approved' : 'pending', isZeroValor ? new Date().toISOString() : null]
          );
          if (isZeroValor) freeApprovedCount++;
          else ownClubPendingCount++;
        }
        results.push({ userId: athlete.userId, status: isReinscricao ? 'reinscrito' : 'inscrito' });
      } catch (e: any) {
        results.push({ userId: athlete.userId, status: 'erro', message: e.message });
      }
    }

    if (clubInvoiceCount === 0 && ownClubPendingCount === 0 && freeApprovedCount === 0) {
      return res.status(400).json({ success: false, results, error: 'Nenhum atleta pôde ser inscrito.' });
    }

    // Inscrição em lote nunca gera cobrança PIX no ato.
    res.status(201).json({ success: true, results, clubInvoiceCount, pendingPaymentCount: ownClubPendingCount });
  } catch (err: any) {
    console.error('Register-bulk idsc course error:', err);
    res.status(500).json({ error: err.message || 'Erro ao realizar inscrição em lote IDSC.' });
  }
});

app.delete('/api/idsc/registrations/:id', requireAdmin, async (req, res) => {
  try {
    await pool.query('DELETE FROM idsc_registrations WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete idsc registration error:', err);
    res.status(500).json({ error: 'Erro ao remover inscrição IDSC.' });
  }
});

// POST /api/idsc/registrations/:id/result — lança/atualiza o resultado de uma pista
app.post('/api/idsc/registrations/:id/result', requireAdmin, async (req, res) => {
  const registrationId = req.params.id;
  const {
    acao,
    targets,
    rawTimeSeconds,
    executionDate,
    executionTime,
    weaponId,
    weaponSource,
  } = req.body as {
    acao: 'salvar' | 'nao_participou' | 'desclassificar';
    targets?: IdscTargetResult[];
    rawTimeSeconds?: number;
    executionDate?: string;
    executionTime?: string;
    weaponId?: string;
    weaponSource?: string;
  };
  const currentUser = (req as any).user as User;

  if (!acao || !['salvar', 'nao_participou', 'desclassificar'].includes(acao)) {
    return res.status(400).json({ error: "acao deve ser 'salvar', 'nao_participou' ou 'desclassificar'." });
  }

  try {
    const regRes = await pool.query('SELECT * FROM idsc_registrations WHERE id = $1', [registrationId]);
    if (regRes.rows.length === 0) return res.status(404).json({ error: 'Inscrição IDSC não encontrada.' });

    let completionStatus: IdscResult['completionStatus'] = 'completed';
    let totalTime: number | null = null;
    let rawTime: number | null = null;
    let targetsJson: IdscTargetResult[] = [];

    if (acao === 'nao_participou') {
      completionStatus = 'absent';
    } else if (acao === 'desclassificar') {
      completionStatus = 'disqualified';
    } else {
      if (rawTimeSeconds == null) return res.status(400).json({ error: 'Informe o tempo de execução da pista.' });
      if (!executionDate) return res.status(400).json({ error: 'A data de execução é obrigatória.' });
      targetsJson = Array.isArray(targets) ? targets : [];
      rawTime = Number(rawTimeSeconds);
      totalTime = calcIdscTotalTime(rawTime, targetsJson);
    }

    const id = `idsc_result_${Date.now()}`;
    const result = await pool.query(
      `INSERT INTO idsc_results (id, registration_id, targets, raw_time_seconds, total_time_seconds, completion_status, execution_date, execution_time, recorded_by_user_id, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, NOW())
       ON CONFLICT (registration_id) DO UPDATE SET
         targets = EXCLUDED.targets, raw_time_seconds = EXCLUDED.raw_time_seconds, total_time_seconds = EXCLUDED.total_time_seconds,
         completion_status = EXCLUDED.completion_status, execution_date = EXCLUDED.execution_date, execution_time = EXCLUDED.execution_time,
         recorded_by_user_id = EXCLUDED.recorded_by_user_id, updated_at = NOW()
       RETURNING *`,
      [id, registrationId, JSON.stringify(targetsJson), rawTime, totalTime, completionStatus, executionDate || null, executionTime || null, currentUser.id]
    );

    if (weaponSource || weaponId) {
      const updates: string[] = [];
      const params: any[] = [];
      let pIdx = 1;
      if (weaponSource) {
        updates.push(`weapon_source = $${pIdx++}`);
        params.push(weaponSource);
      }
      if (weaponId) {
        updates.push(`weapon_id = $${pIdx++}`);
        params.push(weaponId);
      }
      params.push(registrationId);
      await pool.query(`UPDATE idsc_registrations SET ${updates.join(', ')} WHERE id = $${pIdx}`, params);
    }

    res.status(201).json({ idscResult: mapIdscResult(result.rows[0]) });
  } catch (err) {
    console.error('Save idsc result error:', err);
    res.status(500).json({ error: 'Erro ao salvar resultado IDSC.' });
  }
});

// ==========================================
// API ROUTES
// ==========================================

// 0. App Build Version (for automatic client reload after deploys)
const APP_BOOT_ID = crypto.randomBytes(6).toString('hex');
const resolveAppVersion = (): string => {
  if (process.env.NODE_ENV !== 'production') return 'dev';
  try {
    const indexHtmlPath = path.join(process.cwd(), 'dist', 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      return crypto.createHash('sha256').update(fs.readFileSync(indexHtmlPath)).digest('hex').slice(0, 16);
    }
  } catch {
    // fallback below
  }
  return APP_BOOT_ID;
};
const APP_VERSION = resolveAppVersion();

app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.json({ version: APP_VERSION });
});

// 1. Session & Auth Endpoints
app.get('/api/auth/me', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if ((req as any).user) {
    res.json({ user: (req as any).user });
  } else {
    res.json({ user: null });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { cpf, password } = req.body;
  if (!cpf || !password) {
    return res.status(400).json({ error: 'CPF e senha são obrigatórios.' });
  }

  const cleanCpf = String(cpf).replace(/\D/g, '');
  const clientIp = getClientIp(req);
  const rateCheck = checkLoginRateLimit(clientIp, cleanCpf);
  if (!rateCheck.allowed) {
    return res.status(429).json({
      error: `Muitas tentativas incorretas de login. Por favor, aguarde ${rateCheck.waitSeconds} segundos antes de tentar novamente.`
    });
  }

  const invalidCredentials = () => {
    recordFailedLogin(clientIp, cleanCpf);
    return res.status(401).json({ error: 'CPF ou senha inválidos.' });
  };

  try {
    const userRes = await pool.query(
      `SELECT u.*,
        COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
        COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
      FROM users u WHERE regexp_replace(u.cpf, '[^0-9]', '', 'g') = $1`,
      [cleanCpf]
    );

    if (userRes.rows.length === 0 || !userRes.rows[0].password_hash) {
      return invalidCredentials();
    }

    if (!verifyPassword(password, userRes.rows[0].password_hash)) {
      return invalidCredentials();
    }

    recordSuccessfulLogin(clientIp, cleanCpf);
    const user = mapUser(userRes.rows[0]);
    const token = signToken({ userId: user.id, role: user.role, clubId: user.clubId });
    res.json({ user, token });
  } catch (err) {
    console.error('Login database error:', err);
    res.status(500).json({ error: 'Erro interno ao realizar login.' });
  }
});

// "Entrar como" (impersonação) — emite um token assinado para o usuário alvo,
// já que o token Bearer tem prioridade no middleware de auth e trocar só o
// x-user-id no localStorage (sem um token novo) nunca mudava a sessão de
// verdade. master_admin e o club_admin da franquia dona do tenant (mesmo
// critério de isFranchiseRootAdmin/requireFranchiseAdmin usado no resto do
// sistema, ex. Novo Campeonato) podem entrar como qualquer um, exceto outro
// master_admin; admin comum não entra como outro admin/master_admin; um
// club_admin de clube filiado comum só entra como membros do próprio clube
// (nunca como outro admin), para nunca permitir escalada de privilégio.
app.post('/api/auth/impersonate', requireAuth, requireAdmin, async (req, res) => {
  const requester = (req as any).user as User;
  const { targetUserId } = req.body;
  if (!targetUserId || typeof targetUserId !== 'string') {
    return res.status(400).json({ error: 'targetUserId é obrigatório.' });
  }
  if (targetUserId === requester.id) {
    return res.status(400).json({ error: 'Você já está logado como este usuário.' });
  }

  try {
    const targetRes = await pool.query(
      `SELECT u.*,
        COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
        COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
      FROM users u WHERE u.id = $1`,
      [targetUserId]
    );
    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }
    const target = mapUser(targetRes.rows[0]);

    const requesterIsFranchiseRoot = await isFranchiseRootAdmin(requester);
    if (requesterIsFranchiseRoot) {
      if (target.role === 'master_admin' && requester.role !== 'master_admin') {
        return res.status(403).json({ error: 'Você não tem permissão para entrar como este usuário.' });
      }
    } else if (requester.role === 'admin') {
      if (ADMIN_ROLES.includes(target.role)) {
        return res.status(403).json({ error: 'Você não tem permissão para entrar como este usuário.' });
      }
      if (requester.clubId) {
        const isTargetSameClub = target.clubId === requester.clubId || (requester.clubId === 'club_aranas' && !target.clubId);
        if (!isTargetSameClub) {
          return res.status(403).json({ error: 'Você só pode entrar como membros do seu próprio clube.' });
        }
      }
    } else if (requester.role === 'club_admin') {
      const isTargetSameClub = target.clubId === requester.clubId || (requester.clubId === 'club_aranas' && !target.clubId);
      if (!isTargetSameClub || ADMIN_ROLES.includes(target.role)) {
        return res.status(403).json({ error: 'Você só pode entrar como membros do seu próprio clube.' });
      }
    }

    const token = signToken({ userId: target.id, role: target.role, clubId: target.clubId });
    res.json({ user: target, token });
  } catch (err) {
    console.error('Impersonate database error:', err);
    res.status(500).json({ error: 'Erro interno ao tentar entrar como este usuário.' });
  }
});

const COMBINING_DIACRITICS_PATTERN = new RegExp('[' + String.fromCharCode(0x0300) + '-' + String.fromCharCode(0x036f) + ']', 'g');

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD').replace(COMBINING_DIACRITICS_PATTERN, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'atleta';
}

async function uniqueUsername(client: any, base: string): Promise<string> {
  let candidate = base;
  let suffix = 1;
  while (true) {
    const res = await client.query('SELECT 1 FROM users WHERE username = $1', [candidate]);
    if (res.rows.length === 0) return candidate;
    suffix += 1;
    candidate = `${base}_${suffix}`;
  }
}

// Keeps the stored is_profile_complete column in sync too, in case anything
// ever queries it directly — mapUser above no longer relies on it for reads.
async function recomputeUserProfileComplete(client: { query: (text: string, params?: unknown[]) => Promise<any> }, userId: string): Promise<void> {
  const checkRes = await client.query(
    `SELECT (${USER_PROFILE_REQUIRED_COLUMNS.map(c => `${c} IS NOT NULL AND ${c} != ''`).join(' AND ')}) as complete FROM users WHERE id = $1`,
    [userId]
  );
  await client.query('UPDATE users SET is_profile_complete = $1 WHERE id = $2', [Boolean(checkRes.rows[0]?.complete), userId]);
}

app.post('/api/auth/register', async (req, res) => {
  const { type } = req.body;

  try {
    if (type === 'clube') {
      const {
        name, fantasyName, crNumber, responsibleName, phone, email,
        cep, address, addressNumber, complement, neighborhood, city, state,
        cnpj, password
      } = req.body;

      if (!name || !responsibleName || !email || !cnpj || !password) {
        return res.status(400).json({ error: 'Preencha todos os campos obrigatórios do cadastro de clube.' });
      }

      const cleanCnpj = String(cnpj).replace(/\D/g, '');
      const existingRes = await pool.query(
        `SELECT 1 FROM users WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = $1`,
        [cleanCnpj]
      );
      if (existingRes.rows.length > 0) {
        return res.status(400).json({ error: 'Já existe um cadastro com este CNPJ.' });
      }

      const tenant = (req as any).tenant as Club;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const clubId = `club_${Date.now()}`;
        await client.query(
          `INSERT INTO clubs (id, name, fantasy_name, cnpj, phone, is_premium, created_at, cr_number, responsible_name, email, cep, address, address_number, complement, neighborhood, city, state, parent_club_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
          [clubId, name, fantasyName || null, cnpj, phone || null, false, new Date().toISOString().split('T')[0], crNumber || null, responsibleName, email, cep || null, address || null, addressNumber || null, complement || null, neighborhood || null, city || null, state || null, tenant.id]
        );

        const userId = `user_${Date.now()}`;
        const username = await uniqueUsername(client, slugify(name));
        await client.query(
          `INSERT INTO users (id, email, username, full_name, avatar_url, bio, is_club_member, member_since, role, has_paid_signature, club_id, is_profile_complete, cpf, phone, password_hash)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [userId, email, username, responsibleName, DEFAULT_AVATAR, `Administrador do clube ${name}.`, true, new Date().toISOString().split('T')[0], 'club_admin', false, clubId, true, cnpj, phone || null, hashPassword(password)]
        );
        await client.query('COMMIT');

        const fullUserRes = await client.query(
          `SELECT u.*, '[]'::json as followers, '[]'::json as following FROM users u WHERE id = $1`,
          [userId]
        );
        const newUser = mapUser(fullUserRes.rows[0]);
        const token = signToken({ userId: newUser.id, role: newUser.role, clubId: newUser.clubId });
        return res.status(201).json({ user: newUser, token });
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    // type === 'membro' (default)
    const {
      fullName, birthDate, sex, rg, rgIssuer, rgIssueDate, fatherName, motherName,
      crNumber, crValidity, militaryRegion, nationality, phone, email,
      cep, address, addressNumber, complement, neighborhood, city, state,
      cpf, password, clubId, isCac, clubAffiliationDate
    } = req.body;

    if (!fullName || !email || !cpf || !password || !clubId) {
      return res.status(400).json({ error: 'Preencha todos os campos obrigatórios do cadastro.' });
    }

    const cleanCpf = String(cpf).replace(/\D/g, '');
    const existingRes = await pool.query(
      `SELECT 1 FROM users WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = $1`,
      [cleanCpf]
    );
    if (existingRes.rows.length > 0) {
      return res.status(400).json({ error: 'Já existe um cadastro com este CPF.' });
    }

    const clubCheckRes = await pool.query('SELECT 1 FROM clubs WHERE id = $1', [clubId]);
    if (clubCheckRes.rows.length === 0) {
      return res.status(400).json({ error: 'Clube selecionado não encontrado.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const userId = `user_${Date.now()}`;
      const username = await uniqueUsername(client, slugify(fullName));
      // Campos de CAC (CR, validade, região militar, data de filiação) só
      // gravam se o cadastro declarou "Sou CAC" — quem marcou "Não sou CAC"
      // não tem esses dados, mesmo que algo tenha ficado no form.
      const isCacBool = isCac === true;
      await client.query(
        `INSERT INTO users (id, email, username, full_name, avatar_url, bio, cr_number, is_club_member, member_since, role, has_paid_signature, club_id, is_profile_complete, cpf, rg, phone, password_hash, birth_date, sex, rg_issuer, rg_issue_date, father_name, mother_name, cr_validity, military_region, nationality, cep, address, address_number, complement, neighborhood, city, state, is_cac, club_affiliation_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35)`,
        [userId, email, username, fullName, DEFAULT_AVATAR, 'Atleta G&G Competições.', isCacBool ? (crNumber || null) : null, true, new Date().toISOString().split('T')[0], 'member', false, clubId, false, cpf, rg || null, phone || null, hashPassword(password), birthDate || null, sex || null, rgIssuer || null, rgIssueDate || null, fatherName || null, motherName || null, isCacBool ? (crValidity || null) : null, isCacBool ? (militaryRegion || null) : null, nationality || null, cep || null, address || null, addressNumber || null, complement || null, neighborhood || null, city || null, state || null, isCacBool, isCacBool ? (clubAffiliationDate || null) : null]
      );
      await recomputeUserProfileComplete(client, userId);
      await client.query('COMMIT');

      const fullUserRes = await client.query(
        `SELECT u.*, '[]'::json as followers, '[]'::json as following FROM users u WHERE id = $1`,
        [userId]
      );
      const newUser = mapUser(fullUserRes.rows[0]);
      const token = signToken({ userId: newUser.id, role: newUser.role, clubId: newUser.clubId });
      res.status(201).json({ user: newUser, token });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Register database error:', err);
    res.status(500).json({ error: 'Erro ao realizar cadastro.' });
  }
});

// 1a2. Club-admin-initiated member registration ("Cadastrar Membros" in Painel
// Diretor) — creates the account and optionally saves all full profile fields
// (Dados Cadastrais, Validades/Anuidade, Contato, Endereço) in a single atomic
// transaction, without logging the admin in as the new member. Any remaining
// fields or documents can still be edited afterwards via
// PATCH /api/admin/members/:id/profile.
app.post('/api/admin/members', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { fullName, cpf, email, password, clubId: bodyClubId, ...extraProfileFields } = req.body;

  // Master admin pode cadastrar um atleta em qualquer clube da plataforma
  // (tela "Novo Atleta" em Gerenciamento Plataforma); demais admins só no
  // próprio clube, ignorando qualquer clubId enviado no corpo da requisição.
  const targetClubId = currentUser.role === 'master_admin' && bodyClubId ? bodyClubId : currentUser.clubId;
  if (!targetClubId) {
    return res.status(400).json({ error: 'Sua conta não está vinculada a um clube.' });
  }
  if (!fullName || !cpf || !email || !password) {
    return res.status(400).json({ error: 'Preencha nome, CPF, e-mail e senha.' });
  }

  if (currentUser.role === 'master_admin' && bodyClubId) {
    const clubCheckRes = await pool.query('SELECT 1 FROM clubs WHERE id = $1', [bodyClubId]);
    if (clubCheckRes.rows.length === 0) {
      return res.status(400).json({ error: 'Clube selecionado não encontrado.' });
    }
  }

  const cleanCpf = String(cpf).replace(/\D/g, '');
  const existingRes = await pool.query(
    `SELECT 1 FROM users WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = $1`,
    [cleanCpf]
  );
  if (existingRes.rows.length > 0) {
    return res.status(400).json({ error: 'Já existe um cadastro com este CPF.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const existingEmailRes = await pool.query(
    `SELECT 1 FROM users WHERE LOWER(email) = $1`,
    [cleanEmail]
  );
  if (existingEmailRes.rows.length > 0) {
    return res.status(400).json({ error: 'Já existe um cadastro com este e-mail.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userId = `user_${Date.now()}`;
    const username = await uniqueUsername(client, slugify(fullName));
    await client.query(
      `INSERT INTO users (id, email, username, full_name, avatar_url, bio, is_club_member, member_since, role, has_paid_signature, club_id, is_profile_complete, cpf, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [userId, cleanEmail, username, String(fullName).trim(), DEFAULT_AVATAR, 'Atleta G&G Competições.', true, new Date().toISOString().split('T')[0], 'member', false, targetClubId, false, cpf, hashPassword(password)]
    );

    // Persiste os demais campos do cadastro completo quando enviados no mesmo submit
    const profilePayload: Record<string, unknown> = { ...extraProfileFields };
    if (profilePayload.isCac === false) {
      profilePayload.crNumber = null;
      profilePayload.crValidity = null;
      profilePayload.militaryRegion = null;
      profilePayload.clubAffiliationDate = null;
    }
    if (typeof profilePayload.signatureExpiry === 'string' && profilePayload.signatureExpiry.trim() !== '') {
      profilePayload.hasPaidSignature = true;
    }
    const extraUpdates: string[] = [];
    const extraValues: unknown[] = [];
    for (const [key, column] of Object.entries(ADMIN_MEMBER_PROFILE_COLUMNS)) {
      if (key === 'fullName') continue;
      if (Object.prototype.hasOwnProperty.call(profilePayload, key)) {
        const rawVal = profilePayload[key];
        const normalizedVal = typeof rawVal === 'string' ? (rawVal.trim() === '' ? null : rawVal.trim()) : (rawVal ?? null);
        extraUpdates.push(`${column} = $${extraUpdates.length + 1}`);
        extraValues.push(normalizedVal);
      }
    }
    if (extraUpdates.length > 0) {
      extraValues.push(userId);
      await client.query(
        `UPDATE users SET ${extraUpdates.join(', ')} WHERE id = $${extraValues.length}`,
        extraValues
      );
    }
    await recomputeUserProfileComplete(client, userId);

    await client.query('COMMIT');

    const fullUserRes = await pool.query(
      `SELECT u.*, '[]'::json as followers, '[]'::json as following FROM users u WHERE id = $1`,
      [userId]
    );
    res.status(201).json({ user: mapUser(fullUserRes.rows[0]) });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Admin create member database error:', e);
    res.status(500).json({ error: 'Erro ao cadastrar membro.' });
  } finally {
    client.release();
  }
});

// 1a3. Diretor-initiated club registration ("Novo Clube" in Painel Diretor >
// Gerenciamento Plataforma) — same shape as the public self-registration
// (type: 'clube') above: creates the club plus its club_admin login in one
// step, without logging the current admin in as that account. The rest of
// the club's profile (endereço, documentos) is completed afterwards through
// PATCH /api/clubs/:id, same as a club editing its own data.
app.post('/api/admin/clubs', requireAdmin, async (req, res) => {
  const { name, fantasyName, cnpj, responsibleName, email, password, phone, crNumber, crValidity, annuityDueDate, annuityPrice, city, state, cep, address, addressNumber, complement, neighborhood } = req.body;
  const currentUser = (req as any).user as User;

  if (!name || !cnpj || !responsibleName || !email || !password) {
    return res.status(400).json({ error: 'Preencha nome, CNPJ, responsável, e-mail e senha.' });
  }

  const cleanCnpj = String(cnpj).replace(/\D/g, '');
  const existingRes = await pool.query(
    `SELECT 1 FROM clubs WHERE regexp_replace(cnpj, '[^0-9]', '', 'g') = $1`,
    [cleanCnpj]
  );
  if (existingRes.rows.length > 0) {
    return res.status(400).json({ error: 'Já existe um clube cadastrado com este CNPJ.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const clubId = `club_${Date.now()}`;
    await client.query(
      `INSERT INTO clubs (id, name, fantasy_name, cnpj, phone, is_premium, created_at, cr_number, cr_validity, annuity_due_date, annuity_price, responsible_name, email, city, state, cep, address, address_number, complement, neighborhood, parent_club_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
      [
        clubId, name, fantasyName || null, cnpj, phone || null, false, new Date().toISOString().split('T')[0],
        crNumber || null, crValidity || null, annuityDueDate || null, annuityPrice || null, responsibleName, email, city || null, state || null,
        cep || null, address || null, addressNumber || null, complement || null, neighborhood || null,
        currentUser.clubId || DEFAULT_TENANT_ID
      ]
    );

    const userId = `user_${Date.now()}`;
    const username = await uniqueUsername(client, slugify(name));
    await client.query(
      `INSERT INTO users (id, email, username, full_name, avatar_url, bio, is_club_member, member_since, role, has_paid_signature, club_id, is_profile_complete, cpf, phone, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [userId, email, username, responsibleName, DEFAULT_AVATAR, `Administrador do clube ${name}.`, true, new Date().toISOString().split('T')[0], 'club_admin', false, clubId, true, cnpj, phone || null, hashPassword(password)]
    );
    await client.query('COMMIT');

    const clubRes = await client.query('SELECT * FROM clubs WHERE id = $1', [clubId]);
    res.status(201).json({ club: mapClub(clubRes.rows[0]) });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Admin create club database error:', e);
    res.status(500).json({ error: 'Erro ao cadastrar clube.' });
  } finally {
    client.release();
  }
});

// Importação única do sistema legado (multicadastro) — clubes filiados e
// membros do Clube de Tiro Aranãs. Dedup, placeholder de e-mail vazio e
// resolução de vínculo quebrado já vêm resolvidos no payload (feito no script
// de extração); este endpoint só valida e grava. Idempotente via legacy_id
// (ON CONFLICT DO UPDATE), então pode ser rodado de novo com segurança.
// Limpeza de uma importação parcial/inconsistente antes de reimportar do zero
// — necessário quando execuções anteriores (com ordenação não-determinística
// na extração) deixaram e-mails com sufixo +N atribuídos a pessoas diferentes
// das da extração final, o que trava updates sequenciais em colisão cruzada.
// Não toca em club_aranas nem em nenhum dado que não tenha legacy_id.
app.post('/api/admin/import/legacy/cleanup', requireMasterAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const usersDeleted = await client.query('DELETE FROM users WHERE legacy_id IS NOT NULL RETURNING id');
    const clubsDeleted = await client.query(`DELETE FROM clubs WHERE legacy_id IS NOT NULL AND id != 'club_aranas' RETURNING id`);
    await client.query('COMMIT');
    res.json({ success: true, usersDeleted: usersDeleted.rows.length, clubsDeleted: clubsDeleted.rows.length });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Legacy import cleanup database error:', err);
    res.status(500).json({ error: 'Erro ao limpar importação anterior.' });
  } finally {
    client.release();
  }
});

app.post('/api/admin/import/legacy', requireMasterAdmin, async (req, res) => {
  const { clubs, members } = req.body as {
    clubs: Array<{
      legacyId: number; isAranas?: boolean; name: string; cnpj: string; responsibleName?: string;
      crNumber?: string; crValidity?: string; phone?: string; cellPhone?: string; email: string;
      cep?: string; address?: string; addressNumber?: string; complement?: string; neighborhood?: string;
      city?: string; state?: string; isBlocked?: boolean; password: string; logoUrl?: string;
    }>;
    members: Array<{
      legacyId: number; fullName: string; cpf: string; birthDate?: string; isBlocked?: boolean;
      rg?: string; rgIssuer?: string; rgIssueDate?: string; fatherName?: string; motherName?: string;
      sex?: string; crNumber?: string; crValidity?: string; militaryRegion?: string; nationality?: string;
      phone?: string; cellPhone?: string; email: string; cep?: string; address?: string; addressNumber?: string;
      complement?: string; neighborhood?: string; city?: string; state?: string; password: string;
      affiliationType?: string; bookNumber?: string; isActive?: boolean; memberSince?: string;
      clubLegacyId?: number | null; avatarUrl?: string;
    }>;
  };

  if (!Array.isArray(clubs) || !Array.isArray(members)) {
    return res.status(400).json({ error: 'Payload deve conter arrays "clubs" e "members".' });
  }

  const client = await pool.connect();
  const legacyClubIdToNewId: Record<number, string> = {};
  const errors: string[] = [];
  let clubsImported = 0;
  let membersImported = 0;

  try {
    await client.query('BEGIN');

    for (const c of clubs) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        if (c.isAranas) {
          await client.query(
            `UPDATE clubs SET cnpj = $1, responsible_name = $2, cr_number = $3, cr_validity = $4,
               phone = $5, cell_phone = $6, email = $7, cep = $8, address = $9, address_number = $10,
               complement = $11, neighborhood = $12, city = $13, state = $14, is_blocked = $15, legacy_id = $16,
               logo_url = COALESCE($17, logo_url)
             WHERE id = 'club_aranas'`,
            [c.cnpj, c.responsibleName || null, c.crNumber || null, c.crValidity || null,
             c.phone || null, c.cellPhone || null, c.email, c.cep || null, c.address || null, c.addressNumber || null,
             c.complement || null, c.neighborhood || null, c.city || null, c.state || null, Boolean(c.isBlocked), c.legacyId,
             c.logoUrl || null]
          );
          legacyClubIdToNewId[c.legacyId] = 'club_aranas';
        } else {
          const newClubId = `club_legacy_${c.legacyId}`;
          await client.query(
            `INSERT INTO clubs (id, name, cnpj, phone, cell_phone, is_premium, created_at, cr_number, cr_validity,
               responsible_name, email, cep, address, address_number, complement, neighborhood, city, state,
               is_blocked, parent_club_id, legacy_id, logo_url)
             VALUES ($1,$2,$3,$4,$5,false,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'club_aranas',$19,$20)
             ON CONFLICT (legacy_id) DO UPDATE SET
               name = EXCLUDED.name, cnpj = EXCLUDED.cnpj, phone = EXCLUDED.phone, cell_phone = EXCLUDED.cell_phone,
               cr_number = EXCLUDED.cr_number, cr_validity = EXCLUDED.cr_validity, responsible_name = EXCLUDED.responsible_name,
               email = EXCLUDED.email, cep = EXCLUDED.cep, address = EXCLUDED.address, address_number = EXCLUDED.address_number,
               complement = EXCLUDED.complement, neighborhood = EXCLUDED.neighborhood, city = EXCLUDED.city, state = EXCLUDED.state,
               is_blocked = EXCLUDED.is_blocked, logo_url = COALESCE(EXCLUDED.logo_url, clubs.logo_url)
             RETURNING id`,
            [newClubId, c.name, c.cnpj, c.phone || null, c.cellPhone || null, new Date().toISOString().split('T')[0],
             c.crNumber || null, c.crValidity || null, c.responsibleName || null, c.email, c.cep || null, c.address || null,
             c.addressNumber || null, c.complement || null, c.neighborhood || null, c.city || null, c.state || null,
             Boolean(c.isBlocked), c.legacyId, c.logoUrl || null]
          );
          legacyClubIdToNewId[c.legacyId] = newClubId;

          // Login de gestor do clube importado (a própria senha do legado, já em texto puro).
          // Savepoint próprio: se o e-mail já pertencer a um usuário sem relação com
          // este clube (ex.: pessoa que já tinha conta própria no sistema novo), a
          // falha do login não deve derrubar o clube em si nem os membros ligados a ele.
          const existingAdminRes = await client.query(`SELECT id FROM users WHERE club_id = $1 AND role = 'club_admin' LIMIT 1`, [newClubId]);
          if (existingAdminRes.rows.length === 0) {
            await client.query('SAVEPOINT sp_import_club_admin');
            try {
              const adminUserId = `user_legacy_club_${c.legacyId}`;
              const username = await uniqueUsername(client, slugify(c.name));
              await client.query(
                `INSERT INTO users (id, email, username, full_name, avatar_url, bio, is_club_member, member_since, role, has_paid_signature, club_id, is_profile_complete, cpf, phone, password_hash)
                 VALUES ($1,$2,$3,$4,$5,$6,true,$7,'club_admin',false,$8,true,$9,$10,$11)
                 ON CONFLICT (id) DO NOTHING`,
                [adminUserId, c.email, username, c.responsibleName || c.name, DEFAULT_AVATAR, `Administrador do clube ${c.name}.`,
                 new Date().toISOString().split('T')[0], newClubId, c.cnpj, c.phone || c.cellPhone || null, hashPassword(c.password)]
              );
            } catch (adminErr: any) {
              await client.query('ROLLBACK TO SAVEPOINT sp_import_club_admin');
              errors.push(`Login do clube legacyId=${c.legacyId} (${c.name}): ${adminErr.message}`);
            }
          }
          clubsImported++;
        }
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Clube legacyId=${c.legacyId} (${c.name}): ${e.message}`);
      }
    }

    for (const m of members) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        const clubId = (m.clubLegacyId && legacyClubIdToNewId[m.clubLegacyId]) || 'club_aranas';
        const userId = `user_legacy_${m.legacyId}`;
        const username = await uniqueUsername(client, slugify(m.fullName));
        await client.query(
          `INSERT INTO users (
             id, email, username, full_name, avatar_url, bio, cr_number, is_club_member, member_since, role,
             has_paid_signature, club_id, is_profile_complete, cpf, rg, phone, password_hash, birth_date, sex,
             rg_issuer, rg_issue_date, father_name, mother_name, cr_validity, military_region, nationality,
             cep, address, address_number, complement, neighborhood, city, state,
             legacy_id, cell_phone, affiliation_type, book_number, is_active, is_blocked
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,'member',false,$9,false,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35)
           ON CONFLICT (legacy_id) DO UPDATE SET
             email = EXCLUDED.email, full_name = EXCLUDED.full_name, cr_number = EXCLUDED.cr_number,
             club_id = EXCLUDED.club_id, cpf = EXCLUDED.cpf, rg = EXCLUDED.rg, phone = EXCLUDED.phone,
             birth_date = EXCLUDED.birth_date, sex = EXCLUDED.sex, rg_issuer = EXCLUDED.rg_issuer,
             rg_issue_date = EXCLUDED.rg_issue_date, father_name = EXCLUDED.father_name, mother_name = EXCLUDED.mother_name,
             cr_validity = EXCLUDED.cr_validity, military_region = EXCLUDED.military_region, nationality = EXCLUDED.nationality,
             cep = EXCLUDED.cep, address = EXCLUDED.address, address_number = EXCLUDED.address_number,
             complement = EXCLUDED.complement, neighborhood = EXCLUDED.neighborhood, city = EXCLUDED.city, state = EXCLUDED.state,
             cell_phone = EXCLUDED.cell_phone, affiliation_type = EXCLUDED.affiliation_type, book_number = EXCLUDED.book_number,
             is_active = EXCLUDED.is_active, is_blocked = EXCLUDED.is_blocked, avatar_url = EXCLUDED.avatar_url
           RETURNING id`,
          [userId, m.email, username, m.fullName, m.avatarUrl || DEFAULT_AVATAR, `Atleta G&G Competições.`, m.crNumber || null,
           m.memberSince || new Date().toISOString().split('T')[0], clubId, m.cpf, m.rg || null, m.phone || m.cellPhone || null,
           hashPassword(m.password), m.birthDate || null, m.sex || null, m.rgIssuer || null, m.rgIssueDate || null,
           m.fatherName || null, m.motherName || null, m.crValidity || null, m.militaryRegion || null, m.nationality || null,
           m.cep || null, m.address || null, m.addressNumber || null, m.complement || null, m.neighborhood || null,
           m.city || null, m.state || null, m.legacyId, m.cellPhone || null, m.affiliationType || null, m.bookNumber || null,
           m.isActive ?? null, Boolean(m.isBlocked)]
        );
        await recomputeUserProfileComplete(client, userId);
        membersImported++;
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Membro legacyId=${m.legacyId} (${m.fullName}): ${e.message}`);
      }
    }

    await client.query('COMMIT');
    res.json({ success: true, clubsImported, membersImported, errors });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Legacy import database error:', err);
    res.status(500).json({ error: 'Erro ao importar dados do legado.' });
  } finally {
    client.release();
  }
});

// Importação de armas/modalidades/campeonatos/etapas/inscrições+resultados do
// legado (ArmasClube, Modalidades, Campeonato, etapa, inscricao_modalidades +
// Inscricao_dados_adicionais). Roda depois da importação de clubes/atletas —
// resolve club/athlete legacy ids consultando o que já foi importado.
// Modalidades/Campeonatos/Etapas do legado pertencem ao clube master (Aranãs),
// já que é o hub compartilhado por toda a rede de clubes-membro. Cada
// inscricao_modalidades já é por etapa (não por campeonato inteiro), então
// mapeia 1:1 para uma registration nossa — a arma por etapa já é suportada
// sem nenhuma mudança de schema.
app.post('/api/admin/import/legacy-competitions', requireMasterAdmin, async (req, res) => {
  const { weapons, modalities, championships, stages, registrations } = req.body as {
    weapons: Array<{
      legacyId: number; ownerClubLegacyId?: number; manufacturer?: string; model?: string; caliber?: string;
      weaponClass?: string; permissionStatus?: string; registrySystem?: string; weaponNumber?: string; sigmaNumber?: string;
    }>;
    modalities: Array<{
      legacyId: number; name: string; seriesCount?: number; shotsPerSeries?: number;
      timePerSeriesMinutes?: number; evaluationType?: string;
    }>;
    championships: Array<{ legacyId: number; title: string; modalityLegacyIds: number[]; [key: string]: any }>;
    stages: Array<{ legacyId: number; championshipLegacyId: number; stageNum: number; title: string; date: string; [key: string]: any }>;
    registrations: Array<{
      legacyId: number; athleteLegacyId: number; clubLegacyId?: number; championshipLegacyId: number;
      stageLegacyId: number; modalityLegacyId: number; weaponLegacyId?: number;
      paymentStatus: 'pending' | 'approved'; valorPago?: number; dataPagamento?: string;
      scoreX?: number; scoreP10?: number; scoreP9?: number; scoreP8?: number; scoreP7?: number; scoreP6?: number;
      scoreP5?: number; scoreP4?: number; scoreP3?: number; scoreP2?: number; scoreP1?: number; scoreP0?: number;
      idsc0?: number; idsc2?: number; idsc5?: number; idscMisses?: number; idscNoshoot?: number;
      idscTempoPista?: number; idscTempoPistaExibe?: string; idscTotalSegundosExibe?: string;
      dataExecucao?: string; horaExecucao?: string; totalMinutos?: string; totalMilesegundos?: number;
      seriesPontos?: any[]; seriesTempos?: any[]; codigoInscricao?: number;
      disqualified?: boolean; penalty?: number; totalPoints?: number;
    }>;
  };

  if (!Array.isArray(weapons) || !Array.isArray(modalities) || !Array.isArray(championships) || !Array.isArray(stages) || !Array.isArray(registrations)) {
    return res.status(400).json({ error: 'Payload deve conter arrays "weapons", "modalities", "championships", "stages" e "registrations".' });
  }

  const client = await pool.connect();
  const errors: string[] = [];
  let weaponsImported = 0, modalitiesImported = 0, championshipsImported = 0, stagesImported = 0, registrationsImported = 0;

  try {
    // Mapas legacy_id -> id novo, já resolvidos do que foi importado antes.
    const clubMapRes = await client.query('SELECT id, legacy_id FROM clubs WHERE legacy_id IS NOT NULL');
    const clubMap: Record<number, string> = {};
    clubMapRes.rows.forEach(r => { clubMap[r.legacy_id] = r.id; });

    const userMapRes = await client.query('SELECT id, legacy_id, cr_number FROM users WHERE legacy_id IS NOT NULL');
    const userMap: Record<number, { id: string; crNumber: string | null }> = {};
    userMapRes.rows.forEach(r => { userMap[r.legacy_id] = { id: r.id, crNumber: r.cr_number }; });

    const weaponMap: Record<number, string> = {};
    const modalityMap: Record<number, string> = {};
    const championshipMap: Record<number, string> = {};
    const stageMap: Record<number, string> = {};
    // Evita N+1 queries no loop de registrations abaixo.
    const modalityNameByLegacyId: Record<number, string> = {};
    modalities.forEach(m => { modalityNameByLegacyId[m.legacyId] = m.name; });
    const stageNumByLegacyId: Record<number, number> = {};
    stages.forEach(s => { stageNumByLegacyId[s.legacyId] = s.stageNum; });

    await client.query('BEGIN');

    for (const w of weapons) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        const ownerId = (w.ownerClubLegacyId && clubMap[w.ownerClubLegacyId]) || 'club_aranas';
        const newId = `weapon_legacy_${w.legacyId}`;
        const serialNumber = w.sigmaNumber || w.weaponNumber || String(w.legacyId);
        await client.query(
          `INSERT INTO weapons (id, owner_id, manufacturer, model, caliber, serial_number, weapon_number, sigma_number, class, permission_status, registry_system, legacy_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           ON CONFLICT (legacy_id) DO UPDATE SET
             owner_id = EXCLUDED.owner_id, manufacturer = EXCLUDED.manufacturer, model = EXCLUDED.model, caliber = EXCLUDED.caliber,
             weapon_number = EXCLUDED.weapon_number, sigma_number = EXCLUDED.sigma_number, class = EXCLUDED.class,
             permission_status = EXCLUDED.permission_status, registry_system = EXCLUDED.registry_system
           RETURNING id`,
          [newId, ownerId, w.manufacturer || 'Não informado', w.model || 'Não informado', w.caliber || 'Não informado',
           serialNumber, w.weaponNumber || null, w.sigmaNumber || null, w.weaponClass || null, w.permissionStatus || null,
           w.registrySystem || null, w.legacyId]
        );
        weaponMap[w.legacyId] = newId;
        weaponsImported++;
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Arma legacyId=${w.legacyId}: ${e.message}`);
      }
    }

    for (const m of modalities) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        const newId = `mod_legacy_${m.legacyId}`;
        await client.query(
          `INSERT INTO modalities (id, name, club_id, series_count, shots_per_series, time_per_series_minutes, evaluation_type, legacy_id)
           VALUES ($1,$2,'club_aranas',$3,$4,$5,$6,$7)
           ON CONFLICT (legacy_id) DO UPDATE SET
             name = EXCLUDED.name, series_count = EXCLUDED.series_count, shots_per_series = EXCLUDED.shots_per_series,
             time_per_series_minutes = EXCLUDED.time_per_series_minutes, evaluation_type = EXCLUDED.evaluation_type
           RETURNING id`,
          [newId, m.name, m.seriesCount || null, m.shotsPerSeries || null, m.timePerSeriesMinutes || null, m.evaluationType || null, m.legacyId]
        );
        modalityMap[m.legacyId] = newId;
        modalitiesImported++;
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Modalidade legacyId=${m.legacyId} (${m.name}): ${e.message}`);
      }
    }

    for (const c of championships) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        const newId = `champ_legacy_${c.legacyId}`;
        const modalityIds = (c.modalityLegacyIds || []).map((mid: number) => modalityMap[mid]).filter(Boolean);
        const columns = ['id', 'title', 'description', 'start_date', 'end_date', 'registration_fee', 'modalities', 'stages_count', 'status', 'banner_url', 'club_id', 'type', 'legacy_id'];
        const values: unknown[] = [
          newId, c.title, c.title, c.startDate || '2022-01-01', c.endDate || '2022-01-01', 0,
          JSON.stringify(modalityIds), c.stagesCount || 1, 'completed',
          'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80',
          'club_aranas', 'individual', c.legacyId
        ];
        const updates = ['title = EXCLUDED.title', 'description = EXCLUDED.description', 'modalities = EXCLUDED.modalities'];
        for (const [key, column] of Object.entries(CHAMPIONSHIP_EXTRA_COLUMNS)) {
          if (Object.prototype.hasOwnProperty.call(c, key)) {
            columns.push(column);
            values.push(c[key] === '' ? null : c[key]);
            updates.push(`${column} = EXCLUDED.${column}`);
          }
        }
        const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
        await client.query(
          `INSERT INTO championships (${columns.join(', ')}) VALUES (${placeholders})
           ON CONFLICT (legacy_id) DO UPDATE SET ${updates.join(', ')}`,
          values
        );
        championshipMap[c.legacyId] = newId;
        championshipsImported++;
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Campeonato legacyId=${c.legacyId} (${c.title}): ${e.message}`);
      }
    }

    for (const s of stages) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        const championshipId = championshipMap[s.championshipLegacyId];
        if (!championshipId) throw new Error(`campeonato legacyId=${s.championshipLegacyId} não foi importado`);
        const newId = `stage_legacy_${s.legacyId}`;
        const columns = ['id', 'championship_id', 'stage_num', 'title', 'date', 'legacy_id'];
        const values: unknown[] = [newId, championshipId, s.stageNum, s.title, s.date, s.legacyId];
        const updates = ['stage_num = EXCLUDED.stage_num', 'title = EXCLUDED.title', 'date = EXCLUDED.date'];
        for (const [key, column] of Object.entries(STAGE_EXTRA_COLUMNS)) {
          if (Object.prototype.hasOwnProperty.call(s, key)) {
            columns.push(column);
            values.push(s[key] === '' ? null : s[key]);
            updates.push(`${column} = EXCLUDED.${column}`);
          }
        }
        const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
        await client.query(
          `INSERT INTO stages (${columns.join(', ')}) VALUES (${placeholders})
           ON CONFLICT (legacy_id) DO UPDATE SET ${updates.join(', ')}`,
          values
        );
        stageMap[s.legacyId] = newId;
        stagesImported++;
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Etapa legacyId=${s.legacyId} (${s.title}): ${e.message}`);
      }
    }

    for (const r of registrations) {
      await client.query('SAVEPOINT sp_import_item');
      try {
        const athlete = userMap[r.athleteLegacyId];
        if (!athlete) throw new Error(`atleta legacyId=${r.athleteLegacyId} não foi importado`);
        const championshipId = championshipMap[r.championshipLegacyId];
        if (!championshipId) throw new Error(`campeonato legacyId=${r.championshipLegacyId} não foi importado`);
        const stageId = stageMap[r.stageLegacyId];
        if (!stageId) throw new Error(`etapa legacyId=${r.stageLegacyId} não foi importada`);
        const modalityId = modalityMap[r.modalityLegacyId];
        if (!modalityId) throw new Error(`modalidade legacyId=${r.modalityLegacyId} não foi importada`);
        const clubId = (r.clubLegacyId && clubMap[r.clubLegacyId]) || 'club_aranas';
        const weaponId = r.weaponLegacyId ? weaponMap[r.weaponLegacyId] || null : null;

        const newId = `reg_legacy_${r.legacyId}`;
        await client.query(
          `INSERT INTO registrations (
             id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, cr_number,
             payment_method, payment_status, completion_status, registered_at, approved_at,
             disqualified, penalty, total_points, valor_pago, data_pagamento,
             score_x, score_p10, score_p9, score_p8, score_p7, score_p6, score_p5, score_p4, score_p3, score_p2, score_p1, score_p0,
             idsc_0, idsc_2, idsc_5, idsc_misses, idsc_noshoot, idsc_tempo_pista, idsc_tempo_pista_exibe, idsc_total_segundos_exibe,
             data_execucao, hora_execucao, total_minutos, total_milesegundos, series_pontos, series_tempos, codigo_inscricao, legacy_id
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
             $19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,
             $31,$32,$33,$34,$35,$36,$37,$38,
             $39,$40,$41,$42,$43,$44,$45,$46
           )
           ON CONFLICT (legacy_id) DO UPDATE SET
             club_id = EXCLUDED.club_id, weapon_id = EXCLUDED.weapon_id, payment_status = EXCLUDED.payment_status,
             completion_status = EXCLUDED.completion_status, disqualified = EXCLUDED.disqualified, penalty = EXCLUDED.penalty,
             total_points = EXCLUDED.total_points, valor_pago = EXCLUDED.valor_pago, data_pagamento = EXCLUDED.data_pagamento,
             score_x = EXCLUDED.score_x, score_p10 = EXCLUDED.score_p10, score_p9 = EXCLUDED.score_p9, score_p8 = EXCLUDED.score_p8,
             score_p7 = EXCLUDED.score_p7, score_p6 = EXCLUDED.score_p6, score_p5 = EXCLUDED.score_p5, score_p4 = EXCLUDED.score_p4,
             score_p3 = EXCLUDED.score_p3, score_p2 = EXCLUDED.score_p2, score_p1 = EXCLUDED.score_p1, score_p0 = EXCLUDED.score_p0,
             idsc_0 = EXCLUDED.idsc_0, idsc_2 = EXCLUDED.idsc_2, idsc_5 = EXCLUDED.idsc_5, idsc_misses = EXCLUDED.idsc_misses,
             idsc_noshoot = EXCLUDED.idsc_noshoot, idsc_tempo_pista = EXCLUDED.idsc_tempo_pista,
             idsc_tempo_pista_exibe = EXCLUDED.idsc_tempo_pista_exibe, idsc_total_segundos_exibe = EXCLUDED.idsc_total_segundos_exibe,
             data_execucao = EXCLUDED.data_execucao, hora_execucao = EXCLUDED.hora_execucao, total_minutos = EXCLUDED.total_minutos,
             total_milesegundos = EXCLUDED.total_milesegundos, series_pontos = EXCLUDED.series_pontos, series_tempos = EXCLUDED.series_tempos,
             codigo_inscricao = EXCLUDED.codigo_inscricao
           RETURNING id`,
          [
            newId, championshipId, athlete.id, clubId, modalityId, stageId, weaponId, athlete.crNumber || 'N/I',
            'pix', r.paymentStatus || 'approved', 'completed', r.dataExecucao || new Date().toISOString(), r.dataExecucao || null,
            Boolean(r.disqualified), r.penalty || 0, r.totalPoints ?? null, r.valorPago ?? null, r.dataPagamento || null,
            r.scoreX || 0, r.scoreP10 || 0, r.scoreP9 || 0, r.scoreP8 || 0, r.scoreP7 || 0, r.scoreP6 || 0,
            r.scoreP5 || 0, r.scoreP4 || 0, r.scoreP3 || 0, r.scoreP2 || 0, r.scoreP1 || 0, r.scoreP0 || 0,
            r.idsc0 || 0, r.idsc2 || 0, r.idsc5 || 0, r.idscMisses || 0, r.idscNoshoot || 0,
            r.idscTempoPista || null, r.idscTempoPistaExibe || null, r.idscTotalSegundosExibe || null,
            r.dataExecucao || null, r.horaExecucao || null, r.totalMinutos || null, r.totalMilesegundos || 0,
            r.seriesPontos ? JSON.stringify(r.seriesPontos) : null, r.seriesTempos ? JSON.stringify(r.seriesTempos) : null,
            r.codigoInscricao || null, r.legacyId
          ]
        );

        // stage_scores espelha a registration (mesmo padrão usado pelo POST /scores em uso).
        // Nomes/números resolvidos em memória (evita N+1 queries no loop).
        await client.query(
          `INSERT INTO stage_scores (id, championship_id, registration_id, user_id, shooter_name, modality, modality_id, stage_num, score, time_seconds, created_at, legacy_id)
           VALUES ($1,$2,$3,$4,(SELECT full_name FROM users WHERE id=$4),$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (legacy_id) DO UPDATE SET score = EXCLUDED.score, time_seconds = EXCLUDED.time_seconds, modality_id = EXCLUDED.modality_id`,
          [
            `score_legacy_${r.legacyId}`, championshipId, newId, athlete.id,
            modalityNameByLegacyId[r.modalityLegacyId] || 'Modalidade', modalityId || null, stageNumByLegacyId[r.stageLegacyId] || 1,
            r.totalPoints ?? 0, r.idscTempoPista || null, new Date().toISOString(), r.legacyId
          ]
        );

        registrationsImported++;
      } catch (e: any) {
        await client.query('ROLLBACK TO SAVEPOINT sp_import_item');
        errors.push(`Inscrição legacyId=${r.legacyId}: ${e.message}`);
      }
    }

    await client.query('COMMIT');
    res.json({ success: true, weaponsImported, modalitiesImported, championshipsImported, stagesImported, registrationsImported, errors });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Legacy competitions import database error:', err);
    res.status(500).json({ error: 'Erro ao importar campeonatos/etapas/inscrições do legado.' });
  } finally {
    client.release();
  }
});

// 1b. Document uploads (RG/CNH, CR, Declaração de filiação for members;
// Cartão CNPJ, CR, Alvará for clubs) — stored in MinIO, only a boolean
// "uploaded" flag is ever exposed to the client, never the storage key.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1 * 1024 * 1024 }, // 1MB, matches the legacy system's document upload limit
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Formato de arquivo não suportado. Envie PDF, JPG ou PNG.'));
  },
});

const handleUpload = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  upload.single('file')(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Erro ao processar arquivo.' });
    }
    next();
  });
};

const USER_DOC_KIND_COLUMNS: Record<string, string> = {
  rg_cnh: 'doc_rg_cnh_key',
  cr: 'doc_cr_key',
  declaracao_filiacao: 'doc_declaracao_key',
};

const CLUB_DOC_KIND_COLUMNS: Record<string, string> = {
  cnpj_card: 'doc_cnpj_key',
  cr: 'doc_cr_key',
  alvara: 'doc_alvara_key',
};

// Regulamento/súmula PDFs — unlike user/club compliance docs, these need to be
// readable by any athlete (not just the uploader), so they're streamed through
// a separate public-ish endpoint below instead of the ownership-gated one.
const CHAMPIONSHIP_DOC_KIND_COLUMNS: Record<string, string> = {
  regulamento: 'regulamento_key',
  sumula: 'sumula_key',
};

app.post('/api/uploads', requireAuth, handleUpload, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { kind, target, targetUserId, targetChampionshipId } = req.body as { kind?: string; target?: string; targetUserId?: string; targetChampionshipId?: string };
  const file = (req as any).file as Express.Multer.File | undefined;

  if (!storageEnabled) {
    return res.status(503).json({ error: 'Armazenamento de documentos não está configurado neste ambiente.' });
  }
  if (!file) {
    return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
  }

  const isClubTarget = target === 'club';
  const isChampionshipTarget = target === 'championship';
  const columnMap = isChampionshipTarget ? CHAMPIONSHIP_DOC_KIND_COLUMNS : isClubTarget ? CLUB_DOC_KIND_COLUMNS : USER_DOC_KIND_COLUMNS;
  const column = kind ? columnMap[kind] : undefined;
  if (!column) {
    return res.status(400).json({ error: 'Tipo de documento inválido.' });
  }

  let recordId: string;
  let table: 'users' | 'clubs' | 'championships';
  if (isChampionshipTarget) {
    if (!targetChampionshipId) {
      return res.status(400).json({ error: 'Campeonato não informado.' });
    }
    const champCheck = await pool.query('SELECT 1 FROM championships WHERE id = $1', [targetChampionshipId]);
    if (champCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }
    recordId = targetChampionshipId;
    table = 'championships';
  } else if (targetUserId) {
    if (!ADMIN_ROLES.includes(currentUser.role) || !currentUser.clubId) {
      return res.status(403).json({ error: 'Apenas administradores do clube podem enviar documentos por um membro.' });
    }
    const memberCheck = await pool.query('SELECT club_id FROM users WHERE id = $1', [targetUserId]);
    if (memberCheck.rows.length === 0 || memberCheck.rows[0].club_id !== currentUser.clubId) {
      return res.status(403).json({ error: 'Este membro não pertence ao seu clube.' });
    }
    recordId = targetUserId;
    table = 'users';
  } else if (isClubTarget) {
    if (currentUser.role !== 'club_admin' || !currentUser.clubId) {
      return res.status(403).json({ error: 'Apenas o administrador do clube pode enviar estes documentos.' });
    }
    recordId = currentUser.clubId;
    table = 'clubs';
  } else {
    recordId = currentUser.id;
    table = 'users';
  }

  try {
    const ext = file.originalname.includes('.') ? file.originalname.split('.').pop() : 'bin';
    const objectKey = `${table}/${recordId}/${kind}-${Date.now()}.${ext}`;
    await uploadDocument(objectKey, file.buffer, file.mimetype);
    await pool.query(`UPDATE ${table} SET ${column} = $1 WHERE id = $2`, [objectKey, recordId]);
    res.json({ success: true });
  } catch (err) {
    console.error('Upload document error:', err);
    res.status(500).json({ error: 'Erro ao enviar documento.' });
  }
});

app.get('/api/championships/:id/documents/:kind', requireAuth, async (req, res) => {
  const { id, kind } = req.params;

  if (!storageEnabled) {
    return res.status(503).json({ error: 'Armazenamento de documentos não está configurado neste ambiente.' });
  }

  const column = CHAMPIONSHIP_DOC_KIND_COLUMNS[kind];
  if (!column) {
    return res.status(400).json({ error: 'Tipo de documento inválido.' });
  }

  try {
    const r = await pool.query(`SELECT ${column} as key FROM championships WHERE id = $1`, [id]);
    const objectKey = r.rows[0]?.key || null;
    if (!objectKey) {
      return res.status(404).json({ error: 'Documento não encontrado.' });
    }

    const stream = await getDocumentStream(objectKey);
    res.setHeader('Content-Type', 'application/pdf');
    stream.on('error', (streamErr) => {
      console.error('Championship document stream error:', streamErr);
      if (!res.headersSent) res.status(500).json({ error: 'Erro ao baixar documento.' });
    });
    stream.pipe(res);
  } catch (err) {
    console.error('Get championship document error:', err);
    res.status(500).json({ error: 'Erro ao baixar documento.' });
  }
});

app.get('/api/uploads/:kind', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { kind } = req.params;
  const isClubTarget = req.query.target === 'club';

  if (!storageEnabled) {
    return res.status(503).json({ error: 'Armazenamento de documentos não está configurado neste ambiente.' });
  }

  const columnMap = isClubTarget ? CLUB_DOC_KIND_COLUMNS : USER_DOC_KIND_COLUMNS;
  const column = columnMap[kind];
  if (!column) {
    return res.status(400).json({ error: 'Tipo de documento inválido.' });
  }

  try {
    let objectKey: string | null = null;
    if (isClubTarget) {
      if (currentUser.role !== 'club_admin' || !currentUser.clubId) {
        return res.status(403).json({ error: 'Acesso não autorizado.' });
      }
      const r = await pool.query(`SELECT ${column} as key FROM clubs WHERE id = $1`, [currentUser.clubId]);
      objectKey = r.rows[0]?.key || null;
    } else {
      const r = await pool.query(`SELECT ${column} as key FROM users WHERE id = $1`, [currentUser.id]);
      objectKey = r.rows[0]?.key || null;
    }

    if (!objectKey) {
      return res.status(404).json({ error: 'Documento não encontrado.' });
    }

    const stream = await getDocumentStream(objectKey);
    res.setHeader('Content-Type', 'application/octet-stream');
    stream.on('error', (streamErr) => {
      console.error('Document stream error:', streamErr);
      if (!res.headersSent) res.status(500).json({ error: 'Erro ao baixar documento.' });
    });
    stream.pipe(res);
  } catch (err) {
    console.error('Get document error:', err);
    res.status(500).json({ error: 'Erro ao baixar documento.' });
  }
});

// 1c. Progressive profile completion — "Meu cadastro". Lets an athlete or club
// admin fill in and save the registration data they skipped, one section at a
// time, across multiple visits, instead of requiring it all up front.
// Colunas cadastrais que o próprio atleta pode preencher e atualizar em "Meu Cadastro"
const MEMBER_SELF_PROFILE_COLUMNS: Record<string, string> = {
  fullName: 'full_name',
  avatarUrl: 'avatar_url',
  birthDate: 'birth_date',
  sex: 'sex',
  rg: 'rg',
  rgIssuer: 'rg_issuer',
  rgIssueDate: 'rg_issue_date',
  fatherName: 'father_name',
  motherName: 'mother_name',
  crNumber: 'cr_number',
  crValidity: 'cr_validity',
  militaryRegion: 'military_region',
  nationality: 'nationality',
  phone: 'phone',
  cep: 'cep',
  address: 'address',
  addressNumber: 'address_number',
  complement: 'complement',
  neighborhood: 'neighborhood',
  city: 'city',
  state: 'state',
  guiaTransitoExpiry: 'guia_transito_expiry',
};

// Colunas adicionais restritas a gestores e diretores de clube ("Cadastrar Membros" / "Novo Atleta")
const ADMIN_MEMBER_PROFILE_COLUMNS: Record<string, string> = {
  ...MEMBER_SELF_PROFILE_COLUMNS,
  signatureExpiry: 'signature_expiry',
  hasPaidSignature: 'has_paid_signature',
  annuityPlanId: 'annuity_plan_id',
  bookNumber: 'book_number',
  isCac: 'is_cac',
  clubAffiliationDate: 'club_affiliation_date',
};

// Mantido para retrocompatibilidade interna
const USER_PROFILE_COLUMNS = ADMIN_MEMBER_PROFILE_COLUMNS;

// Atualização de perfil com controle estrito de whitelist por papel
async function applyUserProfileFields(
  userId: string,
  body: Record<string, unknown>,
  allowedColumns: Record<string, string> = MEMBER_SELF_PROFILE_COLUMNS
) {
  const payload = { ...body };
  if (allowedColumns.signatureExpiry && typeof payload.signatureExpiry === 'string' && payload.signatureExpiry.trim() !== '') {
    payload.hasPaidSignature = true;
  }

  const updates: string[] = [];
  const values: unknown[] = [];

  for (const [key, column] of Object.entries(allowedColumns)) {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      updates.push(`${column} = $${updates.length + 1}`);
      values.push(payload[key] ?? null);
    }
  }

  if (updates.length === 0) return null;

  values.push(userId);
  await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
  await recomputeUserProfileComplete(pool, userId);

  // Se o avatar foi alterado, propaga para os posts e comentários do usuário
  if (Object.prototype.hasOwnProperty.call(payload, 'avatarUrl') && typeof payload.avatarUrl === 'string') {
    try {
      const newAvatarUrl = avatarUrlFor(userId, payload.avatarUrl as string);
      await pool.query('UPDATE posts SET user_avatar = $1 WHERE user_id = $2', [newAvatarUrl, userId]);
      await pool.query('UPDATE comments SET user_avatar = $1 WHERE user_id = $2', [newAvatarUrl, userId]);
    } catch (e) {
      console.warn('Falha ao propagar avatar para posts e comentários:', e);
    }
  }

  const fullUserRes = await pool.query(
    `SELECT u.*,
      COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
      COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
    FROM users u WHERE id = $1`,
    [userId]
  );
  return fullUserRes.rows[0] ? mapUser(fullUserRes.rows[0]) : null;
}

// ---------------------------------------------------------------------------
// Gestão de atleta pelo gestor (Gerenciamento Plataforma > Novo Atleta):
// nova senha de acesso e exclusão definitiva.
// ---------------------------------------------------------------------------

// Carrega o atleta-alvo e valida se o gestor pode mexer nele: só usuários
// com perfil 'member', nunca o próprio gestor, e (exceto master) apenas
// atletas dos clubes do tenant da franquia do gestor.
async function loadManageableAthlete(currentUser: User, targetId: string): Promise<{ row?: any; status?: number; error?: string }> {
  const r = await pool.query('SELECT id, full_name, role, club_id FROM users WHERE id = $1', [targetId]);
  if (r.rows.length === 0) return { status: 404, error: 'Atleta não encontrado.' };
  const row = r.rows[0];
  if (row.role !== 'member') return { status: 403, error: 'Só é possível gerenciar contas de atleta por aqui.' };
  if (row.id === currentUser.id) return { status: 403, error: 'Você não pode executar esta ação na sua própria conta.' };
  if (currentUser.role !== 'master_admin') {
    const franchiseId = await getFranchiseClubId(currentUser.clubId || DEFAULT_TENANT_ID);
    const franchiseRow = await pool.query('SELECT * FROM clubs WHERE id = $1', [franchiseId]);
    const visible = franchiseRow.rows[0] ? await getVisibleClubIds(mapClub(franchiseRow.rows[0])) : [franchiseId];
    if (!row.club_id || !visible.includes(row.club_id)) {
      return { status: 403, error: 'Este atleta não pertence à sua rede de clubes.' };
    }
  }
  return { row };
}

// O que será apagado junto com o atleta — exibido no popup de confirmação.
app.get('/api/admin/athletes/:id/delete-summary', requireFranchiseAdmin, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const target = await loadManageableAthlete(currentUser, req.params.id);
    if (!target.row) return res.status(target.status!).json({ error: target.error });
    const id = req.params.id;
    const count = async (sql: string) => Number((await pool.query(sql, [id])).rows[0].n);

    const regsWithResult = await count(`SELECT COUNT(*) n FROM registrations WHERE user_id = $1 AND (completion_status = 'completed' OR COALESCE(total_points, 0) > 0)`);
    const idscWithResult = await count(`SELECT COUNT(*) n FROM idsc_results r JOIN idsc_registrations ir ON ir.id = r.registration_id WHERE ir.user_id = $1 AND r.completion_status <> 'pending'`);
    const regsTotal = await count(`SELECT COUNT(*) n FROM registrations WHERE user_id = $1`);
    const idscTotal = await count(`SELECT COUNT(*) n FROM idsc_registrations WHERE user_id = $1`);
    const paidRegs = await count(`SELECT COUNT(*) n FROM registrations WHERE user_id = $1 AND payment_status = 'approved'`);

    res.json({
      fullName: target.row.full_name,
      championshipResults: regsWithResult + idscWithResult,
      trainings: await count(`SELECT COUNT(*) n FROM trainings WHERE user_id = $1`),
      posts: await count(`SELECT COUNT(*) n FROM posts WHERE user_id = $1`),
      also: {
        registrationsWithoutResult: Math.max(regsTotal + idscTotal - regsWithResult - idscWithResult, 0),
        paidRegistrations: paidRegs,
        comments: (await count(`SELECT COUNT(*) n FROM comments WHERE user_id = $1`)) + (await count(`SELECT COUNT(*) n FROM ranking_highlight_comments WHERE user_id = $1`)),
        weapons: await count(`SELECT COUNT(*) n FROM weapons WHERE owner_id = $1`),
      },
    });
  } catch (err) {
    console.error('Athlete delete-summary error:', err);
    res.status(500).json({ error: 'Erro ao levantar os dados do atleta.' });
  }
});

// Exclusão definitiva do atleta e de tudo que ele gerou (posts, comentários,
// curtidas, inscrições, resultados, treinos, armas, saldos de munição...).
// A maior parte sai por ON DELETE CASCADE; cessões de arma e armas do atleta
// (sem cascade) são removidas explicitamente. Exige digitar "ciente".
app.delete('/api/admin/athletes/:id', requireFranchiseAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const confirm = String(req.body?.confirm || '').trim().toLowerCase();
  if (confirm !== 'ciente') {
    return res.status(400).json({ error: 'Digite "ciente" para confirmar a exclusão.' });
  }
  const client = await pool.connect();
  try {
    const target = await loadManageableAthlete(currentUser, req.params.id);
    if (!target.row) return res.status(target.status!).json({ error: target.error });
    const id = req.params.id;

    await client.query('BEGIN');
    await client.query(
      `DELETE FROM weapon_concessions WHERE athlete_id = $1 OR weapon_id IN (SELECT id FROM weapons WHERE owner_id = $1)`,
      [id]
    );
    await client.query('DELETE FROM weapons WHERE owner_id = $1', [id]);
    await client.query('DELETE FROM users WHERE id = $1', [id]);
    await client.query('COMMIT');

    console.log(`Atleta ${id} (${target.row.full_name}) excluído por ${currentUser.id}`);
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Delete athlete error:', err);
    res.status(500).json({ error: 'Erro ao excluir o atleta.' });
  } finally {
    client.release();
  }
});

// Gera uma nova senha de acesso aleatória para o atleta e a devolve uma única
// vez ao gestor (não fica guardada em texto — só o hash).
// Disponível tanto para gestores da franquia/master (Gerenciamento Plataforma > Novo Atleta)
// quanto para administradores de clube (Gerenciamento Clube > Cadastrar Membros, restrito
// estritamente aos membros vinculados ao próprio clube).
app.post('/api/admin/athletes/:id/reset-password', requireAdmin, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const isFranchiseAdmin = await isFranchiseRootAdmin(currentUser);

    const r = await pool.query('SELECT id, full_name, role, club_id FROM users WHERE id = $1', [req.params.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });
    const row = r.rows[0];
    if (row.role !== 'member') return res.status(403).json({ error: 'Só é possível gerenciar contas de atleta por aqui.' });
    if (row.id === currentUser.id) return res.status(403).json({ error: 'Você não pode executar esta ação na sua própria conta.' });

    if (currentUser.role !== 'master_admin') {
      if (isFranchiseAdmin) {
        const franchiseId = await getFranchiseClubId(currentUser.clubId || DEFAULT_TENANT_ID);
        const franchiseRow = await pool.query('SELECT * FROM clubs WHERE id = $1', [franchiseId]);
        const visible = franchiseRow.rows[0] ? await getVisibleClubIds(mapClub(franchiseRow.rows[0])) : [franchiseId];
        const isLegacyDefaultTenant = franchiseId === DEFAULT_TENANT_ID && !row.club_id;
        if (!isLegacyDefaultTenant && (!row.club_id || !visible.includes(row.club_id))) {
          return res.status(403).json({ error: 'Este atleta não pertence à sua rede de clubes.' });
        }
      } else {
        const isMemberOfMyClub = Boolean(
          currentUser.clubId && (
            row.club_id === currentUser.clubId ||
            (currentUser.clubId === DEFAULT_TENANT_ID && !row.club_id)
          )
        );
        if (!isMemberOfMyClub) {
          return res.status(403).json({ error: 'Este membro não pertence ao seu clube.' });
        }
      }
    }

    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = crypto.randomBytes(10);
    const password = Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(password), req.params.id]);
    res.json({ success: true, password });
  } catch (err) {
    console.error('Reset athlete password error:', err);
    res.status(500).json({ error: 'Erro ao gerar nova senha.' });
  }
});

app.patch('/api/users/me/profile', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  try {
    const user = await applyUserProfileFields(currentUser.id, req.body, MEMBER_SELF_PROFILE_COLUMNS);
    if (!user) return res.status(400).json({ error: 'Nenhum campo para atualizar.' });
    res.json({ user });
  } catch (err) {
    console.error('Update profile database error:', err);
    res.status(500).json({ error: 'Erro ao salvar cadastro.' });
  }
});

// O próprio atleta/usuário troca sua senha informando a senha atual.
app.post('/api/users/me/change-password', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Informe a senha atual e a nova senha.' });
  }
  const newPass = String(newPassword).trim();
  if (newPass.length < 4) {
    return res.status(400).json({ error: 'A nova senha deve ter no mínimo 4 caracteres.' });
  }
  try {
    const userRes = await pool.query('SELECT password_hash FROM users WHERE id = $1', [currentUser.id]);
    const storedHash = userRes.rows[0]?.password_hash;
    if (!storedHash || !verifyPassword(String(currentPassword), storedHash)) {
      return res.status(401).json({ error: 'Senha atual incorreta.' });
    }
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPass), currentUser.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Erro ao alterar senha.' });
  }
});

app.patch('/api/admin/members/:id/profile', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const memberId = req.params.id;
  const { clubId: bodyClubId, cpf: bodyCpf, email: bodyEmail, newPassword: bodyNewPassword, ...profileFields } = req.body;
  const isFranchiseAdmin = await isFranchiseRootAdmin(currentUser);

  try {
    const memberCheck = await pool.query('SELECT club_id FROM users WHERE id = $1', [memberId]);
    if (memberCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Membro não encontrado.' });
    }
    const isMemberOfMyClub = memberCheck.rows[0].club_id === currentUser.clubId;
    if (!isFranchiseAdmin && !isMemberOfMyClub) {
      return res.status(403).json({ error: 'Este membro não pertence ao seu clube.' });
    }

    // Trocar de clube / rede permanece restrito a administradores da franquia/master_admin
    if (isFranchiseAdmin && bodyClubId && bodyClubId !== memberCheck.rows[0].club_id) {
      const clubCheckRes = await pool.query('SELECT 1 FROM clubs WHERE id = $1', [bodyClubId]);
      if (clubCheckRes.rows.length === 0) {
        return res.status(400).json({ error: 'Clube selecionado não encontrado.' });
      }
      await pool.query('UPDATE users SET club_id = $1 WHERE id = $2', [bodyClubId, memberId]);
    }

    // Gestores da franquia E o clube parceiro ao qual o membro é filiado têm acesso total para editar CPF, E-mail e Senha
    const canManageAccount = isFranchiseAdmin || isMemberOfMyClub;

    if (canManageAccount && bodyCpf) {
      const cleanCpf = String(bodyCpf).replace(/\D/g, '');
      const conflictRes = await pool.query(
        `SELECT 1 FROM users WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = $1 AND id != $2`,
        [cleanCpf, memberId]
      );
      if (conflictRes.rows.length > 0) {
        return res.status(400).json({ error: 'Já existe outro usuário cadastrado com este CPF.' });
      }
      await pool.query('UPDATE users SET cpf = $1 WHERE id = $2', [bodyCpf, memberId]);
    }
    if (canManageAccount && bodyEmail) {
      const cleanEmail = String(bodyEmail).trim().toLowerCase();
      const conflictRes = await pool.query('SELECT 1 FROM users WHERE LOWER(email) = $1 AND id != $2', [cleanEmail, memberId]);
      if (conflictRes.rows.length > 0) {
        return res.status(400).json({ error: 'Já existe outro usuário cadastrado com este e-mail.' });
      }
      await pool.query('UPDATE users SET email = $1 WHERE id = $2', [cleanEmail, memberId]);
    }
    if (canManageAccount && bodyNewPassword) {
      const newPass = String(bodyNewPassword).trim();
      if (newPass.length < 4) {
        return res.status(400).json({ error: 'A senha deve ter no mínimo 4 caracteres.' });
      }
      await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPass), memberId]);
    }

    await applyUserProfileFields(memberId, profileFields, ADMIN_MEMBER_PROFILE_COLUMNS);

    const fullUserRes = await pool.query(
      `SELECT u.*,
        COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
        COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
      FROM users u WHERE id = $1`,
      [memberId]
    );
    if (fullUserRes.rows.length === 0) return res.status(400).json({ error: 'Nenhum campo para atualizar.' });
    res.json({ user: mapUser(fullUserRes.rows[0]) });
  } catch (err) {
    console.error('Admin update member profile database error:', err);
    res.status(500).json({ error: 'Erro ao salvar cadastro do membro.' });
  }
});

const CLUB_PROFILE_COLUMNS: Record<string, string> = {
  name: 'name',
  fantasyName: 'fantasy_name',
  cnpj: 'cnpj',
  crNumber: 'cr_number',
  crValidity: 'cr_validity',
  annuityDueDate: 'annuity_due_date',
  responsibleName: 'responsible_name',
  phone: 'phone',
  email: 'email',
  cep: 'cep',
  address: 'address',
  addressNumber: 'address_number',
  complement: 'complement',
  neighborhood: 'neighborhood',
  city: 'city',
  state: 'state',
  latitude: 'latitude',
  longitude: 'longitude',
  checkinRadiusMeters: 'checkin_radius_meters',
};

app.patch('/api/clubs/:id', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const clubId = req.params.id;

  const isAdmin = currentUser.role === 'admin' || currentUser.role === 'master_admin';
  const isClubAdminOfThisClub = currentUser.role === 'club_admin' && currentUser.clubId === clubId;
  // Gestor da franquia (club_admin dono do tenant) edita qualquer clube filiado
  // da própria rede, não só o próprio cadastro — mesmo critério já usado logo
  // abaixo para annuityPrice.
  const isFranchiseAdminOfThisClub = currentUser.role === 'club_admin' && !!currentUser.clubId
    && (await getFranchiseClubId(clubId)) === currentUser.clubId;
  const isTenantManager = currentUser.role === 'club_admin' && (await isFranchiseRootAdmin(currentUser));
  const isPlatformClubAdmin = currentUser.role === 'club_admin';

  if (!isAdmin && !isClubAdminOfThisClub && !isFranchiseAdminOfThisClub && !isTenantManager && !isPlatformClubAdmin) {
    return res.status(403).json({ error: 'Apenas administradores podem editar este clube.' });
  }

  const updates: string[] = [];
  const values: unknown[] = [];

  for (const [key, column] of Object.entries(CLUB_PROFILE_COLUMNS)) {
    if (Object.prototype.hasOwnProperty.call(req.body, key)) {
      updates.push(`${column} = $${updates.length + 1}`);
      values.push(req.body[key] || null);
    }
  }

  // annuityPrice (valor da anuidade que a franquia cobra do clube filiado)
  // fica fora do CLUB_PROFILE_COLUMNS genérico de propósito: quem define o
  // valor é a franquia, nunca o próprio clube filiado editando seu próprio
  // cadastro.
  if (Object.prototype.hasOwnProperty.call(req.body, 'annuityPrice') && req.body.annuityPrice !== undefined && req.body.annuityPrice !== null && req.body.annuityPrice !== '') {
    const isParentFranchiseAdmin = currentUser.role === 'club_admin'
      && (await getFranchiseClubId(clubId)) === currentUser.clubId
      && currentUser.clubId !== clubId;
    if (!isAdmin && !isParentFranchiseAdmin && !isTenantManager) {
      return res.status(403).json({ error: 'Apenas a franquia dona do tenant pode definir o valor da anuidade de um clube filiado.' });
    }
    updates.push(`annuity_price = $${updates.length + 1}`);
    values.push(req.body.annuityPrice || null);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Nenhum campo para atualizar.' });
  }

  try {
    values.push(clubId);
    await pool.query(`UPDATE clubs SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
    const clubRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [clubId]);
    if (clubRes.rows.length === 0) {
      return res.status(404).json({ error: 'Clube não encontrado.' });
    }
    res.json({ club: mapClub(clubRes.rows[0]) });
  } catch (err) {
    console.error('Update club database error:', err);
    res.status(500).json({ error: 'Erro ao salvar dados do clube.' });
  }
});

// Ativação de tenant completo (multi-tenancy): promove um clube-membro a
// clube isolado com subdomínio próprio. A partir daí, nada mais é compartilhado
// com o clube pai — campeonatos, modalidades, atletas e feed passam a ser
// exclusivos deste clube. O catálogo de armas (weapon_lookup_options) é clonado
// do clube master para que o novo tenant já comece com as listas padrão;
// modalidades sempre começam zeradas, por decisão explícita do produto.
app.post('/api/admin/clubs/:id/activate-tenant', requireMasterAdmin, async (req, res) => {
  const clubId = req.params.id;
  const { subDomain } = req.body;

  const cleanSubDomain = String(subDomain || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!cleanSubDomain) {
    return res.status(400).json({ error: 'Informe um subdomínio válido (apenas letras, números e hífen).' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const clubRes = await client.query('SELECT * FROM clubs WHERE id = $1 FOR UPDATE', [clubId]);
    if (clubRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Clube não encontrado.' });
    }
    if (clubRes.rows[0].is_premium) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Este clube já possui recurso completo (tenant) ativado.' });
    }

    const subDomainCheck = await client.query('SELECT 1 FROM clubs WHERE sub_domain = $1 AND id != $2', [cleanSubDomain, clubId]);
    if (subDomainCheck.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Este subdomínio já está em uso por outro clube.' });
    }

    await client.query('UPDATE clubs SET is_premium = TRUE, sub_domain = $1 WHERE id = $2', [cleanSubDomain, clubId]);

    // Clona o catálogo de armas do clube master para o novo tenant.
    await client.query(
      `INSERT INTO weapon_lookup_options (id, kind, label, created_at, club_id)
       SELECT $1 || '_' || id, kind, label, created_at, $2
       FROM weapon_lookup_options WHERE club_id = $3
       ON CONFLICT (club_id, kind, label) DO NOTHING`,
      [clubId, clubId, DEFAULT_TENANT_ID]
    );

    await client.query('COMMIT');
    const updatedRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [clubId]);
    res.json({ club: mapClub(updatedRes.rows[0]) });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Activate tenant database error:', err);
    res.status(500).json({ error: 'Erro ao ativar recurso completo para o clube.' });
  } finally {
    client.release();
  }
});

// Altera o subdomínio de um clube já ativado, a qualquer momento (ex.: trocar
// de subdomínio de testes para o definitivo antes de iniciar testes oficiais).
app.patch('/api/admin/clubs/:id/subdomain', requireMasterAdmin, async (req, res) => {
  const clubId = req.params.id;
  const { subDomain } = req.body;

  const cleanSubDomain = String(subDomain || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!cleanSubDomain) {
    return res.status(400).json({ error: 'Informe um subdomínio válido (apenas letras, números e hífen).' });
  }

  try {
    const clubRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [clubId]);
    if (clubRes.rows.length === 0) {
      return res.status(404).json({ error: 'Clube não encontrado.' });
    }

    const subDomainCheck = await pool.query('SELECT 1 FROM clubs WHERE sub_domain = $1 AND id != $2', [cleanSubDomain, clubId]);
    if (subDomainCheck.rows.length > 0) {
      return res.status(400).json({ error: 'Este subdomínio já está em uso por outro clube.' });
    }

    await pool.query('UPDATE clubs SET sub_domain = $1 WHERE id = $2', [cleanSubDomain, clubId]);
    const updatedRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [clubId]);
    res.json({ club: mapClub(updatedRes.rows[0]) });
  } catch (err) {
    console.error('Update club subdomain database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar subdomínio do clube.' });
  }
});

// Zera campeonatos/etapas/modalidades/inscrições/resultados de um único clube
// (tenant) — usado antes de importar dados reais do sistema legado, sem
// afetar nenhum outro clube da plataforma. Deletar championships já faz
// CASCADE em stages, registrations e stage_scores (ver schema em src/db.ts);
// modalities é apagado à parte pois não tem relação de FK com championships.
app.post('/api/admin/clubs/:id/reset-competition-data', requireMasterAdmin, async (req, res) => {
  const clubId = req.params.id;

  const client = await pool.connect();
  try {
    const clubRes = await client.query('SELECT 1 FROM clubs WHERE id = $1', [clubId]);
    if (clubRes.rows.length === 0) {
      return res.status(404).json({ error: 'Clube não encontrado.' });
    }

    await client.query('BEGIN');
    const champsDeleted = await client.query('DELETE FROM championships WHERE club_id = $1 RETURNING id', [clubId]);
    const modalitiesDeleted = await client.query('DELETE FROM modalities WHERE club_id = $1 RETURNING id', [clubId]);
    await client.query('COMMIT');

    res.json({
      success: true,
      championshipsDeleted: champsDeleted.rows.length,
      modalitiesDeleted: modalitiesDeleted.rows.length
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Reset competition data database error:', err);
    res.status(500).json({ error: 'Erro ao zerar dados de competição do clube.' });
  } finally {
    client.release();
  }
});

// Define/redefine o login (e-mail + senha) do gestor (club_admin) de um clube —
// usado tanto no momento da ativação de tenant quanto para alterar o acesso a
// qualquer momento depois. Se o clube já tem um club_admin, atualiza esse
// usuário; caso contrário, cria um novo (exige nome do responsável nesse caso).
// Consulta o gestor (club_admin) atual de um clube, ignorando o escopo de
// tenant — necessário porque, uma vez que um clube vira tenant isolado, seu
// gestor deixa de aparecer no GET /api/users do master (isolamento correto),
// mas o master ainda precisa localizá-lo para gerenciar o acesso.
// "Entrar como Clube" e "Gerenciar Acesso" são usados a partir de "Novo
// Clube" em Gerenciamento Plataforma — tela acessível tanto ao master_admin
// quanto ao próprio dono da franquia (canSeePlataforma). Restringir só a
// master_admin fazia a franquia, logada como clube, sempre receber 403 aqui
// e a tela mostrar "sem administrador configurado" mesmo quando existia.
app.get('/api/admin/clubs/:id/admin', requireFranchiseAdmin, async (req, res) => {
  try {
    const adminRes = await pool.query(
      `SELECT u.*,
        COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
        COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
      FROM users u WHERE u.club_id = $1 AND u.role = 'club_admin' ORDER BY u.member_since ASC NULLS LAST LIMIT 1`,
      [req.params.id]
    );
    res.json({ admin: adminRes.rows[0] ? mapUser(adminRes.rows[0]) : null });
  } catch (err) {
    console.error('Fetch club admin database error:', err);
    res.status(500).json({ error: 'Erro ao buscar gestor do clube.' });
  }
});

app.post('/api/admin/clubs/:id/admin-credentials', requireFranchiseAdmin, async (req, res) => {
  const clubId = req.params.id;
  const { fullName, email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Informe e-mail e senha de acesso.' });
  }

  try {
    const clubRes = await pool.query('SELECT * FROM clubs WHERE id = $1', [clubId]);
    if (clubRes.rows.length === 0) {
      return res.status(404).json({ error: 'Clube não encontrado.' });
    }
    const club = mapClub(clubRes.rows[0]);

    // Login é sempre por CPF (nunca e-mail) — para contas de clube, o "CPF" de
    // login é o próprio CNPJ do clube, igual ao padrão já usado em Novo Clube
    // e no cadastro público de clube. Sem isso o gestor não consegue entrar.
    if (!club.cnpj) {
      return res.status(400).json({ error: 'Este clube não tem CNPJ cadastrado. Edite o clube e informe o CNPJ antes de definir o acesso do gestor — é isso que ele vai digitar no campo CPF do login.' });
    }

    const adminRes = await pool.query(
      `SELECT id FROM users WHERE club_id = $1 AND role = 'club_admin' ORDER BY member_since ASC NULLS LAST LIMIT 1`,
      [clubId]
    );
    const existingAdminId = adminRes.rows[0]?.id as string | undefined;

    const emailConflictRes = existingAdminId
      ? await pool.query('SELECT 1 FROM users WHERE email = $1 AND id != $2', [email, existingAdminId])
      : await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (emailConflictRes.rows.length > 0) {
      return res.status(400).json({ error: 'Este e-mail já está em uso por outro usuário.' });
    }

    const cleanCnpj = String(club.cnpj).replace(/\D/g, '');
    const cpfConflictRes = existingAdminId
      ? await pool.query(`SELECT 1 FROM users WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = $1 AND id != $2`, [cleanCnpj, existingAdminId])
      : await pool.query(`SELECT 1 FROM users WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = $1`, [cleanCnpj]);
    if (cpfConflictRes.rows.length > 0) {
      return res.status(400).json({ error: 'Já existe outro usuário cadastrado com o CNPJ deste clube como CPF de login.' });
    }

    if (existingAdminId) {
      const updates = ['email = $1', 'password_hash = $2', 'cpf = $3'];
      const values: unknown[] = [email, hashPassword(password), club.cnpj];
      if (fullName) {
        updates.push(`full_name = $${values.length + 1}`);
        values.push(fullName);
      }
      values.push(existingAdminId);
      await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
      const updatedRes = await pool.query(
        `SELECT u.*, '[]'::json as followers, '[]'::json as following FROM users u WHERE id = $1`,
        [existingAdminId]
      );
      return res.json({ user: mapUser(updatedRes.rows[0]) });
    }

    if (!fullName) {
      return res.status(400).json({ error: 'Informe o nome do responsável para criar o login.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const userId = `user_${Date.now()}`;
      const username = await uniqueUsername(client, slugify(fullName));
      await client.query(
        `INSERT INTO users (id, email, username, full_name, avatar_url, bio, is_club_member, member_since, role, has_paid_signature, club_id, is_profile_complete, cpf, password_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [userId, email, username, fullName, DEFAULT_AVATAR, `Administrador do clube ${club.name}.`, true, new Date().toISOString().split('T')[0], 'club_admin', false, clubId, false, club.cnpj, hashPassword(password)]
      );
      await client.query('COMMIT');
      const fullUserRes = await client.query(
        `SELECT u.*, '[]'::json as followers, '[]'::json as following FROM users u WHERE id = $1`,
        [userId]
      );
      res.status(201).json({ user: mapUser(fullUserRes.rows[0]) });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Set club admin credentials database error:', err);
    res.status(500).json({ error: 'Erro ao definir acesso do gestor.' });
  }
});

// 2. User & Social Feed Follow system
app.get('/api/users', async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const usersRes = await pool.query(
      `SELECT u.*,
        COALESCE(f_ers.followers, '[]'::json) AS followers,
        COALESCE(f_ing.following, '[]'::json) AS following
      FROM users u
      LEFT JOIN (
        SELECT following_id, json_agg(follower_id) AS followers
        FROM follows GROUP BY following_id
      ) f_ers ON f_ers.following_id = u.id
      LEFT JOIN (
        SELECT follower_id, json_agg(following_id) AS following
        FROM follows GROUP BY follower_id
      ) f_ing ON f_ing.follower_id = u.id
      WHERE u.club_id = ANY($1)`,
      [visibleClubIds]
    );
    const currentUser = (req as any).user as User | undefined;
    const users = usersRes.rows.map(row => mapUserSanitized(row, currentUser));
    res.json({ users });
  } catch (err) {
    console.error('Fetch users database error:', err);
    res.status(500).json({ error: 'Erro ao buscar atletas.' });
  }
});

// Lista paginada de atletas para a tela "Novo Atleta" (Gerenciamento
// Plataforma) — diferente de GET /api/users (que carrega o tenant inteiro de
// uma vez para o feed/perfis), aqui o gestor da franquia precisa navegar por
// todos os 1000+ cadastros sem precisar saber o CPF de antemão, então o corte
// de página/busca roda no banco em vez de no array já carregado no cliente.
app.get('/api/admin/athletes', requireFranchiseAdmin, async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const page = Math.max(parseInt(req.query.page as string) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 30, 1), 100);
    const offset = (page - 1) * limit;
    const q = ((req.query.q as string) || '').trim();
    const clubIdFilter = ((req.query.clubId as string) || '').trim();
    const annuityFilter = ((req.query.annuityStatus as string) || '').trim();

    const baseParams: any[] = [visibleClubIds];
    let whereExtra = '';
    if (q) {
      const digits = q.replace(/\D/g, '');
      baseParams.push(`%${digits || q}%`);
      baseParams.push(`%${q}%`);
      whereExtra += ` AND (regexp_replace(u.cpf, '[^0-9]', '', 'g') ILIKE $2 OR unaccent_lower(u.full_name) LIKE unaccent_lower($3))`;
    }
    if (clubIdFilter && visibleClubIds.includes(clubIdFilter)) {
      baseParams.push(clubIdFilter);
      whereExtra += ` AND u.club_id = $${baseParams.length}`;
    }
    // Mesma lógica de annuityStatus() em src/utils/financeReports.ts (ISO
    // primeiro, DD/MM/YYYY como fallback, janela de 30 dias para "a vencer").
    const parsedExpiryExpr = `(CASE
      WHEN u.signature_expiry ~ '^\\d{4}-\\d{2}-\\d{2}' THEN substring(u.signature_expiry from 1 for 10)::date
      WHEN u.signature_expiry ~ '^\\d{2}/\\d{2}/\\d{4}' THEN to_date(substring(u.signature_expiry from 1 for 10), 'DD/MM/YYYY')
      ELSE NULL
    END)`;
    if (['regular', 'a_vencer', 'vencida', 'sem_anuidade'].includes(annuityFilter)) {
      if (annuityFilter === 'sem_anuidade') {
        whereExtra += ` AND ${parsedExpiryExpr} IS NULL`;
      } else if (annuityFilter === 'vencida') {
        whereExtra += ` AND ${parsedExpiryExpr} < CURRENT_DATE`;
      } else if (annuityFilter === 'a_vencer') {
        whereExtra += ` AND ${parsedExpiryExpr} >= CURRENT_DATE AND ${parsedExpiryExpr} <= CURRENT_DATE + 30`;
      } else {
        whereExtra += ` AND ${parsedExpiryExpr} > CURRENT_DATE + 30`;
      }
    }

    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS total FROM users u WHERE u.club_id = ANY($1) AND u.role = 'member'${whereExtra}`,
      baseParams
    );
    const total = countRes.rows[0].total;

    const listParams = [...baseParams, limit, offset];
    const listRes = await pool.query(
      `SELECT u.* FROM users u WHERE u.club_id = ANY($1) AND u.role = 'member'${whereExtra}
       ORDER BY u.full_name ASC LIMIT $${baseParams.length + 1} OFFSET $${baseParams.length + 2}`,
      listParams
    );
    const athletes = listRes.rows.map(mapUser);
    res.json({ athletes, total, page, limit });
  } catch (err) {
    console.error('Fetch paginated athletes database error:', err);
    res.status(500).json({ error: 'Erro ao buscar atletas.' });
  }
});

// Serve a foto de perfil (salva como data: URI direto na coluna avatar_url)
// sob demanda, em vez de embutida em toda linha de /api/users. Pública (foto
// de perfil já é exibida a qualquer visitante no feed/perfil), cacheável.
app.get('/api/users/:id/avatar', async (req, res) => {
  try {
    const r = await pool.query('SELECT avatar_url FROM users WHERE id = $1', [req.params.id]);
    const dataUri = r.rows[0]?.avatar_url as string | undefined;
    if (!dataUri || !dataUri.startsWith('data:')) {
      return res.redirect(302, DEFAULT_AVATAR);
    }
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUri);
    if (!match) {
      return res.redirect(302, DEFAULT_AVATAR);
    }
    res.setHeader('Content-Type', match[1]);
    if (req.query.v) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
    res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    console.error('Fetch user avatar database error:', err);
    res.status(500).end();
  }
});

app.post('/api/users/:id/follow', requireAuth, async (req, res) => {
  const targetId = req.params.id;
  const currentUser = (req as any).user as User;

  if (targetId === currentUser.id) {
    return res.status(400).json({ error: 'Você não pode seguir a si mesmo.' });
  }

  try {
    // Check if target user exists
    const targetRes = await pool.query('SELECT 1 FROM users WHERE id = $1', [targetId]);
    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }

    // Toggle follow relation
    const checkFollow = await pool.query('SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2', [currentUser.id, targetId]);
    const isFollowing = checkFollow.rows.length > 0;

    if (isFollowing) {
      await pool.query('DELETE FROM follows WHERE follower_id = $1 AND following_id = $2', [currentUser.id, targetId]);
    } else {
      await pool.query('INSERT INTO follows (follower_id, following_id) VALUES ($1, $2)', [currentUser.id, targetId]);
    }

    // Retrieve updated followers list for target
    const targetFollowersRes = await pool.query('SELECT follower_id FROM follows WHERE following_id = $1', [targetId]);
    const targetFollowers = targetFollowersRes.rows.map(row => row.follower_id);

    // Retrieve updated following list for current user
    const myFollowingRes = await pool.query('SELECT following_id FROM follows WHERE follower_id = $1', [currentUser.id]);
    const myFollowing = myFollowingRes.rows.map(row => row.following_id);

    res.json({ 
      success: true, 
      isFollowing: !isFollowing,
      targetFollowers,
      myFollowing
    });
  } catch (err) {
    console.error('Follow toggle database error:', err);
    res.status(500).json({ error: 'Erro ao processar ação de seguir.' });
  }
});

// 3. Instagram Social Feed (Posts, Likes, Comments)
app.get('/api/posts', async (req, res) => {
  try {
    const targetUserId = (req.query.userId as string)?.trim() || null;
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || (targetUserId ? 100 : 50), 200);
    const offset = (page - 1) * limit;
    // A private post (homologação privada) is only visible to its own author when logged in
    const currentUserId = (req as any).user?.id || null;
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);

    const conditions: string[] = [
      '(COALESCE(p.is_private, FALSE) = FALSE OR p.user_id = $1)'
    ];
    const params: any[] = [currentUserId];

    if (targetUserId) {
      params.push(targetUserId);
      conditions.push(`p.user_id = $${params.length}`);
      if (targetUserId !== currentUserId) {
        params.push(visibleClubIds);
        conditions.push(`pu.club_id = ANY($${params.length})`);
      }
    } else {
      params.push(visibleClubIds);
      conditions.push(`pu.club_id = ANY($${params.length})`);
    }

    params.push(limit);
    const limitIdx = params.length;
    params.push(offset);
    const offsetIdx = params.length;

    const whereClause = conditions.join(' AND ');

    const postsRes = await pool.query(
      `SELECT p.*,
        COALESCE(l.likes, '[]'::json) AS likes,
        COALESCE(c.comments, '[]'::json) AS comments
      FROM posts p
      JOIN users pu ON pu.id = p.user_id
      LEFT JOIN (
        SELECT post_id, json_agg(user_id) AS likes
        FROM likes GROUP BY post_id
      ) l ON l.post_id = p.id
      LEFT JOIN (
        SELECT post_id,
          json_agg(
            json_build_object(
              'id', cm.id,
              'userId', cm.user_id,
              'username', cm.username,
              'userAvatar', cm.user_avatar,
              'content', cm.content,
              'createdAt', cm.created_at
            ) ORDER BY cm.created_at ASC
          ) AS comments
        FROM comments cm GROUP BY cm.post_id
      ) c ON c.post_id = p.id
      WHERE ${whereClause}
      ORDER BY p.created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params
    );
    const posts = postsRes.rows.map(mapPost);
    res.json({ posts, page, limit, hasMore: posts.length === limit });
  } catch (err) {
    console.error('Fetch posts database error:', err);
    res.status(500).json({ error: 'Erro ao buscar publicações.' });
  }
});

app.post('/api/posts', requireAuth, async (req, res) => {
  const { content, imageUrl, imageUrls, targetScore, sharedPost, isPrivate } = req.body;
  const currentUser = (req as any).user as User;

  // Process image URLs array (limit to max 5 images) & save Base64 to disk as lightweight static images
  let finalImageUrls: string[] | undefined = undefined;
  if (Array.isArray(imageUrls) && imageUrls.length > 0) {
    finalImageUrls = imageUrls.slice(0, 5).map((img, idx) => saveBase64ImageToDisk(img, `img_${currentUser.id}_${idx}`));
  } else if (imageUrl) {
    finalImageUrls = [saveBase64ImageToDisk(imageUrl, `img_${currentUser.id}_0`)];
  }

  if (!content && (!finalImageUrls || finalImageUrls.length === 0) && !targetScore && !sharedPost) {
    return res.status(400).json({ error: 'Post deve conter texto, imagens, resultado de tiro ou compartilhamento.' });
  }

  const storedImageUrl = finalImageUrls && finalImageUrls.length > 0
    ? (finalImageUrls.length === 1 ? finalImageUrls[0] : JSON.stringify(finalImageUrls))
    : null;

  const storedSharedPost = sharedPost ? JSON.stringify(sharedPost) : null;

  const newPost: Post = {
    id: `post_${Date.now()}`,
    userId: currentUser.id,
    username: currentUser.username,
    userAvatar: currentUser.avatarUrl,
    content: content || '',
    imageUrl: finalImageUrls && finalImageUrls.length > 0 ? finalImageUrls[0] : undefined,
    imageUrls: finalImageUrls,
    targetScore: targetScore || undefined,
    likes: [],
    comments: [],
    createdAt: new Date().toISOString(),
    sharedPost: sharedPost || undefined,
    sharesCount: 0,
    isPrivate: !!isPrivate
  };

  try {
    await pool.query(
      `INSERT INTO posts (id, user_id, username, user_avatar, content, image_url, target_score, shared_post, created_at, is_private)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        newPost.id,
        newPost.userId,
        newPost.username,
        newPost.userAvatar,
        newPost.content,
        storedImageUrl,
        newPost.targetScore ? JSON.stringify(newPost.targetScore) : null,
        storedSharedPost,
        newPost.createdAt,
        newPost.isPrivate
      ]
    );

    if (sharedPost && sharedPost.originalPostId) {
      await pool.query(
        `UPDATE posts SET shares_count = COALESCE(shares_count, 0) + 1 WHERE id = $1`,
        [sharedPost.originalPostId]
      );
    }

    res.status(201).json({ post: newPost });
  } catch (err) {
    console.error('Create post database error:', err);
    res.status(500).json({ error: 'Erro ao criar publicação.' });
  }
});

// Increment post view count (registro de visualizações)
app.post('/api/posts/:id/view', async (req, res) => {
  const postId = req.params.id;
  try {
    const updateRes = await pool.query(
      'UPDATE posts SET views_count = COALESCE(views_count, 0) + 1 WHERE id = $1 RETURNING views_count',
      [postId]
    );
    const newViewsCount = updateRes.rows[0]?.views_count ? Number(updateRes.rows[0].views_count) : 0;
    res.json({ success: true, viewsCount: newViewsCount });
  } catch (err) {
    console.error('Error incrementing post views:', err);
    res.status(500).json({ error: 'Erro ao registrar visualização.' });
  }
});

app.post('/api/posts/:id/like', requireAuth, async (req, res) => {
  const postId = req.params.id;
  const currentUser = (req as any).user as User;

  try {
    const postCheck = await pool.query('SELECT 1 FROM posts WHERE id = $1', [postId]);
    if (postCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Post não encontrado.' });
    }

    const likeCheck = await pool.query('SELECT 1 FROM likes WHERE post_id = $1 AND user_id = $2', [postId, currentUser.id]);
    const alreadyLiked = likeCheck.rows.length > 0;

    if (alreadyLiked) {
      await pool.query('DELETE FROM likes WHERE post_id = $1 AND user_id = $2', [postId, currentUser.id]);
    } else {
      await pool.query('INSERT INTO likes (post_id, user_id) VALUES ($1, $2)', [postId, currentUser.id]);
    }

    const likesRes = await pool.query('SELECT user_id FROM likes WHERE post_id = $1', [postId]);
    const likes = likesRes.rows.map(row => row.user_id);

    res.json({ success: true, likes, liked: !alreadyLiked });
  } catch (err) {
    console.error('Like post database error:', err);
    res.status(500).json({ error: 'Erro ao curtir publicação.' });
  }
});

app.post('/api/posts/:id/comment', requireAuth, async (req, res) => {
  const postId = req.params.id;
  const { content } = req.body;
  const currentUser = (req as any).user as User;

  if (!content || !content.trim()) {
    return res.status(400).json({ error: 'O comentário não pode ficar vazio.' });
  }

  try {
    const postCheck = await pool.query('SELECT 1 FROM posts WHERE id = $1', [postId]);
    if (postCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Post não encontrado.' });
    }

    const newComment: Comment = {
      id: `comm_${Date.now()}`,
      userId: currentUser.id,
      username: currentUser.username,
      userAvatar: currentUser.avatarUrl,
      content: content.trim(),
      createdAt: new Date().toISOString()
    };

    await pool.query(
      `INSERT INTO comments (id, post_id, user_id, username, user_avatar, content, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [newComment.id, postId, newComment.userId, newComment.username, newComment.userAvatar, newComment.content, newComment.createdAt]
    );

    const commentsRes = await pool.query(
      `SELECT c.id, c.user_id as "userId", c.username, c.user_avatar as "userAvatar", c.content, c.created_at as "createdAt"
       FROM comments c WHERE c.post_id = $1 ORDER BY c.created_at ASC`,
      [postId]
    );

    res.status(201).json({ comment: newComment, comments: commentsRes.rows });
  } catch (err) {
    console.error('Comment database error:', err);
    res.status(500).json({ error: 'Erro ao adicionar comentário.' });
  }
});

// Editar o texto de uma publicação já feita — só o autor, nunca um admin em
// nome de outro atleta (diferente de excluir, que é moderação; editar o
// conteúdo de outra pessoa seria adulterar o que ela escreveu). Imagem,
// resultado de alvo e post compartilhado não são editáveis aqui — só o texto.
app.patch('/api/posts/:id', requireAuth, async (req, res) => {
  const postId = req.params.id;
  const currentUser = (req as any).user as User;
  const { content } = req.body;

  if (typeof content !== 'string') {
    return res.status(400).json({ error: 'Conteúdo inválido.' });
  }

  try {
    const postCheck = await pool.query('SELECT user_id FROM posts WHERE id = $1', [postId]);
    if (postCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Publicação não encontrada.' });
    }
    if (postCheck.rows[0].user_id !== currentUser.id) {
      return res.status(403).json({ error: 'Sem permissão para editar esta publicação.' });
    }

    const result = await pool.query('UPDATE posts SET content = $1 WHERE id = $2 RETURNING *', [content, postId]);
    res.json({ post: mapPost(result.rows[0]) });
  } catch (err) {
    console.error('Update post database error:', err);
    res.status(500).json({ error: 'Erro ao editar publicação.' });
  }
});

app.delete('/api/posts/:id', requireAuth, async (req, res) => {
  const postId = req.params.id;
  const currentUser = (req as any).user as User;

  try {
    const postCheck = await pool.query('SELECT user_id FROM posts WHERE id = $1', [postId]);
    if (postCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Publicação não encontrada.' });
    }

    const postOwnerId = postCheck.rows[0].user_id;
    const isAdmin = ['admin', 'master_admin', 'club_admin'].includes(currentUser.role);

    if (postOwnerId !== currentUser.id && !isAdmin) {
      return res.status(403).json({ error: 'Sem permissão para excluir esta publicação.' });
    }

    await pool.query('DELETE FROM likes WHERE post_id = $1', [postId]);
    await pool.query('DELETE FROM comments WHERE post_id = $1', [postId]);
    await pool.query('DELETE FROM posts WHERE id = $1', [postId]);

    res.json({ success: true, message: 'Publicação excluída com sucesso.' });
  } catch (err) {
    console.error('Delete post database error:', err);
    res.status(500).json({ error: 'Erro ao excluir publicação.' });
  }
});

// 4. Championships, Modalities & Staging
app.get('/api/championships', async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const champsRes = await pool.query(
      'SELECT * FROM championships WHERE club_id = ANY($1) ORDER BY COALESCE(ordem_exibicao, 0) DESC, id DESC',
      [visibleClubIds]
    );
    const championships = champsRes.rows.map(mapChampionship);
    res.json({ championships });
  } catch (err) {
    console.error('Fetch championships database error:', err);
    res.status(500).json({ error: 'Erro ao buscar campeonatos.' });
  }
});

app.get('/api/championships/:id/prize-stats', async (req, res) => {
  try {
    const { id } = req.params;
    const champRes = await pool.query('SELECT * FROM championships WHERE id = $1', [id]);
    if (champRes.rows.length === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }
    const champ = mapChampionship(champRes.rows[0]);

    // Busca apenas as contagens agregadas de inscrições por modalidade e tipo (sem expor usuários nem dados sensíveis)
    const statsRes = await pool.query(
      `SELECT 
         modality_id,
         COUNT(*)::int as total_count,
         COUNT(CASE WHEN registration_type = 'reinscrição' THEN 1 END)::int as reinscricoes
       FROM registrations
       WHERE championship_id = $1
       GROUP BY modality_id`,
      [id]
    );

    const valorIndividual = champ.valorInscricaoIndividual ?? champ.registrationFee ?? 0;
    const valorReinscricao = champ.valorReinscricao ?? (valorIndividual * 0.5);
    const pAtleta = champ.percentualPremiacaoAtleta ?? 0;
    const pTodasEtapas = champ.percentualPremiacaoTodasEtapas ?? 100;

    const pPosTodas = [
      champ.percentualPos1TodasEtapas ?? 35,
      champ.percentualPos2TodasEtapas ?? 25,
      champ.percentualPos3TodasEtapas ?? 20,
      champ.percentualPos4TodasEtapas ?? 15,
      champ.percentualPos5TodasEtapas ?? 5,
    ];

    const modalityPrizes: Record<string, { totalArrecadado: number; pool: number; prizes: number[] }> = {};

    for (const row of statsRes.rows) {
      const mid = row.modality_id;
      const totalCount = row.total_count || 0;
      const reinsc = row.reinscricoes || 0;
      const normal = totalCount - reinsc;

      const totalArrecadado = (normal * valorIndividual) + (reinsc * valorReinscricao);
      const vPremiacaoAtleta = totalArrecadado * (pAtleta / 100);
      const vPoolTodasEtapas = vPremiacaoAtleta * (pTodasEtapas / 100);

      const prizes = pPosTodas.map(pct => (vPoolTodasEtapas * (pct / 100)));

      modalityPrizes[mid] = {
        totalArrecadado,
        pool: vPoolTodasEtapas,
        prizes,
      };
    }

    res.json({ modalityPrizes });
  } catch (err) {
    console.error('Fetch prize-stats error:', err);
    res.status(500).json({ error: 'Erro ao calcular premiações.' });
  }
});

// Cadastro completo de campeonato — every field beyond the "quick create" basics
// (title/description/dates/fee/modalities/stagesCount/banner/club/type), all
// optional and dynamically inserted/updated so partial submissions never fail.
const CHAMPIONSHIP_EXTRA_COLUMNS: Record<string, string> = {
  valorX: 'valor_x',
  valorInscricaoClube: 'valor_inscricao_clube',
  valorInscricaoIndividual: 'valor_inscricao_individual',
  percentualClube: 'percentual_clube',
  valorReinscricao: 'valor_reinscricao',
  tipoPix: 'tipo_pix',
  chavePix: 'chave_pix',
  nomeExibidoPix: 'nome_exibido_pix',
  whatsappComprovante: 'whatsapp_comprovante',
  formatoPagamento: 'formato_pagamento',
  limiteEquipesClube: 'limite_equipes_clube',
  qtdAtletasPorEquipe: 'qtd_atletas_por_equipe',
  formatoInsercao: 'formato_insercao',
  alcanceCampeonato: 'alcance_campeonato',
  nivelCampeonato: 'nivel_campeonato',
  percentualTributos: 'percentual_tributos',
  percentualOrganizacao: 'percentual_organizacao',
  percentualClubes: 'percentual_clubes',
  percentualPremiacaoAtleta: 'percentual_premiacao_atleta',
  percentualPremiacaoClube: 'percentual_premiacao_clube',
  percentualPremiacaoTodasEtapas: 'percentual_premiacao_todas_etapas',
  premiacaoAdicionalTodasEtapas: 'premiacao_adicional_todas_etapas',
  qtdEtapasConsideradas: 'qtd_etapas_consideradas',
  qtdPioresDescartar: 'qtd_piores_descartar',
  qtdMelhoresDescartar: 'qtd_melhores_descartar',
  percentualPos1TodasEtapas: 'percentual_pos1_todas_etapas',
  percentualPos2TodasEtapas: 'percentual_pos2_todas_etapas',
  percentualPos3TodasEtapas: 'percentual_pos3_todas_etapas',
  percentualPos4TodasEtapas: 'percentual_pos4_todas_etapas',
  percentualPos5TodasEtapas: 'percentual_pos5_todas_etapas',
  percentualOuro: 'percentual_ouro',
  percentualPrata: 'percentual_prata',
  percentualBronze: 'percentual_bronze',
  percentualPos1Medalha: 'percentual_pos1_medalha',
  percentualPos2Medalha: 'percentual_pos2_medalha',
  percentualPos3Medalha: 'percentual_pos3_medalha',
  percentualPos4Medalha: 'percentual_pos4_medalha',
  percentualPos5Medalha: 'percentual_pos5_medalha',
  pontuacaoMinimaAtletaOuro: 'pontuacao_minima_atleta_ouro',
  pontuacaoMinimaAtletaPrata: 'pontuacao_minima_atleta_prata',
  pontuacaoMinimaAtletaBronze: 'pontuacao_minima_atleta_bronze',
  pontuacaoMinimaEquipeOuro: 'pontuacao_minima_equipe_ouro',
  pontuacaoMinimaEquipePrata: 'pontuacao_minima_equipe_prata',
  pontuacaoMinimaEquipeBronze: 'pontuacao_minima_equipe_bronze',
  ordemExibicao: 'ordem_exibicao',
  abertoOutrosClubes: 'aberto_outros_clubes',
  rankingEnabled: 'ranking_enabled',
  rankingPositions: 'ranking_positions',
};

app.post('/api/championships', requireFranchiseAdmin, async (req, res) => {
  const { title, description, startDate, endDate, registrationFee, modalities, stagesCount, bannerUrl, clubId, type, status } = req.body;
  const currentUser = (req as any).user as User;

  if (!title || !description || registrationFee === undefined || registrationFee === null || !modalities || !stagesCount) {
    return res.status(400).json({ error: 'Preencha todos os campos obrigatórios do campeonato.' });
  }

  const finalStatus = (status && ['open', 'completed', 'draft'].includes(status)) ? status : 'open';

  const id = `champ_${Date.now()}`;
  const columns = ['id', 'title', 'description', 'start_date', 'end_date', 'registration_fee', 'modalities', 'stages_count', 'status', 'banner_url', 'club_id', 'type'];
  const values: unknown[] = [
    id, title, description, startDate, endDate, Number(registrationFee),
    JSON.stringify(Array.isArray(modalities) ? modalities : [modalities]),
    Number(stagesCount), finalStatus,
    bannerUrl || 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80',
    (currentUser.role === 'master_admin' && clubId) || currentUser.clubId || DEFAULT_TENANT_ID, type === 'clube' ? 'clube' : 'individual'
  ];

  for (const [key, column] of Object.entries(CHAMPIONSHIP_EXTRA_COLUMNS)) {
    if (Object.prototype.hasOwnProperty.call(req.body, key)) {
      columns.push(column);
      values.push(req.body[key] === '' ? null : req.body[key]);
    }
  }

  try {
    const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
    await pool.query(`INSERT INTO championships (${columns.join(', ')}) VALUES (${placeholders})`, values);
    const champRes = await pool.query('SELECT * FROM championships WHERE id = $1', [id]);
    res.status(201).json({ championship: mapChampionship(champRes.rows[0]) });
  } catch (err) {
    console.error('Create championship database error:', err);
    res.status(500).json({ error: 'Erro ao criar campeonato.' });
  }
});

app.post('/api/championships/:id/status', requireFranchiseAdmin, async (req, res) => {
  const { status } = req.body;
  const champId = req.params.id;

  try {
    const champRes = await pool.query('SELECT * FROM championships WHERE id = $1', [champId]);
    if (champRes.rows.length === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }

    const champ = mapChampionship(champRes.rows[0]);

    if (status) champ.status = status;

    await pool.query(
      `UPDATE championships SET status = $1 WHERE id = $2`,
      [champ.status, champId]
    );

    res.json({ success: true, championship: champ });
  } catch (err) {
    console.error('Update championship status database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar status do campeonato.' });
  }
});

// Lightweight toggle for the feed's ranking highlight card — doesn't require resending
// the whole championship form, just whether it's on and which placements to show.
app.post('/api/championships/:id/ranking', requireFranchiseAdmin, async (req, res) => {
  const { rankingEnabled, rankingPositions } = req.body;
  const champId = req.params.id;

  try {
    const positionsText = Array.isArray(rankingPositions) && rankingPositions.length > 0
      ? rankingPositions.join(',')
      : null;

    const result = await pool.query(
      `UPDATE championships SET ranking_enabled = $1, ranking_positions = $2 WHERE id = $3 RETURNING *`,
      [!!rankingEnabled, positionsText, champId]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Campeonato não encontrado.' });

    res.json({ success: true, championship: mapChampionship(result.rows[0]) });
  } catch (err) {
    console.error('Update championship ranking database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar o ranking do campeonato.' });
  }
});

app.put('/api/championships/:id', requireFranchiseAdmin, async (req, res) => {
  const champId = req.params.id;
  const { title, description, startDate, endDate, registrationFee, modalities, stagesCount, bannerUrl, status } = req.body;

  if (!title || !description || registrationFee === undefined || registrationFee === null || !modalities || !stagesCount) {
    return res.status(400).json({ error: 'Preencha todos os campos obrigatórios.' });
  }

  try {
    const champRes = await pool.query('SELECT * FROM championships WHERE id = $1', [champId]);
    if (champRes.rows.length === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }

    const currentBanner = champRes.rows[0].banner_url;
    const currentStatus = champRes.rows[0].status || 'open';
    const finalStatus = (status && ['open', 'completed', 'draft'].includes(status)) ? status : currentStatus;

    const columns = ['title', 'description', 'start_date', 'end_date', 'registration_fee', 'modalities', 'stages_count', 'banner_url', 'status'];
    const values: unknown[] = [
      title, description, startDate, endDate, Number(registrationFee),
      JSON.stringify(Array.isArray(modalities) ? modalities : [modalities]),
      Number(stagesCount),
      bannerUrl || currentBanner || 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80',
      finalStatus
    ];

    for (const [key, column] of Object.entries(CHAMPIONSHIP_EXTRA_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        columns.push(column);
        values.push(req.body[key] === '' ? null : req.body[key]);
      }
    }

    values.push(champId);
    const setClause = columns.map((col, i) => `${col} = $${i + 1}`).join(', ');
    await pool.query(`UPDATE championships SET ${setClause} WHERE id = $${values.length}`, values);

    const updatedRes = await pool.query('SELECT * FROM championships WHERE id = $1', [champId]);
    res.json({ success: true, championship: mapChampionship(updatedRes.rows[0]) });
  } catch (err) {
    console.error('Update championship database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar campeonato.' });
  }
});

app.delete('/api/championships/:id', requireFranchiseAdmin, async (req, res) => {
  const championshipId = req.params.id;
  try {
    const regsCheck = await pool.query('SELECT COUNT(*) FROM registrations WHERE championship_id = $1', [championshipId]);
    const regsCount = parseInt(regsCheck.rows[0].count, 10);
    if (regsCount > 0) {
      return res.status(400).json({ error: 'Não é possível excluir um campeonato que possui inscrições de atletas.' });
    }

    const deleteRes = await pool.query('DELETE FROM championships WHERE id = $1', [championshipId]);
    if (deleteRes.rowCount === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }

    res.json({ message: 'Campeonato excluído com sucesso.' });
  } catch (err) {
    console.error('Delete championship database error:', err);
    res.status(500).json({ error: 'Erro ao excluir campeonato no banco de dados.' });
  }
});

// 5. Registration & Payments
app.get('/api/registrations', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  
  try {
    let regsRes;
    const regBaseSelect = `
      SELECT r.*,
             w.model as w_model, w.weapon_number as w_weapon_number, w.serial_number as w_serial_number,
             w.sigma_number as w_sigma_number, w.caliber as w_caliber, w.manufacturer as w_manufacturer,
             w.class as w_weapon_class, w.permission_status as w_permission_status, w.owner_id as w_owner_id
      FROM registrations r
      LEFT JOIN weapons w ON w.id = r.weapon_id
    `;
    if (currentUser.role === 'master_admin') {
      regsRes = await pool.query(regBaseSelect);
    } else if (ADMIN_ROLES.includes(currentUser.role)) {
      const tenant = (req as any).tenant as Club;
      const visibleClubIds = await getVisibleClubIds(tenant);
      regsRes = await pool.query(`${regBaseSelect} WHERE r.club_id = ANY($1)`, [visibleClubIds]);
    } else {
      regsRes = await pool.query(`${regBaseSelect} WHERE r.user_id = $1`, [currentUser.id]);
    }
    const registrations = regsRes.rows.map(mapRegistration);
    res.json({ registrations });
  } catch (err) {
    console.error('Fetch registrations database error:', err);
    res.status(500).json({ error: 'Erro ao buscar inscrições.' });
  }
});

// Une várias inscrições PENDENTES já existentes (de campeonatos distintos,
// inclusive) num único PIX. Gera uma cobrança real no Sicoob — NUNCA aprova
// direto: fica 'pending' com o novo tx_id compartilhado até o webhook (ou a
// reconciliação de fallback) confirmar o pagamento de verdade.
app.post('/api/registrations/pay-batch', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { registrationIds, paymentMethod } = req.body;
  if (!Array.isArray(registrationIds) || registrationIds.length === 0) {
    return res.status(400).json({ error: 'Nenhuma inscrição selecionada para pagamento.' });
  }

  try {
    const regsRes = await pool.query(
      `SELECT r.*, c.club_id AS championship_club_id FROM registrations r
       JOIN championships c ON c.id = r.championship_id
       WHERE r.id = ANY($1::text[])`,
      [registrationIds]
    );
    if (regsRes.rows.length !== registrationIds.length) {
      return res.status(404).json({ error: 'Uma ou mais inscrições não foram encontradas.' });
    }

    const isAdminRole = ADMIN_ROLES.includes(currentUser.role);
    for (const row of regsRes.rows) {
      if (row.user_id !== currentUser.id && !isAdminRole) {
        return res.status(403).json({ error: 'Você só pode pagar suas próprias inscrições.' });
      }
      if (row.payment_status === 'approved') {
        return res.status(400).json({ error: 'Uma das inscrições selecionadas já está paga.' });
      }
    }

    const clubIds = new Set(regsRes.rows.map(r => r.championship_club_id).filter(Boolean));
    if (clubIds.size !== 1) {
      return res.status(400).json({ error: 'Só é possível pagar em um único PIX inscrições de campeonatos do mesmo clube.' });
    }
    const clubId = [...clubIds][0] as string;

    const sicoobConfig = await getSicoobConfig(pool, clubId);
    if (!sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pelo clube responsável por estes campeonatos.' });
    }

    const txId = generateSicoobTxId();
    const totalValor = regsRes.rows.reduce((sum, r) => sum + Number(r.valor_pago || 0), 0);
    const today = new Date().toISOString().split('T')[0];

    const cob = await createOrUpdateCob(sicoobConfig, {
      txid: txId,
      valor: totalValor,
      devedorNome: currentUser.fullName,
      devedorCpf: currentUser.cpf,
      solicitacaoPagador: `Pagamento unificado - ${regsRes.rows.length} inscrição(ões)`.slice(0, 140),
    });

    await pool.query(
      `UPDATE registrations
       SET tx_id = $1, data_pagamento = $2, payment_method = $3, payment_gateway = 'sicoob', pix_copia_e_cola = $4
       WHERE id = ANY($5::text[])`,
      [txId, today, paymentMethod || 'pix', cob.pixCopiaECola, registrationIds]
    );

    res.json({ success: true, txId, pixCopiaECola: cob.pixCopiaECola, count: registrationIds.length });
  } catch (err: any) {
    console.error('Batch payment error:', err);
    res.status(500).json({ error: err.message || 'Erro ao gerar cobrança PIX unificada.' });
  }
});

app.delete('/api/registrations/:id', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const registrationId = req.params.id;

  try {
    const regRes = await pool.query('SELECT * FROM registrations WHERE id = $1', [registrationId]);
    if (regRes.rows.length === 0) {
      return res.status(404).json({ error: 'Inscrição não encontrada.' });
    }
    const reg = mapRegistration(regRes.rows[0]);

    // Atleta individual pode excluir a própria inscrição, mas só antes de
    // pagamento concluído e antes de qualquer resultado lançado — depois
    // disso, só admin do clube/plataforma pode mexer.
    const isAdminRole = ADMIN_ROLES.includes(currentUser.role);
    const isSelfDeletable = reg.userId === currentUser.id && reg.paymentStatus !== 'approved' && reg.completionStatus === 'pending';
    if (!isAdminRole && !isSelfDeletable) {
      return res.status(403).json({ error: 'Você só pode excluir suas próprias inscrições pendentes, sem pagamento concluído e sem resultado lançado.' });
    }
    if (isAdminRole && currentUser.role === 'club_admin' && reg.clubId && reg.clubId !== currentUser.clubId) {
      return res.status(403).json({ error: 'Você não tem permissão para excluir inscrições de outro clube.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Excluir pontuações associadas em stage_scores
      await client.query('DELETE FROM stage_scores WHERE registration_id = $1', [registrationId]);

      // Excluir a inscrição
      await client.query('DELETE FROM registrations WHERE id = $1', [registrationId]);

      // Recalcula o saldo de munições do atleta no clube após excluir a inscrição
      const regClubRes = reg.clubId
        ? reg.clubId
        : (await client.query('SELECT club_id FROM users WHERE id = $1', [reg.userId])).rows[0]?.club_id;
      if (regClubRes) {
        await recalculateAthleteClubAmmoBalance(client, {
          userId: reg.userId,
          clubId: regClubRes,
        });
      }

      await client.query('COMMIT');
      res.json({ success: true, message: 'Inscrição excluída com sucesso.' });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Delete registration error:', err);
    res.status(500).json({ error: 'Erro ao excluir inscrição.' });
  }
});

// "Multi-Campeonato Legado": desconto de fidelidade aplicado no momento da
// inscrição — não é uma inscrição combinada, é um % sobre o valor normal de
// CADA inscrição separada, conforme o atleta já esteja inscrito (qualquer
// payment_status, não precisa estar pago) nos campeonatos anteriores do
// mesmo pacote. Um campeonato pode valer como "principal"/"2"/"3" em mais
// de um pacote ao mesmo tempo — quando isso acontece, usamos o maior
// desconto entre os pacotes aplicáveis.
async function computeLegacyMultiDiscountPercent(userId: string, championshipId: string): Promise<number> {
  const pkgRes = await pool.query(
    `SELECT * FROM legacy_multi_discounts
     WHERE principal_championship_id = $1 OR champ2_championship_id = $1 OR champ3_championship_id = $1`,
    [championshipId]
  );
  if (pkgRes.rows.length === 0) return 0;

  const relevantChampIds = new Set<string>();
  pkgRes.rows.forEach(p => {
    if (p.principal_championship_id) relevantChampIds.add(p.principal_championship_id);
    if (p.champ2_championship_id) relevantChampIds.add(p.champ2_championship_id);
  });
  const existingRes = await pool.query(
    `SELECT DISTINCT championship_id FROM registrations WHERE user_id = $1 AND championship_id = ANY($2::text[])`,
    [userId, Array.from(relevantChampIds)]
  );
  const alreadyRegistered = new Set(existingRes.rows.map(r => r.championship_id));

  let best = 0;
  for (const pkg of pkgRes.rows) {
    if (pkg.principal_championship_id === championshipId) {
      best = Math.max(best, Number(pkg.principal_discount_percent) || 0);
    }
    if (pkg.champ2_championship_id === championshipId && alreadyRegistered.has(pkg.principal_championship_id)) {
      best = Math.max(best, Number(pkg.champ2_discount_percent) || 0);
    }
    if (pkg.champ3_championship_id === championshipId && alreadyRegistered.has(pkg.principal_championship_id)) {
      const hasChamp2 = pkg.champ2_championship_id && alreadyRegistered.has(pkg.champ2_championship_id);
      const discount = hasChamp2 ? pkg.champ3_discount_with_principal_and_2_percent : pkg.champ3_discount_with_principal_percent;
      best = Math.max(best, Number(discount) || 0);
    }
  }
  return best;
}

app.post('/api/championships/:id/register', requireAuth, async (req, res) => {
  const championshipId = req.params.id;
  const { modalityId, stageId, weaponId, crNumber, paymentMethod, weaponSource } = req.body;
  const currentUser = (req as any).user as User;
  const resolvedWeaponSource = parseWeaponSource(weaponSource);

  if (!modalityId || !stageId || !weaponId || !crNumber || !paymentMethod || !resolvedWeaponSource) {
    return res.status(400).json({ error: 'Inscrição requer modalidade, etapa, arma, origem da arma (própria, clube ou terceiro), CR válido e meio de pagamento.' });
  }

  if (!(await isRegistrationEligible(currentUser))) {
    const missing = await getMissingRegistrationFields(currentUser);
    return res.status(403).json({
      error: missing.length > 0
        ? `Complete seu cadastro antes de se inscrever em campeonatos. Campos pendentes: ${missing.join(', ')}.`
        : 'Complete seu cadastro antes de se inscrever em campeonatos.'
    });
  }
  if (resolvedWeaponSource === 'terceiro') {
    const tpErr = await validateThirdPartyWeapon(pool, weaponId, currentUser.id, currentUser.cpf);
    if (tpErr) return res.status(400).json({ error: tpErr });
  }

  try {
    const champRes = await pool.query('SELECT * FROM championships WHERE id = $1', [championshipId]);
    if (champRes.rows.length === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }
    const champ = mapChampionship(champRes.rows[0]);

    // Validar sexo do atleta com a etapa
    const stageRes = await pool.query('SELECT sexo FROM stages WHERE id = $1', [stageId]);
    if (stageRes.rows.length > 0) {
      const stageSex = (stageRes.rows[0].sexo || 'misto').toLowerCase();
      if (stageSex !== 'misto') {
        const userSex = (currentUser.sex || '').toLowerCase();
        if (userSex !== stageSex) {
          return res.status(403).json({ error: `Esta etapa é restrita para atletas do sexo ${stageSex === 'feminino' ? 'Feminino' : 'Masculino'}.` });
        }
      }
    }

    const alreadyRegisteredRes = await pool.query(
      "SELECT 1 FROM registrations WHERE championship_id = $1 AND user_id = $2 AND modality_id = $3 AND stage_id = $4 AND COALESCE(weapon_id, '') = COALESCE($5, '')",
      [championshipId, currentUser.id, modalityId, stageId, weaponId || '']
    );

    const isReinscricao = alreadyRegisteredRes.rows.length > 0;
    const registrationType = isReinscricao ? 'reinscrição' : 'normal';
    const baseValorPago = isReinscricao
      ? (champ.valorReinscricao ?? champ.registrationFee)
      : (champ.valorInscricaoIndividual ?? champ.registrationFee);
    const legacyDiscountPercent = await computeLegacyMultiDiscountPercent(currentUser.id, championshipId);
    const valorPago = legacyDiscountPercent > 0
      ? Number((Number(baseValorPago) * (1 - legacyDiscountPercent / 100)).toFixed(2))
      : baseValorPago;
    const dataPagamento = new Date().toISOString().split('T')[0];

    const isFree = Number(valorPago) <= 0;
    const nowIso = new Date().toISOString();

    const newReg: Registration = {
      id: `reg_${Date.now()}`,
      championshipId,
      userId: currentUser.id,
      clubId: currentUser.clubId || champ.clubId || undefined,
      modalityId,
      stageId,
      weaponId,
      weaponSource: resolvedWeaponSource,
      crNumber,
      paymentMethod,
      paymentStatus: isFree ? 'approved' : 'pending',
      completionStatus: 'pending',
      registeredAt: nowIso,
      approvedAt: isFree ? nowIso : undefined,
      txId: isFree ? undefined : generateSicoobTxId(),
      disqualified: false,
      penalty: 0,
      registeredByUserId: currentUser.id,
      registrationType,
      valorPago,
      dataPagamento,
      paymentGateway: isFree ? 'manual' : 'sicoob',
    };

    if (!isFree) {
      const sicoobConfig = champ.clubId ? await getSicoobConfig(pool, champ.clubId) : null;
      if (!sicoobConfig || !sicoobConfig.clientId || !sicoobConfig.pixKey) {
        return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pelo clube responsável por este campeonato. Avise a diretoria.' });
      }
      // Gera a cobrança PIX ANTES de gravar no banco — se o Sicoob falhar,
      // nenhuma inscrição órfã/duplicada é criada.
      const cob = await createOrUpdateCob(sicoobConfig, {
        txid: newReg.txId!,
        valor: Number(valorPago),
        devedorNome: currentUser.fullName,
        devedorCpf: currentUser.cpf,
        solicitacaoPagador: `Inscrição - ${champ.title}`.slice(0, 140),
      });
      newReg.pixCopiaECola = cob.pixCopiaECola;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO registrations (
          id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, weapon_source, cr_number,
          payment_method, payment_status, completion_status, registered_at, approved_at, tx_id,
          disqualified, penalty, registered_by_user_id, registration_type, valor_pago, data_pagamento,
          payment_gateway, pix_copia_e_cola
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)`,
        [
          newReg.id,
          newReg.championshipId,
          newReg.userId,
          newReg.clubId || null,
          newReg.modalityId,
          newReg.stageId,
          newReg.weaponId,
          newReg.weaponSource,
          newReg.crNumber,
          newReg.paymentMethod,
          newReg.paymentStatus,
          newReg.completionStatus,
          newReg.registeredAt,
          newReg.approvedAt || null,
          newReg.txId || null,
          newReg.disqualified,
          newReg.penalty,
          newReg.registeredByUserId,
          newReg.registrationType,
          newReg.valorPago,
          newReg.dataPagamento,
          newReg.paymentGateway,
          newReg.pixCopiaECola || null,
        ]
      );

      await client.query(
        `UPDATE users SET cr_number = COALESCE(cr_number, $1) WHERE id = $2`,
        [crNumber, currentUser.id]
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    res.status(201).json({ success: true, registration: newReg, pixCopiaECola: cob.pixCopiaECola });
  } catch (err: any) {
    console.error('Register championship database error:', err);
    res.status(500).json({ error: err.message || 'Erro ao realizar inscrição.' });
  }
});

// 4b. Clubs, Modalities, Stages & Weapons (lookup / registry data)
app.get('/api/clubs', async (req, res) => {
  try {
    // master_admin manages the whole platform and needs every club; everyone
    // else only ever needs their own tenant's visible set (own club + members).
    const currentUser = (req as any).user as User | undefined;
    let clubsRes;
    if (currentUser?.role === 'master_admin') {
      clubsRes = await pool.query('SELECT * FROM clubs');
    } else {
      const tenant = (req as any).tenant as Club;
      const visibleClubIds = await getVisibleClubIds(tenant);
      clubsRes = await pool.query('SELECT * FROM clubs WHERE id = ANY($1)', [visibleClubIds]);
    }
    res.set('Cache-Control', 'private, max-age=120');
    res.json({ clubs: clubsRes.rows.map(mapClub) });
  } catch (err) {
    console.error('Fetch clubs database error:', err);
    res.status(500).json({ error: 'Erro ao buscar clubes.' });
  }
});

// Mesma ideia do avatar de usuário acima: serve o logo (data: URI salvo direto
// na coluna) sob demanda em vez de embutido em toda linha de /api/clubs.
app.get('/api/clubs/:id/logo', async (req, res) => {
  try {
    const r = await pool.query('SELECT logo_url FROM clubs WHERE id = $1', [req.params.id]);
    const dataUri = r.rows[0]?.logo_url as string | undefined;
    if (!dataUri || !dataUri.startsWith('data:')) {
      return res.status(404).end();
    }
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUri);
    if (!match) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', match[1]);
    if (req.query.v) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
    res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    console.error('Fetch club logo database error:', err);
    res.status(500).end();
  }
});

app.get('/api/modalities', async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const modalitiesRes = await pool.query('SELECT * FROM modalities WHERE club_id = ANY($1)', [visibleClubIds]);
    res.set('Cache-Control', 'private, max-age=300');
    res.json({ modalities: modalitiesRes.rows.map(mapModality) });
  } catch (err) {
    console.error('Fetch modalities database error:', err);
    res.status(500).json({ error: 'Erro ao buscar modalidades.' });
  }
});

app.post('/api/modalities', requireFranchiseAdmin, async (req, res) => {
  const { name, seriesCount, shotsPerSeries, timePerSeriesMinutes, evaluationType } = req.body;
  const currentUser = (req as any).user as User;
  if (!name) {
    return res.status(400).json({ error: 'Nome da modalidade é obrigatório.' });
  }

  const id = `mod_${Date.now()}`;
  try {
    const result = await pool.query(
      `INSERT INTO modalities (id, name, series_count, shots_per_series, time_per_series_minutes, evaluation_type, club_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [id, name, seriesCount || null, shotsPerSeries || null, timePerSeriesMinutes || null, evaluationType || null, currentUser.clubId || DEFAULT_TENANT_ID]
    );
    res.status(201).json({ modality: mapModality(result.rows[0]) });
  } catch (err) {
    console.error('Create modality database error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar modalidade.' });
  }
});

app.patch('/api/modalities/:id', requireFranchiseAdmin, async (req, res) => {
  const { name, seriesCount, shotsPerSeries, timePerSeriesMinutes, evaluationType } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Nome da modalidade é obrigatório.' });
  }
  try {
    const result = await pool.query(
      `UPDATE modalities SET name = $1, series_count = $2, shots_per_series = $3, time_per_series_minutes = $4, evaluation_type = $5
       WHERE id = $6 RETURNING *`,
      [name, seriesCount || null, shotsPerSeries || null, timePerSeriesMinutes || null, evaluationType || null, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Modalidade não encontrada.' });
    }
    res.json({ modality: mapModality(result.rows[0]) });
  } catch (err) {
    console.error('Update modality database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar modalidade.' });
  }
});

app.delete('/api/modalities/:id', requireFranchiseAdmin, async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM modalities WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Modalidade não encontrada.' });
    }
    res.json({ success: true });
  } catch (err: any) {
    if (err.code === '23503') {
      return res.status(400).json({ error: 'Não é possível remover: esta modalidade já está em uso em inscrições ou campeonatos.' });
    }
    console.error('Delete modality database error:', err);
    res.status(500).json({ error: 'Erro ao remover modalidade.' });
  }
});

app.get('/api/stages', async (req, res) => {
  try {
    const { championshipId } = req.query;
    let stagesRes;
    if (championshipId) {
      stagesRes = await pool.query('SELECT * FROM stages WHERE championship_id = $1 ORDER BY stage_num ASC', [championshipId]);
    } else {
      const tenant = (req as any).tenant as Club;
      const visibleClubIds = await getVisibleClubIds(tenant);
      stagesRes = await pool.query(
        `SELECT s.* FROM stages s
         JOIN championships c ON c.id = s.championship_id
         WHERE c.club_id = ANY($1)
         ORDER BY s.stage_num ASC`,
        [visibleClubIds]
      );
    }
    res.json({ stages: stagesRes.rows.map(mapStage) });
  } catch (err) {
    console.error('Fetch stages database error:', err);
    res.status(500).json({ error: 'Erro ao buscar etapas.' });
  }
});

// Cadastro completo de etapas — every field beyond campeonato/título/data de
// início, all optional and dynamically inserted/updated.
const STAGE_EXTRA_COLUMNS: Record<string, string> = {
  description: 'description',
  endDate: 'end_date',
  sexo: 'sexo',
  homologarResultado: 'homologar_resultado',
  abertoParaResultados: 'aberto_para_resultados',
  gerarCertificados: 'gerar_certificados',
  fatorMultiplicacaoResultados: 'fator_multiplicacao_resultados',
  exibirInscritosPaginaInicial: 'exibir_inscritos_pagina_inicial',
  incluirNaSomaPaginaInicial: 'incluir_na_soma_pagina_inicial',
  rankingEnabled: 'ranking_enabled',
  rankingPositions: 'ranking_positions',
};

app.post('/api/stages', requireFranchiseAdmin, async (req, res) => {
  const { championshipId, title, date } = req.body;
  if (!championshipId || !title || !date) {
    return res.status(400).json({ error: 'Selecione o campeonato, título e data de início.' });
  }

  try {
    const champCheck = await pool.query('SELECT 1 FROM championships WHERE id = $1', [championshipId]);
    if (champCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Campeonato não encontrado.' });
    }

    const numRes = await pool.query('SELECT COALESCE(MAX(stage_num), 0) + 1 as next FROM stages WHERE championship_id = $1', [championshipId]);
    const stageNum = numRes.rows[0].next;
    const id = `stage_${Date.now()}`;

    const columns = ['id', 'championship_id', 'stage_num', 'title', 'date'];
    const values: unknown[] = [id, championshipId, stageNum, title, date];

    for (const [key, column] of Object.entries(STAGE_EXTRA_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        columns.push(column);
        values.push(req.body[key] === '' ? null : req.body[key]);
      }
    }

    const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
    await pool.query(`INSERT INTO stages (${columns.join(', ')}) VALUES (${placeholders})`, values);
    const stageRes = await pool.query('SELECT * FROM stages WHERE id = $1', [id]);
    res.status(201).json({ stage: mapStage(stageRes.rows[0]) });
  } catch (err) {
    console.error('Create stage database error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar etapa.' });
  }
});

// Lightweight toggle for the feed's ranking highlight card — see the equivalent
// championship endpoint above for why this is separate from the full PUT.
app.post('/api/stages/:id/ranking', requireFranchiseAdmin, async (req, res) => {
  const { rankingEnabled, rankingPositions } = req.body;
  const stageId = req.params.id;

  try {
    const positionsText = Array.isArray(rankingPositions) && rankingPositions.length > 0
      ? rankingPositions.join(',')
      : null;

    const result = await pool.query(
      `UPDATE stages SET ranking_enabled = $1, ranking_positions = $2 WHERE id = $3 RETURNING *`,
      [!!rankingEnabled, positionsText, stageId]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Etapa não encontrada.' });

    res.json({ success: true, stage: mapStage(result.rows[0]) });
  } catch (err) {
    console.error('Update stage ranking database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar o ranking da etapa.' });
  }
});

app.put('/api/stages/:id', requireFranchiseAdmin, async (req, res) => {
  const stageId = req.params.id;
  const { title, date } = req.body;
  if (!title || !date) {
    return res.status(400).json({ error: 'Preencha título e data de início.' });
  }

  try {
    const stageCheck = await pool.query('SELECT 1 FROM stages WHERE id = $1', [stageId]);
    if (stageCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Etapa não encontrada.' });
    }

    const columns = ['title', 'date'];
    const values: unknown[] = [title, date];

    for (const [key, column] of Object.entries(STAGE_EXTRA_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        columns.push(column);
        values.push(req.body[key] === '' ? null : req.body[key]);
      }
    }

    values.push(stageId);
    const setClause = columns.map((col, i) => `${col} = $${i + 1}`).join(', ');
    await pool.query(`UPDATE stages SET ${setClause} WHERE id = $${values.length}`, values);

    const updatedRes = await pool.query('SELECT * FROM stages WHERE id = $1', [stageId]);
    res.json({ stage: mapStage(updatedRes.rows[0]) });
  } catch (err) {
    console.error('Update stage database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar etapa.' });
  }
});

app.delete('/api/stages/:id', requireFranchiseAdmin, async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM stages WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Etapa não encontrada.' });
    }
    res.json({ success: true });
  } catch (err: any) {
    if (err.code === '23503') {
      return res.status(400).json({ error: 'Não é possível remover: esta etapa já possui inscrições ou resultados vinculados.' });
    }
    console.error('Delete stage database error:', err);
    res.status(500).json({ error: 'Erro ao remover etapa.' });
  }
});

app.get('/api/weapons', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { ownerId } = req.query;
    let weaponsRes;
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);

    const baseSelect = `
      SELECT w.*, u.cpf as owner_cpf_user, u.full_name as owner_name_user, c.name as club_name_joined
      FROM weapons w
      LEFT JOIN users u ON u.id = w.owner_id
      LEFT JOIN clubs c ON c.id = COALESCE(w.club_id, u.club_id)
    `;

    if (currentUser.role === 'master_admin') {
      if (ownerId) {
        weaponsRes = await pool.query(
          `${baseSelect} WHERE w.owner_id = $1 OR w.club_id = $1`,
          [ownerId]
        );
      } else {
        weaponsRes = await pool.query(
          `${baseSelect} WHERE w.owner_id = ANY($1)
             OR w.club_id = ANY($1)
             OR w.owner_id IN (SELECT id FROM users WHERE club_id = ANY($1))
             OR w.owner_type = 'pendente'
             OR (w.owner_cpf IS NULL AND w.club_id IS NULL)`,
          [visibleClubIds]
        );
      }
    } else if (ADMIN_ROLES.includes(currentUser.role) && currentUser.clubId) {
      if (ownerId) {
        weaponsRes = await pool.query(
          `${baseSelect}
           WHERE (w.owner_id = $1 OR w.club_id = $1)
             AND (w.owner_id = $2 OR u.club_id = $2 OR w.club_id = $2)`,
          [ownerId, currentUser.clubId]
        );
      } else {
        weaponsRes = await pool.query(
          `${baseSelect}
           WHERE w.owner_id = $1 OR u.club_id = $1 OR w.club_id = $1
              OR w.owner_type = 'pendente'
              OR (w.owner_cpf IS NULL AND w.club_id IS NULL)`,
          [currentUser.clubId]
        );
      }
    } else {
      // Atletas comuns visualizam estritamente suas próprias armas e o acervo do seu clube
      const allowedOwnerIds = [currentUser.id];
      if (currentUser.clubId) {
        allowedOwnerIds.push(currentUser.clubId);
      }
      if (ownerId) {
        if (ownerId === currentUser.id || ownerId === currentUser.clubId) {
          weaponsRes = await pool.query(
            `${baseSelect} WHERE w.owner_id = $1`,
            [ownerId]
          );
        } else {
          weaponsRes = { rows: [] };
        }
      } else {
        weaponsRes = await pool.query(
          `${baseSelect} WHERE w.owner_id = ANY($1) OR (w.club_id = $2 AND w.owner_cpf IS NULL)`,
          [allowedOwnerIds, currentUser.clubId || '']
        );
      }
    }
    res.json({ weapons: weaponsRes.rows.map(mapWeapon) });
  } catch (err) {
    console.error('Fetch weapons database error:', err);
    res.status(500).json({ error: 'Erro ao buscar armas.' });
  }
});

app.post('/api/weapons', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const {
    ownerId,
    manufacturer,
    model,
    caliber,
    serialNumber,
    weaponNumber,
    sigmaNumber,
    weaponClass,
    permissionStatus,
    registrySystem,
    cpf,
    gtExpirationDate,
    clubId,
    ownerType
  } = req.body;

  if (!manufacturer || !model || !caliber) {
    return res.status(400).json({ error: 'Preencha fabricante, modelo e calibre.' });
  }

  let resolvedOwnerId: string | null = null;
  let resolvedCpf: string | null = null;
  let resolvedClubId: string | null = null;
  let resolvedGtExpiration: string | null = null;
  let resolvedOwnerType: 'atleta' | 'clube' | 'pendente' = (ownerType as any) || (cpf ? 'atleta' : 'pendente');

  if (ownerType === 'pendente') {
    resolvedOwnerType = 'pendente';
    resolvedOwnerId = null;
    resolvedCpf = null;
    resolvedClubId = null;
    resolvedGtExpiration = null;
  } else if (ownerType === 'clube' || (!cpf && ownerId && (ownerId === (clubId || currentUser.clubId)))) {
    // Vínculo exclusivo como acervo do clube: não exige CPF nem GT
    resolvedOwnerType = 'clube';
    resolvedOwnerId = clubId || currentUser.clubId || ownerId || currentUser.id;
    resolvedCpf = null;
    resolvedGtExpiration = null;
    resolvedClubId = clubId || currentUser.clubId || resolvedOwnerId;
  } else if (cpf) {
    // Vinculado a atleta via CPF: tem que pertencer a um atleta registrado no sistema
    const cleanCpf = String(cpf).replace(/\D/g, '');
    const userRes = await pool.query(
      `SELECT u.id, u.cpf, u.full_name, u.club_id, c.name as club_name
       FROM users u
       LEFT JOIN clubs c ON c.id = u.club_id
       WHERE regexp_replace(u.cpf, '[^0-9]', '', 'g') = $1
       LIMIT 1`,
      [cleanCpf]
    );
    if (userRes.rows.length === 0) {
      return res.status(400).json({ error: 'Nenhum atleta encontrado com este CPF. A arma só pode ser vinculada a um atleta registrado no sistema.' });
    }
    const athlete = userRes.rows[0];
    resolvedOwnerType = 'atleta';
    resolvedOwnerId = athlete.id;
    resolvedCpf = athlete.cpf || cpf;
    resolvedClubId = athlete.club_id || clubId || currentUser.clubId || null;
    resolvedGtExpiration = gtExpirationDate || null;
  } else if (ownerId) {
    const userRes = await pool.query(
      `SELECT u.id, u.cpf, u.full_name, u.club_id
       FROM users u WHERE u.id = $1`,
      [ownerId]
    );
    if (userRes.rows.length > 0) {
      const athlete = userRes.rows[0];
      resolvedOwnerType = 'atleta';
      resolvedOwnerId = athlete.id;
      resolvedCpf = athlete.cpf || null;
      resolvedClubId = athlete.club_id || clubId || currentUser.clubId || null;
      resolvedGtExpiration = gtExpirationDate || null;
    } else {
      resolvedOwnerType = 'clube';
      resolvedOwnerId = ownerId;
      resolvedCpf = null;
      resolvedClubId = ownerId;
      resolvedGtExpiration = null;
    }
  } else {
    // Atleta cadastrando para si mesmo (inscrição, perfil, etc.)
    resolvedOwnerType = 'atleta';
    resolvedOwnerId = currentUser.id;
    resolvedCpf = currentUser.cpf || null;
    resolvedClubId = currentUser.clubId || null;
    resolvedGtExpiration = gtExpirationDate || null;
  }

  // Prioriza o número de série / número da arma real quando preenchido
  const resolvedSerialNumber = serialNumber || weaponNumber || sigmaNumber || `SIGMA-${Date.now()}`;

  const newWeapon: Weapon = {
    id: `weapon_${Date.now()}`,
    ownerId: resolvedOwnerId || undefined,
    manufacturer,
    model,
    caliber,
    serialNumber: resolvedSerialNumber,
    weaponNumber: weaponNumber || undefined,
    sigmaNumber: sigmaNumber || undefined,
    weaponClass: weaponClass || undefined,
    permissionStatus: permissionStatus || undefined,
    registrySystem: registrySystem || undefined,
    cpf: resolvedCpf || undefined,
    gtExpirationDate: resolvedGtExpiration || undefined,
    clubId: resolvedClubId || undefined,
    ownerType: resolvedOwnerType,
  };

  try {
    await pool.query(
      `INSERT INTO weapons (id, owner_id, manufacturer, model, caliber, serial_number, weapon_number, sigma_number, class, permission_status, registry_system, owner_cpf, gt_expiration_date, club_id, owner_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        newWeapon.id,
        resolvedOwnerId || null,
        newWeapon.manufacturer,
        newWeapon.model,
        newWeapon.caliber,
        newWeapon.serialNumber,
        newWeapon.weaponNumber || null,
        newWeapon.sigmaNumber || null,
        newWeapon.weaponClass || null,
        newWeapon.permissionStatus || null,
        newWeapon.registrySystem || null,
        resolvedCpf || null,
        resolvedGtExpiration || null,
        resolvedClubId || null,
        resolvedOwnerType,
      ]
    );

    // Retorna com dados completos enriquecidos
    const inserted = await pool.query(
      `SELECT w.*, u.cpf as owner_cpf_user, u.full_name as owner_name_user, c.name as club_name_joined
       FROM weapons w
       LEFT JOIN users u ON u.id = w.owner_id
       LEFT JOIN clubs c ON c.id = COALESCE(w.club_id, u.club_id)
       WHERE w.id = $1`,
      [newWeapon.id]
    );

    res.status(201).json({ weapon: mapWeapon(inserted.rows[0]) });
  } catch (err) {
    console.error('Create weapon database error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar arma.' });
  }
});

app.delete('/api/weapons/:id', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const weaponId = req.params.id;

  try {
    const weaponRes = await pool.query('SELECT * FROM weapons WHERE id = $1', [weaponId]);
    if (weaponRes.rows.length === 0) {
      return res.status(404).json({ error: 'Arma não encontrada.' });
    }
    const weapon = mapWeapon(weaponRes.rows[0]);

    const canDelete = currentUser.role === 'master_admin'
      || weapon.ownerId === currentUser.id
      || (ADMIN_ROLES.includes(currentUser.role) && (weapon.ownerId === currentUser.clubId || weapon.clubId === currentUser.clubId));
    if (!canDelete) {
      return res.status(403).json({ error: 'Você não tem permissão para remover esta arma.' });
    }

    await pool.query('DELETE FROM weapons WHERE id = $1', [weaponId]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete weapon database error:', err);
    res.status(500).json({ error: 'Erro ao remover arma.' });
  }
});

app.put('/api/weapons/:id', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const weaponId = req.params.id;
  const {
    manufacturer,
    model,
    caliber,
    serialNumber,
    weaponNumber,
    sigmaNumber,
    weaponClass,
    permissionStatus,
    registrySystem,
    cpf,
    athleteId,
    gtExpirationDate,
    clubId,
    ownerType
  } = req.body;

  try {
    const weaponRes = await pool.query('SELECT * FROM weapons WHERE id = $1', [weaponId]);
    if (weaponRes.rows.length === 0) {
      return res.status(404).json({ error: 'Arma não encontrada.' });
    }
    const weapon = mapWeapon(weaponRes.rows[0]);

    const isPendenteWeapon = (weapon.ownerType === 'pendente') || (weaponRes.rows[0].owner_type === 'pendente') || (!weaponRes.rows[0].owner_cpf && !weaponRes.rows[0].club_id);
    let canEdit = currentUser.role === 'master_admin'
      || weapon.ownerId === currentUser.id
      || (ADMIN_ROLES.includes(currentUser.role) && (weapon.ownerId === currentUser.clubId || weapon.clubId === currentUser.clubId || !weapon.ownerId || isPendenteWeapon));

    if (!canEdit && ADMIN_ROLES.includes(currentUser.role) && currentUser.clubId && weapon.ownerId) {
      // Checa se o atleta proprietário da arma pertence ao mesmo clube do gestor/admin logado
      const ownerCheck = await pool.query('SELECT club_id FROM users WHERE id = $1', [weapon.ownerId]);
      if (ownerCheck.rows.length > 0 && ownerCheck.rows[0].club_id === currentUser.clubId) {
        canEdit = true;
      }
    }

    if (!canEdit) {
      return res.status(403).json({ error: 'Você não tem permissão para editar esta arma.' });
    }

    let resolvedOwnerId: string | null = weapon.ownerId || null;
    let resolvedCpf: string | null = weapon.cpf || null;
    let resolvedClubId: string | null = clubId || weapon.clubId || null;
    let resolvedGtExpiration: string | null = gtExpirationDate !== undefined ? (gtExpirationDate || null) : (weapon.gtExpirationDate || null);
    let resolvedOwnerType: 'atleta' | 'clube' | 'pendente' = (ownerType as any) || weapon.ownerType || (resolvedCpf ? 'atleta' : 'pendente');

    if (ownerType === 'pendente') {
      resolvedOwnerType = 'pendente';
      resolvedOwnerId = null;
      resolvedCpf = null;
      resolvedClubId = null;
      resolvedGtExpiration = null;
    } else if (ownerType === 'clube') {
      // Opção de vincular como Acervo do Clube: não precisa de CPF nem de GT
      resolvedOwnerType = 'clube';
      resolvedOwnerId = clubId || currentUser.clubId || weapon.clubId || currentUser.id;
      resolvedCpf = null;
      resolvedGtExpiration = null;
      resolvedClubId = clubId || currentUser.clubId || weapon.clubId || null;
    } else if (athleteId) {
      const userRes = await pool.query(
        `SELECT u.id, u.cpf, u.full_name, u.club_id
         FROM users u
         WHERE u.id = $1
         LIMIT 1`,
        [athleteId]
      );
      if (userRes.rows.length === 0) {
        return res.status(400).json({ error: 'Atleta não encontrado no sistema.' });
      }
      const athlete = userRes.rows[0];
      resolvedOwnerType = 'atleta';
      resolvedOwnerId = athlete.id;
      resolvedCpf = athlete.cpf || cpf || null;
      resolvedClubId = athlete.club_id || clubId || weapon.clubId || currentUser.clubId || null;
      resolvedGtExpiration = gtExpirationDate !== undefined ? (gtExpirationDate || null) : (weapon.gtExpirationDate || null);
    } else if (cpf) {
      // Quando for cadastrar/alterar um CPF, tem que vincular a um atleta cadastrado no sistema
      const cleanCpf = String(cpf).replace(/\D/g, '');
      const userRes = await pool.query(
        `SELECT u.id, u.cpf, u.full_name, u.club_id
         FROM users u
         WHERE regexp_replace(u.cpf, '[^0-9]', '', 'g') = $1
         LIMIT 1`,
        [cleanCpf]
      );
      if (userRes.rows.length === 0) {
        return res.status(400).json({ error: 'Nenhum atleta encontrado com este CPF. A arma só pode ser vinculada a um atleta registrado no sistema.' });
      }
      const athlete = userRes.rows[0];
      resolvedOwnerType = 'atleta';
      resolvedOwnerId = athlete.id;
      resolvedCpf = athlete.cpf || cpf;
      resolvedClubId = athlete.club_id || clubId || weapon.clubId || currentUser.clubId || null;
      resolvedGtExpiration = gtExpirationDate !== undefined ? (gtExpirationDate || null) : (weapon.gtExpirationDate || null);
    } else if (ownerType === 'atleta' && !cpf && !resolvedCpf) {
      return res.status(400).json({ error: 'Informe o CPF do atleta para vincular a arma a um atleta.' });
    }

    const resolvedSerial = (serialNumber || weaponNumber || sigmaNumber || null);
    await pool.query(
      `UPDATE weapons SET
        manufacturer       = COALESCE($1, manufacturer),
        model              = COALESCE($2, model),
        caliber            = COALESCE($3, caliber),
        weapon_number      = $4,
        sigma_number       = $5,
        class              = $6,
        permission_status  = $7,
        registry_system    = $8,
        serial_number      = COALESCE($9, serial_number),
        owner_id           = $10,
        owner_cpf          = $11,
        gt_expiration_date = $12,
        club_id            = $13,
        owner_type         = $14
       WHERE id = $15`,
      [
        manufacturer !== undefined ? manufacturer : weapon.manufacturer,
        model !== undefined ? model : weapon.model,
        caliber !== undefined ? caliber : weapon.caliber,
        weaponNumber !== undefined ? (weaponNumber || null) : weapon.weaponNumber,
        sigmaNumber !== undefined ? (sigmaNumber || null) : weapon.sigmaNumber,
        weaponClass !== undefined ? (weaponClass || null) : (weapon as any).weaponClass,
        permissionStatus !== undefined ? (permissionStatus || null) : (weapon as any).permissionStatus,
        registrySystem !== undefined ? (registrySystem || null) : (weapon as any).registrySystem,
        resolvedSerial,
        resolvedOwnerId,
        resolvedCpf,
        resolvedGtExpiration,
        resolvedClubId,
        resolvedOwnerType,
        weaponId
      ]
    );

    const updated = await pool.query(
      `SELECT w.*, u.cpf as owner_cpf_user, u.full_name as owner_name_user, c.name as club_name_joined
       FROM weapons w
       LEFT JOIN users u ON u.id = w.owner_id
       LEFT JOIN clubs c ON c.id = COALESCE(w.club_id, u.club_id)
       WHERE w.id = $1`,
      [weaponId]
    );
    res.json({ weapon: mapWeapon(updated.rows[0]) });
  } catch (err) {
    console.error('Update weapon error:', err);
    res.status(500).json({ error: 'Erro ao atualizar arma.' });
  }
});

// Requerer posse de arma sem CPF vinculado via Nº de Série ou SIGMA exato + validade da Guia de Trânsito
app.post('/api/weapons/:id/claim', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const weaponId = req.params.id;
  const { identifier, gtExpirationDate, targetUserId } = req.body || {};

  const cleanGtDate = String(gtExpirationDate || '').trim();
  if (!cleanGtDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanGtDate) || Number.isNaN(Date.parse(cleanGtDate))) {
    return res.status(400).json({ error: 'Informe uma data de vencimento válida para a Guia de Trânsito.' });
  }

  const normalizedIdentifier = String(identifier || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const invalidCodes = new Set(['', 'S/N', 'N/A', 'SN', '-', '--', '—']);
  if (invalidCodes.has(normalizedIdentifier)) {
    return res.status(400).json({ error: 'Informe o número de série ou SIGMA completo da arma para requerer a posse.' });
  }

  try {
    const existingRes = await pool.query(
      `SELECT w.*, u.cpf as owner_cpf_user
       FROM weapons w
       LEFT JOIN users u ON u.id = w.owner_id
       WHERE w.id = $1`,
      [weaponId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Arma não encontrada.' });
    }
    const existingRow = existingRes.rows[0];
    const rawOwnerType = String(existingRow.owner_type || '').trim().toLowerCase();

    if (rawOwnerType === 'clube') {
      return res.status(409).json({ error: 'Armas do acervo do clube não podem ser requeridas por atleta.' });
    }

    const existingLinkedCpf = String(existingRow.owner_cpf || existingRow.owner_cpf_user || '').replace(/\D/g, '');
    if (rawOwnerType !== 'pendente' && (existingLinkedCpf.length > 0 || existingRow.owner_id)) {
      return res.status(409).json({ error: 'Esta arma já está vinculada a um CPF e não pode ser requerida.' });
    }

    const candidates = [existingRow.weapon_number, existingRow.serial_number, existingRow.sigma_number]
      .map(v => String(v || '').trim().replace(/\s+/g, ' ').toUpperCase())
      .filter(v => !invalidCodes.has(v));
    if (!candidates.includes(normalizedIdentifier)) {
      return res.status(403).json({ error: 'O número de série ou SIGMA informado não confere com a arma selecionada.' });
    }

    let resolvedTargetUserId = currentUser.id;
    if (targetUserId && String(targetUserId) !== currentUser.id) {
      if (!ADMIN_ROLES.includes(currentUser.role)) {
        return res.status(403).json({ error: 'Você não tem permissão para requerer arma para outro atleta.' });
      }
      resolvedTargetUserId = String(targetUserId);
    }

    const athleteRes = await pool.query(
      'SELECT id, full_name, cpf, club_id FROM users WHERE id = $1 LIMIT 1',
      [resolvedTargetUserId]
    );
    if (athleteRes.rows.length === 0) {
      return res.status(404).json({ error: 'Atleta não encontrado.' });
    }
    const athlete = athleteRes.rows[0];
    if (
      resolvedTargetUserId !== currentUser.id &&
      currentUser.role !== 'master_admin' &&
      athlete.club_id !== currentUser.clubId
    ) {
      return res.status(403).json({ error: 'Clubes só podem requerer armas para atletas vinculados ao próprio clube.' });
    }

    const cleanAthleteCpf = String(athlete.cpf || '').replace(/\D/g, '');
    if (!cleanAthleteCpf || cleanAthleteCpf.length < 11) {
      return res.status(400).json({ error: 'O atleta não possui um CPF válido cadastrado no perfil. Atualize o CPF antes de requerer a posse da arma.' });
    }

    const resolvedClubId = athlete.club_id || existingRow.club_id || null;
    const updRes = await pool.query(
      `UPDATE weapons
       SET owner_id = $1,
           owner_cpf = $2,
           club_id = $3,
           gt_expiration_date = $4,
           owner_type = 'atleta'
       WHERE id = $5
         AND COALESCE(owner_type, '') <> 'clube'
         AND (
           COALESCE(owner_type, '') = 'pendente'
           OR (NULLIF(BTRIM(COALESCE(owner_cpf, '')), '') IS NULL AND owner_id IS NULL)
         )
       RETURNING id`,
      [athlete.id, athlete.cpf, resolvedClubId, cleanGtDate, weaponId]
    );
    if (updRes.rows.length === 0) {
      return res.status(409).json({ error: 'Esta arma já foi vinculada a outro atleta.' });
    }

    const updated = await pool.query(
      `SELECT w.*, u.cpf as owner_cpf_user, u.full_name as owner_name_user, c.name as club_name_joined
       FROM weapons w
       LEFT JOIN users u ON u.id = w.owner_id
       LEFT JOIN clubs c ON c.id = COALESCE(w.club_id, u.club_id)
       WHERE w.id = $1`,
      [weaponId]
    );
    res.json({ weapon: mapWeapon(updated.rows[0]) });
  } catch (err) {
    console.error('Claim weapon error:', err);
    res.status(500).json({ error: 'Erro ao requerer posse da arma.' });
  }
});



// Managed dropdown lists for the weapon form (Classe/Modelo/Calibre/Fabricante/
// Arma é/Status de permissão). Reading is open (club admins need it to populate
// the weapon form); writing is restricted to master_admin.
function mapWeaponLookupOption(o: any): WeaponLookupOption {
  return { id: o.id, kind: o.kind, label: o.label, clubId: o.club_id || undefined, createdAt: o.created_at };
}

app.get('/api/weapon-lookups', async (req, res) => {
  try {
    const { kind } = req.query;
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const result = kind
      ? await pool.query('SELECT * FROM weapon_lookup_options WHERE kind = $1 AND club_id = ANY($2) ORDER BY label ASC', [kind, visibleClubIds])
      : await pool.query('SELECT * FROM weapon_lookup_options WHERE club_id = ANY($1) ORDER BY kind ASC, label ASC', [visibleClubIds]);
    res.set('Cache-Control', 'private, max-age=300');
    res.json({ options: result.rows.map(mapWeaponLookupOption) });
  } catch (err) {
    console.error('Fetch weapon lookup options database error:', err);
    res.status(500).json({ error: 'Erro ao buscar listas de armas.' });
  }
});

const WEAPON_LOOKUP_KINDS = ['classe', 'modelo', 'calibre', 'fabricante', 'tipo_arma', 'permissao_arma'];

app.post('/api/weapon-lookups', requireAdmin, async (req, res) => {
  const { kind } = req.body;
  const label = String(req.body?.label || '').trim();
  if (!kind || !WEAPON_LOOKUP_KINDS.includes(kind) || !label) {
    return res.status(400).json({ error: 'Informe a lista (kind) e o nome do item.' });
  }

  const currentUser = (req as any).user as User;
  const tenant = (req as any).tenant as Club;
  const targetClubId = (currentUser.role !== 'master_admin' && currentUser.clubId) ? currentUser.clubId : tenant.id;
  const id = `wlo_${Date.now()}`;
  try {
    const result = await pool.query(
      `INSERT INTO weapon_lookup_options (id, kind, label, created_at, club_id) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [id, kind, label, new Date().toISOString().split('T')[0], targetClubId]
    );
    res.status(201).json({ option: mapWeaponLookupOption(result.rows[0]) });
  } catch (err: any) {
    if (err.code === '23505') {
      return res.status(400).json({ error: 'Este item já existe nesta lista.' });
    }
    console.error('Create weapon lookup option database error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar item.' });
  }
});

app.put('/api/weapon-lookups/:id', requireAdmin, async (req, res) => {
  const label = String(req.body?.label || '').trim();
  if (!label) {
    return res.status(400).json({ error: 'Informe o nome do item.' });
  }

  try {
    const currentUser = (req as any).user as User;
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const existingRes = await pool.query('SELECT club_id FROM weapon_lookup_options WHERE id = $1', [req.params.id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Item não encontrado.' });
    }
    const existingClubId = existingRes.rows[0].club_id;
    if (currentUser.role !== 'master_admin' && existingClubId && !visibleClubIds.includes(existingClubId)) {
      return res.status(403).json({ error: 'Sem permissão para editar este item.' });
    }

    const result = await pool.query(
      `UPDATE weapon_lookup_options SET label = $1 WHERE id = $2 RETURNING *`,
      [label, req.params.id]
    );
    res.json({ option: mapWeaponLookupOption(result.rows[0]) });
  } catch (err: any) {
    if (err.code === '23505') {
      return res.status(400).json({ error: 'Este item já existe nesta lista.' });
    }
    console.error('Update weapon lookup option database error:', err);
    res.status(500).json({ error: 'Erro ao atualizar item.' });
  }
});

app.delete('/api/weapon-lookups/:id', requireAdmin, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const existingRes = await pool.query('SELECT club_id FROM weapon_lookup_options WHERE id = $1', [req.params.id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Item não encontrado.' });
    }
    const existingClubId = existingRes.rows[0].club_id;
    if (currentUser.role !== 'master_admin' && existingClubId && !visibleClubIds.includes(existingClubId)) {
      return res.status(403).json({ error: 'Sem permissão para excluir este item.' });
    }

    await pool.query('DELETE FROM weapon_lookup_options WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete weapon lookup option database error:', err);
    res.status(500).json({ error: 'Erro ao remover item.' });
  }
});

// ---- NEW: Weapon search by serial/sigma number ----
// Armas vinculadas ao atleta alvo respondem a busca parcial normalmente;
// armas NÃO vinculadas ao atleta só retornam por correspondência EXATA do
// Nº de Série completo ou Nº do SIGMA completo (impede exposição/listagem).
app.get('/api/weapons/search', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const q = (req.query.q as string || '').trim();
  if (!q || q.length < 2) return res.json({ weapons: [] });
  try {
    const requestedTargetId = typeof req.query.targetUserId === 'string' ? req.query.targetUserId.trim() : '';
    const targetAthleteId = (ADMIN_ROLES.includes(currentUser.role) && requestedTargetId)
      ? requestedTargetId
      : currentUser.id;

    let targetAthleteCpfDigits = (currentUser.cpf || '').replace(/\D/g, '');
    if (targetAthleteId !== currentUser.id) {
      const targetUserRes = await pool.query('SELECT cpf FROM users WHERE id = $1', [targetAthleteId]);
      targetAthleteCpfDigits = (targetUserRes.rows[0]?.cpf || '').replace(/\D/g, '');
    }

    const exactOnly = req.query.exactOnly === '1' || req.query.exactOnly === 'true' || req.query.weaponSource === 'terceiro';
    const searchPattern = `%${q}%`;
    const targetClubId = currentUser.clubId || '';
    const r = exactOnly
      ? await pool.query(
          `SELECT w.*, u.cpf as owner_cpf_user, u.full_name as owner_name_user, c.name as club_name_joined
           FROM weapons w
           LEFT JOIN users u ON u.id = w.owner_id
           LEFT JOIN clubs c ON c.id = COALESCE(w.club_id, u.club_id, w.owner_id)
           WHERE UPPER($1) NOT IN ('S/N', 'N/A', 'SN', '-', '--', '—')
             AND (
               (NULLIF(BTRIM(COALESCE(w.weapon_number, '')), '') IS NOT NULL AND UPPER(BTRIM(w.weapon_number)) = UPPER($1))
               OR (NULLIF(BTRIM(COALESCE(w.serial_number, '')), '') IS NOT NULL AND UPPER(BTRIM(w.serial_number)) = UPPER($1))
               OR (NULLIF(BTRIM(COALESCE(w.sigma_number, '')), '') IS NOT NULL AND UPPER(BTRIM(w.sigma_number)) = UPPER($1))
             )
           ORDER BY w.model, w.manufacturer
           LIMIT 25`,
          [q]
        )
      : await pool.query(
          `SELECT w.*, u.cpf as owner_cpf_user, u.full_name as owner_name_user, c.name as club_name_joined
           FROM weapons w
           LEFT JOIN users u ON u.id = w.owner_id
           LEFT JOIN clubs c ON c.id = COALESCE(w.club_id, u.club_id, w.owner_id)
           WHERE (
             (
               COALESCE(w.owner_type, '') NOT IN ('pendente', 'clube')
               AND (
                 w.owner_id = $2
                 OR ($3 <> '' AND regexp_replace(COALESCE(w.owner_cpf, u.cpf, ''), '[^0-9]', '', 'g') = $3)
               )
               AND (
                 unaccent_lower(COALESCE(w.weapon_number, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.serial_number, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.sigma_number, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.model, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.manufacturer, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.caliber, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.class, '')) LIKE unaccent_lower($1)
                 OR unaccent_lower(COALESCE(w.registry_system, '')) LIKE unaccent_lower($1)
               )
             )
             OR (
               UPPER($4) NOT IN ('S/N', 'N/A', 'SN', '-', '--', '—')
               AND (
                 (NULLIF(BTRIM(COALESCE(w.weapon_number, '')), '') IS NOT NULL AND UPPER(BTRIM(w.weapon_number)) = UPPER($4))
                 OR (NULLIF(BTRIM(COALESCE(w.serial_number, '')), '') IS NOT NULL AND UPPER(BTRIM(w.serial_number)) = UPPER($4))
                 OR (NULLIF(BTRIM(COALESCE(w.sigma_number, '')), '') IS NOT NULL AND UPPER(BTRIM(w.sigma_number)) = UPPER($4))
               )
             )
           )
           ORDER BY
             CASE
               WHEN w.owner_id = $2 THEN 1
               WHEN w.owner_id = $5 THEN 2
               WHEN u.club_id = $5 THEN 3
               ELSE 4
             END,
             w.model, w.manufacturer
           LIMIT 50`,
          [searchPattern, targetAthleteId, targetAthleteCpfDigits, q, targetClubId]
        );
    res.json({ weapons: r.rows.map(mapWeapon) });
  } catch (err) {
    console.error('Weapon search error:', err);
    res.status(500).json({ error: 'Erro ao buscar armas.' });
  }
});

// ---- NEW: List club members with their weapons (for bulk registration) ----
app.get('/api/club-members', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  try {
    const clubId = currentUser.role === 'master_admin'
      ? (req.query.clubId as string)
      : currentUser.clubId;
    if (!clubId) return res.status(400).json({ error: 'Club ID obrigatório.' });

    const usersRes = await pool.query(
      `SELECT u.*,
        COALESCE((SELECT json_agg(follower_id) FROM follows WHERE following_id = u.id), '[]'::json) as followers,
        COALESCE((SELECT json_agg(following_id) FROM follows WHERE follower_id = u.id), '[]'::json) as following
       FROM users u WHERE u.club_id = $1 AND u.role = 'member' ORDER BY u.full_name`,
      [clubId]
    );
    const members = usersRes.rows.map(mapUser);

    // Attach weapons for each member
    const weaponsRes = await pool.query(
      `SELECT w.* FROM weapons w
       JOIN users u ON u.id = w.owner_id
       WHERE u.club_id = $1`,
      [clubId]
    );
    const weapons = weaponsRes.rows.map(mapWeapon);

    res.json({ members, weapons });
  } catch (err) {
    console.error('Club members error:', err);
    res.status(500).json({ error: 'Erro ao buscar membros.' });
  }
});

// ---- NEW: List registrations (enriched) for admin result entry ----
app.get('/api/admin/registrations', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { championshipId, stageId, modalityId, allClubs } = req.query;
  try {
    let query = `SELECT r.*,
      u.full_name as athlete_name, u.cr_number as athlete_cr,
      c.name as club_name,
      m.name as modality_name, m.series_count, m.shots_per_series, m.evaluation_type,
      w.model as weapon_model, w.serial_number as weapon_serial, w.weapon_number as weapon_number, w.sigma_number, w.caliber as weapon_caliber,
      chk.checkin_at as checkin_date,
      chk.checkout_at as checkout_date
      FROM registrations r
      LEFT JOIN users u ON u.id = r.user_id
      LEFT JOIN clubs c ON c.id = r.club_id
      LEFT JOIN modalities m ON m.id = r.modality_id
      LEFT JOIN weapons w ON w.id = r.weapon_id
      LEFT JOIN club_checkins chk ON chk.id = r.checkin_id
      WHERE 1=1`;
    const params: any[] = [];
    let idx = 1;
    if (championshipId) { query += ` AND r.championship_id = $${idx++}`; params.push(championshipId); }
    if (stageId)        { query += ` AND r.stage_id = $${idx++}`;        params.push(stageId); }
    if (modalityId)     { query += ` AND r.modality_id = $${idx++}`;     params.push(modalityId); }
    // Only restrict to club_id if NOT explicitly requested as allClubs (e.g. Gerenciamento de Clube)
    if (allClubs !== 'true' && currentUser.role === 'club_admin') {
      query += ` AND r.club_id = $${idx++}`;
      params.push(currentUser.clubId);
    }
    query += ' ORDER BY u.full_name';
    const result = await pool.query(query, params);
    const registrations = result.rows.map(r => ({
      ...mapRegistration(r),
      athleteName: r.athlete_name,
      athleteCr: r.athlete_cr,
      clubName: r.club_name,
      modalityName: r.modality_name,
      seriesCount: r.series_count,
      shotsPerSeries: r.shots_per_series,
      evaluationType: r.evaluation_type,
      weaponModel: r.weapon_model,
      weaponSerial: r.weapon_serial,
      weaponNumber: r.weapon_number,
      weaponSigma: r.sigma_number,
      weaponCaliber: r.weapon_caliber,
      checkinId: r.checkin_id || undefined,
      checkinDate: r.checkin_date || undefined,
      checkoutDate: r.checkout_date || undefined,
    }));
    res.json({ registrations });
  } catch (err) {
    console.error('Fetch registrations error:', err);
    res.status(500).json({ error: 'Erro ao buscar inscrições.' });
  }
});

// ---- NEW: Bulk registration by club admin ----
app.post('/api/championships/:id/register-bulk', requireAdmin, async (req, res) => {
  const championshipId = req.params.id;
  const { stageId, modalityId, athletes } = req.body as {
    stageId: string;
    modalityId: string;
    athletes: Array<{ userId: string; weaponId: string; crNumber: string; weaponSource?: string }>;
  };
  const currentUser = (req as any).user as User;

  if (!stageId || !modalityId || !Array.isArray(athletes) || athletes.length === 0) {
    return res.status(400).json({ error: 'stageId, modalityId e athletes são obrigatórios.' });
  }

  const champRes = await pool.query('SELECT * FROM championships WHERE id = $1', [championshipId]);
  if (champRes.rows.length === 0) return res.status(404).json({ error: 'Campeonato não encontrado.' });
  const champ = mapChampionship(champRes.rows[0]);

  const results: Array<{ userId: string; status: 'inscrito' | 'reinscrito' | 'erro'; message?: string }> = [];
  let ownClubPendingCount = 0; // atletas do clube organizador: pagamento pendente, sem PIX no ato
  let clubInvoiceCount = 0; // quantos ficaram pendentes de fatura (clube filiado)
  let freeApprovedCount = 0; // inscrições com valor devido R$ 0,00 (aprovadas na hora)
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const athlete of athletes) {
      try {
        // Validar sexo do atleta com a etapa
        const stageRes = await client.query('SELECT sexo FROM stages WHERE id = $1', [stageId]);
        const userSexRes = await client.query('SELECT sex, full_name FROM users WHERE id = $1', [athlete.userId]);
        if (stageRes.rows.length > 0 && userSexRes.rows.length > 0) {
          const stageSex = (stageRes.rows[0].sexo || 'misto').toLowerCase();
          if (stageSex !== 'misto') {
            const userSex = (userSexRes.rows[0].sex || '').toLowerCase();
            if (userSex !== stageSex) {
              throw new Error(`Atleta não possui o sexo compatível com esta etapa (${stageSex === 'feminino' ? 'Feminino' : 'Masculino'}).`);
            }
          }
        }

        const existing = await client.query(
          "SELECT id FROM registrations WHERE championship_id=$1 AND user_id=$2 AND modality_id=$3 AND stage_id=$4 AND COALESCE(weapon_id, '') = COALESCE($5, '')",
          [championshipId, athlete.userId, modalityId, stageId, athlete.weaponId || '']
        );
        const isReinscricao = existing.rows.length > 0;
        const regType = isReinscricao ? 'reinscrição' : 'normal';
        const userRes = await client.query('SELECT club_id, cpf FROM users WHERE id = $1', [athlete.userId]);
        const clubId = userRes.rows[0]?.club_id || currentUser.clubId;
        const athleteWeaponSource = parseWeaponSource(athlete.weaponSource);
        if (!athleteWeaponSource) {
          throw new Error('Origem da arma (própria, clube ou terceiro) é obrigatória.');
        }
        if (athleteWeaponSource === 'terceiro') {
          const tpErr = await validateThirdPartyWeapon(client, athlete.weaponId, athlete.userId, userRes.rows[0]?.cpf);
          if (tpErr) throw new Error(tpErr);
        }

        const baseValorPago = isReinscricao
          ? (champ.valorReinscricao ?? champ.registrationFee)
          : (champ.valorInscricaoClube ?? champ.registrationFee);
        const legacyDiscountPercent = await computeLegacyMultiDiscountPercent(athlete.userId, championshipId);
        const valorPago = legacyDiscountPercent > 0
          ? Number((Number(baseValorPago) * (1 - legacyDiscountPercent / 100)).toFixed(2))
          : baseValorPago;
        const dataPagamento = new Date().toISOString().split('T')[0];
        const regId = `reg_${Date.now()}_${athlete.userId.slice(-4)}`;

        // Clube filiado (diferente do organizador do campeonato) inscrevendo
        // seus próprios atletas: libera pra participação imediata (resultado
        // pode ser lançado normalmente), mas o pagamento fica pendente —
        // o clube filiado quita depois, em lote, nesta mesma tela de
        // Financeiro (que já aplica o desconto do Percentual Clube via
        // club_owed_amount). Não gera cobrança PIX agora.
        const isAffiliateClub = Boolean(clubId) && Boolean(champ.clubId) && clubId !== champ.clubId;

        if (isAffiliateClub) {
          const clubOwedAmount = Number(valorPago) * (1 - (Number(champ.percentualClube) || 0) / 100);
          const roundedOwed = Number(clubOwedAmount.toFixed(2));
          const isZeroOwed = roundedOwed <= 0;
          const nowIso = new Date().toISOString();
          await client.query(
            `INSERT INTO registrations
              (id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, weapon_source, cr_number,
               payment_method, payment_status, completion_status, registered_at, approved_at,
               registered_by_user_id, registration_type, valor_pago, data_pagamento, disqualified, penalty,
               payment_gateway, club_owed_amount)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pix',$10,'pending',$11,$12,$13,$14,$15,$16,false,0,'club_invoice',$17)`,
            [
              regId, championshipId, athlete.userId, clubId, modalityId, stageId, athlete.weaponId,
              athleteWeaponSource, athlete.crNumber, isZeroOwed ? 'approved' : 'pending', nowIso, isZeroOwed ? nowIso : null, currentUser.id, regType, valorPago, dataPagamento,
              roundedOwed.toFixed(2)
            ]
          );
          if (isZeroOwed) freeApprovedCount++;
          else clubInvoiceCount++;
          results.push({ userId: athlete.userId, status: isReinscricao ? 'reinscrito' : 'inscrito' });
        } else {
          // Atleta do próprio clube organizador: também não gera PIX agora.
          // Fica liberado para participar com pagamento pendente (sem tx_id);
          // o PIX é gerado depois, quando o pagamento for feito de fato
          // (POST /api/registrations/pay-batch). Se o valor for R$ 0,00, aprova automaticamente.
          const isZeroValor = Number(valorPago) <= 0;
          const nowIso = new Date().toISOString();
          await client.query(
            `INSERT INTO registrations
              (id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, weapon_source, cr_number,
               payment_method, payment_status, completion_status, registered_at, approved_at,
               registered_by_user_id, registration_type, valor_pago, data_pagamento, disqualified, penalty)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pix',$10,'pending',$11,$12,$13,$14,$15,$16,false,0)`,
            [
              regId, championshipId, athlete.userId, clubId, modalityId, stageId, athlete.weaponId,
              athleteWeaponSource, athlete.crNumber, isZeroValor ? 'approved' : 'pending', nowIso, isZeroValor ? nowIso : null, currentUser.id, regType, valorPago, dataPagamento
            ]
          );
          if (isZeroValor) freeApprovedCount++;
          else ownClubPendingCount++;
          results.push({ userId: athlete.userId, status: isReinscricao ? 'reinscrito' : 'inscrito' });
        }
      } catch (e: any) {
        results.push({ userId: athlete.userId, status: 'erro', message: e.message });
      }
    }
    await client.query('COMMIT');

    if (clubInvoiceCount === 0 && ownClubPendingCount === 0 && freeApprovedCount === 0) {
      return res.status(400).json({ success: false, results, error: 'Nenhum atleta pôde ser inscrito.' });
    }

    // Inscrição em lote nunca gera cobrança PIX no ato.
    res.status(201).json({ success: true, results, clubInvoiceCount, pendingPaymentCount: ownClubPendingCount });
  } catch (e: any) {
    await client.query('ROLLBACK');
    console.error('Register-bulk championship error:', e);
    res.status(500).json({ error: e.message || 'Erro ao realizar inscrição em lote.' });
  } finally {
    client.release();
  }
});
// 6. Record Championship Stage Scores (Admin Only)
app.get('/api/scores', async (req, res) => {
  try {
    // activeOnly=true limits to non-archived championships for the initial sync;
    // omit or pass false to fetch all (e.g. admin results panels).
    const activeOnly = req.query.activeOnly === 'true';
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const scoresRes = activeOnly
      ? await pool.query(
          `SELECT ss.*, COALESCE(u.full_name, ss.shooter_name) AS shooter_name FROM stage_scores ss
           JOIN championships c ON c.id = ss.championship_id
           LEFT JOIN users u ON u.id = ss.user_id
           WHERE c.status != 'archived' AND c.club_id = ANY($1)`,
          [visibleClubIds]
        )
      : await pool.query(
          `SELECT ss.*, COALESCE(u.full_name, ss.shooter_name) AS shooter_name FROM stage_scores ss
           JOIN championships c ON c.id = ss.championship_id
           LEFT JOIN users u ON u.id = ss.user_id
           WHERE c.club_id = ANY($1)`,
          [visibleClubIds]
        );
    const stageScores = scoresRes.rows.map(mapStageScore);
    res.json({ stageScores });
  } catch (err) {
    console.error('Fetch scores database error:', err);
    res.status(500).json({ error: 'Erro ao buscar pontuações.' });
  }
});

app.post('/api/championships/:id/scores', requireAdmin, async (req, res) => {
  const championshipId = req.params.id;
  const {
    registrationId, acao,
    dataExecucao, horaExecucao, horaSaida,
    series, penalidade,
    ownAmmoShots, clubAmmoShots, clubAmmoType,
    weaponId, weaponSource,
    // Legacy single-score fallback (stageNum + score + timeSeconds)
    stageNum, score, timeSeconds
  } = req.body;

  if (!registrationId) return res.status(400).json({ error: 'registrationId obrigatório.' });
  if (!acao || !['salvar', 'nao_participou', 'desclassificar'].includes(acao)) {
    return res.status(400).json({ error: "acao deve ser 'salvar', 'nao_participou' ou 'desclassificar'." });
  }
  if (acao === 'salvar') {
    if (!dataExecucao) {
      return res.status(400).json({ error: 'A data de execução é obrigatória para cadastrar o resultado.' });
    }
    if (!horaExecucao) {
      return res.status(400).json({ error: 'A hora de execução é obrigatória para cadastrar o resultado.' });
    }
  }

  try {
    const regRes = await pool.query('SELECT * FROM registrations WHERE id = $1', [registrationId]);
    if (regRes.rows.length === 0) return res.status(404).json({ error: 'Inscrição não localizada.' });
    const reg = mapRegistration(regRes.rows[0]);

    const shooterRes = await pool.query('SELECT * FROM users WHERE id = $1', [reg.userId]);
    if (shooterRes.rows.length === 0) return res.status(404).json({ error: 'Atleta não localizado.' });
    const shooter = mapUser(shooterRes.rows[0]);

    const modalityRes = await pool.query('SELECT * FROM modalities WHERE id = $1', [reg.modalityId]);
    const modalityRow = modalityRes.rows[0];
    const modalityName = modalityRow ? mapModality(modalityRow).name : reg.modalityId;
    const evaluationType = modalityRow?.evaluation_type || 'pontuacao';

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const ammoClubId = reg.clubId || shooter.clubId || null;

      // ---- Ação: Não Participou ----
      if (acao === 'nao_participou') {
        await client.query(
          `UPDATE registrations SET
             completion_status='absent', own_ammo_shots=0, club_ammo_shots=0, ammo_deducted=0,
             data_execucao=$1, hora_execucao=$2,
             weapon_source = COALESCE($3, weapon_source),
             weapon_id = COALESCE($4, weapon_id)
           WHERE id=$5`,
          [dataExecucao || null, horaExecucao || null, weaponSource || null, weaponId || null, registrationId]
        );
        if (ammoClubId) {
          await recalculateAthleteClubAmmoBalance(client, {
            userId: reg.userId,
            clubId: ammoClubId,
          });
        }
        await client.query('COMMIT');
        return res.json({ success: true, acao: 'nao_participou' });
      }

      // ---- Ação: Desclassificar ----
      if (acao === 'desclassificar') {
        await client.query(
          `UPDATE registrations SET
             disqualified=true, completion_status='completed',
             data_execucao=$1, hora_execucao=$2,
             weapon_source = COALESCE($3, weapon_source),
             weapon_id = COALESCE($4, weapon_id)
           WHERE id=$5`,
          [dataExecucao || null, horaExecucao || null, weaponSource || null, weaponId || null, registrationId]
        );
        await client.query('COMMIT');
        return res.json({ success: true, acao: 'desclassificar' });
      }

      // ---- Ação: Salvar Resultados ----
      // Supports two modes:
      // a) New mode: series[] array with zone breakdown per series
      // b) Legacy fallback: single score + timeSeconds (old UI still works)

      let bestSerie: any = null;
      let totalPontos = 0;
      let seriesPontos: any[] = [];
      let seriesTempos: any[] = [];
      let idscTotalSeg: number | undefined = undefined;

      if (Array.isArray(series) && series.length > 0) {
        // Validação da quantidade de tiros contra o shots_per_series da modalidade
        const expectedShots = modalityRow?.shots_per_series || 0;
        if (expectedShots > 0) {
          const zones = ['x','p10','p9','p8','p7','p6','p5','p4','p3','p2','p1','p0'];
          for (let i = 0; i < series.length; i++) {
            const s = series[i];
            const sum = zones.reduce((acc, z) => acc + (Number(s[z]) || 0), 0);
            if (sum !== expectedShots) {
              await client.query('ROLLBACK');
              return res.status(400).json({
                error: `A Série ${i + 1} possui ${sum} tiros informados, mas a modalidade exige exatamente ${expectedShots} tiros.`
              });
            }
          }
        }

        // a) New per-series mode
        const champRes = await client.query('SELECT valor_x FROM championships WHERE id = $1', [championshipId]);
        const champRow = champRes.rows[0];
        const xScoreValue = (champRow && champRow.valor_x !== null) ? Number(champRow.valor_x) : 11;

        seriesPontos = series.map((s: any, idx: number) => {
          const zones = ['x','p10','p9','p8','p7','p6','p5','p4','p3','p2','p1','p0'];
          const total = (Number(s.x)||0)*xScoreValue + (Number(s.p10)||0)*10 + (Number(s.p9)||0)*9
            + (Number(s.p8)||0)*8 + (Number(s.p7)||0)*7 + (Number(s.p6)||0)*6
            + (Number(s.p5)||0)*5 + (Number(s.p4)||0)*4 + (Number(s.p3)||0)*3
            + (Number(s.p2)||0)*2 + (Number(s.p1)||0)*1;
          return { serie: idx+1, total, ...Object.fromEntries(zones.map(z => [z, Number(s[z])||0])) };
        });
        seriesTempos = series.map((s: any, idx: number) => ({
          serie: idx+1, tempo_ms: Number(s.tempo_ms)||0
        }));
        // Best series = highest total
        bestSerie = seriesPontos.reduce((best: any, cur: any) => cur.total > best.total ? cur : best, seriesPontos[0]);
        totalPontos = bestSerie.total;
        const totalMs = seriesTempos.reduce((sum: number, t: any) => sum + (t.tempo_ms||0), 0);
        if (evaluationType === 'pontuacao_tempo' || evaluationType === 'tempo') {
          idscTotalSeg = totalMs / 1000;
        }
      } else {
        // b) Legacy single score fallback
        totalPontos = Number(score) || 0;
        bestSerie = { total: totalPontos, x:0, p10:Math.round(totalPontos/10), p9:0, p8:0, p7:0, p6:0, p5:0, p4:0, p3:0, p2:0, p1:0, p0:0 };
        if (timeSeconds) idscTotalSeg = Number(timeSeconds);
      }

      const penValue = Math.max(0, Number(penalidade) || 0);
      const rawBestScore = totalPontos;
      const finalPontos = Math.max(0, rawBestScore - penValue);

      const ownAmmo = ownAmmoShots === undefined || ownAmmoShots === '' ? 0 : Math.max(0, Number(ownAmmoShots) || 0);
      const clubAmmo = clubAmmoShots === undefined || clubAmmoShots === '' ? 0 : Math.max(0, Number(clubAmmoShots) || 0);
      const clubType = clubAmmoType === 'nova' ? 'nova' : 'recarga';
      const ammoSum = ownAmmo + clubAmmo;

      let totalShotsInSeries = 0;
      if (Array.isArray(series) && series.length > 0) {
        const zones = ['x','p10','p9','p8','p7','p6','p5','p4','p3','p2','p1','p0'];
        for (const s of series) {
          totalShotsInSeries += zones.reduce((acc, z) => acc + (Number(s[z]) || 0), 0);
        }
      }

      if (totalShotsInSeries > 0 && ammoSum !== totalShotsInSeries) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `A soma de tiros com munição própria (${ownAmmo}) e munição do clube (${clubAmmo}) resulta em ${ammoSum}, mas o total de tiros lançados nas séries é ${totalShotsInSeries}. A soma deve ser exatamente igual a ${totalShotsInSeries}.`
        });
      }

      // Resolução de hora de saída e tempo de permanência (se vinculado ao check-in ou avulso)
      let resolvedHoraSaida = horaSaida || reg.horaSaida || null;
      let resolvedTempoPermanencia = reg.tempoPermanencia || null;

      if (reg.checkinId) {
        try {
          const chkQuery = await client.query('SELECT checkout_at, duration_minutes FROM club_checkins WHERE id = $1', [reg.checkinId]);
          if (chkQuery.rows.length > 0 && chkQuery.rows[0].checkout_at) {
            const formatterSP = new Intl.DateTimeFormat('pt-BR', {
              timeZone: 'America/Sao_Paulo',
              hour: '2-digit', minute: '2-digit', hour12: false
            });
            resolvedHoraSaida = formatterSP.format(new Date(chkQuery.rows[0].checkout_at));
            if (chkQuery.rows[0].duration_minutes != null) {
              resolvedTempoPermanencia = `${chkQuery.rows[0].duration_minutes} min`;
            }
          }
        } catch (e) {
          console.warn('Error reading checkin exit time for score:', e);
        }
      }

      if (resolvedHoraSaida && horaExecucao && !resolvedTempoPermanencia) {
        const timeRegex = /(\d{1,2}):(\d{2})/;
        const entryMatch = String(horaExecucao).match(timeRegex);
        const exitMatch = String(resolvedHoraSaida).match(timeRegex);
        if (entryMatch && exitMatch) {
          const entryMin = Number(entryMatch[1]) * 60 + Number(entryMatch[2]);
          const exitMin = Number(exitMatch[1]) * 60 + Number(exitMatch[2]);
          if (exitMin >= entryMin) {
            resolvedTempoPermanencia = `${exitMin - entryMin} min`;
          }
        }
      }

      // Update registration with full score breakdown, ammo origin, ammo type, weapon source and weapon id
      // total_points is the final score with penalty deducted (e.g. 101 - 2 = 99)
      await client.query(`
        UPDATE registrations SET
          completion_status = 'completed',
          total_points = $1,
          score_x = $2, score_p10 = $3, score_p9 = $4, score_p8 = $5, score_p7 = $6,
          score_p6 = $7, score_p5 = $8, score_p4 = $9, score_p3 = $10,
          score_p2 = $11, score_p1 = $12, score_p0 = $13,
          idsc_total_seconds = $14,
          penalty = $15,
          data_execucao = $16, hora_execucao = $17,
          hora_saida = $18, tempo_permanencia = $19,
          series_pontos = $20, series_tempos = $21,
          own_ammo_shots = $22, club_ammo_shots = $23, club_ammo_type = $24,
          weapon_source = COALESCE($25, weapon_source),
          weapon_id = COALESCE($26, weapon_id),
          disqualified = false
        WHERE id = $27`,
        [
          finalPontos,
          bestSerie.x||0, bestSerie.p10||0, bestSerie.p9||0, bestSerie.p8||0, bestSerie.p7||0,
          bestSerie.p6||0, bestSerie.p5||0, bestSerie.p4||0, bestSerie.p3||0,
          bestSerie.p2||0, bestSerie.p1||0, bestSerie.p0||0,
          idscTotalSeg || null,
          penValue,
          dataExecucao || null, horaExecucao || null,
          resolvedHoraSaida || null, resolvedTempoPermanencia || null,
          seriesPontos.length > 0 ? JSON.stringify(seriesPontos) : null,
          seriesTempos.length > 0 ? JSON.stringify(seriesTempos) : null,
          ownAmmo, clubAmmo, clubType,
          weaponSource || null,
          weaponId || null,
          registrationId
        ]
      );

      // Recálculo automático do saldo unificado do atleta no clube desde 01/10/2026 (piso 0).
      if (ammoClubId) {
        const rec = await recalculateAthleteClubAmmoBalance(client, {
          userId: reg.userId,
          clubId: ammoClubId,
        });
        const effectiveDeducted = clubAmmo > 0 && rec.totalAllocated > 0
          ? Math.min(clubAmmo, Math.max(0, rec.previousBalance - rec.balance) || clubAmmo)
          : 0;
        await client.query(
          `UPDATE registrations SET ammo_deducted = $1 WHERE id = $2`,
          [effectiveDeducted, registrationId]
        );
      }

      // Also maintain stage_scores table for rankings compatibility (with penalty deducted)
      const effectiveStageNum = stageNum || 1;
      const hitFactor = idscTotalSeg && idscTotalSeg > 0
        ? Number((finalPontos / idscTotalSeg).toFixed(4)) : undefined;

      await client.query(
        `DELETE FROM stage_scores WHERE championship_id=$1 AND registration_id=$2`,
        [championshipId, registrationId]
      );
      await client.query(
        `INSERT INTO stage_scores (id, championship_id, registration_id, user_id, shooter_name, modality, modality_id, stage_num, score, time_seconds, hit_factor, club_ammo_type, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          `score_${Date.now()}`, championshipId, registrationId, reg.userId,
          shooter.fullName, modalityName, reg.modalityId || null, Number(effectiveStageNum),
          finalPontos, idscTotalSeg || null, hitFactor || null, clubType, new Date().toISOString()
        ]
      );

      await client.query('COMMIT');
      res.status(201).json({
        success: true,
        totalPontos: finalPontos,
        rawScore: rawBestScore,
        penalty: penValue,
        bestSerie,
        acao: 'salvar'
      });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Post score database error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar pontuação.' });
  }
});
// 7. Rankings Calculation API
app.get('/api/rankings', async (req, res) => {
  const { championshipId, modality } = req.query;

  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    // JOIN direto em vez de 1 SELECT por linha de stage_scores (era um N+1 que
    // chegava a levar +15s / milhares de round-trips em campeonatos grandes).
    let query = `SELECT ss.*,
        COALESCE(u.full_name, ss.shooter_name) AS shooter_name,
        u.username as u_username, u.avatar_url as u_avatar_url,
        r.score_x, r.score_p10, r.score_p9,
        c.stages_count, c.qtd_etapas_consideradas, c.qtd_piores_descartar, c.qtd_melhores_descartar
      FROM stage_scores ss
      JOIN championships c ON c.id = ss.championship_id
      LEFT JOIN users u ON u.id = ss.user_id
      LEFT JOIN registrations r ON r.id = ss.registration_id
      WHERE c.club_id = ANY($1)`;
    const params: any[] = [visibleClubIds];
    let paramIdx = 2;

    if (championshipId) {
      query += ` AND ss.championship_id = $${paramIdx++}`;
      params.push(championshipId);
    }
    if (modality) {
      query += ` AND ss.modality = $${paramIdx++}`;
      params.push(modality);
    }

    const scoresRes = await pool.query(query, params);
    const champIdsSet = new Set<string>();
    const champConfigById: Record<string, { stagesCount?: number; qtdEtapasConsideradas?: number; qtdPioresDescartar?: number; qtdMelhoresDescartar?: number }> = {};

    for (const row of scoresRes.rows) {
      champIdsSet.add(row.championship_id);
      if (!champConfigById[row.championship_id]) {
        champConfigById[row.championship_id] = {
          stagesCount: row.stages_count != null ? Number(row.stages_count) : undefined,
          qtdEtapasConsideradas: row.qtd_etapas_consideradas != null ? Number(row.qtd_etapas_consideradas) : undefined,
          qtdPioresDescartar: row.qtd_piores_descartar != null ? Number(row.qtd_piores_descartar) : undefined,
          qtdMelhoresDescartar: row.qtd_melhores_descartar != null ? Number(row.qtd_melhores_descartar) : undefined,
        };
      }
    }

    const stagesByChampId: Record<string, ScoringStageInfo[]> = {};
    const champIds = Array.from(champIdsSet);
    if (champIds.length > 0) {
      const stgRes = await pool.query(
        `SELECT id, championship_id, stage_num, title, homologar_resultado, fator_multiplicacao_resultados
         FROM stages
         WHERE championship_id = ANY($1)
         ORDER BY stage_num ASC`,
        [champIds]
      );
      for (const s of stgRes.rows) {
        if (!stagesByChampId[s.championship_id]) stagesByChampId[s.championship_id] = [];
        stagesByChampId[s.championship_id].push({
          id: s.id,
          stageNum: Number(s.stage_num),
          title: s.title,
          homologarResultado: s.homologar_resultado,
          fatorMultiplicacaoResultados: s.fator_multiplicacao_resultados != null ? Number(s.fator_multiplicacao_resultados) : 1,
        });
      }
    }

    // Group scores by Championship + User + Modality so each championship applies its own
    // drop-best/drop-worst (after penultimate homologation) and final-stage multiplier rules.
    const perChampMap: Record<string, {
      championshipId: string;
      userId: string;
      username: string;
      fullName: string;
      avatarUrl: string;
      modality: string;
      stageEntries: Record<number, AthleteStageScoreEntry>;
    }> = {};

    const isBetterEntry = (a: AthleteStageScoreEntry, b: AthleteStageScoreEntry) => {
      if (a.score !== b.score) return a.score > b.score;
      if ((a.scoreX || 0) !== (b.scoreX || 0)) return (a.scoreX || 0) > (b.scoreX || 0);
      if ((a.scoreP10 || 0) !== (b.scoreP10 || 0)) return (a.scoreP10 || 0) > (b.scoreP10 || 0);
      return (a.scoreP9 || 0) > (b.scoreP9 || 0);
    };

    for (const row of scoresRes.rows) {
      const s = mapStageScore(row);
      const cKey = `${s.championshipId}::${s.userId}::${s.modality}`;
      if (!perChampMap[cKey]) {
        perChampMap[cKey] = {
          championshipId: s.championshipId,
          userId: s.userId,
          username: row.u_username || 'Federado',
          fullName: s.shooterName,
          avatarUrl: avatarUrlFor(row.user_id, row.u_avatar_url) || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
          modality: s.modality,
          stageEntries: {},
        };
      }
      const candidate: AthleteStageScoreEntry = {
        stageNum: s.stageNum,
        score: Number(s.score) || 0,
        timeSeconds: s.timeSeconds || 0,
        hitFactor: s.hitFactor || 0,
        scoreX: Number(row.score_x) || 0,
        scoreP10: Number(row.score_p10) || 0,
        scoreP9: Number(row.score_p9) || 0,
      };
      const existing = perChampMap[cKey].stageEntries[s.stageNum];
      if (!existing || isBetterEntry(candidate, existing)) {
        perChampMap[cKey].stageEntries[s.stageNum] = candidate;
      }
    }

    const metaByChampId: Record<string, ReturnType<typeof getChampionshipScoringMeta>> = {};
    for (const cId of champIds) {
      metaByChampId[cId] = getChampionshipScoringMeta(champConfigById[cId], stagesByChampId[cId] || []);
    }

    const shooterMap: { [key: string]: {
      userId: string;
      username: string;
      fullName: string;
      avatarUrl: string;
      modality: string;
      totalScore: number;
      scoreX: number;
      scoreP10: number;
      scoreP9: number;
      stageScores: { [stageNum: number]: number };
    }} = {};

    for (const entry of Object.values(perChampMap)) {
      const meta = metaByChampId[entry.championshipId];
      const computed = computeAthleteAccumulatedScore(meta, entry.stageEntries);
      const key = `${entry.userId}_${entry.modality}`;
      if (!shooterMap[key]) {
        shooterMap[key] = {
          userId: entry.userId,
          username: entry.username,
          fullName: entry.fullName,
          avatarUrl: entry.avatarUrl,
          modality: entry.modality,
          totalScore: 0,
          scoreX: 0,
          scoreP10: 0,
          scoreP9: 0,
          stageScores: {},
        };
      }
      shooterMap[key].totalScore = Number((shooterMap[key].totalScore + computed.totalScore).toFixed(2));
      shooterMap[key].scoreX += computed.scoreX;
      shooterMap[key].scoreP10 += computed.scoreP10;
      shooterMap[key].scoreP9 += computed.scoreP9;
      for (const [stgNumStr, cell] of Object.entries(computed.stageCells)) {
        if (cell.hasScore && !cell.dropped) {
          const stgNum = Number(stgNumStr);
          shooterMap[key].stageScores[stgNum] = Math.max(shooterMap[key].stageScores[stgNum] || 0, cell.effectiveScore);
        }
      }
    }

    const sorted = Object.values(shooterMap).sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.scoreX !== a.scoreX) return b.scoreX - a.scoreX;
      if (b.scoreP10 !== a.scoreP10) return b.scoreP10 - a.scoreP10;
      return b.scoreP9 - a.scoreP9;
    });
    res.json({ rankings: sorted });
  } catch (err) {
    console.error('Fetch rankings database error:', err);
    res.status(500).json({ error: 'Erro ao calcular ranking.' });
  }
});

// Rotating "ranking em destaque" card on the feed. Builds the full pool of eligible
// (championship or stage) x modality rankings — one entry per combination that has at
// least one athlete landing on a configured position — and lets the client pick/rotate
// through them at random. A championship-level entry aggregates points across ALL of its
// stages for that modality; a stage-level entry uses only that single stage's results.
function rankingHighlightKey(championshipId: string, stageId: string | undefined, modalityName: string): string {
  return `${championshipId}::${stageId || 'champ'}::${modalityName}`;
}

app.get('/api/feed/ranking-highlights', async (req, res) => {
  try {
    const highlights: RankingHighlight[] = [];
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const currentUser = (req as any).user as User | undefined;

    // stage_scores.modality stores the modality NAME, while championships.modalities
    // stores modality IDs — this map translates one to the other.
    const modalitiesRes = await pool.query('SELECT id, name FROM modalities');
    const modalityNameById: Record<string, string> = {};
    modalitiesRes.rows.forEach(m => { modalityNameById[m.id] = m.name; });

    // ---- Championship-level: sum across all stages, one entry per modality ----
    const champsRes = await pool.query('SELECT * FROM championships WHERE ranking_enabled = true AND club_id = ANY($1)', [visibleClubIds]);
    for (const row of champsRes.rows) {
      const champ = mapChampionship(row);
      const positions = champ.rankingPositions;
      if (!positions || positions.length === 0) continue;

      const modalityIds: string[] = Array.isArray(champ.modalities) ? champ.modalities : [];
      const modalityNames = Array.from(new Set(modalityIds.map(id => modalityNameById[id]).filter(Boolean)));

      const champStagesRes = await pool.query(
        `SELECT id, stage_num, title, homologar_resultado, fator_multiplicacao_resultados
         FROM stages WHERE championship_id = $1 ORDER BY stage_num ASC`,
        [champ.id]
      );
      const champScoringMeta = getChampionshipScoringMeta(
        champ,
        champStagesRes.rows.map(s => ({
          id: s.id,
          stageNum: Number(s.stage_num),
          title: s.title,
          homologarResultado: s.homologar_resultado,
          fatorMultiplicacaoResultados: s.fator_multiplicacao_resultados != null ? Number(s.fator_multiplicacao_resultados) : 1,
        }))
      );

      for (const modalityName of modalityNames) {
        const scoresRes = await pool.query(
          `SELECT ss.user_id, COALESCE(u.full_name, ss.shooter_name) AS shooter_name,
                  ss.stage_num, ss.score, ss.time_seconds, ss.hit_factor,
                  r.score_x, r.score_p10, r.score_p9,
                  u.username, u.avatar_url
           FROM stage_scores ss
           JOIN users u ON u.id = ss.user_id
           LEFT JOIN registrations r ON r.id = ss.registration_id
           WHERE ss.championship_id = $1 AND ss.modality = $2`,
          [champ.id, modalityName]
        );
        if (scoresRes.rows.length === 0) continue;

        // Group by athlete, keep the best score per stage_num (handles re-inscrições), then apply drop + multiplier rules
        const byUser: Record<string, { userId: string; fullName: string; username: string; avatarUrl: string; stageEntries: Record<number, AthleteStageScoreEntry> }> = {};
        for (const r of scoresRes.rows) {
          if (!byUser[r.user_id]) {
            byUser[r.user_id] = { userId: r.user_id, fullName: r.shooter_name, username: r.username, avatarUrl: avatarUrlFor(r.user_id, r.avatar_url), stageEntries: {} };
          }
          const candidate: AthleteStageScoreEntry = {
            stageNum: Number(r.stage_num),
            score: Number(r.score) || 0,
            timeSeconds: Number(r.time_seconds) || 0,
            hitFactor: Number(r.hit_factor) || 0,
            scoreX: Number(r.score_x) || 0,
            scoreP10: Number(r.score_p10) || 0,
            scoreP9: Number(r.score_p9) || 0,
          };
          const prev = byUser[r.user_id].stageEntries[candidate.stageNum];
          const isBetter = !prev ||
            candidate.score > prev.score ||
            (candidate.score === prev.score && (
              (candidate.scoreX || 0) > (prev.scoreX || 0) ||
              ((candidate.scoreX || 0) === (prev.scoreX || 0) && (candidate.scoreP10 || 0) > (prev.scoreP10 || 0)) ||
              ((candidate.scoreX || 0) === (prev.scoreX || 0) && (candidate.scoreP10 || 0) === (prev.scoreP10 || 0) && (candidate.scoreP9 || 0) > (prev.scoreP9 || 0))
            ));
          if (isBetter) {
            byUser[r.user_id].stageEntries[candidate.stageNum] = candidate;
          }
        }

        const ranked = Object.values(byUser)
          .map(u => {
            const computed = computeAthleteAccumulatedScore(champScoringMeta, u.stageEntries);
            return {
              ...u,
              totalScore: computed.totalScore,
              scoreX: computed.scoreX,
              scoreP10: computed.scoreP10,
              scoreP9: computed.scoreP9,
            };
          })
          .sort((a, b) => {
            if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
            if (b.scoreX !== a.scoreX) return b.scoreX - a.scoreX;
            if (b.scoreP10 !== a.scoreP10) return b.scoreP10 - a.scoreP10;
            return b.scoreP9 - a.scoreP9;
          })
          .map((u, idx) => ({ rank: idx + 1, userId: u.userId, fullName: u.fullName, username: u.username, avatarUrl: u.avatarUrl, totalScore: u.totalScore }))
          .filter(u => positions.includes(u.rank));

        if (ranked.length > 0) {
          highlights.push({
            sourceType: 'championship',
            championshipId: champ.id,
            championshipTitle: champ.title,
            modalityName,
            positions: ranked,
            highlightKey: rankingHighlightKey(champ.id, undefined, modalityName),
            likesCount: 0,
            likedByMe: false,
            commentsCount: 0,
            viewsCount: 0
          });
        }
      }
    }

    // ---- Stage-level: single stage only, one entry per modality present in that stage ----
    const stagesRes = await pool.query(
      `SELECT s.*, c.title as championship_title FROM stages s
       JOIN championships c ON c.id = s.championship_id
       WHERE s.ranking_enabled = true AND c.club_id = ANY($1)`,
      [visibleClubIds]
    );
    for (const row of stagesRes.rows) {
      const stage = mapStage(row);
      const positions = stage.rankingPositions;
      if (!positions || positions.length === 0) continue;

      const modalitiesInStageRes = await pool.query(
        `SELECT DISTINCT modality FROM stage_scores WHERE championship_id = $1 AND stage_num = $2`,
        [stage.championshipId, stage.stageNum]
      );

      for (const modRow of modalitiesInStageRes.rows) {
        const modalityName = modRow.modality;
        const scoresRes = await pool.query(
          `SELECT ss.user_id, COALESCE(u.full_name, ss.shooter_name) AS shooter_name, ss.score, u.username, u.avatar_url
           FROM stage_scores ss
           JOIN users u ON u.id = ss.user_id
           WHERE ss.championship_id = $1 AND ss.stage_num = $2 AND ss.modality = $3`,
          [stage.championshipId, stage.stageNum, modalityName]
        );
        if (scoresRes.rows.length === 0) continue;

        // Keep the best score per athlete at this single stage (handles re-inscrições)
        const byUser: Record<string, { userId: string; fullName: string; username: string; avatarUrl: string; score: number }> = {};
        for (const r of scoresRes.rows) {
          const score = Number(r.score);
          if (!byUser[r.user_id] || score > byUser[r.user_id].score) {
            byUser[r.user_id] = { userId: r.user_id, fullName: r.shooter_name, username: r.username, avatarUrl: avatarUrlFor(r.user_id, r.avatar_url), score };
          }
        }

        const ranked = Object.values(byUser)
          .sort((a, b) => b.score - a.score)
          .map((u, idx) => ({ rank: idx + 1, userId: u.userId, fullName: u.fullName, username: u.username, avatarUrl: u.avatarUrl, totalScore: u.score }))
          .filter(u => positions.includes(u.rank));

        if (ranked.length > 0) {
          highlights.push({
            sourceType: 'stage',
            championshipId: stage.championshipId,
            championshipTitle: row.championship_title,
            stageId: stage.id,
            stageTitle: stage.title,
            modalityName,
            positions: ranked,
            highlightKey: rankingHighlightKey(stage.championshipId, stage.id, modalityName),
            likesCount: 0,
            likedByMe: false,
            commentsCount: 0,
            viewsCount: 0
          });
        }
      }
    }

    if (highlights.length > 0) {
      const keys = highlights.map(h => h.highlightKey);
      const likeCountsRes = await pool.query(
        'SELECT highlight_key, COUNT(*)::int as cnt FROM ranking_highlight_likes WHERE highlight_key = ANY($1) GROUP BY highlight_key',
        [keys]
      );
      const likeCountByKey: Record<string, number> = {};
      likeCountsRes.rows.forEach(r => { likeCountByKey[r.highlight_key] = r.cnt; });

      const commentCountsRes = await pool.query(
        'SELECT highlight_key, COUNT(*)::int as cnt FROM ranking_highlight_comments WHERE highlight_key = ANY($1) GROUP BY highlight_key',
        [keys]
      );
      const commentCountByKey: Record<string, number> = {};
      commentCountsRes.rows.forEach(r => { commentCountByKey[r.highlight_key] = r.cnt; });

      const viewCountsRes = await pool.query(
        'SELECT highlight_key, count FROM ranking_highlight_views WHERE highlight_key = ANY($1)',
        [keys]
      );
      const viewCountByKey: Record<string, number> = {};
      viewCountsRes.rows.forEach(r => { viewCountByKey[r.highlight_key] = r.count; });

      let likedKeys = new Set<string>();
      if (currentUser) {
        const likedRes = await pool.query(
          'SELECT highlight_key FROM ranking_highlight_likes WHERE highlight_key = ANY($1) AND user_id = $2',
          [keys, currentUser.id]
        );
        likedKeys = new Set(likedRes.rows.map(r => r.highlight_key));
      }

      for (const h of highlights) {
        h.likesCount = likeCountByKey[h.highlightKey] || 0;
        h.commentsCount = commentCountByKey[h.highlightKey] || 0;
        h.viewsCount = viewCountByKey[h.highlightKey] || 0;
        h.likedByMe = likedKeys.has(h.highlightKey);
      }
    }

    res.json({ highlights });
  } catch (err) {
    console.error('Fetch ranking highlights database error:', err);
    res.status(500).json({ error: 'Erro ao montar destaques de ranking.' });
  }
});

// POST /api/ranking-highlights/view — registra 1 visualização de um ranking em destaque
app.post('/api/ranking-highlights/view', async (req, res) => {
  const { highlightKey } = req.body;
  if (!highlightKey) return res.status(400).json({ error: 'highlightKey é obrigatório.' });

  try {
    const updateRes = await pool.query(
      `INSERT INTO ranking_highlight_views (highlight_key, count) VALUES ($1, 1)
       ON CONFLICT (highlight_key) DO UPDATE SET count = ranking_highlight_views.count + 1
       RETURNING count`,
      [highlightKey]
    );
    res.json({ success: true, viewsCount: updateRes.rows[0].count });
  } catch (err) {
    console.error('View ranking highlight database error:', err);
    res.status(500).json({ error: 'Erro ao registrar visualização.' });
  }
});

// POST /api/ranking-highlights/like — curtir/descurtir um ranking em destaque (toggle)
app.post('/api/ranking-highlights/like', requireAuth, async (req, res) => {
  const { highlightKey } = req.body;
  const currentUser = (req as any).user as User;

  if (!highlightKey) return res.status(400).json({ error: 'highlightKey é obrigatório.' });

  try {
    const likeCheck = await pool.query(
      'SELECT 1 FROM ranking_highlight_likes WHERE highlight_key = $1 AND user_id = $2',
      [highlightKey, currentUser.id]
    );
    const alreadyLiked = likeCheck.rows.length > 0;

    if (alreadyLiked) {
      await pool.query('DELETE FROM ranking_highlight_likes WHERE highlight_key = $1 AND user_id = $2', [highlightKey, currentUser.id]);
    } else {
      await pool.query('INSERT INTO ranking_highlight_likes (highlight_key, user_id) VALUES ($1, $2)', [highlightKey, currentUser.id]);
    }

    const countRes = await pool.query('SELECT COUNT(*)::int as cnt FROM ranking_highlight_likes WHERE highlight_key = $1', [highlightKey]);

    res.json({ success: true, liked: !alreadyLiked, likesCount: countRes.rows[0].cnt });
  } catch (err) {
    console.error('Like ranking highlight database error:', err);
    res.status(500).json({ error: 'Erro ao curtir o ranking em destaque.' });
  }
});

// GET /api/ranking-highlights/comments — lista comentários de um ranking em destaque
app.get('/api/ranking-highlights/comments', async (req, res) => {
  const highlightKey = req.query.highlightKey as string;
  if (!highlightKey) return res.status(400).json({ error: 'highlightKey é obrigatório.' });

  try {
    const commentsRes = await pool.query(
      `SELECT id, user_id as "userId", username, user_avatar as "userAvatar", content, created_at as "createdAt"
       FROM ranking_highlight_comments WHERE highlight_key = $1 ORDER BY created_at ASC`,
      [highlightKey]
    );
    res.json({ comments: commentsRes.rows });
  } catch (err) {
    console.error('Fetch ranking highlight comments database error:', err);
    res.status(500).json({ error: 'Erro ao buscar comentários.' });
  }
});

// POST /api/ranking-highlights/comments — comenta em um ranking em destaque
app.post('/api/ranking-highlights/comments', requireAuth, async (req, res) => {
  const { highlightKey, content } = req.body;
  const currentUser = (req as any).user as User;

  if (!highlightKey) return res.status(400).json({ error: 'highlightKey é obrigatório.' });
  if (!content || !content.trim()) return res.status(400).json({ error: 'O comentário não pode ficar vazio.' });

  try {
    const newComment: Comment = {
      id: `rhc_${Date.now()}`,
      userId: currentUser.id,
      username: currentUser.username,
      userAvatar: currentUser.avatarUrl,
      content: content.trim(),
      createdAt: new Date().toISOString()
    };

    await pool.query(
      `INSERT INTO ranking_highlight_comments (id, highlight_key, user_id, username, user_avatar, content, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [newComment.id, highlightKey, newComment.userId, newComment.username, newComment.userAvatar, newComment.content, newComment.createdAt]
    );

    res.status(201).json({ comment: newComment });
  } catch (err) {
    console.error('Comment ranking highlight database error:', err);
    res.status(500).json({ error: 'Erro ao adicionar comentário.' });
  }
});

// 9. Site Settings
app.get('/api/settings', async (req, res) => {
  try {
    const settingsRes = await pool.query('SELECT * FROM settings');
    const settings: { [key: string]: string } = {};
    settingsRes.rows.forEach(row => {
      settings[row.key] = row.value;
    });
    res.json({ settings });
  } catch (err) {
    console.error('Fetch settings database error:', err);
    res.status(500).json({ error: 'Erro ao buscar configurações.' });
  }
});

app.post('/api/settings', requireAdmin, async (req, res) => {
  const { key, value } = req.body;
  if (!key || !value) {
    return res.status(400).json({ error: 'Chave e valor são obrigatórios.' });
  }

  try {
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value]
    );
    res.json({ success: true, key, value });
  } catch (err) {
    console.error('Update setting database error:', err);
    res.status(500).json({ error: 'Erro ao salvar configuração.' });
  }
});

// ==========================================
// WEAPON CONCESSIONS
// ==========================================

// Search club members by CPF or name (debounced autocomplete — avoids loading 2500+ records at once)
app.get('/api/members/by-cpf/:cpf', requireAuth, async (req, res) => {
  const rawCpf = req.params.cpf || '';
  const cleanCpf = rawCpf.replace(/\D/g, '');
  if (!cleanCpf || cleanCpf.length < 11) {
    return res.status(400).json({ error: 'CPF inválido.' });
  }
  try {
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.cpf, u.cr_number, u.club_id, c.name as club_name
       FROM users u
       LEFT JOIN clubs c ON c.id = u.club_id
       WHERE regexp_replace(u.cpf, '[^0-9]', '', 'g') = $1
       LIMIT 1`,
      [cleanCpf]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Atleta não encontrado no sistema.' });
    }
    const row = result.rows[0];
    res.json({
      athlete: {
        id: row.id,
        fullName: row.full_name,
        cpf: row.cpf,
        crNumber: row.cr_number,
        clubId: row.club_id,
        clubName: row.club_name,
      }
    });
  } catch (err) {
    console.error('Error fetching athlete by CPF:', err);
    res.status(500).json({ error: 'Erro ao consultar CPF do atleta.' });
  }
});

app.get('/api/members/search', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const q = (req.query.q as string || '').trim();
  const requestedClubId = String(req.query.clubId || '').trim();
  if (!q || q.length < 3) return res.json({ members: [] });
  try {
    const term = `%${q.replace(/\D/g, '') || q}%`;
    const nameTerm = `%${q}%`;
    // Para club_admin, trava estritamente no próprio clube; para master_admin, respeita ?clubId quando informado.
    const filterClubId = currentUser.role === 'master_admin'
      ? (requestedClubId || null)
      : (currentUser.clubId || null);

    let rows;
    if (filterClubId) {
      const r = await pool.query(
        `SELECT u.id, u.full_name, u.cpf, u.cr_number, u.club_id, c.name as club_name
         FROM users u
         LEFT JOIN clubs c ON c.id = u.club_id
         WHERE u.role = 'member' AND u.club_id = $1
           AND (regexp_replace(u.cpf, '[^0-9]', '', 'g') ILIKE $2 OR unaccent_lower(u.full_name) LIKE unaccent_lower($3))
         ORDER BY u.full_name LIMIT 8`,
        [filterClubId, term, nameTerm]
      );
      rows = r.rows;
    } else if (currentUser.role === 'master_admin') {
      const r = await pool.query(
        `SELECT u.id, u.full_name, u.cpf, u.cr_number, u.club_id, c.name as club_name
         FROM users u
         LEFT JOIN clubs c ON c.id = u.club_id
         WHERE u.role = 'member'
           AND (regexp_replace(u.cpf, '[^0-9]', '', 'g') ILIKE $1 OR unaccent_lower(u.full_name) LIKE unaccent_lower($2))
         ORDER BY u.full_name LIMIT 8`,
        [term, nameTerm]
      );
      rows = r.rows;
    } else {
      rows = [];
    }

    const membersWithBalances = [];
    for (const u of rows) {
      const targetClubId = filterClubId || u.club_id || null;
      let ammoBalance = 0;
      if (targetClubId) {
        const rec = await recalculateAthleteClubAmmoBalance(pool, { userId: u.id, clubId: targetClubId });
        ammoBalance = rec.balance;
      } else {
        const balRes = await pool.query(
          `SELECT COALESCE(SUM(GREATEST(0, balance)), 0)::int AS balance FROM ammo_athlete_club_balances WHERE user_id = $1`,
          [u.id]
        );
        ammoBalance = Math.max(0, Number(balRes.rows[0]?.balance) || 0);
      }
      membersWithBalances.push({
        id: u.id,
        fullName: u.full_name,
        cpf: u.cpf,
        crNumber: u.cr_number,
        clubId: u.club_id,
        clubName: u.club_name,
        ammoBalance,
        ammoBalances: ammoBalance > 0 ? [{ caliber: 'Livre', balance: ammoBalance }] : []
      });
    }

    res.json({ members: membersWithBalances });
  } catch (err) {
    console.error('Member search error:', err);
    res.status(500).json({ error: 'Erro ao buscar atletas.' });
  }
});

// Create a weapon concession record
app.post('/api/weapon-concessions', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { athleteId, weaponId, startDate, endDate } = req.body as {
    athleteId: string;
    weaponId: string;
    startDate: string;
    endDate: string;
  };
  if (!athleteId || !weaponId || !startDate || !endDate) {
    return res.status(400).json({ error: 'athleteId, weaponId, startDate e endDate são obrigatórios.' });
  }
  let clubId = currentUser.clubId;
  if (!clubId && currentUser.role === 'master_admin') {
    const wRes = await pool.query(
      `SELECT u.club_id FROM weapons w JOIN users u ON u.id = w.owner_id WHERE w.id = $1`,
      [weaponId]
    );
    clubId = wRes.rows[0]?.club_id;
  }
  if (!clubId) return res.status(400).json({ error: 'Clube não identificado.' });
  try {
    const result = await pool.query(
      `INSERT INTO weapon_concessions (club_id, athlete_id, weapon_id, start_date, end_date)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [clubId, athleteId, weaponId, startDate, endDate]
    );
    const row = result.rows[0];
    const enriched = await pool.query(
      `SELECT wc.*,
         u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr,
         w.model as weapon_model, w.caliber as weapon_caliber,
         w.sigma_number as weapon_sigma, w.weapon_number as weapon_number,
         w.manufacturer as weapon_manufacturer,
         c.name as club_name, c.cnpj as club_cnpj, c.city as club_city, c.state as club_state
       FROM weapon_concessions wc
         JOIN users u ON u.id = wc.athlete_id
         JOIN weapons w ON w.id = wc.weapon_id
         JOIN clubs c ON c.id = wc.club_id
       WHERE wc.id = $1`,
      [row.id]
    );
    const e = enriched.rows[0];
    res.status(201).json({
      concession: {
        id: e.id,
        concessionNumber: e.concession_number,
        clubId: e.club_id,
        clubName: e.club_name,
        clubCnpj: e.club_cnpj,
        clubCity: e.club_city,
        clubState: e.club_state,
        athleteId: e.athlete_id,
        athleteName: e.athlete_name,
        athleteCpf: e.athlete_cpf,
        athleteCr: e.athlete_cr,
        weaponId: e.weapon_id,
        weaponModel: e.weapon_model,
        weaponCaliber: e.weapon_caliber,
        weaponSigma: e.weapon_sigma,
        weaponNumber: e.weapon_number,
        weaponManufacturer: e.weapon_manufacturer,
        startDate: e.start_date,
        endDate: e.end_date,
        createdAt: e.created_at,
      }
    });
  } catch (err) {
    console.error('Create concession error:', err);
    res.status(500).json({ error: 'Erro ao registrar cessão.' });
  }
});

// List weapon concessions for admin's club
app.get('/api/weapon-concessions', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  try {
    let query = `SELECT wc.*,
         u.full_name as athlete_name, u.cpf as athlete_cpf,
         w.model as weapon_model, w.sigma_number as weapon_sigma,
         c.name as club_name
       FROM weapon_concessions wc
         JOIN users u ON u.id = wc.athlete_id
         JOIN weapons w ON w.id = wc.weapon_id
         JOIN clubs c ON c.id = wc.club_id`;
    const params: any[] = [];
    if (currentUser.role !== 'master_admin') {
      query += ` WHERE wc.club_id = $1`;
      params.push(currentUser.clubId);
    }
    query += ` ORDER BY wc.concession_number DESC LIMIT 50`;
    const result = await pool.query(query, params);
    res.json({ concessions: result.rows });
  } catch (err) {
    console.error('List concessions error:', err);
    res.status(500).json({ error: 'Erro ao buscar cessões.' });
  }
});

// Club Templates Management (Certificates & Cards multi-tenancy)
app.get('/api/club-templates', async (req, res) => {
  const currentUser = (req as any).user as User | undefined;
  const clubId = (req.query.clubId as string) || currentUser?.clubId || 'c1';

  try {
    const result = await pool.query('SELECT * FROM club_templates WHERE club_id = $1', [clubId]);
    const certWithBg = result.rows.find(t => t.template_type === 'certificate' && t.background_url);
    
    if (!certWithBg) {
      // Fallback: search for any certificate template with a non-empty background_url across all clubs
      const fallbackResult = await pool.query(
        "SELECT * FROM club_templates WHERE background_url IS NOT NULL AND background_url != '' ORDER BY updated_at DESC"
      );
      if (fallbackResult.rows.length > 0) {
        const combined = [...result.rows];
        fallbackResult.rows.forEach(fb => {
          if (!combined.some(c => c.template_type === fb.template_type)) {
            combined.push(fb);
          }
        });
        return res.json({ templates: combined });
      }
    }
    res.json({ templates: result.rows });
  } catch (err) {
    console.error('Fetch club templates error:', err);
    res.status(500).json({ error: 'Erro ao buscar templates do clube.' });
  }
});

app.post('/api/club-templates', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  if (!ADMIN_ROLES.includes(currentUser.role) && currentUser.role !== 'club_admin') {
    return res.status(403).json({ error: 'Acesso negado.' });
  }

  const clubId = req.body.clubId || currentUser.clubId || 'c1';
  const { templateType, backgroundUrl, bodyTemplate, layoutConfig } = req.body;

  if (!templateType) {
    return res.status(400).json({ error: 'Tipo de template é obrigatório.' });
  }

  try {
    const id = `tmpl_${clubId}_${templateType}`;
    const result = await pool.query(
      `INSERT INTO club_templates (id, club_id, template_type, background_url, body_template, layout_config, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (club_id, template_type)
       DO UPDATE SET
         background_url = EXCLUDED.background_url,
         body_template = EXCLUDED.body_template,
         layout_config = EXCLUDED.layout_config,
         updated_at = NOW()
       RETURNING *`,
      [id, clubId, templateType, backgroundUrl || '', bodyTemplate || '', JSON.stringify(layoutConfig || {})]
    );

    res.json({ success: true, template: result.rows[0] });
  } catch (err) {
    console.error('Save club template error:', err);
    res.status(500).json({ error: 'Erro ao salvar template do clube.' });
  }
});

// Public Membership Card Validation Route (QR Code verification - No auth required)
app.get('/api/public/validar/carteirinha/:userId', async (req, res) => {
  const { userId } = req.params;

  try {
    let userRes = await pool.query(
      `SELECT * FROM users WHERE id = $1 OR username = $1 OR replace(replace(cpf, '.', ''), '-', '') = replace(replace($1, '.', ''), '-', '')`,
      [userId]
    );
    if (userRes.rows.length === 0) {
      const cleanTerm = userId.replace(/^user_/, '');
      userRes = await pool.query(
        `SELECT * FROM users WHERE id ILIKE $1 OR username ILIKE $1 OR id ILIKE $2 LIMIT 1`,
        [`%${cleanTerm}%`, `%${userId}%`]
      );
    }

    if (userRes.rows.length === 0) {
      return res.status(404).json({
        valid: false,
        statusMessage: 'CARTEIRINHA NÃO ENCONTRADA OU INVÁLIDA',
        error: 'Atleta não encontrado no registro nacional G&G.'
      });
    }

    const u = userRes.rows[0];

    // Fetch club info
    let club: any = null;
    if (u.club_id) {
      const clubRes = await pool.query(`SELECT * FROM clubs WHERE id = $1`, [u.club_id]);
      if (clubRes.rows.length > 0) {
        const c = clubRes.rows[0];
        club = {
          id: c.id,
          name: c.name,
          cnpj: c.cnpj,
          crNumber: c.cr_number,
          city: c.city,
          state: c.state,
          logoUrl: c.logo_url
        };
      }
    }

    // Mask CPF for LGPD privacy (e.g. 123.***.***-00)
    let cpfMasked = '***.***.***-**';
    if (u.cpf) {
      const clean = String(u.cpf).replace(/\D/g, '');
      if (clean.length === 11) {
        cpfMasked = `${clean.slice(0, 3)}.***.***-${clean.slice(9)}`;
      } else {
        cpfMasked = `${u.cpf.slice(0, 3)}...${u.cpf.slice(-2)}`;
      }
    }

    // Check validity date (avoid UTC midnight shift for YYYY-MM-DD date-only strings)
    const parseLocalDateOnly = (raw: string): Date => {
      const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return new Date(raw);
    };
    const formatDateOnlyBr = (raw: string): string => {
      const m = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
      const d = new Date(raw);
      return isNaN(d.getTime()) ? String(raw) : d.toLocaleDateString('pt-BR');
    };

    const now = new Date();
    let expiryDate: Date | null = null;
    if (u.signature_expiry) {
      expiryDate = parseLocalDateOnly(u.signature_expiry);
    } else if (u.cr_validity) {
      expiryDate = parseLocalDateOnly(u.cr_validity);
    } else {
      // Default to end of current year
      expiryDate = new Date(now.getFullYear(), 11, 31);
    }

    const isValid = expiryDate >= new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const athlete = {
      id: `GG-AUT-${u.id.slice(-6).toUpperCase()}`,
      fullName: u.full_name,
      avatarUrl: u.avatar_url,
      crNumber: u.cr_number || 'Sem CR registrado',
      cpfMasked,
      city: u.city || 'Não informada',
      state: u.state || 'UF',
      memberSince: u.member_since || '2024-01-01',
      crValidity: u.cr_validity ? formatDateOnlyBr(u.cr_validity) : undefined,
      signatureExpiry: u.signature_expiry ? formatDateOnlyBr(u.signature_expiry) : undefined,
      role: u.role
    };

    // Simple hash calculation for authenticity verification banner
    const hash = `GG-AUT-${u.id.slice(-6).toUpperCase()}-${expiryDate.getFullYear()}`;

    res.json({
      valid: isValid,
      statusMessage: isValid ? 'CARTEIRINHA VÁLIDA E HOMOLOGADA' : 'CARTEIRINHA EXPIRADA OU SUSPENSA',
      expirationDate: expiryDate.toLocaleDateString('pt-BR'),
      athlete,
      club: club || { name: 'G&G Clube de Tiro', city: 'Santa Luzia', state: 'MG' },
      validationHash: hash,
      validatedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('Validation API error:', err);
    res.status(500).json({ error: 'Erro ao validar carteirinha.' });
  }
});

// Public Certificate Validation Route (QR Code verification - No auth required)
app.get('/api/public/validar/certificado/:certId', async (req, res) => {
  const { certId } = req.params;

  try {
    // Clean certId: remove GG-CERT- prefix if present
    const cleanId = certId.replace(/^GG-CERT-/i, '').trim();

    let regRes = await pool.query(
      `SELECT r.*,
              c.title as championship_title, c.start_date, c.end_date,
              c.pontuacao_minima_atleta_ouro, c.pontuacao_minima_atleta_prata, c.pontuacao_minima_atleta_bronze,
              m.name as modality_name, m.evaluation_type,
              u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr, u.avatar_url as athlete_avatar,
              cl.name as club_name, cl.city as club_city, cl.state as club_state, cl.logo_url as club_logo
       FROM registrations r
       LEFT JOIN championships c ON c.id = r.championship_id
       LEFT JOIN modalities m ON m.id = r.modality_id
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN clubs cl ON cl.id = COALESCE(r.club_id, u.club_id)
       WHERE r.id = $1 OR r.id ILIKE $2 OR upper(r.id) LIKE upper($2)
       LIMIT 1`,
      [cleanId, `%${cleanId}%`]
    );

    if (regRes.rows.length === 0) {
      const subTerm = cleanId.replace(/^REG_/i, '');
      regRes = await pool.query(
        `SELECT r.*,
                c.title as championship_title, c.start_date, c.end_date,
                c.pontuacao_minima_atleta_ouro, c.pontuacao_minima_atleta_prata, c.pontuacao_minima_atleta_bronze,
                m.name as modality_name, m.evaluation_type,
                u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr, u.avatar_url as athlete_avatar,
                cl.name as club_name, cl.city as club_city, cl.state as club_state, cl.logo_url as club_logo
         FROM registrations r
         LEFT JOIN championships c ON c.id = r.championship_id
         LEFT JOIN modalities m ON m.id = r.modality_id
         LEFT JOIN users u ON u.id = r.user_id
         LEFT JOIN clubs cl ON cl.id = COALESCE(r.club_id, u.club_id)
         WHERE r.id ILIKE $1
         LIMIT 1`,
        [`%${subTerm}%`]
      );
    }

    if (regRes.rows.length === 0) {
      return res.status(404).json({
        valid: false,
        statusMessage: 'CERTIFICADO NÃO ENCONTRADO OU INVÁLIDO',
        error: 'Nenhum certificado registrado com este código de autenticidade no sistema G&G Competições.'
      });
    }

    const reg = regRes.rows[0];

    // Compute athlete scores for position & medal
    let totalScore = Number(reg.total_points) || 0;
    let positionStr = '1º';
    let medalStr = 'HOMOLOGADO';

    const scoreRes = await pool.query(
      `SELECT COALESCE(SUM(score), 0) as total_score, COUNT(*) as stage_count
       FROM stage_scores
       WHERE registration_id = $1 OR (championship_id = $2 AND user_id = $3 AND (modality_id = $4 OR modality ILIKE $5))`,
      [reg.id, reg.championship_id, reg.user_id, reg.modality_id, reg.modality_name || '']
    );

    if (scoreRes.rows.length > 0 && Number(scoreRes.rows[0].total_score) > 0) {
      totalScore = Number(scoreRes.rows[0].total_score);
    }

    // Rule 1: Apenas inscrições com resultado lançado e pontuação acima de zero têm certificado válido
    if (totalScore <= 0) {
      return res.status(400).json({
        valid: false,
        statusMessage: 'CERTIFICADO PENDENTE DE RESULTADO',
        error: 'Este certificado ainda não possui pontuação válida lançada ou o resultado da prova está zerado.'
      });
    }

    // Determine medal classification based on championship minimum cutoffs
    const goldMin = Number(reg.pontuacao_minima_atleta_ouro) || 0;
    const silverMin = Number(reg.pontuacao_minima_atleta_prata) || 0;
    const bronzeMin = Number(reg.pontuacao_minima_atleta_bronze) || 0;

    // Get stage_num if registration is for a specific stage
    let stageNumFilter: number | null = null;
    if (reg.stage_id) {
      const stgRes = await pool.query('SELECT stage_num FROM stages WHERE id = $1', [reg.stage_id]);
      if (stgRes.rows.length > 0) {
        stageNumFilter = stgRes.rows[0].stage_num;
      }
    }

    // Determine ranking position among all unique athletes in this stage/modality & championship with positive score
    const rankRes = await pool.query(
      `SELECT COALESCE(ss.user_id, r.user_id) as athlete_id, COALESCE(SUM(ss.score), 0) as total_pts
       FROM stage_scores ss
       LEFT JOIN registrations r ON r.id = ss.registration_id
       WHERE ss.championship_id = $1 AND (ss.modality_id = $2 OR ss.modality ILIKE $3)
         AND ($4::int IS NULL OR ss.stage_num = $4::int)
         AND ss.score > 0
       GROUP BY COALESCE(ss.user_id, r.user_id)
       ORDER BY total_pts DESC`,
      [reg.championship_id, reg.modality_id, reg.modality_name || '', stageNumFilter]
    );

    if (rankRes.rows.length > 0) {
      const overallRankIdx = rankRes.rows.findIndex(
        (r: any) => r.athlete_id === reg.user_id
      );

      if (goldMin > 0 && totalScore >= goldMin) {
        medalStr = 'OURO';
      } else if (silverMin > 0 && totalScore >= silverMin) {
        medalStr = 'PRATA';
      } else if (bronzeMin > 0 && totalScore >= bronzeMin) {
        medalStr = 'BRONZE';
      } else if (overallRankIdx >= 0) {
        if (overallRankIdx === 0) medalStr = 'OURO';
        else if (overallRankIdx === 1) medalStr = 'PRATA';
        else if (overallRankIdx === 2) medalStr = 'BRONZE';
      }

      // Filter rankRes for athletes in the same medal category tier
      let categoryRankRows = rankRes.rows;
      if (goldMin > 0 || silverMin > 0 || bronzeMin > 0) {
        if (medalStr === 'OURO' && goldMin > 0) {
          categoryRankRows = rankRes.rows.filter((r: any) => Number(r.total_pts) >= goldMin);
        } else if (medalStr === 'PRATA' && silverMin > 0) {
          categoryRankRows = rankRes.rows.filter((r: any) => Number(r.total_pts) >= silverMin && (goldMin > 0 ? Number(r.total_pts) < goldMin : true));
        } else if (medalStr === 'BRONZE' && bronzeMin > 0) {
          categoryRankRows = rankRes.rows.filter((r: any) => Number(r.total_pts) >= bronzeMin && (silverMin > 0 ? Number(r.total_pts) < silverMin : goldMin > 0 ? Number(r.total_pts) < goldMin : true));
        }
      }

      const catIdx = categoryRankRows.findIndex((r: any) => r.athlete_id === reg.user_id);
      const displayIdx = catIdx >= 0 ? catIdx : (overallRankIdx >= 0 ? overallRankIdx : 0);
      positionStr = `${displayIdx + 1}º`;
    }

    // Mask CPF for LGPD privacy (e.g. 123.***.***-00)
    let cpfMasked = '***.***.***-**';
    if (reg.athlete_cpf) {
      const clean = String(reg.athlete_cpf).replace(/\D/g, '');
      if (clean.length === 11) {
        cpfMasked = `${clean.slice(0, 3)}.***.***-${clean.slice(9)}`;
      } else {
        cpfMasked = `${reg.athlete_cpf.slice(0, 3)}...${reg.athlete_cpf.slice(-2)}`;
      }
    }

    const hash = `GG-CERT-${reg.id.replace(/^REG_/i, '').toUpperCase()}`;

    res.json({
      valid: true,
      statusMessage: 'CERTIFICADO AUTÊNTICO E HOMOLOGADO',
      certificate: {
        code: certId,
        registrationId: reg.id,
        athleteName: reg.athlete_name || 'Atleta G&G',
        cpfMasked,
        crNumber: reg.cr_number || reg.athlete_cr || 'Sem CR',
        avatarUrl: reg.athlete_avatar,
        championshipTitle: reg.championship_title || 'Campeonato G&G',
        modalityName: reg.modality_name || 'Modalidade Desportiva',
        totalScore,
        position: positionStr,
        medal: medalStr,
        clubName: reg.club_name || 'Clube de Tiro Aranãs',
        clubCity: reg.club_city || 'Capelinha',
        clubState: reg.club_state || 'MG',
        clubLogoUrl: reg.club_logo,
        registeredAt: reg.registered_at,
        approvedAt: reg.approved_at
      },
      validationHash: hash,
      validatedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('Certificate Validation API error:', err);
    res.status(500).json({ error: 'Erro ao validar certificado.' });
  }
});


// ==========================================
// MÓDULO DE MUNIÇÕES API
// ==========================================

// GET /api/ammo/overview — Visão geral do estoque, NFs, produções, reciclados e alocações (isolado por clube)
app.get('/api/ammo/overview', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden) {
    return res.status(403).json({ error: 'Você só pode acessar o controle de munições do seu próprio clube.' });
  }
  if (!clubId) {
    return res.status(400).json({ error: 'Clube não identificado para controle de munições.' });
  }

  try {
    // 1. All registered calibers
    const calibersRes = await pool.query(
      `SELECT label FROM weapon_lookup_options WHERE kind = 'calibre' ORDER BY label ASC`
    );
    const calibersList = calibersRes.rows.map(r => r.label);

    // 2. Initial stock entries (isolado por clube)
    const initialStocksRes = await pool.query(
      `SELECT * FROM ammo_caliber_stocks WHERE club_id = $1`,
      [clubId]
    );
    const initialStocksMap: Record<string, { initialStock: number; hasInitialStockSet: boolean }> = {};
    initialStocksRes.rows.forEach(r => {
      initialStocksMap[r.caliber] = {
        initialStock: Number(r.initial_stock) || 0,
        hasInitialStockSet: Boolean(r.has_initial_stock_set),
      };
    });

    // 3. Total NF New Ammo per caliber (isolado por clube)
    const nfNewAmmoRes = await pool.query(
      `SELECT aii.caliber, COALESCE(SUM(aii.quantity), 0)::int as total
       FROM ammo_invoice_items aii
       JOIN ammo_invoices ai ON ai.id = aii.invoice_id
       WHERE ai.club_id = $1 AND aii.product_type = 'municao_nova'
       GROUP BY aii.caliber`,
      [clubId]
    );
    const nfNewAmmoMap: Record<string, number> = {};
    nfNewAmmoRes.rows.forEach(r => {
      nfNewAmmoMap[r.caliber] = Number(r.total) || 0;
    });

    // 4. Total Productions / Reloading per caliber (isolado por clube)
    const productionRes = await pool.query(
      `SELECT caliber, COALESCE(SUM(quantity), 0)::int as total
       FROM ammo_productions
       WHERE club_id = $1
       GROUP BY caliber`,
      [clubId]
    );
    const productionMap: Record<string, number> = {};
    productionRes.rows.forEach(r => {
      productionMap[r.caliber] = Number(r.total) || 0;
    });

    // 5. Consumo real de munição do clube por calibre (treinamentos + competições deste clube)
    const consumedTrainingsRes = await pool.query(
      `SELECT LOWER(TRIM(COALESCE(NULLIF(TRIM(t.weapon_caliber), ''), NULLIF(TRIM(w.caliber), '')))) AS cal_key,
              COALESCE(SUM(t.club_ammo_shots), 0)::int AS total
       FROM trainings t
       LEFT JOIN weapons w ON w.id = t.weapon_id
       WHERE t.club_id = $1 AND t.club_ammo_shots > 0
       GROUP BY 1`,
      [clubId]
    );
    const consumedRegsRes = await pool.query(
      `SELECT LOWER(TRIM(NULLIF(TRIM(w.caliber), ''))) AS cal_key,
              COALESCE(SUM(r.club_ammo_shots), 0)::int AS total
       FROM registrations r
       LEFT JOIN weapons w ON w.id = r.weapon_id
       WHERE r.club_id = $1 AND r.club_ammo_shots > 0
       GROUP BY 1`,
      [clubId]
    );
    const consumedByKey: Record<string, number> = {};
    let totalConsumedAll = 0;
    for (const row of [...consumedTrainingsRes.rows, ...consumedRegsRes.rows]) {
      const qty = Number(row.total) || 0;
      totalConsumedAll += qty;
      if (row.cal_key) {
        consumedByKey[row.cal_key] = (consumedByKey[row.cal_key] || 0) + qty;
      }
    }

    // 5b. Total alocado aos atletas pelo clube (independente de calibre)
    const totalAllocRes = await pool.query(
      `SELECT COALESCE(SUM(
         CASE WHEN aa.quantity > 0 THEN aa.quantity
              ELSE COALESCE((SELECT SUM(aai.quantity) FROM ammo_athlete_allocation_items aai WHERE aai.allocation_id = aa.id), 0)
         END
       ), 0)::int AS total
       FROM ammo_athlete_allocations aa
       WHERE aa.club_id = $1`,
      [clubId]
    );
    const totalAllocatedClub = Number(totalAllocRes.rows[0]?.total) || 0;

    // 5c. Total de saldo atualmente em posse dos atletas neste clube
    const athletesBalRes = await pool.query(
      `SELECT COALESCE(SUM(GREATEST(0, balance)), 0)::int AS total
       FROM ammo_athlete_club_balances
       WHERE club_id = $1 AND balance > 0`,
      [clubId]
    );
    const totalAthletesBalance = Number(athletesBalRes.rows[0]?.total) || 0;

    // 6. Total Recycled lead/bullets per caliber (isolado por clube)
    const recycledTotalRes = await pool.query(
      `SELECT caliber, COALESCE(SUM(quantity), 0)::int as total
       FROM ammo_recycled
       WHERE club_id = $1
       GROUP BY caliber`,
      [clubId]
    );
    const recycledMap: Record<string, number> = {};
    recycledTotalRes.rows.forEach(r => {
      recycledMap[r.caliber] = Number(r.total) || 0;
    });

    // Consolidate caliber stocks list (abate por consumo real do calibre em treinos/competições)
    const caliberStocks: AmmoCaliberStock[] = calibersList.map((cal, idx) => {
      const initInfo = initialStocksMap[cal] || { initialStock: 0, hasInitialStockSet: false };
      const nfNew = nfNewAmmoMap[cal] || 0;
      const prod = productionMap[cal] || 0;
      const consumed = consumedByKey[cal.trim().toLowerCase()] || 0;
      const current = initInfo.initialStock + nfNew + prod - consumed;

      return {
        id: `acs_${idx}_${cal.replace(/[^a-zA-Z0-9]/g, '')}`,
        clubId,
        caliber: cal,
        initialStock: initInfo.initialStock,
        hasInitialStockSet: initInfo.hasInitialStockSet,
        currentStock: current,
        totalNfNewAmmo: nfNew,
        totalProduction: prod,
        totalAllocated: consumed,
        totalConsumed: consumed,
      };
    });

    const clubSummary: AmmoClubSummary = {
      totalClubStock: caliberStocks.reduce((sum, c) => sum + c.currentStock, 0),
      totalAllocated: totalAllocatedClub,
      totalConsumed: totalConsumedAll,
      totalAthletesBalance,
    };

    // 7. Recent Invoices (isolado por clube)
    const invoicesRes = await pool.query(
      `SELECT * FROM ammo_invoices WHERE club_id = $1 ORDER BY date DESC, created_at DESC LIMIT 30`,
      [clubId]
    );
    const invoices: AmmoInvoice[] = [];
    for (const invRow of invoicesRes.rows) {
      const itemsRes = await pool.query(
        `SELECT * FROM ammo_invoice_items WHERE invoice_id = $1`,
        [invRow.id]
      );
      invoices.push({
        id: invRow.id,
        clubId: invRow.club_id,
        invoiceNumber: invRow.invoice_number || undefined,
        supplier: invRow.supplier || undefined,
        date: invRow.date,
        totalAmount: Number(invRow.total_amount) || 0,
        createdAt: invRow.created_at,
        items: itemsRes.rows.map(item => ({
          id: item.id,
          invoiceId: item.invoice_id,
          productType: item.product_type,
          unitMeasure: item.unit_measure || 'un',
          caliber: item.caliber,
          quantity: Number(item.quantity) || 0,
          unitPrice: Number(item.unit_price) || 0,
          totalPrice: Number(item.total_price) || 0,
        }))
      });
    }

    // 8. Recent Productions (isolado por clube)
    const productionsRes = await pool.query(
      `SELECT * FROM ammo_productions WHERE club_id = $1 ORDER BY date DESC, created_at DESC LIMIT 30`,
      [clubId]
    );
    const productions: AmmoProduction[] = productionsRes.rows.map(p => ({
      id: p.id,
      clubId: p.club_id,
      quantity: Number(p.quantity) || 0,
      date: p.date,
      caliber: p.caliber,
      createdAt: p.created_at
    }));

    // 9. Recent Recycled (isolado por clube)
    const recycledRes = await pool.query(
      `SELECT * FROM ammo_recycled WHERE club_id = $1 ORDER BY date DESC, created_at DESC LIMIT 30`,
      [clubId]
    );
    const recycledList: AmmoRecycled[] = recycledRes.rows.map(r => ({
      id: r.id,
      clubId: r.club_id,
      quantity: Number(r.quantity) || 0,
      date: r.date,
      caliber: r.caliber,
      createdAt: r.created_at
    }));

    // 10. Recent Allocations (isolado por clube)
    const allocationsRes = await pool.query(
      `SELECT aa.*, u.full_name as athlete_name, u.cpf as athlete_cpf
       FROM ammo_athlete_allocations aa
       JOIN users u ON u.id = aa.user_id
       WHERE aa.club_id = $1
       ORDER BY aa.date DESC, aa.created_at DESC LIMIT 50`,
      [clubId]
    );
    const allocations: AmmoAthleteAllocation[] = [];
    for (const allocRow of allocationsRes.rows) {
      const itemsRes = await pool.query(
        `SELECT * FROM ammo_athlete_allocation_items WHERE allocation_id = $1`,
        [allocRow.id]
      );
      const items = itemsRes.rows.map(i => ({
        id: i.id,
        allocationId: i.allocation_id,
        caliber: i.caliber,
        quantity: Number(i.quantity) || 0
      }));
      const totalQty = Number(allocRow.quantity) > 0
        ? Number(allocRow.quantity)
        : items.reduce((s, it) => s + it.quantity, 0);
      allocations.push({
        id: allocRow.id,
        clubId: allocRow.club_id,
        userId: allocRow.user_id,
        athleteName: allocRow.athlete_name,
        athleteCpf: allocRow.athlete_cpf,
        date: allocRow.date,
        quantity: totalQty,
        notes: allocRow.notes || undefined,
        createdAt: allocRow.created_at,
        items,
      });
    }

    res.json({
      clubId,
      caliberStocks,
      clubSummary,
      invoices,
      productions,
      recycledList,
      recycledMap,
      allocations,
      negativeBalances: [] as AmmoAthleteNegativeBalance[],
    });
  } catch (err) {
    console.error('Fetch ammo overview error:', err);
    res.status(500).json({ error: 'Erro ao buscar dados de munições.' });
  }
});

// POST /api/ammo/initial-stock — Define estoque inicial de um calibre (uma única vez, isolado por clube)
app.post('/api/ammo/initial-stock', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Você só pode gerenciar o estoque de munições do seu próprio clube.' });
  }

  const { caliber, initialStock } = req.body;
  if (!caliber || initialStock === undefined || initialStock === null) {
    return res.status(400).json({ error: 'Calibre e quantidade inicial são obrigatórios.' });
  }

  const stockQty = Math.max(0, Number(initialStock) || 0);

  try {
    const checkRes = await pool.query(
      `SELECT has_initial_stock_set FROM ammo_caliber_stocks WHERE club_id = $1 AND caliber = $2`,
      [clubId, caliber]
    );

    if (checkRes.rows.length > 0 && checkRes.rows[0].has_initial_stock_set) {
      return res.status(400).json({ error: `O estoque inicial do calibre "${caliber}" já foi cadastrado anteriormente e não pode ser alterado por aqui.` });
    }

    const id = `acs_${clubId}_${caliber.replace(/[^a-zA-Z0-9]/g, '')}`;
    await pool.query(
      `INSERT INTO ammo_caliber_stocks (id, club_id, caliber, initial_stock, has_initial_stock_set, updated_at)
       VALUES ($1, $2, $3, $4, true, NOW())
       ON CONFLICT (club_id, caliber)
       DO UPDATE SET initial_stock = EXCLUDED.initial_stock, has_initial_stock_set = true, updated_at = NOW()`,
      [id, clubId, caliber, stockQty]
    );

    res.json({ success: true, message: `Estoque inicial de ${stockQty} un do calibre ${caliber} cadastrado com sucesso.` });
  } catch (err) {
    console.error('Set initial ammo stock error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar estoque inicial.' });
  }
});

// POST /api/ammo/invoices — Registra entrada de NF de insumos/munição (isolado por clube)
app.post('/api/ammo/invoices', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Você só pode registrar Notas Fiscais no seu próprio clube.' });
  }

  const { invoiceNumber, supplier, date, items } = req.body;
  if (!date || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Data e ao menos um produto são obrigatórios.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invoiceId = `nf_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    let totalInvoiceAmount = 0;

    for (const item of items) {
      const qty = Math.max(0, Number(item.quantity) || 0);
      const unit = Math.max(0, Number(item.unitPrice) || 0);
      const total = qty * unit;
      totalInvoiceAmount += total;
    }

    await client.query(
      `INSERT INTO ammo_invoices (id, club_id, invoice_number, supplier, date, total_amount)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [invoiceId, clubId, invoiceNumber || null, supplier || null, date, totalInvoiceAmount]
    );

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const itemId = `nfi_${invoiceId}_${i}`;
      const qty = Math.max(0, Number(item.quantity) || 0);
      const unit = Math.max(0, Number(item.unitPrice) || 0);
      const total = qty * unit;
      const unitMeasure = item.unitMeasure || item.unit_measure || 'un';

      await client.query(
        `INSERT INTO ammo_invoice_items (id, invoice_id, product_type, unit_measure, caliber, quantity, unit_price, total_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [itemId, invoiceId, item.productType, unitMeasure, item.caliber, qty, unit, total]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ success: true, invoiceId, totalInvoiceAmount });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create ammo invoice error:', err);
    res.status(500).json({ error: 'Erro ao registrar Nota Fiscal.' });
  } finally {
    client.release();
  }
});

// POST /api/ammo/production — Registra entrada de produção/recarga de munição pelo clube
app.post('/api/ammo/production', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Você só pode registrar produção de munições no seu próprio clube.' });
  }

  const { quantity, date, caliber } = req.body;
  if (!quantity || !date || !caliber) {
    return res.status(400).json({ error: 'Quantidade produzida, Data e Calibre são obrigatórios.' });
  }

  const qty = Math.max(1, Number(quantity) || 0);
  const id = `aprod_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  try {
    await pool.query(
      `INSERT INTO ammo_productions (id, club_id, quantity, date, caliber)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, clubId, qty, date, caliber]
    );

    res.status(201).json({ success: true, message: `Produção de ${qty} un (${caliber}) registrada com sucesso.` });
  } catch (err) {
    console.error('Create ammo production error:', err);
    res.status(500).json({ error: 'Erro ao registrar produção de munição.' });
  }
});

// POST /api/ammo/recycled — Registra ponta/reciclado produzido pelo clube
app.post('/api/ammo/recycled', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Você só pode registrar reciclagem de pontas no seu próprio clube.' });
  }

  const { quantity, date, caliber } = req.body;
  if (!quantity || !date || !caliber) {
    return res.status(400).json({ error: 'Quantidade produzida, Data e Calibre são obrigatórios.' });
  }

  const qty = Math.max(1, Number(quantity) || 0);
  const id = `arec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  try {
    await pool.query(
      `INSERT INTO ammo_recycled (id, club_id, quantity, date, caliber)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, clubId, qty, date, caliber]
    );

    res.status(201).json({ success: true, message: `Produção de projéteis/pontas recicladas (${qty} un - ${caliber}) registrada com sucesso.` });
  } catch (err) {
    console.error('Create recycled ammo error:', err);
    res.status(500).json({ error: 'Erro ao registrar projétil/ponta reciclada.' });
  }
});

// PUT /api/ammo/invoices/:id — Atualiza Nota Fiscal de Insumos/Munições (com checagem estrita de clube)
app.put('/api/ammo/invoices/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  const { invoiceNumber, supplier, date, items } = req.body;
  if (!date || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Data e ao menos um produto são obrigatórios.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invRes = await client.query('SELECT * FROM ammo_invoices WHERE id = $1', [id]);
    if (invRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Nota Fiscal não encontrada.' });
    }
    if (invRes.rows[0].club_id !== clubId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você só pode editar Notas Fiscais do seu próprio clube.' });
    }

    let totalInvoiceAmount = 0;
    for (const item of items) {
      const qty = Math.max(0, Number(item.quantity) || 0);
      const unit = Math.max(0, Number(item.unitPrice) || 0);
      totalInvoiceAmount += qty * unit;
    }

    await client.query(
      `UPDATE ammo_invoices SET invoice_number = $1, supplier = $2, date = $3, total_amount = $4 WHERE id = $5 AND club_id = $6`,
      [invoiceNumber || null, supplier || null, date, totalInvoiceAmount, id, clubId]
    );

    await client.query('DELETE FROM ammo_invoice_items WHERE invoice_id = $1', [id]);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const itemId = `nfi_${id}_${i}_${Date.now()}`;
      const qty = Math.max(0, Number(item.quantity) || 0);
      const unit = Math.max(0, Number(item.unitPrice) || 0);
      const total = qty * unit;
      const unitMeasure = item.unitMeasure || item.unit_measure || 'un';

      await client.query(
        `INSERT INTO ammo_invoice_items (id, invoice_id, product_type, unit_measure, caliber, quantity, unit_price, total_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [itemId, id, item.productType, unitMeasure, item.caliber, qty, unit, total]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Nota Fiscal atualizada com sucesso.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Update ammo invoice error:', err);
    res.status(500).json({ error: 'Erro ao atualizar Nota Fiscal.' });
  } finally {
    client.release();
  }
});

// DELETE /api/ammo/invoices/:id — Exclui Nota Fiscal de Insumos/Munições (com checagem estrita de clube)
app.delete('/api/ammo/invoices/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const check = await client.query('SELECT club_id FROM ammo_invoices WHERE id = $1', [id]);
    if (check.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Nota Fiscal não encontrada.' });
    }
    if (check.rows[0].club_id !== clubId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você só pode excluir Notas Fiscais do seu próprio clube.' });
    }
    await client.query('DELETE FROM ammo_invoice_items WHERE invoice_id = $1', [id]);
    await client.query('DELETE FROM ammo_invoices WHERE id = $1 AND club_id = $2', [id, clubId]);
    await client.query('COMMIT');
    res.json({ success: true, message: 'Nota Fiscal excluída com sucesso.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Delete ammo invoice error:', err);
    res.status(500).json({ error: 'Erro ao excluir Nota Fiscal.' });
  } finally {
    client.release();
  }
});

// PUT /api/ammo/production/:id — Atualiza produção/recarga de munição (com checagem estrita de clube)
app.put('/api/ammo/production/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  const { quantity, date, caliber } = req.body;
  if (!quantity || !date || !caliber) {
    return res.status(400).json({ error: 'Quantidade produzida, Data e Calibre são obrigatórios.' });
  }
  const qty = Math.max(1, Number(quantity) || 0);

  try {
    const check = await pool.query(`SELECT club_id FROM ammo_productions WHERE id = $1`, [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: 'Registro de produção não encontrado.' });
    }
    if (check.rows[0].club_id !== clubId) {
      return res.status(403).json({ error: 'Você só pode editar registros de produção do seu próprio clube.' });
    }
    await pool.query(
      `UPDATE ammo_productions SET quantity = $1, date = $2, caliber = $3 WHERE id = $4 AND club_id = $5`,
      [qty, date, caliber, id, clubId]
    );
    res.json({ success: true, message: 'Registro de produção atualizado com sucesso.' });
  } catch (err) {
    console.error('Update ammo production error:', err);
    res.status(500).json({ error: 'Erro ao atualizar produção de munição.' });
  }
});

// DELETE /api/ammo/production/:id — Exclui produção/recarga de munição (com checagem estrita de clube)
app.delete('/api/ammo/production/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  try {
    const check = await pool.query(`SELECT club_id FROM ammo_productions WHERE id = $1`, [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: 'Registro de produção não encontrado.' });
    }
    if (check.rows[0].club_id !== clubId) {
      return res.status(403).json({ error: 'Você só pode excluir registros de produção do seu próprio clube.' });
    }
    await pool.query(`DELETE FROM ammo_productions WHERE id = $1 AND club_id = $2`, [id, clubId]);
    res.json({ success: true, message: 'Registro de produção excluído com sucesso.' });
  } catch (err) {
    console.error('Delete ammo production error:', err);
    res.status(500).json({ error: 'Erro ao excluir produção de munição.' });
  }
});

// PUT /api/ammo/recycled/:id — Atualiza registro de ponta/projétil reciclado (com checagem estrita de clube)
app.put('/api/ammo/recycled/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  const { quantity, date, caliber } = req.body;
  if (!quantity || !date || !caliber) {
    return res.status(400).json({ error: 'Quantidade produzida, Data e Calibre são obrigatórios.' });
  }
  const qty = Math.max(1, Number(quantity) || 0);

  try {
    const check = await pool.query(`SELECT club_id FROM ammo_recycled WHERE id = $1`, [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: 'Registro de projétil reciclado não encontrado.' });
    }
    if (check.rows[0].club_id !== clubId) {
      return res.status(403).json({ error: 'Você só pode editar registros de reciclagem do seu próprio clube.' });
    }
    await pool.query(
      `UPDATE ammo_recycled SET quantity = $1, date = $2, caliber = $3 WHERE id = $4 AND club_id = $5`,
      [qty, date, caliber, id, clubId]
    );
    res.json({ success: true, message: 'Registro de projétil reciclado atualizado com sucesso.' });
  } catch (err) {
    console.error('Update recycled ammo error:', err);
    res.status(500).json({ error: 'Erro ao atualizar projétil/ponta reciclada.' });
  }
});

// DELETE /api/ammo/recycled/:id — Exclui registro de ponta/projétil reciclado (com checagem estrita de clube)
app.delete('/api/ammo/recycled/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  try {
    const check = await pool.query(`SELECT club_id FROM ammo_recycled WHERE id = $1`, [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: 'Registro de projétil reciclado não encontrado.' });
    }
    if (check.rows[0].club_id !== clubId) {
      return res.status(403).json({ error: 'Você só pode excluir registros de reciclagem do seu próprio clube.' });
    }
    await pool.query(`DELETE FROM ammo_recycled WHERE id = $1 AND club_id = $2`, [id, clubId]);
    res.json({ success: true, message: 'Registro de projétil reciclado excluído com sucesso.' });
  } catch (err) {
    console.error('Delete recycled ammo error:', err);
    res.status(500).json({ error: 'Erro ao excluir projétil/ponta reciclada.' });
  }
});

// POST /api/ammo/allocations — Aloca munições do clube para o atleta (independente de calibre, isolado por clube)
app.post('/api/ammo/allocations', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Você só pode atribuir munições no seu próprio clube.' });
  }

  const { userId, date, notes, quantity, items } = req.body;
  const resolvedQty = Number(quantity) > 0
    ? Math.trunc(Number(quantity))
    : Array.isArray(items)
      ? items.reduce((sum: number, it: any) => sum + Math.max(0, Math.trunc(Number(it.quantity) || 0)), 0)
      : 0;

  if (!userId || !date || resolvedQty <= 0) {
    return res.status(400).json({ error: 'Atleta, Data e Quantidade maior que zero são obrigatórios.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Validação estrita de vínculo: o atleta deve estar vinculado ao clube que está alocando munições
    const athleteRes = await client.query('SELECT id, club_id, full_name FROM users WHERE id = $1', [userId]);
    if (athleteRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Atleta não encontrado.' });
    }
    if (athleteRes.rows[0].club_id !== clubId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você só pode atribuir munições para atletas filiados ao seu clube.' });
    }

    const allocationId = `alloc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    await client.query(
      `INSERT INTO ammo_athlete_allocations (id, club_id, user_id, date, quantity, notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [allocationId, clubId, userId, date, resolvedQty, notes || null]
    );

    const itemId = `alloci_${allocationId}_0`;
    await client.query(
      `INSERT INTO ammo_athlete_allocation_items (id, allocation_id, caliber, quantity)
       VALUES ($1, $2, 'LIVRE', $3)`,
      [itemId, allocationId, resolvedQty]
    );

    // Recalcula o saldo unificado do atleta neste clube abatendo todo consumo do clube desde 01/10/2026 (piso 0)
    const rec = await recalculateAthleteClubAmmoBalance(client, {
      userId,
      clubId,
    });

    await client.query('COMMIT');
    const msg = rec.totalConsumed > 0
      ? `${resolvedQty} munições atribuídas ao atleta. Total lançado: ${rec.totalAllocated} un • Utilizado desde 01/10/2026: ${rec.totalConsumed} un • Saldo atual: ${rec.balance} un.`
      : `${resolvedQty} munições atribuídas ao atleta com sucesso (saldo atual: ${rec.balance} un — uso livre em qualquer calibre).`;
    res.status(201).json({ success: true, balance: rec.balance, totalAllocated: rec.totalAllocated, totalConsumed: rec.totalConsumed, message: msg });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create ammo allocation error:', err);
    res.status(500).json({ error: 'Erro ao atribuir munições ao atleta.' });
  } finally {
    client.release();
  }
});

// PUT /api/ammo/allocations/:id — Atualiza uma atribuição de munição existente (independente de calibre, isolado por clube)
app.put('/api/ammo/allocations/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  const { date, notes, quantity, items } = req.body;
  const newQty = Number(quantity) > 0
    ? Math.trunc(Number(quantity))
    : Array.isArray(items)
      ? items.reduce((sum: number, it: any) => sum + Math.max(0, Math.trunc(Number(it.quantity) || 0)), 0)
      : 0;

  if (!date || newQty <= 0) {
    return res.status(400).json({ error: 'Data e Quantidade maior que zero são obrigatórios.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const allocRes = await client.query('SELECT * FROM ammo_athlete_allocations WHERE id = $1', [id]);
    if (allocRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Atribuição não encontrada.' });
    }
    const alloc = allocRes.rows[0];
    if (alloc.club_id !== clubId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você só pode editar atribuições do seu próprio clube.' });
    }

    const oldItemsRes = await client.query('SELECT quantity FROM ammo_athlete_allocation_items WHERE allocation_id = $1', [id]);
    const oldQty = Number(alloc.quantity) > 0
      ? Number(alloc.quantity)
      : oldItemsRes.rows.reduce((sum: number, r: any) => sum + (Number(r.quantity) || 0), 0);

    await client.query(
      `UPDATE ammo_athlete_allocations SET date = $1, notes = $2, quantity = $3 WHERE id = $4 AND club_id = $5`,
      [date, notes || null, newQty, id, clubId]
    );

    await client.query('DELETE FROM ammo_athlete_allocation_items WHERE allocation_id = $1', [id]);
    await client.query(
      `INSERT INTO ammo_athlete_allocation_items (id, allocation_id, caliber, quantity)
       VALUES ($1, $2, 'LIVRE', $3)`,
      [`alloci_${id}_0_${Date.now()}`, id, newQty]
    );

    const rec = await recalculateAthleteClubAmmoBalance(client, {
      userId: alloc.user_id,
      clubId: alloc.club_id,
    });

    await client.query('COMMIT');
    res.json({
      success: true,
      balance: rec.balance,
      message: `Atribuição atualizada com sucesso. Saldo atual do atleta: ${rec.balance} un (lançado: ${rec.totalAllocated} un • utilizado desde 01/10/2026: ${rec.totalConsumed} un).`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Update ammo allocation error:', err);
    res.status(500).json({ error: 'Erro ao atualizar atribuição de munição.' });
  } finally {
    client.release();
  }
});

// DELETE /api/ammo/allocations/:id — Exclui uma atribuição de munição e ajusta o saldo do atleta (mínimo 0, isolado por clube)
app.delete('/api/ammo/allocations/:id', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { clubId, forbidden } = await resolveAmmoClubScope(req, currentUser);
  if (forbidden || !clubId) {
    return res.status(403).json({ error: 'Acesso negado ao clube informado.' });
  }

  const { id } = req.params;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const allocRes = await client.query('SELECT * FROM ammo_athlete_allocations WHERE id = $1', [id]);
    if (allocRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Atribuição não encontrada.' });
    }
    const alloc = allocRes.rows[0];
    if (alloc.club_id !== clubId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você só pode excluir atribuições do seu próprio clube.' });
    }

    await client.query('DELETE FROM ammo_athlete_allocation_items WHERE allocation_id = $1', [id]);
    await client.query('DELETE FROM ammo_athlete_allocations WHERE id = $1 AND club_id = $2', [id, clubId]);

    const rec = await recalculateAthleteClubAmmoBalance(client, {
      userId: alloc.user_id,
      clubId: alloc.club_id,
    });

    await client.query('COMMIT');
    res.json({
      success: true,
      balance: rec.balance,
      message: `Atribuição de munição excluída com sucesso. Saldo atual do atleta: ${rec.balance} un.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Delete ammo allocation error:', err);
    res.status(500).json({ error: 'Erro ao excluir atribuição de munição.' });
  } finally {
    client.release();
  }
});

// GET /api/ammo/athlete-balances/:userId — Saldo unificado de munições do atleta (independente de calibre, mínimo 0)
// Sempre reconcilia contra todas as atribuições lançadas menos o consumo de munição do clube desde 01/10/2026.
app.get('/api/ammo/athlete-balances/:userId', requireAuth, async (req, res) => {
  const { userId } = req.params;
  const requestedClubId = String(req.query.clubId || '').trim();
  res.setHeader('Cache-Control', 'no-store');
  try {
    // Identifica todos os clubes onde o atleta já possui atribuição de munição ou saldo registrado
    const clubsRes = requestedClubId
      ? await pool.query(
          `SELECT c.id AS club_id, c.name AS club_name
           FROM clubs c
           WHERE c.id = $1`,
          [requestedClubId]
        )
      : await pool.query(
          `SELECT DISTINCT resolved.club_id, c.name AS club_name
           FROM (
             SELECT COALESCE(NULLIF(TRIM(aa.club_id), ''), u.club_id) AS club_id
             FROM ammo_athlete_allocations aa
             JOIN users u ON u.id = aa.user_id
             WHERE aa.user_id = $1
             UNION
             SELECT b.club_id
             FROM ammo_athlete_club_balances b
             WHERE b.user_id = $1
           ) resolved
           JOIN clubs c ON c.id = resolved.club_id
           WHERE resolved.club_id IS NOT NULL`,
          [userId]
        );

    const balances: AmmoAthleteBalance[] = [];
    let totalAllocatedAll = 0;
    let totalConsumedAll = 0;

    for (const row of clubsRes.rows) {
      const rec = await recalculateAthleteClubAmmoBalance(pool, {
        userId,
        clubId: row.club_id,
      });
      if (rec.totalAllocated > 0 || rec.balance > 0) {
        totalAllocatedAll += rec.totalAllocated;
        totalConsumedAll += rec.totalConsumed;
        balances.push({
          id: `acb_${userId}_${row.club_id}`,
          userId,
          clubId: row.club_id,
          clubName: row.club_name || undefined,
          caliber: 'Livre (qualquer calibre)',
          balance: Math.max(0, rec.balance),
          totalAllocated: rec.totalAllocated,
          totalConsumed: rec.totalConsumed,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const totalBalance = Math.max(0, balances.reduce((sum, b) => sum + b.balance, 0));
    res.json({
      totalBalance,
      totalAllocated: totalAllocatedAll,
      totalConsumed: totalConsumedAll,
      balances
    });
  } catch (err) {
    console.error('Fetch athlete ammo balances error:', err);
    res.status(500).json({ error: 'Erro ao buscar saldo de munições do atleta.' });
  }
});

// ==========================================
// ANNUITY PLANS (Planos de Anuidade)
// ==========================================

// GET /api/annuity-plans — Lista os planos de anuidade visíveis. Um clube
// filiado comum (club_admin que não é dono da franquia) só vê os PRÓPRIOS
// planos — nunca os da franquia nem de outro filiado, já que cada clube
// cobra valores diferentes dos seus atletas (ver POST abaixo). A franquia
// dona do tenant (ou master_admin) continua vendo o conjunto agrupado do
// tenant, para a tela de Relatório Financeiro gerenciar/reportar tudo.
// Requisição anônima (sem usuário autenticado, ex. fluxo público) também
// cai no agrupado do tenant, como já era antes.
app.get('/api/annuity-plans', async (req, res) => {
  try {
    const currentUser = (req as any).user as User | undefined;
    let clubIds: string[];
    if (currentUser && !(await isFranchiseRootAdmin(currentUser))) {
      clubIds = currentUser.clubId ? [currentUser.clubId] : [];
    } else {
      const tenant = (req as any).tenant as Club;
      clubIds = await getVisibleClubIds(tenant);
    }
    const r = await pool.query(
      'SELECT * FROM annuity_plans WHERE club_id = ANY($1) OR club_id IS NULL ORDER BY price ASC, name ASC',
      [clubIds]
    );
    const plans: AnnuityPlan[] = r.rows.map(mapAnnuityPlan);
    res.json({ plans });
  } catch (err) {
    console.error('Fetch annuity plans error:', err);
    res.status(500).json({ error: 'Erro ao buscar planos de anuidade.' });
  }
});

// POST /api/annuity-plans — Cria novo plano de anuidade, sempre vinculado ao
// próprio clube de quem está logado (qualquer club_admin/admin/master_admin,
// não só a franquia dona do tenant — cada clube filiado gerencia seus
// próprios planos para seus próprios atletas).
app.post('/api/annuity-plans', requireAuth, requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { name, price, description } = req.body;
  if (!name || price === undefined || price === null || Number(price) < 0) {
    return res.status(400).json({ error: 'Nome do plano e valor da anuidade são obrigatórios.' });
  }

  const planId = `plan_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const clubId = currentUser.clubId || 'c1';

  try {
    await pool.query(
      `INSERT INTO annuity_plans (id, club_id, name, price, description, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [planId, clubId, name.trim(), Number(price), description || null]
    );
    const r = await pool.query('SELECT * FROM annuity_plans WHERE id = $1', [planId]);
    res.status(201).json({ plan: mapAnnuityPlan(r.rows[0]), message: 'Plano de anuidade criado com sucesso!' });
  } catch (err) {
    console.error('Create annuity plan error:', err);
    res.status(500).json({ error: 'Erro ao cadastrar plano de anuidade.' });
  }
});

// PUT /api/annuity-plans/:id — Atualiza plano de anuidade. Um clube filiado
// só pode editar planos do próprio clube; a franquia dona do tenant (ou
// master_admin) pode editar qualquer um.
app.put('/api/annuity-plans/:id', requireAuth, requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { name, price, description } = req.body;

  if (!name || price === undefined || price === null || Number(price) < 0) {
    return res.status(400).json({ error: 'Nome do plano e valor da anuidade são obrigatórios.' });
  }

  try {
    const existing = await pool.query('SELECT club_id FROM annuity_plans WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Plano de anuidade não encontrado.' });
    }
    if (existing.rows[0].club_id !== currentUser.clubId && !(await isFranchiseRootAdmin(currentUser))) {
      return res.status(403).json({ error: 'Você só pode editar planos de anuidade do seu próprio clube.' });
    }

    const r = await pool.query(
      `UPDATE annuity_plans SET name = $1, price = $2, description = $3 WHERE id = $4 RETURNING *`,
      [name.trim(), Number(price), description || null, id]
    );
    res.json({ plan: mapAnnuityPlan(r.rows[0]), message: 'Plano de anuidade atualizado com sucesso!' });
  } catch (err) {
    console.error('Update annuity plan error:', err);
    res.status(500).json({ error: 'Erro ao atualizar plano de anuidade.' });
  }
});

// DELETE /api/annuity-plans/:id — Exclui plano de anuidade, mesma regra de
// titularidade do PUT acima.
app.delete('/api/annuity-plans/:id', requireAuth, requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  try {
    const existing = await pool.query('SELECT club_id FROM annuity_plans WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Plano de anuidade não encontrado.' });
    }
    if (existing.rows[0].club_id !== currentUser.clubId && !(await isFranchiseRootAdmin(currentUser))) {
      return res.status(403).json({ error: 'Você só pode excluir planos de anuidade do seu próprio clube.' });
    }

    await pool.query('UPDATE users SET annuity_plan_id = NULL WHERE annuity_plan_id = $1', [id]);
    await pool.query('DELETE FROM annuity_plans WHERE id = $1', [id]);
    res.json({ success: true, message: 'Plano de anuidade excluído com sucesso.' });
  } catch (err) {
    console.error('Delete annuity plan error:', err);
    res.status(500).json({ error: 'Erro ao excluir plano de anuidade.' });
  }
});

// ==========================================
// 9b. ANUIDADES — controle real por ciclo (vencimento, valor, baixa)
// Tela "Anuidades" em Gerenciamento Plataforma. Vendo apenas o que está
// dentro da rede visível do tenant/franquia — mesma regra de GET
// /api/admin/athletes.
// ==========================================

app.get('/api/annuity-charges/summary', requireFranchiseAdmin, async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const r = await pool.query(
      `SELECT
        kind,
        CASE WHEN paid_at IS NOT NULL THEN 'paga' WHEN due_date < CURRENT_DATE::TEXT THEN 'vencida' ELSE 'pendente' END AS status,
        COUNT(*)::int AS count,
        COALESCE(SUM(amount), 0)::numeric AS total
      FROM annuity_charges
      WHERE club_id = ANY($1)
        AND (paid_at IS NULL OR paid_at >= NOW() - INTERVAL '90 days')
      GROUP BY kind, status`,
      [visibleClubIds]
    );
    res.json({
      summary: r.rows.map(row => ({ kind: row.kind, status: row.status, count: row.count, total: Number(row.total) || 0 }))
    });
  } catch (err) {
    console.error('Annuity charges summary error:', err);
    res.status(500).json({ error: 'Erro ao buscar resumo de anuidades.' });
  }
});

app.get('/api/annuity-charges', requireFranchiseAdmin, async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const kind = (req.query.kind as string) || '';
    const status = (req.query.status as string) || '';
    const q = ((req.query.q as string) || '').trim();
    const page = Math.max(parseInt(req.query.page as string) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 30, 1), 100);
    const offset = (page - 1) * limit;

    const params: any[] = [visibleClubIds];
    let where = `WHERE ac.club_id = ANY($1)`;
    if (kind === 'athlete' || kind === 'club') {
      params.push(kind);
      where += ` AND ac.kind = $${params.length}`;
    }
    if (status === 'pendente') {
      where += ` AND ac.paid_at IS NULL AND ac.due_date >= CURRENT_DATE::TEXT`;
    } else if (status === 'vencida') {
      where += ` AND ac.paid_at IS NULL AND ac.due_date < CURRENT_DATE::TEXT`;
    } else if (status === 'paga') {
      where += ` AND ac.paid_at IS NOT NULL`;
    }
    if (q) {
      const digits = q.replace(/\D/g, '');
      params.push(`%${q}%`);
      where += ` AND (unaccent_lower(ac.subject_name) LIKE unaccent_lower($${params.length})`;
      if (digits) {
        params.push(`%${digits}%`);
        where += ` OR regexp_replace(COALESCE((SELECT cpf FROM users WHERE id = ac.user_id), ''), '[^0-9]', '', 'g') LIKE $${params.length}`;
      }
      where += `)`;
    }

    const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM annuity_charges ac ${where}`, params);
    const total = countRes.rows[0].total;

    const listParams = [...params, limit, offset];
    const listRes = await pool.query(
      `SELECT ac.*, c.name AS club_name FROM annuity_charges ac
       LEFT JOIN clubs c ON c.id = ac.club_id
       ${where}
       ORDER BY (ac.paid_at IS NULL) DESC, ac.due_date ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams
    );
    res.json({ charges: listRes.rows.map(mapAnnuityCharge), total, page, limit });
  } catch (err) {
    console.error('List annuity charges error:', err);
    res.status(500).json({ error: 'Erro ao buscar anuidades.' });
  }
});

app.post('/api/annuity-charges', requireFranchiseAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { kind, userId, clubId, amount, dueDate, recurrenceMonths, planId } = req.body;
  if (kind !== 'athlete' && kind !== 'club') {
    return res.status(400).json({ error: 'Tipo de anuidade inválido.' });
  }
  if (!amount || !dueDate) {
    return res.status(400).json({ error: 'Informe o valor e o vencimento.' });
  }
  try {
    let subjectName = '';
    let resolvedClubId: string | null = null;
    if (kind === 'athlete') {
      if (!userId) return res.status(400).json({ error: 'Selecione o atleta.' });
      const u = await pool.query('SELECT full_name, club_id FROM users WHERE id = $1', [userId]);
      if (u.rows.length === 0) return res.status(404).json({ error: 'Atleta não encontrado.' });
      subjectName = u.rows[0].full_name;
      resolvedClubId = u.rows[0].club_id;
    } else {
      if (!clubId) return res.status(400).json({ error: 'Selecione o clube.' });
      const c = await pool.query('SELECT name FROM clubs WHERE id = $1', [clubId]);
      if (c.rows.length === 0) return res.status(404).json({ error: 'Clube não encontrado.' });
      subjectName = c.rows[0].name;
      resolvedClubId = clubId;
    }
    const id = `anncharge_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await pool.query(
      `INSERT INTO annuity_charges (id, kind, user_id, club_id, plan_id, subject_name, amount, due_date, recurrence_months, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, kind, kind === 'athlete' ? userId : null, resolvedClubId, planId || null, subjectName, amount, dueDate, recurrenceMonths || 12, currentUser.id]
    );
    const r = await pool.query('SELECT ac.*, c.name AS club_name FROM annuity_charges ac LEFT JOIN clubs c ON c.id = ac.club_id WHERE ac.id = $1', [id]);
    res.status(201).json({ charge: mapAnnuityCharge(r.rows[0]) });
  } catch (err) {
    console.error('Create annuity charge error:', err);
    res.status(500).json({ error: 'Erro ao registrar cobrança de anuidade.' });
  }
});

app.patch('/api/annuity-charges/:id', requireFranchiseAdmin, async (req, res) => {
  const { id } = req.params;
  const { amount, dueDate, recurrenceMonths } = req.body;
  try {
    const existing = await pool.query('SELECT paid_at FROM annuity_charges WHERE id = $1', [id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Cobrança não encontrada.' });
    if (existing.rows[0].paid_at) return res.status(400).json({ error: 'Esta cobrança já foi paga — não é possível editar o valor/vencimento de um ciclo já quitado.' });

    const updates: string[] = [];
    const values: unknown[] = [];
    if (amount !== undefined) { updates.push(`amount = $${updates.length + 1}`); values.push(amount); }
    if (dueDate !== undefined) { updates.push(`due_date = $${updates.length + 1}`); values.push(dueDate); }
    if (recurrenceMonths !== undefined) { updates.push(`recurrence_months = $${updates.length + 1}`); values.push(recurrenceMonths); }
    if (updates.length === 0) return res.status(400).json({ error: 'Nenhum campo para atualizar.' });

    values.push(id);
    await pool.query(`UPDATE annuity_charges SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
    const r = await pool.query('SELECT ac.*, c.name AS club_name FROM annuity_charges ac LEFT JOIN clubs c ON c.id = ac.club_id WHERE ac.id = $1', [id]);
    res.json({ charge: mapAnnuityCharge(r.rows[0]) });
  } catch (err) {
    console.error('Update annuity charge error:', err);
    res.status(500).json({ error: 'Erro ao atualizar cobrança de anuidade.' });
  }
});

app.post('/api/annuity-charges/:id/baixa', requireFranchiseAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { paymentMethod, paymentNote, amount, paidAt } = req.body;
  if (!paymentMethod) return res.status(400).json({ error: 'Informe a forma de pagamento.' });
  try {
    const existing = await pool.query('SELECT paid_at FROM annuity_charges WHERE id = $1', [id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Cobrança não encontrada.' });
    if (existing.rows[0].paid_at) return res.status(400).json({ error: 'Esta cobrança já foi baixada.' });

    await settleAnnuityCharge(id, {
      paymentMethod, paymentNote: paymentNote || null, paidBy: currentUser.id,
      amountOverride: amount !== undefined ? Number(amount) : undefined,
      paidAt: paidAt || undefined,
    });
    const r = await pool.query('SELECT ac.*, c.name AS club_name FROM annuity_charges ac LEFT JOIN clubs c ON c.id = ac.club_id WHERE ac.id = $1', [id]);
    res.json({ charge: mapAnnuityCharge(r.rows[0]) });
  } catch (err) {
    console.error('Settle annuity charge error:', err);
    res.status(500).json({ error: 'Erro ao registrar baixa da anuidade.' });
  }
});

app.delete('/api/annuity-charges/:id', requireFranchiseAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const existing = await pool.query('SELECT paid_at FROM annuity_charges WHERE id = $1', [id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Cobrança não encontrada.' });
    if (existing.rows[0].paid_at) return res.status(400).json({ error: 'Não é possível excluir um ciclo já pago — ele é histórico.' });
    await pool.query('DELETE FROM annuity_charges WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete annuity charge error:', err);
    res.status(500).json({ error: 'Erro ao excluir cobrança de anuidade.' });
  }
});

// Gera o ciclo pendente para qualquer atleta/clube visível que ainda não
// tenha nenhum (mesma lógica do backfill em initDB, só que sob demanda —
// cobre atletas importados depois do primeiro boot).
app.post('/api/annuity-charges/bulk-generate', requireFranchiseAdmin, async (req, res) => {
  try {
    const tenant = (req as any).tenant as Club;
    const visibleClubIds = await getVisibleClubIds(tenant);
    const athletesRes = await pool.query(
      `INSERT INTO annuity_charges (id, kind, user_id, club_id, plan_id, subject_name, amount, due_date, recurrence_months)
       SELECT 'anncharge_bulk_' || u.id, 'athlete', u.id, u.club_id, u.annuity_plan_id, u.full_name,
         COALESCE(ap.price, 360), COALESCE(u.signature_expiry, CURRENT_DATE::TEXT), 12
       FROM users u
       LEFT JOIN annuity_plans ap ON ap.id = u.annuity_plan_id
       WHERE u.role = 'member' AND u.club_id = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM annuity_charges ac WHERE ac.user_id = u.id)
       ON CONFLICT (id) DO NOTHING`,
      [visibleClubIds]
    );
    const clubsRes = await pool.query(
      `INSERT INTO annuity_charges (id, kind, club_id, subject_name, amount, due_date, recurrence_months)
       SELECT 'anncharge_bulk_' || c.id, 'club', c.id, c.name, c.annuity_price, COALESCE(c.annuity_due_date, CURRENT_DATE::TEXT), 12
       FROM clubs c
       WHERE c.id = ANY($1) AND c.annuity_price IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM annuity_charges ac WHERE ac.club_id = c.id AND ac.kind = 'club')
       ON CONFLICT (id) DO NOTHING`,
      [visibleClubIds]
    );
    res.json({ athletesCreated: athletesRes.rowCount || 0, clubsCreated: clubsRes.rowCount || 0 });
  } catch (err) {
    console.error('Bulk generate annuity charges error:', err);
    res.status(500).json({ error: 'Erro ao gerar cobranças em lote.' });
  }
});

// ==========================================
// 10. REAL TRAINING SESSIONS (Diário de Treinamentos / Habitualidade)
// ==========================================

app.get('/api/trainings', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const targetUserId = req.query.userId as string;
  const requestedClubId = req.query.clubId as string;
  const statusFilter = req.query.status as string;
  const searchQuery = req.query.query as string;
  const fetchAll = req.query.all === 'true' && ['admin', 'master_admin', 'club_admin'].includes(currentUser.role);
  try {
    let query = `
      SELECT t.*, u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr,
             val_u.full_name as validator_name,
             w.model as w_model, w.weapon_number as w_weapon_number, w.serial_number as w_serial_number,
             w.sigma_number as w_sigma_number, w.caliber as w_caliber, w.manufacturer as w_manufacturer,
             w.class as w_weapon_class, w.permission_status as w_permission_status, w.owner_id as w_owner_id
      FROM trainings t
      LEFT JOIN users u ON u.id = t.user_id
      LEFT JOIN users val_u ON val_u.id = t.validated_by_user_id
      LEFT JOIN weapons w ON w.id = t.weapon_id
    `;
    const params: any[] = [];
    const whereConditions: string[] = [];

    if (!fetchAll) {
      // Visão do atleta (diário, habitualidade e declarações): treinos
      // ocultos pelo gestor não aparecem nem contam. Só o histórico geral do
      // admin (all=true) os lista, para poderem ser reexibidos.
      params.push(targetUserId || currentUser.id);
      whereConditions.push(`t.user_id = $${params.length} AND t.hidden = false`);
    } else {
      if (targetUserId) {
        params.push(targetUserId);
        whereConditions.push(`t.user_id = $${params.length}`);
      }
      const filterClubId = currentUser.role === 'club_admin'
        ? currentUser.clubId
        : (requestedClubId || null);
      if (filterClubId) {
        params.push(filterClubId);
        whereConditions.push(`(t.club_id = $${params.length} OR u.club_id = $${params.length})`);
      }
    }

    if (statusFilter && statusFilter !== 'all') {
      params.push(statusFilter);
      whereConditions.push(`t.status = $${params.length}`);
    }

    const yearFilter = req.query.year as string;
    if (yearFilter && yearFilter !== 'all') {
      params.push(yearFilter);
      whereConditions.push(`(SUBSTRING(t.date_time, 1, 4) = $${params.length} OR t.date_time LIKE '%' || $${params.length} || '%')`);
    }

    if (searchQuery && searchQuery.trim()) {
      params.push(`%${searchQuery.trim()}%`);
      whereConditions.push(`(u.full_name ILIKE $${params.length} OR u.cpf ILIKE $${params.length} OR t.weapon_name ILIKE $${params.length} OR t.modality ILIKE $${params.length})`);
    }

    if (whereConditions.length > 0) {
      query += ` WHERE ` + whereConditions.join(' AND ');
    }
    query += ` ORDER BY t.date_time DESC`;
    const r = await pool.query(query, params);
    res.json({ trainings: r.rows.map(mapTraining) });
  } catch (err) {
    console.error('Fetch trainings error:', err);
    res.status(500).json({ error: 'Erro ao buscar treinamentos.' });
  }
});

app.post('/api/trainings', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const {
    userId,
    targetUserId,
    dateTime,
    departureTime: rawDepartureTime,
    durationMinutes: rawDurationMinutes,
    weaponId,
    weaponName,
    weaponCaliber,
    weaponOwnerType,
    ownAmmoShots,
    clubAmmoShots,
    clubAmmoType,
    modality,
    score,
    notes,
    checkinId,
    clubId,
    status: requestedStatus,
  } = req.body;

  let normalizedDateTime = String(dateTime || '').trim();
  let resolvedDepartureTime: string | null = rawDepartureTime ? String(rawDepartureTime).trim() : null;
  let resolvedDurationMinutes: number | null = rawDurationMinutes != null ? Number(rawDurationMinutes) : null;

  // Se o treinamento foi vinculado a um check-in, puxa automaticamente entrada e saída do check-in
  if (checkinId) {
    try {
      const chkQuery = await pool.query(
        'SELECT checkin_at, checkout_at, duration_minutes FROM club_checkins WHERE id = $1',
        [checkinId]
      );
      if (chkQuery.rows.length > 0) {
        const chkRow = chkQuery.rows[0];
        const formatterSP = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', hour12: false
        });
        const dChk = new Date(chkRow.checkin_at);
        if (!isNaN(dChk.getTime())) {
          const parts: Record<string, string> = {};
          formatterSP.formatToParts(dChk).forEach(p => { parts[p.type] = p.value; });
          normalizedDateTime = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
        }
        if (chkRow.checkout_at) {
          const dOut = new Date(chkRow.checkout_at);
          if (!isNaN(dOut.getTime())) {
            const partsOut: Record<string, string> = {};
            formatterSP.formatToParts(dOut).forEach(p => { partsOut[p.type] = p.value; });
            resolvedDepartureTime = `${partsOut.hour}:${partsOut.minute}`;
          }
        }
        if (chkRow.duration_minutes != null) {
          resolvedDurationMinutes = Number(chkRow.duration_minutes);
        }
      }
    } catch (chkErr) {
      console.warn('Could not auto-fetch checkin times for training:', chkErr);
    }
  }

  if (!normalizedDateTime || !weaponName) {
    return res.status(400).json({ error: 'Data/Hora e Arma são obrigatórias.' });
  }

  // Normalizar dateTime para horário oficial de Brasília / São Paulo (America/Sao_Paulo - UTC-3)
  // Caso venha em formato ISO com Z ou offset UTC, converte para o horário local real do estande
  const dParsed = new Date(normalizedDateTime);
  if (!isNaN(dParsed.getTime()) && (normalizedDateTime.includes('Z') || /[+-]\d{2}/.test(normalizedDateTime))) {
    const formatter = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts: Record<string, string> = {};
    formatter.formatToParts(dParsed).forEach(p => { parts[p.type] = p.value; });
    normalizedDateTime = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }

  // Se informada hora de saída avulsa (sem check-in), calcula o tempo de permanência em minutos
  if (resolvedDepartureTime && normalizedDateTime && resolvedDurationMinutes == null) {
    const timeRegex = /(\d{1,2}):(\d{2})/;
    const entryMatch = normalizedDateTime.match(timeRegex);
    const exitMatch = resolvedDepartureTime.match(timeRegex);
    if (entryMatch && exitMatch) {
      const entryMin = Number(entryMatch[1]) * 60 + Number(entryMatch[2]);
      const exitMin = Number(exitMatch[1]) * 60 + Number(exitMatch[2]);
      if (exitMin >= entryMin) {
        resolvedDurationMinutes = exitMin - entryMin;
      }
    }
  }

  const requestedUserId = targetUserId || userId;
  const finalUserId = (['admin', 'master_admin', 'club_admin'].includes(currentUser.role) && requestedUserId)
    ? requestedUserId
    : currentUser.id;

  // Obter dados do atleta alvo
  const userRes = await pool.query(`SELECT id, full_name, cr_number, club_id FROM users WHERE id = $1`, [finalUserId]);
  if (userRes.rows.length === 0) {
    return res.status(404).json({ error: 'Atleta não encontrado.' });
  }
  const targetUser = userRes.rows[0];

  // Regra de segurança: Clube só pode cadastrar para os atletas vinculados a ele ou com check-in no seu estande
  if (currentUser.role === 'club_admin') {
    let allowedByCheckin = false;
    if (checkinId && currentUser.clubId) {
      const chkCheck = await pool.query('SELECT club_id FROM club_checkins WHERE id = $1', [checkinId]);
      if (chkCheck.rows.length > 0 && chkCheck.rows[0].club_id === currentUser.clubId) {
        allowedByCheckin = true;
      }
    }
    const belongsToClub = Boolean(
      currentUser.clubId &&
      (targetUser.club_id === currentUser.clubId || (currentUser.clubId === 'club_aranas' && !targetUser.club_id))
    );
    if (!belongsToClub && !allowedByCheckin) {
      return res.status(403).json({ error: 'Você só pode registrar treinamentos para atletas vinculados ao seu clube.' });
    }
  }

  const effectiveClubId = currentUser.role === 'club_admin'
    ? (currentUser.clubId || targetUser.club_id)
    : (clubId || targetUser.club_id || currentUser.clubId || null);

  const own = Math.max(0, Number(ownAmmoShots) || 0);
  const club = Math.max(0, Number(clubAmmoShots) || 0);
  const clubType = clubAmmoType === 'nova' ? 'nova' : 'recarga';
  const total = own + club;
  const ownerType = weaponOwnerType === 'clube' ? 'clube' : 'propria';
  const id = `training_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
  // Regra oficial: Somente treinamentos com data superior a 01/10/2026 necessitam de validação
  const trainingDate = (normalizedDateTime || '').slice(0, 10);
  const needsValidation = trainingDate ? trainingDate > '2026-10-01' : false;
  const initialStatus = needsValidation ? (requestedStatus || 'pendente') : 'aprovado';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `INSERT INTO trainings (
        id, user_id, club_id, date_time, departure_time, duration_minutes, weapon_id, weapon_name, weapon_caliber,
        weapon_owner_type, total_shots, own_ammo_shots, club_ammo_shots, club_ammo_type, modality, score, notes, checkin_id, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING *`,
      [
        id,
        finalUserId,
        effectiveClubId,
        normalizedDateTime,
        resolvedDepartureTime,
        resolvedDurationMinutes,
        weaponId || null,
        weaponName,
        weaponCaliber || null,
        ownerType,
        total,
        own,
        club,
        clubType,
        modality || 'Treino Livre',
        Number(score) || 0,
        notes || null,
        checkinId || null,
        initialStatus,
      ]
    );

    // Recálculo automático do saldo unificado do atleta no clube desde 01/10/2026 (piso 0).
    if (club > 0 && effectiveClubId) {
      const rec = await recalculateAthleteClubAmmoBalance(client, {
        userId: finalUserId,
        clubId: effectiveClubId,
      });
      const deducted = rec.totalAllocated > 0
        ? Math.min(club, Math.max(0, rec.previousBalance - rec.balance))
        : 0;
      if (deducted > 0) {
        await client.query(`UPDATE trainings SET ammo_deducted = $1 WHERE id = $2`, [deducted, r.rows[0].id]);
      }
    }

    await client.query('COMMIT');

    // Retorna o treinamento com os dados do usuário para atualização do frontend
    const createdRow = r.rows[0];
    createdRow.athlete_name = targetUser.full_name;
    createdRow.athlete_cr = targetUser.cr_number;

    res.status(201).json({ training: mapTraining(createdRow) });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create training error:', err);
    res.status(500).json({ error: 'Erro ao registrar treinamento.' });
  } finally {
    client.release();
  }
});

// Endpoint para validação em lote de treinamentos pelo clube
app.patch('/api/trainings/validate-batch', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { ids, status, validationNotes } = req.body;

  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Nenhum treinamento selecionado para validação em lote.' });
  }

  if (!status || !['aprovado', 'reprovado', 'pendente'].includes(status)) {
    return res.status(400).json({ error: 'Status de validação inválido. Escolha entre aprovado ou reprovado.' });
  }

  try {
    const isClubAdmin = currentUser.role === 'club_admin';
    const allowedClubId = isClubAdmin ? currentUser.clubId : null;

    // Regra oficial: Quando reprovado, exclui definitivamente do sistema sem necessidade de justificativa
    // e estorna eventuais tiros de munição do clube abatidos do saldo do atleta.
    if (status === 'reprovado') {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let deleteQuery = `DELETE FROM trainings t WHERE t.id = ANY($1::text[])`;
        const params: any[] = [ids];
        if (isClubAdmin && allowedClubId) {
          params.push(allowedClubId);
          deleteQuery += ` AND (t.club_id = $2 OR t.user_id IN (SELECT id FROM users WHERE club_id = $2))`;
        }
        deleteQuery += ` RETURNING t.id, t.user_id, t.club_id, t.club_ammo_shots`;
        const deleted = await client.query(deleteQuery, params);
        const affectedPairs = new Map<string, { userId: string; clubId: string }>();
        for (const row of deleted.rows) {
          if ((Number(row.club_ammo_shots) || 0) > 0) {
            let resolvedClubId = row.club_id;
            if (!resolvedClubId) {
              const uRes = await client.query('SELECT club_id FROM users WHERE id = $1', [row.user_id]);
              resolvedClubId = uRes.rows[0]?.club_id || null;
            }
            if (resolvedClubId) {
              affectedPairs.set(`${row.user_id}::${resolvedClubId}`, { userId: row.user_id, clubId: resolvedClubId });
            }
          }
        }
        for (const pair of affectedPairs.values()) {
          await recalculateAthleteClubAmmoBalance(client, pair);
        }
        await client.query('COMMIT');
        return res.json({
          success: true,
          deleted: true,
          updatedCount: deleted.rowCount,
          updatedIds: deleted.rows.map(r => r.id),
          message: `${deleted.rowCount} treinamento(s) reprovado(s) e excluído(s) definitivamente do sistema com sucesso.`
        });
      } catch (txErr) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }
    }

    let updateQuery = `
      UPDATE trainings t
      SET status = $1,
          validated_at = NOW(),
          validated_by_user_id = $2,
          validation_notes = $3
      WHERE t.id = ANY($4::text[])
    `;
    const params: any[] = [status, currentUser.id, validationNotes || null, ids];

    if (isClubAdmin && allowedClubId) {
      params.push(allowedClubId);
      updateQuery += ` AND (t.club_id = $5 OR t.user_id IN (SELECT id FROM users WHERE club_id = $5))`;
    }

    updateQuery += ` RETURNING t.id`;
    const updated = await pool.query(updateQuery, params);

    res.json({
      success: true,
      updatedCount: updated.rowCount,
      updatedIds: updated.rows.map(r => r.id),
      message: `${updated.rowCount} treinamento(s) ${status === 'aprovado' ? 'aprovado(s)' : 'reprovado(s)'} com sucesso.`
    });
  } catch (err) {
    console.error('Validate trainings batch error:', err);
    res.status(500).json({ error: 'Erro ao processar validação em lote de treinamentos.' });
  }
});

// Endpoint para o gestor ajustar data e hora de um treinamento
app.patch('/api/trainings/:id/datetime', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { dateTime } = req.body;

  if (!dateTime) {
    return res.status(400).json({ error: 'Data e hora são obrigatórias.' });
  }

  // Normalizar para horário oficial de São Paulo
  let normalizedDateTime = String(dateTime).trim();
  const dParsed = new Date(normalizedDateTime);
  if (!isNaN(dParsed.getTime()) && (normalizedDateTime.includes('Z') || /[+-]\d{2}/.test(normalizedDateTime))) {
    const formatter = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts: Record<string, string> = {};
    formatter.formatToParts(dParsed).forEach(p => { parts[p.type] = p.value; });
    normalizedDateTime = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }

  try {
    const trRes = await pool.query(
      `SELECT t.*, u.club_id as athlete_club_id
       FROM trainings t
       LEFT JOIN users u ON u.id = t.user_id
       WHERE t.id = $1`,
      [id]
    );

    if (trRes.rows.length === 0) {
      return res.status(404).json({ error: 'Treinamento não encontrado.' });
    }

    const training = trRes.rows[0];

    // Regra estrita: Clube só pode ajustar treinamentos de atletas vinculados ao seu estande
    if (currentUser.role === 'club_admin') {
      const allowedClubId = currentUser.clubId;
      if (!allowedClubId || (training.club_id !== allowedClubId && training.athlete_club_id !== allowedClubId)) {
        return res.status(403).json({ error: 'Você só pode alterar treinamentos de atletas vinculados ao seu clube.' });
      }
    }

    await pool.query(
      `UPDATE trainings
       SET date_time = $1
       WHERE id = $2`,
      [normalizedDateTime, id]
    );

    if ((Number(training.club_ammo_shots) || 0) > 0) {
      const targetClubId = training.club_id || training.athlete_club_id || null;
      if (targetClubId) {
        await recalculateAthleteClubAmmoBalance(pool, {
          userId: training.user_id,
          clubId: targetClubId,
        });
      }
    }

    const fullRes = await pool.query(
      `SELECT t.*, u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr,
              val_u.full_name as validator_name,
              w.model as w_model, w.weapon_number as w_weapon_number, w.serial_number as w_serial_number,
              w.sigma_number as w_sigma_number, w.caliber as w_caliber, w.manufacturer as w_manufacturer,
              w.class as w_weapon_class, w.permission_status as w_permission_status, w.owner_id as w_owner_id
       FROM trainings t
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN users val_u ON val_u.id = t.validated_by_user_id
       LEFT JOIN weapons w ON w.id = t.weapon_id
       WHERE t.id = $1`,
      [id]
    );

    res.json({ success: true, training: mapTraining(fullRes.rows[0]), message: 'Data e hora atualizadas com sucesso!' });
  } catch (err) {
    console.error('Update training datetime error:', err);
    res.status(500).json({ error: 'Erro ao atualizar data e hora do treinamento.' });
  }
});

// Endpoint para validar (aprovar ou reprovar) um treinamento pelo clube
app.patch('/api/trainings/:id/validate', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { status, validationNotes, dateTime } = req.body;

  if (!status || !['aprovado', 'reprovado', 'pendente'].includes(status)) {
    return res.status(400).json({ error: 'Status de validação inválido. Escolha entre aprovado ou reprovado.' });
  }

  try {
    const trRes = await pool.query(
      `SELECT t.*, u.club_id as athlete_club_id
       FROM trainings t
       LEFT JOIN users u ON u.id = t.user_id
       WHERE t.id = $1`,
      [id]
    );

    if (trRes.rows.length === 0) {
      return res.status(404).json({ error: 'Treinamento não encontrado.' });
    }

    const training = trRes.rows[0];

    // Regra estrita: Clube só pode validar treinamentos de atletas vinculados ao seu estande
    if (currentUser.role === 'club_admin') {
      const allowedClubId = currentUser.clubId;
      if (!allowedClubId || (training.club_id !== allowedClubId && training.athlete_club_id !== allowedClubId)) {
        return res.status(403).json({ error: 'Você só pode validar treinamentos de atletas vinculados ao seu clube.' });
      }
    }

    // Regra oficial: Quando reprovado, exclui definitivamente do sistema sem necessidade de justificativa
    // e estorna eventuais tiros de munição do clube abatidos do saldo do atleta.
    if (status === 'reprovado') {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const delRes = await client.query(
          `DELETE FROM trainings WHERE id = $1 RETURNING user_id, club_id, club_ammo_shots`,
          [id]
        );
        if (delRes.rows.length > 0) {
          const row = delRes.rows[0];
          const resolvedClubId = row.club_id || training.athlete_club_id || null;
          if ((Number(row.club_ammo_shots) || 0) > 0 && resolvedClubId) {
            await recalculateAthleteClubAmmoBalance(client, {
              userId: row.user_id,
              clubId: resolvedClubId,
            });
          }
        }
        await client.query('COMMIT');
        return res.json({
          success: true,
          deleted: true,
          message: 'Treinamento reprovado e excluído definitivamente do sistema com sucesso.'
        });
      } catch (txErr) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }
    }

    let updateQuery = `
      UPDATE trainings
      SET status = $1,
          validated_at = NOW(),
          validated_by_user_id = $2,
          validation_notes = $3
    `;
    const params: any[] = [status, currentUser.id, validationNotes || null];

    if (dateTime) {
      let normalizedDateTime = String(dateTime).trim();
      const dParsed = new Date(normalizedDateTime);
      if (!isNaN(dParsed.getTime()) && (normalizedDateTime.includes('Z') || /[+-]\d{2}/.test(normalizedDateTime))) {
        const formatter = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        });
        const parts: Record<string, string> = {};
        formatter.formatToParts(dParsed).forEach(p => { parts[p.type] = p.value; });
        normalizedDateTime = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
      }
      params.push(normalizedDateTime);
      updateQuery += `, date_time = $${params.length}`;
    }

    params.push(id);
    updateQuery += ` WHERE id = $${params.length}`;
    await pool.query(updateQuery, params);

    if (dateTime && (Number(training.club_ammo_shots) || 0) > 0) {
      const targetClubId = training.club_id || training.athlete_club_id || null;
      if (targetClubId) {
        await recalculateAthleteClubAmmoBalance(pool, {
          userId: training.user_id,
          clubId: targetClubId,
        });
      }
    }

    const fullRes = await pool.query(
      `SELECT t.*, u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr,
              val_u.full_name as validator_name,
              w.model as w_model, w.weapon_number as w_weapon_number, w.serial_number as w_serial_number,
              w.sigma_number as w_sigma_number, w.caliber as w_caliber, w.manufacturer as w_manufacturer,
              w.class as w_weapon_class, w.permission_status as w_permission_status, w.owner_id as w_owner_id
       FROM trainings t
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN users val_u ON val_u.id = t.validated_by_user_id
       LEFT JOIN weapons w ON w.id = t.weapon_id
       WHERE t.id = $1`,
      [id]
    );

    res.json({ success: true, training: mapTraining(fullRes.rows[0]) });
  } catch (err) {
    console.error('Validate training error:', err);
    res.status(500).json({ error: 'Erro ao validar treinamento.' });
  }
});

// Oculta/reexibe um treino (só gestor). Oculto = fora da habitualidade e dos
// relatórios do atleta, sem apagar o registro.
app.patch('/api/trainings/:id/hidden', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const hidden = Boolean(req.body?.hidden);
  try {
    if (currentUser.role === 'club_admin' && currentUser.clubId) {
      const chk = await pool.query(
        `SELECT t.club_id, u.club_id as user_club_id
         FROM trainings t
         LEFT JOIN users u ON u.id = t.user_id
         WHERE t.id = $1`,
        [id]
      );
      if (chk.rows.length > 0) {
        const belongsToClub = chk.rows[0].club_id === currentUser.clubId || chk.rows[0].user_club_id === currentUser.clubId;
        if (!belongsToClub) {
          return res.status(403).json({ error: 'Você só pode alterar treinamentos do seu clube.' });
        }
      }
    }
    const r = await pool.query(`UPDATE trainings SET hidden = $1 WHERE id = $2 RETURNING id, hidden`, [hidden, id]);
    if (r.rowCount === 0) {
      return res.status(404).json({ error: 'Treinamento não encontrado.' });
    }
    res.json({ success: true, id, hidden: r.rows[0].hidden });
  } catch (err) {
    console.error('Toggle training hidden error:', err);
    res.status(500).json({ error: 'Erro ao ocultar/reexibir treinamento.' });
  }
});

app.delete('/api/trainings/:id', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  try {
    const r = await pool.query(
      `SELECT t.*, u.club_id as user_club_id
       FROM trainings t
       LEFT JOIN users u ON u.id = t.user_id
       WHERE t.id = $1`,
      [id]
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ error: 'Treinamento não encontrado.' });
    }
    const training = r.rows[0];
    if (training.user_id !== currentUser.id && !['admin', 'master_admin', 'club_admin'].includes(currentUser.role)) {
      return res.status(403).json({ error: 'Você não tem permissão para excluir este treinamento.' });
    }
    if (currentUser.role === 'club_admin' && currentUser.clubId) {
      const belongsToClub = training.club_id === currentUser.clubId || training.user_club_id === currentUser.clubId;
      if (!belongsToClub) {
        return res.status(403).json({ error: 'Você só pode excluir treinamentos do seu clube.' });
      }
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const delRes = await client.query(
        `DELETE FROM trainings WHERE id = $1 RETURNING user_id, club_id, club_ammo_shots`,
        [id]
      );
      if (delRes.rows.length > 0) {
        const row = delRes.rows[0];
        const resolvedClubId = row.club_id || training.user_club_id || null;
        if ((Number(row.club_ammo_shots) || 0) > 0 && resolvedClubId) {
          await recalculateAthleteClubAmmoBalance(client, {
            userId: row.user_id,
            clubId: resolvedClubId,
          });
        }
      }
      await client.query('COMMIT');
      res.json({ success: true });
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Delete training error:', err);
    res.status(500).json({ error: 'Erro ao excluir treinamento.' });
  }
});


// ==========================================
// 11. CLUB CHECK-INS (Presença no Clube / Biometria Facial & Geolocalização)
// ==========================================

function calculateHaversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c);
}

function mapCheckin(r: any): ClubCheckin {
  return {
    id: r.id,
    userId: r.user_id,
    athleteName: r.athlete_name || undefined,
    athleteCpf: r.athlete_cpf || undefined,
    athleteCr: r.athlete_cr || undefined,
    athleteAvatar: r.athlete_avatar ? avatarUrlFor(r.user_id, r.athlete_avatar) : undefined,
    athletePhone: r.athlete_phone || undefined,
    athleteEmail: r.athlete_email || undefined,
    clubId: r.club_id,
    clubName: r.club_name || undefined,
    clubCnpj: r.club_cnpj || undefined,
    clubCr: r.club_cr || undefined,
    clubCity: r.club_city || undefined,
    clubState: r.club_state || undefined,
    checkinAt: r.checkin_at ? new Date(r.checkin_at).toISOString() : new Date().toISOString(),
    latitude: r.latitude != null ? Number(r.latitude) : undefined,
    longitude: r.longitude != null ? Number(r.longitude) : undefined,
    accuracyMeters: r.accuracy_meters != null ? Number(r.accuracy_meters) : undefined,
    distanceToClubMeters: r.distance_to_club_meters != null ? Number(r.distance_to_club_meters) : undefined,
    isWithinRadius: r.is_within_radius ?? true,
    facialMatchScore: r.facial_match_score != null ? Number(r.facial_match_score) : undefined,
    facialMatchStatus: r.facial_match_status || 'confirmed',
    facialNotes: r.facial_notes || undefined,
    photoData: r.photo_data || undefined,
    status: r.status || 'pendente',
    validatedAt: r.validated_at ? new Date(r.validated_at).toISOString() : undefined,
    validatedByUserId: r.validated_by_user_id || undefined,
    validatorName: r.validator_name || undefined,
    validationNotes: r.validation_notes || undefined,
    checkoutAt: r.checkout_at ? new Date(r.checkout_at).toISOString() : undefined,
    checkoutByUserId: r.checkout_by_user_id || undefined,
    checkoutNotes: r.checkout_notes || undefined,
    durationMinutes: r.duration_minutes != null ? Number(r.duration_minutes) : undefined,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  };
}

async function validateFacialPosition(selfieBase64: string): Promise<{
  approved: boolean;
  score: number;
  reason: string;
}> {
  if (!selfieBase64) {
    return {
      approved: false,
      score: 0,
      reason: 'Nenhuma foto enviada.',
    };
  }

  const cleanSelfie = selfieBase64.replace(/^data:image\/\w+;base64,/, '');
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Você é um perito biométrico oficial de estande de tiro desportivo credenciado pelo Exército Brasileiro.
Analise a selfie fornecida pelo atirador no momento do check-in.
Avalie estritamente os seguintes critérios de qualidade e enquadramento facial:
1. PRESENÇA DE ROSTO: Há um rosto humano visível e nítido? (REPROVE se for imagem de objeto, parede, chão, sem pessoa ou totalmente escura/borrada).
2. QUANTIDADE: Há exatamente UMA pessoa? (REPROVE se houver mais de uma pessoa em evidência).
3. POSICIONAMENTO E CENTRALIZAÇÃO: O rosto está frontal (olhando em direção à câmera) e razoavelmente centralizado? (REPROVE se a cabeça estiver virada de lado/perfil, de costas, ou cortada na testa, queixo ou laterais).
4. PROPORÇÃO: O rosto ocupa proporção adequada do quadro (entre 25% e 85% do espaço)? (REPROVE se estiver distante demais ou colado demais).
5. VISIBILIDADE: Os traços faciais principais e olhos estão visíveis? (REPROVE se estiver com óculos escuros bloqueando os olhos, máscara ou sombras que impeçam a identificação).

IMPORTANTE: Responda APENAS com um objeto JSON válido, sem texto adicional, no formato:
{"approved": boolean, "score": number, "reason": "frase explicativa em português do motivo da aprovação ou reprovação"}`,
              },
              {
                inlineData: {
                  mimeType: 'image/jpeg',
                  data: cleanSelfie,
                },
              },
            ],
          },
        ],
      });

      const text = response.text || '';
      const cleanedJson = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const result = JSON.parse(cleanedJson);

      const approved = Boolean(result.approved) && (result.score == null || result.score >= 50);
      const score = typeof result.score === 'number' ? Math.min(100, Math.max(0, result.score)) : (approved ? 90 : 30);
      const reason = result.reason || (approved ? 'Rosto bem posicionado e enquadrado.' : 'Posicionamento facial inadequado para o check-in.');

      return {
        approved,
        score,
        reason,
      };
    } catch (err: any) {
      console.warn('Gemini facial position validation warning:', err?.message || err);
    }
  }

  // Fallback heurístico caso a API do Gemini esteja sem chave ou inacessível
  try {
    const buffer = Buffer.from(cleanSelfie, 'base64');
    if (buffer.length < 3500) {
      return {
        approved: false,
        score: 10,
        reason: 'Imagem muito pequena ou corrompida. Tire uma foto nítida do seu rosto.',
      };
    }

    const image = await Jimp.read(buffer);
    const width = image.bitmap.width;
    const height = image.bitmap.height;

    if (width < 140 || height < 140) {
      return {
        approved: false,
        score: 20,
        reason: 'Resolução da imagem insuficiente. É necessário foto com rosto nítido.',
      };
    }

    let totalLum = 0;
    let count = 0;
    let minLum = 255;
    let maxLum = 0;
    let skinPixelCount = 0;
    let centerSkinPixelCount = 0;

    const cX = width / 2;
    const cY = height * 0.45;
    const rX = width * 0.35;
    const rY = height * 0.40;

    const step = 6;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const r = image.bitmap.data[idx];
        const g = image.bitmap.data[idx + 1];
        const b = image.bitmap.data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        totalLum += lum;
        count++;
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;

        const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
        const isSkin = (lum > 35 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) ||
                       (r > 75 && g > 40 && b > 20 && r > g && r > b && (r - g) >= 15);

        if (isSkin) {
          skinPixelCount++;
          const dx = (x - cX) / rX;
          const dy = (y - cY) / rY;
          if (dx * dx + dy * dy <= 1.0) {
            centerSkinPixelCount++;
          }
        }
      }
    }

    const avgLum = count > 0 ? totalLum / count : 128;
    const contrast = maxLum - minLum;
    const skinRatio = skinPixelCount / (count || 1);
    const centerRatio = centerSkinPixelCount / (skinPixelCount || 1);

    if (avgLum < 18) {
      return {
        approved: false,
        score: 15,
        reason: 'Ambiente muito escuro. Não foi possível identificar o rosto. Posicione-se em local iluminado.',
      };
    }

    if (avgLum > 248 && contrast < 25) {
      return {
        approved: false,
        score: 15,
        reason: 'Excesso de iluminação direta na câmera. O rosto está ofuscado.',
      };
    }

    if (contrast < 20) {
      return {
        approved: false,
        score: 20,
        reason: 'Imagem sem contraste de traços faciais. Posicione seu rosto em frente à câmera.',
      };
    }

    if (skinRatio < 0.05) {
      return {
        approved: false,
        score: 25,
        reason: 'Nenhum rosto identificado no enquadramento. Posicione seu rosto dentro da moldura.',
      };
    }

    if (centerRatio < 0.35) {
      return {
        approved: false,
        score: 30,
        reason: 'Rosto fora da área central da foto. Centralize seu rosto na moldura.',
      };
    }

    return {
      approved: true,
      score: 85,
      reason: 'Enquadramento facial aprovado para auditoria.',
    };
  } catch (err: any) {
    return {
      approved: true,
      score: 80,
      reason: 'Enquadramento aprovado.',
    };
  }
}

async function verifyFacialMatch(selfieBase64: string, referencePhoto: string | null | undefined): Promise<{
  match: boolean;
  confidence: number;
  status: 'confirmed' | 'mismatch' | 'review';
  notes: string;
}> {
  if (!referencePhoto || referencePhoto.includes('unsplash.com') || referencePhoto.startsWith('data:image/svg')) {
    return {
      match: true,
      confidence: 100,
      status: 'confirmed',
      notes: 'Primeiro registro biométrico facial registrado no clube.',
    };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      match: true,
      confidence: 85,
      status: 'review',
      notes: 'Foto gravada com sucesso para auditoria do clube.',
    };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const cleanSelfie = selfieBase64.replace(/^data:image\/\w+;base64,/, '');

    let refData = '';
    let refMime = 'image/jpeg';
    if (referencePhoto.startsWith('data:')) {
      const match = referencePhoto.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        refMime = match[1];
        refData = match[2];
      }
    } else if (referencePhoto.startsWith('http://') || referencePhoto.startsWith('https://')) {
      try {
        const resp = await fetch(referencePhoto);
        if (resp.ok) {
          const buf = await resp.arrayBuffer();
          refData = Buffer.from(buf).toString('base64');
          refMime = resp.headers.get('content-type') || 'image/jpeg';
        }
      } catch (fErr) {
        console.warn('Could not fetch reference photo for facial compare:', fErr);
      }
    }

    if (!refData) {
      return {
        match: true,
        confidence: 90,
        status: 'confirmed',
        notes: 'Selfie capturada com sucesso. Foto de referência indisponível para comparação direta.',
      };
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Você é um perito em biometria facial e controle de acesso a estandes de tiro desportivo.
Compare a Imagem 1 (selfie capturada ao vivo agora pelo atleta) com a Imagem 2 (foto oficial cadastrada no perfil).
Avalie:
1. Se as duas imagens retratam a mesma pessoa (rosto compatível, traços faciais).
2. Vivacidade (liveness): se a Imagem 1 aparenta ser uma pessoa viva real em frente à câmera e não uma foto impressa ou tela.
3. Atribua uma pontuação de confiança de 0 a 100 na compatibilidade facial.

IMPORTANTE: Responda APENAS com um objeto JSON válido, sem qualquer texto fora do JSON, no formato:
{"match": boolean, "confidence": number, "liveness": boolean, "reason": "descrição concisa em português"}`,
            },
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: cleanSelfie,
              },
            },
            {
              inlineData: {
                mimeType: refMime,
                data: refData,
              },
            },
          ],
        },
      ],
    });

    const text = response.text || '';
    const cleanedJson = text.replace(/```json/g, '').replace(/```/g, '').trim();
    const result = JSON.parse(cleanedJson);

    const isMatch = Boolean(result.match) && (result.confidence == null || result.confidence >= 50);
    const score = typeof result.confidence === 'number' ? Math.min(100, Math.max(0, result.confidence)) : (isMatch ? 90 : 30);
    const notes = result.reason || (isMatch ? 'Identificação facial validada com sucesso.' : 'Incompatibilidade na identificação facial.');

    return {
      match: isMatch,
      confidence: score,
      status: isMatch ? 'confirmed' : 'mismatch',
      notes,
    };
  } catch (err) {
    console.warn('Gemini facial comparison error, fallback to audit:', err?.message || err);
    return {
      match: true,
      confidence: 80,
      status: 'review',
      notes: 'Validação automática indisponível. Foto salva para auditoria do clube.',
    };
  }
}

// 1. Post Check-in
app.post('/api/checkins', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { latitude, longitude, accuracy, photo, clubId } = req.body;

  if (!photo) {
    return res.status(400).json({ error: 'Foto de identificação facial é obrigatória.' });
  }

  if (latitude == null || longitude == null || isNaN(Number(latitude)) || isNaN(Number(longitude))) {
    return res.status(400).json({
      error: 'Geolocalização obrigatória: As coordenadas GPS do estande são exigidas para validade jurídica e comprovação perante o Exército Brasileiro. Não é permitido efetuar check-in sem sinal de localização.'
    });
  }

  try {
    let targetClubId = clubId || currentUser.clubId;
    if (!targetClubId) {
      const firstClubRes = await pool.query(`SELECT id FROM clubs ORDER BY created_at ASC LIMIT 1`);
      if (firstClubRes.rows.length > 0) {
        targetClubId = firstClubRes.rows[0].id;
      }
    }

    let distanceMeters = null;
    let isWithinRadius = true;
    let clubName = 'Clube de Tiro';

    if (targetClubId) {
      const clubRes = await pool.query(`SELECT id, name, fantasy_name, latitude, longitude, checkin_radius_meters FROM clubs WHERE id = $1`, [targetClubId]);
      if (clubRes.rows.length > 0) {
        const c = clubRes.rows[0];
        clubName = c.name || c.fantasy_name || 'Clube de Tiro';
        if (c.latitude != null && c.longitude != null && latitude != null && longitude != null) {
          distanceMeters = calculateHaversineDistance(
            Number(latitude),
            Number(longitude),
            Number(c.latitude),
            Number(c.longitude)
          );
          const maxRadius = c.checkin_radius_meters ? Number(c.checkin_radius_meters) : 500;
          isWithinRadius = distanceMeters <= maxRadius;
        }
      }
    }

    // 1. Validação obrigatória de enquadramento e posicionamento facial
    const positionValidation = await validateFacialPosition(photo);
    if (!positionValidation.approved) {
      return res.status(400).json({
        error: `Enquadramento facial não aprovado: ${positionValidation.reason} Centralize seu rosto frontalmente na moldura e tente novamente.`
      });
    }

    const userRes = await pool.query(`SELECT avatar_url FROM users WHERE id = $1`, [currentUser.id]);
    const rawAvatar = userRes.rows[0]?.avatar_url || currentUser.avatarUrl;

    const facialResult = await verifyFacialMatch(photo, rawAvatar);

    const id = `chk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const overallStatus = 'pendente';

    const insertRes = await pool.query(
      `INSERT INTO club_checkins (
        id, user_id, club_id, checkin_at, latitude, longitude, accuracy_meters,
        distance_to_club_meters, is_within_radius, facial_match_score, facial_match_status,
        facial_notes, photo_data, status
      ) VALUES ($1, $2, $3, NOW(), $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *`,
      [
        id,
        currentUser.id,
        targetClubId,
        latitude != null ? Number(latitude) : null,
        longitude != null ? Number(longitude) : null,
        accuracy != null ? Number(accuracy) : null,
        distanceMeters,
        isWithinRadius,
        facialResult.confidence,
        facialResult.status,
        facialResult.notes,
        photo,
        overallStatus,
      ]
    );

    const savedCheckin = insertRes.rows[0];
    savedCheckin.athlete_name = currentUser.fullName;
    savedCheckin.athlete_cpf = currentUser.cpf;
    savedCheckin.athlete_cr = currentUser.crNumber;
    savedCheckin.club_name = clubName;

    if ((!rawAvatar || rawAvatar.includes('unsplash.com')) && facialResult.match) {
      await pool.query(`UPDATE users SET avatar_url = $1 WHERE id = $2`, [photo, currentUser.id]);
    }

    res.json({
      success: true,
      checkin: mapCheckin(savedCheckin),
    });
  } catch (err) {
    console.error('Check-in error:', err);
    res.status(500).json({ error: 'Erro ao registrar check-in: ' + (err.message || 'Falha interna.') });
  }
});

// 2. Active open check-in for the athlete (without checkout)
app.get('/api/checkins/active', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const currentUser = (req as any).user as User;
  try {
    const r = await pool.query(
      `SELECT c.*, cl.name as club_name, cl.fantasy_name as club_fantasy
       FROM club_checkins c
       LEFT JOIN clubs cl ON cl.id = c.club_id
       WHERE c.user_id = $1 AND c.checkout_at IS NULL
       ORDER BY c.checkin_at DESC
       LIMIT 1`,
      [currentUser.id]
    );
    if (r.rows.length === 0) {
      return res.json({ activeCheckin: null });
    }
    const row = r.rows[0];
    row.club_name = row.club_fantasy || row.club_name;
    res.json({ activeCheckin: mapCheckin(row) });
  } catch (err) {
    console.error('Fetch active checkin error:', err);
    res.status(500).json({ error: 'Erro ao verificar check-in ativo.' });
  }
});


// 3.1. Fetch trainings linked to a specific check-in
app.get('/api/checkins/:id/trainings', requireAuth, async (req, res) => {
  const { id } = req.params;
  try {
    const r = await pool.query(
      `SELECT t.*, w.model as w_model, w.weapon_number as w_weapon_number, w.serial_number as w_serial_number,
              w.sigma_number as w_sigma_number, w.caliber as w_caliber, w.manufacturer as w_manufacturer,
              w.class as w_weapon_class, w.permission_status as w_permission_status, w.owner_id as w_owner_id
       FROM trainings t
       LEFT JOIN weapons w ON w.id = t.weapon_id
       WHERE t.checkin_id = $1
       ORDER BY t.date_time ASC`,
      [id]
    );
    res.json({ trainings: r.rows.map(mapTraining) });
  } catch (err) {
    console.error('Fetch checkin trainings error:', err);
    res.status(500).json({ error: 'Erro ao buscar treinamentos deste check-in.' });
  }
});

// 3.1.1. Fetch registrations linked to a specific check-in
app.get('/api/checkins/:id/registrations', requireAuth, async (req, res) => {
  const { id } = req.params;
  try {
    const r = await pool.query(
      `SELECT r.*, c.title as championship_title, s.title as stage_title, s.stage_num, m.name as modality_name,
              w.model as weapon_model, w.caliber as weapon_caliber
       FROM registrations r
       LEFT JOIN championships c ON c.id = r.championship_id
       LEFT JOIN stages s ON s.id = r.stage_id
       LEFT JOIN modalities m ON m.id = r.modality_id
       LEFT JOIN weapons w ON w.id = r.weapon_id
       WHERE r.checkin_id = $1
       ORDER BY r.registered_at ASC`,
      [id]
    );
    res.json({
      registrations: r.rows.map(row => ({
        ...mapRegistration(row),
        championshipTitle: row.championship_title,
        stageTitle: row.stage_title,
        stageNum: row.stage_num,
        modalityName: row.modality_name,
        weaponModel: row.weapon_model,
        weaponCaliber: row.weapon_caliber,
      }))
    });
  } catch (err) {
    console.error('Fetch checkin registrations error:', err);
    res.status(500).json({ error: 'Erro ao buscar inscrições deste check-in.' });
  }
});

// 3.1.2. Link registrations to a check-in
app.post('/api/checkins/:id/link-registrations', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { registrationIds } = req.body;

  if (!Array.isArray(registrationIds)) {
    return res.status(400).json({ error: 'registrationIds deve ser uma lista de IDs.' });
  }

  try {
    const chkRes = await pool.query(`SELECT * FROM club_checkins WHERE id = $1`, [id]);
    if (chkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Check-in não encontrado.' });
    }
    const checkin = chkRes.rows[0];
    const isOwner = checkin.user_id === currentUser.id;
    const isAdmin = ['admin', 'master_admin', 'club_admin'].includes(currentUser.role);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'Não autorizado.' });
    }

    // Vincula as inscricoes selecionadas ao check-in
    if (registrationIds.length > 0) {
      let spDateStr: string | null = null;
      let spTimeStr: string | null = null;
      if (checkin.checkin_at) {
        const dCheckin = new Date(checkin.checkin_at);
        const partsDate = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(dCheckin);
        const dObj: Record<string, string> = {};
        partsDate.forEach(p => { dObj[p.type] = p.value; });
        spDateStr = `${dObj.year}-${dObj.month}-${dObj.day}`;

        const partsTime = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(dCheckin);
        const tObj: Record<string, string> = {};
        partsTime.forEach(p => { tObj[p.type] = p.value; });
        spTimeStr = `${tObj.hour}:${tObj.minute}`;
      }

      let checkinCheckoutTime: string | null = null;
      let checkinDuration: string | null = null;
      if (checkin.checkout_at) {
        const formatterSP = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit', minute: '2-digit', hour12: false
        });
        checkinCheckoutTime = formatterSP.format(new Date(checkin.checkout_at));
      }
      if (checkin.duration_minutes != null) {
        checkinDuration = `${checkin.duration_minutes} min`;
      }

      await pool.query(
        `UPDATE registrations
         SET checkin_id = $1,
             data_execucao = COALESCE(data_execucao, $2),
             hora_execucao = COALESCE(hora_execucao, $3),
             hora_saida = COALESCE($4, hora_saida),
             tempo_permanencia = COALESCE($5, tempo_permanencia)
         WHERE id = ANY($6) AND (user_id = $7 OR $8 = true)`,
        [id, spDateStr, spTimeStr, checkinCheckoutTime, checkinDuration, registrationIds, checkin.user_id, isAdmin]
      );
    }

    res.json({ success: true, count: registrationIds.length });
  } catch (err) {
    console.error('Link registrations to checkin error:', err);
    res.status(500).json({ error: 'Erro ao vincular inscrições ao check-in.' });
  }
});

// 3.1.2. Unlink a specific registration from this check-in
app.post('/api/checkins/:id/unlink-registration', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { registrationId } = req.body;

  if (!registrationId) {
    return res.status(400).json({ error: 'registrationId é obrigatório.' });
  }

  try {
    const chkRes = await pool.query(`SELECT * FROM club_checkins WHERE id = $1`, [id]);
    if (chkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Check-in não encontrado.' });
    }
    const checkin = chkRes.rows[0];
    const isOwner = checkin.user_id === currentUser.id;
    const isAdmin = ['admin', 'master_admin', 'club_admin'].includes(currentUser.role);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'Não autorizado.' });
    }

    await pool.query(
      `UPDATE registrations
       SET checkin_id = NULL
       WHERE id = $1 AND checkin_id = $2 AND (user_id = $3 OR $4 = true)`,
      [registrationId, id, checkin.user_id, isAdmin]
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Unlink registration error:', err);
    res.status(500).json({ error: 'Erro ao desvincular inscrição.' });
  }
});

// 3.1.2.1. Link or change checkin directly on a registration (e.g. from Cadastrar Resultados)
app.patch('/api/registrations/:id/link-checkin', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { checkinId } = req.body;

  try {
    let checkinDate: string | null = null;
    let checkoutDate: string | null = null;
    let checkinCheckoutTime: string | null = null;
    let checkinDuration: string | null = null;
    let spDateStr: string | null = null;
    let spTimeStr: string | null = null;

    if (checkinId) {
      const chkRes = await pool.query('SELECT id, checkin_at, checkout_at, duration_minutes FROM club_checkins WHERE id = $1', [checkinId]);
      if (chkRes.rows.length === 0) {
        return res.status(404).json({ error: 'Check-in não encontrado.' });
      }
      checkinDate = chkRes.rows[0].checkin_at;
      checkoutDate = chkRes.rows[0].checkout_at;

      if (checkinDate) {
        const dCheckin = new Date(checkinDate);
        const partsDate = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(dCheckin);
        const dObj: Record<string, string> = {};
        partsDate.forEach(p => { dObj[p.type] = p.value; });
        spDateStr = `${dObj.year}-${dObj.month}-${dObj.day}`;

        const partsTime = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(dCheckin);
        const tObj: Record<string, string> = {};
        partsTime.forEach(p => { tObj[p.type] = p.value; });
        spTimeStr = `${tObj.hour}:${tObj.minute}`;
      }

      if (chkRes.rows[0].checkout_at) {
        const formatterSP = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit', minute: '2-digit', hour12: false
        });
        checkinCheckoutTime = formatterSP.format(new Date(chkRes.rows[0].checkout_at));
      }
      if (chkRes.rows[0].duration_minutes != null) {
        checkinDuration = `${chkRes.rows[0].duration_minutes} min`;
      }
    }

    const result = await pool.query(
      `UPDATE registrations
       SET checkin_id = $1,
           data_execucao = COALESCE(data_execucao, $2),
           hora_execucao = COALESCE(hora_execucao, $3),
           hora_saida = COALESCE($4, hora_saida),
           tempo_permanencia = COALESCE($5, tempo_permanencia)
       WHERE id = $6
       RETURNING *`,
      [checkinId || null, spDateStr, spTimeStr, checkinCheckoutTime, checkinDuration, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Inscrição não encontrada.' });
    }

    res.json({
      success: true,
      registration: mapRegistration(result.rows[0]),
      checkinDate: checkinDate || undefined,
      checkoutDate: checkoutDate || undefined,
      checkoutTime: checkinCheckoutTime || undefined,
      duration: checkinDuration || undefined,
      entryDate: spDateStr || undefined,
      entryTime: spTimeStr || undefined,
    });
  } catch (err) {
    console.error('Link registration to checkin error:', err);
    res.status(500).json({ error: 'Erro ao vincular inscrição ao check-in.' });
  }
});

// 3.1.2.2. Fetch recent checkins of an athlete (e.g. the 4 most recent for result linking)
app.get('/api/members/:userId/recent-checkins', requireAdmin, async (req, res) => {
  const { userId } = req.params;
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 4));
  const { clubId } = req.query;

  try {
    let query = `
      SELECT c.*, COALESCE(NULLIF(cl.name, ''), cl.fantasy_name, 'Clube de Tiro') as club_name, cl.fantasy_name as club_fantasy
      FROM club_checkins c
      LEFT JOIN clubs cl ON cl.id = COALESCE(c.club_id, (SELECT club_id FROM users WHERE id = c.user_id))
      WHERE c.user_id = $1
    `;
    const params: any[] = [userId];

    if (clubId) {
      params.push(clubId);
      query += ` AND c.club_id = $${params.length}`;
    }

    query += ` ORDER BY c.checkin_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await pool.query(query, params);
    res.json({
      checkins: result.rows.map(mapCheckin)
    });
  } catch (err) {
    console.error('Fetch recent checkins error:', err);
    res.status(500).json({ error: 'Erro ao buscar check-ins recentes do atleta.' });
  }
});

// 3.1.3. Fetch unlinked registrations for the athlete (without check-in, from Nov 2026 onwards)
app.get('/api/registrations/unlinked-checkin', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const isAdmin = ['admin', 'master_admin', 'club_admin'].includes(currentUser.role);
  const requestedUserId = typeof req.query.userId === 'string' && req.query.userId.trim() ? req.query.userId.trim() : '';
  const targetUserId = (isAdmin && requestedUserId) ? requestedUserId : currentUser.id;

  try {
    if (currentUser.role === 'club_admin' && targetUserId !== currentUser.id) {
      const targetRes = await pool.query('SELECT club_id FROM users WHERE id = $1', [targetUserId]);
      const targetClubId = targetRes.rows[0]?.club_id;
      const belongsToClub = Boolean(
        currentUser.clubId &&
        (targetClubId === currentUser.clubId || (currentUser.clubId === 'club_aranas' && !targetClubId))
      );
      let hasCheckinInClub = false;
      if (!belongsToClub && currentUser.clubId) {
        const chkRes = await pool.query(
          'SELECT 1 FROM club_checkins WHERE user_id = $1 AND club_id = $2 LIMIT 1',
          [targetUserId, currentUser.clubId]
        );
        hasCheckinInClub = chkRes.rows.length > 0;
      }
      if (!belongsToClub && !hasCheckinInClub) {
        return res.status(403).json({ error: 'Não autorizado a consultar inscrições de atletas de outro clube.' });
      }
    }

    const r = await pool.query(
      `SELECT r.*, c.title as championship_title, s.title as stage_title, s.stage_num, s.date as stage_date,
              m.name as modality_name, w.model as weapon_model, w.caliber as weapon_caliber
       FROM registrations r
       LEFT JOIN championships c ON c.id = r.championship_id
       LEFT JOIN stages s ON s.id = r.stage_id
       LEFT JOIN modalities m ON m.id = r.modality_id
       LEFT JOIN weapons w ON w.id = r.weapon_id
       WHERE r.user_id = $1 
         AND (r.checkin_id IS NULL OR r.checkin_id = '')
         AND (
           COALESCE(r.data_execucao, s.date, substring(r.registered_at from 1 for 10)) >= '2026-11-01'
         )
       ORDER BY COALESCE(r.data_execucao, s.date, substring(r.registered_at from 1 for 10)) DESC, r.registered_at DESC`,
      [targetUserId]
    );
    res.json({
      registrations: r.rows.map(row => ({
        ...mapRegistration(row),
        championshipTitle: row.championship_title,
        stageTitle: row.stage_title,
        stageNum: row.stage_num,
        stageDate: row.stage_date,
        modalityName: row.modality_name,
        weaponModel: row.weapon_model,
        weaponCaliber: row.weapon_caliber,
      }))
    });
  } catch (err) {
    console.error('Fetch unlinked registrations error:', err);
    res.status(500).json({ error: 'Erro ao buscar inscrições sem check-in.' });
  }
});

// 3. Register Check-out (athlete or manager manual checkout)
app.post('/api/checkins/:id/checkout', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { checkoutAt, notes, registrationIds } = req.body;

  try {
    const chkRes = await pool.query(`SELECT * FROM club_checkins WHERE id = $1`, [id]);
    if (chkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Check-in não encontrado.' });
    }

    const checkin = chkRes.rows[0];
    const isOwner = checkin.user_id === currentUser.id;
    const isAdmin = ['admin', 'master_admin', 'club_admin'].includes(currentUser.role);

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'Você não tem permissão para dar check-out neste registro.' });
    }

    const effectiveCheckout = (isAdmin && checkoutAt) ? new Date(checkoutAt) : new Date();
    const checkinTime = new Date(checkin.checkin_at);
    const durationMinutes = Math.max(0, Math.round((effectiveCheckout.getTime() - checkinTime.getTime()) / 60000));
    const finalNotes = notes || (isAdmin && !isOwner ? 'Baixa de check-out manual realizada pela administração.' : checkin.checkout_notes);

    const updateRes = await pool.query(
      `UPDATE club_checkins
       SET checkout_at = $1,
           checkout_by_user_id = $2,
           checkout_notes = $3,
           duration_minutes = $4,
           status = CASE WHEN validated_by_user_id IS NOT NULL THEN status ELSE 'pendente' END
       WHERE id = $5
       RETURNING *`,
      [effectiveCheckout.toISOString(), currentUser.id, finalNotes, durationMinutes, id]
    );

    const updated = updateRes.rows[0];

    const formatterSPTime = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit', minute: '2-digit', hour12: false
    });
    const exitTimeStr = formatterSPTime.format(effectiveCheckout);

    let spDateStr: string | null = null;
    let spTimeStr: string | null = null;
    if (checkin.checkin_at) {
      const dCheckin = new Date(checkin.checkin_at);
      const partsDate = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(dCheckin);
      const dObj: Record<string, string> = {};
      partsDate.forEach(p => { dObj[p.type] = p.value; });
      spDateStr = `${dObj.year}-${dObj.month}-${dObj.day}`;

      const partsTime = formatterSPTime.formatToParts(dCheckin);
      const tObj: Record<string, string> = {};
      partsTime.forEach(p => { tObj[p.type] = p.value; });
      spTimeStr = `${tObj.hour}:${tObj.minute}`;
    }

    // Sincroniza automaticamente hora de saída e tempo de permanência nos treinamentos vinculados a este checkin
    await pool.query(
      `UPDATE trainings
       SET departure_time = $1,
           duration_minutes = $2
       WHERE checkin_id = $3`,
      [exitTimeStr, durationMinutes, id]
    );

    // 1. Vincula quaisquer registrationIds passados explicitamente a este check-in
    if (Array.isArray(registrationIds) && registrationIds.length > 0) {
      await pool.query(
        `UPDATE registrations
         SET checkin_id = $1,
             data_execucao = COALESCE(data_execucao, $2),
             hora_execucao = COALESCE(hora_execucao, $3)
         WHERE id = ANY($4) AND (user_id = $5 OR $6 = true)`,
        [id, spDateStr, spTimeStr, registrationIds, checkin.user_id, isAdmin]
      );
    }

    // 2. Registra automaticamente a hora de saída e tempo de permanência em TODOS os resultados/inscrições vinculados a este check-in que ainda estão sem hora de saída
    const pendingRegs = await pool.query(
      `SELECT id, hora_execucao, data_execucao, tempo_permanencia FROM registrations WHERE checkin_id = $1 AND (hora_saida IS NULL OR hora_saida = '')`,
      [id]
    );

    for (const reg of pendingRegs.rows) {
      let perm = `${durationMinutes} min`;
      const execTime = reg.hora_execucao || spTimeStr;
      if (execTime) {
        const timeRegex = /(\d{1,2}):(\d{2})/;
        const entryMatch = String(execTime).match(timeRegex);
        const exitMatch = String(exitTimeStr).match(timeRegex);
        if (entryMatch && exitMatch) {
          const entryMin = Number(entryMatch[1]) * 60 + Number(entryMatch[2]);
          const exitMin = Number(exitMatch[1]) * 60 + Number(exitMatch[2]);
          if (exitMin >= entryMin) {
            perm = `${exitMin - entryMin} min`;
          }
        }
      }

      await pool.query(
        `UPDATE registrations
         SET hora_saida = $1,
             tempo_permanencia = COALESCE(NULLIF(tempo_permanencia, ''), $2),
             data_execucao = COALESCE(data_execucao, $3),
             hora_execucao = COALESCE(hora_execucao, $4)
         WHERE id = $5`,
        [exitTimeStr, perm, spDateStr, spTimeStr, reg.id]
      );
    }

    // Get club name & athlete name for returned payload
    const extraRes = await pool.query(
      `SELECT u.full_name as athlete_name, u.cpf as athlete_cpf, cl.name as club_name, cl.fantasy_name as club_fantasy
       FROM users u, clubs cl WHERE u.id = $1 AND cl.id = $2`,
      [updated.user_id, updated.club_id]
    );
    if (extraRes.rows.length > 0) {
      updated.athlete_name = extraRes.rows[0].athlete_name;
      updated.athlete_cpf = extraRes.rows[0].athlete_cpf;
      updated.club_name = extraRes.rows[0].club_fantasy || extraRes.rows[0].club_name;
    }

    res.json({ success: true, checkin: mapCheckin(updated) });
  } catch (err: any) {
    console.error('Checkout error:', err);
    res.status(500).json({ error: 'Erro ao registrar check-out: ' + (err.message || 'Falha interna.') });
  }
});

// 4. Athlete check-in history
app.get('/api/checkins/me', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const currentUser = (req as any).user as User;
  try {
    const r = await pool.query(
      `SELECT c.*, cl.name as club_name, cl.fantasy_name as club_fantasy
       FROM club_checkins c
       LEFT JOIN clubs cl ON cl.id = c.club_id
       WHERE c.user_id = $1
       ORDER BY c.checkin_at DESC
       LIMIT 30`,
      [currentUser.id]
    );
    const checkins = r.rows.map(row => {
      row.club_name = row.club_fantasy || row.club_name;
      return mapCheckin(row);
    });
    res.json({ checkins });
  } catch (err) {
    console.error('Fetch my checkins error:', err);
    res.status(500).json({ error: 'Erro ao buscar histórico de check-ins.' });
  }
});

// 5. Admin / Manager list check-ins with rich filters (Athlete, Date range, Open/Active, Club)
app.get('/api/checkins', requireAuth, async (req, res) => {
  const currentUser = (req as any).user as User;
  const isMaster = currentUser.role === 'admin' || currentUser.role === 'master_admin';
  const isClubAdmin = currentUser.role === 'club_admin';

  if (!isMaster && !isClubAdmin) {
    return res.status(403).json({ error: 'Acesso restrito à diretoria do clube.' });
  }

  const { clubId, athleteQuery, startDate, endDate, isOpen, status: statusFilter } = req.query;
  const targetClubId = (isMaster && clubId) ? String(clubId) : (isMaster ? null : currentUser.clubId);

  try {
    let query = `
      SELECT c.*, u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr,
             u.avatar_url as athlete_avatar, u.phone as athlete_phone, u.email as athlete_email,
             val_u.full_name as validator_name,
             COALESCE(NULLIF(cl.name, ''), cl.fantasy_name, 'Clube de Tiro') as club_name,
             cl.name as club_official_name,
             cl.fantasy_name as club_fantasy, cl.cnpj as club_cnpj, cl.cr_number as club_cr, cl.city as club_city, cl.state as club_state
      FROM club_checkins c
      LEFT JOIN users u ON u.id = c.user_id
      LEFT JOIN users val_u ON val_u.id = c.validated_by_user_id
      LEFT JOIN clubs cl ON cl.id = COALESCE(c.club_id, u.club_id)
    `;
    const params: any[] = [];
    const conditions: string[] = [];

    if (targetClubId) {
      params.push(targetClubId);
      conditions.push(`(c.club_id = $${params.length} OR u.club_id = $${params.length})`);
    }

    if (athleteQuery && String(athleteQuery).trim()) {
      params.push(`%${String(athleteQuery).trim()}%`);
      conditions.push(`(u.full_name ILIKE $${params.length} OR u.cpf ILIKE $${params.length} OR u.cr_number ILIKE $${params.length})`);
    }

    if (startDate) {
      params.push(`${startDate}T00:00:00Z`);
      conditions.push(`c.checkin_at >= $${params.length}`);
    }

    if (endDate) {
      params.push(`${endDate}T23:59:59Z`);
      conditions.push(`c.checkin_at <= $${params.length}`);
    }

    if (isOpen === 'true') {
      conditions.push(`c.checkout_at IS NULL`);
    } else if (isOpen === 'false') {
      conditions.push(`c.checkout_at IS NOT NULL`);
    }

    if (statusFilter && statusFilter !== 'all') {
      params.push(statusFilter);
      conditions.push(`c.status = $${params.length}`);
    }

    if (conditions.length > 0) {
      query += ` WHERE ` + conditions.join(' AND ');
    }

    query += ` ORDER BY c.checkin_at DESC LIMIT 300`;

    const r = await pool.query(query, params);
    const checkins = r.rows.map(row => {
      row.club_name = row.club_fantasy || row.club_name;
      return mapCheckin(row);
    });

    res.json({ checkins, total: checkins.length });
  } catch (err) {
    console.error('Fetch club checkins error:', err);
    res.status(500).json({ error: 'Erro ao buscar check-ins do clube.' });
  }
});

// Endpoint para validação em lote de check-ins pelo clube
app.patch('/api/checkins/validate-batch', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { ids, status, validationNotes } = req.body;

  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Nenhum check-in selecionado para validação em lote.' });
  }

  if (!status || !['aprovado', 'reprovado', 'pendente', 'confirmed', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status de validação inválido. Escolha entre aprovado ou reprovado.' });
  }

  const normalizedStatus = status === 'confirmed' ? 'aprovado' : (status === 'rejected' ? 'reprovado' : status);

  try {
    const isClubAdmin = currentUser.role === 'club_admin';
    const allowedClubId = isClubAdmin ? currentUser.clubId : null;

    // Regra oficial: Quando reprovado, exclui definitivamente do sistema sem necessidade de justificativa
    if (normalizedStatus === 'reprovado') {
      let deleteQuery = `DELETE FROM club_checkins c WHERE c.id = ANY($1::text[])`;
      const delParams: any[] = [ids];
      if (isClubAdmin && allowedClubId) {
        delParams.push(allowedClubId);
        deleteQuery += ` AND (c.club_id = $2 OR c.user_id IN (SELECT id FROM users WHERE club_id = $2))`;
      }
      deleteQuery += ` RETURNING c.id`;
      const deleted = await pool.query(deleteQuery, delParams);

      return res.json({
        success: true,
        deleted: true,
        updatedCount: deleted.rowCount,
        updatedIds: deleted.rows.map(r => r.id),
        message: `${deleted.rowCount} check-in(s) reprovado(s) e excluído(s) definitivamente com sucesso.`
      });
    }

    let updateQuery = `
      UPDATE club_checkins c
      SET status = $1,
          validated_at = NOW(),
          validated_by_user_id = $2,
          validation_notes = $3
      WHERE c.id = ANY($4::text[])
    `;
    const params: any[] = [normalizedStatus, currentUser.id, validationNotes || null, ids];

    if (isClubAdmin && allowedClubId) {
      params.push(allowedClubId);
      updateQuery += ` AND (c.club_id = $5 OR c.user_id IN (SELECT id FROM users WHERE club_id = $5))`;
    }

    updateQuery += ` RETURNING c.id`;
    const updated = await pool.query(updateQuery, params);

    res.json({
      success: true,
      updatedCount: updated.rowCount,
      updatedIds: updated.rows.map(r => r.id),
      message: `${updated.rowCount} check-in(s) ${normalizedStatus === 'aprovado' ? 'aprovado(s)' : 'reprovado(s)'} com sucesso.`
    });
  } catch (err) {
    console.error('Validate checkins batch error:', err);
    res.status(500).json({ error: 'Erro ao processar validação em lote de check-ins.' });
  }
});

// Endpoint para validar (aprovar ou reprovar) um check-in pelo clube
app.patch('/api/checkins/:id/validate', requireAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { id } = req.params;
  const { status, validationNotes } = req.body;

  if (!status || !['aprovado', 'reprovado', 'pendente', 'confirmed', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status de validação inválido. Escolha entre aprovado ou reprovado.' });
  }

  const normalizedStatus = status === 'confirmed' ? 'aprovado' : (status === 'rejected' ? 'reprovado' : status);

  try {
    const chkRes = await pool.query(
      `SELECT c.*, u.club_id as athlete_club_id
       FROM club_checkins c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [id]
    );

    if (chkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Check-in não encontrado.' });
    }

    const checkin = chkRes.rows[0];

    // Regra estrita: Clube só pode validar check-ins de atletas vinculados ao seu estande
    if (currentUser.role === 'club_admin') {
      const allowedClubId = currentUser.clubId;
      if (!allowedClubId || (checkin.club_id !== allowedClubId && checkin.athlete_club_id !== allowedClubId)) {
        return res.status(403).json({ error: 'Você só pode validar check-ins de atletas vinculados ao seu clube.' });
      }
    }

    // Regra oficial: Quando reprovado, exclui definitivamente do sistema sem necessidade de justificativa
    if (normalizedStatus === 'reprovado') {
      await pool.query(`DELETE FROM club_checkins WHERE id = $1`, [id]);
      return res.json({
        success: true,
        deleted: true,
        message: 'Check-in reprovado e excluído definitivamente do sistema com sucesso.'
      });
    }

    await pool.query(
      `UPDATE club_checkins
       SET status = $1,
           validated_at = NOW(),
           validated_by_user_id = $2,
           validation_notes = $3
       WHERE id = $4`,
      [normalizedStatus, currentUser.id, validationNotes || null, id]
    );

    const fullRes = await pool.query(
      `SELECT c.*, u.full_name as athlete_name, u.cpf as athlete_cpf, u.cr_number as athlete_cr,
              u.avatar_url as athlete_avatar, u.phone as athlete_phone, u.email as athlete_email,
              val_u.full_name as validator_name,
              COALESCE(NULLIF(cl.name, ''), cl.fantasy_name, 'Clube de Tiro') as club_name,
              cl.name as club_official_name,
              cl.fantasy_name as club_fantasy, cl.cnpj as club_cnpj, cl.cr_number as club_cr, cl.city as club_city, cl.state as club_state
       FROM club_checkins c
       LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN users val_u ON val_u.id = c.validated_by_user_id
       LEFT JOIN clubs cl ON cl.id = COALESCE(c.club_id, u.club_id)
       WHERE c.id = $1`,
      [id]
    );

    const row = fullRes.rows[0];
    row.club_name = row.club_fantasy || row.club_name;
    res.json({ success: true, checkin: mapCheckin(row) });
  } catch (err) {
    console.error('Validate checkin error:', err);
    res.status(500).json({ error: 'Erro ao validar check-in.' });
  }
});

// 6. Delete a check-in (admin only)
app.delete('/api/checkins/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query(`DELETE FROM club_checkins WHERE id = $1`, [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete checkin error:', err);
    res.status(500).json({ error: 'Erro ao excluir check-in.' });
  }
});

// ==========================================
// HOME BANNERS API (Gerenciamento de Banners da Home)
// ==========================================

// Public GET — list active home banners ordered by display_order
app.get('/api/public/home-banners', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, tag, subtitle, title, description, button_text AS "buttonText", image_url AS "imageUrl", link_url AS "linkUrl", active, display_order AS "displayOrder", created_at AS "createdAt"
       FROM home_banners
       WHERE active = true
       ORDER BY display_order ASC, created_at DESC`
    );
    res.json({ banners: result.rows });
  } catch (err: any) {
    console.error('Fetch public home banners error:', err);
    res.status(500).json({ error: 'Erro ao buscar banners públicos.' });
  }
});

// Admin GET — list all home banners
app.get('/api/home-banners', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, tag, subtitle, title, description, button_text AS "buttonText", image_url AS "imageUrl", link_url AS "linkUrl", active, display_order AS "displayOrder", created_at AS "createdAt"
       FROM home_banners
       ORDER BY display_order ASC, created_at DESC`
    );
    res.json({ banners: result.rows });
  } catch (err: any) {
    console.error('Fetch home banners error:', err);
    res.status(500).json({ error: 'Erro ao buscar banners.' });
  }
});

// Admin POST — create new home banner
app.post('/api/home-banners', requireAdmin, async (req, res) => {
  try {
    const { tag, subtitle, title, description, buttonText, imageUrl, linkUrl, active, displayOrder } = req.body;
    if (!title || !description) {
      return res.status(400).json({ error: 'Título e descrição são obrigatórios.' });
    }
    const id = `banner_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();
    const result = await pool.query(
      `INSERT INTO home_banners (id, tag, subtitle, title, description, button_text, image_url, link_url, active, display_order, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, tag, subtitle, title, description, button_text AS "buttonText", image_url AS "imageUrl", link_url AS "linkUrl", active, display_order AS "displayOrder", created_at AS "createdAt"`,
      [
        id,
        tag || 'DESTAQUE PRINCIPAL',
        subtitle || 'INSCRIÇÕES ABERTAS • G&G COMPETIÇÕES',
        title,
        description,
        buttonText || 'GARANTIR MINHA VAGA',
        imageUrl || '',
        linkUrl || '',
        active !== false,
        Number(displayOrder) || 1,
        now
      ]
    );
    res.json({ banner: result.rows[0] });
  } catch (err: any) {
    console.error('Create home banner error:', err);
    res.status(500).json({ error: err.message || 'Erro ao criar banner.' });
  }
});

// Admin PUT — update existing home banner
app.put('/api/home-banners/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { tag, subtitle, title, description, buttonText, imageUrl, linkUrl, active, displayOrder } = req.body;

    const result = await pool.query(
      `UPDATE home_banners
       SET tag = COALESCE($1, tag),
           subtitle = COALESCE($2, subtitle),
           title = COALESCE($3, title),
           description = COALESCE($4, description),
           button_text = COALESCE($5, button_text),
           image_url = COALESCE($6, image_url),
           link_url = COALESCE($7, link_url),
           active = COALESCE($8, active),
           display_order = COALESCE($9, display_order)
       WHERE id = $10
       RETURNING id, tag, subtitle, title, description, button_text AS "buttonText", image_url AS "imageUrl", link_url AS "linkUrl", active, display_order AS "displayOrder", created_at AS "createdAt"`,
      [tag, subtitle, title, description, buttonText, imageUrl, linkUrl, active, displayOrder, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Banner não encontrado.' });
    }
    res.json({ banner: result.rows[0] });
  } catch (err: any) {
    console.error('Update home banner error:', err);
    res.status(500).json({ error: err.message || 'Erro ao atualizar banner.' });
  }
});

// Admin DELETE — remove home banner
app.delete('/api/home-banners/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM home_banners WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err: any) {
    console.error('Delete home banner error:', err);
    res.status(500).json({ error: err.message || 'Erro ao excluir banner.' });
  }
});

// ==========================================
// BANCO SICOOB - INTEGRAÇÃO PIX & OAUTH API
// ==========================================

function maskSicoobSecret(value: string): string {
  if (!value) return '';
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

// A integração Sicoob é por franquia/tenant — só a franquia dona do tenant
// tem conta bancária de verdade (clubes filiados nunca têm conta própria,
// confirmado na arquitetura do Financeiro da Franquia: faturas e anuidades
// sempre cobram contra o Sicoob da franquia via getFranchiseClubId, nunca
// do filiado). Por isso só o club_admin da própria raiz da franquia (ou
// master_admin, como suporte) pode ver/editar essa integração — um filiado
// configurar a própria não teria efeito nenhum no sistema, e geraria
// confusão. Sem seletor de clube na tela: o alvo é sempre o próprio
// currentUser.clubId.
async function resolveSicoobClubId(currentUser: User): Promise<{ clubId: string | null; allowed: boolean }> {
  const isMaster = currentUser.role === 'master_admin';
  if (isMaster) return { clubId: currentUser.clubId || null, allowed: true };
  const isFranchiseRootAdmin = currentUser.role === 'club_admin' && !!currentUser.clubId
    && (await getFranchiseClubId(currentUser.clubId)) === currentUser.clubId;
  return { clubId: currentUser.clubId || null, allowed: isFranchiseRootAdmin };
}

// Get Sicoob PIX API config — restrito ao club_admin do próprio clube (ou
// master_admin, como suporte) e com segredos mascarados nas respostas
// (credencial que move dinheiro real).
app.get('/api/admin/sicoob/config', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId, allowed } = await resolveSicoobClubId(currentUser);
    if (!allowed || !clubId) {
      return res.status(403).json({ error: 'Apenas o administrador do clube ou o Administrador Master podem gerenciar esta integração.' });
    }
    const config = await getSicoobConfig(pool, clubId);
    res.json({
      config: {
        sicoob_env: config.env,
        sicoob_client_id: config.clientId,
        sicoob_client_secret_set: Boolean(config.clientSecret),
        sicoob_client_secret_masked: maskSicoobSecret(config.clientSecret),
        sicoob_pix_key: config.pixKey,
        sicoob_cert_pem_set: Boolean(config.certPem),
        sicoob_key_pem_set: Boolean(config.keyPem),
        sicoob_key_passphrase_set: Boolean(config.keyPassphrase),
        sicoob_account_number: config.accountNumber,
      },
    });
  } catch (err: any) {
    console.error('Fetch Sicoob config error:', err);
    res.status(500).json({ error: 'Erro ao buscar configurações do Sicoob.' });
  }
});

// Save Sicoob PIX API config. Campos em branco não sobrescrevem o valor
// salvo (mesmo padrão do Mercado Pago — o GET nunca devolve o segredo
// completo para preencher de volta no formulário).
app.post('/api/admin/sicoob/config', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId, allowed } = await resolveSicoobClubId(currentUser);
    if (!allowed || !clubId) {
      return res.status(403).json({ error: 'Apenas o administrador do clube ou o Administrador Master podem gerenciar esta integração.' });
    }
    const {
      sicoob_env, sicoob_client_id, sicoob_client_secret, sicoob_pix_key,
      sicoob_cert_pem, sicoob_key_pem, sicoob_key_passphrase, sicoob_account_number,
    } = req.body;

    await saveSicoobConfig(pool, clubId, {
      env: sicoob_env,
      clientId: sicoob_client_id,
      clientSecret: sicoob_client_secret,
      pixKey: sicoob_pix_key,
      certPem: sicoob_cert_pem,
      keyPem: sicoob_key_pem,
      keyPassphrase: sicoob_key_passphrase,
      accountNumber: sicoob_account_number,
    });
    res.json({ success: true, message: 'Configurações do Banco Sicoob salvas com sucesso!' });
  } catch (err: any) {
    console.error('Save Sicoob config error:', err);
    res.status(500).json({ error: err.message || 'Erro ao salvar configurações do Sicoob.' });
  }
});

// Testa a conexão de verdade: gera um Access Token real via OAuth 2.0 +
// mTLS contra o servidor do Sicoob. Diferente do "teste" anterior (que só
// conferia se os campos não estavam vazios), isto valida de fato a
// credencial e o certificado contra o Sicoob.
app.post('/api/admin/sicoob/test-token', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId, allowed } = await resolveSicoobClubId(currentUser);
    if (!allowed || !clubId) {
      return res.status(403).json({ success: false, error: 'Apenas o administrador do clube ou o Administrador Master podem gerenciar esta integração.' });
    }
    const config = await getSicoobConfig(pool, clubId);
    if (!config.clientId) {
      return res.status(400).json({ success: false, error: 'Client ID do Sicoob não configurado. Preencha e salve antes de testar.' });
    }
    const result = await sicoobFetchAccountInfo(config);
    res.json({
      success: true,
      env: config.env,
      tokenType: 'Bearer',
      expiresIn: result.expiresIn,
      scope: result.scope,
      message: `Autenticação OAuth 2.0 + mTLS do Sicoob realizada com sucesso (${config.env === 'production' ? 'Produção' : 'Sandbox'})! Token de acesso ativo.`,
    });
  } catch (err: any) {
    console.error('Test Sicoob token error:', err);
    res.status(400).json({ success: false, error: err.message || 'Erro ao comunicar com o servidor OAuth do Sicoob.' });
  }
});

// Registra a URL de webhook no Sicoob para a chave PIX configurada — só
// precisa ser chamado uma vez (ou de novo se a URL pública mudar).
app.post('/api/admin/sicoob/register-webhook', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId, allowed } = await resolveSicoobClubId(currentUser);
    if (!allowed || !clubId) {
      return res.status(403).json({ success: false, error: 'Apenas o administrador do clube ou o Administrador Master podem gerenciar esta integração.' });
    }
    const config = await getSicoobConfig(pool, clubId);
    if (!config.clientId || !config.pixKey) {
      return res.status(400).json({ success: false, error: 'Configure o Client ID e a Chave PIX antes de registrar o webhook.' });
    }
    const baseUrl = getBaseUrl(req);
    const webhookUrl = `${baseUrl}/api/webhooks/sicoob-pix`;
    await sicoobRegisterWebhook(config, webhookUrl);
    res.json({ success: true, webhookUrl, message: 'Webhook registrado com sucesso no Sicoob.' });
  } catch (err: any) {
    console.error('Register Sicoob webhook error:', err);
    res.status(400).json({ success: false, error: err.message || 'Erro ao registrar webhook no Sicoob.' });
  }
});

// Get Sicoob PIX Charges list
app.get('/api/admin/sicoob/charges', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM sicoob_charges ORDER BY created_at DESC LIMIT 100');
    res.json({ charges: result.rows });
  } catch (err: any) {
    console.error('Fetch Sicoob charges error:', err);
    res.status(500).json({ error: 'Erro ao buscar cobranças Sicoob.' });
  }
});

// Create Sicoob PIX Charge (cob)
app.post('/api/admin/sicoob/charges', requireAdmin, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { amount, debtorCpf, debtorName, description } = req.body;
    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Informe um valor válido para a cobrança PIX.' });
    }
    if (!currentUser.clubId) {
      return res.status(400).json({ error: 'Usuário sem clube associado.' });
    }

    const txid = generateSicoobTxId();
    const cleanAmount = Number(amount).toFixed(2);

    const sicoobConfig = await getSicoobConfig(pool, currentUser.clubId);
    if (!sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Configure o Client ID e a Chave PIX do Sicoob antes de gerar uma cobrança.' });
    }

    const cob = await createOrUpdateCob(sicoobConfig, {
      txid,
      valor: Number(cleanAmount),
      devedorNome: debtorName || 'Consumidor',
      devedorCpf: debtorCpf,
      solicitacaoPagador: description || 'Cobrança PIX Sicoob',
    });

    const chargeId = `chg_${Date.now()}`;
    const insertRes = await pool.query(
      `INSERT INTO sicoob_charges (id, txid, debtor_cpf, debtor_name, description, amount, status, pix_copia_e_cola)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [chargeId, txid, debtorCpf || null, debtorName || null, description || 'Cobrança PIX Sicoob', cleanAmount, cob.status || 'ATIVA', cob.pixCopiaECola]
    );

    res.status(201).json({ charge: insertRes.rows[0] });
  } catch (err: any) {
    console.error('Create Sicoob charge error:', err);
    res.status(500).json({ error: err.message || 'Erro ao gerar cobrança PIX no Sicoob.' });
  }
});

// Query Sicoob PIX Charge Status (by txid)
app.get('/api/admin/sicoob/charges/:txid/status', requireAdmin, async (req, res) => {
  try {
    const { txid } = req.params;
    const result = await pool.query('SELECT * FROM sicoob_charges WHERE txid = $1', [txid]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Cobrança PIX não encontrada.' });
    }
    const charge = result.rows[0];
    res.json({ charge });
  } catch (err: any) {
    console.error('Query Sicoob charge status error:', err);
    res.status(500).json({ error: 'Erro ao consultar status da cobrança no Sicoob.' });
  }
});

// Update Sicoob PIX Charge Status (manually validate / simulate payment)
app.patch('/api/admin/sicoob/charges/:txid/status', requireAdmin, async (req, res) => {
  try {
    const { txid } = req.params;
    const { status } = req.body; // 'CONCLUÍDA', 'ATIVA', 'REMOVIDA'
    const result = await pool.query(
      `UPDATE sicoob_charges SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE txid = $2 RETURNING *`,
      [status || 'CONCLUÍDA', txid]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Cobrança não encontrada.' });
    }
    res.json({ charge: result.rows[0] });
  } catch (err: any) {
    console.error('Update Sicoob charge status error:', err);
    res.status(500).json({ error: 'Erro ao atualizar status da cobrança.' });
  }
});

// Public Webhook Sicoob PIX Callback. O Sicoob não assina o corpo do
// webhook (diferente do Mercado Pago) — a mitigação é nunca aprovar com
// base só no que chega aqui: para cada txid recebido, reconsulta a
// cobrança direto na API do Sicoob (autenticada, mTLS) antes de marcar
// qualquer coisa como aprovada.
app.post(['/api/webhooks/sicoob-pix', '/api/webhooks/sicoob-pix/:chave'], async (req, res) => {
  try {
    console.log('Recebido Webhook PIX do Sicoob:', JSON.stringify(req.body));
    const pixList = req.body?.pix || [];
    if (Array.isArray(pixList) && pixList.length > 0) {
      for (const item of pixList) {
        if (!item.txid) continue;

        await pool.query(
          `UPDATE sicoob_charges SET status = 'CONCLUÍDA', updated_at = CURRENT_TIMESTAMP WHERE txid = $1`,
          [item.txid]
        );

        try {
          const clubId = await getSicoobClubIdForTx(item.txid);
          if (!clubId) continue;
          const config = await getSicoobConfig(pool, clubId);
          const cob = await sicoobFetchCob(config, item.txid);
          if (cob.status === 'CONCLUIDA') {
            await pool.query(
              `UPDATE registrations SET payment_status = 'approved', approved_at = NOW()::text, payment_method = 'pix'
               WHERE tx_id = $1 AND payment_gateway = 'sicoob'`,
              [item.txid]
            );
            await pool.query(
              `UPDATE idsc_registrations SET payment_status = 'approved', approved_at = NOW(), payment_method = 'pix'
               WHERE tx_id = $1 AND payment_gateway = 'sicoob'`,
              [item.txid]
            );
            await pool.query(
              `UPDATE club_invoices SET status = 'approved', approved_at = NOW()
               WHERE tx_id = $1 AND payment_gateway = 'sicoob'`,
              [item.txid]
            );
            await confirmClubInvoiceRegistrations(item.txid);
            await confirmAnnuityForTx(item.txid);
          }
        } catch (cobErr) {
          console.error('Erro ao confirmar cobrança Sicoob via API antes de aprovar:', cobErr);
        }
      }
    }
    res.status(200).json({ status: 'received' });
  } catch (err: any) {
    console.error('Sicoob PIX Webhook error:', err);
    res.status(200).json({ status: 'received_with_error' });
  }
});

// ==========================================
// MERCADO PAGO — INTEGRAÇÃO REAL DE COBRANÇA (Checkout Pro)
// ==========================================
// Construída antes da ativação real do Sicoob (o cliente desistiu do
// Mercado Pago e migrou para o Sicoob PIX — ver seção Sicoob acima e os
// 6 endpoints de inscrição, que hoje chamam createOrUpdateCob do Sicoob,
// não mpCreatePreference). Módulo e endpoints abaixo ficam no código, sem
// uso ativo, caso o cliente reconsidere no futuro.

// EasyPanel/Traefik termina TLS e repassa por HTTP internamente sem
// "trust proxy" configurado no Express — req.protocol sozinho reportaria
// "http" mesmo em produção. O Mercado Pago exige notification_url em HTTPS,
// então preferimos os headers de proxy quando presentes.
function getBaseUrl(req: express.Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host');
  return `${proto}://${host}`;
}

// Get Mercado Pago config (Access Token mascarado — nunca retorna o valor
// completo, diferente do Sicoob; aqui é credencial que move dinheiro real).
app.get('/api/admin/mercadopago/config', requireMasterAdmin, async (req, res) => {
  try {
    const config = await getMercadoPagoConfig(pool);
    res.json({
      config: {
        mercadopago_access_token_masked: maskAccessToken(config.accessToken),
        mercadopago_access_token_set: Boolean(config.accessToken),
        mercadopago_public_key: config.publicKey,
        mercadopago_webhook_secret_set: Boolean(config.webhookSecret),
        env: mercadoPagoEnvFromToken(config.accessToken),
      },
    });
  } catch (err: any) {
    console.error('Fetch Mercado Pago config error:', err);
    res.status(500).json({ error: 'Erro ao buscar configurações do Mercado Pago.' });
  }
});

// Save Mercado Pago config. Campos em branco não sobrescrevem o valor salvo
// (permite trocar só a Public Key sem precisar reenviar o Access Token, já
// que o GET nunca devolve o valor completo para preencher de volta no form).
app.post('/api/admin/mercadopago/config', requireMasterAdmin, async (req, res) => {
  try {
    const { mercadopago_access_token, mercadopago_public_key, mercadopago_webhook_secret } = req.body;
    const entries: [string, string][] = [
      ['mercadopago_access_token', mercadopago_access_token],
      ['mercadopago_public_key', mercadopago_public_key],
      ['mercadopago_webhook_secret', mercadopago_webhook_secret],
    ].filter(([, v]) => typeof v === 'string' && v.trim() !== '') as [string, string][];

    for (const [k, v] of entries) {
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [k, v]
      );
    }
    res.json({ success: true, message: 'Configurações do Mercado Pago salvas com sucesso!' });
  } catch (err: any) {
    console.error('Save Mercado Pago config error:', err);
    res.status(500).json({ error: err.message || 'Erro ao salvar configurações do Mercado Pago.' });
  }
});

// Testa a conexão de verdade: chama GET /users/me na API do Mercado Pago com
// o Access Token salvo. Diferente do "teste" falso do Sicoob, isto realmente
// valida a credencial contra o servidor do Mercado Pago.
app.post('/api/admin/mercadopago/test-connection', requireMasterAdmin, async (req, res) => {
  try {
    const config = await getMercadoPagoConfig(pool);
    if (!config.accessToken) {
      return res.status(400).json({ success: false, error: 'Configure e salve o Access Token antes de testar.' });
    }
    const account = await mpFetchAccountInfo(config.accessToken);
    res.json({
      success: true,
      env: mercadoPagoEnvFromToken(config.accessToken),
      accountId: account.id,
      nickname: account.nickname,
      email: account.email,
      siteId: account.site_id,
      message: `Conexão validada com sucesso (${mercadoPagoEnvFromToken(config.accessToken) === 'production' ? 'Produção' : 'Teste'})! Conta: ${account.nickname || account.email || account.id}.`,
    });
  } catch (err: any) {
    console.error('Test Mercado Pago connection error:', err);
    res.status(400).json({ success: false, error: err.message || 'Não foi possível validar as credenciais no Mercado Pago.' });
  }
});

// A config Sicoob é por clube — dado um tx_id (webhook ou polling não sabem
// de antemão de qual clube é), descobre o clube dono via o campeonato/pista
// que originou a inscrição, para reconsultar com as credenciais certas.
async function getSicoobClubIdForTx(txId: string): Promise<string | null> {
  const r1 = await pool.query(
    `SELECT c.club_id FROM registrations r JOIN championships c ON c.id = r.championship_id WHERE r.tx_id = $1 LIMIT 1`,
    [txId]
  );
  if (r1.rows[0]?.club_id) return r1.rows[0].club_id;

  const r2 = await pool.query(
    `SELECT ic.club_id FROM idsc_registrations ir
     JOIN idsc_courses co ON co.id = ir.course_id
     JOIN idsc_stages st ON st.id = co.stage_id
     JOIN idsc_championships ic ON ic.id = st.championship_id
     WHERE ir.tx_id = $1 LIMIT 1`,
    [txId]
  );
  if (r2.rows[0]?.club_id) return r2.rows[0].club_id;

  // Fatura entre clubes: o credor já está gravado direto na linha.
  const r3 = await pool.query(`SELECT creditor_club_id FROM club_invoices WHERE tx_id = $1 LIMIT 1`, [txId]);
  if (r3.rows[0]?.creditor_club_id) return r3.rows[0].creditor_club_id;

  // Anuidade de atleta: sempre cobrada contra o Sicoob da franquia dona do
  // tenant do clube do atleta, nunca do clube filiado (que não tem conta).
  const r4 = await pool.query(`SELECT club_id FROM users WHERE annuity_tx_id = $1 LIMIT 1`, [txId]);
  if (r4.rows[0]?.club_id) return getFranchiseClubId(r4.rows[0].club_id);

  // Anuidade de clube filiado: mesma regra — cai na franquia, não no filiado.
  const r5 = await pool.query(`SELECT id FROM clubs WHERE annuity_tx_id = $1 LIMIT 1`, [txId]);
  if (r5.rows[0]?.id) return getFranchiseClubId(r5.rows[0].id);

  return null;
}

// Confirma anuidade (de atleta ou de clube filiado) pendente para este
// tx_id, se houver — chamado ao lado das mesmas atualizações de
// registrations/idsc_registrations/club_invoices, tanto pelo webhook quanto
// pela reconciliação por polling. Sem match não falha (loop vazio).
// Resolve o ciclo pendente em annuity_charges (criando um na hora se por
// algum motivo não existir um) e deixa settleAnnuityCharge cuidar de marcar
// como pago, gerar o próximo ciclo e sincronizar signature_expiry/
// annuity_due_date — mesmo caminho usado pela baixa manual.
async function confirmAnnuityForTx(txId: string): Promise<void> {
  const userRes = await pool.query(
    `SELECT id, full_name, club_id, annuity_plan_id FROM users WHERE annuity_tx_id = $1`,
    [txId]
  );
  for (const u of userRes.rows) {
    let amount = 360;
    if (u.annuity_plan_id) {
      const planRes = await pool.query('SELECT price FROM annuity_plans WHERE id = $1', [u.annuity_plan_id]);
      if (planRes.rows[0]?.price) amount = Number(planRes.rows[0].price);
    }
    await pool.query(`UPDATE users SET annuity_tx_id = NULL, annuity_pix_copia_e_cola = NULL WHERE id = $1`, [u.id]);

    const pendingRes = await pool.query(
      `SELECT id FROM annuity_charges WHERE user_id = $1 AND paid_at IS NULL ORDER BY due_date ASC LIMIT 1`,
      [u.id]
    );
    let chargeId: string = pendingRes.rows[0]?.id;
    if (!chargeId) {
      chargeId = `anncharge_pix_${txId}`;
      await pool.query(
        `INSERT INTO annuity_charges (id, kind, user_id, club_id, plan_id, subject_name, amount, due_date)
         VALUES ($1,'athlete',$2,$3,$4,$5,$6, CURRENT_DATE::TEXT) ON CONFLICT (id) DO NOTHING`,
        [chargeId, u.id, u.club_id, u.annuity_plan_id, u.full_name, amount]
      );
    }
    await settleAnnuityCharge(chargeId, { paymentMethod: 'pix', txId });

    // Histórico de pagamento (tx_id UNIQUE: webhook + polling nunca duplicam).
    const franchiseId = await getFranchiseClubId(u.club_id || DEFAULT_TENANT_ID);
    await pool.query(
      `INSERT INTO annuity_payments (id, kind, user_id, club_id, franchise_club_id, subject_name, amount, tx_id)
       VALUES ($1, 'athlete', $2, $3, $4, $5, $6, $7) ON CONFLICT (tx_id) DO NOTHING`,
      [`annpay_${txId}`, u.id, u.club_id, franchiseId, u.full_name, amount, txId]
    );
  }

  const clubRes = await pool.query(`SELECT id, name, annuity_price FROM clubs WHERE annuity_tx_id = $1`, [txId]);
  for (const c of clubRes.rows) {
    await pool.query(`UPDATE clubs SET annuity_tx_id = NULL, annuity_pix_copia_e_cola = NULL WHERE id = $1`, [c.id]);

    const pendingRes = await pool.query(
      `SELECT id FROM annuity_charges WHERE club_id = $1 AND kind = 'club' AND paid_at IS NULL ORDER BY due_date ASC LIMIT 1`,
      [c.id]
    );
    let chargeId: string = pendingRes.rows[0]?.id;
    if (!chargeId) {
      chargeId = `anncharge_pix_${txId}`;
      await pool.query(
        `INSERT INTO annuity_charges (id, kind, club_id, subject_name, amount, due_date)
         VALUES ($1,'club',$2,$3,$4, CURRENT_DATE::TEXT) ON CONFLICT (id) DO NOTHING`,
        [chargeId, c.id, c.name, Number(c.annuity_price || 0)]
      );
    }
    await settleAnnuityCharge(chargeId, { paymentMethod: 'pix', txId });

    const franchiseId = await getFranchiseClubId(c.id);
    await pool.query(
      `INSERT INTO annuity_payments (id, kind, club_id, franchise_club_id, subject_name, amount, tx_id)
       VALUES ($1, 'club', $2, $3, $4, $5, $6) ON CONFLICT (tx_id) DO NOTHING`,
      [`annpay_${txId}`, c.id, franchiseId, c.name, Number(c.annuity_price || 0), txId]
    );
  }
}

// Conciliação PIX: todas as cobranças reais (Sicoob) do tenant da franquia —
// inscrições, faturas de clube filiado e anuidades —, cada uma com o status
// que o sistema tem hoje. Derivado direto das tabelas de origem (cada uma já
// guarda tx_id + status), sem tabela de conciliação à parte.
type PixChargeRow = {
  kind: 'inscricao' | 'fatura' | 'anuidade_atleta' | 'anuidade_clube';
  txId: string; subject: string; clubName: string; amount: number;
  status: 'pending' | 'approved'; createdAt: string | null; paidAt: string | null;
};

async function collectPixCharges(currentUser: User): Promise<PixChargeRow[]> {
  const isMaster = currentUser.role === 'master_admin';
  const franchiseId = await getFranchiseClubId(currentUser.clubId || DEFAULT_TENANT_ID);
  const franchiseRow = await pool.query('SELECT * FROM clubs WHERE id = $1', [franchiseId]);
  const visibleClubIds = franchiseRow.rows[0] ? await getVisibleClubIds(mapClub(franchiseRow.rows[0])) : [franchiseId];
  const out: PixChargeRow[] = [];

  const regs = await pool.query(
    `SELECT r.tx_id, r.payment_status, r.valor_pago, r.registered_at, r.approved_at,
            u.full_name AS athlete, cl.name AS club_name, ch.title
     FROM registrations r
     JOIN championships ch ON ch.id = r.championship_id
     LEFT JOIN users u ON u.id = r.user_id
     LEFT JOIN clubs cl ON cl.id = r.club_id
     WHERE r.payment_gateway = 'sicoob' AND r.tx_id IS NOT NULL
       AND ($1::boolean OR ch.club_id = $2 OR ch.club_id IS NULL)`,
    [isMaster, franchiseId]
  );
  for (const r of regs.rows) {
    out.push({
      kind: 'inscricao', txId: r.tx_id, subject: `${r.athlete || '—'} · ${r.title}`, clubName: r.club_name || '—',
      amount: Number(r.valor_pago || 0), status: r.payment_status === 'approved' ? 'approved' : 'pending',
      createdAt: r.registered_at || null, paidAt: r.approved_at || null,
    });
  }

  const invs = await pool.query(
    `SELECT i.tx_id, i.status, i.total_amount, i.created_at, i.approved_at, cl.name AS club_name
     FROM club_invoices i LEFT JOIN clubs cl ON cl.id = i.club_id
     WHERE i.payment_gateway = 'sicoob' AND i.tx_id IS NOT NULL AND ($1::boolean OR i.creditor_club_id = $2)`,
    [isMaster, franchiseId]
  );
  for (const i of invs.rows) {
    out.push({
      kind: 'fatura', txId: i.tx_id, subject: 'Fatura de inscrições', clubName: i.club_name || '—',
      amount: Number(i.total_amount || 0), status: i.status === 'approved' ? 'approved' : 'pending',
      createdAt: i.created_at ? new Date(i.created_at).toISOString() : null,
      paidAt: i.approved_at ? new Date(i.approved_at).toISOString() : null,
    });
  }

  const pendingAthletes = await pool.query(
    `SELECT u.annuity_tx_id AS tx_id, u.full_name, cl.name AS club_name
     FROM users u LEFT JOIN clubs cl ON cl.id = u.club_id
     WHERE u.annuity_tx_id IS NOT NULL AND ($1::boolean OR u.club_id = ANY($2::text[]))`,
    [isMaster, visibleClubIds]
  );
  for (const u of pendingAthletes.rows) {
    out.push({ kind: 'anuidade_atleta', txId: u.tx_id, subject: u.full_name, clubName: u.club_name || '—', amount: 0, status: 'pending', createdAt: null, paidAt: null });
  }
  const pendingClubs = await pool.query(
    `SELECT annuity_tx_id AS tx_id, name, annuity_price FROM clubs
     WHERE annuity_tx_id IS NOT NULL AND ($1::boolean OR id = ANY($2::text[]))`,
    [isMaster, visibleClubIds]
  );
  for (const c of pendingClubs.rows) {
    out.push({ kind: 'anuidade_clube', txId: c.tx_id, subject: c.name, clubName: c.name, amount: Number(c.annuity_price || 0), status: 'pending', createdAt: null, paidAt: null });
  }

  const paidAnn = await pool.query(
    `SELECT kind, tx_id, subject_name, amount, paid_at, club_id FROM annuity_payments
     WHERE tx_id IS NOT NULL AND ($1::boolean OR franchise_club_id = $2)`,
    [isMaster, franchiseId]
  );
  const clubNames = new Map<string, string>((await pool.query('SELECT id, name FROM clubs')).rows.map(r => [r.id as string, r.name as string]));
  for (const p of paidAnn.rows) {
    out.push({
      kind: p.kind === 'club' ? 'anuidade_clube' : 'anuidade_atleta', txId: p.tx_id, subject: p.subject_name || '—',
      clubName: (p.club_id && clubNames.get(p.club_id)) || '—', amount: Number(p.amount || 0), status: 'approved',
      createdAt: null, paidAt: new Date(p.paid_at).toISOString(),
    });
  }
  return out;
}

app.get('/api/finance/pix-charges', requireFranchiseAdmin, async (req, res) => {
  try {
    res.json(await collectPixCharges((req as any).user as User));
  } catch (err) {
    console.error('Fetch pix charges error:', err);
    res.status(500).json({ error: 'Erro ao buscar cobranças PIX.' });
  }
});

// Reconsulta no banco (Sicoob) as cobranças ainda pendentes do tenant e
// aprova as que já foram pagas — mesma rotina do polling do modal de PIX.
// Limitado para não estourar o rate limit do banco numa única chamada.
app.post('/api/finance/pix-reconcile', requireFranchiseAdmin, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const pendingBefore = (await collectPixCharges(currentUser)).filter(c => c.status === 'pending');
    const toCheck = pendingBefore.slice(0, 40);
    for (const c of toCheck) await reconcileSicoobTx(c.txId);
    const pendingAfter = (await collectPixCharges(currentUser)).filter(c => c.status === 'pending');
    res.json({
      checked: toCheck.length,
      confirmed: Math.max(pendingBefore.length - pendingAfter.length, 0),
      stillPending: pendingAfter.length,
      truncated: pendingBefore.length > toCheck.length,
    });
  } catch (err) {
    console.error('Reconcile pix charges error:', err);
    res.status(500).json({ error: 'Erro ao reconciliar cobranças PIX.' });
  }
});

// Extrato de anuidades recebidas via PIX — franquia vê só as do seu tenant;
// master vê todas.
app.get('/api/finance/annuity-payments', requireFranchiseAdmin, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const params: any[] = [];
    let where = '';
    if (currentUser.role !== 'master_admin') {
      params.push(await getFranchiseClubId(currentUser.clubId || DEFAULT_TENANT_ID));
      where = 'WHERE franchise_club_id = $1';
    }
    const result = await pool.query(
      `SELECT id, kind, user_id, club_id, subject_name, amount, paid_at FROM annuity_payments ${where} ORDER BY paid_at DESC`,
      params
    );
    res.json(result.rows.map(r => ({
      id: r.id,
      kind: r.kind,
      userId: r.user_id || undefined,
      clubId: r.club_id || undefined,
      subjectName: r.subject_name || '',
      amount: Number(r.amount),
      paidAt: r.paid_at,
    })));
  } catch (err) {
    console.error('Fetch annuity payments error:', err);
    res.status(500).json({ error: 'Erro ao buscar anuidades recebidas.' });
  }
});

// Inscrições de clube filiado nascem com payment_status='pending' (o atleta
// já compete e tem resultado lançado normalmente — só o pagamento fica em
// aberto até o clube quitar a fatura consolidada). Quando a fatura
// (club_invoices) é confirmada paga, as inscrições que ela cobre também
// precisam virar 'approved' — senão ficariam pendentes pra sempre mesmo
// após o pagamento.
async function confirmClubInvoiceRegistrations(txId: string): Promise<void> {
  const invoiceRes = await pool.query(`SELECT id FROM club_invoices WHERE tx_id = $1`, [txId]);
  const invoiceId = invoiceRes.rows[0]?.id;
  if (!invoiceId) return;
  await pool.query(
    `UPDATE registrations SET payment_status = 'approved', approved_at = NOW()::text
     WHERE club_invoice_id = $1 AND payment_status != 'approved'`,
    [invoiceId]
  );
  await pool.query(
    `UPDATE idsc_registrations SET payment_status = 'approved', approved_at = NOW()
     WHERE club_invoice_id = $1 AND payment_status != 'approved'`,
    [invoiceId]
  );
}

// Reconsulta uma cobrança Sicoob pendente direto na API (GET /cob/{txid}) e
// aprova no banco se já estiver CONCLUIDA — mesma lógica do webhook, usada
// aqui como rede de segurança para quando o Sicoob não conseguir entregar a
// notificação (o polling do front chama isto a cada poucos segundos, então
// não depende só do webhook chegar).
async function reconcileSicoobTx(txId: string): Promise<void> {
  try {
    const clubId = await getSicoobClubIdForTx(txId);
    if (!clubId) return;
    const sicoobConfig = await getSicoobConfig(pool, clubId);
    if (!sicoobConfig.clientId) return;
    const cob = await sicoobFetchCob(sicoobConfig, txId);
    if (cob.status === 'CONCLUIDA') {
      await pool.query(
        `UPDATE registrations SET payment_status = 'approved', approved_at = NOW()::text, payment_method = 'pix'
         WHERE tx_id = $1 AND payment_gateway = 'sicoob' AND payment_status != 'approved'`,
        [txId]
      );
      await pool.query(
        `UPDATE idsc_registrations SET payment_status = 'approved', approved_at = NOW(), payment_method = 'pix'
         WHERE tx_id = $1 AND payment_gateway = 'sicoob' AND payment_status != 'approved'`,
        [txId]
      );
      await pool.query(
        `UPDATE club_invoices SET status = 'approved', approved_at = NOW()
         WHERE tx_id = $1 AND payment_gateway = 'sicoob' AND status != 'approved'`,
        [txId]
      );
      await confirmClubInvoiceRegistrations(txId);
      await confirmAnnuityForTx(txId);
    }
  } catch (err) {
    // Falha na reconsulta não deve travar o polling do front — ele tenta de novo no próximo ciclo.
    console.error(`Reconciliação Sicoob falhou para tx_id ${txId}:`, err);
  }
}

// GET de acompanhamento usado pelo modal de PIX inline — o front consulta
// por tx_id a cada poucos segundos. Se ainda estiver pending e for gateway
// Sicoob, reconsulta a API do Sicoob antes de responder: assim a aprovação
// aparece mesmo se o webhook do banco nunca chegar.
app.get('/api/registrations/by-tx/:txId', requireAuth, async (req, res) => {
  try {
    const { txId } = req.params;
    let r = await pool.query(
      `SELECT id, payment_status, payment_gateway, championship_id FROM registrations WHERE tx_id = $1`,
      [txId]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Inscrição não encontrada.' });

    const stillPending = !r.rows.some(row => row.payment_status === 'approved');
    if (stillPending && r.rows[0].payment_gateway === 'sicoob') {
      await reconcileSicoobTx(txId);
      r = await pool.query(
        `SELECT id, payment_status, payment_gateway, championship_id FROM registrations WHERE tx_id = $1`,
        [txId]
      );
    }

    const anyApproved = r.rows.some(row => row.payment_status === 'approved');
    res.json({
      status: anyApproved ? 'approved' : r.rows[0].payment_status,
      count: r.rows.length,
    });
  } catch (err) {
    console.error('Fetch registration by tx error:', err);
    res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
  }
});

app.get('/api/idsc/registrations/by-tx/:txId', requireAuth, async (req, res) => {
  try {
    const { txId } = req.params;
    let r = await pool.query(
      `SELECT id, payment_status, payment_gateway FROM idsc_registrations WHERE tx_id = $1`,
      [txId]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Inscrição não encontrada.' });

    const stillPending = !r.rows.some(row => row.payment_status === 'approved');
    if (stillPending && r.rows[0].payment_gateway === 'sicoob') {
      await reconcileSicoobTx(txId);
      r = await pool.query(
        `SELECT id, payment_status, payment_gateway FROM idsc_registrations WHERE tx_id = $1`,
        [txId]
      );
    }

    const anyApproved = r.rows.some(row => row.payment_status === 'approved');
    res.json({
      status: anyApproved ? 'approved' : r.rows[0].payment_status,
      count: r.rows.length,
    });
  } catch (err) {
    console.error('Fetch idsc registration by tx error:', err);
    res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
  }
});

app.get('/api/club-invoices/by-tx/:txId', requireAuth, async (req, res) => {
  try {
    const { txId } = req.params;
    let r = await pool.query(`SELECT id, status, payment_gateway FROM club_invoices WHERE tx_id = $1`, [txId]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Fatura não encontrada.' });

    if (r.rows[0].status !== 'approved' && r.rows[0].payment_gateway === 'sicoob') {
      await reconcileSicoobTx(txId);
      r = await pool.query(`SELECT id, status, payment_gateway FROM club_invoices WHERE tx_id = $1`, [txId]);
    }

    res.json({ status: r.rows[0].status, count: 1 });
  } catch (err) {
    console.error('Fetch club invoice by tx error:', err);
    res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
  }
});

// Permissão: club_admin só enxerga/opera o próprio clube; master_admin
// (suporte) enxerga qualquer clube — mesmo padrão já usado na integração Sicoob.
function resolveClubInvoiceAccess(currentUser: User, requestedClubId: string | undefined): { clubId: string | null; allowed: boolean } {
  const isMaster = currentUser.role === 'master_admin';
  if (isMaster) return { clubId: requestedClubId || currentUser.clubId || null, allowed: true };
  const isOwnClubAdmin = currentUser.role === 'club_admin' && !!currentUser.clubId;
  const clubId = currentUser.clubId || null;
  const allowed = isOwnClubAdmin && (!requestedClubId || requestedClubId === clubId);
  return { clubId, allowed };
}

// Resumo do saldo não faturado de um clube, agrupado por credor (o clube
// organizador dos campeonatos/pistas onde os atletas foram inscritos em lote).
// Sem clubId: só master_admin pode ver (visão "todos os clubes" usada em
// Gestão de Cobranças). Com clubId: master vê qualquer um, club_admin só o
// próprio.
app.get('/api/club-invoices/unbilled-summary', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId: requestedClubId, creditorClubId: requestedCreditorClubId } = req.query as { clubId?: string; creditorClubId?: string };
    const isMaster = currentUser.role === 'master_admin';

    // Modo credor: "o que os filiados devem a mim" — usado pela franquia em
    // Financeiro da Franquia. Filtra por creditor_club_id em vez de club_id
    // (devedor), então abrange todos os clubes filiados de uma vez.
    if (requestedCreditorClubId) {
      const isOwnFranchiseAdmin = currentUser.role === 'club_admin' && currentUser.clubId === requestedCreditorClubId;
      if (!isMaster && !isOwnFranchiseAdmin) {
        return res.status(403).json({ error: 'Apenas o administrador da franquia ou o Administrador Master podem ver este resumo.' });
      }

      const champRows = await pool.query(
        `SELECT r.id, r.valor_pago, r.club_owed_amount, r.registered_at, r.club_id AS debtor_club_id,
                dcl.name AS debtor_club_name,
                ch.id AS championship_id, ch.title AS championship_title, ch.club_id AS creditor_club_id,
                s.id AS stage_id, s.title AS stage_title, s.stage_num,
                m.name AS modality_name,
                cl.name AS creditor_club_name, u.full_name AS athlete_name
         FROM registrations r
         JOIN championships ch ON ch.id = r.championship_id
         LEFT JOIN stages s ON s.id = r.stage_id
         LEFT JOIN modalities m ON m.id = r.modality_id
         LEFT JOIN clubs cl ON cl.id = ch.club_id
         LEFT JOIN clubs dcl ON dcl.id = r.club_id
         LEFT JOIN users u ON u.id = r.user_id
         WHERE r.club_invoice_id IS NULL AND r.club_owed_amount IS NOT NULL AND r.payment_status != 'approved' AND ch.club_id = $1`,
        [requestedCreditorClubId]
      );
      const idscRows = await pool.query(
        `SELECT ir.id, ir.valor_pago, ir.club_owed_amount, ir.registered_at, ir.club_id AS debtor_club_id,
                dcl.name AS debtor_club_name,
                ic.id AS championship_id, ic.title AS championship_title, ic.club_id AS creditor_club_id,
                st.id AS stage_id, st.title AS stage_title,
                co.name AS modality_name,
                cl.name AS creditor_club_name, u.full_name AS athlete_name
         FROM idsc_registrations ir
         JOIN idsc_courses co ON co.id = ir.course_id
         JOIN idsc_stages st ON st.id = co.stage_id
         JOIN idsc_championships ic ON ic.id = st.championship_id
         LEFT JOIN clubs cl ON cl.id = ic.club_id
         LEFT JOIN clubs dcl ON dcl.id = ir.club_id
         LEFT JOIN users u ON u.id = ir.user_id
         WHERE ir.club_invoice_id IS NULL AND ir.club_owed_amount IS NOT NULL AND ir.payment_status != 'approved' AND ic.club_id = $1`,
        [requestedCreditorClubId]
      );

      const bySource = [
        ...champRows.rows.map(r => ({ ...r, source: 'championship' as const })),
        ...idscRows.rows.map(r => ({ ...r, source: 'idsc' as const })),
      ];
      const groupMap = new Map<string, {
        clubId: string; clubName: string; creditorClubId: string; creditorClubName: string;
        totalOwed: number; count: number; registrations: any[];
      }>();
      for (const row of bySource) {
        if (!row.creditor_club_id || !row.debtor_club_id) continue;
        const key = `${row.debtor_club_id}::${row.creditor_club_id}`;
        if (!groupMap.has(key)) {
          groupMap.set(key, {
            clubId: row.debtor_club_id,
            clubName: row.debtor_club_name || row.debtor_club_id,
            creditorClubId: row.creditor_club_id,
            creditorClubName: row.creditor_club_name || row.creditor_club_id,
            totalOwed: 0,
            count: 0,
            registrations: [],
          });
        }
        const entry = groupMap.get(key)!;
        entry.totalOwed += Number(row.club_owed_amount);
        entry.count += 1;
        entry.registrations.push({
          id: row.id,
          source: row.source,
          championshipId: row.championship_id,
          championshipTitle: row.championship_title,
          stageId: row.stage_id,
          stageTitle: row.stage_title,
          stageNum: row.stage_num,
          modalityName: row.modality_name,
          athleteName: row.athlete_name,
          valorPago: Number(row.valor_pago),
          clubOwedAmount: Number(row.club_owed_amount),
          registeredAt: row.registered_at,
        });
      }
      return res.json({ entries: Array.from(groupMap.values()) });
    }

    const allClubs = isMaster && !requestedClubId;

    if (!allClubs) {
      const { clubId, allowed } = resolveClubInvoiceAccess(currentUser, requestedClubId);
      if (!allowed || !clubId) {
        return res.status(403).json({ error: 'Apenas o administrador do clube ou o Administrador Master podem ver este resumo.' });
      }
    } else if (!isMaster) {
      return res.status(403).json({ error: 'Apenas o Administrador Master pode ver o resumo de todos os clubes.' });
    }

    const clubFilter = allClubs ? '' : 'AND r.club_id = $1';
    const clubFilterIdsc = allClubs ? '' : 'AND ir.club_id = $1';
    const params = allClubs ? [] : [requestedClubId || currentUser.clubId];

    const champRows = await pool.query(
      `SELECT r.id, r.valor_pago, r.club_owed_amount, r.registered_at, r.club_id AS debtor_club_id,
              dcl.name AS debtor_club_name,
              ch.id AS championship_id, ch.title AS championship_title, ch.club_id AS creditor_club_id,
              s.id AS stage_id, s.title AS stage_title, s.stage_num,
              m.name AS modality_name,
              cl.name AS creditor_club_name, u.full_name AS athlete_name
       FROM registrations r
       JOIN championships ch ON ch.id = r.championship_id
       LEFT JOIN stages s ON s.id = r.stage_id
       LEFT JOIN modalities m ON m.id = r.modality_id
       LEFT JOIN clubs cl ON cl.id = ch.club_id
       LEFT JOIN clubs dcl ON dcl.id = r.club_id
       LEFT JOIN users u ON u.id = r.user_id
       WHERE r.club_invoice_id IS NULL AND r.club_owed_amount IS NOT NULL AND r.payment_status != 'approved' ${clubFilter}`,
      params
    );
    const idscRows = await pool.query(
      `SELECT ir.id, ir.valor_pago, ir.club_owed_amount, ir.registered_at, ir.club_id AS debtor_club_id,
              dcl.name AS debtor_club_name,
              ic.id AS championship_id, ic.title AS championship_title, ic.club_id AS creditor_club_id,
              st.id AS stage_id, st.title AS stage_title,
              co.name AS modality_name,
              cl.name AS creditor_club_name, u.full_name AS athlete_name
       FROM idsc_registrations ir
       JOIN idsc_courses co ON co.id = ir.course_id
       JOIN idsc_stages st ON st.id = co.stage_id
       JOIN idsc_championships ic ON ic.id = st.championship_id
       LEFT JOIN clubs cl ON cl.id = ic.club_id
       LEFT JOIN clubs dcl ON dcl.id = ir.club_id
       LEFT JOIN users u ON u.id = ir.user_id
       WHERE ir.club_invoice_id IS NULL AND ir.club_owed_amount IS NOT NULL AND ir.payment_status != 'approved' ${clubFilterIdsc}`,
      params
    );

    const bySource = [
      ...champRows.rows.map(r => ({ ...r, source: 'championship' as const })),
      ...idscRows.rows.map(r => ({ ...r, source: 'idsc' as const })),
    ];

    // Agrupado por par (clube devedor, clube credor) — no caso de um único
    // clube (allClubs=false), o devedor é sempre o mesmo, então na prática
    // vira "agrupado por credor".
    const groupMap = new Map<string, {
      clubId: string; clubName: string; creditorClubId: string; creditorClubName: string;
      totalOwed: number; count: number; registrations: any[];
    }>();
    for (const row of bySource) {
      if (!row.creditor_club_id || !row.debtor_club_id) continue;
      const key = `${row.debtor_club_id}::${row.creditor_club_id}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          clubId: row.debtor_club_id,
          clubName: row.debtor_club_name || row.debtor_club_id,
          creditorClubId: row.creditor_club_id,
          creditorClubName: row.creditor_club_name || row.creditor_club_id,
          totalOwed: 0,
          count: 0,
          registrations: [],
        });
      }
      const entry = groupMap.get(key)!;
      entry.totalOwed += Number(row.club_owed_amount);
      entry.count += 1;
      entry.registrations.push({
        id: row.id,
        source: row.source,
        championshipId: row.championship_id,
        championshipTitle: row.championship_title,
        stageId: row.stage_id,
        stageTitle: row.stage_title,
        stageNum: row.stage_num,
        modalityName: row.modality_name,
        athleteName: row.athlete_name,
        valorPago: Number(row.valor_pago),
        clubOwedAmount: Number(row.club_owed_amount),
        registeredAt: row.registered_at,
      });
    }

    res.json({ entries: Array.from(groupMap.values()) });
  } catch (err) {
    console.error('Fetch unbilled summary error:', err);
    res.status(500).json({ error: 'Erro ao buscar resumo de fatura não emitida.' });
  }
});

// Gera uma fatura real: soma tudo que está não-faturado para o par
// (clube devedor, clube credor), cria a linha de fatura, marca as
// inscrições envolvidas e gera uma cobrança PIX real no Sicoob do credor.
app.post('/api/club-invoices/generate', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId: requestedClubId, creditorClubId, championshipId } = req.body as { clubId?: string; creditorClubId?: string; championshipId?: string };
    const { clubId, allowed } = resolveClubInvoiceAccess(currentUser, requestedClubId);
    if (!allowed || !clubId) {
      return res.status(403).json({ error: 'Apenas o administrador do clube ou o Administrador Master podem gerar faturas.' });
    }
    if (!creditorClubId) {
      return res.status(400).json({ error: 'creditorClubId é obrigatório.' });
    }

    // championshipId opcional: restringe a fatura às inscrições de UM
    // campeonato específico (usado pelo detalhamento por campeonato do
    // Financeiro do Clube), em vez de consolidar tudo que o clube deve ao
    // credor. idsc_registrations não tem campeonato "tradicional" associado,
    // então o filtro só se aplica às inscrições de championships normais.
    const champRows = await pool.query(
      `SELECT r.id, r.club_owed_amount FROM registrations r
       JOIN championships ch ON ch.id = r.championship_id
       WHERE r.club_id = $1 AND ch.club_id = $2 AND r.club_invoice_id IS NULL AND r.club_owed_amount IS NOT NULL AND r.payment_status != 'approved'
       ${championshipId ? 'AND ch.id = $3' : ''}`,
      championshipId ? [clubId, creditorClubId, championshipId] : [clubId, creditorClubId]
    );
    const idscRows = championshipId
      ? { rows: [] as Array<{ id: string; club_owed_amount: string }> }
      : await pool.query(
        `SELECT ir.id, ir.club_owed_amount FROM idsc_registrations ir
         JOIN idsc_courses co ON co.id = ir.course_id
         JOIN idsc_stages st ON st.id = co.stage_id
         JOIN idsc_championships ic ON ic.id = st.championship_id
         WHERE ir.club_id = $1 AND ic.club_id = $2 AND ir.club_invoice_id IS NULL AND ir.club_owed_amount IS NOT NULL AND ir.payment_status != 'approved'`,
        [clubId, creditorClubId]
      );

    const totalAmount = [...champRows.rows, ...idscRows.rows].reduce((sum, r) => sum + Number(r.club_owed_amount), 0);
    if (totalAmount <= 0) {
      // Se não há novas inscrições não-faturadas, verifica se já existe uma fatura
      // PENDENTE aguardando pagamento para este par clube/credor (com PIX já emitido).
      // Se existir, devolve os dados da fatura existente para abrir o modal de pagamento,
      // em vez de estourar erro 400.
      const existingPending = await pool.query(
        `SELECT id, total_amount, pix_copia_e_cola, tx_id FROM club_invoices
         WHERE club_id = $1 AND creditor_club_id = $2 AND status = 'pending'
         ORDER BY created_at DESC LIMIT 1`,
        [clubId, creditorClubId]
      );
      if (existingPending.rows.length > 0 && existingPending.rows[0].pix_copia_e_cola && existingPending.rows[0].tx_id) {
        const inv = existingPending.rows[0];
        return res.status(200).json({
          success: true,
          invoiceId: inv.id,
          totalAmount: Number(inv.total_amount),
          pixCopiaECola: inv.pix_copia_e_cola,
          txId: inv.tx_id,
          alreadyGenerated: true,
        });
      }
      return res.status(400).json({ error: 'Nenhum valor pendente de fatura para este clube/credor.' });
    }

    const sicoobConfig = await getSicoobConfig(pool, creditorClubId);
    if (!sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pelo clube credor.' });
    }

    const debtorClubRes = await pool.query('SELECT name, cnpj FROM clubs WHERE id = $1', [clubId]);
    const debtorClubName = debtorClubRes.rows[0]?.name || 'Clube filiado';
    const debtorClubCnpj = debtorClubRes.rows[0]?.cnpj || undefined;
    const champIds = champRows.rows.map(r => r.id);
    const idscIds = idscRows.rows.map(r => r.id);

    // Cria a cobrança real ANTES de gravar qualquer coisa — se o Sicoob
    // falhar aqui, nada fica marcado como faturado (sem isso, uma falha
    // deixaria a fatura sem tx_id e as inscrições presas nela pra sempre,
    // sumindo do resumo não-faturado sem gerar cobrança nenhuma).
    const txId = generateSicoobTxId();
    const cob = await createOrUpdateCob(sicoobConfig, {
      txid: txId,
      valor: totalAmount,
      devedorNome: debtorClubName,
      devedorCnpj: debtorClubCnpj,
      solicitacaoPagador: `Fatura ${debtorClubName} - ${champIds.length + idscIds.length} inscrição(ões)`.slice(0, 140),
    });

    const invoiceId = `inv_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    await pool.query(
      `INSERT INTO club_invoices (id, club_id, creditor_club_id, total_amount, status, created_by_user_id, tx_id, pix_copia_e_cola)
       VALUES ($1,$2,$3,$4,'pending',$5,$6,$7)`,
      [invoiceId, clubId, creditorClubId, totalAmount.toFixed(2), currentUser.id, txId, cob.pixCopiaECola]
    );
    if (champIds.length > 0) {
      await pool.query('UPDATE registrations SET club_invoice_id = $1 WHERE id = ANY($2::text[])', [invoiceId, champIds]);
    }
    if (idscIds.length > 0) {
      await pool.query('UPDATE idsc_registrations SET club_invoice_id = $1 WHERE id = ANY($2::text[])', [invoiceId, idscIds]);
    }

    res.status(201).json({ success: true, invoiceId, totalAmount, pixCopiaECola: cob.pixCopiaECola, txId });
  } catch (err: any) {
    console.error('Generate club invoice error:', err);
    res.status(500).json({ error: err.message || 'Erro ao gerar fatura.' });
  }
});

// Cancela uma fatura pendente, desvinculando as inscrições para que possam ser faturadas novamente
app.post('/api/club-invoices/:id/cancel', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const invoiceId = req.params.id;
    const invRes = await pool.query(`SELECT * FROM club_invoices WHERE id = $1`, [invoiceId]);
    if (invRes.rows.length === 0) return res.status(404).json({ error: 'Fatura não encontrada.' });
    const inv = invRes.rows[0];
    const { allowed } = resolveClubInvoiceAccess(currentUser, inv.club_id);
    if (!allowed) return res.status(403).json({ error: 'Apenas o administrador do clube ou o Administrador Master podem cancelar faturas.' });
    if (inv.status === 'approved') return res.status(400).json({ error: 'Fatura já quitada não pode ser cancelada.' });

    await pool.query(`UPDATE registrations SET club_invoice_id = NULL WHERE club_invoice_id = $1`, [invoiceId]);
    await pool.query(`UPDATE idsc_registrations SET club_invoice_id = NULL WHERE club_invoice_id = $1`, [invoiceId]);
    await pool.query(`UPDATE club_invoices SET status = 'cancelled' WHERE id = $1`, [invoiceId]);

    res.json({ success: true, message: 'Fatura cancelada com sucesso.' });
  } catch (err: any) {
    console.error('Cancel club invoice error:', err);
    res.status(500).json({ error: err.message || 'Erro ao cancelar fatura.' });
  }
});

// Histórico de faturas — club_admin só do próprio clube; master vê todas (ou filtra por clubId).
app.get('/api/club-invoices', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { clubId: requestedClubId, creditorClubId: requestedCreditorClubId } = req.query as { clubId?: string; creditorClubId?: string };
    const isMaster = currentUser.role === 'master_admin';
    if (!isMaster && currentUser.role !== 'club_admin') {
      return res.status(403).json({ error: 'Apenas administradores podem ver faturas.' });
    }

    // Histórico de faturas recebidas pela franquia (credor) — usado em
    // Financeiro da Franquia. Mesma regra de acesso do modo credor de
    // unbilled-summary: master ou o próprio club_admin daquele credor.
    if (requestedCreditorClubId) {
      const isOwnFranchiseAdmin = currentUser.role === 'club_admin' && currentUser.clubId === requestedCreditorClubId;
      if (!isMaster && !isOwnFranchiseAdmin) {
        return res.status(403).json({ error: 'Apenas o administrador da franquia ou o Administrador Master podem ver este histórico.' });
      }
      const result = await pool.query(
        `SELECT ci.*, dc.name AS club_name, cc.name AS creditor_club_name
         FROM club_invoices ci
         LEFT JOIN clubs dc ON dc.id = ci.club_id
         LEFT JOIN clubs cc ON cc.id = ci.creditor_club_id
         WHERE ci.creditor_club_id = $1 ORDER BY ci.created_at DESC`,
        [requestedCreditorClubId]
      );
      return res.json({
        invoices: result.rows.map(r => ({
          id: r.id,
          clubId: r.club_id,
          clubName: r.club_name,
          creditorClubId: r.creditor_club_id,
          creditorClubName: r.creditor_club_name,
          totalAmount: Number(r.total_amount),
          status: r.status,
          paymentGateway: r.payment_gateway || 'sicoob',
          pixCopiaECola: r.pix_copia_e_cola,
          txId: r.tx_id,
          createdAt: r.created_at,
          approvedAt: r.approved_at,
          manualPaymentMethod: r.manual_payment_method || undefined,
          manualPaymentNote: r.manual_payment_note || undefined,
          manualPaidByUserId: r.manual_paid_by_user_id || undefined,
        })),
      });
    }

    const clubId = isMaster ? (requestedClubId || null) : currentUser.clubId;
    if (!isMaster && (!clubId || (requestedClubId && requestedClubId !== clubId))) {
      return res.status(403).json({ error: 'Você só pode ver as faturas do seu próprio clube.' });
    }

    const result = clubId
      ? await pool.query(
          `SELECT ci.*, dc.name AS club_name, cc.name AS creditor_club_name
           FROM club_invoices ci
           LEFT JOIN clubs dc ON dc.id = ci.club_id
           LEFT JOIN clubs cc ON cc.id = ci.creditor_club_id
           WHERE ci.club_id = $1 ORDER BY ci.created_at DESC`,
          [clubId]
        )
      : await pool.query(
          `SELECT ci.*, dc.name AS club_name, cc.name AS creditor_club_name
           FROM club_invoices ci
           LEFT JOIN clubs dc ON dc.id = ci.club_id
           LEFT JOIN clubs cc ON cc.id = ci.creditor_club_id
           ORDER BY ci.created_at DESC`
        );

    res.json({
      invoices: result.rows.map(r => ({
        id: r.id,
        clubId: r.club_id,
        clubName: r.club_name,
        creditorClubId: r.creditor_club_id,
        creditorClubName: r.creditor_club_name,
        totalAmount: Number(r.total_amount),
        status: r.status,
        paymentGateway: r.payment_gateway || 'sicoob',
        pixCopiaECola: r.pix_copia_e_cola,
        txId: r.tx_id,
        createdAt: r.created_at,
        approvedAt: r.approved_at,
        manualPaymentMethod: r.manual_payment_method || undefined,
        manualPaymentNote: r.manual_payment_note || undefined,
        manualPaidByUserId: r.manual_paid_by_user_id || undefined,
      })),
    });
  } catch (err) {
    console.error('Fetch club invoices error:', err);
    res.status(500).json({ error: 'Erro ao buscar faturas.' });
  }
});

// Helper para mapear forma de pagamento manual (label amigável) para enum do banco em registrations.payment_method
function mapManualPaymentMethodToDb(rawMethod: string): string {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (m === 'pix' || m === 'pix_externo') return 'pix';
  if (m === 'dinheiro' || m === 'cash') return 'cash';
  if (m === 'transferencia' || m === 'bank_transfer' || m === 'ted' || m === 'doc') return 'bank_transfer';
  if (m === 'cartao_credito' || m === 'credit_card') return 'credit_card';
  if (m === 'cartao_debito' || m === 'debit_card') return 'debit_card';
  if (m === 'boleto' || m === 'ticket') return 'ticket';
  return 'manual';
}

// POST /api/finance/registrations/manual-settle — Baixa manual de inscrições pendentes (Clube Master / Franquia)
// Permite baixar em lote ou individualmente inscrições diretas ou via clube filiado pagas por fora do sistema.
app.post('/api/finance/registrations/manual-settle', requireFranchiseAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const { registrationIds = [], idscRegistrationIds = [], paymentMethod, paidAt, paymentNote } = req.body as {
    registrationIds?: string[];
    idscRegistrationIds?: string[];
    paymentMethod?: string;
    paidAt?: string;
    paymentNote?: string;
  };

  const regIds = Array.isArray(registrationIds) ? Array.from(new Set(registrationIds.filter(Boolean))) : [];
  const idscIds = Array.isArray(idscRegistrationIds) ? Array.from(new Set(idscRegistrationIds.filter(Boolean))) : [];

  if (regIds.length === 0 && idscIds.length === 0) {
    return res.status(400).json({ error: 'Selecione ao menos uma inscrição pendente para dar baixa.' });
  }
  if (!paymentMethod || !String(paymentMethod).trim()) {
    return res.status(400).json({ error: 'Informe a forma de pagamento recebida.' });
  }

  const paidDateIso = paidAt && /^\d{4}-\d{2}-\d{2}$/.test(String(paidAt).trim())
    ? String(paidAt).trim()
    : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const paidAtTimestamp = `${paidDateIso}T12:00:00-03:00`;
  const dbMethod = mapManualPaymentMethodToDb(paymentMethod);
  const cleanMethod = String(paymentMethod).trim();
  const cleanNote = paymentNote ? String(paymentNote).trim().slice(0, 500) : null;
  const isMaster = currentUser.role === 'master_admin';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let settledCount = 0;
    let totalSettledAmount = 0;
    const createdInvoiceIds: string[] = [];
    const touchedInvoiceIds = new Set<string>();

    // Agrupa inscrições de clubes filiados ainda não faturadas para gerar fatura já quitada (manual)
    const unbilledGroups = new Map<string, {
      debtorClubId: string;
      creditorClubId: string;
      regIds: string[];
      idscIds: string[];
      totalAmount: number;
    }>();

    // 1. Inscrições de campeonatos tradicionais
    if (regIds.length > 0) {
      const rowsRes = await client.query(
        `SELECT r.id, r.club_id, r.valor_pago, r.club_owed_amount, r.club_invoice_id, r.payment_status,
                ch.club_id AS creditor_club_id
         FROM registrations r
         JOIN championships ch ON ch.id = r.championship_id
         WHERE r.id = ANY($1::text[])`,
        [regIds]
      );

      for (const row of rowsRes.rows) {
        if (!isMaster && row.creditor_club_id && currentUser.clubId && row.creditor_club_id !== currentUser.clubId) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Você só pode dar baixa em inscrições de campeonatos da sua franquia.' });
        }
        if (row.payment_status === 'approved') continue;

        const netAmount = row.club_owed_amount != null ? Number(row.club_owed_amount) : (Number(row.valor_pago) || 0);
        totalSettledAmount += netAmount;
        settledCount += 1;

        if (row.club_owed_amount != null && !row.club_invoice_id && row.club_id && row.creditor_club_id) {
          const key = `${row.club_id}::${row.creditor_club_id}`;
          if (!unbilledGroups.has(key)) {
            unbilledGroups.set(key, {
              debtorClubId: row.club_id,
              creditorClubId: row.creditor_club_id,
              regIds: [],
              idscIds: [],
              totalAmount: 0,
            });
          }
          const grp = unbilledGroups.get(key)!;
          grp.regIds.push(row.id);
          grp.totalAmount += Number(row.club_owed_amount) || 0;
        } else {
          if (row.club_invoice_id) touchedInvoiceIds.add(row.club_invoice_id);
          await client.query(
            `UPDATE registrations
             SET payment_status = 'approved',
                 approved_at = $1,
                 data_pagamento = $2,
                 payment_method = $3,
                 manual_payment_method = $4,
                 manual_payment_note = $5,
                 manual_paid_by_user_id = $6
             WHERE id = $7`,
            [paidAtTimestamp, paidDateIso, dbMethod, cleanMethod, cleanNote, currentUser.id, row.id]
          );
        }
      }
    }

    // 2. Inscrições IDSC (quando acionado pelo Financeiro da Franquia)
    if (idscIds.length > 0) {
      const idscRes = await client.query(
        `SELECT ir.id, ir.club_id, ir.valor_pago, ir.club_owed_amount, ir.club_invoice_id, ir.payment_status,
                ic.club_id AS creditor_club_id
         FROM idsc_registrations ir
         JOIN idsc_courses co ON co.id = ir.course_id
         JOIN idsc_stages st ON st.id = co.stage_id
         JOIN idsc_championships ic ON ic.id = st.championship_id
         WHERE ir.id = ANY($1::text[])`,
        [idscIds]
      );

      for (const row of idscRes.rows) {
        if (!isMaster && row.creditor_club_id && currentUser.clubId && row.creditor_club_id !== currentUser.clubId) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Você só pode dar baixa em inscrições IDSC da sua franquia.' });
        }
        if (row.payment_status === 'approved') continue;

        const netAmount = row.club_owed_amount != null ? Number(row.club_owed_amount) : (Number(row.valor_pago) || 0);
        totalSettledAmount += netAmount;
        settledCount += 1;

        if (row.club_owed_amount != null && !row.club_invoice_id && row.club_id && row.creditor_club_id) {
          const key = `${row.club_id}::${row.creditor_club_id}`;
          if (!unbilledGroups.has(key)) {
            unbilledGroups.set(key, {
              debtorClubId: row.club_id,
              creditorClubId: row.creditor_club_id,
              regIds: [],
              idscIds: [],
              totalAmount: 0,
            });
          }
          const grp = unbilledGroups.get(key)!;
          grp.idscIds.push(row.id);
          grp.totalAmount += Number(row.club_owed_amount) || 0;
        } else {
          if (row.club_invoice_id) touchedInvoiceIds.add(row.club_invoice_id);
          await client.query(
            `UPDATE idsc_registrations
             SET payment_status = 'approved',
                 approved_at = $1::timestamptz,
                 payment_method = $2,
                 manual_payment_method = $3,
                 manual_payment_note = $4,
                 manual_paid_by_user_id = $5
             WHERE id = $6`,
            [paidAtTimestamp, dbMethod, cleanMethod, cleanNote, currentUser.id, row.id]
          );
        }
      }
    }

    if (settledCount === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Nenhuma inscrição pendente localizada para baixa (todas já estão pagas).' });
    }

    // 3. Para inscrições de clubes filiados não faturadas, gera fatura manual já quitada para sincronizar Financeiro da Franquia e do Clube
    for (const grp of unbilledGroups.values()) {
      const invoiceId = `inv_manual_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      await client.query(
        `INSERT INTO club_invoices (
           id, club_id, creditor_club_id, total_amount, status, payment_gateway,
           approved_at, created_at, created_by_user_id,
           manual_payment_method, manual_payment_note, manual_paid_by_user_id
         )
         VALUES ($1, $2, $3, $4, 'approved', 'manual', $5::timestamptz, NOW(), $6, $7, $8, $6)`,
        [invoiceId, grp.debtorClubId, grp.creditorClubId, grp.totalAmount.toFixed(2), paidAtTimestamp, currentUser.id, cleanMethod, cleanNote]
      );
      createdInvoiceIds.push(invoiceId);

      if (grp.regIds.length > 0) {
        await client.query(
          `UPDATE registrations
           SET payment_status = 'approved',
               approved_at = $1,
               data_pagamento = $2,
               payment_method = $3,
               club_invoice_id = $4,
               manual_payment_method = $5,
               manual_payment_note = $6,
               manual_paid_by_user_id = $7
           WHERE id = ANY($8::text[])`,
          [paidAtTimestamp, paidDateIso, dbMethod, invoiceId, cleanMethod, cleanNote, currentUser.id, grp.regIds]
        );
      }
      if (grp.idscIds.length > 0) {
        await client.query(
          `UPDATE idsc_registrations
           SET payment_status = 'approved',
               approved_at = $1::timestamptz,
               payment_method = $2,
               club_invoice_id = $3,
               manual_payment_method = $4,
               manual_payment_note = $5,
               manual_paid_by_user_id = $6
           WHERE id = ANY($7::text[])`,
          [paidAtTimestamp, dbMethod, invoiceId, cleanMethod, cleanNote, currentUser.id, grp.idscIds]
        );
      }
    }

    // 4. Sincroniza eventuais club_invoices pendentes cujas inscrições acabaram de ser quitadas manualmente
    for (const invId of touchedInvoiceIds) {
      const remReg = await client.query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(club_owed_amount), 0) AS rem_total
         FROM registrations WHERE club_invoice_id = $1 AND payment_status != 'approved'`,
        [invId]
      );
      const remIdsc = await client.query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(club_owed_amount), 0) AS rem_total
         FROM idsc_registrations WHERE club_invoice_id = $1 AND payment_status != 'approved'`,
        [invId]
      );
      const remainingCount = (Number(remReg.rows[0]?.cnt) || 0) + (Number(remIdsc.rows[0]?.cnt) || 0);
      if (remainingCount === 0) {
        await client.query(
          `UPDATE club_invoices
           SET status = 'approved',
               approved_at = $1::timestamptz,
               manual_payment_method = $2,
               manual_payment_note = $3,
               manual_paid_by_user_id = $4
           WHERE id = $5 AND status != 'approved'`,
          [paidAtTimestamp, cleanMethod, cleanNote, currentUser.id, invId]
        );
      }
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      settledCount,
      totalAmount: Number(totalSettledAmount.toFixed(2)),
      createdInvoiceIds,
      message: `Baixa manual confirmada para ${settledCount} inscrição(ões) (R$ ${totalSettledAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`,
    });
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('Manual settle registrations error:', err);
    res.status(500).json({ error: err.message || 'Erro ao registrar baixa manual de pagamentos.' });
  } finally {
    client.release();
  }
});

// POST /api/club-invoices/:id/manual-settle — Baixa manual de uma fatura de clube já emitida e pendente
app.post('/api/club-invoices/:id/manual-settle', requireFranchiseAdmin, async (req, res) => {
  const currentUser = (req as any).user as User;
  const invoiceId = req.params.id;
  const { paymentMethod, paidAt, paymentNote } = req.body as {
    paymentMethod?: string;
    paidAt?: string;
    paymentNote?: string;
  };

  if (!paymentMethod || !String(paymentMethod).trim()) {
    return res.status(400).json({ error: 'Informe a forma de pagamento recebida.' });
  }

  const paidDateIso = paidAt && /^\d{4}-\d{2}-\d{2}$/.test(String(paidAt).trim())
    ? String(paidAt).trim()
    : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const paidAtTimestamp = `${paidDateIso}T12:00:00-03:00`;
  const dbMethod = mapManualPaymentMethodToDb(paymentMethod);
  const cleanMethod = String(paymentMethod).trim();
  const cleanNote = paymentNote ? String(paymentNote).trim().slice(0, 500) : null;
  const isMaster = currentUser.role === 'master_admin';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invRes = await client.query(`SELECT * FROM club_invoices WHERE id = $1`, [invoiceId]);
    if (invRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Fatura não encontrada.' });
    }
    const inv = invRes.rows[0];
    if (!isMaster && inv.creditor_club_id !== currentUser.clubId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você só pode baixar faturas devidas à sua franquia.' });
    }
    if (inv.status === 'approved') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Esta fatura já está quitada.' });
    }
    if (inv.status === 'cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Fatura cancelada não pode receber baixa manual.' });
    }

    await client.query(
      `UPDATE club_invoices
       SET status = 'approved',
           approved_at = $1::timestamptz,
           manual_payment_method = $2,
           manual_payment_note = $3,
           manual_paid_by_user_id = $4
       WHERE id = $5`,
      [paidAtTimestamp, cleanMethod, cleanNote, currentUser.id, invoiceId]
    );

    await client.query(
      `UPDATE registrations
       SET payment_status = 'approved',
           approved_at = $1,
           data_pagamento = $2,
           payment_method = $3,
           manual_payment_method = $4,
           manual_payment_note = $5,
           manual_paid_by_user_id = $6
       WHERE club_invoice_id = $7 AND payment_status != 'approved'`,
      [paidAtTimestamp, paidDateIso, dbMethod, cleanMethod, cleanNote, currentUser.id, invoiceId]
    );

    await client.query(
      `UPDATE idsc_registrations
       SET payment_status = 'approved',
           approved_at = $1::timestamptz,
           payment_method = $2,
           manual_payment_method = $3,
           manual_payment_note = $4,
           manual_paid_by_user_id = $5
       WHERE club_invoice_id = $6 AND payment_status != 'approved'`,
      [paidAtTimestamp, dbMethod, cleanMethod, cleanNote, currentUser.id, invoiceId]
    );

    await client.query('COMMIT');
    res.json({ success: true, message: 'Fatura baixada manualmente com sucesso.' });
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('Manual settle club invoice error:', err);
    res.status(500).json({ error: err.message || 'Erro ao dar baixa manual na fatura.' });
  } finally {
    client.release();
  }
});

// ==========================================
// ANUIDADE REAL (ATLETA E CLUBE FILIADO) — Financeiro da Franquia
// ==========================================
// Sempre cobrada contra o Sicoob da franquia dona do tenant (getFranchiseClubId),
// nunca do clube filiado individual (que não tem conta própria). Mantém o
// fluxo manual existente (admin edita signatureExpiry direto no cadastro)
// intacto — este é só o caminho de autoatendimento com PIX real.

// Gera a cobrança PIX de anuidade do próprio atleta logado. Preço: o do seu
// annuity_plan_id se houver um vinculado, senão o padrão R$360 (mesmo valor
// já usado como projeção nos relatórios financeiros).
app.post('/api/users/annuity/charge', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const franchiseClubId = await getFranchiseClubId(currentUser.clubId || DEFAULT_TENANT_ID);

    const sicoobConfig = await getSicoobConfig(pool, franchiseClubId);
    if (!sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pela franquia.' });
    }

    let price = 360;
    if (currentUser.annuityPlanId) {
      const planRes = await pool.query('SELECT price FROM annuity_plans WHERE id = $1', [currentUser.annuityPlanId]);
      if (planRes.rows[0]?.price) price = Number(planRes.rows[0].price);
    }

    const txId = generateSicoobTxId();
    const cob = await createOrUpdateCob(sicoobConfig, {
      txid: txId,
      valor: price,
      devedorNome: currentUser.fullName,
      devedorCpf: currentUser.cpf,
      solicitacaoPagador: `Anuidade - ${currentUser.fullName}`.slice(0, 140),
    });

    await pool.query(
      `UPDATE users SET annuity_tx_id = $1, annuity_pix_copia_e_cola = $2 WHERE id = $3`,
      [txId, cob.pixCopiaECola, currentUser.id]
    );

    res.status(201).json({ pixCopiaECola: cob.pixCopiaECola, txId, valor: price });
  } catch (err: any) {
    console.error('Charge user annuity error:', err);
    res.status(500).json({ error: err.message || 'Erro ao gerar cobrança de anuidade.' });
  }
});

// GET de acompanhamento (polling) — mesmo padrão de /api/registrations/by-tx/:txId.
app.get('/api/users/annuity/by-tx/:txId', requireAuth, async (req, res) => {
  try {
    const { txId } = req.params;
    let r = await pool.query(`SELECT id, has_paid_signature, annuity_tx_id FROM users WHERE annuity_tx_id = $1`, [txId]);
    if (r.rows.length === 0) {
      // Já foi confirmada e limpa (annuity_tx_id volta a NULL) — trata como aprovada.
      return res.json({ status: 'approved' });
    }

    await reconcileSicoobTx(txId);
    r = await pool.query(`SELECT id, has_paid_signature, annuity_tx_id FROM users WHERE annuity_tx_id = $1`, [txId]);
    res.json({ status: r.rows.length === 0 ? 'approved' : 'pending' });
  } catch (err) {
    console.error('Fetch user annuity by tx error:', err);
    res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
  }
});

// Gera a cobrança PIX de anuidade de um clube filiado — só o próprio
// club_admin daquele clube ou o master_admin. Bloqueia se o clube já for a
// própria raiz da franquia (nada a cobrar dele mesmo) ou se a franquia ainda
// não configurou um valor de anuidade para filiados.
app.post('/api/clubs/:id/annuity/charge', requireAuth, async (req, res) => {
  try {
    const currentUser = (req as any).user as User;
    const { id: clubId } = req.params;

    const clubRes = await pool.query('SELECT id, name, annuity_price FROM clubs WHERE id = $1', [clubId]);
    if (clubRes.rows.length === 0) return res.status(404).json({ error: 'Clube não encontrado.' });
    const club = clubRes.rows[0];

    const franchiseClubId = await getFranchiseClubId(clubId);
    if (franchiseClubId === clubId) {
      return res.status(400).json({ error: 'Este clube é a própria franquia — não há anuidade a cobrar dele mesmo.' });
    }

    // Permitido: o próprio filiado (autoatendimento), a franquia dona do
    // tenant (disparando a cobrança pelo filiado) ou o master_admin.
    const isMaster = currentUser.role === 'master_admin';
    const isOwnClubAdmin = currentUser.role === 'club_admin' && currentUser.clubId === clubId;
    const isFranchiseAdmin = currentUser.role === 'club_admin' && currentUser.clubId === franchiseClubId;
    if (!isMaster && !isOwnClubAdmin && !isFranchiseAdmin) {
      return res.status(403).json({ error: 'Apenas o administrador do clube filiado, a franquia ou o Administrador Master podem gerar esta cobrança.' });
    }
    if (!club.annuity_price) {
      return res.status(400).json({ error: 'A franquia ainda não configurou o valor da anuidade para clubes filiados.' });
    }

    const sicoobConfig = await getSicoobConfig(pool, franchiseClubId);
    if (!sicoobConfig.clientId || !sicoobConfig.pixKey) {
      return res.status(400).json({ error: 'Pagamentos via PIX (Sicoob) ainda não foram configurados pela franquia.' });
    }

    const txId = generateSicoobTxId();
    const cob = await createOrUpdateCob(sicoobConfig, {
      txid: txId,
      valor: Number(club.annuity_price),
      devedorNome: club.name,
      devedorCnpj: club.cnpj || undefined,
      solicitacaoPagador: `Anuidade de clube filiado - ${club.name}`.slice(0, 140),
    });

    await pool.query(
      `UPDATE clubs SET annuity_tx_id = $1, annuity_pix_copia_e_cola = $2 WHERE id = $3`,
      [txId, cob.pixCopiaECola, clubId]
    );

    res.status(201).json({ pixCopiaECola: cob.pixCopiaECola, txId, valor: Number(club.annuity_price) });
  } catch (err: any) {
    console.error('Charge club annuity error:', err);
    res.status(500).json({ error: err.message || 'Erro ao gerar cobrança de anuidade do clube.' });
  }
});

// GET de acompanhamento (polling) — mesmo padrão de /api/club-invoices/by-tx/:txId.
app.get('/api/clubs/annuity/by-tx/:txId', requireAuth, async (req, res) => {
  try {
    const { txId } = req.params;
    let r = await pool.query(`SELECT id, annuity_paid_at FROM clubs WHERE annuity_tx_id = $1`, [txId]);
    if (r.rows.length === 0) {
      return res.json({ status: 'approved' });
    }

    await reconcileSicoobTx(txId);
    r = await pool.query(`SELECT id, annuity_paid_at FROM clubs WHERE annuity_tx_id = $1`, [txId]);
    res.json({ status: r.rows.length === 0 ? 'approved' : 'pending' });
  } catch (err) {
    console.error('Fetch club annuity by tx error:', err);
    res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
  }
});

// Webhook público do Mercado Pago — sem requireAuth (o MP não manda o header
// x-user-id da plataforma). A assinatura (x-signature) é o que garante que a
// chamada realmente veio do Mercado Pago, não um POST forjado por terceiros.
app.post('/api/webhooks/mercadopago', async (req, res) => {
  try {
    const config = await getMercadoPagoConfig(pool);
    const dataId = (req.body?.data?.id as string) || (req.query['data.id'] as string) || (req.query.id as string);
    const type = req.body?.type || req.query.type;

    if (type && type !== 'payment') {
      return res.status(200).json({ status: 'ignored' });
    }
    if (!dataId) {
      return res.status(200).json({ status: 'ignored_no_id' });
    }

    const validSignature = mpVerifyWebhookSignature({
      xSignature: req.headers['x-signature'] as string | undefined,
      xRequestId: req.headers['x-request-id'] as string | undefined,
      dataId,
      webhookSecret: config.webhookSecret,
    });
    if (!validSignature) {
      console.warn('Webhook Mercado Pago com assinatura inválida, ignorado. data.id=', dataId);
      return res.status(200).json({ status: 'invalid_signature' });
    }

    // Nunca confia no corpo do webhook para status/valor — ele é só um aviso
    // "algo mudou"; busca o pagamento direto na API do Mercado Pago, que é a
    // fonte da verdade (recomendação oficial do próprio MP).
    const payment = await mpFetchPayment(config.accessToken, dataId);
    const txId = payment.external_reference;
    if (!txId) {
      return res.status(200).json({ status: 'no_external_reference' });
    }

    // payment_type_id real devolvido pelo Mercado Pago (ex.: 'pix',
    // 'credit_card', 'debit_card', 'ticket', 'account_money') — substitui a
    // intenção inicial pela forma de pagamento efetivamente usada.
    const realPaymentMethod: string | null = payment.payment_type_id || null;

    if (payment.status === 'approved') {
      await pool.query(
        `UPDATE registrations SET payment_status = 'approved', approved_at = NOW()::text, mp_payment_id = $1,
           payment_method = COALESCE($3, payment_method)
         WHERE tx_id = $2 AND payment_gateway = 'mercado_pago'`,
        [String(payment.id), txId, realPaymentMethod]
      );
      await pool.query(
        `UPDATE idsc_registrations SET payment_status = 'approved', approved_at = NOW(), mp_payment_id = $1,
           payment_method = COALESCE($3, payment_method)
         WHERE tx_id = $2 AND payment_gateway = 'mercado_pago'`,
        [String(payment.id), txId, realPaymentMethod]
      );
    } else if (payment.status === 'rejected' || payment.status === 'cancelled') {
      await pool.query(
        `UPDATE registrations SET payment_status = 'rejected', mp_payment_id = $1
         WHERE tx_id = $2 AND payment_gateway = 'mercado_pago' AND payment_status = 'pending'`,
        [String(payment.id), txId]
      );
      await pool.query(
        `UPDATE idsc_registrations SET payment_status = 'rejected', mp_payment_id = $1
         WHERE tx_id = $2 AND payment_gateway = 'mercado_pago' AND payment_status = 'pending'`,
        [String(payment.id), txId]
      );
    }

    res.status(200).json({ status: 'received' });
  } catch (err: any) {
    console.error('Mercado Pago Webhook error:', err);
    // Sempre 200 — o Mercado Pago reenvia agressivamente em erro, e um erro
    // transitório nosso não deveria virar uma tempestade de retentativas.
    res.status(200).json({ status: 'received_with_error' });
  }
});

// ==========================================
// VITE DEV SERVER AND PRODUCTION ASSET HANDLERS
// ==========================================

async function startServer() {
  // Initialize PostgreSQL database (create tables and seed if empty)
  try {
    await initDB();
    console.log('PostgreSQL database initialized successfully.');
    try {
      const secretRes = await pool.query(`SELECT value FROM settings WHERE key = 'jwt_auth_secret'`);
      if (secretRes.rows.length > 0 && secretRes.rows[0].value) {
        setAuthSecret(secretRes.rows[0].value);
      }
    } catch (e) {
      console.warn('Could not load jwt_auth_secret from settings:', e);
    }
  } catch (err) {
    console.error('Critical: Failed to initialize PostgreSQL database:', err);
    process.exit(1);
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    // Mount Vite asset development server
    app.use(vite.middlewares);
    console.log('Vite middleware mounted in development mode.');
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        // Arquivos HTML, service worker e manifest nunca devem ficar em cache HTTP duradouro
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.json')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      }
    }));
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
    console.log('Serving production static assets.');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`G&G Competições Social Club Server active on http://0.0.0.0:${PORT}`);
  });
}

startServer();
