export interface User {
  id: string;
  email: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  bio: string;
  crNumber?: string; // Army Command CR (Certificado de Registro) for Brazilian sport shooters
  isClubMember: boolean;
  memberSince?: string;
  role: 'admin' | 'master_admin' | 'club_admin' | 'member';
  followers: string[]; // user IDs
  following: string[]; // user IDs
  hasPaidSignature: boolean;
  signatureExpiry?: string;
  clubId?: string;
  isProfileComplete?: boolean;
  cpf?: string;
  rg?: string;
  phone?: string;
  birthDate?: string;
  sex?: string;
  rgIssuer?: string;
  rgIssueDate?: string;
  fatherName?: string;
  motherName?: string;
  crValidity?: string;
  militaryRegion?: string;
  nationality?: string;
  cep?: string;
  address?: string;
  addressNumber?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  docRgCnhUploaded?: boolean;
  docCrUploaded?: boolean;
  docDeclaracaoUploaded?: boolean;
  guiaTransitoExpiry?: string;
  annuityPlanId?: string;
  legacyId?: number;
  cellPhone?: string;
  affiliationType?: string;
  bookNumber?: string;
  isActive?: boolean;
  isBlocked?: boolean;
  isCac?: boolean;
  clubAffiliationDate?: string;
}

export interface AnnuityPayment {
  id: string;
  kind: 'athlete' | 'club';
  userId?: string;
  clubId?: string;
  subjectName: string;
  amount: number;
  paidAt: string;
}

export interface AnnuityPlan {
  id: string;
  clubId?: string;
  name: string;
  price: number;
  description?: string;
  createdAt: string;
}

export interface AnnuityCharge {
  id: string;
  kind: 'athlete' | 'club';
  userId?: string;
  clubId?: string;
  planId?: string;
  subjectName: string;
  clubName?: string;
  amount: number;
  dueDate: string;
  paidAt?: string;
  paymentMethod?: string;
  paymentNote?: string;
  txId?: string;
  recurrenceMonths: number;
  status: 'pendente' | 'vencida' | 'paga';
  createdAt: string;
}

export interface LegacyMultiDiscount {
  id: string;
  title: string;
  clubId?: string;
  principalChampionshipId: string;
  principalDiscountPercent: number;
  champ2ChampionshipId?: string;
  champ2DiscountPercent?: number;
  champ3ChampionshipId?: string;
  champ3DiscountWithPrincipalPercent?: number;
  champ3DiscountWithPrincipalAnd2Percent?: number;
  createdAt: string;
}

export interface Club {
  id: string;
  name: string;
  fantasyName?: string;
  logoUrl?: string;
  subDomain?: string;
  cnpj?: string;
  phone?: string;
  isPremium: boolean;
  parentClubId?: string;
  createdAt: string;
  crNumber?: string;
  responsibleName?: string;
  email?: string;
  cep?: string;
  address?: string;
  addressNumber?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  docCnpjUploaded?: boolean;
  docCrUploaded?: boolean;
  docAlvaraUploaded?: boolean;
  legacyId?: number;
  cellPhone?: string;
  crValidity?: string;
  annuityDueDate?: string;
  annuityPrice?: number;
  annuityPaidAt?: string;
  isBlocked?: boolean;
  latitude?: number;
  longitude?: number;
  checkinRadiusMeters?: number;
}

export interface Comment {
  id: string;
  userId: string;
  username: string;
  userAvatar: string;
  content: string;
  createdAt: string;
}

export interface ShootingResult {
  hits: number;
  shots: number;
  score: number;
  distance: number; // in meters (e.g., 10m, 15m, 25m)
  gunModel: string; // weapon type: Revólver, Pistola, Carabina, Espingarda
  caliber: string;
  discipline: string; // shooting category: Tiro de Precisão, Tiro Rápido, Tiro em Silhueta Metálica, Tiro Defensivo, Tiro Alvo em Movimento, IPSC, Tiro ao Prato
  sight?: string; // Aberta, Red Dot, Telescópica
  executionDate?: string; // date the training/shooting actually happened (YYYY-MM-DD)
}

export interface SharedPostInfo {
  originalPostId: string;
  originalUserId: string;
  originalUsername: string;
  originalUserAvatar?: string;
  originalContent: string;
  originalImageUrl?: string;
  originalImageUrls?: string[];
  originalTargetScore?: ShootingResult;
  originalCreatedAt: string;
}

export interface Post {
  id: string;
  userId: string;
  username: string;
  userAvatar: string;
  content: string;
  imageUrl?: string;
  imageUrls?: string[];
  targetScore?: ShootingResult;
  likes: string[]; // list of user IDs
  comments: Comment[];
  createdAt: string;
  sharedPost?: SharedPostInfo;
  sharesCount?: number;
  viewsCount?: number;
  isPrivate?: boolean;
}

export interface Modality {
  id: string;
  name: string; // e.g., "IPSC Handgun", "Trap Americano", "Carabina Mira Aberta 10m"
  clubId?: string;
  discipline?: string; // legacy/unused field, not part of the real Cadastrar Modalidades form
  targetPreview?: string;
  seriesCount?: number;
  shotsPerSeries?: number;
  timePerSeriesMinutes?: number;
  evaluationType?: 'pontuacao' | 'pontuacao_tempo' | 'tempo';
  legacyId?: number;
}

export interface Stage {
  id: string;
  championshipId: string;
  stageNum: number;
  title: string;
  date: string;
  regulationsFile?: string;
  scorecardFile?: string;
  description?: string;
  endDate?: string;
  sexo?: 'masculino' | 'feminino' | 'misto';
  homologarResultado?: 'sim' | 'nao';
  abertoParaResultados?: 'sim' | 'nao';
  gerarCertificados?: 'sim' | 'nao';
  fatorMultiplicacaoResultados?: number;
  exibirInscritosPaginaInicial?: 'sim' | 'nao';
  incluirNaSomaPaginaInicial?: 'sim' | 'nao';
  rankingEnabled?: boolean;
  rankingPositions?: number[]; // e.g. [1,2,3] — which placements show in the feed ranking highlight card
  legacyId?: number;
}

export type StageInput = Pick<Stage, 'championshipId' | 'title' | 'date'> & Partial<Omit<Stage, 'id' | 'championshipId' | 'title' | 'date' | 'stageNum'>>;

export interface Weapon {
  id: string;
  ownerId: string; // user id or club id
  manufacturer: string;
  model: string;
  caliber: string;
  serialNumber: string;
  weaponType?: string; // legacy/unused field, not part of the real Cadastro de Armas form
  weaponNumber?: string; // "Número da arma" from the club registry
  sigmaNumber?: string; // Exército "Número Sigma"
  weaponClass?: string; // "Classe"
  permissionStatus?: string; // "Status de permissão" (Permitida/Restrita)
  registrySystem?: string; // "Arma é" (Sigma/Sinarm)
  legacyId?: number;
  ownerName?: string;
  clubName?: string;
  cpf?: string;
  gtExpirationDate?: string;
  clubId?: string;
  ownerType?: 'atleta' | 'clube' | 'pendente';
}

// Managed dropdown option for the weapon form's Classe/Modelo/Calibre/
// Fabricante/Arma é/Status de permissão selects — only master_admin can
// create/edit/remove these (see requireMasterAdmin on the server).
export interface WeaponLookupOption {
  id: string;
  kind: 'classe' | 'modelo' | 'calibre' | 'fabricante' | 'tipo_arma' | 'permissao_arma';
  label: string;
  clubId?: string;
  createdAt: string;
}

export interface Championship {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  registrationFee: number;
  modalities: string[]; // list of modality IDs
  stagesCount: number;
  currentStage?: number;
  status: 'draft' | 'open' | 'completed';
  bannerUrl: string;
  clubId?: string;
  type: 'individual' | 'clube';
  regulamentoUploaded?: boolean;
  sumulaUploaded?: boolean;
  valorX?: number;
  valorInscricaoClube?: number;
  valorInscricaoIndividual?: number;
  percentualClube?: number;
  valorReinscricao?: number;
  tipoPix?: string;
  chavePix?: string;
  nomeExibidoPix?: string;
  whatsappComprovante?: string;
  formatoPagamento?: 'campeonato' | 'etapa';
  limiteEquipesClube?: number;
  qtdAtletasPorEquipe?: number;
  formatoInsercao?: 'por_etapa' | 'todas_etapas';
  alcanceCampeonato?: 'local_distrital' | 'regional' | 'estadual' | 'nacional';
  nivelCampeonato?: number;
  percentualTributos?: number;
  percentualOrganizacao?: number;
  percentualClubes?: number;
  percentualPremiacaoAtleta?: number;
  percentualPremiacaoClube?: number;
  percentualPremiacaoTodasEtapas?: number;
  premiacaoAdicionalTodasEtapas?: number;
  qtdEtapasConsideradas?: number;
  qtdPioresDescartar?: number;
  qtdMelhoresDescartar?: number;
  percentualPos1TodasEtapas?: number;
  percentualPos2TodasEtapas?: number;
  percentualPos3TodasEtapas?: number;
  percentualPos4TodasEtapas?: number;
  percentualPos5TodasEtapas?: number;
  percentualOuro?: number;
  percentualPrata?: number;
  percentualBronze?: number;
  percentualPos1Medalha?: number;
  percentualPos2Medalha?: number;
  percentualPos3Medalha?: number;
  percentualPos4Medalha?: number;
  percentualPos5Medalha?: number;
  pontuacaoMinimaAtletaOuro?: number;
  pontuacaoMinimaAtletaPrata?: number;
  pontuacaoMinimaAtletaBronze?: number;
  pontuacaoMinimaEquipeOuro?: number;
  pontuacaoMinimaEquipePrata?: number;
  pontuacaoMinimaEquipeBronze?: number;
  ordemExibicao?: number;
  abertoOutrosClubes?: 'sim' | 'nao';
  rankingEnabled?: boolean;
  rankingPositions?: number[]; // e.g. [1,2,3] — which placements show in the feed ranking highlight card
  legacyId?: number;
}

export interface HomeBanner {
  id: string;
  tag: string;
  subtitle: string;
  title: string;
  description: string;
  buttonText: string;
  imageUrl: string;
  linkUrl?: string;
  active: boolean;
  displayOrder: number;
  createdAt: string;
}

// Payload shape for creating/editing a championship — the required "quick create"
// fields plus every optional cadastro-completo field from Championship.
export type ChampionshipInput = Pick<Championship, 'title' | 'description' | 'startDate' | 'endDate' | 'registrationFee' | 'modalities' | 'stagesCount'> &
  Partial<Omit<Championship, 'id' | 'title' | 'description' | 'startDate' | 'endDate' | 'registrationFee' | 'modalities' | 'stagesCount' | 'currentStage' | 'regulamentoUploaded' | 'sumulaUploaded'>>;

export type WeaponSource = 'propria' | 'clube' | 'terceiro';

export interface Registration {
  id: string;
  championshipId: string;
  userId: string;
  clubId?: string;
  modalityId: string;
  stageId: string;
  weaponId: string;
  weaponSource?: WeaponSource | string;
  selectedWeapon?: Weapon;
  crNumber: string;
  paymentMethod: 'pix' | 'credit_card' | 'debit_card' | 'ticket' | 'account_money' | 'bank_transfer' | 'cash' | 'manual' | 'other';
  paymentStatus: 'pending' | 'approved' | 'rejected';
  completionStatus: 'pending' | 'completed' | 'absent';
  registeredAt: string;
  approvedAt?: string;
  txId?: string;
  scoreDetails?: Record<string, unknown>;
  totalPoints?: number;
  idscTotalSeconds?: number;
  disqualified: boolean;
  penalty: number;
  registeredByUserId?: string;
  registrationType?: 'normal' | 'reinscrição';
  valorPago?: number;
  dataPagamento?: string;
  scoreX?: number; scoreP10?: number; scoreP9?: number; scoreP8?: number;
  scoreP7?: number; scoreP6?: number; scoreP5?: number; scoreP4?: number;
  scoreP3?: number; scoreP2?: number; scoreP1?: number; scoreP0?: number;
  idsc0?: number; idsc2?: number; idsc5?: number;
  idscMisses?: number; idscNoshoot?: number;
  idscTempoPista?: number; idscTempoPistaExibe?: string; idscTotalSegundosExibe?: string;
  dataExecucao?: string; horaExecucao?: string;
  totalMinutos?: string; totalMilesegundos?: number;
  horaSaida?: string; tempoPermanencia?: string;
  seriesPontos?: any[]; seriesTempos?: any[];
  codigoInscricao?: number;
  ownAmmoShots?: number;
  clubAmmoShots?: number;
  clubAmmoType?: 'nova' | 'recarga';
  multiChampionshipId?: string; // Presente quando a inscrição foi gerada por um multicampeonato
  legacyId?: number;
  paymentGateway?: 'manual' | 'mercado_pago' | 'sicoob' | 'club_invoice';
  mpPreferenceId?: string;
  mpPaymentId?: string;
  pixCopiaECola?: string;
  clubOwedAmount?: number; // Valor devido ao clube organizador (só quando o clube do atleta é filiado, diferente do organizador)
  clubInvoiceId?: string; // NULL até entrar numa fatura gerada
  checkinId?: string; // Vínculo explícito com check-in físico no estande
  manualPaymentMethod?: string;
  manualPaymentNote?: string;
  manualPaidByUserId?: string;
}

export interface StageScore {
  id: string;
  championshipId: string;
  registrationId: string;
  userId: string;
  shooterName: string;
  modality: string;
  modalityId?: string;
  stageNum: number;
  score: number; // point score (e.g. 150.45)
  timeSeconds?: number; // time format for dynamic/IPSC scoring (hit factor = points / time)
  hitFactor?: number;
  clubAmmoType?: 'nova' | 'recarga';
  createdAt: string;
  legacyId?: number;
}

export interface RankingItem {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  modality: string;
  totalScore: number;
  stageScores: { [stageNum: number]: number };
}

// A single "pool" entry for the feed's rotating ranking highlight card — one championship
// (aggregated across all its stages) or one specific stage, for one modality.
export interface RankingHighlight {
  sourceType: 'championship' | 'stage';
  championshipId: string;
  championshipTitle: string;
  stageId?: string;
  stageTitle?: string;
  modalityName: string;
  positions: Array<{
    rank: number;
    userId: string;
    fullName: string;
    username: string;
    avatarUrl: string;
    totalScore: number;
  }>;
  highlightKey: string;
  likesCount: number;
  likedByMe: boolean;
  commentsCount: number;
  viewsCount: number;
}

export interface TrainingSession {
  id: string;
  userId: string;
  athleteName?: string;
  athleteCpf?: string;
  athleteCr?: string;
  clubId?: string;
  dateTime: string;
  departureTime?: string;
  durationMinutes?: number;
  weaponId?: string;
  weaponName: string;
  weaponCaliber?: string;
  weaponOwnerType: 'propria' | 'clube';
  totalShots: number;
  ownAmmoShots: number;
  clubAmmoShots: number;
  clubAmmoType?: 'nova' | 'recarga';
  modality?: string;
  score?: number;
  notes?: string;
  hidden?: boolean;
  selectedWeapon?: Weapon;
  checkinId?: string;
  status?: 'pendente' | 'aprovado' | 'reprovado';
  validatedAt?: string;
  validatedByUserId?: string;
  validatorName?: string;
  validationNotes?: string;
  createdAt?: string;
}

// ─── Inscrição em lote (clube) ─────────────────────────────────────────────────
// Prefill enviado da tela de campeonatos para "Inscrição Clube" no Painel Diretor
// quando uma conta de clube tenta se inscrever como se fosse atleta.
export type ClubBulkRegistrationPrefill =
  | { mode: 'individual'; championshipId: string; stageId: string }
  | { mode: 'multi'; multiChampionshipId: string }
  | { mode: 'idsc'; championshipId: string; stageId: string; courseId: string };

// ─── Multi-campeonatos ────────────────────────────────────────────────────────
// Pacote de campeonatos agrupados com inscrição unificada (valor único).
export interface MultiChampionshipItem {
  championshipId: string;
  stageId: string;
}

export interface MultiChampionship {
  id: string;
  title: string;
  description?: string;
  championshipIds: string[];
  items?: MultiChampionshipItem[];
  registrationFee: number;
  clubRegistrationFee?: number;
  pixKey?: string;
  pixType?: string;
  pixName?: string;
  whatsapp?: string;
  status: 'active' | 'inactive';
  createdAt: string;
}

// ─── Módulo IDSC (tiro dinâmico por tempo + penalidades) ──────────────────────
// Estrutura própria, distinta do Campeonato normal: sem modalidades, cada Etapa
// tem uma ou mais "Pistas" (cada uma é sua própria prova cronometrada e gera
// inscrição/resultado/ranking independentes).
export interface IdscChampionship {
  id: string;
  clubId?: string;
  title: string;
  regulamentoUploaded?: boolean;
  clubRegistrationFee: number;
  individualRegistrationFee: number;
  clubPercentage?: number;
  championshipType: 'clubes' | 'individual';
  maxAthletesPerClub?: number;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface IdscCourse {
  id: string;
  stageId: string;
  name: string;
  targetCount: number;
  shotsPerTarget: number;
  timeLimitSeconds?: number;
  position: number;
}

export interface IdscStage {
  id: string;
  championshipId: string;
  title: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  homologarResultado: boolean;
  abertoResultados: boolean;
  courses?: IdscCourse[];
}

export interface IdscRegistration {
  id: string;
  courseId: string;
  userId: string;
  clubId?: string;
  weaponId?: string;
  weaponSource?: WeaponSource | string;
  crNumber?: string;
  registeredByUserId?: string;
  registrationType: 'normal' | 'reinscrição';
  valorPago?: number;
  paymentMethod?: string;
  paymentStatus: string;
  registeredAt: string;
  approvedAt?: string;
  txId?: string;
  paymentGateway?: 'manual' | 'mercado_pago' | 'sicoob' | 'club_invoice';
  mpPreferenceId?: string;
  mpPaymentId?: string;
  pixCopiaECola?: string;
  clubOwedAmount?: number;
  clubInvoiceId?: string;
}

export interface IdscTargetResult {
  alpha: number;
  bravo: number;
  charlie: number;
  misses: number;
  noshoot: number;
}

export interface IdscResult {
  id: string;
  registrationId: string;
  targets: IdscTargetResult[];
  rawTimeSeconds?: number;
  totalTimeSeconds?: number;
  completionStatus: 'pending' | 'completed' | 'absent' | 'disqualified';
  executionDate?: string;
  executionTime?: string;
  recordedByUserId?: string;
}

// ─── Módulo de Munições ────────────────────────────────────────────────────────
export interface AmmoCaliberStock {
  id: string;
  clubId?: string;
  caliber: string;
  initialStock: number;
  hasInitialStockSet: boolean;
  currentStock: number;
  totalNfNewAmmo: number;
  totalProduction: number;
  totalAllocated: number;
  totalConsumed?: number;
  updatedAt?: string;
}

export interface AmmoClubSummary {
  totalClubStock: number;
  totalAllocated: number;
  totalConsumed: number;
  totalAthletesBalance: number;
}

export interface AmmoInvoiceItem {
  id?: string;
  invoiceId?: string;
  productType: 'espoleta' | 'polvora' | 'ponta' | 'ponta_nova' | 'ponta_reciclada' | 'municao_nova';
  unitMeasure?: 'un' | 'kg' | 'g';
  caliber: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface AmmoInvoice {
  id: string;
  clubId?: string;
  invoiceNumber?: string;
  supplier?: string;
  date: string;
  totalAmount: number;
  createdAt?: string;
  items?: AmmoInvoiceItem[];
}

export interface AmmoProduction {
  id: string;
  clubId?: string;
  quantity: number;
  date: string;
  caliber: string;
  createdAt?: string;
}

export interface AmmoRecycled {
  id: string;
  clubId?: string;
  quantity: number;
  date: string;
  caliber: string;
  createdAt?: string;
}

export interface AmmoAthleteAllocationItem {
  id?: string;
  allocationId?: string;
  caliber: string;
  quantity: number;
}

export interface AmmoAthleteAllocation {
  id: string;
  clubId?: string;
  userId: string;
  athleteName?: string;
  athleteCpf?: string;
  date: string;
  quantity?: number;
  notes?: string;
  createdAt?: string;
  items?: AmmoAthleteAllocationItem[];
}

export interface AmmoAthleteBalance {
  id: string;
  userId: string;
  clubId?: string;
  clubName?: string;
  caliber: string;
  balance: number;
  totalAllocated?: number;
  totalConsumed?: number;
  updatedAt?: string;
}

export interface AmmoAthleteNegativeBalance extends AmmoAthleteBalance {
  athleteName: string;
  athleteCpf?: string;
  athleteCr?: string;
  clubName?: string;
}


export interface ClubCheckin {
  id: string;
  userId: string;
  athleteName?: string;
  athleteCpf?: string;
  athleteCr?: string;
  athleteAvatar?: string;
  athletePhone?: string;
  athleteEmail?: string;
  clubId: string;
  clubName?: string;
  clubCnpj?: string;
  clubCr?: string;
  clubCity?: string;
  clubState?: string;
  checkinAt: string;
  checkoutAt?: string;
  checkoutByUserId?: string;
  checkoutNotes?: string;
  durationMinutes?: number;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  distanceToClubMeters?: number;
  isWithinRadius: boolean;
  facialMatchScore?: number;
  facialMatchStatus: 'confirmed' | 'mismatch' | 'review';
  facialNotes?: string;
  photoData?: string;
  status: 'confirmed' | 'rejected' | 'manual_review' | 'pendente' | 'aprovado' | 'reprovado' | string;
  validatedAt?: string;
  validatedByUserId?: string;
  validatorName?: string;
  validationNotes?: string;
  createdAt: string;
}
