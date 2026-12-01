import React, { useState, useEffect, useRef, Component } from 'react';
import { Championship, ChampionshipInput, Registration, User, StageScore, Stage, StageInput, Weapon, WeaponLookupOption, Modality, Club, Post, MultiChampionship, MultiChampionshipItem, HomeBanner, AmmoCaliberStock, AmmoInvoice, AmmoProduction, AmmoRecycled, AmmoAthleteAllocation, AmmoAthleteBalance, TrainingSession, AnnuityPlan, AnnuityPayment, AnnuityCharge, ClubBulkRegistrationPrefill, IdscChampionship, IdscStage, IdscCourse, IdscRegistration, IdscResult, IdscTargetResult, LegacyMultiDiscount } from '../types';
import { CompetitionResultsViewer } from './CompetitionResultsViewer';
import { ClubTemplatesManager } from './ClubTemplatesManager';
import { ClubCertificatesViewer } from './ClubCertificatesViewer';
import ClubReportsViewer from './ClubReportsViewer';
import CheckinsManager from './CheckinsManager';
import ValidarTreinamentosPanel from './ValidarTreinamentosPanel';
import ValidarCheckinsPanel from './ValidarCheckinsPanel';
import { SicoobPixManager } from './SicoobPixManager';
import { downloadPdfFromElement } from '../utils/pdfDownloader';
import { getLocalSaoPauloDateTime, getLocalSaoPauloDate, getLocalSaoPauloTime, formatDisplayDateTime } from '../utils/dateUtils';
import { MercadoPagoManager } from './MercadoPagoManager';
import { PixPaymentModal } from './PixPaymentModal';
import ClaimWeaponModal from './ClaimWeaponModal';
import { normalizeSearchText, resolveWeaponSerial, formatWeaponLabel, filterSelectableWeapons, isWeaponLinkedToAthlete, matchesExactWeaponIdentifier, isWeaponClaimable } from '../utils/textSearch';
import { RevenueReport, AnnuityRoster, ReceiptsStatement } from './FranchiseReports';
import ChampionshipFinanceReport from './ChampionshipFinanceReport';
import { PixReconciliation } from './PixReconciliation';
import FranchiseFinancialReport from './FranchiseFinancialReport';
import { annuityStatus, parseExpiry, ANNUITY_STATUS_LABELS } from '../utils/financeReports';
import {
  ShieldAlert, PlusCircle, Award, Target, Save, CheckCircle, CheckCircle2, Calendar, Trophy, AlertCircle, Sparkles,
  DollarSign, CreditCard, FileText, Users, Disc, Globe, Activity, ChevronDown, ChevronUp, Printer,
  UserPlus, FileCheck, Layers, Landmark, Briefcase, FileSignature, Database, Settings, ShieldCheck,
  Eye, EyeOff, Check, Trash2, Search, X, Pencil, ArrowLeft, ArrowRight, RotateCcw, Package, Loader2, Plus, Medal, User as UserIcon, LogIn, QrCode, KeyRound, Copy, AlertTriangle, ChevronLeft, ChevronRight, Download,
  MapPin, Clock, Crosshair
} from 'lucide-react';
import { motion } from 'motion/react';

// Domínio base da plataforma multi-tenant — cada clube ativado responde em
// {subDomain}.PLATFORM_BASE_DOMAIN assim que o DNS/EasyPanel apontar para lá.
const PLATFORM_BASE_DOMAIN = 'gegcompeticoes.com.br';

const GALLERY_IMAGES = [
  { id: 'ipsc_range', label: 'Estande IPSC', url: "https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80" },
  { id: 'precision_rifle', label: 'Carabina Precisão', url: "https://images.unsplash.com/photo-1599819811279-d5ad9cccf838?w=800&auto=format&fit=crop&q=80" },
  { id: 'paper_target', label: 'Alvo de Papel', url: "https://images.unsplash.com/photo-1605330372990-281b504cc2c4?w=800&auto=format&fit=crop&q=80" },
  { id: 'pistol_grip', label: 'Empunhadura', url: "https://images.unsplash.com/photo-1569584312214-362c37aed31c?w=800&auto=format&fit=crop&q=80" },
  { id: 'clay_trap', label: 'Tiro ao Prato', url: "https://images.unsplash.com/photo-1511919884226-fd3cad34687c?w=800&auto=format&fit=crop&q=80" },
  { id: 'trophies', label: 'Troféus G&G', url: "https://images.unsplash.com/photo-1578269174936-2709b5a5c0e5?w=800&auto=format&fit=crop&q=80" },
  { id: 'range_glasses', label: 'Equipamentos', url: "https://images.unsplash.com/photo-1517466787929-bc90951d0974?w=800&auto=format&fit=crop&q=80" }
];

interface AdminPanelProps {
  currentUser: User | null;
  championships: Championship[];
  registrations: Registration[];
  stageScores: StageScore[];
  stages: Stage[];
  users: User[];
  posts?: Post[];
  weapons: Weapon[];
  weaponLookupOptions: WeaponLookupOption[];
  modalities: Modality[];
  onRefreshData?: () => Promise<void>;
  onAddWeapon: (weapon: {
    ownerId?: string;
    manufacturer: string;
    model: string;
    caliber: string;
    serialNumber?: string;
    weaponNumber?: string;
    sigmaNumber?: string;
    weaponClass?: string;
    permissionStatus?: string;
    registrySystem?: string;
    cpf?: string;
    gtExpirationDate?: string;
    clubId?: string;
    ownerType?: 'atleta' | 'clube' | 'propria';
  }) => Promise<void>;
  onRemoveWeapon: (weaponId: string) => Promise<void>;
  onUpdateWeapon: (weaponId: string, updates: {
    manufacturer?: string;
    model?: string;
    caliber?: string;
    serialNumber?: string;
    weaponNumber?: string;
    sigmaNumber?: string;
    weaponClass?: string;
    permissionStatus?: string;
    registrySystem?: string;
    cpf?: string;
    gtExpirationDate?: string;
    clubId?: string;
    ownerType?: 'atleta' | 'clube';
  }) => Promise<{ error?: string }>;
  onAddWeaponLookup: (kind: string, label: string) => Promise<{ error?: string }>;
  onUpdateWeaponLookup: (id: string, label: string) => Promise<{ error?: string }>;
  onRemoveWeaponLookup: (id: string) => Promise<{ error?: string }>;
  onAddModality: (modality: { name: string; seriesCount?: number; shotsPerSeries?: number; timePerSeriesMinutes?: number; evaluationType?: string }) => Promise<void>;
  onUpdateModality: (modalityId: string, modality: { name: string; seriesCount?: number; shotsPerSeries?: number; timePerSeriesMinutes?: number; evaluationType?: string }) => Promise<void>;
  onRemoveModality: (modalityId: string) => Promise<void>;
  onCreateChampionship: (data: ChampionshipInput) => Promise<{ championship?: Championship; error?: string }>;
  onUpdateChampionship?: (id: string, data: ChampionshipInput) => Promise<{ championship?: Championship; error?: string }>;
  onRemoveChampionship: (id: string) => Promise<void>;
  onUploadChampionshipDocument: (championshipId: string, kind: string, file: File) => Promise<boolean>;
  onAddStage: (data: StageInput) => Promise<{ stage?: Stage; error?: string }>;
  onUpdateStage: (id: string, data: StageInput) => Promise<{ stage?: Stage; error?: string }>;
  onRemoveStage: (stageId: string) => Promise<{ error?: string }>;
  onRecordScore: (data: {
    championshipId: string;
    registrationId: string;
    stageNum: number;
    score: number;
    timeSeconds?: number;
  }) => Promise<void>;
  settings?: { [key: string]: string };
  onSaveSetting?: (key: string, value: string) => Promise<void>;
  onCreateMember: (fields: { fullName: string; cpf: string; email: string; password: string; clubId?: string; [key: string]: unknown }) => Promise<{ user?: User; error?: string }>;
  onUpdateMemberProfile: (memberId: string, fields: Record<string, unknown>) => Promise<boolean>;
  onUploadMemberDocument: (memberId: string, kind: string, file: File) => Promise<boolean>;
  clubs: Club[];
  onCreateClub: (fields: { name: string; fantasyName?: string; cnpj: string; responsibleName: string; email: string; password: string; phone?: string; crNumber?: string; crValidity?: string; annuityDueDate?: string; city?: string; state?: string; cep?: string; address?: string; addressNumber?: string; complement?: string; neighborhood?: string }) => Promise<{ club?: Club; error?: string }>;
  onUpdateClub?: (clubId: string, fields: Record<string, unknown>) => Promise<boolean>;
  onActivateClubTenant?: (clubId: string, subDomain: string) => Promise<{ club?: Club; error?: string }>;
  onSetClubAdminCredentials?: (clubId: string, fields: { fullName?: string; email: string; password: string }) => Promise<{ user?: User; error?: string }>;
  onGetClubAdmin?: (clubId: string) => Promise<User | null>;
  onUpdateClubSubdomain?: (clubId: string, subDomain: string) => Promise<{ club?: Club; error?: string }>;
  multiChampionships?: MultiChampionship[];
  clubBulkRegistrationPrefill?: ClubBulkRegistrationPrefill | null;
  onConsumeClubBulkRegistrationPrefill?: () => void;
  onWeaponClaimed?: (weapon: Weapon) => void | Promise<void>;
  // "Entrar como" — troca a sessão local para o usuário informado (o atleta,
  // ou o club_admin de um clube), preservando a conta original para retorno.
  onLoginAs?: (userId: string) => void | Promise<void>;
}

// Labeled input matching this panel's existing form style (see the
// decorative cadastrar_membros/cadastro_armas inputs this mirrors).
function MemberField({ label, value, onChange, type = 'text', placeholder, disabled = false }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <label className="text-[10px] font-bold text-slate-500 uppercase block">{label}</label>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={`w-full border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 ${disabled ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'bg-slate-50'}`}
      />
    </div>
  );
}

function MemberSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="space-y-1">
      <label className="text-[10px] font-bold text-slate-500 uppercase block">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
      >
        <option value="">Selecione...</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

// Dropdown com campo de busca embutido — usado no lugar de <select> quando a
// lista de opções é longa (dezenas de campeonatos, por exemplo) e digitar o
// nome é bem mais rápido que rolar/usar o teclado num <select> nativo.
function SearchableSelect({ label, value, onChange, options, placeholder = 'Selecione...', disabled = false }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selected = options.find(o => o.value === value);
  const q = normalizeSearchText(query.trim());
  const filtered = q ? options.filter(o => normalizeSearchText(o.label).includes(q)) : options;

  return (
    <div className="space-y-1 relative" ref={containerRef}>
      {label && <label className="text-[10px] font-bold text-slate-500 uppercase block">{label}</label>}
      <button
        type="button"
        disabled={disabled}
        onClick={() => { setOpen(o => !o); setQuery(''); }}
        className={`w-full text-left bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs font-semibold flex justify-between items-center gap-1 ${disabled ? 'opacity-60 cursor-not-allowed text-slate-400' : 'cursor-pointer hover:border-blue-400 text-slate-700'}`}
      >
        <span className={`truncate ${selected ? '' : 'text-slate-400 font-normal'}`}>{selected ? selected.label : placeholder}</span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>
      {open && !disabled && (
        <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-72 overflow-hidden flex flex-col">
          <div className="p-2 border-b border-slate-100 shrink-0">
            <input
              autoFocus
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Pesquisar..."
              className="w-full bg-slate-50 border border-slate-200 outline-none px-2.5 py-1.5 rounded-lg text-xs text-slate-700 focus:border-blue-500"
            />
          </div>
          <div className="overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-slate-400">Nenhum resultado encontrado.</div>
            ) : filtered.map(o => (
              <button
                key={o.value}
                type="button"
                onClick={() => { onChange(o.value); setOpen(false); setQuery(''); }}
                className={`w-full text-left px-3 py-2 text-xs transition cursor-pointer ${o.value === value ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// A section of the member's profile that saves independently — the director
// fills in whatever part they have on hand and comes back later for the rest,
// same progressive pattern as the athlete's own "Meu Cadastro".
function MemberSection({ title, children, onSave, saving, saved }: {
  title: string;
  children: React.ReactNode;
  onSave: () => void;
  saving: boolean;
  saved: boolean;
}) {
  return (
    <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
      <h4 className="font-bold text-xs text-slate-700">{title}</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {children}
      </div>
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold px-4 py-2 rounded-lg transition cursor-pointer"
        >
          {saving ? 'Salvando...' : 'Salvar'}
        </button>
        {saved && (
          <span className="text-emerald-600 text-[11px] font-bold flex items-center gap-1">
            <CheckCircle className="w-3.5 h-3.5" /> Salvo
          </span>
        )}
      </div>
    </div>
  );
}

// Labeled file input for the member document-completion section.
function MemberFileField({ label, onUpload }: { label: string; onUpload: (file: File) => Promise<void> }) {
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  return (
    <div className="space-y-1">
      <label className="text-[10px] font-bold text-slate-500 uppercase block">{label}</label>
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        disabled={uploading}
        onChange={async (e) => {
          const file = e.target.files?.[0] || null;
          if (!file) return;
          if (file.size > 1024 * 1024) {
            setError('Arquivo maior que 1MB.');
            e.target.value = '';
            return;
          }
          setError('');
          setUploading(true);
          await onUpload(file);
          setFileName(file.name);
          setUploading(false);
          e.target.value = '';
        }}
        className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
      />
      {error ? (
        <p className="text-[10px] text-red-500 mt-1">{error}</p>
      ) : uploading ? (
        <p className="text-[10px] text-slate-400 mt-1">Enviando...</p>
      ) : fileName ? (
        <p className="text-[10px] text-emerald-600 mt-1">Enviado: {fileName}</p>
      ) : null}
    </div>
  );
}

// Seletor de modalidades para Novo/Editar Campeonato — tabela com busca e
// checkbox em vez do antigo grid de botões (ilegível com 50+ modalidades e
// não mostrava séries/tiros/tempo/avaliação, só o nome). `pinKey` muda
// (ex: o id do campeonato sendo editado) sempre que o conjunto "já
// selecionado no início" deve ser recalculado — assim quem já estava marcado
// fica fixo no topo mesmo que o admin desmarque/marque outras linhas depois,
// sem a lista inteira reordenar a cada clique.
function ModalitySelectorTable({ modalities, selectedIds, onToggle, pinKey }: {
  modalities: Modality[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  pinKey: string;
}) {
  const [query, setQuery] = useState('');
  const pinnedRef = useRef<{ key: string; ids: string[] }>({ key: pinKey, ids: selectedIds });
  if (pinnedRef.current.key !== pinKey) {
    pinnedRef.current = { key: pinKey, ids: selectedIds };
  }
  const pinnedIds = pinnedRef.current.ids;

  const evalLabel = (t?: string) => t === 'pontuacao' ? 'Pontuação' : t === 'pontuacao_tempo' ? 'Pontuação + Tempo' : t === 'tempo' ? 'Tempo' : '—';

  const q = normalizeSearchText(query.trim());
  const filtered = q ? modalities.filter(m => normalizeSearchText(m.name).includes(q)) : modalities;
  const sorted = [...filtered].sort((a, b) => {
    const aPinned = pinnedIds.includes(a.id) ? 0 : 1;
    const bPinned = pinnedIds.includes(b.id) ? 0 : 1;
    return aPinned - bPinned;
  });

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <div className="p-2 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar modalidade por nome..."
          className="w-full bg-white border border-slate-200 outline-none px-3 py-1.5 rounded-lg text-xs text-slate-700 focus:border-blue-500"
        />
      </div>
      <div className="max-h-72 overflow-y-auto">
        <table className="w-full text-[11px] border-collapse">
          <thead className="sticky top-0 bg-slate-100 text-slate-500 uppercase text-[10px] z-10">
            <tr>
              <th className="w-8 p-2"></th>
              <th className="text-left p-2">Modalidade</th>
              <th className="text-center p-2 whitespace-nowrap">Séries</th>
              <th className="text-center p-2 whitespace-nowrap">Tiros/Série</th>
              <th className="text-center p-2 whitespace-nowrap">Tempo/Série</th>
              <th className="text-left p-2">Avaliação</th>
            </tr>
          </thead>
          <tbody>
            {modalities.length === 0 ? (
              <tr><td colSpan={6} className="p-3 text-center text-slate-400">Nenhuma modalidade cadastrada. Cadastre em "Modalidades" primeiro.</td></tr>
            ) : sorted.length === 0 ? (
              <tr><td colSpan={6} className="p-3 text-center text-slate-400">Nenhuma modalidade encontrada para "{query}".</td></tr>
            ) : sorted.map((m) => {
              const isSel = selectedIds.includes(m.id);
              return (
                <tr
                  key={m.id}
                  onClick={() => onToggle(m.id)}
                  className={`border-t border-slate-100 cursor-pointer transition ${isSel ? 'bg-blue-50 hover:bg-blue-100' : 'hover:bg-slate-50'}`}
                >
                  <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => onToggle(m.id)}
                      className="w-3.5 h-3.5 accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className={`p-2 font-semibold ${isSel ? 'text-blue-800' : 'text-slate-700'}`}>{m.name}</td>
                  <td className="p-2 text-center text-slate-500">{m.seriesCount ?? '—'}</td>
                  <td className="p-2 text-center text-slate-500">{m.shotsPerSeries ?? '—'}</td>
                  <td className="p-2 text-center text-slate-500">{m.timePerSeriesMinutes ? `${m.timePerSeriesMinutes} min` : '—'}</td>
                  <td className="p-2 text-slate-500">{evalLabel(m.evaluationType)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-3 py-1.5 bg-slate-50/50 border-t border-slate-100 text-[10px] text-slate-500 font-semibold">
        {selectedIds.length} modalidade{selectedIds.length === 1 ? '' : 's'} selecionada{selectedIds.length === 1 ? '' : 's'}
      </div>
    </div>
  );
}

// Cadastro completo de campeonato — every field beyond the "quick create" basics
// (title/description/dates/fee/modalities/stagesCount/banner), shared by both the
// create and edit forms so the ~40 fields aren't declared/rendered twice.
interface ChampExtraState {
  type: 'individual' | 'clube';
  valorX: string;
  valorInscricaoClube: string;
  valorInscricaoIndividual: string;
  percentualClube: string;
  valorReinscricao: string;
  tipoPix: string;
  chavePix: string;
  nomeExibidoPix: string;
  whatsappComprovante: string;
  formatoPagamento: string;
  limiteEquipesClube: string;
  qtdAtletasPorEquipe: string;
  formatoInsercao: string;
  alcanceCampeonato: string;
  nivelCampeonato: string;
  percentualTributos: string;
  percentualOrganizacao: string;
  percentualClubes: string;
  percentualPremiacaoAtleta: string;
  percentualPremiacaoClube: string;
  percentualPremiacaoTodasEtapas: string;
  premiacaoAdicionalTodasEtapas: string;
  qtdEtapasConsideradas: string;
  qtdPioresDescartar: string;
  qtdMelhoresDescartar: string;
  percentualPos1TodasEtapas: string;
  percentualPos2TodasEtapas: string;
  percentualPos3TodasEtapas: string;
  percentualPos4TodasEtapas: string;
  percentualPos5TodasEtapas: string;
  percentualOuro: string;
  percentualPrata: string;
  percentualBronze: string;
  percentualPos1Medalha: string;
  percentualPos2Medalha: string;
  percentualPos3Medalha: string;
  percentualPos4Medalha: string;
  percentualPos5Medalha: string;
  pontuacaoMinimaAtletaOuro: string;
  pontuacaoMinimaAtletaPrata: string;
  pontuacaoMinimaAtletaBronze: string;
  pontuacaoMinimaEquipeOuro: string;
  pontuacaoMinimaEquipePrata: string;
  pontuacaoMinimaEquipeBronze: string;
  ordemExibicao: string;
  abertoOutrosClubes: 'sim' | 'nao';
}

const DEFAULT_CHAMP_EXTRA: ChampExtraState = {
  type: 'individual', valorX: '', valorInscricaoClube: '', valorInscricaoIndividual: '', percentualClube: '',
  valorReinscricao: '', tipoPix: '', chavePix: '', nomeExibidoPix: '', whatsappComprovante: '',
  formatoPagamento: '', limiteEquipesClube: '', qtdAtletasPorEquipe: '', formatoInsercao: '',
  alcanceCampeonato: '', nivelCampeonato: '', percentualTributos: '', percentualOrganizacao: '',
  percentualClubes: '', percentualPremiacaoAtleta: '', percentualPremiacaoClube: '',
  percentualPremiacaoTodasEtapas: '', premiacaoAdicionalTodasEtapas: '', qtdEtapasConsideradas: '',
  qtdPioresDescartar: '', qtdMelhoresDescartar: '', percentualPos1TodasEtapas: '', percentualPos2TodasEtapas: '',
  percentualPos3TodasEtapas: '', percentualPos4TodasEtapas: '', percentualPos5TodasEtapas: '',
  percentualOuro: '', percentualPrata: '', percentualBronze: '', percentualPos1Medalha: '', percentualPos2Medalha: '',
  percentualPos3Medalha: '', percentualPos4Medalha: '', percentualPos5Medalha: '',
  pontuacaoMinimaAtletaOuro: '', pontuacaoMinimaAtletaPrata: '', pontuacaoMinimaAtletaBronze: '',
  pontuacaoMinimaEquipeOuro: '', pontuacaoMinimaEquipePrata: '', pontuacaoMinimaEquipeBronze: '',
  ordemExibicao: '', abertoOutrosClubes: 'sim'
};

function championshipToExtraState(c: Championship): ChampExtraState {
  const n = (v?: number) => (v === undefined || v === null ? '' : String(v));
  return {
    type: c.type,
    valorX: n(c.valorX),
    valorInscricaoClube: n(c.valorInscricaoClube),
    valorInscricaoIndividual: n(c.valorInscricaoIndividual),
    percentualClube: n(c.percentualClube),
    valorReinscricao: n(c.valorReinscricao),
    tipoPix: c.tipoPix || '',
    chavePix: c.chavePix || '',
    nomeExibidoPix: c.nomeExibidoPix || '',
    whatsappComprovante: c.whatsappComprovante || '',
    formatoPagamento: c.formatoPagamento || '',
    limiteEquipesClube: n(c.limiteEquipesClube),
    qtdAtletasPorEquipe: n(c.qtdAtletasPorEquipe),
    formatoInsercao: c.formatoInsercao || '',
    alcanceCampeonato: c.alcanceCampeonato || '',
    nivelCampeonato: n(c.nivelCampeonato),
    percentualTributos: n(c.percentualTributos),
    percentualOrganizacao: n(c.percentualOrganizacao),
    percentualClubes: n(c.percentualClubes),
    percentualPremiacaoAtleta: n(c.percentualPremiacaoAtleta),
    percentualPremiacaoClube: n(c.percentualPremiacaoClube),
    percentualPremiacaoTodasEtapas: n(c.percentualPremiacaoTodasEtapas),
    premiacaoAdicionalTodasEtapas: n(c.premiacaoAdicionalTodasEtapas),
    qtdEtapasConsideradas: n(c.qtdEtapasConsideradas),
    qtdPioresDescartar: n(c.qtdPioresDescartar),
    qtdMelhoresDescartar: n(c.qtdMelhoresDescartar),
    percentualPos1TodasEtapas: n(c.percentualPos1TodasEtapas),
    percentualPos2TodasEtapas: n(c.percentualPos2TodasEtapas),
    percentualPos3TodasEtapas: n(c.percentualPos3TodasEtapas),
    percentualPos4TodasEtapas: n(c.percentualPos4TodasEtapas),
    percentualPos5TodasEtapas: n(c.percentualPos5TodasEtapas),
    percentualOuro: n(c.percentualOuro),
    percentualPrata: n(c.percentualPrata),
    percentualBronze: n(c.percentualBronze),
    percentualPos1Medalha: n(c.percentualPos1Medalha),
    percentualPos2Medalha: n(c.percentualPos2Medalha),
    percentualPos3Medalha: n(c.percentualPos3Medalha),
    percentualPos4Medalha: n(c.percentualPos4Medalha),
    percentualPos5Medalha: n(c.percentualPos5Medalha),
    pontuacaoMinimaAtletaOuro: n(c.pontuacaoMinimaAtletaOuro),
    pontuacaoMinimaAtletaPrata: n(c.pontuacaoMinimaAtletaPrata),
    pontuacaoMinimaAtletaBronze: n(c.pontuacaoMinimaAtletaBronze),
    pontuacaoMinimaEquipeOuro: n(c.pontuacaoMinimaEquipeOuro),
    pontuacaoMinimaEquipePrata: n(c.pontuacaoMinimaEquipePrata),
    pontuacaoMinimaEquipeBronze: n(c.pontuacaoMinimaEquipeBronze),
    ordemExibicao: n(c.ordemExibicao),
    abertoOutrosClubes: c.abertoOutrosClubes || 'sim',
  };
}

function extraStateToPayload(e: ChampExtraState): Partial<ChampionshipInput> {
  const num = (v: string) => (v === '' ? undefined : Number(v));
  return {
    type: e.type,
    valorX: num(e.valorX),
    valorInscricaoClube: num(e.valorInscricaoClube),
    valorInscricaoIndividual: num(e.valorInscricaoIndividual),
    percentualClube: num(e.percentualClube),
    valorReinscricao: num(e.valorReinscricao),
    tipoPix: e.tipoPix || undefined,
    chavePix: e.chavePix || undefined,
    nomeExibidoPix: e.nomeExibidoPix || undefined,
    whatsappComprovante: e.whatsappComprovante || undefined,
    formatoPagamento: (e.formatoPagamento || undefined) as ChampionshipInput['formatoPagamento'],
    limiteEquipesClube: num(e.limiteEquipesClube),
    qtdAtletasPorEquipe: num(e.qtdAtletasPorEquipe),
    formatoInsercao: (e.formatoInsercao || undefined) as ChampionshipInput['formatoInsercao'],
    alcanceCampeonato: (e.alcanceCampeonato || undefined) as ChampionshipInput['alcanceCampeonato'],
    nivelCampeonato: num(e.nivelCampeonato),
    percentualTributos: num(e.percentualTributos),
    percentualOrganizacao: num(e.percentualOrganizacao),
    percentualClubes: num(e.percentualClubes),
    percentualPremiacaoAtleta: num(e.percentualPremiacaoAtleta),
    percentualPremiacaoClube: num(e.percentualPremiacaoClube),
    percentualPremiacaoTodasEtapas: num(e.percentualPremiacaoTodasEtapas),
    premiacaoAdicionalTodasEtapas: num(e.premiacaoAdicionalTodasEtapas),
    qtdEtapasConsideradas: num(e.qtdEtapasConsideradas),
    qtdPioresDescartar: num(e.qtdPioresDescartar),
    qtdMelhoresDescartar: num(e.qtdMelhoresDescartar),
    percentualPos1TodasEtapas: num(e.percentualPos1TodasEtapas),
    percentualPos2TodasEtapas: num(e.percentualPos2TodasEtapas),
    percentualPos3TodasEtapas: num(e.percentualPos3TodasEtapas),
    percentualPos4TodasEtapas: num(e.percentualPos4TodasEtapas),
    percentualPos5TodasEtapas: num(e.percentualPos5TodasEtapas),
    percentualOuro: num(e.percentualOuro),
    percentualPrata: num(e.percentualPrata),
    percentualBronze: num(e.percentualBronze),
    percentualPos1Medalha: num(e.percentualPos1Medalha),
    percentualPos2Medalha: num(e.percentualPos2Medalha),
    percentualPos3Medalha: num(e.percentualPos3Medalha),
    percentualPos4Medalha: num(e.percentualPos4Medalha),
    percentualPos5Medalha: num(e.percentualPos5Medalha),
    pontuacaoMinimaAtletaOuro: num(e.pontuacaoMinimaAtletaOuro),
    pontuacaoMinimaAtletaPrata: num(e.pontuacaoMinimaAtletaPrata),
    pontuacaoMinimaAtletaBronze: num(e.pontuacaoMinimaAtletaBronze),
    pontuacaoMinimaEquipeOuro: num(e.pontuacaoMinimaEquipeOuro),
    pontuacaoMinimaEquipePrata: num(e.pontuacaoMinimaEquipePrata),
    pontuacaoMinimaEquipeBronze: num(e.pontuacaoMinimaEquipeBronze),
    ordemExibicao: num(e.ordemExibicao),
    abertoOutrosClubes: e.abertoOutrosClubes,
  };
}

// Small helper for the percentage-group subtotal hints (e.g. "100% ✓" / "92% (falta 8%)").
function PercentSumHint({ label, values }: { label: string; values: string[] }) {
  const total = values.reduce((sum, v) => sum + (v === '' ? 0 : Number(v)), 0);
  const hasAny = values.some(v => v !== '');
  if (!hasAny) return null;
  const isComplete = Math.abs(total - 100) < 0.01;
  return (
    <p className={`text-[10px] font-bold sm:col-span-2 ${isComplete ? 'text-emerald-600' : 'text-amber-600'}`}>
      {label}: {total}% {isComplete ? '✓' : `(deveria somar 100%)`}
    </p>
  );
}

function ChampField({ label, value, onChange, type = 'text', placeholder }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="text-[10px] font-bold text-slate-500 uppercase block">{label}</label>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs text-slate-700"
      />
    </div>
  );
}

function ChampSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="space-y-1">
      <label className="text-[10px] font-bold text-slate-500 uppercase block">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs text-slate-700"
      >
        <option value="">Selecione...</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function ChampExtraFields({ values, onChange }: { values: ChampExtraState; onChange: (patch: Partial<ChampExtraState>) => void }) {
  return (
    <>
      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Valores de Inscrição por Modalidade</h4>
      </div>
      <ChampField label="Valor Inscrição Clube (R$)" type="number" value={values.valorInscricaoClube} onChange={v => onChange({ valorInscricaoClube: v })} />
      <ChampField label="Valor Inscrição Individual (R$)" type="number" value={values.valorInscricaoIndividual} onChange={v => onChange({ valorInscricaoIndividual: v })} />
      <ChampField label="Percentual Clube (%)" type="number" value={values.percentualClube} onChange={v => onChange({ percentualClube: v })} />
      <ChampField label="Valor Re-inscrição (R$)" type="number" value={values.valorReinscricao} onChange={v => onChange({ valorReinscricao: v })} placeholder="Cobrado quando o atleta se inscreve de novo na mesma etapa/modalidade" />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Dados para Pagamento</h4>
      </div>
      <ChampSelect label="Tipo de PIX" value={values.tipoPix} onChange={v => onChange({ tipoPix: v })} options={[
        { value: 'celular', label: 'Celular' }, { value: 'cpf', label: 'CPF' }, { value: 'cnpj', label: 'CNPJ' }, { value: 'aleatoria', label: 'Chave Aleatória' }
      ]} />
      <ChampField label="Chave PIX" value={values.chavePix} onChange={v => onChange({ chavePix: v })} />
      <ChampField label="Nome Exibido" value={values.nomeExibidoPix} onChange={v => onChange({ nomeExibidoPix: v })} />
      <ChampField label="Whatsapp Comprovante (ddd+número)" value={values.whatsappComprovante} onChange={v => onChange({ whatsappComprovante: v })} placeholder="Ex: 61991234567" />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Tipo de Campeonato</h4>
      </div>
      <ChampSelect label="Tipo de campeonato" value={values.type} onChange={v => onChange({ type: (v || 'individual') as 'individual' | 'clube' })} options={[
        { value: 'clube', label: 'Clubes' }, { value: 'individual', label: 'Individual' }
      ]} />
      <ChampSelect label="Formato de pagamento" value={values.formatoPagamento} onChange={v => onChange({ formatoPagamento: v })} options={[
        { value: 'campeonato', label: 'Pagamento para o campeonato' }, { value: 'etapa', label: 'Pagamento por etapa' }
      ]} />
      {values.type === 'clube' && (
        <>
          <ChampField label="Limite de equipes por clube" type="number" value={values.limiteEquipesClube} onChange={v => onChange({ limiteEquipesClube: v })} />
          <ChampField label="Quantidade de atletas por equipe" type="number" value={values.qtdAtletasPorEquipe} onChange={v => onChange({ qtdAtletasPorEquipe: v })} />
        </>
      )}
      <ChampSelect label="Formato de Inscrição" value={values.formatoInsercao} onChange={v => onChange({ formatoInsercao: v })} options={[
        { value: 'por_etapa', label: 'Inscrição por etapa' }, { value: 'todas_etapas', label: 'Inscrição para todas as etapas' }
      ]} />
      <ChampSelect label="Alcance do campeonato" value={values.alcanceCampeonato} onChange={v => onChange({ alcanceCampeonato: v })} options={[
        { value: 'local_distrital', label: 'Local/Distrital' }, { value: 'regional', label: 'Regional' }, { value: 'estadual', label: 'Estadual' }, { value: 'nacional', label: 'Nacional' }
      ]} />
      <ChampSelect label="Nível do campeonato" value={values.nivelCampeonato} onChange={v => onChange({ nivelCampeonato: v })} options={[
        { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }
      ]} />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Definições de Valores</h4>
      </div>
      <ChampField label="% Tributos" type="number" value={values.percentualTributos} onChange={v => onChange({ percentualTributos: v })} />
      <ChampField label="% Organização" type="number" value={values.percentualOrganizacao} onChange={v => onChange({ percentualOrganizacao: v })} />
      <ChampField label="% Clubes" type="number" value={values.percentualClubes} onChange={v => onChange({ percentualClubes: v })} />
      <ChampField label="% Premiação Atleta" type="number" value={values.percentualPremiacaoAtleta} onChange={v => onChange({ percentualPremiacaoAtleta: v })} />
      <ChampField label="% Premiação Clube" type="number" value={values.percentualPremiacaoClube} onChange={v => onChange({ percentualPremiacaoClube: v })} />
      <PercentSumHint label="Soma dos 5 percentuais" values={[values.percentualTributos, values.percentualOrganizacao, values.percentualClubes, values.percentualPremiacaoAtleta, values.percentualPremiacaoClube]} />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Premiações Todas as Etapas</h4>
        <p className="text-[10px] text-slate-400">Fatia (dentro do % Premiação Atleta) reservada ao ranking somado de todas as etapas.</p>
      </div>
      <ChampField label="% Premiação Atleta Todas as Etapas" type="number" value={values.percentualPremiacaoTodasEtapas} onChange={v => onChange({ percentualPremiacaoTodasEtapas: v })} />
      <ChampField label="Premiação Adicional Todas as Etapas (R$)" type="number" value={values.premiacaoAdicionalTodasEtapas} onChange={v => onChange({ premiacaoAdicionalTodasEtapas: v })} />
      <ChampField label="Quantidade de Etapas" type="number" value={values.qtdEtapasConsideradas} onChange={v => onChange({ qtdEtapasConsideradas: v })} />
      <ChampField label="Qtd. Piores Resultados a Não Computar" type="number" value={values.qtdPioresDescartar} onChange={v => onChange({ qtdPioresDescartar: v })} />
      <ChampField label="Qtd. Melhores Resultados a Não Computar" type="number" value={values.qtdMelhoresDescartar} onChange={v => onChange({ qtdMelhoresDescartar: v })} />
      <ChampField label="% 1º lugar" type="number" value={values.percentualPos1TodasEtapas} onChange={v => onChange({ percentualPos1TodasEtapas: v })} />
      <ChampField label="% 2º lugar" type="number" value={values.percentualPos2TodasEtapas} onChange={v => onChange({ percentualPos2TodasEtapas: v })} />
      <ChampField label="% 3º lugar" type="number" value={values.percentualPos3TodasEtapas} onChange={v => onChange({ percentualPos3TodasEtapas: v })} />
      <ChampField label="% 4º lugar" type="number" value={values.percentualPos4TodasEtapas} onChange={v => onChange({ percentualPos4TodasEtapas: v })} />
      <ChampField label="% 5º lugar" type="number" value={values.percentualPos5TodasEtapas} onChange={v => onChange({ percentualPos5TodasEtapas: v })} />
      <PercentSumHint label="Soma 1º ao 5º (Todas as Etapas)" values={[values.percentualPos1TodasEtapas, values.percentualPos2TodasEtapas, values.percentualPos3TodasEtapas, values.percentualPos4TodasEtapas, values.percentualPos5TodasEtapas]} />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Premiações Atleta / Clube</h4>
        <p className="text-[10px] text-slate-400">Restante do % Premiação Atleta, dividido em Ouro/Prata/Bronze. A curva 1º-5º abaixo é reaplicada dentro de cada uma das três.</p>
      </div>
      <ChampField label="% Ouro" type="number" value={values.percentualOuro} onChange={v => onChange({ percentualOuro: v })} />
      <ChampField label="% Prata" type="number" value={values.percentualPrata} onChange={v => onChange({ percentualPrata: v })} />
      <ChampField label="% Bronze" type="number" value={values.percentualBronze} onChange={v => onChange({ percentualBronze: v })} />
      <PercentSumHint label="Soma Todas Etapas + Ouro + Prata + Bronze" values={[values.percentualPremiacaoTodasEtapas, values.percentualOuro, values.percentualPrata, values.percentualBronze]} />
      <ChampField label="% 1º lugar" type="number" value={values.percentualPos1Medalha} onChange={v => onChange({ percentualPos1Medalha: v })} />
      <ChampField label="% 2º lugar" type="number" value={values.percentualPos2Medalha} onChange={v => onChange({ percentualPos2Medalha: v })} />
      <ChampField label="% 3º lugar" type="number" value={values.percentualPos3Medalha} onChange={v => onChange({ percentualPos3Medalha: v })} />
      <ChampField label="% 4º lugar" type="number" value={values.percentualPos4Medalha} onChange={v => onChange({ percentualPos4Medalha: v })} />
      <ChampField label="% 5º lugar" type="number" value={values.percentualPos5Medalha} onChange={v => onChange({ percentualPos5Medalha: v })} />
      <PercentSumHint label="Soma 1º ao 5º (Ouro/Prata/Bronze)" values={[values.percentualPos1Medalha, values.percentualPos2Medalha, values.percentualPos3Medalha, values.percentualPos4Medalha, values.percentualPos5Medalha]} />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Pontuação Mínima Atleta — Ouro, Prata e Bronze</h4>
      </div>
      <ChampField label="Pontuação Mínima Ouro" type="number" value={values.pontuacaoMinimaAtletaOuro} onChange={v => onChange({ pontuacaoMinimaAtletaOuro: v })} />
      <ChampField label="Pontuação Mínima Prata" type="number" value={values.pontuacaoMinimaAtletaPrata} onChange={v => onChange({ pontuacaoMinimaAtletaPrata: v })} />
      <ChampField label="Pontuação Mínima Bronze" type="number" value={values.pontuacaoMinimaAtletaBronze} onChange={v => onChange({ pontuacaoMinimaAtletaBronze: v })} />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Pontuação Mínima Equipe — Ouro, Prata e Bronze</h4>
      </div>
      <ChampField label="Pontuação Mínima Ouro" type="number" value={values.pontuacaoMinimaEquipeOuro} onChange={v => onChange({ pontuacaoMinimaEquipeOuro: v })} />
      <ChampField label="Pontuação Mínima Prata" type="number" value={values.pontuacaoMinimaEquipePrata} onChange={v => onChange({ pontuacaoMinimaEquipePrata: v })} />
      <ChampField label="Pontuação Mínima Bronze" type="number" value={values.pontuacaoMinimaEquipeBronze} onChange={v => onChange({ pontuacaoMinimaEquipeBronze: v })} />

      <div className="sm:col-span-2 pt-2 border-t border-slate-100">
        <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Ordem de Exibição e Visibilidade</h4>
      </div>
      <ChampField label="Ordem" type="number" value={values.ordemExibicao} onChange={v => onChange({ ordemExibicao: v })} />
      <ChampSelect label="Aberto para outros clubes" value={values.abertoOutrosClubes} onChange={v => onChange({ abertoOutrosClubes: (v || 'sim') as 'sim' | 'nao' })} options={[
        { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }
      ]} />
    </>
  );
}

// =============================================================================
// QuickAddWeaponModal — Modal rápido para cadastrar arma durante a inscrição
// =============================================================================
interface QuickAddWeaponModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: User | null;
  initialSearch?: string;
  currentUser: User | null;
  weaponLookupOptions?: WeaponLookupOption[];
  onWeaponCreated: (weapon: Weapon, formattedLabel: string) => void;
}

function QuickAddWeaponModal({
  isOpen,
  onClose,
  member,
  initialSearch = '',
  currentUser,
  weaponLookupOptions = [],
  onWeaponCreated,
}: QuickAddWeaponModalProps) {
  const [ownerType, setOwnerType] = React.useState<'atleta' | 'clube'>('atleta');
  const [weaponNumber, setWeaponNumber] = React.useState('');
  const [sigmaNumber, setSigmaNumber] = React.useState('');
  const [weaponClass, setWeaponClass] = React.useState('');
  const [manufacturer, setManufacturer] = React.useState('');
  const [model, setModel] = React.useState('');
  const [caliber, setCaliber] = React.useState('');
  const [registrySystem, setRegistrySystem] = React.useState('SIGMA');
  const [permissionStatus, setPermissionStatus] = React.useState('Permitido');
  const [gtExpirationDate, setGtExpirationDate] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (isOpen) {
      setOwnerType('atleta');
      setError('');
      const trimmed = (initialSearch || '').trim();
      setModel(trimmed);
      setWeaponNumber('');
      setSigmaNumber('');
      setWeaponClass('');
      setManufacturer('');
      setCaliber('');
      setRegistrySystem('SIGMA');
      setPermissionStatus('Permitido');
      setGtExpirationDate('');
    }
  }, [isOpen, initialSearch]);

  if (!isOpen) return null;

  const lookup = (kind: string) => weaponLookupOptions.filter(o => o.kind === kind);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manufacturer.trim() || !model.trim() || !caliber.trim()) {
      setError('Fabricante, Modelo e Calibre são obrigatórios.');
      return;
    }

    setSaving(true);
    setError('');
    if (ownerType === 'atleta' && !gtExpirationDate) {
      setError('Vencimento da Guia de Trânsito é obrigatório para armas do atleta.');
      return;
    }
    try {
      const targetOwnerId = ownerType === 'clube' ? currentUser?.clubId : (member?.id || currentUser?.id);
      const res = await fetch('/api/weapons', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || '',
        },
        body: JSON.stringify({
          ownerId: targetOwnerId,
          cpf: ownerType === 'atleta' ? (member?.cpf || currentUser?.cpf) : undefined,
          clubId: member?.clubId || currentUser?.clubId,
          gtExpirationDate: ownerType === 'atleta' ? gtExpirationDate : undefined,
          ownerType: ownerType,
          manufacturer: manufacturer.trim(),
          model: model.trim(),
          caliber: caliber.trim(),
          weaponNumber: weaponNumber.trim() || undefined,
          sigmaNumber: sigmaNumber.trim() || undefined,
          serialNumber: weaponNumber.trim() || sigmaNumber.trim() || undefined,
          weaponClass: weaponClass || undefined,
          registrySystem: registrySystem || undefined,
          permissionStatus: permissionStatus || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao cadastrar arma.');
      }

      const createdWeapon = data.weapon;
      const formatted = formatWeaponLabel(createdWeapon);
      onWeaponCreated(createdWeapon, formatted);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Erro ao salvar arma.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white max-w-lg w-full rounded-2xl shadow-2xl overflow-hidden text-slate-800 p-6 space-y-4 text-left border border-slate-100 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
              <PlusCircle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-slate-900 text-sm">Cadastrar Nova Arma na Inscrição</h4>
              {member && (
                <p className="text-[11px] text-slate-500">
                  Atleta: <span className="font-semibold text-slate-800">{member.fullName}</span> {member.cpf ? `(${member.cpf})` : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-xl text-xs font-semibold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {/* Owner Selector */}
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Vincular arma a quem?</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOwnerType('atleta')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  ownerType === 'atleta'
                    ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                🎯 Arma do Atleta
              </button>
              <button
                type="button"
                onClick={() => setOwnerType('clube')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  ownerType === 'clube'
                    ? 'bg-purple-50 border-purple-500 text-purple-700 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                🏛️ Acervo do Clube
              </button>
            </div>
          </div>

          {/* Número de Série / Número da Arma & SIGMA */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Nº de Série / Nº da Arma
              </label>
              <input
                type="text"
                placeholder="Ex: AGL584781"
                value={weaponNumber}
                onChange={e => setWeaponNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-mono font-bold text-slate-800"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Nº SIGMA
              </label>
              <input
                type="text"
                placeholder="Ex: 2002911378"
                value={sigmaNumber}
                onChange={e => setSigmaNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-mono font-bold text-slate-800"
              />
            </div>
          </div>

          {/* Vencimento Guia de Trânsito (obrigatório se arma do atleta) */}
          {ownerType === 'atleta' && (
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Vencimento Guia de Trânsito <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={gtExpirationDate}
                onChange={e => setGtExpirationDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
              />
            </div>
          )}

          {/* Classe */}
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Classe da Arma</label>
            <select
              value={weaponClass}
              onChange={e => setWeaponClass(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-700"
            >
              <option value="">Selecione a classe...</option>
              {lookup('classe').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
              {!lookup('classe').some(o => o.label === 'Pistola') && <option value="Pistola">Pistola</option>}
              {!lookup('classe').some(o => o.label === 'Revólver') && <option value="Revólver">Revólver</option>}
              {!lookup('classe').some(o => o.label === 'Carabina') && <option value="Carabina">Carabina</option>}
              {!lookup('classe').some(o => o.label === 'Fuzil') && <option value="Fuzil">Fuzil</option>}
              {!lookup('classe').some(o => o.label === 'Espingarda') && <option value="Espingarda">Espingarda</option>}
            </select>
          </div>

          {/* Fabricante e Modelo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Fabricante <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                list="quick-manufacturers-list"
                placeholder="Ex: TAURUS, IMBEL, GLOCK..."
                value={manufacturer}
                onChange={e => setManufacturer(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
                required
              />
              <datalist id="quick-manufacturers-list">
                {lookup('fabricante').map(o => <option key={o.id} value={o.label} />)}
                <option value="TAURUS" />
                <option value="IMBEL" />
                <option value="GLOCK" />
                <option value="CBC" />
                <option value="BOITO" />
                <option value="CZ" />
                <option value="BERETTA" />
                <option value="COLT" />
                <option value="SMITH & WESSON" />
              </datalist>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Modelo <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                list="quick-models-list"
                placeholder="Ex: TS9, PT 58 HC PLUS, G17..."
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
                required
              />
              <datalist id="quick-models-list">
                {lookup('modelo').map(o => <option key={o.id} value={o.label} />)}
              </datalist>
            </div>
          </div>

          {/* Calibre */}
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
              Calibre <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              list="quick-calibers-list"
              placeholder="Ex: 9mm, .380 Auto, .40 S&W, .45 ACP, .38 SPL, 12 GA..."
              value={caliber}
              onChange={e => setCaliber(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
              required
            />
            <datalist id="quick-calibers-list">
              {lookup('calibre').map(o => <option key={o.id} value={o.label} />)}
              <option value="9mm" />
              <option value=".380 Auto" />
              <option value=".40 S&W" />
              <option value=".45 ACP" />
              <option value=".38 SPL" />
              <option value=".357 Mag" />
              <option value=".22 LR" />
              <option value="12 GA" />
            </datalist>
          </div>

          {/* Sistema de Registro & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Sistema de Registro</label>
              <select
                value={registrySystem}
                onChange={e => setRegistrySystem(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-700"
              >
                <option value="SIGMA">SIGMA (Exército)</option>
                <option value="SINARM">SINARM (Polícia Federal)</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Status de Permissão</label>
              <select
                value={permissionStatus}
                onChange={e => setPermissionStatus(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-700"
              >
                <option value="Permitido">Uso Permitido</option>
                <option value="Restrito">Uso Restrito</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md shadow-blue-200"
            >
              {saving ? 'Cadastrando...' : 'Cadastrar e Vincular Arma'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =============================================================================
// QuickEditWeaponModal — Modal rápido para editar arma e regularizar Guia de Trânsito
// =============================================================================
interface QuickEditWeaponModalProps {
  isOpen: boolean;
  onClose: () => void;
  weapon: Weapon | null;
  currentUser: User | null;
  weaponLookupOptions?: WeaponLookupOption[];
  onWeaponUpdated: (weapon: Weapon, formattedLabel: string) => void;
}

function QuickEditWeaponModal({
  isOpen,
  onClose,
  weapon,
  currentUser,
  weaponLookupOptions = [],
  onWeaponUpdated,
}: QuickEditWeaponModalProps) {
  const [weaponNumber, setWeaponNumber] = React.useState('');
  const [sigmaNumber, setSigmaNumber] = React.useState('');
  const [weaponClass, setWeaponClass] = React.useState('');
  const [manufacturer, setManufacturer] = React.useState('');
  const [model, setModel] = React.useState('');
  const [caliber, setCaliber] = React.useState('');
  const [registrySystem, setRegistrySystem] = React.useState('SIGMA');
  const [permissionStatus, setPermissionStatus] = React.useState('Permitido');
  const [gtExpirationDate, setGtExpirationDate] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (isOpen && weapon) {
      setError('');
      setManufacturer(weapon.manufacturer || '');
      setModel(weapon.model || '');
      setCaliber(weapon.caliber || '');
      setWeaponNumber(weapon.weaponNumber || '');
      setSigmaNumber(weapon.sigmaNumber || '');
      setWeaponClass((weapon as any).weaponClass || '');
      setRegistrySystem((weapon as any).registrySystem || 'SIGMA');
      setPermissionStatus((weapon as any).permissionStatus || 'Permitido');
      setGtExpirationDate(weapon.gtExpirationDate ? weapon.gtExpirationDate.split('T')[0] : '');
    }
  }, [isOpen, weapon]);

  if (!isOpen || !weapon) return null;

  const lookup = (kind: string) => weaponLookupOptions.filter(o => o.kind === kind);

  const todayStr = new Date().toISOString().split('T')[0];
  const isMissing = !gtExpirationDate;
  const isExpired = !isMissing && gtExpirationDate < todayStr;
  const hasPendencia = isMissing || isExpired;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manufacturer.trim() || !model.trim() || !caliber.trim()) {
      setError('Fabricante, Modelo e Calibre são obrigatórios.');
      return;
    }

    if (!gtExpirationDate) {
      setError('O campo Vencimento da Guia de Trânsito é obrigatório para regularizar a arma.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      const res = await fetch(`/api/weapons/${weapon.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || '',
        },
        body: JSON.stringify({
          manufacturer: manufacturer.trim(),
          model: model.trim(),
          caliber: caliber.trim(),
          weaponNumber: weaponNumber.trim() || undefined,
          sigmaNumber: sigmaNumber.trim() || undefined,
          serialNumber: weaponNumber.trim() || sigmaNumber.trim() || undefined,
          weaponClass: weaponClass || undefined,
          registrySystem: registrySystem || undefined,
          permissionStatus: permissionStatus || undefined,
          gtExpirationDate: gtExpirationDate,
          ownerType: 'atleta',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao atualizar dados da arma.');
      }

      const updatedWeapon = data.weapon;
      const formatted = formatWeaponLabel(updatedWeapon);
      onWeaponUpdated(updatedWeapon, formatted);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Erro ao atualizar arma.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white max-w-lg w-full rounded-2xl shadow-2xl overflow-hidden text-slate-800 p-6 space-y-4 text-left border border-slate-100 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-red-100 text-red-600 flex items-center justify-center font-bold">
              <Pencil className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-base leading-tight">
                Regularizar Arma & Guia de Trânsito
              </h3>
              <p className="text-[11px] text-slate-500 font-medium">
                {weapon.ownerName ? `Atleta: ${weapon.ownerName}` : 'Arma Própria do Atleta'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 transition p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {hasPendencia && (
          <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-xl text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>
              {isMissing
                ? 'Pendência: Esta arma ainda não possui a Guia de Trânsito cadastrada.'
                : `Pendência: A Guia de Trânsito desta arma está vencida (${gtExpirationDate.split('-').reverse().join('/')}).`}
            </span>
          </div>
        )}

        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold border border-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {/* Vencimento Guia de Trânsito - Destaque */}
          <div className="bg-amber-50/70 border-2 border-amber-300 p-3 rounded-xl space-y-1">
            <label className="text-[10px] font-bold text-amber-900 uppercase block">
              Vencimento Guia de Trânsito <span className="text-red-600">*</span>
            </label>
            <input
              type="date"
              required
              value={gtExpirationDate}
              onChange={e => setGtExpirationDate(e.target.value)}
              className="w-full bg-white border border-amber-300 outline-none p-2 rounded-lg focus:border-amber-500 text-xs font-bold text-slate-900"
            />
            <p className="text-[10px] text-amber-700">
              Informe a data de validade da Guia de Trânsito vinculada a esta arma.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Nº de Série / Nº da Arma
              </label>
              <input
                type="text"
                placeholder="Ex: AGL584781"
                value={weaponNumber}
                onChange={e => setWeaponNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Nº SIGMA
              </label>
              <input
                type="text"
                placeholder="Ex: 2002911378"
                value={sigmaNumber}
                onChange={e => setSigmaNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
              Classe da Arma
            </label>
            <select
              value={weaponClass}
              onChange={e => setWeaponClass(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-700"
            >
              <option value="">Selecione a classe...</option>
              {lookup('classe').map(o => (
                <option key={o.id} value={o.label}>{o.label}</option>
              ))}
              <option value="Pistola">Pistola</option>
              <option value="Revólver">Revólver</option>
              <option value="Carabina">Carabina</option>
              <option value="Espingarda">Espingarda</option>
              <option value="Fuzil">Fuzil</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Fabricante <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                list="quick-edit-manufacturers-list"
                placeholder="Ex: TAURUS, IMBEL, GLOCK..."
                value={manufacturer}
                onChange={e => setManufacturer(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
                required
              />
              <datalist id="quick-edit-manufacturers-list">
                {lookup('fabricante').map(o => <option key={o.id} value={o.label} />)}
                <option value="TAURUS" />
                <option value="IMBEL" />
                <option value="GLOCK" />
                <option value="CBC" />
                <option value="BOITO" />
                <option value="CZ" />
                <option value="BERETTA" />
                <option value="COLT" />
                <option value="SMITH & WESSON" />
              </datalist>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Modelo <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                list="quick-edit-models-list"
                placeholder="Ex: TS9, PT 58 HC PLUS, G17..."
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
                required
              />
              <datalist id="quick-edit-models-list">
                {lookup('modelo').map(o => <option key={o.id} value={o.label} />)}
              </datalist>
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
              Calibre <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              list="quick-edit-calibers-list"
              placeholder="Ex: 9mm, .380 Auto, .40 S&W, .45 ACP, .38 SPL, 12 GA..."
              value={caliber}
              onChange={e => setCaliber(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-800"
              required
            />
            <datalist id="quick-edit-calibers-list">
              {lookup('calibre').map(o => <option key={o.id} value={o.label} />)}
              <option value="9mm" />
              <option value=".380 Auto" />
              <option value=".40 S&W" />
              <option value=".45 ACP" />
              <option value=".38 SPL" />
              <option value=".357 Magnum" />
              <option value=".22 LR" />
              <option value="12 GA" />
            </datalist>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Sistema de Registro</label>
              <select
                value={registrySystem}
                onChange={e => setRegistrySystem(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-700"
              >
                <option value="SIGMA">SIGMA (Exército)</option>
                <option value="SINARM">SINARM (Polícia Federal)</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Status de Permissão</label>
              <select
                value={permissionStatus}
                onChange={e => setPermissionStatus(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs font-semibold text-slate-700"
              >
                <option value="Permitido">Uso Permitido</option>
                <option value="Restrito">Uso Restrito</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md shadow-red-200"
            >
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =============================================================================
// InscricaoClubePanel — Inscrição em lote para atletas do clube
// =============================================================================
interface InscricaoClubePanelProps {
  championships: Championship[];
  stages: Stage[];
  modalities: Modality[];
  currentUser: User | null;
  multiChampionships?: MultiChampionship[];
  initialPrefill?: ClubBulkRegistrationPrefill | null;
  onPrefillApplied?: () => void;
  registrations?: Registration[];
  onRefreshData?: () => Promise<void>;
  onWeaponClaimed?: (weapon: Weapon) => void | Promise<void>;
  weaponLookupOptions?: WeaponLookupOption[];
}

function InscricaoClubePanel({ championships, stages, modalities, currentUser, multiChampionships = [], initialPrefill, onPrefillApplied, registrations = [], onRefreshData, onWeaponClaimed, weaponLookupOptions = [] }: InscricaoClubePanelProps) {
  const [mode, setMode] = React.useState<'individual' | 'multi'>(() => initialPrefill?.mode || 'individual');
  const [champId, setChampId] = React.useState(() => initialPrefill?.mode === 'individual' ? initialPrefill.championshipId : '');
  const [stageId, setStageId] = React.useState(() => initialPrefill?.mode === 'individual' ? initialPrefill.stageId : '');
  const [modalityId, setModalityId] = React.useState('');
  const [multiId, setMultiId] = React.useState(() => initialPrefill?.mode === 'multi' ? initialPrefill.multiChampionshipId : '');

  React.useEffect(() => {
    if (initialPrefill) onPrefillApplied?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [members, setMembers] = React.useState<User[]>([]);
  const [clubWeapons, setClubWeapons] = React.useState<Weapon[]>([]);
  const [loadingMembers, setLoadingMembers] = React.useState(false);
  const [selectedAthletes, setSelectedAthletes] = React.useState<Record<string, { weaponId: string; weaponSource: 'propria' | 'clube' | ''; checked: boolean }>>({});
  const [searchQueries, setSearchQueries] = React.useState<Record<string, string>>({});
  const [searchResults, setSearchResults] = React.useState<Record<string, Weapon[]>>({});
  const [searchingWeapon, setSearchingWeapon] = React.useState<Record<string, boolean>>({});
  const [saving, setSaving] = React.useState(false);
  const [success, setSuccess] = React.useState<{ userId: string; status: string; message?: string }[] | null>(null);
  const [pixPayment, setPixPayment] = React.useState<{ pixCopiaECola: string; txId: string } | null>(null);
  const [showPixModal, setShowPixModal] = React.useState(false);
  const [clubInvoiceCount, setClubInvoiceCount] = React.useState(0);
  const [error, setError] = React.useState('');

  // No celular, marcar um atleta abre um popup para vincular a arma em vez de
  // expandir a linha (que ficava espremida/escondida no scroll horizontal da tabela).
  const [isMobile, setIsMobile] = React.useState(false);
  const [weaponModalMemberId, setWeaponModalMemberId] = React.useState<string | null>(null);
  // Campo único de arma: qual atleta tem o dropdown de busca/seleção aberto no momento.
  const [openWeaponFieldId, setOpenWeaponFieldId] = React.useState<string | null>(null);

  // Modal para cadastrar nova arma durante a inscrição do atleta
  const [showAddWeaponModal, setShowAddWeaponModal] = React.useState(false);
  const [addWeaponMember, setAddWeaponMember] = React.useState<User | null>(null);
  const [addWeaponInitialSearch, setAddWeaponInitialSearch] = React.useState('');
  const [editingWeaponTarget, setEditingWeaponTarget] = React.useState<Weapon | null>(null);
  const [showEditWeaponModal, setShowEditWeaponModal] = React.useState(false);
  const [claimWeaponState, setClaimWeaponState] = React.useState<{ weapon: Weapon; member: User; searchedIdentifier: string } | null>(null);
  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(window.innerWidth <= 767);
    update();
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const activeMultiChampionships = multiChampionships.filter(m => m.status === 'active');
  const selectedMulti = multiChampionships.find(m => m.id === multiId);
  const multiItems = selectedMulti?.items && selectedMulti.items.length > 0 ? selectedMulti.items : [];
  const multiStages = multiItems.map(it => stages.find(s => s.id === it.stageId)).filter((s): s is Stage => Boolean(s));
  const multiSexConstraints = Array.from(new Set(multiStages.map(s => (s.sexo || 'misto').toLowerCase()).filter(s => s !== 'misto')));
  const multiImpossibleSex = multiSexConstraints.length > 1;
  const multiSexConstraint = multiSexConstraints.length === 1 ? multiSexConstraints[0] : null;

  const multiAvailableModalities = React.useMemo(() => {
    if (!selectedMulti) return [];
    const champIds = multiItems.length > 0 ? multiItems.map(it => it.championshipId) : (selectedMulti.championshipIds || []);
    const packageChamps = champIds.map(id => championships.find(c => c.id === id)).filter((c): c is Championship => Boolean(c));
    if (packageChamps.length === 0) return [];
    const commonIds = packageChamps.reduce<string[]>(
      (acc, c) => acc.filter(id => (c.modalities || []).includes(id)),
      packageChamps[0].modalities || []
    );
    return modalities.filter(m => commonIds.includes(m.id));
  }, [selectedMulti, multiItems, championships, modalities]);

  // Apenas campeonatos que possuem etapas abertas para resultados e não homologadas
  const activeChampionshipsWithOpenStages = React.useMemo(() => {
    return championships.filter(c => {
      const cStages = stages.filter(s => s.championshipId === c.id);
      return cStages.some(s => {
        const isHomologada = (s.homologarResultado || '').toLowerCase() === 'sim';
        const isAberta = (s.abertoParaResultados || '').toLowerCase() === 'sim';
        return !isHomologada && isAberta;
      });
    });
  }, [championships, stages]);

  const champStages = React.useMemo(() => {
    return stages.filter(s => {
      if (s.championshipId !== champId) return false;
      const isHomologada = (s.homologarResultado || '').toLowerCase() === 'sim';
      const isAberta = (s.abertoParaResultados || '').toLowerCase() === 'sim';
      return !isHomologada && isAberta;
    });
  }, [stages, champId]);

  const currentStage = stages.find(s => s.id === stageId);
  const selectedChamp = championships.find(c => c.id === champId);
  const champAvailableModalities = modalities.filter(m => (selectedChamp?.modalities || []).includes(m.id));
  const filteredMembers = React.useMemo(() => {
    const stageSex = mode === 'multi' ? (multiSexConstraint || 'misto') : (currentStage?.sexo || 'misto');
    if (stageSex === 'misto') return members;
    return members.filter(m => {
      const athleteSex = (m.sex || '').toLowerCase();
      return athleteSex === stageSex.toLowerCase();
    });
  }, [members, currentStage, mode, multiSexConstraint]);

  const [athleteFilterQuery, setAthleteFilterQuery] = React.useState('');
  React.useEffect(() => {
    setSelectedAthletes({});
    setSearchQueries({});
    setSearchResults({});
  }, [modalityId]);
  const displayedMembers = React.useMemo(() => {
    const q = normalizeSearchText(athleteFilterQuery.trim());
    if (!q) return filteredMembers;
    const qDigits = q.replace(/\D/g, '');
    return filteredMembers.filter(m => {
      if (normalizeSearchText(m.fullName).includes(q)) return true;
      if (qDigits && (m.cpf || '').replace(/\D/g, '').includes(qDigits)) return true;
      if (qDigits && (m.crNumber || '').replace(/\D/g, '').includes(qDigits)) return true;
      return false;
    });
  }, [filteredMembers, athleteFilterQuery]);

  // Atletas que já têm inscrição neste campeonato > etapa > modalidade (qualquer situação de
  // pagamento): se inscritos de novo, será Re-inscrição. No pacote, vale ter inscrição em
  // ao menos uma das etapas dele (mesma regra do servidor).
  const reinscricaoUserIds = React.useMemo(() => {
    const ids = new Set<string>();
    if (!modalityId) return ids;
    const targets = mode === 'individual'
      ? (champId && stageId ? [{ championshipId: champId, stageId }] : [])
      : multiItems.map(it => ({ championshipId: it.championshipId, stageId: it.stageId }));
    if (targets.length === 0) return ids;
    for (const r of registrations) {
      if (r.modalityId !== modalityId) continue;
      if (targets.some(t => t.championshipId === r.championshipId && t.stageId === r.stageId)) ids.add(r.userId);
    }
    return ids;
  }, [registrations, mode, champId, stageId, modalityId, multiItems]);

  React.useEffect(() => {
    if (mode === 'individual') {
      if (!champId || !stageId || !modalityId || !currentUser) return;
    } else {
      if (!multiId || !modalityId || !currentUser) return;
    }
    setLoadingMembers(true);
    setError('');
    setSuccess(null);
    setSelectedAthletes({});
    setAthleteFilterQuery('');
    setWeaponModalMemberId(null);

    const referenceChampId = mode === 'individual' ? champId : (multiItems[0]?.championshipId || '');
    const clubId = currentUser!.role === 'master_admin'
      ? championships.find(c => c.id === referenceChampId)?.clubId || currentUser!.clubId
      : currentUser!.clubId;

    if (!clubId) {
      setError('ID do clube não identificado.');
      setLoadingMembers(false);
      return;
    }

    fetch(`/api/club-members?clubId=${clubId}`, {
      headers: { 'x-user-id': currentUser!.id }
    })
      .then(r => {
        if (!r.ok) throw new Error('Falha ao buscar membros');
        return r.json();
      })
      .then(data => {
        setMembers(data.members || []);
        setClubWeapons(data.weapons || []);
      })
      .catch(err => setError(err.message))
      .finally(() => setLoadingMembers(false));
  }, [mode, champId, stageId, multiId, modalityId, currentUser]);

  const handleToggleAthlete = (userId: string) => {
    const wasChecked = selectedAthletes[userId]?.checked || false;
    setSelectedAthletes(prev => {
      const current = prev[userId] || { weaponId: '', checked: false };
      return {
        ...prev,
        [userId]: { ...current, checked: !current.checked }
      };
    });
    if (!wasChecked && isMobile) {
      setWeaponModalMemberId(userId);
    }
  };

  const handleSelectWeaponSource = (userId: string, weaponSource: 'propria' | 'clube') => {
    setSelectedAthletes(prev => {
      const current = prev[userId] || { weaponId: '', weaponSource: '', checked: false };
      return {
        ...prev,
        [userId]: { ...current, weaponSource, checked: true }
      };
    });
  };

  const handleSelectWeapon = (userId: string, weaponId: string) => {
    setSelectedAthletes(prev => {
      const current = prev[userId] || { weaponId: '', weaponSource: '', checked: false };
      return {
        ...prev,
        [userId]: { ...current, weaponId, checked: true }
      };
    });
  };

  const handleSearchWeapon = async (userId: string, q: string) => {
    setSearchQueries(prev => ({ ...prev, [userId]: q }));
    if (q.trim().length < 2) {
      setSearchResults(prev => ({ ...prev, [userId]: [] }));
      return;
    }
    setSearchingWeapon(prev => ({ ...prev, [userId]: true }));
    try {
      const token = localStorage.getItem('gg_token');
      const r = await fetch(`/api/weapons/search?q=${encodeURIComponent(q)}&targetUserId=${encodeURIComponent(userId)}`, {
        headers: {
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
          'x-user-id': currentUser?.id || ''
        }
      });
      const data = await r.json();
      setSearchResults(prev => ({ ...prev, [userId]: data.weapons || [] }));
    } catch {
      setSearchResults(prev => ({ ...prev, [userId]: [] }));
    } finally {
      setSearchingWeapon(prev => ({ ...prev, [userId]: false }));
    }
  };

  const handleRegisterBulk = async () => {
    if (mode === 'individual' && (!champId || !stageId || !modalityId || !currentUser)) return;
    if (mode === 'multi' && (!multiId || !modalityId || !currentUser)) return;

    const selectedList = Object.entries(selectedAthletes)
      .filter(([_, data]) => (data as any).checked)
      .map(([userId, data]) => {
        const member = members.find(m => m.id === userId);
        return {
          userId,
          weaponId: (data as any).weaponId,
          weaponSource: (data as any).weaponSource,
          crNumber: member?.crNumber || 'N/A'
        };
      });

    if (selectedList.length === 0) {
      setError('Selecione pelo menos um atleta.');
      return;
    }

    const missingWeapon = selectedList.some(item => !item.weaponId || !item.weaponSource);
    if (missingWeapon) {
      setError('Para cada atleta marcado, selecione a arma e se é "Arma própria" ou "Arma do clube".');
      return;
    }

    setSaving(true);
    setError('');
    setSuccess(null);

    try {
      const url = mode === 'individual'
        ? `/api/championships/${champId}/register-bulk`
        : `/api/multi-championships/${multiId}/register-bulk`;
      const body = mode === 'individual'
        ? { stageId, modalityId, athletes: selectedList }
        : { modalityId, athletes: selectedList };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser!.id
        },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro na inscrição em lote');

      setSuccess(data.results || []);
      const pix = data.pixCopiaECola && data.txId ? { pixCopiaECola: data.pixCopiaECola, txId: data.txId } : null;
      setPixPayment(pix);
      setShowPixModal(Boolean(pix));
      setClubInvoiceCount(data.clubInvoiceCount || 0);
      setSelectedAthletes({});
      setSearchQueries({});
      setSearchResults({});
      if (onRefreshData) await onRefreshData(); // atualiza as inscrições (e a etiqueta Re-inscrição)
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Compartilhado entre a célula inline (desktop) e o popup de arma (mobile)
  const renderWeaponFields = (member: User, state: { weaponId: string; weaponSource: 'propria' | 'clube' | ''; checked: boolean }, athleteWeapons: Weapon[], searchInput: string, results: Weapon[], searching: boolean) => {
    const isOpen = openWeaponFieldId === member.id;
    const filteredOwn = filterSelectableWeapons(athleteWeapons, member, searchInput).linked;
    const extraResults = results.filter(
      w => !filteredOwn.some(fw => fw.id === w.id) &&
           (isWeaponLinkedToAthlete(w, member) || matchesExactWeaponIdentifier(w, searchInput))
    );

    const selectWeapon = (w: Weapon, label: string) => {
      handleSelectWeapon(member.id, w.id);
      setSearchQueries(prev => ({ ...prev, [member.id]: label }));
      setSearchResults(prev => ({ ...prev, [member.id]: [] }));
      setOpenWeaponFieldId(null);
    };

    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSelectWeaponSource(member.id, 'propria')}
            className={`flex-1 py-1 px-1.5 rounded-lg border text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
              state.weaponSource === 'propria'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>🎯</span>
            <span>Própria</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectWeaponSource(member.id, 'clube')}
            className={`flex-1 py-1 px-1.5 rounded-lg border text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
              state.weaponSource === 'clube'
                ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>🏛️</span>
            <span>Clube</span>
          </button>
        </div>
        <div className="relative">
          <input
            type="text"
            placeholder="Suas armas ou Nº Série / SIGMA completo..."
          value={searchInput}
          onFocus={() => setOpenWeaponFieldId(member.id)}
          onChange={e => handleSearchWeapon(member.id, e.target.value)}
          onBlur={() => setTimeout(() => setOpenWeaponFieldId(prev => prev === member.id ? null : prev), 150)}
          className="w-full bg-white border border-slate-200 p-2 rounded-xl text-xs text-slate-700 font-semibold outline-none focus:border-blue-400"
        />
        {searching && <span className="absolute right-3 top-2.5 text-[9px] text-slate-400 font-semibold">Buscando...</span>}

        {isOpen && (
          <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
            {filteredOwn.length === 0 && extraResults.length === 0 && (
              <div className="p-3 text-center space-y-2">
                <div className="text-[11px] text-slate-500 font-medium">
                  {searching
                    ? 'Buscando...'
                    : (searchInput
                        ? `Nenhuma arma vinculada encontrada para "${searchInput}". Para arma não vinculada, digite o Nº de Série completo ou Nº SIGMA completo.`
                        : 'Nenhuma arma vinculada ao atleta. Para outra arma, digite o Nº de Série completo ou Nº SIGMA completo.')}
                </div>
                <button
                  type="button"
                  onMouseDown={e => {
                    e.preventDefault();
                    setAddWeaponMember(member);
                    setAddWeaponInitialSearch(searchInput);
                    setShowAddWeaponModal(true);
                  }}
                  className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold py-1.5 px-3 rounded-lg transition flex items-center justify-center gap-1 mx-auto cursor-pointer shadow-xs"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Cadastrar nova arma
                </button>
              </div>
            )}
            {filteredOwn.map(w => {
              const serial = resolveWeaponSerial(w);
              const sigma = (w.sigmaNumber || '').trim() || 'N/A';
              const modelText = `${w.manufacturer || ''} ${w.model || ''} ${w.caliber ? `(${w.caliber})` : ''}`.trim();
              const label = formatWeaponLabel(w);

              const todayStr = new Date().toISOString().split('T')[0];
              const gtDate = w.gtExpirationDate ? w.gtExpirationDate.split('T')[0] : '';
              const isGtMissing = !gtDate;
              const isGtExpired = !isGtMissing && gtDate < todayStr;
              const hasPendencia = isGtMissing || isGtExpired;
              const pendenciaMsg = isGtMissing
                ? 'Guia de trânsito não cadastrada'
                : `Guia de trânsito vencida (${gtDate.split('-').reverse().join('/')})`;

              return (
                <div
                  key={w.id}
                  className={`w-full text-left px-3 py-2 transition border-b border-slate-100 last:border-0 flex items-center justify-between gap-2 ${
                    hasPendencia ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-blue-50'
                  }`}
                >
                  <button
                    type="button"
                    onMouseDown={e => { e.preventDefault(); selectWeapon(w, label); }}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-bold text-slate-900 font-mono text-[11px] truncate">
                      Série: <span className="text-blue-700 font-black">{serial}</span> • Sigma: <span className="text-slate-800">{sigma}</span>
                    </div>
                    <div className="text-[10px] text-slate-600 font-medium truncate">
                      {modelText} {w.ownerName ? `• Atleta: ${w.ownerName}` : ''}
                    </div>
                    {hasPendencia && (
                      <div className="text-[10px] font-bold text-red-600 flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />
                        <span>{pendenciaMsg}</span>
                      </div>
                    )}
                  </button>

                  {hasPendencia && (
                    <button
                      type="button"
                      title="Editar cadastro da arma e corrigir pendência de Guia de Trânsito"
                      onMouseDown={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingWeaponTarget(w);
                        setShowEditWeaponModal(true);
                      }}
                      className="shrink-0 bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg transition flex items-center gap-1 shadow-xs cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Pendência! - Editar
                    </button>
                  )}
                </div>
              );
            })}
            {extraResults.map(w => {
              const serial = resolveWeaponSerial(w);
              const sigma = (w.sigmaNumber || '').trim() || 'N/A';
              const modelText = `${w.manufacturer || ''} ${w.model || ''} ${w.caliber ? `(${w.caliber})` : ''}`.trim();
              const claimable = isWeaponClaimable(w);
              const clubText = claimable
                ? '• Sem CPF vinculado'
                : (w.clubName ? `• Clube: ${w.clubName}` : (w.ownerName ? `• Atleta: ${w.ownerName}` : ''));
              const label = formatWeaponLabel(w);
              return (
                <div
                  key={w.id}
                  className="w-full px-3 py-2 hover:bg-blue-50 transition border-b border-slate-50 last:border-0 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onMouseDown={e => { e.preventDefault(); selectWeapon(w, label); }}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-bold text-slate-900 font-mono text-[11px] truncate">
                      Série: <span className="text-blue-700 font-black">{serial}</span> • Sigma: <span className="text-slate-800">{sigma}</span>
                    </div>
                    <div className="text-[10px] text-slate-600 font-medium truncate">
                      {modelText}{' '}
                      {clubText && (
                        <span className={claimable ? 'text-amber-600 font-semibold' : ''}>{clubText}</span>
                      )}
                    </div>
                  </button>
                  {claimable && (
                    <button
                      type="button"
                      onMouseDown={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        setClaimWeaponState({
                          weapon: w,
                          member,
                          searchedIdentifier: searchInput.trim(),
                        });
                        setOpenWeaponFieldId(null);
                      }}
                      className="shrink-0 text-[10px] font-black text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 px-2.5 py-1 rounded-full flex items-center gap-1 transition cursor-pointer"
                      title="Requerer posse desta arma para o CPF do atleta"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Requerer Posse
                    </button>
                  )}
                </div>
              );
            })}
            <div className="p-2 bg-slate-50 text-center border-t border-slate-100">
              <button
                type="button"
                onMouseDown={e => {
                  e.preventDefault();
                  setAddWeaponMember(member);
                  setAddWeaponInitialSearch(searchInput);
                  setShowAddWeaponModal(true);
                }}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center justify-center gap-1 mx-auto cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Arma não encontrada? Cadastrar nova arma
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Inscrição em Lote (Clube)</h3>
          <p className="text-xs text-slate-400">Inscrever múltiplos atletas do clube de forma rápida.</p>
        </div>
        <Users className="w-5 h-5 text-blue-600" />
      </div>

      {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}

      <div className="flex gap-2">
        <button
          onClick={() => { setMode('individual'); setMultiId(''); setModalityId(''); setMembers([]); setSuccess(null); setError(''); }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition ${mode === 'individual' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}`}
        >
          Campeonato Individual
        </button>
        <button
          onClick={() => { setMode('multi'); setChampId(''); setStageId(''); setModalityId(''); setMembers([]); setSuccess(null); setError(''); }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition ${mode === 'multi' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}`}
        >
          Multicampeonato (Pacote)
        </button>
      </div>

      {mode === 'individual' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase block">Campeonato</label>
            <select value={champId} onChange={e => { setChampId(e.target.value); setStageId(''); setModalityId(''); }}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
              <option value="">Selecione...</option>
              {activeChampionshipsWithOpenStages.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase block">Etapa</label>
            <select value={stageId} onChange={e => setStageId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold" disabled={!champId}>
              <option value="">Selecione...</option>
              {champStages.map(s => <option key={s.id} value={s.id}>{s.title || `Etapa ${s.stageNum}`}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase block">Modalidade</label>
            <select value={modalityId} onChange={e => { setModalityId(e.target.value); setSelectedAthletes({}); setSearchQueries({}); setSearchResults({}); }}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold" disabled={!stageId}>
              <option value="">Selecione...</option>
              {champAvailableModalities.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase block">Pacote (Multicampeonato)</label>
            <select value={multiId} onChange={e => { setMultiId(e.target.value); setModalityId(''); }}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
              <option value="">Selecione...</option>
              {activeMultiChampionships.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase block">Modalidade</label>
            <select value={modalityId} onChange={e => setModalityId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold" disabled={!multiId}>
              <option value="">Selecione...</option>
              {multiAvailableModalities.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {multiId && multiAvailableModalities.length === 0 && (
              <p className="text-[10px] text-red-600 font-semibold">Nenhuma modalidade em comum entre os campeonatos deste pacote.</p>
            )}
          </div>
          {multiImpossibleSex && (
            <p className="sm:col-span-2 text-[10px] text-red-600 font-semibold">
              As etapas deste pacote têm restrições de sexo incompatíveis entre si — nenhum atleta pode ser inscrito neste pacote em lote.
            </p>
          )}
        </div>
      )}

      {loadingMembers && <p className="text-xs text-slate-400 text-center py-4">Buscando sócios do estande...</p>}

      {!loadingMembers && members.length > 0 && filteredMembers.length === 0 && (
        <div className="text-center py-8 px-4 text-slate-500 text-xs font-semibold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
          Nenhum atleta do sexo <span className="text-slate-800 font-extrabold">{(mode === 'multi' ? multiSexConstraint : currentStage?.sexo) === 'feminino' ? 'Feminino 👩' : 'Masculino 👨'}</span> cadastrado no clube está elegível para esta etapa.
        </div>
      )}

      {mode === 'individual' && selectedChamp && currentUser?.clubId && selectedChamp.clubId && currentUser.clubId !== selectedChamp.clubId && !selectedChamp.percentualClube && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 font-semibold">
          ⚠️ Este campeonato não tem "Percentual Clube" configurado — as inscrições do seu clube serão aprovadas, mas o valor devido ao clube organizador será cobrado integralmente (0% de margem para o seu clube). Avise a diretoria do clube organizador.
        </div>
      )}

      {!loadingMembers && members.length > 0 && filteredMembers.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
            <p className="text-xs font-semibold text-slate-600">Selecione os atletas para inscrição e defina a arma:</p>
            {(mode === 'multi' ? multiSexConstraint : currentStage?.sexo) && (mode === 'multi' ? multiSexConstraint : currentStage?.sexo) !== 'misto' && (
              <span className="self-start text-[10px] bg-blue-50 text-blue-700 border border-blue-150 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                Restrição da Etapa: apenas {(mode === 'multi' ? multiSexConstraint : currentStage?.sexo) === 'feminino' ? 'Feminino 👩' : 'Masculino 👨'}
              </span>
            )}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={athleteFilterQuery}
              onChange={e => setAthleteFilterQuery(e.target.value)}
              placeholder="Buscar atleta por nome, CPF ou CR..."
              className="w-full bg-slate-50 border border-slate-200 outline-none pl-9 pr-3 py-2.5 rounded-xl text-xs text-slate-700 font-semibold focus:border-blue-400"
            />
          </div>
          {displayedMembers.length === 0 ? (
            <div className="text-center py-8 px-4 text-slate-500 text-xs font-semibold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              Nenhum atleta encontrado para "{athleteFilterQuery}".
            </div>
          ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl min-h-[320px]">
            <table className="w-full min-w-[640px] text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 font-mono text-[10px] uppercase">
                  <th className="py-2.5 px-3 w-10 whitespace-nowrap">Sel</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Atleta</th>
                  <th className="py-2.5 px-3 whitespace-nowrap min-w-[280px]">Arma & Origem (Própria ou Clube) *</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {displayedMembers.map(member => {
                  const state = selectedAthletes[member.id] || { weaponId: '', checked: false };
                  const athleteWeapons = clubWeapons.filter(w => isWeaponLinkedToAthlete(w, member));
                  const searchInput = searchQueries[member.id] || '';
                  const results = searchResults[member.id] || [];
                  const searching = searchingWeapon[member.id] || false;

                  return (
                    <tr key={member.id} className={state.checked ? 'bg-blue-50/20' : 'hover:bg-slate-50/50'}>
                      <td className="py-3 px-3">
                        <input type="checkbox" checked={state.checked} onChange={() => handleToggleAthlete(member.id)}
                          className="w-4 h-4 text-blue-600 border-slate-350 rounded-sm cursor-pointer" />
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-bold text-slate-800 block">{member.fullName}</span>
                        <span className="text-[10px] text-slate-400 font-mono block">CPF: {member.cpf || 'N/A'}</span>
                        {reinscricaoUserIds.has(member.id) && (
                          <span className="inline-block mt-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">Re-inscrição</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {state.checked ? (
                          isMobile ? (
                            <button
                              type="button"
                              onClick={() => setWeaponModalMemberId(member.id)}
                              className={`text-[11px] font-bold underline underline-offset-2 cursor-pointer ${state.weaponId ? 'text-emerald-600' : 'text-blue-600'}`}
                            >
                              {state.weaponId && state.weaponSource ? `Arma: ${state.weaponSource === 'clube' ? 'Clube' : 'Própria'} ✓` : 'Selecionar arma & origem *'}
                            </button>
                          ) : (
                            <div className="max-w-xs">
                              {renderWeaponFields(member, state, athleteWeapons, searchInput, results, searching)}
                            </div>
                          )
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Marque para vincular arma</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {displayedMembers.length <= 2 && (
                  <tr className="border-0 pointer-events-none select-none">
                    <td colSpan={3} className="py-20 border-0" />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          )}

          <div className="pt-2 flex justify-end">
            <button
              onClick={handleRegisterBulk}
              disabled={saving}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-350 text-white text-xs px-6 py-3 rounded-xl font-bold transition flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <FileCheck className="w-4 h-4" />
              {saving ? 'Registrando lote...' : 'Inscrever Atletas Selecionados'}
            </button>
          </div>
        </div>
      )}

      {!loadingMembers && members.length === 0 && (mode === 'individual' ? (champId && stageId && modalityId) : (multiId && modalityId)) && (
        <p className="text-xs text-slate-400 text-center py-6 border border-dashed border-slate-200 rounded-xl">
          Nenhum filiado associado a este estande.
        </p>
      )}

      {weaponModalMemberId && (() => {
        const modalMember = members.find(m => m.id === weaponModalMemberId);
        if (!modalMember) return null;
        const modalState = selectedAthletes[modalMember.id] || { weaponId: '', checked: false };
        const modalAthleteWeapons = clubWeapons.filter(w => isWeaponLinkedToAthlete(w, modalMember));
        const modalSearchInput = searchQueries[modalMember.id] || '';
        const modalResults = searchResults[modalMember.id] || [];
        const modalSearching = searchingWeapon[modalMember.id] || false;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-sm shadow-2xl space-y-4">
              <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{modalMember.fullName}</h4>
                  <p className="text-[10px] text-slate-400 font-mono">CPF: {modalMember.cpf || 'N/A'}</p>
                  {reinscricaoUserIds.has(modalMember.id) && (
                    <span className="inline-block mt-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">Re-inscrição</span>
                  )}
                </div>
                <button onClick={() => setWeaponModalMemberId(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">Arma do Atleta</label>
                {renderWeaponFields(modalMember, modalState, modalAthleteWeapons, modalSearchInput, modalResults, modalSearching)}
              </div>
              <button
                type="button"
                onClick={() => setWeaponModalMemberId(null)}
                disabled={!modalState.weaponId || !modalState.weaponSource}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs py-2.5 rounded-xl font-bold transition cursor-pointer"
              >
                Confirmar
              </button>
            </div>
          </div>
        );
      })()}

      {success && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-sm shadow-2xl space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
              <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4 text-emerald-600" /> Resultados do Lote
              </h4>
              <button onClick={() => { setSuccess(null); setPixPayment(null); setShowPixModal(false); }} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-1.5 text-xs overflow-y-auto">
              {success.map((res, i) => {
                const athlete = members.find(m => m.id === res.userId);
                return (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="font-bold text-slate-800 shrink-0">{athlete?.fullName}:</span>
                    <span className={res.status === 'erro' ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                      {res.status === 'erro'
                        ? `Erro - ${res.message}`
                        : `${res.status === 'inscrito' ? 'Incluído no lote' : 'Reinscrição incluída no lote'}${res.message ? ` (${res.message})` : ''}`}
                    </span>
                  </li>
                );
              })}
            </ul>
            {clubInvoiceCount > 0 && (
              <p className="text-[11px] text-purple-700 bg-purple-50 border border-purple-200 rounded-xl p-2.5 shrink-0">
                {clubInvoiceCount} inscrição(ões) de clube(s) filiado(s) foram liberadas na hora — o valor devido ao clube organizador entra na fatura pendente (Gerenciamento Clube &gt; Financeiro).
              </p>
            )}
            {success.filter(r => r.status !== 'erro').length > 0 && !pixPayment && (
              <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-2.5 shrink-0">
                Inscrição em lote não gera cobrança PIX: os atletas já estão liberados para participar e o pagamento fica pendente.
              </p>
            )}
            {pixPayment ? (
              <>
                <p className="text-[11px] text-slate-500 shrink-0">
                  As demais inscrições acima ficam pendentes até o pagamento único do lote ser confirmado via PIX.
                </p>
                <button
                  type="button"
                  onClick={() => setShowPixModal(true)}
                  className="w-full bg-[#00293d] hover:bg-[#001f2e] text-white text-xs py-2.5 rounded-xl font-bold transition cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
                >
                  <QrCode className="w-4 h-4" /> Ver QR Code PIX
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white text-xs py-2.5 rounded-xl font-bold transition cursor-pointer shrink-0"
              >
                Fechar
              </button>
            )}
          </div>
        </div>
      )}

      {pixPayment && showPixModal && (
        <PixPaymentModal
          pixCopiaECola={pixPayment.pixCopiaECola}
          pollEndpoint={`/api/registrations/by-tx/${pixPayment.txId}`}
          authHeaders={currentUser ? { 'x-user-id': currentUser.id } : undefined}
          title="PIX - Inscrição em lote"
          onApproved={() => {}}
          onClose={() => setShowPixModal(false)}
        />
      )}

      <QuickAddWeaponModal
        isOpen={showAddWeaponModal}
        onClose={() => {
          setShowAddWeaponModal(false);
          setAddWeaponMember(null);
          setAddWeaponInitialSearch('');
        }}
        member={addWeaponMember}
        initialSearch={addWeaponInitialSearch}
        currentUser={currentUser}
        weaponLookupOptions={weaponLookupOptions}
        onWeaponCreated={(w, label) => {
          if (!addWeaponMember) return;
          const targetId = addWeaponMember.id;
          setClubWeapons(prev => [...prev, w]);
          handleSelectWeapon(targetId, w.id);
          setSearchQueries(prev => ({ ...prev, [targetId]: label }));
          setSearchResults(prev => ({ ...prev, [targetId]: [] }));
          setSelectedAthletes(prev => ({ ...prev, [targetId]: { weaponId: w.id, checked: true } }));
          setOpenWeaponFieldId(null);
          if (onRefreshData) onRefreshData();
        }}
      />
      <QuickEditWeaponModal
        isOpen={showEditWeaponModal}
        onClose={() => {
          setShowEditWeaponModal(false);
          setEditingWeaponTarget(null);
        }}
        weapon={editingWeaponTarget}
        currentUser={currentUser}
        weaponLookupOptions={weaponLookupOptions}
        onWeaponUpdated={(updatedWeapon, formatted) => {
          setClubWeapons(prev => prev.map(w => w.id === updatedWeapon.id ? { ...w, ...updatedWeapon } : w));
          if (onRefreshData) onRefreshData();
        }}
      />
      <ClaimWeaponModal
        isOpen={Boolean(claimWeaponState)}
        weapon={claimWeaponState?.weapon || null}
        athlete={claimWeaponState?.member ? { id: claimWeaponState.member.id, fullName: claimWeaponState.member.fullName, cpf: claimWeaponState.member.cpf } : null}
        actingUserId={currentUser?.id}
        searchedIdentifier={claimWeaponState?.searchedIdentifier || ''}
        onClose={() => setClaimWeaponState(null)}
        onClaimed={async (claimedWeapon) => {
          if (!claimWeaponState?.member) return;
          const targetId = claimWeaponState.member.id;
          const label = formatWeaponLabel(claimedWeapon);
          setClubWeapons(prev => prev.some(x => x.id === claimedWeapon.id) ? prev.map(x => x.id === claimedWeapon.id ? claimedWeapon : x) : [...prev, claimedWeapon]);
          setSelectedAthletes(prev => ({
            ...prev,
            [targetId]: { weaponId: claimedWeapon.id, weaponSource: 'propria', checked: true },
          }));
          setSearchQueries(prev => ({ ...prev, [targetId]: label }));
          setSearchResults(prev => ({ ...prev, [targetId]: [] }));
          setOpenWeaponFieldId(null);
          if (onWeaponClaimed) {
            await onWeaponClaimed(claimedWeapon);
          } else if (onRefreshData) {
            await onRefreshData();
          }
        }}
      />
    </div>
  );
}

// =============================================================================
// TreinamentosCompeticoesAdminPanel — Cadastro de treinamento para qualquer atleta
// =============================================================================
interface TreinamentosCompeticoesAdminPanelProps {
  currentUser: User | null;
  users: User[];
  weapons: Weapon[];
  weaponLookupOptions: WeaponLookupOption[];
  clubs?: Club[];
  scopeClubId?: string;
  isClubView?: boolean;
  onAddWeapon: (weapon: any) => Promise<void>;
  onRefreshData?: () => Promise<void>;
  onWeaponClaimed?: (weapon: Weapon) => void | Promise<void>;
}

function TreinamentosCompeticoesAdminPanel({
  currentUser,
  users,
  weapons,
  weaponLookupOptions,
  clubs = [],
  scopeClubId,
  isClubView = false,
  onAddWeapon,
  onRefreshData,
  onWeaponClaimed,
}: TreinamentosCompeticoesAdminPanelProps) {
  const [selectedClubId, setSelectedClubId] = React.useState<string>(() => {
    if (scopeClubId) return scopeClubId;
    if (currentUser?.clubId) return currentUser.clubId;
    return clubs[0]?.id || '';
  });

  const effectiveClubId = scopeClubId || selectedClubId || currentUser?.clubId || clubs[0]?.id || '';
  const currentClub = React.useMemo(() => {
    return clubs.find(c => c.id === effectiveClubId) || null;
  }, [clubs, effectiveClubId]);

  // Athletes eligible for selection (strictly restricted to the club when in club view)
  const clubAthletes = React.useMemo(() => {
    if (!isClubView) return users;
    return users.filter(u => {
      if (effectiveClubId === 'club_aranas') {
        return u.clubId === effectiveClubId || !u.clubId;
      }
      return u.clubId === effectiveClubId;
    });
  }, [users, isClubView, effectiveClubId]);

  // Athlete Search State
  const [athleteSearchQuery, setAthleteSearchQuery] = React.useState('');
  const [selectedAthlete, setSelectedAthlete] = React.useState<User | null>(null);
  const [isAthleteDropdownOpen, setIsAthleteDropdownOpen] = React.useState(false);
  const [athleteAmmoBalances, setAthleteAmmoBalances] = React.useState<AmmoAthleteBalance[]>([]);

  // Reset athlete selection when club changes
  React.useEffect(() => {
    setSelectedAthlete(null);
    setAthleteAmmoBalances([]);
    setTrainingSuccess('');
    setTrainingError('');
  }, [effectiveClubId]);

  // Training Form State
  const [trainingForm, setTrainingForm] = React.useState({
    dateTime: getLocalSaoPauloDateTime(),
    departureTime: '',
    weaponSearchQuery: '',
    selectedWeapon: null as Weapon | null,
    weaponName: '',
    weaponCaliber: '',
    weaponOwnerType: 'propria' as 'propria' | 'clube',
    ownAmmoShots: '',
    clubAmmoShots: '',
    clubAmmoType: 'recarga' as 'nova' | 'recarga',
    modality: 'Treino Livre',
    score: '',
    notes: '',
  });

  const [isWeaponDropdownOpen, setIsWeaponDropdownOpen] = React.useState(false);
  const [savingTraining, setSavingTraining] = React.useState(false);
  const [trainingError, setTrainingError] = React.useState('');
  const [trainingSuccess, setTrainingSuccess] = React.useState('');

  // Add Weapon Modal State
  const [showAddWeaponModal, setShowAddWeaponModal] = React.useState(false);
  const [savingNewWeapon, setSavingNewWeapon] = React.useState(false);
  const [newWeaponData, setNewWeaponData] = React.useState({
    manufacturer: '',
    model: '',
    caliber: '',
    serialNumber: '',
    weaponNumber: '',
    sigmaNumber: '',
    weaponClass: '',
    permissionStatus: '',
    registrySystem: '',
    gtExpirationDate: '',
  });

  // Filtro por ano (inicia em 2021 até o ano atual, padrão: ano atual)
  const currentYear = new Date().getFullYear();
  const availableYears = React.useMemo(() => {
    const list: string[] = [];
    for (let y = currentYear; y >= 2021; y--) {
      list.push(String(y));
    }
    list.push('all');
    return list;
  }, [currentYear]);

  const [selectedYear, setSelectedYear] = React.useState<string>(() => String(new Date().getFullYear()));

  // Trainings List State
  const [trainingsList, setTrainingsList] = React.useState<TrainingSession[]>([]);
  const [loadingTrainings, setLoadingTrainings] = React.useState(false);
  const [tableSearchQuery, setTableSearchQuery] = React.useState('');
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [hidingId, setHidingId] = React.useState<string | null>(null);

  // Fetch all trainings (carregando por padrão somente o ano atual)
  const loadAllTrainings = React.useCallback(async (yearOverride?: string) => {
    if (!currentUser) return;
    setLoadingTrainings(true);
    const yr = yearOverride !== undefined ? yearOverride : selectedYear;
    try {
      let url = isClubView && effectiveClubId
        ? `/api/trainings?all=true&clubId=${encodeURIComponent(effectiveClubId)}`
        : `/api/trainings?all=true`;
      if (yr && yr !== 'all') {
        url += `&year=${encodeURIComponent(yr)}`;
      }
      const res = await fetch(url, {
        headers: { 'x-user-id': currentUser.id }
      });
      if (res.ok) {
        const data = await res.json();
        setTrainingsList(data.trainings || []);
      }
    } catch (err) {
      console.error('Error fetching trainings list:', err);
    } finally {
      setLoadingTrainings(false);
    }
  }, [currentUser, isClubView, effectiveClubId, selectedYear]);

  React.useEffect(() => {
    loadAllTrainings();
  }, [loadAllTrainings]);

  // Fetch athlete ammo balances when selectedAthlete changes
  React.useEffect(() => {
    if (!selectedAthlete || !currentUser) {
      setAthleteAmmoBalances([]);
      return;
    }
    fetch(`/api/ammo/athlete-balances/${selectedAthlete.id}`, {
      headers: { 'x-user-id': currentUser.id }
    })
      .then(r => r.ok ? r.json() : { balances: [] })
      .then(data => setAthleteAmmoBalances(data.balances || []))
      .catch(() => setAthleteAmmoBalances([]));
  }, [selectedAthlete, currentUser]);

  // Filtered Athletes
  const searchFilteredAthletes = React.useMemo(() => {
    const q = normalizeSearchText(athleteSearchQuery.trim());
    if (q.length < 2) return [];
    return clubAthletes.filter(u =>
      normalizeSearchText(u.fullName).includes(q) ||
      (u.cpf || '').includes(q) ||
      normalizeSearchText(u.crNumber).includes(q) ||
      normalizeSearchText(u.username).includes(q)
    );
  }, [clubAthletes, athleteSearchQuery]);

  const [exactWeaponSearchResults, setExactWeaponSearchResults] = React.useState<Weapon[]>([]);
  const [searchingExactWeapon, setSearchingExactWeapon] = React.useState(false);
  const [claimTrainingWeaponState, setClaimTrainingWeaponState] = React.useState<{ weapon: Weapon; searchedIdentifier: string } | null>(null);

  // Busca remota apenas para localizar arma não vinculada ao atleta por Nº de Série ou SIGMA exato completo
  React.useEffect(() => {
    const q = trainingForm.weaponSearchQuery.trim();
    if (!selectedAthlete || q.length < 2 || !currentUser) {
      setExactWeaponSearchResults([]);
      setSearchingExactWeapon(false);
      return;
    }
    let cancelled = false;
    setSearchingExactWeapon(true);
    const timer = setTimeout(async () => {
      try {
        const token = localStorage.getItem('gg_token');
        const r = await fetch(
          `/api/weapons/search?q=${encodeURIComponent(q)}&targetUserId=${encodeURIComponent(selectedAthlete.id)}`,
          {
            headers: {
              ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
              'x-user-id': currentUser.id,
            },
          }
        );
        if (!cancelled && r.ok) {
          const data = await r.json();
          setExactWeaponSearchResults(data.weapons || []);
        }
      } catch {
        if (!cancelled) setExactWeaponSearchResults([]);
      } finally {
        if (!cancelled) setSearchingExactWeapon(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trainingForm.weaponSearchQuery, selectedAthlete?.id, currentUser?.id]);

  // Exibe normalmente armas vinculadas ao atleta; armas não vinculadas exigem Nº de Série ou SIGMA exato completo
  const searchFilteredWeapons = React.useMemo(() => {
    if (!selectedAthlete) return [];
    const mergedMap = new Map<string, Weapon>();
    for (const w of weapons || []) {
      if (w?.id) mergedMap.set(w.id, w);
    }
    for (const w of exactWeaponSearchResults || []) {
      if (w?.id) mergedMap.set(w.id, w);
    }
    return filterSelectableWeapons(Array.from(mergedMap.values()), selectedAthlete, trainingForm.weaponSearchQuery).all;
  }, [weapons, exactWeaponSearchResults, selectedAthlete, trainingForm.weaponSearchQuery]);

  const weaponLookup = (kind: string) => weaponLookupOptions.filter(o => o.kind === kind);

  // Handle Add Weapon for selected athlete
  const handleCreateWeaponSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAthlete) return;
    if (!newWeaponData.manufacturer || !newWeaponData.model || !newWeaponData.caliber) {
      alert('Fabricante, Modelo e Calibre são obrigatórios.');
      return;
    }
    if (!newWeaponData.gtExpirationDate) {
      alert('Preencha o campo obrigatório: Vencimento Guia de Trânsito.');
      return;
    }
    setSavingNewWeapon(true);
    try {
      await onAddWeapon({
        ownerId: selectedAthlete.id,
        cpf: selectedAthlete.cpf,
        clubId: selectedAthlete.clubId || effectiveClubId,
        gtExpirationDate: newWeaponData.gtExpirationDate,
        ownerType: 'atleta',
        manufacturer: newWeaponData.manufacturer,
        model: newWeaponData.model,
        caliber: newWeaponData.caliber,
        weaponNumber: newWeaponData.weaponNumber || newWeaponData.serialNumber,
        sigmaNumber: newWeaponData.sigmaNumber,
        weaponClass: newWeaponData.weaponClass,
        permissionStatus: newWeaponData.permissionStatus,
        registrySystem: newWeaponData.registrySystem,
      });

      const createdName = `${newWeaponData.manufacturer} ${newWeaponData.model}`.trim();
      setTrainingForm(prev => ({
        ...prev,
        weaponName: createdName,
        weaponCaliber: newWeaponData.caliber,
        weaponOwnerType: 'propria',
        weaponSearchQuery: `${createdName} (${newWeaponData.caliber})`,
      }));
      setShowAddWeaponModal(false);
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      alert(err.message || 'Erro ao cadastrar arma.');
    } finally {
      setSavingNewWeapon(false);
    }
  };

  // Handle Training Submit
  const handleTrainingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrainingError('');
    setTrainingSuccess('');

    if (!selectedAthlete) {
      setTrainingError('Selecione um atleta para registrar o treinamento.');
      return;
    }
    if (!trainingForm.dateTime || !trainingForm.weaponName) {
      setTrainingError('Data/Hora e Arma são obrigatórias.');
      return;
    }

    const own = Math.max(0, Number(trainingForm.ownAmmoShots) || 0);
    const club = Math.max(0, Number(trainingForm.clubAmmoShots) || 0);

    setSavingTraining(true);
    try {
      const res = await fetch('/api/trainings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || ''
        },
        body: JSON.stringify({
          targetUserId: selectedAthlete.id,
          clubId: effectiveClubId,
          dateTime: trainingForm.dateTime,
          departureTime: trainingForm.departureTime || null,
          weaponId: trainingForm.selectedWeapon?.id || null,
          weaponName: trainingForm.weaponName,
          weaponCaliber: trainingForm.weaponCaliber || trainingForm.selectedWeapon?.caliber || null,
          weaponOwnerType: trainingForm.weaponOwnerType,
          ownAmmoShots: own,
          clubAmmoShots: club,
          clubAmmoType: trainingForm.clubAmmoType,
          modality: trainingForm.modality || 'Treino Livre',
          score: Number(trainingForm.score) || 0,
          notes: trainingForm.notes || null,
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar treinamento.');

      setTrainingSuccess(`Treinamento registrado com sucesso para o atleta ${selectedAthlete.fullName}!`);
      setTrainingForm(prev => ({
        ...prev,
        ownAmmoShots: '',
        clubAmmoShots: '',
        clubAmmoType: 'recarga',
        score: '',
        notes: '',
      }));

      await loadAllTrainings();

      if (currentUser) {
        const balRes = await fetch(`/api/ammo/athlete-balances/${selectedAthlete.id}`, {
          headers: { 'x-user-id': currentUser.id }
        });
        if (balRes.ok) {
          const balData = await balRes.json();
          setAthleteAmmoBalances(balData.balances || []);
        }
      }

      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setTrainingError(err.message);
    } finally {
      setSavingTraining(false);
    }
  };

  // Handle Delete Training
  const handleDeleteTraining = async (id: string) => {
    if (!window.confirm('Deseja realmente excluir este registro de treinamento?')) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/trainings/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erro ao excluir treinamento.');
      }
      setTrainingsList(prev => prev.filter(t => t.id !== id));
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  // Oculta/reexibe um treino: oculto não conta na habitualidade nem aparece
  // nos relatórios do atleta, mas continua listado aqui para o gestor.
  const handleToggleHideTraining = async (id: string, hide: boolean) => {
    setHidingId(id);
    try {
      const res = await fetch(`/api/trainings/${id}/hidden`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({ hidden: hide })
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erro ao ocultar treinamento.');
      }
      setTrainingsList(prev => prev.map(t => (t.id === id ? { ...t, hidden: hide } : t)));
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setHidingId(null);
    }
  };

  // Filtered trainings for history
  const filteredTrainingsList = React.useMemo(() => {
    let list = trainingsList;
    if (selectedYear && selectedYear !== 'all') {
      list = list.filter(t => {
        const dt = t.dateTime || '';
        return dt.startsWith(selectedYear) || dt.includes(`/${selectedYear}`) || dt.includes(`-${selectedYear}`);
      });
    }
    const q = normalizeSearchText(tableSearchQuery.trim());
    if (!q) return list;
    return list.filter(t =>
      normalizeSearchText(t.athleteName).includes(q) ||
      normalizeSearchText(t.athleteCr).includes(q) ||
      normalizeSearchText(t.weaponName).includes(q) ||
      normalizeSearchText(t.modality).includes(q) ||
      normalizeSearchText(t.notes).includes(q)
    );
  }, [trainingsList, tableSearchQuery, selectedYear]);

  return (
    <div className="space-y-6 text-slate-800">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display font-bold text-slate-900 text-base flex items-center gap-2">
              <Crosshair className="w-5 h-5 text-blue-600" />
              {isClubView ? 'Registrar Treinamentos dos Atletas' : 'Lançamento de Treinamentos / Habitualidade (ADM)'}
            </h3>
            <p className="text-xs text-slate-400">
              {isClubView
                ? 'Registre treinamentos e habitualidades com qualquer data para os atletas filiados ao clube com abate automático do saldo de munições.'
                : 'Cadastre treinos de habitualidade para qualquer atleta federado da plataforma com abate automático do saldo de munições do clube.'}
            </p>
          </div>
          {isClubView && currentUser?.role === 'master_admin' && (clubs || []).length > 1 ? (
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-600">Clube:</label>
              <select
                value={selectedClubId}
                onChange={e => {
                  setSelectedClubId(e.target.value);
                  setSelectedAthlete(null);
                }}
                className="bg-slate-50 border border-slate-200 text-xs font-bold rounded-xl px-3 py-2 outline-none focus:border-blue-500 cursor-pointer"
              >
                {(clubs || []).map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          ) : (
            <Activity className="w-5 h-5 text-blue-600 animate-pulse" />
          )}
        </div>

        {/* Club Details Header (matches ClubReportsViewer style) */}
        {isClubView && currentClub && (
          <div className="bg-gradient-to-r from-blue-50/70 to-indigo-50/40 p-4 rounded-xl border border-blue-200/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-blue-950 text-sm">{currentClub.name}</span>
                {currentClub.fantasyName && (
                  <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded">
                    Fantasia: {currentClub.fantasyName}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                CR: {currentClub.crNumber || 'N/A'} • CNPJ: {currentClub.cnpj || 'N/A'} • Sede: {[currentClub.address, currentClub.city, currentClub.state].filter(Boolean).join(', ') || 'Não informada'}
              </p>
            </div>
            <div className="bg-white/90 border border-blue-200 px-3.5 py-1.5 rounded-xl shadow-2xs text-center shrink-0">
              <span className="text-base font-black text-blue-900 block leading-tight">{clubAthletes.length}</span>
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">Atleta(s) Vinculado(s)</span>
            </div>
          </div>
        )}

        {/* 1. SELEÇÃO / PESQUISA DE ATLETA */}
        <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
          <div className="flex justify-between items-center">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              1. Pesquisa de Atleta <span className="text-red-500">*</span> {isClubView ? '(Apenas atletas vinculados ao clube)' : '(Busque por Nome, CPF ou CR)'}
            </label>
            {isClubView && (
              <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                {clubAthletes.length} atleta(s) filiado(s)
              </span>
            )}
          </div>

          {!selectedAthlete ? (
            <div className="relative">
              <div className="relative">
                <input
                  type="text"
                  value={athleteSearchQuery}
                  onFocus={() => setIsAthleteDropdownOpen(true)}
                  onChange={(e) => {
                    setAthleteSearchQuery(e.target.value);
                    setIsAthleteDropdownOpen(true);
                  }}
                  placeholder={isClubView ? "Digite o nome, CPF ou CR do atleta vinculado..." : "Digite o nome, CPF ou CR do atirador..."}
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-4 py-2.5 outline-none focus:ring-2 focus:ring-blue-500 text-xs font-semibold text-slate-800 shadow-xs"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              </div>

              {athleteSearchQuery.length > 0 && athleteSearchQuery.length < 2 && (
                <p className="text-[10.5px] text-amber-600 mt-1 font-medium">
                  Digite mais {2 - athleteSearchQuery.length} caractere(s) para pesquisar atletas...
                </p>
              )}

              {isAthleteDropdownOpen && athleteSearchQuery.length >= 2 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-30 max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {searchFilteredAthletes.length === 0 ? (
                    <div className="p-3 text-center text-slate-500 text-xs">
                      Nenhum atleta {isClubView ? 'vinculado ao clube' : ''} encontrado para "{athleteSearchQuery}".
                    </div>
                  ) : (
                    searchFilteredAthletes.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setSelectedAthlete(u);
                          setIsAthleteDropdownOpen(false);
                          setAthleteSearchQuery('');
                          setTrainingError('');
                          setTrainingSuccess('');
                        }}
                        className="w-full text-left p-3 hover:bg-blue-50/70 transition flex items-center justify-between cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={u.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80'}
                            alt={u.fullName}
                            className="w-8 h-8 rounded-full object-cover border border-slate-200"
                          />
                          <div>
                            <div className="font-bold text-slate-900 text-xs">{u.fullName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              CPF: {u.cpf || 'N/A'} | CR: {u.crNumber || 'N/A'}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                          {isClubView ? 'Selecionar Atleta' : 'Selecionar'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Selected Athlete Card */
            <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="flex items-center gap-3">
                <img
                  src={selectedAthlete.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80'}
                  alt={selectedAthlete.fullName}
                  className="w-12 h-12 rounded-full object-cover border-2 border-blue-500 shadow-xs"
                />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-sm">{selectedAthlete.fullName}</span>
                    <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase">
                      Atleta Selecionado
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    CPF: {selectedAthlete.cpf || 'N/A'} • CR: {selectedAthlete.crNumber || 'Não informado'}
                  </div>
                  {/* Ammo balances of selected athlete */}
                  {athleteAmmoBalances.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="text-[10px] text-slate-400 font-semibold self-center">Saldos de Munição:</span>
                      {athleteAmmoBalances.map(b => (
                        <span key={b.id} className="bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded text-[10px] font-mono font-bold">
                          {b.caliber}: {b.balance} un
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic block pt-0.5">Sem saldo de munições do clube alocado</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelectedAthlete(null);
                  setAthleteAmmoBalances([]);
                  setExactWeaponSearchResults([]);
                  setTrainingForm(prev => ({
                    ...prev,
                    weaponSearchQuery: '',
                    selectedWeapon: null,
                    weaponName: '',
                    weaponCaliber: '',
                  }));
                  setTrainingSuccess('');
                  setTrainingError('');
                }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer shrink-0"
              >
                Trocar Atleta
              </button>
            </div>
          )}
        </div>

        {/* 2. FORMULÁRIO DE TREINAMENTO (Exibido quando atleta é selecionado) */}
        {selectedAthlete && (
          <form onSubmit={handleTrainingSubmit} className="space-y-4 bg-slate-50/50 p-5 rounded-2xl border border-slate-200 text-xs text-slate-700 shadow-inner">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <span className="font-bold text-slate-800 text-xs uppercase flex items-center gap-2">
                <Target className="w-4 h-4 text-blue-600" />
                2. Formulário de Treinamento para {selectedAthlete.fullName}
              </span>
            </div>

            {trainingError && (
              <div className="bg-red-50 text-red-700 p-3 rounded-xl border border-red-200 text-xs font-semibold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 text-red-500" />
                <span>{trainingError}</span>
              </div>
            )}

            {trainingSuccess && (
              <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl border border-emerald-200 text-xs font-semibold flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{trainingSuccess}</span>
              </div>
            )}

            {/* Data e Hora de Chegada e Hora de Saída */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[11px] text-slate-600 font-bold uppercase">
                    Data e Hora de Chegada <span className="text-red-500">*</span>
                  </label>
                  <span className="text-[10px] text-blue-600 font-medium">
                    Qualquer data
                  </span>
                </div>
                <input
                  type="datetime-local"
                  required
                  value={trainingForm.dateTime}
                  onChange={e => setTrainingForm({ ...trainingForm, dateTime: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium shadow-xs"
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[11px] text-slate-600 font-bold uppercase">
                    Hora de Saída <span className="text-slate-400 font-normal">(Término no estande)</span>
                  </label>
                </div>
                <input
                  type="time"
                  value={trainingForm.departureTime}
                  onChange={e => setTrainingForm({ ...trainingForm, departureTime: e.target.value })}
                  placeholder="HH:mm"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium shadow-xs"
                />
              </div>
            </div>

            {/* Seleção da Arma com Pesquisa em Tempo Real */}
            <div className="relative">
              <div className="flex justify-between items-center mb-1">
                <label className="block text-[11px] text-slate-600 font-bold uppercase">
                  Arma Utilizada <span className="text-red-500">*</span> (Armas do atleta ou Nº de Série / SIGMA completo)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewWeaponData({
                      manufacturer: '',
                      model: '',
                      caliber: '',
                      serialNumber: '',
                      weaponNumber: '',
                      sigmaNumber: '',
                      weaponClass: '',
                      permissionStatus: '',
                      registrySystem: '',
                      gtExpirationDate: '',
                    });
                    setShowAddWeaponModal(true);
                  }}
                  className="text-blue-600 hover:text-blue-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Cadastrar Nova Arma para o Atleta
                </button>
              </div>
              <div className="relative">
                <input
                  type="text"
                  value={trainingForm.weaponSearchQuery}
                  onFocus={() => setIsWeaponDropdownOpen(true)}
                  onBlur={() => setTimeout(() => setIsWeaponDropdownOpen(false), 180)}
                  onChange={e => {
                    const val = e.target.value;
                    setTrainingForm({
                      ...trainingForm,
                      weaponSearchQuery: val,
                      selectedWeapon: null,
                      weaponName: val,
                    });
                    setIsWeaponDropdownOpen(true);
                  }}
                  placeholder="Armas do atleta ou digite o Nº de Série / SIGMA completo..."
                  className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-4 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium shadow-xs"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                {searchingExactWeapon && <span className="absolute right-3 top-2.5 text-[10px] text-blue-600 font-bold">Buscando...</span>}
              </div>

              {/* Weapon Autocomplete Dropdown */}
              {isWeaponDropdownOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-30 max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {searchFilteredWeapons.length === 0 ? (
                    <div className="p-3 text-center text-slate-500 text-xs">
                      {searchingExactWeapon
                        ? 'Buscando...'
                        : trainingForm.weaponSearchQuery.trim()
                          ? `Nenhuma arma vinculada encontrada para "${trainingForm.weaponSearchQuery}". Para arma não vinculada, digite o Nº de Série completo ou Nº SIGMA completo.`
                          : 'Este atleta não possui armas vinculadas. Para usar outra arma, digite o Nº de Série completo ou Nº SIGMA completo.'}
                    </div>
                  ) : (
                    searchFilteredWeapons.map(w => {
                      const isAthleteOwn = isWeaponLinkedToAthlete(w, selectedAthlete);
                      const claimable = isWeaponClaimable(w);
                      return (
                        <div
                          key={w.id}
                          className="w-full p-2.5 hover:bg-blue-50/70 transition flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onMouseDown={e => {
                              e.preventDefault();
                              setTrainingForm(prev => ({
                                ...prev,
                                selectedWeapon: w,
                                weaponName: `${w.manufacturer || ''} ${w.model || ''}`.trim() || w.weaponNumber || 'Arma Cadastrada',
                                weaponCaliber: w.caliber || prev.weaponCaliber,
                                weaponOwnerType: isAthleteOwn ? 'propria' : 'clube',
                                weaponSearchQuery: formatWeaponLabel(w),
                              }));
                              setIsWeaponDropdownOpen(false);
                            }}
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            <div className="font-mono text-xs font-bold text-slate-900 truncate">
                              Série: {resolveWeaponSerial(w)} • Sigma: {w.sigmaNumber || '—'}
                            </div>
                            <div className="text-[11px] text-slate-600 font-medium mt-0.5 truncate">
                              {w.manufacturer} {w.model} <span className="text-blue-600 font-mono text-[10px]">({w.caliber || 'Sem calibre'})</span>
                              {claimable && <span className="text-amber-600 font-semibold"> • Sem CPF vinculado</span>}
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {claimable && selectedAthlete && (
                              <button
                                type="button"
                                onMouseDown={e => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setClaimTrainingWeaponState({
                                    weapon: w,
                                    searchedIdentifier: trainingForm.weaponSearchQuery.trim(),
                                  });
                                  setIsWeaponDropdownOpen(false);
                                }}
                                className="text-[10px] font-black text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 px-2.5 py-1 rounded-full flex items-center gap-1 transition cursor-pointer"
                                title="Requerer posse desta arma para o CPF do atleta"
                              >
                                <ShieldCheck className="w-3 h-3" />
                                Requerer Posse
                              </button>
                            )}
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isAthleteOwn ? 'bg-blue-100 text-blue-800 border border-blue-200' : claimable ? 'bg-slate-100 text-slate-700 border border-slate-200' : 'bg-purple-100 text-purple-800 border border-purple-200'}`}>
                              {isAthleteOwn ? '🎯 Própria' : claimable ? 'Sem Dono' : '🏛️ Clube'}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Posse / Origem da Arma */}
            <div>
              <label className="block text-[11px] text-slate-600 font-bold uppercase mb-1.5">
                Origem / Posse da Arma
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTrainingForm({ ...trainingForm, weaponOwnerType: 'propria' })}
                  className={`py-2.5 px-4 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                    trainingForm.weaponOwnerType === 'propria'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span>🎯</span>
                  <span>Arma Própria</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTrainingForm({ ...trainingForm, weaponOwnerType: 'clube' })}
                  className={`py-2.5 px-4 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                    trainingForm.weaponOwnerType === 'clube'
                      ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span>🏛️</span>
                  <span>Arma do Clube</span>
                </button>
              </div>
            </div>

            {/* Munições e Tiros */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-bold text-slate-800 text-xs uppercase flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-emerald-600" />
                  Contagem de Tiros e Munição Disparada
                </span>
                <span className="text-xs font-bold text-slate-900 bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full border border-emerald-200 font-mono">
                  Total: {(Number(trainingForm.ownAmmoShots) || 0) + (Number(trainingForm.clubAmmoShots) || 0)} tiros
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 font-bold uppercase mb-1">
                    Tiros com Munição Própria
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={trainingForm.ownAmmoShots}
                    onChange={e => setTrainingForm({ ...trainingForm, ownAmmoShots: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-600 font-bold uppercase mb-1">
                    Tiros com Munição do Clube
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={trainingForm.clubAmmoShots}
                    onChange={e => setTrainingForm({ ...trainingForm, clubAmmoShots: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-mono font-bold"
                  />
                </div>
              </div>

              {Number(trainingForm.clubAmmoShots) > 0 && (
                <div className="space-y-2 bg-amber-50 p-3 rounded-xl border border-amber-200">
                  <p className="text-[10.5px] text-amber-700 font-medium">
                    ⚠️ <strong>Atenção:</strong> {trainingForm.clubAmmoShots} tiro(s) com munição do clube serão debitados automaticamente do saldo alocado do atleta.
                  </p>

                  <div className="pt-2 border-t border-amber-200/60 space-y-1">
                    <label className="text-[10px] font-bold text-amber-900 uppercase block">Tipo de Munição do Clube Utilizada</label>
                    <div className="flex gap-4 items-center">
                      <label className="flex items-center gap-1.5 text-xs text-amber-900 font-semibold cursor-pointer">
                        <input
                          type="radio"
                          name="adminTrainingClubAmmoType"
                          value="nova"
                          checked={trainingForm.clubAmmoType === 'nova'}
                          onChange={() => setTrainingForm({ ...trainingForm, clubAmmoType: 'nova' })}
                          className="text-blue-600 focus:ring-blue-500"
                        />
                        Munição Nova (NF)
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-amber-900 font-semibold cursor-pointer">
                        <input
                          type="radio"
                          name="adminTrainingClubAmmoType"
                          value="recarga"
                          checked={trainingForm.clubAmmoType === 'recarga'}
                          onChange={() => setTrainingForm({ ...trainingForm, clubAmmoType: 'recarga' })}
                          className="text-blue-600 focus:ring-blue-500"
                        />
                        Munição Recarga
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modalidade, Pontuação e Observações */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-600 font-bold uppercase mb-1">
                  Modalidade / Atividade
                </label>
                <input
                  type="text"
                  placeholder="Ex: Treino Livre, IPSC Handgun, Precisão 25m"
                  value={trainingForm.modality}
                  onChange={e => setTrainingForm({ ...trainingForm, modality: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 font-bold uppercase mb-1">
                  Pontuação Obtida (Score)
                </label>
                <input
                  type="number"
                  placeholder="Ex: 150"
                  value={trainingForm.score}
                  onChange={e => setTrainingForm({ ...trainingForm, score: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-mono font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-600 font-bold uppercase mb-1">
                Observações / Anotações do Estande
              </label>
              <textarea
                rows={2}
                placeholder="Ex: Treino de precisão com alvos a 25m, condições normais de estande."
                value={trainingForm.notes}
                onChange={e => setTrainingForm({ ...trainingForm, notes: e.target.value })}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium"
              />
            </div>

            {/* Botão Salvar Treinamento */}
            <button
              type="submit"
              disabled={savingTraining}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-3 rounded-xl font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-md text-xs uppercase tracking-wider"
            >
              {savingTraining ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Salvando Treinamento...
                </>
              ) : (
                'Confirmar e Registrar Treinamento no Banco de Dados'
              )}
            </button>
          </form>
        )}
      </div>

      {/* 3. SUB-MODAL: CADASTRO DE NOVA ARMA PARA O ATLETA */}
      {showAddWeaponModal && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white max-w-md w-full rounded-2xl shadow-2xl overflow-hidden text-slate-800 p-6 space-y-4 text-left">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-blue-600" />
                <h4 className="font-bold text-slate-900 text-sm">
                  Cadastrar Arma para {selectedAthlete?.fullName}
                </h4>
              </div>
              <button onClick={() => setShowAddWeaponModal(false)} className="text-slate-400 hover:text-slate-600 transition cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateWeaponSubmit} className="space-y-3 text-xs">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Fabricante *</label>
                <select
                  required
                  value={newWeaponData.manufacturer}
                  onChange={e => setNewWeaponData({ ...newWeaponData, manufacturer: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-semibold"
                >
                  <option value="">Selecione...</option>
                  {weaponLookup('fabricante').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Modelo *</label>
                  <select
                    required
                    value={newWeaponData.model}
                    onChange={e => setNewWeaponData({ ...newWeaponData, model: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-semibold"
                  >
                    <option value="">Selecione...</option>
                    {weaponLookup('modelo').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Calibre *</label>
                  <select
                    required
                    value={newWeaponData.caliber}
                    onChange={e => setNewWeaponData({ ...newWeaponData, caliber: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-semibold"
                  >
                    <option value="">Selecione...</option>
                    {weaponLookup('calibre').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Nº Arma / Série</label>
                  <input
                    type="text"
                    placeholder="Ex: ABC12345"
                    value={newWeaponData.weaponNumber}
                    onChange={e => setNewWeaponData({ ...newWeaponData, weaponNumber: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Nº Sigma</label>
                  <input
                    type="text"
                    placeholder="Ex: 123456"
                    value={newWeaponData.sigmaNumber}
                    onChange={e => setNewWeaponData({ ...newWeaponData, sigmaNumber: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                  Vencimento Guia de Trânsito <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={newWeaponData.gtExpirationDate}
                  onChange={e => setNewWeaponData({ ...newWeaponData, gtExpirationDate: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 text-xs font-semibold"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddWeaponModal(false)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingNewWeapon}
                  className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-xl transition cursor-pointer"
                >
                  {savingNewWeapon ? 'Salvando...' : 'Salvar Arma'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. HISTÓRICO DE TREINAMENTOS REGISTRADOS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
          <div>
            <h4 className="font-display font-bold text-slate-900 text-base flex items-center gap-2">
              <FileText className="w-5 h-5 text-blue-600" />
              Histórico {isClubView ? 'de Treinamentos do Clube' : 'Geral de Treinamentos'} ({filteredTrainingsList.length})
            </h4>
            <p className="text-xs text-slate-400">Visão consolidada de todas as sessões de treinamento registradas no estande. Treinos ocultos não contam na habitualidade nem aparecem nos relatórios do atleta.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs">
              <span className="font-bold text-slate-500 text-[11px] uppercase">Ano:</span>
              <select
                value={selectedYear}
                onChange={e => {
                  const val = e.target.value;
                  setSelectedYear(val);
                  loadAllTrainings(val);
                }}
                className="bg-transparent font-bold text-slate-800 outline-none cursor-pointer text-xs"
              >
                {availableYears.map(y => (
                  <option key={y} value={y}>{y === 'all' ? 'Todos os Anos' : y}</option>
                ))}
              </select>
            </div>

            <div className="relative flex-1 sm:w-64">
              <input
                type="text"
                placeholder="Filtrar por atleta, arma, modalidade..."
                value={tableSearchQuery}
                onChange={e => setTableSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 pl-8 pr-3 py-2 rounded-xl text-xs outline-none focus:border-blue-500 font-medium"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            </div>
          </div>
        </div>

        {loadingTrainings ? (
          <div className="py-12 text-center text-slate-400">
            <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-blue-600" />
            <p className="text-xs">Carregando treinamentos...</p>
          </div>
        ) : filteredTrainingsList.length === 0 ? (
          <div className="py-12 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <Target className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-xs">Nenhum treinamento encontrado com os critérios de busca.</p>
          </div>
        ) : (
          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[300px] border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 shadow-2xs">
                <tr className="text-slate-500 font-mono text-[10px] uppercase">
                  <th className="py-2.5 px-3 whitespace-nowrap bg-slate-50">Atleta</th>
                  <th className="py-2.5 px-3 whitespace-nowrap bg-slate-50">Data / Hora</th>
                  <th className="py-2.5 px-3 whitespace-nowrap bg-slate-50">Arma / Calibre</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Posse</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Tiros Próprios</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Tiros Clube</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Total Tiros</th>
                  <th className="py-2.5 px-3 whitespace-nowrap bg-slate-50">Modalidade / Score</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap sticky right-0 bg-slate-50 z-20 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredTrainingsList.map(t => {
                  const formattedDate = formatDisplayDateTime(t.dateTime);
                  return (
                    <tr key={t.id} className={`hover:bg-slate-50/70 transition ${t.hidden ? 'opacity-60 bg-slate-50/60' : ''}`}>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{t.athleteName || 'Atleta'}</div>
                        <div className="text-[10px] text-slate-400 font-mono">CR: {t.athleteCr || 'N/A'}</div>
                        {t.hidden && (
                          <span className="inline-block mt-1 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase bg-amber-100 text-amber-800">
                            Oculto
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{formattedDate}</div>
                        {t.departureTime && (
                          <div className="text-[10px] text-slate-500 font-sans mt-0.5">
                            Saída: <span className="font-mono font-bold text-slate-700">{t.departureTime}</span>
                            {t.durationMinutes != null && <span className="ml-1 text-blue-600 font-semibold">({t.durationMinutes} min)</span>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-800">{t.weaponName}</div>
                        {t.weaponCaliber && <div className="text-[10px] text-blue-600 font-mono">{t.weaponCaliber}</div>}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          t.weaponOwnerType === 'clube' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'
                        }`}>
                          {t.weaponOwnerType === 'clube' ? 'Clube' : 'Própria'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold">{t.ownAmmoShots}</td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-purple-700">{t.clubAmmoShots}</td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-slate-900 bg-slate-50">{t.totalShots}</td>
                      <td className="py-3 px-3">
                        <div className="font-medium">{t.modality || 'Treino Livre'}</div>
                        <div className="text-[10px] text-emerald-700 font-mono font-bold">{t.score ?? 0} pts</div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap sticky right-0 bg-white/95 backdrop-blur-xs z-10 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">
                        <button
                          onClick={() => handleToggleHideTraining(t.id, !t.hidden)}
                          disabled={hidingId === t.id}
                          className="text-amber-600 hover:text-amber-800 transition p-1.5 rounded hover:bg-amber-50 cursor-pointer disabled:opacity-40"
                          title={t.hidden ? 'Reexibir treinamento (volta a contar na habitualidade)' : 'Ocultar treinamento (não conta na habitualidade nem aparece nos relatórios do atleta)'}
                        >
                          {t.hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => handleDeleteTraining(t.id)}
                          disabled={deletingId === t.id}
                          className="text-red-500 hover:text-red-700 transition p-1.5 rounded hover:bg-red-50 cursor-pointer disabled:opacity-40"
                          title="Excluir treinamento"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ClaimWeaponModal
        isOpen={Boolean(claimTrainingWeaponState)}
        weapon={claimTrainingWeaponState?.weapon || null}
        athlete={selectedAthlete ? { id: selectedAthlete.id, fullName: selectedAthlete.fullName, cpf: selectedAthlete.cpf } : null}
        actingUserId={currentUser?.id}
        searchedIdentifier={claimTrainingWeaponState?.searchedIdentifier || ''}
        onClose={() => setClaimTrainingWeaponState(null)}
        onClaimed={async (claimedWeapon) => {
          setExactWeaponSearchResults(prev => [...prev.filter(x => x.id !== claimedWeapon.id), claimedWeapon]);
          setTrainingForm(prev => ({
            ...prev,
            selectedWeapon: claimedWeapon,
            weaponName: `${claimedWeapon.manufacturer || ''} ${claimedWeapon.model || ''}`.trim() || claimedWeapon.weaponNumber || 'Arma Cadastrada',
            weaponCaliber: claimedWeapon.caliber || prev.weaponCaliber,
            weaponOwnerType: 'propria',
            weaponSearchQuery: formatWeaponLabel(claimedWeapon),
          }));
          setIsWeaponDropdownOpen(false);
          if (onWeaponClaimed) {
            await onWeaponClaimed(claimedWeapon);
          } else if (onRefreshData) {
            await onRefreshData();
          }
        }}
      />
    </div>
  );
}

// =============================================================================
// CadastrarResultadosPanel — Lançamento de resultados com grid de séries × zonas
// =============================================================================
interface CadastrarResultadosPanelProps {
  championships: Championship[];
  stages: Stage[];
  modalities: Modality[];
  weapons?: Weapon[];
  currentUser: User | null;
  onRecordScore: (data: {
    championshipId: string;
    registrationId: string;
    stageNum: number;
    score: number;
    timeSeconds?: number;
  }) => Promise<void>;
  onRefreshData?: () => Promise<void>;
  isPlataformaScope?: boolean;
}

type EnrichedRegistration = {
  id: string; userId: string; modalityId: string; stageId: string; clubId?: string;
  completionStatus: string; disqualified: boolean; penalty?: number;
  athleteName?: string; athleteCr?: string; clubName?: string;
  modalityName?: string; seriesCount?: number; shotsPerSeries?: number;
  evaluationType?: string; weaponId?: string; weaponModel?: string; weaponSerial?: string;
  weaponNumber?: string; weaponSigma?: string; weaponCaliber?: string;
  weaponSource?: 'propria' | 'clube' | string;
  totalPoints?: number; dataExecucao?: string; horaExecucao?: string; horaSaida?: string;
  seriesPontos?: any[]; seriesTempos?: any[];
  ownAmmoShots?: number; clubAmmoShots?: number; clubAmmoType?: 'nova' | 'recarga';
  registeredByUserId?: string; registrationType?: string;
  checkinId?: string; checkinDate?: string;
  checkoutDate?: string; checkoutTime?: string;
};

const ZONES = ['x','p10','p9','p8','p7','p6','p5','p4','p3','p2','p1','p0'] as const;
const ZONE_LABELS: Record<string, string> = { x:'X', p10:'10', p9:'9', p8:'8', p7:'7', p6:'6', p5:'5', p4:'4', p3:'3', p2:'2', p1:'1', p0:'0' };
const ZONE_POINTS: Record<string, number> = { x:10, p10:10, p9:9, p8:8, p7:7, p6:6, p5:5, p4:4, p3:3, p2:2, p1:1, p0:0 };

function calcSeriePts(s: Record<string,number>, xValue: number = 11): number {
  const points: Record<string, number> = { ...ZONE_POINTS, x: xValue };
  return ZONES.reduce((acc, z) => acc + (Number(s[z])||0) * points[z], 0);
}

interface PanelErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface PanelErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class PanelErrorBoundary extends Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
  props: PanelErrorBoundaryProps;
  state: PanelErrorBoundaryState = { hasError: false, error: null };
  setState: any;

  constructor(props: PanelErrorBoundaryProps) {
    super(props);
    this.props = props;
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }
  componentDidCatch(error: any, errorInfo: any) {
    console.error('PanelErrorBoundary caught an error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-3 my-4">
          <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
          <h4 className="font-bold text-red-800 text-sm">{this.props.fallbackTitle || 'Ocorreu um erro ao carregar este painel'}</h4>
          <p className="text-xs text-red-600 max-w-md mx-auto">{this.state.error?.message || 'Erro inesperado de renderização.'}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function CadastrarResultadosPanel({
  championships = [],
  stages = [],
  modalities = [],
  weapons = [],
  currentUser,
  onRecordScore,
  onRefreshData,
  isPlataformaScope = false
}: CadastrarResultadosPanelProps) {
  const [champId, setChampId] = React.useState('');
  const [stageId, setStageId] = React.useState('');
  const [modalityId, setModalityId] = React.useState('');
  const [registrations, setRegistrations] = React.useState<EnrichedRegistration[]>([]);
  const [loadingRegs, setLoadingRegs] = React.useState(false);
  const [selectedReg, setSelectedReg] = React.useState<EnrichedRegistration | null>(null);
  const [dataExec, setDataExec] = React.useState('');
  const [horaExec, setHoraExec] = React.useState('');
  const [horaSaida, setHoraSaida] = React.useState('');
  const [penalidade, setPenalidade] = React.useState('');
  const [ownAmmoShots, setOwnAmmoShots] = React.useState<number | string>('');
  const [clubAmmoShots, setClubAmmoShots] = React.useState<number | string>('');
  const [clubAmmoType, setClubAmmoType] = React.useState<'nova' | 'recarga'>('recarga');
  const [weaponId, setWeaponId] = React.useState<string>('');
  const [weaponSource, setWeaponSource] = React.useState<'propria' | 'clube'>('propria');
  const [seriesData, setSeriesData] = React.useState<Array<Record<string,string>>>([]);
  const [saving, setSaving] = React.useState(false);
  const [success, setSuccess] = React.useState('');
  const [error, setError] = React.useState('');

  const [searchAthlete, setSearchAthlete] = React.useState('');
  const [searchStageCardQuery, setSearchStageCardQuery] = React.useState('');
  const [showAllStages, setShowAllStages] = React.useState(false);

  // Estados e controle de vínculo com os 4 últimos check-ins do atleta
  const [checkinModalReg, setCheckinModalReg] = React.useState<EnrichedRegistration | null>(null);
  const [recentCheckins, setRecentCheckins] = React.useState<any[]>([]);
  const [loadingRecentCheckins, setLoadingRecentCheckins] = React.useState(false);
  const [linkingCheckinId, setLinkingCheckinId] = React.useState<string | null>(null);
  const [checkinModalError, setCheckinModalError] = React.useState('');

  const formatCheckinDateTime = (dateStr?: string) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    const yr = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${mon}/${yr} às ${hh}:${min}`;
  };

  const openLinkCheckinModal = async (reg: EnrichedRegistration) => {
    setCheckinModalReg(reg);
    setCheckinModalError('');
    setLoadingRecentCheckins(true);
    setRecentCheckins([]);
    try {
      const res = await fetch(`/api/members/${reg.userId}/recent-checkins?limit=4&clubId=${reg.clubId || ''}`, {
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar check-ins');
      setRecentCheckins(data.checkins || []);
    } catch (e: any) {
      setCheckinModalError(e.message || 'Erro ao carregar os últimos check-ins.');
    } finally {
      setLoadingRecentCheckins(false);
    }
  };

  const handleLinkCheckin = async (chkId: string | null) => {
    if (!checkinModalReg) return;
    setLinkingCheckinId(chkId || 'unlink');
    setCheckinModalError('');
    try {
      const res = await fetch(`/api/registrations/${checkinModalReg.id}/link-checkin`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || ''
        },
        body: JSON.stringify({ checkinId: chkId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao vincular check-in.');

      const spDate = (chkId && data.checkinDate) ? getLocalSaoPauloDate(data.checkinDate) : '';
      const spTime = (chkId && data.checkinDate) ? getLocalSaoPauloTime(data.checkinDate) : '';
      const exitTime = chkId ? (data.checkoutTime || (data.checkoutDate ? getLocalSaoPauloTime(data.checkoutDate) : '')) : '';

      // Atualiza na lista de registrations local
      setRegistrations(prev => prev.map(r => r.id === checkinModalReg.id ? {
        ...r,
        checkinId: chkId || undefined,
        checkinDate: data.checkinDate || undefined,
        checkoutDate: data.checkoutDate || undefined,
        checkoutTime: data.checkoutTime || undefined,
        dataExecucao: spDate || r.dataExecucao,
        horaExecucao: spTime || r.horaExecucao,
        horaSaida: exitTime || r.horaSaida
      } : r));

      // Se o modal de lançamento de notas está aberto para essa inscrição, atualiza selectedReg
      if (selectedReg && selectedReg.id === checkinModalReg.id) {
        setSelectedReg(prev => prev ? {
          ...prev,
          checkinId: chkId || undefined,
          checkinDate: data.checkinDate || undefined,
          checkoutDate: data.checkoutDate || undefined,
          checkoutTime: data.checkoutTime || undefined,
          dataExecucao: spDate || prev.dataExecucao,
          horaExecucao: spTime || prev.horaExecucao,
          horaSaida: exitTime || prev.horaSaida
        } : null);

        // Se vinculou um check-in, preenche com a data/hora do check-in no fuso de São Paulo
        if (chkId && data.checkinDate) {
          if (spDate) setDataExec(spDate);
          if (spTime) setHoraExec(spTime);
          if (exitTime) setHoraSaida(exitTime);
        }
      }

      setCheckinModalReg(null);
    } catch (e: any) {
      setCheckinModalError(e.message || 'Erro ao atualizar vínculo do check-in.');
    } finally {
      setLinkingCheckinId(null);
    }
  };

  const filteredRegs = React.useMemo(() => {
    if (!Array.isArray(registrations)) return [];
    if (!searchAthlete.trim()) return registrations;
    const q = normalizeSearchText(searchAthlete);
    return registrations.filter(r => {
      if (!r) return false;
      return (
        normalizeSearchText(r.athleteName).includes(q) ||
        normalizeSearchText(r.modalityName).includes(q) ||
        normalizeSearchText(r.weaponModel).includes(q) ||
        normalizeSearchText(r.weaponCaliber).includes(q)
      );
    });
  }, [registrations, searchAthlete]);

  const champStages = (stages || []).filter(s => s && s.championshipId === champId);

  const athleteWeapons = React.useMemo(() => {
    if (!selectedReg) return [];
    const list = (weapons || []).filter(w =>
      w && (
        w.ownerId === selectedReg.userId ||
        (selectedReg.clubId && w.ownerId === selectedReg.clubId)
      )
    );
    if (selectedReg.weaponId && !list.some(w => w.id === selectedReg.weaponId)) {
      const current = (weapons || []).find(w => w && w.id === selectedReg.weaponId);
      if (current) list.unshift(current);
    }
    return list;
  }, [weapons, selectedReg]);

  const selectedWeapon = React.useMemo(() => {
    const currentId = weaponId || selectedReg?.weaponId;
    if (currentId) {
      const found = (weapons || []).find(w => w && w.id === currentId);
      if (found) return found;
    }
    return null;
  }, [weaponId, selectedReg?.weaponId, weapons]);

  React.useEffect(() => {
    if (!champId || !stageId) { setRegistrations([]); return; }
    setLoadingRegs(true);
    let url = `/api/admin/registrations?championshipId=${encodeURIComponent(champId)}&stageId=${encodeURIComponent(stageId)}`;
    if (modalityId) {
      url += `&modalityId=${encodeURIComponent(modalityId)}`;
    }
    if (isPlataformaScope) {
      url += `&allClubs=true`;
    }
    fetch(url, {
      headers: { 'x-user-id': currentUser?.id || '' }
    })
      .then(async r => {
        if (!r.ok) {
          const errData = await r.json().catch(() => ({}));
          console.error('Erro ao buscar inscrições:', errData);
          return { registrations: [] };
        }
        return r.json();
      })
      .then(d => setRegistrations(Array.isArray(d?.registrations) ? d.registrations : []))
      .catch(err => {
        console.error('Falha na requisição de inscrições:', err);
        setRegistrations([]);
      })
      .finally(() => setLoadingRegs(false));
  }, [champId, stageId, modalityId, isPlataformaScope, currentUser?.id]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedReg) {
        setSelectedReg(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedReg]);

  const selectReg = (reg: EnrichedRegistration) => {
    if (!reg) return;
    setSelectedReg(reg);
    setError(''); setSuccess('');
    const n = reg.shotsPerSeries ? (reg.seriesCount || 1) : 1;
    let sPontos = reg.seriesPontos;
    if (typeof sPontos === 'string') {
      try { sPontos = JSON.parse(sPontos); } catch { sPontos = []; }
    }
    if (Array.isArray(sPontos) && sPontos.length > 0) {
      setSeriesData(sPontos.map((s: any) =>
        Object.fromEntries(ZONES.map(z => [z, s && s[z] !== undefined && s[z] !== null ? String(s[z]) : '']))
      ));
    } else {
      setSeriesData(Array.from({length: Math.max(1, n)}, () => Object.fromEntries(ZONES.map(z => [z,'']))));
    }
    const initialDataExec = reg.dataExecucao || (reg.checkinDate ? getLocalSaoPauloDate(reg.checkinDate) : '');
    const initialHoraExec = reg.horaExecucao || (reg.checkinDate ? getLocalSaoPauloTime(reg.checkinDate) : '');
    const initialHoraSaida = reg.horaSaida || (reg.checkoutDate ? getLocalSaoPauloTime(reg.checkoutDate) : (reg.checkoutTime || ''));

    setDataExec(initialDataExec);
    setHoraExec(initialHoraExec);
    setHoraSaida(initialHoraSaida);
    setPenalidade(reg.penalty ? String(reg.penalty) : '');

    setOwnAmmoShots(reg.ownAmmoShots ? String(reg.ownAmmoShots) : '');
    setClubAmmoShots(reg.clubAmmoShots ? String(reg.clubAmmoShots) : '');
    setClubAmmoType(reg.clubAmmoType || 'recarga');
    setWeaponId(reg.weaponId || '');
    setWeaponSource((reg.weaponSource as 'propria' | 'clube') || 'propria');
  };

  const updateCell = (serieIdx: number, zone: string, val: string) => {
    setSeriesData(prev => prev.map((s, i) => i === serieIdx ? {...s, [zone]: val} : s));
  };

  const currentChamp = (championships || []).find(c => c && c.id === champId);
  const currentStage = (stages || []).find(s => s && s.id === stageId);
  const xValue = (currentChamp && typeof currentChamp.valorX === 'number') ? currentChamp.valorX : 11;

  const champAvailableModalities = React.useMemo(() => {
    const list: Modality[] = [];
    const seen = new Set<string>();

    if (currentChamp?.modalities && Array.isArray(currentChamp.modalities)) {
      for (const mId of currentChamp.modalities) {
        const found = (modalities || []).find(m => m && m.id === mId);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          list.push(found);
        }
      }
    }

    for (const r of registrations) {
      if (r && r.modalityId && !seen.has(r.modalityId)) {
        const found = (modalities || []).find(m => m && m.id === r.modalityId) || {
          id: r.modalityId,
          name: r.modalityName || 'Modalidade'
        };
        seen.add(found.id);
        list.push(found as Modality);
      }
    }

    return list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [currentChamp?.modalities, modalities, registrations]);

  const formatDisplayDate = (d?: string) => {
    if (!d) return '';
    const parsed = new Date(d.length === 10 ? `${d}T12:00:00` : d);
    return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('pt-BR');
  };

  const stageCards = React.useMemo(() => {
    const champMap = new Map((championships || []).map(c => [c.id, c]));

    let list = (stages || []).filter(s => {
      if (!s || !s.championshipId) return false;
      const champ = champMap.get(s.championshipId);
      if (!champ) return false;

      if (!showAllStages) {
        // Regra Oficial: Etapas Abertas para Resultados ('sim') e Não Homologadas (!== 'sim')
        const isHomologada = (s.homologarResultado || '').toLowerCase() === 'sim';
        if (isHomologada) return false;

        const isAbertaParaResultados = (s.abertoParaResultados || '').toLowerCase() === 'sim';
        if (!isAbertaParaResultados) return false;
      }

      return true;
    }).map(s => {
      const champ = champMap.get(s.championshipId)!;
      return {
        stage: s,
        champ
      };
    });

    if (searchStageCardQuery.trim()) {
      const q = normalizeSearchText(searchStageCardQuery);
      list = list.filter(item =>
        normalizeSearchText(item.champ.title).includes(q) ||
        normalizeSearchText(item.stage.title).includes(q) ||
        normalizeSearchText(String(item.stage.stageNum || '')).includes(q)
      );
    }

    // Ordenar: primeiro por título do campeonato, depois pelo número da etapa
    return list.sort((a, b) => {
      const titleCmp = (a.champ.title || '').localeCompare(b.champ.title || '');
      if (titleCmp !== 0) return titleCmp;
      return (a.stage.stageNum || 0) - (b.stage.stageNum || 0);
    });
  }, [stages, championships, showAllStages, searchStageCardQuery]);

  const handleSelectStageCard = (selectedChampId: string, selectedStageId: string) => {
    setChampId(selectedChampId);
    setStageId(selectedStageId);
    setModalityId('');
    setSelectedReg(null);
    setSearchAthlete('');
  };

  const handleBackToStageCards = () => {
    setStageId('');
    setChampId('');
    setModalityId('');
    setSelectedReg(null);
    setSearchAthlete('');
  };

  const serieTotals = seriesData.map(s => calcSeriePts(Object.fromEntries(Object.entries(s).map(([k,v]) => [k, Number(v)||0])), xValue));
  const bestIdx = serieTotals.length > 0 ? serieTotals.indexOf(Math.max(...serieTotals)) : -1;

  const handleSubmit = async (acao: 'salvar'|'nao_participou'|'desclassificar') => {
    if (!selectedReg) return;
    setSaving(true); setError(''); setSuccess('');
    try {
      const series = seriesData.map(s => Object.fromEntries(Object.entries(s).map(([k,v]) => [k, Number(v)||0])));
      if (acao === 'salvar') {
        if (!dataExec) {
          throw new Error('A data de execução é obrigatória para salvar o resultado.');
        }
        if (!horaExec) {
          throw new Error('A hora de execução é obrigatória para salvar o resultado.');
        }
        const expectedShots = selectedReg.shotsPerSeries || 0;
        if (expectedShots > 0) {
          for (let i = 0; i < series.length; i++) {
            const sum = ZONES.reduce((acc, z) => acc + (Number(series[i][z]) || 0), 0);
            if (sum !== expectedShots) {
              throw new Error(`A Série ${i + 1} possui ${sum} tiros informados, mas a modalidade exige exatamente ${expectedShots} tiros.`);
            }
          }
        }

        // Validação da soma de munição própria + munição do clube contra o total de tiros em todas as séries
        const totalShotsInSeries = series.reduce((acc, s) => acc + ZONES.reduce((zAcc, z) => zAcc + (Number(s[z]) || 0), 0), 0);
        const own = ownAmmoShots === '' ? 0 : Number(ownAmmoShots);
        const club = clubAmmoShots === '' ? 0 : Number(clubAmmoShots);
        const ammoSum = own + club;

        if (ownAmmoShots === '' && clubAmmoShots === '') {
          throw new Error('Informe a quantidade de tiros com munição própria e/ou do clube.');
        }

        if (ammoSum !== totalShotsInSeries) {
          throw new Error(`A soma dos tiros com munição própria (${own}) e munição do clube (${club}) resulta em ${ammoSum}, mas o total de tiros lançados nas séries é ${totalShotsInSeries}. A soma deve ser exatamente igual a ${totalShotsInSeries}.`);
        }
      }
      const res = await fetch(`/api/championships/${champId}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          registrationId: selectedReg.id,
          acao, dataExecucao: dataExec, horaExecucao: horaExec,
          horaSaida: horaSaida || undefined,
          series, penalidade: Number(penalidade)||0,
          ownAmmoShots: Number(ownAmmoShots)||0,
          clubAmmoShots: Number(clubAmmoShots)||0,
          clubAmmoType,
          weaponId: weaponId || selectedReg.weaponId || undefined,
          weaponSource: weaponSource || 'propria',
          stageNum: champStages.find(s => s.id === stageId)?.stageNum || 1
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar');
      const msgs = {
        salvar: `✅ Resultado gravado! Pontuação Final: ${data.totalPontos ?? 0} pts${(data.penalty && data.penalty > 0) ? ` (Bruto: ${data.rawScore ?? 0} pts - Penalidade: ${data.penalty} pts)` : ''}`,
        nao_participou: '✅ Atleta marcado como Não Participou.',
        desclassificar: '✅ Atleta desclassificado.'
      };
      setSuccess(msgs[acao]);
      setSelectedReg(null);
      
      let refreshUrl = `/api/admin/registrations?championshipId=${encodeURIComponent(champId)}&stageId=${encodeURIComponent(stageId)}`;
      if (modalityId) {
        refreshUrl += `&modalityId=${encodeURIComponent(modalityId)}`;
      }
      if (isPlataformaScope) {
        refreshUrl += `&allClubs=true`;
      }
      const r2 = await fetch(refreshUrl, { headers: { 'x-user-id': currentUser?.id||'' } });
      const d2 = await r2.json();
      setRegistrations(d2.registrations || []);

      if (onRefreshData) {
        await onRefreshData();
      }
    } catch(e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const handleDeleteRegistration = async () => {
    if (!selectedReg) return;
    const confirmMsg = `Tem certeza que deseja excluir a inscrição de "${selectedReg.athleteName || 'Atleta'}" (${selectedReg.modalityName || 'Modalidade'})?\n\nEsta ação apagará a inscrição e seus lançamentos de pontuação e não poderá ser desfeita.`;
    if (!window.confirm(confirmMsg)) return;

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/registrations/${selectedReg.id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao excluir inscrição.');

      setSuccess('✅ Inscrição excluída com sucesso.');
      setSelectedReg(null);

      let refreshUrl = `/api/admin/registrations?championshipId=${encodeURIComponent(champId)}&stageId=${encodeURIComponent(stageId)}`;
      if (modalityId) {
        refreshUrl += `&modalityId=${encodeURIComponent(modalityId)}`;
      }
      if (isPlataformaScope) {
        refreshUrl += `&allClubs=true`;
      }
      const r2 = await fetch(refreshUrl, { headers: { 'x-user-id': currentUser?.id || '' } });
      const d2 = await r2.json();
      setRegistrations(d2.registrations || []);

      if (onRefreshData) {
        await onRefreshData();
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const statusBadge = (reg: EnrichedRegistration) => {
    if (reg.disqualified) return <span className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">DQ</span>;
    if (reg.completionStatus === 'completed') {
      return (
        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
          <span>{reg.totalPoints ?? 0}pts ✓</span>
          {(reg.penalty && reg.penalty > 0) ? (
            <span className="text-[9px] font-normal text-red-500">(-{reg.penalty}p)</span>
          ) : null}
        </span>
      );
    }
    if (reg.completionStatus === 'absent') return <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">NP</span>;
    return <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">Pendente</span>;
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Lançar Notas e Homologar Tempos</h3>
          <p className="text-xs text-slate-400">Inserir pontuação por série no banco de dados.</p>
        </div>
        <Target className="w-5 h-5 text-blue-600" />
      </div>

      {success && <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl text-xs font-semibold flex gap-2"><CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />{success}</div>}
      {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}

      {!stageId ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
            <div>
              <h4 className="font-display font-bold text-slate-900 text-sm sm:text-base">
                Etapas Abertas para Lançamento
              </h4>
              <p className="text-xs text-slate-400">
                Selecione um card para abrir as inscrições e registrar pontuações por série.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  placeholder="Buscar campeonato ou etapa..."
                  value={searchStageCardQuery}
                  onChange={e => setSearchStageCardQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 outline-none p-2 pl-8 pr-7 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                {searchStageCardQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchStageCardQuery('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showAllStages}
                  onChange={e => setShowAllStages(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <span>Exibir homologadas/finalizadas</span>
              </label>
            </div>
          </div>

          {stageCards.length === 0 ? (
            <div className="p-8 sm:p-12 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-3">
              <CheckCircle className="w-10 h-10 text-emerald-500 mx-auto" />
              <h4 className="font-display font-bold text-slate-800 text-sm sm:text-base">
                {searchStageCardQuery
                  ? `Nenhuma etapa encontrada para "${searchStageCardQuery}"`
                  : 'Nenhuma etapa pendente para lançamento'}
              </h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {searchStageCardQuery
                  ? 'Verifique os termos digitados ou limpe a busca para visualizar as etapas ativas.'
                  : 'Todas as etapas atuais já foram homologadas ou estão fechadas para lançamento de resultados.'}
              </p>
              {searchStageCardQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchStageCardQuery('')}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 underline cursor-pointer"
                >
                  Limpar filtro de busca
                </button>
              ) : !showAllStages ? (
                <button
                  type="button"
                  onClick={() => setShowAllStages(true)}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 bg-white border border-slate-200 px-4 py-2 rounded-xl transition cursor-pointer shadow-2xs hover:bg-slate-50"
                >
                  Exibir todas as etapas (incluindo homologadas)
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {stageCards.map(({ stage: s, champ: c }) => {
                const isHomologada = (s.homologarResultado || '').toLowerCase() === 'sim';
                const isAberta = (s.abertoParaResultados || '').toLowerCase() === 'sim';
                const isCompleted = c.status === 'completed';
                const numModalities = c.modalities?.length || 0;

                return (
                  <div
                    key={s.id}
                    onClick={() => handleSelectStageCard(c.id, s.id)}
                    className="bg-white rounded-2xl border border-slate-200 hover:border-blue-500 hover:shadow-md transition-all p-5 flex flex-col justify-between group cursor-pointer text-left relative overflow-hidden"
                  >
                    <div className="space-y-3">
                      {/* Badges row */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200 px-2.5 py-0.5 rounded-full">
                          {s.stageNum ? `${s.stageNum}ª Etapa` : 'Etapa'}
                        </span>
                        {isHomologada ? (
                          <span className="text-[9.5px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                            ✓ Homologada
                          </span>
                        ) : !isAberta ? (
                          <span className="text-[9.5px] font-bold uppercase bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                            Fechada para Resultados
                          </span>
                        ) : (
                          <span className="text-[9.5px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full">
                            ● Aberta para Lançamento
                          </span>
                        )}
                      </div>

                      {/* Championship and Stage titles */}
                      <div>
                        <h4 className="font-display font-bold text-slate-900 text-sm sm:text-base group-hover:text-blue-600 transition-colors line-clamp-2">
                          {c.title}
                        </h4>
                        <p className="text-xs font-semibold text-slate-600 mt-1">
                          {s.title}
                        </p>
                      </div>

                      {/* Metadata: Dates and Modalities */}
                      <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-500 font-mono">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>
                            {formatDisplayDate(s.date)}
                            {s.endDate ? ` a ${formatDisplayDate(s.endDate)}` : ''}
                          </span>
                        </div>
                        {numModalities > 0 && (
                          <div className="flex items-center gap-1.5 font-sans text-slate-500">
                            <Trophy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{numModalities} modalidade{numModalities > 1 ? 's' : ''} vinculada{numModalities > 1 ? 's' : ''}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action Call to Action */}
                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-blue-600 group-hover:text-blue-700">
                      <span className="text-xs font-bold">Lançar Resultados</span>
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Header da Etapa Ativa com Filtro de Modalidade */}
          <div className="bg-gradient-to-r from-slate-50 to-blue-50/40 border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3">
              <button
                type="button"
                onClick={handleBackToStageCards}
                className="p-2.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-700 hover:text-slate-900 transition flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0 shadow-2xs"
                title="Voltar para a seleção de campeonatos e etapas"
              >
                <ArrowLeft className="w-4 h-4 text-blue-600" />
                <span>Trocar campeonato</span>
              </button>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] uppercase font-black tracking-wider bg-blue-600 text-white px-2.5 py-0.5 rounded-full">
                    {currentStage?.stageNum ? `${currentStage.stageNum}ª Etapa` : 'Etapa'}
                  </span>
                  <h4 className="font-display font-bold text-slate-900 text-sm sm:text-base">
                    {currentChamp?.title}
                  </h4>
                  {currentStage?.homologarResultado === 'sim' ? (
                    <span className="text-[9.5px] font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full">
                      Homologada
                    </span>
                  ) : (
                    <span className="text-[9.5px] font-bold uppercase bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded-full">
                      ● Aberta para Lançamento
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-slate-800">{currentStage?.title}</span>
                  {currentStage?.date && (
                    <span className="font-mono text-slate-500 text-[11px]">
                      • {formatDisplayDate(currentStage.date)}
                      {currentStage.endDate ? ` a ${formatDisplayDate(currentStage.endDate)}` : ''}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Filtro por Modalidade */}
            <div className="w-full md:w-80 shrink-0">
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Filtrar por Modalidade
              </label>
              <select
                value={modalityId}
                onChange={e => {
                  setModalityId(e.target.value);
                  setSelectedReg(null);
                  setSearchAthlete('');
                }}
                className="w-full bg-white border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold focus:border-blue-500 shadow-2xs"
              >
                <option value="">Todas as modalidades ({registrations.length})</option>
                {champAvailableModalities.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          </div>

          {loadingRegs ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <span className="text-xs font-semibold">Carregando inscrições da etapa...</span>
            </div>
          ) : registrations.length === 0 ? (
            <div className="p-8 bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-center space-y-2">
              <Users className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-semibold text-slate-600">
                Nenhuma inscrição encontrada para esta etapa{modalityId ? ' e modalidade selecionada' : ''}.
              </p>
              <p className="text-[11px] text-slate-400">
                Atletas inscritos nesta etapa aparecerão aqui para lançamento de resultados.
              </p>
              <div className="pt-2 flex justify-center gap-2">
                {modalityId && (
                  <button
                    type="button"
                    onClick={() => setModalityId('')}
                    className="text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    Ver todas as modalidades
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleBackToStageCards}
                  className="text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 px-3 py-1.5 rounded-lg transition cursor-pointer"
                >
                  ← Escolher outra etapa
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">
                Selecione o Atleta / Inscrição ({filteredRegs.length}{filteredRegs.length !== registrations.length ? ` de ${registrations.length}` : ''})
              </label>
              {registrations.length > 3 && (
                <div className="relative">
                  <input
                    type="text"
                    value={searchAthlete}
                    onChange={e => setSearchAthlete(e.target.value)}
                    placeholder="Filtrar atleta ou arma..."
                    className="w-full sm:w-56 bg-slate-50 border border-slate-200 text-xs px-3 py-1.5 rounded-lg outline-none focus:border-blue-500 focus:bg-white text-slate-800"
                  />
                  {searchAthlete && (
                    <button
                      type="button"
                      onClick={() => setSearchAthlete('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
              )}
            </div>

            {filteredRegs.length === 0 ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-400">
                Nenhum atleta encontrado para "{searchAthlete}".
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-1.5 border border-slate-200 rounded-xl bg-slate-50/50">
                {filteredRegs.map(r => {
                  const isSelected = selectedReg?.id === r.id;
                  const isReinsc = r.registrationType === 'reinscrição';
                  const isClubRegistered = Boolean(r.registeredByUserId && r.registeredByUserId !== r.userId);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => selectReg(r)}
                      className={`p-3 rounded-xl text-left border transition flex items-center justify-between cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 border-blue-600 text-white shadow-xs font-semibold'
                          : isReinsc
                          ? 'bg-purple-50/30 border-purple-200 text-slate-700 hover:border-purple-300 hover:bg-purple-50/60'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="truncate pr-2 space-y-0.5">
                        <div className="flex items-center gap-1.5 truncate">
                          {isClubRegistered ? (
                            <Users className={`w-3 h-3 shrink-0 ${isSelected ? 'text-white' : 'text-blue-500'}`} title="Inscrição feita pelo clube" />
                          ) : (
                            <UserIcon className={`w-3 h-3 shrink-0 ${isSelected ? 'text-white' : 'text-slate-400'}`} title="Inscrição feita pelo atleta" />
                          )}
                          <span className={`text-xs font-bold truncate ${isSelected ? 'text-white' : 'text-slate-800'}`}>
                            {r.athleteName || 'Atleta'}
                          </span>
                          {isReinsc && (
                            <span className={`text-[8.5px] px-1.5 py-0.5 rounded font-extrabold uppercase ${isSelected ? 'bg-white/20 text-white' : 'bg-purple-100 text-purple-800 border border-purple-200'}`}>
                              ✨ Reinscr.
                            </span>
                          )}
                        </div>
                        <div className={`text-[10px] truncate ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                          {r.modalityName}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {(r.weaponModel || r.weaponCaliber) && (
                            <div className={`text-[9.5px] font-mono truncate flex items-center gap-1.5 ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}>
                              <span>Arma: {r.weaponModel || 'N/A'} {r.weaponCaliber ? `(${r.weaponCaliber})` : ''}</span>
                              <span className={`text-[8.5px] px-1.5 py-0.2 rounded font-sans font-bold uppercase ${
                                r.weaponSource === 'clube'
                                  ? (isSelected ? 'bg-purple-200 text-purple-900' : 'bg-purple-50 text-purple-700 border border-purple-200')
                                  : (isSelected ? 'bg-blue-200 text-blue-900' : 'bg-blue-50 text-blue-700 border border-blue-200')
                              }`}>
                                {r.weaponSource === 'clube' ? 'Clube' : 'Própria'}
                              </span>
                            </div>
                          )}
                          {r.checkinId ? (
                            <span className={`text-[8.5px] px-1.5 py-0.2 rounded font-bold uppercase inline-flex items-center gap-1 ${isSelected ? 'bg-emerald-300 text-emerald-950' : 'bg-emerald-50 text-emerald-700 border border-emerald-300'}`} title="Presença validada por check-in no clube">
                              <MapPin className="w-2.5 h-2.5" /> Check-in Validado
                            </span>
                          ) : (
                            <span className={`text-[8.5px] px-1.5 py-0.2 rounded font-semibold inline-flex items-center gap-1 ${isSelected ? 'bg-white/20 text-white' : 'text-slate-400 bg-slate-100'}`}>
                              Sem check-in
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex-shrink-0">
                        {statusBadge(r)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {selectedReg && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
              onClick={() => setSelectedReg(null)}
            >
              <div
                className="bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-4xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden border sm:border-slate-200 animate-in zoom-in-95 duration-200 text-slate-800"
                onClick={e => e.stopPropagation()}
              >
                {/* Fixed Modal Header */}
                <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800 shrink-0">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-display font-bold text-white text-base sm:text-lg">
                        {selectedReg.athleteName}
                      </h4>
                      {selectedReg.registrationType === 'reinscrição' && (
                        <span className="text-[9px] px-2 py-0.5 rounded-full font-extrabold uppercase bg-purple-500/20 text-purple-300 border border-purple-400/30">
                          ✨ Reinscrição
                        </span>
                      )}
                      <span className="text-[10px] font-bold text-blue-300 bg-blue-900/60 border border-blue-400/40 px-2.5 py-0.5 rounded-full font-mono">
                        {selectedReg.shotsPerSeries ? `${selectedReg.seriesCount || 1} Série(s) de ${selectedReg.shotsPerSeries} tiros` : 'Pontuação Direta'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 font-mono flex items-center gap-2 flex-wrap">
                      <span>Modalidade: <strong className="text-white">{selectedReg.modalityName}</strong></span>
                      <span>|</span>
                      <span>
                        Arma: <strong className="text-white">
                          {selectedWeapon?.model || selectedReg.weaponModel || 'N/A'} {selectedWeapon?.caliber || selectedReg.weaponCaliber ? `(${selectedWeapon?.caliber || selectedReg.weaponCaliber})` : ''}
                        </strong>
                      </span>
                      <span className={`text-[9.5px] px-2 py-0.5 rounded-md font-sans font-bold uppercase ${
                        weaponSource === 'clube'
                          ? 'bg-purple-500/30 text-purple-200 border border-purple-400/30'
                          : 'bg-blue-500/30 text-blue-200 border border-blue-400/30'
                      }`}>
                        {weaponSource === 'clube' ? '🏛️ Arma do clube' : '👤 Arma própria'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReg(null)}
                    className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 p-2 rounded-xl transition cursor-pointer flex items-center gap-1 text-xs font-bold"
                    title="Fechar janela (ESC)"
                  >
                    <X className="w-5 h-5" />
                    <span className="hidden sm:inline">Fechar</span>
                  </button>
                </div>

                {/* Scrollable Modal Body */}
                <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
                  {/* Seção: Arma Utilizada e Origem da Arma */}
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2 text-slate-700 font-bold text-xs">
                        <Target className="w-4 h-4 text-blue-600" />
                        <span>Arma Utilizada e Origem da Arma</span>
                      </div>
                      <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        weaponSource === 'clube'
                          ? 'bg-purple-100 text-purple-800 border-purple-200'
                          : 'bg-blue-100 text-blue-800 border-blue-200'
                      }`}>
                        {weaponSource === 'clube' ? '🏛️ Arma do Clube' : '👤 Arma Própria'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      {/* Seleção / Troca de Arma */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">
                          Arma Utilizada {athleteWeapons.length > 0 && <span className="text-slate-400 font-normal">({athleteWeapons.length} disponível(is))</span>}
                        </label>
                        {athleteWeapons.length > 0 ? (
                          <select
                            value={weaponId}
                            onChange={e => {
                              const newId = e.target.value;
                              setWeaponId(newId);
                              const foundW = (weapons || []).find(w => w.id === newId);
                              if (foundW) {
                                const isClub = foundW.ownerId === selectedReg.clubId || (foundW.ownerId ? foundW.ownerId.startsWith('club_') : false);
                                setWeaponSource(isClub ? 'clube' : 'propria');
                              }
                            }}
                            className="w-full bg-white border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-800 font-semibold focus:border-blue-500 font-mono transition"
                          >
                            {athleteWeapons.map(w => {
                              const isClub = w.ownerId === selectedReg.clubId || (w.ownerId ? w.ownerId.startsWith('club_') : false);
                              return (
                                <option key={w.id} value={w.id}>
                                  {w.model} {w.caliber ? `(${w.caliber})` : ''} — Nº {w.weaponNumber || w.serialNumber || 'S/N'} {w.sigmaNumber ? `• SIGMA: ${w.sigmaNumber}` : ''} {isClub ? '[CLUBE]' : '[PRÓPRIA]'}
                                </option>
                              );
                            })}
                          </select>
                        ) : (
                          <div className="bg-white border border-slate-200 p-2.5 rounded-xl text-xs text-slate-800 font-semibold font-mono">
                            {selectedWeapon?.model || selectedReg.weaponModel || 'Arma Cadastrada'} {selectedWeapon?.caliber || selectedReg.weaponCaliber ? `(${selectedWeapon?.caliber || selectedReg.weaponCaliber})` : ''} {selectedWeapon?.weaponNumber || selectedWeapon?.serialNumber || selectedReg.weaponNumber || selectedReg.weaponSerial ? `— Nº ${selectedWeapon?.weaponNumber || selectedWeapon?.serialNumber || selectedReg.weaponNumber || selectedReg.weaponSerial}` : ''}
                          </div>
                        )}
                      </div>

                      {/* Seletor Obrigatório: Arma Própria vs Arma do Clube */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">
                          Origem da Arma (Editar) <span className="text-red-500">*</span>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setWeaponSource('propria')}
                            className={`py-2 px-3 text-xs font-bold rounded-xl border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                              weaponSource === 'propria'
                                ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <UserIcon className="w-3.5 h-3.5" />
                            <span>Arma própria</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setWeaponSource('clube')}
                            className={`py-2 px-3 text-xs font-bold rounded-xl border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                              weaponSource === 'clube'
                                ? 'bg-purple-700 border-purple-700 text-white shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Landmark className="w-3.5 h-3.5" />
                            <span>Arma do clube</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Seção: Vínculo com Check-in no Clube */}
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2 text-slate-700 font-bold text-xs">
                        <MapPin className="w-4 h-4 text-emerald-600" />
                        <span>Presença no Clube / Check-in</span>
                      </div>
                      {selectedReg.checkinId ? (
                        (selectedReg.checkoutDate || horaSaida) ? (
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3 text-emerald-600" /> Check-in Validado (Saída Registrada)
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-300 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-blue-600 animate-pulse" /> Atleta no Estande (Saída Pendente)
                          </span>
                        )
                      ) : (
                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-600" /> Nenhum Check-in Vinculado
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200">
                      <div className="text-xs space-y-0.5">
                        {selectedReg.checkinId ? (
                          <>
                            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                              <span>Check-in realizado em:</span>
                              <span className="font-mono text-emerald-700 font-bold">
                                {formatCheckinDateTime(selectedReg.checkinDate)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {(selectedReg.checkoutDate || horaSaida)
                                ? 'Esta inscrição/resultado está vinculada e validada para emissão de habitualidade no clube.'
                                : 'Atleta presente no estande. Você pode lançar e salvar o resultado agora normalmente; a hora de saída será preenchida automaticamente quando o atleta fizer o check-out no clube.'}
                            </p>
                          </>
                        ) : (
                          <>
                            <div className="font-semibold text-slate-700">
                              Inscrição sem vínculo de check-in presencial
                            </div>
                            <p className="text-[11px] text-slate-500">
                              Se a inscrição foi feita após a prova, você pode vinculá-la a um dos últimos 4 check-ins do atleta no estande.
                            </p>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openLinkCheckinModal(selectedReg)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          {selectedReg.checkinId ? 'Alterar check-in' : 'Vincular check-in'}
                        </button>
                        {selectedReg.checkinId && (
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm('Deseja desvincular o check-in desta inscrição?')) {
                                setCheckinModalReg(selectedReg);
                                handleLinkCheckin(null);
                              }
                            }}
                            className="text-slate-500 hover:text-red-600 hover:bg-red-50 border border-slate-200 hover:border-red-200 p-2 rounded-lg transition cursor-pointer text-xs"
                            title="Desvincular check-in"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase block">Data da Prova</label>
                      <input
                        type="date"
                        value={dataExec}
                        onChange={e => setDataExec(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold focus:bg-white focus:border-blue-500 transition"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase block">Hora Entrada / Início</label>
                      <input
                        type="time"
                        value={horaExec}
                        onChange={e => setHoraExec(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold focus:bg-white focus:border-blue-500 transition"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Hora de Saída</label>
                        {selectedReg.checkinId && !selectedReg.checkoutDate && !horaSaida && (
                          <span className="text-[9px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                            Auto no check-out
                          </span>
                        )}
                      </div>
                      <input
                        type="time"
                        value={horaSaida}
                        onChange={e => setHoraSaida(e.target.value)}
                        placeholder="HH:mm"
                        className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold focus:bg-white focus:border-blue-500 transition"
                      />
                      {selectedReg.checkinId && !selectedReg.checkoutDate && !horaSaida && (
                        <p className="text-[10px] text-slate-500">
                          Opcional agora: ao dar check-out, a saída será preenchida automaticamente.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {seriesData.map((serie, si) => {
                      const currentShots = ZONES.reduce((acc, z) => acc + (Number(serie[z]) || 0), 0);
                      const expectedShots = selectedReg.shotsPerSeries || 0;
                      const hasExceeded = currentShots > expectedShots;

                      return (
                        <div key={si} className={`rounded-xl border p-3 ${si === bestIdx ? 'border-emerald-400 bg-emerald-50/60' : 'border-slate-200 bg-white'} ${hasExceeded ? 'border-red-400 bg-red-50/20' : ''}`}>
                          <div className="flex justify-between items-center mb-2">
                            <div className="flex items-center">
                              <span className="text-[10px] font-bold text-slate-700 uppercase font-mono">Série {si+1}</span>
                              <span className={`text-[9px] font-bold ml-3 px-1.5 py-0.5 rounded font-mono ${hasExceeded ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                                Tiros: {currentShots} / {expectedShots}
                              </span>
                            </div>
                            {si === bestIdx && seriesData.length > 1 && (
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">⭐ Melhor Série</span>
                            )}
                            <span className="text-xs font-mono font-bold text-slate-800">
                              Total: {calcSeriePts(Object.fromEntries(Object.entries(serie).map(([k,v]) => [k, Number(v)||0])), xValue)} pts
                            </span>
                          </div>
                          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                            {ZONES.map(z => (
                              <div key={z} className="space-y-0.5 text-center">
                                <label className={`text-[9px] font-bold block ${z === 'x' ? 'text-amber-600' : z === 'p10' ? 'text-blue-600' : 'text-slate-450'}`}>{ZONE_LABELS[z]}</label>
                                <input
                                  type="number" min="0" max={selectedReg.shotsPerSeries ?? 60}
                                  value={serie[z]}
                                  onChange={e => updateCell(si, z, e.target.value)}
                                  className="w-full text-center bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-mono font-bold text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                                />
                              </div>
                            ))}
                          </div>
                          {hasExceeded && (
                            <div className="mt-2 text-[10px] font-bold text-red-600 bg-red-50 border border-red-100 rounded-lg p-2 flex items-center gap-1.5 animate-pulse">
                              <span>⚠️ Ultrapassou o limite de {expectedShots} tiros estabelecido para a modalidade!</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3">
                    <div className="flex items-center gap-2 text-slate-700 font-bold text-xs">
                      <Package className="w-4 h-4 text-blue-600" />
                      <span>Origem da Munição e Penalidades</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Penalidade (pts)</label>
                        <input type="number" min="0" value={penalidade} onChange={e => setPenalidade(e.target.value)}
                          className="w-full bg-white border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-mono font-bold focus:border-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Tiros com munição própria</label>
                        <input type="number" min="0" value={ownAmmoShots} onChange={e => setOwnAmmoShots(e.target.value)}
                          placeholder="Ex: 10"
                          className="w-full bg-white border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-mono focus:border-blue-500" />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Tiros com munição do clube</label>
                        <input type="number" min="0" value={clubAmmoShots} onChange={e => setClubAmmoShots(e.target.value)}
                          placeholder="Ex: 0"
                          className="w-full bg-white border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-mono focus:border-blue-500" />
                      </div>
                    </div>

                    {Number(clubAmmoShots) > 0 && (
                      <div className="pt-2 border-t border-slate-200/60 space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-600 uppercase block">Tipo de Munição do Clube Utilizada</label>
                        <div className="flex gap-4 items-center">
                          <label className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                            <input
                              type="radio"
                              name="scoreClubAmmoType"
                              value="nova"
                              checked={clubAmmoType === 'nova'}
                              onChange={() => setClubAmmoType('nova')}
                              className="text-blue-600 focus:ring-blue-500"
                            />
                            Munição Nova (NF)
                          </label>
                          <label className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                            <input
                              type="radio"
                              name="scoreClubAmmoType"
                              value="recarga"
                              checked={clubAmmoType === 'recarga'}
                              onChange={() => setClubAmmoType('recarga')}
                              className="text-blue-600 focus:ring-blue-500"
                            />
                            Munição Recarga
                          </label>
                        </div>
                      </div>
                    )}

                    <p className="text-[10px] text-slate-450 italic">
                      * A soma dos tiros (munição própria + clube) deve ser exatamente igual ao total de tiros lançados nas séries. Tiros com munição do clube serão automaticamente abatidos do saldo alocado do atleta.
                    </p>
                  </div>

                  {/* Live Score and Penalty Calculation Summary */}
                  {(() => {
                    const rawBest = Math.max(0, ...serieTotals);
                    const penNum = Math.max(0, Number(penalidade) || 0);
                    const finalPts = Math.max(0, rawBest - penNum);

                    return (
                      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-100/80 border border-slate-200 rounded-xl p-3.5 text-xs shadow-2xs">
                        <div className="flex flex-wrap items-center gap-4 text-slate-650 font-mono">
                          <span>Melhor Série (Bruta): <strong className="text-slate-900 font-bold">{rawBest} pts</strong></span>
                          {penNum > 0 && (
                            <span className="text-red-600 font-bold bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                              Penalidade: -{penNum} pts
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-slate-500 font-bold uppercase text-[10px]">Pontuação Final:</span>
                          <span className="text-base font-black text-emerald-700 bg-emerald-100 border border-emerald-300 px-3 py-0.5 rounded-lg shadow-2xs">
                            {finalPts} pts
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Fixed Modal Footer */}
                <div className="bg-slate-50 p-4 sm:px-6 sm:py-3.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleSubmit('salvar')}
                      disabled={saving}
                      className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-350 text-white text-xs px-5 py-2.5 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                    >
                      <Save className="w-4 h-4" />{saving ? 'Salvando...' : 'Salvar Resultado'}
                    </button>
                    <button
                      onClick={() => handleSubmit('nao_participou')}
                      disabled={saving}
                      className="bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs px-4 py-2.5 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <AlertCircle className="w-4 h-4 text-amber-600" />Não Participou
                    </button>
                    <button
                      onClick={() => handleSubmit('desclassificar')}
                      disabled={saving}
                      className="bg-red-50 hover:bg-red-100 text-red-700 text-xs px-4 py-2.5 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer border border-red-200"
                    >
                      <ShieldAlert className="w-4 h-4" />Desclassificar
                    </button>
                    <button
                      onClick={handleDeleteRegistration}
                      disabled={saving}
                      className="bg-red-600 hover:bg-red-700 disabled:bg-slate-350 text-white text-xs px-4 py-2.5 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                    >
                      <Trash2 className="w-4 h-4" />Excluir
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedReg(null)}
                    className="bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs px-4 py-2.5 rounded-xl font-bold transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Modal: Selecionar um dos 4 últimos Check-ins do Atleta */}
          {checkinModalReg && (
            <div
              className="fixed inset-0 z-60 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
              onClick={() => { if (!linkingCheckinId) setCheckinModalReg(null); }}
            >
              <div
                className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200 text-slate-800"
                onClick={e => e.stopPropagation()}
              >
                {/* Header */}
                <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-emerald-400" />
                      <h4 className="font-display font-bold text-base text-white">
                        Vincular Check-in
                      </h4>
                    </div>
                    <p className="text-xs text-slate-300">
                      Atleta: <strong className="text-white">{checkinModalReg.athleteName}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCheckinModalReg(null)}
                    disabled={Boolean(linkingCheckinId)}
                    className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 p-1.5 rounded-lg transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Subtitle / Explicação */}
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 text-xs text-slate-600">
                  Selecione um dos <strong>4 últimos check-ins</strong> realizados pelo atleta no clube para vincular a esta inscrição ({checkinModalReg.modalityName}).
                </div>

                {/* Body */}
                <div className="p-5 max-h-[60vh] overflow-y-auto space-y-3">
                  {checkinModalError && (
                    <div className="bg-red-50 text-red-700 border border-red-200 p-3 rounded-xl text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                      <span>{checkinModalError}</span>
                    </div>
                  )}

                  {loadingRecentCheckins ? (
                    <div className="py-8 flex flex-col items-center justify-center text-slate-400 space-y-2">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                      <span className="text-xs font-semibold">Buscando os 4 últimos check-ins do atleta...</span>
                    </div>
                  ) : recentCheckins.length === 0 ? (
                    <div className="py-8 text-center space-y-2">
                      <MapPin className="w-8 h-8 mx-auto text-slate-300" />
                      <p className="text-xs font-semibold text-slate-600">
                        Nenhum check-in encontrado para este atleta.
                      </p>
                      <p className="text-[11px] text-slate-450 max-w-xs mx-auto">
                        O atleta ainda não realizou check-in presencial no estande pelo sistema.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {recentCheckins.map((chk, idx) => {
                        const isCurrent = checkinModalReg.checkinId === chk.id;
                        const isLinking = linkingCheckinId === chk.id;

                        return (
                          <div
                            key={chk.id}
                            className={`p-3.5 rounded-xl border transition space-y-2 ${
                              isCurrent
                                ? 'bg-emerald-50/70 border-emerald-400 ring-1 ring-emerald-400'
                                : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span className="w-5 h-5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                  #{idx + 1}
                                </span>
                                <span className="font-bold text-xs text-slate-800">
                                  {formatCheckinDateTime(chk.checkinAt)}
                                </span>
                              </div>
                              {isCurrent && (
                                <span className="text-[9.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                  <Check className="w-3 h-3 text-emerald-600" /> Vinculado
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 font-mono pt-1 border-t border-slate-100">
                              <div>
                                <span className="text-slate-400">Permanência: </span>
                                <span className="font-bold text-slate-700">
                                  {chk.stayMinutes ? `${chk.stayMinutes} min` : (chk.checkoutAt ? 'Check-out feito' : 'Em aberto')}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400">Facial Match: </span>
                                <span className="font-bold text-emerald-700">
                                  {chk.facialMatchScore ? `${Math.round(chk.facialMatchScore * 100)}%` : 'Validado'}
                                </span>
                              </div>
                              {chk.clubFantasy || chk.clubName ? (
                                <div className="col-span-2 truncate">
                                  <span className="text-slate-400 font-sans">Clube: </span>
                                  <span className="font-bold text-slate-700 font-sans">{chk.clubFantasy || chk.clubName}</span>
                                </div>
                              ) : null}
                            </div>

                            <div className="pt-1 flex justify-end">
                              <button
                                type="button"
                                disabled={isCurrent || Boolean(linkingCheckinId)}
                                onClick={() => handleLinkCheckin(chk.id)}
                                className={`text-xs font-bold px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                                  isCurrent
                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                                }`}
                              >
                                {isLinking ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Vinculando...</span>
                                  </>
                                ) : isCurrent ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Selecionado</span>
                                  </>
                                ) : (
                                  <>
                                    <MapPin className="w-3.5 h-3.5" />
                                    <span>Vincular a este Check-in</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-between">
                  {checkinModalReg.checkinId ? (
                    <button
                      type="button"
                      disabled={Boolean(linkingCheckinId)}
                      onClick={() => handleLinkCheckin(null)}
                      className="text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1"
                    >
                      {linkingCheckinId === 'unlink' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>Desvincular Check-in</span>
                    </button>
                  ) : <div />}
                  <button
                    type="button"
                    onClick={() => setCheckinModalReg(null)}
                    disabled={Boolean(linkingCheckinId)}
                    className="text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 px-4 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// IdscCampeonatosPanel — Cadastro de Campeonatos IDSC (tiro dinâmico por tempo)
// =============================================================================
const DEFAULT_IDSC_CHAMP_FORM = {
  title: '', clubRegistrationFee: '', individualRegistrationFee: '', clubPercentage: '',
  championshipType: 'individual' as 'individual' | 'clubes', maxAthletesPerClub: '', status: 'active' as 'active' | 'inactive',
};

function IdscCampeonatosPanel({ currentUser }: { currentUser: User | null }) {
  const [list, setList] = React.useState<IdscChampionship[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [form, setForm] = React.useState(DEFAULT_IDSC_CHAMP_FORM);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  const fetchList = React.useCallback(() => {
    setLoading(true);
    fetch('/api/idsc/championships', { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setList(d.idscChampionships || []))
      .catch(() => setList([]))
      .finally(() => setLoading(false));
  }, [currentUser]);

  React.useEffect(() => { fetchList(); }, [fetchList]);

  const startCreate = () => { setForm(DEFAULT_IDSC_CHAMP_FORM); setEditingId(null); setShowForm(true); setError(''); };
  const startEdit = (c: IdscChampionship) => {
    setForm({
      title: c.title,
      clubRegistrationFee: String(c.clubRegistrationFee),
      individualRegistrationFee: String(c.individualRegistrationFee),
      clubPercentage: c.clubPercentage != null ? String(c.clubPercentage) : '',
      championshipType: c.championshipType,
      maxAthletesPerClub: c.maxAthletesPerClub != null ? String(c.maxAthletesPerClub) : '',
      status: c.status,
    });
    setEditingId(c.id);
    setShowForm(true);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Título é obrigatório.'); return; }
    setSaving(true); setError('');
    try {
      const url = editingId ? `/api/idsc/championships/${editingId}` : '/api/idsc/championships';
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          title: form.title.trim(),
          clubRegistrationFee: Number(form.clubRegistrationFee) || 0,
          individualRegistrationFee: Number(form.individualRegistrationFee) || 0,
          clubPercentage: form.clubPercentage ? Number(form.clubPercentage) : null,
          championshipType: form.championshipType,
          maxAthletesPerClub: form.maxAthletesPerClub ? Number(form.maxAthletesPerClub) : null,
          status: form.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar campeonato IDSC.');
      setShowForm(false);
      fetchList();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Excluir este campeonato IDSC? Etapas, pistas, inscrições e resultados vinculados também serão excluídos.')) return;
    await fetch(`/api/idsc/championships/${id}`, { method: 'DELETE', headers: { 'x-user-id': currentUser?.id || '' } });
    fetchList();
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Campeonatos IDSC</h3>
          <p className="text-xs text-slate-400">Tiro dinâmico por tempo — pontuação em segundos (Alpha/Bravo/Charlie + penalidades).</p>
        </div>
        {!showForm && (
          <button onClick={startCreate} className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer">
            <PlusCircle className="w-4 h-4" /> Novo Campeonato IDSC
          </button>
        )}
      </div>

      {showForm ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}
          <MemberField label="Título do Campeonato" value={form.title} onChange={v => setForm({ ...form, title: v })} placeholder="Ex: Copa G&G Tiro Dinâmico 2026" />
          <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 pt-2">Valores de inscrição por modalidade</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <MemberField label="Valor Inscrição Clube (R$)" type="number" value={form.clubRegistrationFee} onChange={v => setForm({ ...form, clubRegistrationFee: v })} placeholder="0.00" />
            <MemberField label="Valor Inscrição Individual (R$)" type="number" value={form.individualRegistrationFee} onChange={v => setForm({ ...form, individualRegistrationFee: v })} placeholder="0.00" />
            <MemberField label="Percentual Clube (%)" type="number" value={form.clubPercentage} onChange={v => setForm({ ...form, clubPercentage: v })} placeholder="0" />
          </div>
          <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 pt-2">Tipo de campeonato</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Tipo de campeonato</label>
              <select value={form.championshipType} onChange={e => setForm({ ...form, championshipType: e.target.value as 'individual' | 'clubes' })}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
                <option value="individual">Individual</option>
                <option value="clubes">Clubes</option>
              </select>
            </div>
            <MemberField label="Quantidade de atletas por clube" type="number" value={form.maxAthletesPerClub} onChange={v => setForm({ ...form, maxAthletesPerClub: v })} placeholder="Opcional" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer">Cancelar</button>
            <button type="submit" disabled={saving} className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-350 rounded-xl cursor-pointer">
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </form>
      ) : loading ? (
        <p className="text-xs text-slate-400 text-center py-6">Carregando...</p>
      ) : list.length === 0 ? (
        <div className="text-center py-8 px-4 text-slate-500 text-xs font-semibold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
          Nenhum campeonato IDSC cadastrado ainda.
        </div>
      ) : (
        <div className="space-y-2.5">
          {list.map(c => (
            <div key={c.id} className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900 text-sm truncate">{c.title}</span>
                  <span className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full ${c.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                    {c.status === 'active' ? 'Ativo' : 'Inativo'}
                  </span>
                  <span className="text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{c.championshipType === 'clubes' ? 'Clubes' : 'Individual'}</span>
                </div>
                <p className="text-[11px] text-slate-500 font-mono mt-0.5">Clube: R$ {c.clubRegistrationFee.toFixed(2)} · Individual: R$ {c.individualRegistrationFee.toFixed(2)}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => startEdit(c)} className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer" title="Editar"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => handleDelete(c.id)} className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer" title="Excluir"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// IdscEtapasPanel — Cadastro de Etapas IDSC (com pistas repetíveis)
// =============================================================================
interface IdscCourseFormRow { name: string; targetCount: string; shotsPerTarget: string; timeLimitSeconds: string }
const EMPTY_IDSC_COURSE_ROW: IdscCourseFormRow = { name: '', targetCount: '', shotsPerTarget: '', timeLimitSeconds: '' };

function IdscEtapasPanel({ currentUser }: { currentUser: User | null }) {
  const [championships, setChampionships] = React.useState<IdscChampionship[]>([]);
  const [championshipId, setChampionshipId] = React.useState('');
  const [stages, setStages] = React.useState<IdscStage[]>([]);
  const [loadingStages, setLoadingStages] = React.useState(false);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [homologar, setHomologar] = React.useState(true);
  const [aberto, setAberto] = React.useState(true);
  const [courseRows, setCourseRows] = React.useState<IdscCourseFormRow[]>([{ ...EMPTY_IDSC_COURSE_ROW }]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    fetch('/api/idsc/championships', { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setChampionships(d.idscChampionships || []))
      .catch(() => setChampionships([]));
  }, [currentUser]);

  const fetchStages = React.useCallback(() => {
    if (!championshipId) { setStages([]); return; }
    setLoadingStages(true);
    fetch(`/api/idsc/stages?championshipId=${championshipId}`, { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setStages(d.idscStages || []))
      .catch(() => setStages([]))
      .finally(() => setLoadingStages(false));
  }, [championshipId, currentUser]);

  React.useEffect(() => { fetchStages(); }, [fetchStages]);

  const startCreate = () => {
    setTitle(''); setDescription(''); setStartDate(''); setEndDate(''); setHomologar(true); setAberto(true);
    setCourseRows([{ ...EMPTY_IDSC_COURSE_ROW }]);
    setEditingId(null); setShowForm(true); setError('');
  };
  const startEdit = (s: IdscStage) => {
    setTitle(s.title); setDescription(s.description || ''); setStartDate(s.startDate || ''); setEndDate(s.endDate || '');
    setHomologar(s.homologarResultado); setAberto(s.abertoResultados);
    setCourseRows((s.courses && s.courses.length > 0 ? s.courses : [{}]).map((c: any) => ({
      name: c.name || '', targetCount: c.targetCount != null ? String(c.targetCount) : '',
      shotsPerTarget: c.shotsPerTarget != null ? String(c.shotsPerTarget) : '', timeLimitSeconds: c.timeLimitSeconds != null ? String(c.timeLimitSeconds) : '',
    })));
    setEditingId(s.id); setShowForm(true); setError('');
  };

  const updateCourseRow = (idx: number, patch: Partial<IdscCourseFormRow>) => {
    setCourseRows(prev => prev.map((r, i) => i === idx ? { ...r, ...patch } : r));
  };
  const removeCourseRow = (idx: number) => setCourseRows(prev => prev.filter((_, i) => i !== idx));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!championshipId) { setError('Selecione o campeonato.'); return; }
    if (!title.trim()) { setError('Título é obrigatório.'); return; }
    const validCourses = courseRows.filter(c => c.name.trim());
    if (validCourses.length === 0) { setError('Adicione pelo menos uma pista.'); return; }

    setSaving(true); setError('');
    try {
      const url = editingId ? `/api/idsc/stages/${editingId}` : '/api/idsc/stages';
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          championshipId, title: title.trim(), description: description.trim() || null,
          startDate: startDate || null, endDate: endDate || null,
          homologarResultado: homologar, abertoResultados: aberto,
          courses: validCourses.map(c => ({
            name: c.name.trim(), targetCount: Number(c.targetCount) || 1, shotsPerTarget: Number(c.shotsPerTarget) || 1,
            timeLimitSeconds: c.timeLimitSeconds ? Number(c.timeLimitSeconds) : null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar etapa IDSC.');
      setShowForm(false);
      fetchStages();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Excluir esta etapa IDSC? Pistas, inscrições e resultados vinculados também serão excluídos.')) return;
    await fetch(`/api/idsc/stages/${id}`, { method: 'DELETE', headers: { 'x-user-id': currentUser?.id || '' } });
    fetchStages();
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Etapas IDSC</h3>
          <p className="text-xs text-slate-400">Cada etapa pode ter quantas pistas o diretor quiser — cada pista é uma prova cronometrada independente.</p>
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-[10px] font-bold text-slate-500 uppercase block">Campeonato IDSC</label>
        <select value={championshipId} onChange={e => { setChampionshipId(e.target.value); setShowForm(false); }}
          className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
          <option value="">Selecione...</option>
          {championships.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
      </div>

      {championshipId && !showForm && (
        <button onClick={startCreate} className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer">
          <PlusCircle className="w-4 h-4" /> Nova Etapa
        </button>
      )}

      {showForm ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}
          <MemberField label="Título" value={title} onChange={setTitle} placeholder="Ex: 1ª Etapa" />
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase block">Descrição</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3}
              className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MemberField label="Data Início" type="date" value={startDate} onChange={setStartDate} />
            <MemberField label="Data Encerramento" type="date" value={endDate} onChange={setEndDate} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Homologar resultado</label>
              <select value={homologar ? 'sim' : 'nao'} onChange={e => setHomologar(e.target.value === 'sim')}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
                <option value="sim">Sim</option>
                <option value="nao">Não</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Aberto para resultados</label>
              <select value={aberto ? 'sim' : 'nao'} onChange={e => setAberto(e.target.value === 'sim')}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
                <option value="sim">Sim</option>
                <option value="nao">Não</option>
              </select>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 space-y-3">
            <h4 className="font-bold text-slate-800 text-xs">Pistas</h4>
            {courseRows.map((row, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 relative">
                {courseRows.length > 1 && (
                  <button type="button" onClick={() => removeCourseRow(idx)} className="absolute top-2 right-2 text-red-400 hover:text-red-600 cursor-pointer" title="Remover pista">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MemberField label="Nome da pista" value={row.name} onChange={v => updateCourseRow(idx, { name: v })} placeholder="Ex: ShotGun" />
                  <MemberField label="Tempo da pista (segundos)" type="number" value={row.timeLimitSeconds} onChange={v => updateCourseRow(idx, { timeLimitSeconds: v })} placeholder="Ex: 50" />
                  <MemberField label="Quantidade de alvos" type="number" value={row.targetCount} onChange={v => updateCourseRow(idx, { targetCount: v })} placeholder="Ex: 5" />
                  <MemberField label="Qtd tiros por alvo" type="number" value={row.shotsPerTarget} onChange={v => updateCourseRow(idx, { shotsPerTarget: v })} placeholder="Ex: 5" />
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setCourseRows(prev => [...prev, { ...EMPTY_IDSC_COURSE_ROW }])}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg cursor-pointer">
              Add +1
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer">Cancelar</button>
            <button type="submit" disabled={saving} className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-350 rounded-xl cursor-pointer">
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </form>
      ) : !championshipId ? (
        <p className="text-xs text-slate-400 text-center py-6">Selecione um campeonato para ver/cadastrar as etapas.</p>
      ) : loadingStages ? (
        <p className="text-xs text-slate-400 text-center py-6">Carregando...</p>
      ) : stages.length === 0 ? (
        <div className="text-center py-8 px-4 text-slate-500 text-xs font-semibold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
          Nenhuma etapa cadastrada para este campeonato ainda.
        </div>
      ) : (
        <div className="space-y-2.5">
          {stages.map(s => (
            <div key={s.id} className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="font-bold text-slate-900 text-sm truncate block">{s.title}</span>
                <p className="text-[11px] text-slate-500 mt-0.5">{(s.courses || []).length} pista(s): {(s.courses || []).map(c => c.name).join(', ')}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => startEdit(s)} className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer" title="Editar"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => handleDelete(s.id)} className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer" title="Excluir"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// IdscInscricaoPanel — Inscrição em Lote IDSC (por pista, com arma vinculada)
// =============================================================================
interface IdscInscricaoPanelProps {
  currentUser: User | null;
  initialPrefill?: ClubBulkRegistrationPrefill | null;
  onPrefillApplied?: () => void;
  weaponLookupOptions?: WeaponLookupOption[];
  onRefreshData?: () => Promise<void>;
  onWeaponClaimed?: (weapon: Weapon) => void | Promise<void>;
}

function IdscInscricaoPanel({ currentUser, initialPrefill, onPrefillApplied, weaponLookupOptions = [], onRefreshData, onWeaponClaimed }: IdscInscricaoPanelProps) {
  const [championships, setChampionships] = React.useState<IdscChampionship[]>([]);
  const [championshipId, setChampionshipId] = React.useState(() => initialPrefill?.mode === 'idsc' ? initialPrefill.championshipId : '');
  const [stages, setStages] = React.useState<IdscStage[]>([]);
  const [stageId, setStageId] = React.useState(() => initialPrefill?.mode === 'idsc' ? initialPrefill.stageId : '');
  const [courseId, setCourseId] = React.useState(() => initialPrefill?.mode === 'idsc' ? initialPrefill.courseId : '');
  const [members, setMembers] = React.useState<User[]>([]);
  const [clubWeapons, setClubWeapons] = React.useState<Weapon[]>([]);
  const [loadingMembers, setLoadingMembers] = React.useState(false);
  const [selectedAthletes, setSelectedAthletes] = React.useState<Record<string, { weaponId: string; weaponSource: 'propria' | 'clube' | ''; checked: boolean }>>({});
  const [searchQueries, setSearchQueries] = React.useState<Record<string, string>>({});
  const [searchResults, setSearchResults] = React.useState<Record<string, Weapon[]>>({});
  const [searchingWeapon, setSearchingWeapon] = React.useState<Record<string, boolean>>({});
  const [saving, setSaving] = React.useState(false);
  const [success, setSuccess] = React.useState<{ userId: string; status: string; message?: string }[] | null>(null);
  const [pixPayment, setPixPayment] = React.useState<{ pixCopiaECola: string; txId: string } | null>(null);
  const [showPixModal, setShowPixModal] = React.useState(false);
  const [clubInvoiceCount, setClubInvoiceCount] = React.useState(0);
  const [error, setError] = React.useState('');

  const [editingWeaponTarget, setEditingWeaponTarget] = React.useState<Weapon | null>(null);
  const [showEditWeaponModal, setShowEditWeaponModal] = React.useState(false);
  const [claimWeaponState, setClaimWeaponState] = React.useState<{ weapon: Weapon; member: User; searchedIdentifier: string } | null>(null);

  // Atletas que já têm inscrição nesta pista (qualquer situação de pagamento): se inscritos de
  // novo, será Re-inscrição.
  const [registeredUserIds, setRegisteredUserIds] = React.useState<Set<string>>(new Set());
  const loadCourseRegistrations = React.useCallback(() => {
    if (!courseId) { setRegisteredUserIds(new Set()); return; }
    fetch(`/api/idsc/registrations?courseId=${courseId}`, { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setRegisteredUserIds(new Set(((d.idscRegistrations || []) as Array<{ userId: string }>).map(x => x.userId))))
      .catch(() => setRegisteredUserIds(new Set()));
  }, [courseId, currentUser]);
  React.useEffect(() => { loadCourseRegistrations(); }, [loadCourseRegistrations]);

  const [athleteFilterQuery, setAthleteFilterQuery] = React.useState('');
  const displayedMembers = React.useMemo(() => {
    const q = normalizeSearchText(athleteFilterQuery.trim());
    if (!q) return members;
    const qDigits = q.replace(/\D/g, '');
    return members.filter(m => {
      if (normalizeSearchText(m.fullName).includes(q)) return true;
      if (qDigits && (m.cpf || '').replace(/\D/g, '').includes(qDigits)) return true;
      if (qDigits && (m.crNumber || '').replace(/\D/g, '').includes(qDigits)) return true;
      return false;
    });
  }, [members, athleteFilterQuery]);

  // No celular, marcar um atleta abre um popup para vincular a arma em vez de
  // expandir a linha (mesmo padrão da Inscrição Clube normal).
  const [isMobile, setIsMobile] = React.useState(false);
  const [weaponModalMemberId, setWeaponModalMemberId] = React.useState<string | null>(null);
  // Campo único de arma: qual atleta tem o dropdown de busca/seleção aberto no momento.
  const [openWeaponFieldId, setOpenWeaponFieldId] = React.useState<string | null>(null);

  // Modal para cadastrar nova arma durante a inscrição do atleta
  const [showAddWeaponModal, setShowAddWeaponModal] = React.useState(false);
  const [addWeaponMember, setAddWeaponMember] = React.useState<User | null>(null);
  const [addWeaponInitialSearch, setAddWeaponInitialSearch] = React.useState('');
  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(window.innerWidth <= 767);
    update();
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  React.useEffect(() => {
    if (initialPrefill) onPrefillApplied?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    fetch('/api/idsc/championships', { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setChampionships(d.idscChampionships || []))
      .catch(() => setChampionships([]));
  }, [currentUser]);

  React.useEffect(() => {
    if (!championshipId) { setStages([]); return; }
    fetch(`/api/idsc/stages?championshipId=${championshipId}`, { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setStages(d.idscStages || []))
      .catch(() => setStages([]));
  }, [championshipId, currentUser]);

  const selectedStage = stages.find(s => s.id === stageId);
  const courses = selectedStage?.courses || [];
  const selectedCourse = courses.find(c => c.id === courseId);

  React.useEffect(() => {
    if (!courseId || !currentUser?.clubId) return;
    setLoadingMembers(true);
    setError(''); setSuccess(null); setSelectedAthletes({});
    setSearchQueries({}); setSearchResults({}); setSearchingWeapon({}); setWeaponModalMemberId(null);
    setAthleteFilterQuery('');
    fetch(`/api/club-members?clubId=${currentUser.clubId}`, { headers: { 'x-user-id': currentUser.id } })
      .then(r => { if (!r.ok) throw new Error('Falha ao buscar membros'); return r.json(); })
      .then(data => { setMembers(data.members || []); setClubWeapons(data.weapons || []); })
      .catch(err => setError(err.message))
      .finally(() => setLoadingMembers(false));
  }, [courseId, currentUser]);

  const handleToggle = (userId: string) => {
    const wasChecked = selectedAthletes[userId]?.checked || false;
    setSelectedAthletes(prev => {
      const cur = prev[userId] || { weaponId: '', checked: false };
      return { ...prev, [userId]: { ...cur, checked: !cur.checked } };
    });
    if (!wasChecked && isMobile) {
      setWeaponModalMemberId(userId);
    }
  };
  const handleIdscWeaponSource = (userId: string, weaponSource: 'propria' | 'clube') => {
    setSelectedAthletes(prev => {
      const cur = prev[userId] || { weaponId: '', weaponSource: '', checked: false };
      return { ...prev, [userId]: { ...cur, weaponSource, checked: true } };
    });
  };

  const handleWeapon = (userId: string, weaponId: string) => {
    setSelectedAthletes(prev => {
      const cur = prev[userId] || { weaponId: '', weaponSource: '', checked: false };
      return { ...prev, [userId]: { ...cur, weaponId, checked: true } };
    });
  };

  const handleSearchWeapon = async (userId: string, q: string) => {
    setSearchQueries(prev => ({ ...prev, [userId]: q }));
    if (q.trim().length < 2) {
      setSearchResults(prev => ({ ...prev, [userId]: [] }));
      return;
    }
    setSearchingWeapon(prev => ({ ...prev, [userId]: true }));
    try {
      const token = localStorage.getItem('gg_token');
      const r = await fetch(`/api/weapons/search?q=${encodeURIComponent(q)}&targetUserId=${encodeURIComponent(userId)}`, {
        headers: {
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
          'x-user-id': currentUser?.id || ''
        }
      });
      const data = await r.json();
      setSearchResults(prev => ({ ...prev, [userId]: data.weapons || [] }));
    } catch {
      setSearchResults(prev => ({ ...prev, [userId]: [] }));
    } finally {
      setSearchingWeapon(prev => ({ ...prev, [userId]: false }));
    }
  };

  // Compartilhado entre a célula inline (desktop) e o popup de arma (mobile)
  const renderWeaponFields = (member: User, state: { weaponId: string; weaponSource: 'propria' | 'clube' | ''; checked: boolean }, athleteWeapons: Weapon[], searchInput: string, results: Weapon[], searching: boolean) => {
    const isOpen = openWeaponFieldId === member.id;
    const filteredOwn = filterSelectableWeapons(athleteWeapons, member, searchInput).linked;
    const extraResults = results.filter(
      w => !filteredOwn.some(fw => fw.id === w.id) &&
           (isWeaponLinkedToAthlete(w, member) || matchesExactWeaponIdentifier(w, searchInput))
    );

    const selectWeapon = (w: Weapon, label: string) => {
      handleWeapon(member.id, w.id);
      setSearchQueries(prev => ({ ...prev, [member.id]: label }));
      setSearchResults(prev => ({ ...prev, [member.id]: [] }));
      setOpenWeaponFieldId(null);
    };

    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleIdscWeaponSource(member.id, 'propria')}
            className={`flex-1 py-1 px-1.5 rounded-lg border text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
              state.weaponSource === 'propria'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>🎯</span>
            <span>Própria</span>
          </button>
          <button
            type="button"
            onClick={() => handleIdscWeaponSource(member.id, 'clube')}
            className={`flex-1 py-1 px-1.5 rounded-lg border text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
              state.weaponSource === 'clube'
                ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>🏛️</span>
            <span>Clube</span>
          </button>
        </div>
        <div className="relative">
          <input
            type="text"
            placeholder="Suas armas ou Nº Série / SIGMA completo..."
            value={searchInput}
            onFocus={() => setOpenWeaponFieldId(member.id)}
            onChange={e => handleSearchWeapon(member.id, e.target.value)}
            onBlur={() => setTimeout(() => setOpenWeaponFieldId(prev => prev === member.id ? null : prev), 150)}
            className="w-full bg-white border border-slate-200 p-2 rounded-xl text-xs text-slate-700 font-semibold outline-none focus:border-blue-400"
          />
        {searching && <span className="absolute right-3 top-2.5 text-[9px] text-slate-400 font-semibold">Buscando...</span>}

        {isOpen && (
          <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
            {filteredOwn.length === 0 && extraResults.length === 0 && (
              <div className="p-3 text-center space-y-2">
                <div className="text-[11px] text-slate-500 font-medium">
                  {searching
                    ? 'Buscando...'
                    : (searchInput
                        ? `Nenhuma arma vinculada encontrada para "${searchInput}". Para arma não vinculada, digite o Nº de Série completo ou Nº SIGMA completo.`
                        : 'Nenhuma arma vinculada ao atleta. Para outra arma, digite o Nº de Série completo ou Nº SIGMA completo.')}
                </div>
                <button
                  type="button"
                  onMouseDown={e => {
                    e.preventDefault();
                    setAddWeaponMember(member);
                    setAddWeaponInitialSearch(searchInput);
                    setShowAddWeaponModal(true);
                  }}
                  className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold py-1.5 px-3 rounded-lg transition flex items-center justify-center gap-1 mx-auto cursor-pointer shadow-xs"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Cadastrar nova arma
                </button>
              </div>
            )}
            {filteredOwn.map(w => {
              const serial = resolveWeaponSerial(w);
              const sigma = (w.sigmaNumber || '').trim() || 'N/A';
              const modelText = `${w.manufacturer || ''} ${w.model || ''} ${w.caliber ? `(${w.caliber})` : ''}`.trim();
              const label = formatWeaponLabel(w);

              const todayStr = new Date().toISOString().split('T')[0];
              const gtDate = w.gtExpirationDate ? w.gtExpirationDate.split('T')[0] : '';
              const isGtMissing = !gtDate;
              const isGtExpired = !isGtMissing && gtDate < todayStr;
              const hasPendencia = isGtMissing || isGtExpired;
              const pendenciaMsg = isGtMissing
                ? 'Guia de trânsito não cadastrada'
                : `Guia de trânsito vencida (${gtDate.split('-').reverse().join('/')})`;

              return (
                <div
                  key={w.id}
                  className={`w-full text-left px-3 py-2 transition border-b border-slate-100 last:border-0 flex items-center justify-between gap-2 ${
                    hasPendencia ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-blue-50'
                  }`}
                >
                  <button
                    type="button"
                    onMouseDown={e => { e.preventDefault(); selectWeapon(w, label); }}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-bold text-slate-900 font-mono text-[11px] truncate">
                      Série: <span className="text-blue-700 font-black">{serial}</span> • Sigma: <span className="text-slate-800">{sigma}</span>
                    </div>
                    <div className="text-[10px] text-slate-600 font-medium truncate">
                      {modelText} {w.ownerName ? `• Atleta: ${w.ownerName}` : ''}
                    </div>
                    {hasPendencia && (
                      <div className="text-[10px] font-bold text-red-600 flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />
                        <span>{pendenciaMsg}</span>
                      </div>
                    )}
                  </button>

                  {hasPendencia && (
                    <button
                      type="button"
                      title="Editar cadastro da arma e corrigir pendência de Guia de Trânsito"
                      onMouseDown={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingWeaponTarget(w);
                        setShowEditWeaponModal(true);
                      }}
                      className="shrink-0 bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg transition flex items-center gap-1 shadow-xs cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Pendência! - Editar
                    </button>
                  )}
                </div>
              );
            })}
            {extraResults.map(w => {
              const serial = resolveWeaponSerial(w);
              const sigma = (w.sigmaNumber || '').trim() || 'N/A';
              const modelText = `${w.manufacturer || ''} ${w.model || ''} ${w.caliber ? `(${w.caliber})` : ''}`.trim();
              const claimable = isWeaponClaimable(w);
              const clubText = claimable
                ? '• Sem CPF vinculado'
                : (w.clubName ? `• Clube: ${w.clubName}` : (w.ownerName ? `• Atleta: ${w.ownerName}` : ''));
              const label = formatWeaponLabel(w);
              return (
                <div
                  key={w.id}
                  className="w-full px-3 py-2 hover:bg-blue-50 transition border-b border-slate-50 last:border-0 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onMouseDown={e => { e.preventDefault(); selectWeapon(w, label); }}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-bold text-slate-900 font-mono text-[11px] truncate">
                      Série: <span className="text-blue-700 font-black">{serial}</span> • Sigma: <span className="text-slate-800">{sigma}</span>
                    </div>
                    <div className="text-[10px] text-slate-600 font-medium truncate">
                      {modelText}{' '}
                      {clubText && (
                        <span className={claimable ? 'text-amber-600 font-semibold' : ''}>{clubText}</span>
                      )}
                    </div>
                  </button>
                  {claimable && (
                    <button
                      type="button"
                      onMouseDown={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        setClaimWeaponState({
                          weapon: w,
                          member,
                          searchedIdentifier: searchInput.trim(),
                        });
                        setOpenWeaponFieldId(null);
                      }}
                      className="shrink-0 text-[10px] font-black text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 px-2.5 py-1 rounded-full flex items-center gap-1 transition cursor-pointer"
                      title="Requerer posse desta arma para o CPF do atleta"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Requerer Posse
                    </button>
                  )}
                </div>
              );
            })}
            <div className="p-2 bg-slate-50 text-center border-t border-slate-100">
              <button
                type="button"
                onMouseDown={e => {
                  e.preventDefault();
                  setAddWeaponMember(member);
                  setAddWeaponInitialSearch(searchInput);
                  setShowAddWeaponModal(true);
                }}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center justify-center gap-1 mx-auto cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Arma não encontrada? Cadastrar nova arma
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    );
  };

  const handleSubmit = async () => {
    if (!courseId || !currentUser) return;
    const list = (Object.entries(selectedAthletes) as [string, { weaponId: string; weaponSource: 'propria' | 'clube' | ''; checked: boolean }][])
      .filter(([, d]) => d.checked)
      .map(([userId, d]) => {
        const m = members.find(mm => mm.id === userId);
        return { userId, weaponId: d.weaponId, weaponSource: d.weaponSource, crNumber: m?.crNumber || 'N/A' };
      });
    if (list.length === 0) { setError('Selecione pelo menos um atleta.'); return; }
    if (list.some(a => !a.weaponId || !a.weaponSource)) { setError('Para cada atleta marcado, selecione a arma e se é "Arma própria" ou "Arma do clube".'); return; }

    setSaving(true); setError(''); setSuccess(null);
    try {
      const res = await fetch(`/api/idsc/courses/${courseId}/register-bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
        body: JSON.stringify({ athletes: list }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro na inscrição em lote IDSC.');
      setSuccess(data.results || []);
      const pix = data.pixCopiaECola && data.txId ? { pixCopiaECola: data.pixCopiaECola, txId: data.txId } : null;
      setPixPayment(pix);
      setShowPixModal(Boolean(pix));
      setClubInvoiceCount(data.clubInvoiceCount || 0);
      setSelectedAthletes({});
      setSearchQueries({});
      setSearchResults({});
      loadCourseRegistrations(); // atualiza a etiqueta Re-inscrição
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Inscrição IDSC (Clube)</h3>
          <p className="text-xs text-slate-400">Inscrever atletas do clube em uma pista específica, com a arma de cada um.</p>
        </div>
        <Target className="w-5 h-5 text-blue-600" />
      </div>

      {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Campeonato</label>
          <select value={championshipId} onChange={e => { setChampionshipId(e.target.value); setStageId(''); setCourseId(''); }}
            className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
            <option value="">Selecione...</option>
            {championships.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Etapa</label>
          <select value={stageId} onChange={e => { setStageId(e.target.value); setCourseId(''); }} disabled={!championshipId}
            className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
            <option value="">Selecione...</option>
            {stages.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Pista</label>
          <select value={courseId} onChange={e => setCourseId(e.target.value)} disabled={!stageId}
            className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
            <option value="">Selecione...</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {selectedCourse && (
        <p className="text-[11px] text-slate-500">
          {selectedCourse.targetCount} alvos × {selectedCourse.shotsPerTarget} tiros{selectedCourse.timeLimitSeconds ? ` · tempo da pista: ${selectedCourse.timeLimitSeconds}s` : ''}
        </p>
      )}

      {loadingMembers && <p className="text-xs text-slate-400 text-center py-4">Buscando sócios do estande...</p>}

      {!loadingMembers && members.length > 0 && (
        <div className="space-y-4">
          <p className="text-xs font-semibold text-slate-600">Selecione os atletas para inscrição e defina a arma:</p>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={athleteFilterQuery}
              onChange={e => setAthleteFilterQuery(e.target.value)}
              placeholder="Buscar atleta por nome, CPF ou CR..."
              className="w-full bg-slate-50 border border-slate-200 outline-none pl-9 pr-3 py-2.5 rounded-xl text-xs text-slate-700 font-semibold focus:border-blue-400"
            />
          </div>
          {displayedMembers.length === 0 ? (
            <div className="text-center py-8 px-4 text-slate-500 text-xs font-semibold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              Nenhum atleta encontrado para "{athleteFilterQuery}".
            </div>
          ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl min-h-[320px]">
            <table className="w-full min-w-[520px] text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 font-mono text-[10px] uppercase">
                  <th className="py-2.5 px-3 w-10 whitespace-nowrap">Sel</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Atleta</th>
                  <th className="py-2.5 px-3 whitespace-nowrap min-w-[280px]">Arma & Origem (Própria ou Clube) *</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {displayedMembers.map(member => {
                  const state = selectedAthletes[member.id] || { weaponId: '', checked: false };
                  const athleteWeapons = clubWeapons.filter(w => isWeaponLinkedToAthlete(w, member));
                  return (
                    <tr key={member.id} className={state.checked ? 'bg-blue-50/20' : 'hover:bg-slate-50/50'}>
                      <td className="py-3 px-3">
                        <input type="checkbox" checked={state.checked} onChange={() => handleToggle(member.id)} className="w-4 h-4 text-blue-600 border-slate-350 rounded-sm cursor-pointer" />
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-bold text-slate-800 block">{member.fullName}</span>
                        <span className="text-[10px] text-slate-400 font-mono block">CPF: {member.cpf || 'N/A'}</span>
                        {registeredUserIds.has(member.id) && (
                          <span className="inline-block mt-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">Re-inscrição</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {state.checked ? (
                          isMobile ? (
                            <button
                              type="button"
                              onClick={() => setWeaponModalMemberId(member.id)}
                              className={`text-[11px] font-bold underline underline-offset-2 cursor-pointer ${state.weaponId ? 'text-emerald-600' : 'text-blue-600'}`}
                            >
                              {state.weaponId ? 'Arma selecionada ✓ (trocar)' : 'Selecionar arma'}
                            </button>
                          ) : (
                            <div className="max-w-xs">
                              {renderWeaponFields(member, state, athleteWeapons, searchQueries[member.id] || '', searchResults[member.id] || [], searchingWeapon[member.id] || false)}
                            </div>
                          )
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Marque para vincular arma</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
          <div className="pt-2 flex justify-end">
            <button onClick={handleSubmit} disabled={saving}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-350 text-white text-xs px-6 py-3 rounded-xl font-bold transition flex items-center gap-1.5 shadow-md cursor-pointer">
              <FileCheck className="w-4 h-4" />
              {saving ? 'Registrando lote...' : 'Inscrever Atletas Selecionados'}
            </button>
          </div>
        </div>
      )}

      {!loadingMembers && members.length === 0 && courseId && (
        <p className="text-xs text-slate-400 text-center py-6 border border-dashed border-slate-200 rounded-xl">Nenhum filiado associado a este estande.</p>
      )}

      {weaponModalMemberId && (() => {
        const modalMember = members.find(m => m.id === weaponModalMemberId);
        if (!modalMember) return null;
        const modalState = selectedAthletes[modalMember.id] || { weaponId: '', checked: false };
        const modalAthleteWeapons = clubWeapons.filter(w => isWeaponLinkedToAthlete(w, modalMember));
        const modalSearchInput = searchQueries[modalMember.id] || '';
        const modalResults = searchResults[modalMember.id] || [];
        const modalSearching = searchingWeapon[modalMember.id] || false;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-sm shadow-2xl space-y-4">
              <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{modalMember.fullName}</h4>
                  <p className="text-[10px] text-slate-400 font-mono">CPF: {modalMember.cpf || 'N/A'}</p>
                  {registeredUserIds.has(modalMember.id) && (
                    <span className="inline-block mt-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">Re-inscrição</span>
                  )}
                </div>
                <button onClick={() => setWeaponModalMemberId(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">Arma do Atleta</label>
                {renderWeaponFields(modalMember, modalState, modalAthleteWeapons, modalSearchInput, modalResults, modalSearching)}
              </div>
              <button
                type="button"
                onClick={() => setWeaponModalMemberId(null)}
                disabled={!modalState.weaponId}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs py-2.5 rounded-xl font-bold transition cursor-pointer"
              >
                Confirmar
              </button>
            </div>
          </div>
        );
      })()}

      {success && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-sm shadow-2xl space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
              <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5"><CheckCircle className="w-4 h-4 text-emerald-600" /> Resultados do Lote</h4>
              <button onClick={() => { setSuccess(null); setPixPayment(null); setShowPixModal(false); }} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <ul className="space-y-1.5 text-xs overflow-y-auto">
              {success.map((res, i) => {
                const athlete = members.find(m => m.id === res.userId);
                return (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="font-bold text-slate-800 shrink-0">{athlete?.fullName}:</span>
                    <span className={res.status === 'erro' ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                      {res.status === 'erro' ? `Erro - ${res.message}` : (res.status === 'inscrito' ? 'Incluído no lote' : 'Reinscrição incluída no lote')}
                    </span>
                  </li>
                );
              })}
            </ul>
            {clubInvoiceCount > 0 && (
              <p className="text-[11px] text-purple-700 bg-purple-50 border border-purple-200 rounded-xl p-2.5 shrink-0">
                {clubInvoiceCount} inscrição(ões) de clube(s) filiado(s) foram liberadas na hora — o valor devido ao clube organizador entra na fatura pendente (Gerenciamento Clube &gt; Financeiro).
              </p>
            )}
            {success.filter(r => r.status !== 'erro').length > 0 && !pixPayment && (
              <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-2.5 shrink-0">
                Inscrição em lote não gera cobrança PIX: os atletas já estão liberados para participar e o pagamento fica pendente.
              </p>
            )}
            {pixPayment ? (
              <>
                <p className="text-[11px] text-slate-500 shrink-0">
                  As demais inscrições acima ficam pendentes até o pagamento único do lote ser confirmado via PIX.
                </p>
                <button
                  onClick={() => setShowPixModal(true)}
                  className="w-full bg-[#00293d] hover:bg-[#001f2e] text-white text-xs py-2.5 rounded-xl font-bold transition cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
                >
                  <QrCode className="w-4 h-4" /> Ver QR Code PIX
                </button>
              </>
            ) : (
              <button onClick={() => setSuccess(null)} className="w-full bg-blue-600 hover:bg-blue-700 text-white text-xs py-2.5 rounded-xl font-bold transition cursor-pointer shrink-0">Fechar</button>
            )}
          </div>
        </div>
      )}

      {pixPayment && showPixModal && (
        <PixPaymentModal
          pixCopiaECola={pixPayment.pixCopiaECola}
          pollEndpoint={`/api/idsc/registrations/by-tx/${pixPayment.txId}`}
          authHeaders={currentUser ? { 'x-user-id': currentUser.id } : undefined}
          title="PIX - Inscrição IDSC em lote"
          onApproved={() => {}}
          onClose={() => setShowPixModal(false)}
        />
      )}

      <QuickAddWeaponModal
        isOpen={showAddWeaponModal}
        onClose={() => {
          setShowAddWeaponModal(false);
          setAddWeaponMember(null);
          setAddWeaponInitialSearch('');
        }}
        member={addWeaponMember}
        initialSearch={addWeaponInitialSearch}
        currentUser={currentUser}
        weaponLookupOptions={weaponLookupOptions}
        onWeaponCreated={(w, label) => {
          if (!addWeaponMember) return;
          const targetId = addWeaponMember.id;
          setClubWeapons(prev => [...prev, w]);
          handleWeapon(targetId, w.id);
          setSearchQueries(prev => ({ ...prev, [targetId]: label }));
          setSearchResults(prev => ({ ...prev, [targetId]: [] }));
          setSelectedAthletes(prev => ({ ...prev, [targetId]: { weaponId: w.id, checked: true } }));
          setOpenWeaponFieldId(null);
          if (onRefreshData) onRefreshData();
        }}
      />
      <QuickEditWeaponModal
        isOpen={showEditWeaponModal}
        onClose={() => {
          setShowEditWeaponModal(false);
          setEditingWeaponTarget(null);
        }}
        weapon={editingWeaponTarget}
        currentUser={currentUser}
        weaponLookupOptions={weaponLookupOptions}
        onWeaponUpdated={(updatedWeapon, formatted) => {
          setClubWeapons(prev => prev.map(w => w.id === updatedWeapon.id ? { ...w, ...updatedWeapon } : w));
          if (onRefreshData) onRefreshData();
        }}
      />
      <ClaimWeaponModal
        isOpen={Boolean(claimWeaponState)}
        weapon={claimWeaponState?.weapon || null}
        athlete={claimWeaponState?.member ? { id: claimWeaponState.member.id, fullName: claimWeaponState.member.fullName, cpf: claimWeaponState.member.cpf } : null}
        actingUserId={currentUser?.id}
        searchedIdentifier={claimWeaponState?.searchedIdentifier || ''}
        onClose={() => setClaimWeaponState(null)}
        onClaimed={async (claimedWeapon) => {
          if (!claimWeaponState?.member) return;
          const targetId = claimWeaponState.member.id;
          const label = formatWeaponLabel(claimedWeapon);
          setClubWeapons(prev => prev.some(x => x.id === claimedWeapon.id) ? prev.map(x => x.id === claimedWeapon.id ? claimedWeapon : x) : [...prev, claimedWeapon]);
          setSelectedAthletes(prev => ({
            ...prev,
            [targetId]: { weaponId: claimedWeapon.id, weaponSource: 'propria', checked: true },
          }));
          setSearchQueries(prev => ({ ...prev, [targetId]: label }));
          setSearchResults(prev => ({ ...prev, [targetId]: [] }));
          setOpenWeaponFieldId(null);
          if (onWeaponClaimed) {
            await onWeaponClaimed(claimedWeapon);
          } else if (onRefreshData) {
            await onRefreshData();
          }
        }}
      />
    </div>
  );
}

// =============================================================================
// IdscResultadosPanel — Lançamento de resultados IDSC (grid Alvo × Alpha/Bravo/
// Charlie/Misses/No-shoot, tempo bruto → tempo final em segundos)
// =============================================================================

// Aceita "mm:ss:cs" (ex: 00:35:01) ou segundos decimais direto (ex: 35.01).
function parseIdscTime(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[:.]/).map(p => p.trim());
  if (parts.length === 3) {
    const [mm, ss, cs] = parts.map(Number);
    if ([mm, ss, cs].some(Number.isNaN)) return null;
    return mm * 60 + ss + cs / 100;
  }
  if (parts.length === 2) {
    const [mm, ss] = parts.map(Number);
    if ([mm, ss].some(Number.isNaN)) return null;
    return mm * 60 + ss;
  }
  const n = Number(trimmed);
  return Number.isNaN(n) ? null : n;
}

function formatIdscTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return '--:--:--';
  const mm = Math.floor(totalSeconds / 60);
  const rem = totalSeconds - mm * 60;
  const ss = Math.floor(rem);
  const cs = Math.round((rem - ss) * 100);
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(cs).padStart(2, '0')}`;
}

function calcIdscTotalTimeClient(rawTimeSeconds: number, targets: IdscTargetResult[]): number {
  let penalty = 0;
  for (const t of targets) {
    penalty += (Number(t.bravo) || 0) * 2;
    penalty += (Number(t.charlie) || 0) * 5;
    penalty += (Number(t.misses) || 0) * 10;
    penalty += (Number(t.noshoot) || 0) > 0 ? 10 : 0;
  }
  return Number((Number(rawTimeSeconds || 0) + penalty).toFixed(2));
}

type IdscEnrichedRegistration = IdscRegistration & {
  athleteName?: string; athleteCr?: string; clubName?: string;
  weaponModel?: string; weaponCaliber?: string; weaponNumber?: string; weaponSerial?: string; weaponSigma?: string;
  result: IdscResult | null; posicao: number | null;
};

interface IdscResultadosPanelProps {
  currentUser: User | null;
  // Somente leitura: mostra a tabela de ranking (usado em "Resultados" de
  // Gerenciamento Clube), sem abrir o modal de lançamento de nota.
  readOnly?: boolean;
  // Restringe a lista de inscrições exibidas/editáveis a um único clube — usado
  // ao embutir este painel em "Cadastrar Resultados" de Gerenciamento Clube,
  // para que um clube filiado não veja/edite o resultado de outro clube. A
  // posição no ranking continua calculada sobre todos os inscritos da pista.
  scopeClubId?: string;
  weapons?: Weapon[];
}

function IdscResultadosPanel({ currentUser, readOnly = false, scopeClubId, weapons = [] }: IdscResultadosPanelProps) {
  const [championships, setChampionships] = React.useState<IdscChampionship[]>([]);
  const [championshipId, setChampionshipId] = React.useState('');
  const [stages, setStages] = React.useState<IdscStage[]>([]);
  const [stageId, setStageId] = React.useState('');
  const [courseId, setCourseId] = React.useState('');
  const [registrations, setRegistrations] = React.useState<IdscEnrichedRegistration[]>([]);
  const [loadingRegs, setLoadingRegs] = React.useState(false);
  const [selectedReg, setSelectedReg] = React.useState<IdscEnrichedRegistration | null>(null);

  const [weaponId, setWeaponId] = React.useState<string>('');
  const [weaponSource, setWeaponSource] = React.useState<'propria' | 'clube'>('propria');
  const [executionDate, setExecutionDate] = React.useState('');
  const [executionTime, setExecutionTime] = React.useState('');
  const [rawTimeInput, setRawTimeInput] = React.useState('');
  const [targets, setTargets] = React.useState<IdscTargetResult[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  const idscAthleteWeapons = React.useMemo(() => {
    if (!selectedReg) return [];
    const list = (weapons || []).filter(w =>
      w.ownerId === selectedReg.userId ||
      w.ownerId === selectedReg.clubId ||
      (w.ownerId ? w.ownerId.startsWith('club_') : false)
    );
    if (selectedReg.weaponId && !list.some(w => w.id === selectedReg.weaponId)) {
      const current = (weapons || []).find(w => w.id === selectedReg.weaponId);
      if (current) list.unshift(current);
    }
    return list;
  }, [weapons, selectedReg]);

  const selectedIdscWeapon = React.useMemo(() => {
    const currentId = weaponId || selectedReg?.weaponId;
    if (currentId) {
      const found = (weapons || []).find(w => w.id === currentId);
      if (found) return found;
    }
    return null;
  }, [weaponId, selectedReg?.weaponId, weapons]);

  React.useEffect(() => {
    fetch('/api/idsc/championships', { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json()).then(d => setChampionships(d.idscChampionships || [])).catch(() => setChampionships([]));
  }, [currentUser]);

  React.useEffect(() => {
    if (!championshipId) { setStages([]); return; }
    fetch(`/api/idsc/stages?championshipId=${championshipId}`, { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json()).then(d => setStages(d.idscStages || [])).catch(() => setStages([]));
  }, [championshipId, currentUser]);

  const selectedStage = stages.find(s => s.id === stageId);
  const courses = selectedStage?.courses || [];
  const selectedCourse = courses.find(c => c.id === courseId);

  const fetchRegistrations = React.useCallback(() => {
    if (!courseId) { setRegistrations([]); return; }
    setLoadingRegs(true);
    const url = `/api/idsc/registrations?courseId=${courseId}${scopeClubId ? `&clubId=${scopeClubId}` : ''}`;
    fetch(url, { headers: { 'x-user-id': currentUser?.id || '' } })
      .then(r => r.json())
      .then(d => setRegistrations(d.idscRegistrations || []))
      .catch(() => setRegistrations([]))
      .finally(() => setLoadingRegs(false));
  }, [courseId, currentUser, scopeClubId]);

  React.useEffect(() => { fetchRegistrations(); }, [fetchRegistrations]);

  const openModal = (reg: IdscEnrichedRegistration) => {
    setSelectedReg(reg);
    setError('');
    const n = selectedCourse?.targetCount || 1;
    if (reg.result?.targets && reg.result.targets.length > 0) {
      setTargets(reg.result.targets);
    } else {
      setTargets(Array.from({ length: n }, () => ({ alpha: 0, bravo: 0, charlie: 0, misses: 0, noshoot: 0 })));
    }
    setExecutionDate(reg.result?.executionDate || '');
    setExecutionTime(reg.result?.executionTime || '');
    setRawTimeInput(reg.result?.rawTimeSeconds != null ? formatIdscTime(reg.result.rawTimeSeconds) : '');
    setWeaponId(reg.weaponId || '');
    setWeaponSource((reg.weaponSource as 'propria' | 'clube') || 'propria');
  };

  const updateTarget = (idx: number, field: keyof IdscTargetResult, value: string) => {
    setTargets(prev => prev.map((t, i) => i === idx ? { ...t, [field]: Math.max(0, Number(value) || 0) } : t));
  };

  const shotsPerTarget = selectedCourse?.shotsPerTarget || 0;
  const parsedRawTime = parseIdscTime(rawTimeInput);
  const liveTotal = parsedRawTime != null ? calcIdscTotalTimeClient(parsedRawTime, targets) : null;
  const totals = targets.reduce((acc, t) => ({
    alpha: acc.alpha + (t.alpha || 0), bravo: acc.bravo + (t.bravo || 0), charlie: acc.charlie + (t.charlie || 0),
    misses: acc.misses + (t.misses || 0), noshoot: acc.noshoot + (t.noshoot || 0),
  }), { alpha: 0, bravo: 0, charlie: 0, misses: 0, noshoot: 0 });

  const handleAction = async (acao: 'salvar' | 'nao_participou' | 'desclassificar') => {
    if (!selectedReg || !currentUser) return;
    setError('');
    if (acao === 'salvar') {
      if (!executionDate) { setError('A data de execução é obrigatória.'); return; }
      if (parsedRawTime == null) { setError('Informe o tempo de execução da pista (mm:ss:cs).'); return; }
      const badRow = targets.findIndex(t => (t.alpha + t.bravo + t.charlie + t.misses + t.noshoot) !== shotsPerTarget);
      if (shotsPerTarget > 0 && badRow !== -1) {
        setError(`O Alvo ${badRow + 1} tem ${targets[badRow].alpha + targets[badRow].bravo + targets[badRow].charlie + targets[badRow].misses + targets[badRow].noshoot} tiros informados, mas a pista exige exatamente ${shotsPerTarget}.`);
        return;
      }
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/idsc/registrations/${selectedReg.id}/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
        body: JSON.stringify({
          acao,
          targets,
          rawTimeSeconds: parsedRawTime,
          executionDate: executionDate || null,
          executionTime: executionTime || null,
          weaponId: weaponId || selectedReg.weaponId || undefined,
          weaponSource: weaponSource || 'propria',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar resultado IDSC.');
      setSelectedReg(null);
      fetchRegistrations();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const statusLabel = (r: IdscEnrichedRegistration) => {
    if (!r.result || r.result.completionStatus === 'pending') return { text: 'Pendente', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    if (r.result.completionStatus === 'absent') return { text: 'Não Participou', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    if (r.result.completionStatus === 'disqualified') return { text: 'Desclassificado', cls: 'bg-red-50 text-red-700 border-red-200' };
    return { text: `${formatIdscTime(r.result.totalTimeSeconds || 0)}${r.posicao ? ` · ${r.posicao}º` : ''}`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Resultados IDSC</h3>
          <p className="text-xs text-slate-400">Menor tempo vence. Alpha: +0s · Bravo: +2s · Charlie: +5s · Miss: +10s/tiro · No-shoot: +10s por alvo.</p>
        </div>
        <Target className="w-5 h-5 text-blue-600" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Campeonato</label>
          <select value={championshipId} onChange={e => { setChampionshipId(e.target.value); setStageId(''); setCourseId(''); }}
            className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
            <option value="">Selecione...</option>
            {championships.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Etapa</label>
          <select value={stageId} onChange={e => { setStageId(e.target.value); setCourseId(''); }} disabled={!championshipId}
            className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
            <option value="">Selecione...</option>
            {stages.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Pista</label>
          <select value={courseId} onChange={e => setCourseId(e.target.value)} disabled={!stageId}
            className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-semibold">
            <option value="">Selecione...</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {loadingRegs ? (
        <p className="text-xs text-slate-400 text-center py-6">Carregando inscrições...</p>
      ) : !courseId ? (
        <p className="text-xs text-slate-400 text-center py-6">Selecione campeonato, etapa e pista para ver os inscritos.</p>
      ) : registrations.length === 0 ? (
        <div className="text-center py-8 px-4 text-slate-500 text-xs font-semibold bg-slate-50 rounded-2xl border border-dashed border-slate-200">Nenhuma inscrição nesta pista ainda.</div>
      ) : readOnly ? (
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full min-w-[560px] text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 font-mono text-[10px] uppercase">
                <th className="py-2.5 px-3 whitespace-nowrap">Pos.</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Atleta</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Clube</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Arma</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {[...registrations]
                .sort((a, b) => (a.posicao ?? Infinity) - (b.posicao ?? Infinity))
                .map(r => {
                  const st = statusLabel(r);
                  return (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-500">{r.posicao ? `${r.posicao}º` : '—'}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{r.athleteName || 'Atleta'}</td>
                      <td className="py-2.5 px-3 text-slate-500">{r.clubName || '—'}</td>
                      <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                        <div>{r.weaponModel} {r.weaponCaliber}</div>
                        <span className={`inline-block mt-0.5 text-[8.5px] px-1.5 py-0.2 rounded font-sans font-bold uppercase ${
                          r.weaponSource === 'clube' ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}>
                          {r.weaponSource === 'clube' ? 'Clube' : 'Própria'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${st.cls}`}>{st.text}</span>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {registrations.map(r => {
            const st = statusLabel(r);
            return (
              <button key={r.id} type="button" onClick={() => openModal(r)}
                className="p-3 rounded-xl text-left border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 transition cursor-pointer">
                <div className="text-xs font-bold text-slate-800 truncate">{r.athleteName || 'Atleta'}</div>
                <div className="text-[10px] text-slate-400 truncate flex items-center gap-1.5 mt-0.5">
                  <span>{r.weaponModel} {r.weaponCaliber}</span>
                  <span className={`text-[8.5px] px-1.5 py-0.2 rounded font-sans font-bold uppercase ${
                    r.weaponSource === 'clube' ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
                  }`}>
                    {r.weaponSource === 'clube' ? 'Clube' : 'Própria'}
                  </span>
                </div>
                <span className={`inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full border ${st.cls}`}>{st.text}</span>
              </button>
            );
          })}
        </div>
      )}

      {!readOnly && selectedReg && selectedCourse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-center px-5 pt-5 shrink-0">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">{selectedReg.athleteName}</h4>
                <p className="text-[11px] text-slate-500">{selectedReg.clubName} · {selectedCourse.name} · {selectedCourse.targetCount} alvos × {selectedCourse.shotsPerTarget} tiros{selectedCourse.timeLimitSeconds ? ` · limite ${selectedCourse.timeLimitSeconds}s` : ''}</p>
                <p className="text-[11px] text-slate-600 font-mono mt-1 flex items-center gap-1.5 flex-wrap">
                  <span>Arma: <strong>{selectedIdscWeapon?.model || selectedReg.weaponModel || 'N/A'} {selectedIdscWeapon?.caliber || selectedReg.weaponCaliber ? `(${selectedIdscWeapon?.caliber || selectedReg.weaponCaliber})` : ''}</strong></span>
                  <span className={`text-[9px] px-1.5 py-0.2 rounded font-sans font-bold uppercase ${
                    weaponSource === 'clube' ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-blue-100 text-blue-800 border border-blue-200'
                  }`}>
                    {weaponSource === 'clube' ? '🏛️ Arma do clube' : '👤 Arma própria'}
                  </span>
                </p>
              </div>
              <button onClick={() => setSelectedReg(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <div className="px-5 space-y-4 overflow-y-auto">
              {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}

              {/* Seção: Arma Utilizada e Origem da Arma */}
              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5 text-slate-700 font-bold text-xs">
                    <Target className="w-3.5 h-3.5 text-blue-600" />
                    <span>Arma Utilizada e Origem da Arma</span>
                  </div>
                  <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border ${
                    weaponSource === 'clube' ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-blue-100 text-blue-800 border border-blue-200'
                  }`}>
                    {weaponSource === 'clube' ? '🏛️ Arma do Clube' : '👤 Arma Própria'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">
                      Arma Utilizada {idscAthleteWeapons.length > 0 && <span className="text-slate-400 font-normal">({idscAthleteWeapons.length} disponível(is))</span>}
                    </label>
                    {idscAthleteWeapons.length > 0 ? (
                      <select
                        value={weaponId}
                        onChange={e => {
                          const newId = e.target.value;
                          setWeaponId(newId);
                          const foundW = (weapons || []).find(w => w.id === newId);
                          if (foundW) {
                            const isClub = foundW.ownerId === selectedReg.clubId || (foundW.ownerId ? foundW.ownerId.startsWith('club_') : false);
                            setWeaponSource(isClub ? 'clube' : 'propria');
                          }
                        }}
                        className="w-full bg-white border border-slate-200 outline-none p-2 rounded-xl text-xs text-slate-800 font-semibold focus:border-blue-500 font-mono transition"
                      >
                        {idscAthleteWeapons.map(w => {
                          const isClub = w.ownerId === selectedReg.clubId || (w.ownerId ? w.ownerId.startsWith('club_') : false);
                          return (
                            <option key={w.id} value={w.id}>
                              {w.model} {w.caliber ? `(${w.caliber})` : ''} — Nº {w.weaponNumber || w.serialNumber || 'S/N'} {w.sigmaNumber ? `• SIGMA: ${w.sigmaNumber}` : ''} {isClub ? '[CLUBE]' : '[PRÓPRIA]'}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <div className="bg-white border border-slate-200 p-2 rounded-xl text-xs text-slate-800 font-semibold font-mono">
                        {selectedIdscWeapon?.model || selectedReg.weaponModel || 'Arma Cadastrada'} {selectedIdscWeapon?.caliber || selectedReg.weaponCaliber ? `(${selectedIdscWeapon?.caliber || selectedReg.weaponCaliber})` : ''}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">
                      Origem da Arma (Editar) <span className="text-red-500">*</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setWeaponSource('propria')}
                        className={`py-1.5 px-2.5 text-xs font-bold rounded-xl border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                          weaponSource === 'propria'
                            ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <UserIcon className="w-3.5 h-3.5" />
                        <span>Arma própria</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeaponSource('clube')}
                        className={`py-1.5 px-2.5 text-xs font-bold rounded-xl border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                          weaponSource === 'clube'
                            ? 'bg-purple-700 border-purple-700 text-white shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Landmark className="w-3.5 h-3.5" />
                        <span>Arma do clube</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <MemberField label="Data de execução" type="date" value={executionDate} onChange={setExecutionDate} />
                <MemberField label="Hora" type="time" value={executionTime} onChange={setExecutionTime} />
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Tempo de execução (mm:ss:cs)</label>
                  <input type="text" value={rawTimeInput} onChange={e => setRawTimeInput(e.target.value)} placeholder="Ex: 00:35:01"
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs text-slate-700 font-mono font-semibold" />
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full min-w-[520px] text-center text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 font-mono text-[10px] uppercase">
                      <th className="py-2 px-2 text-left">Alvo</th>
                      <th className="py-2 px-2">Alpha</th>
                      <th className="py-2 px-2">Bravo</th>
                      <th className="py-2 px-2">Charlie</th>
                      <th className="py-2 px-2">Misses</th>
                      <th className="py-2 px-2">No-shoot</th>
                      <th className="py-2 px-2">Total tiros</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {targets.map((t, idx) => {
                      const rowTotal = t.alpha + t.bravo + t.charlie + t.misses + t.noshoot;
                      const rowBad = shotsPerTarget > 0 && rowTotal !== shotsPerTarget;
                      return (
                        <tr key={idx}>
                          <td className="py-1.5 px-2 text-left font-bold text-slate-700">Alvo {idx + 1}</td>
                          {(['alpha', 'bravo', 'charlie', 'misses', 'noshoot'] as const).map(field => (
                            <td key={field} className="py-1.5 px-2">
                              <input type="number" min={0} value={t[field]} onChange={e => updateTarget(idx, field, e.target.value)}
                                className="w-14 text-center bg-slate-50 border border-slate-200 rounded-lg p-1 outline-none focus:border-blue-400" />
                            </td>
                          ))}
                          <td className={`py-1.5 px-2 font-mono font-bold ${rowBad ? 'text-red-600' : 'text-slate-700'}`}>{rowTotal}</td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-50 font-bold text-slate-700">
                      <td className="py-1.5 px-2 text-left">Totais</td>
                      <td className="py-1.5 px-2">{totals.alpha}</td>
                      <td className="py-1.5 px-2">{totals.bravo}</td>
                      <td className="py-1.5 px-2">{totals.charlie}</td>
                      <td className="py-1.5 px-2">{totals.misses}</td>
                      <td className="py-1.5 px-2">{totals.noshoot}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800">Tempo total</span>
                <span className="text-lg font-mono font-extrabold text-emerald-700">{liveTotal != null ? formatIdscTime(liveTotal) : '--:--:--'}</span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 px-5 pb-5 pt-2 border-t border-slate-100 shrink-0">
              <button onClick={() => setSelectedReg(null)} className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer">Fechar</button>
              <button onClick={() => handleAction('desclassificar')} disabled={saving} className="px-4 py-2 text-xs font-bold text-white bg-slate-500 hover:bg-slate-600 rounded-xl cursor-pointer">Desclassificar</button>
              <button onClick={() => handleAction('nao_participou')} disabled={saving} className="px-4 py-2 text-xs font-bold text-white bg-red-500 hover:bg-red-600 rounded-xl cursor-pointer">Não Participou</button>
              <button onClick={() => handleAction('salvar')} disabled={saving} className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-350 rounded-xl cursor-pointer flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4" /> {saving ? 'Salvando...' : 'Salvar resultados'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// MunicoesManagerPanel — Painel do Módulo de Munições (Entrada NF, Estoque, Ponta, Alocar)
// =============================================================================
interface MunicoesManagerPanelProps {
  currentUser: User | null;
  weaponLookupOptions: WeaponLookupOption[];
  onAddWeaponLookup: (kind: string, label: string) => Promise<{ error?: string }>;
  onRefreshData?: () => Promise<void>;
}

function MunicoesManagerPanel({ currentUser, weaponLookupOptions, onAddWeaponLookup, onRefreshData }: MunicoesManagerPanelProps) {
  const [subTab, setSubTab] = useState<'entrada_nf' | 'estoque_recarga' | 'ponta_reciclado' | 'alocar_municoes'>('entrada_nf');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Overview data
  const [caliberStocks, setCaliberStocks] = useState<AmmoCaliberStock[]>([]);
  const [invoices, setInvoices] = useState<AmmoInvoice[]>([]);
  const [productions, setProductions] = useState<AmmoProduction[]>([]);
  const [recycledList, setRecycledList] = useState<AmmoRecycled[]>([]);
  const [recycledMap, setRecycledMap] = useState<Record<string, number>>({});
  const [allocations, setAllocations] = useState<AmmoAthleteAllocation[]>([]);

  // Inline "Cadastrar Novo Calibre" modal
  const [showNewCaliberModal, setShowNewCaliberModal] = useState(false);
  const [newCaliberInput, setNewCaliberInput] = useState('');
  const [savingCaliber, setSavingCaliber] = useState(false);
  const [caliberCallback, setCaliberCallback] = useState<((cal: string) => void) | null>(null);

  // 1. Entrada NF Form State
  const [nfNumber, setNfNumber] = useState('');
  const [nfSupplier, setNfSupplier] = useState('');
  const [nfDate, setNfDate] = useState(new Date().toISOString().split('T')[0]);
  const [nfItems, setNfItems] = useState<Array<{ productType: 'espoleta' | 'polvora' | 'ponta' | 'ponta_nova' | 'ponta_reciclada' | 'municao_nova'; unitMeasure: 'un' | 'kg' | 'g'; caliber: string; quantity: string; unitPrice: string }>>([
    { productType: 'municao_nova', unitMeasure: 'un', caliber: '', quantity: '100', unitPrice: '0.00' }
  ]);
  const [savingNf, setSavingNf] = useState(false);

  // 2. Estoque/Recarga State
  const [initStockCaliber, setInitStockCaliber] = useState('');
  const [initStockQty, setInitStockQty] = useState('');
  const [savingInitStock, setSavingInitStock] = useState(false);

  const [prodCaliber, setProdCaliber] = useState('');
  const [prodQty, setProdQty] = useState('');
  const [prodDate, setProdDate] = useState(new Date().toISOString().split('T')[0]);
  const [savingProd, setSavingProd] = useState(false);

  // 3. Ponta/Reciclado State
  const [recCaliber, setRecCaliber] = useState('');
  const [recQty, setRecQty] = useState('');
  const [recDate, setRecDate] = useState(new Date().toISOString().split('T')[0]);
  const [savingRec, setSavingRec] = useState(false);

  // 4. Atribuir Munições State
  const [athleteQuery, setAthleteQuery] = useState('');
  const [searchingAthletes, setSearchingAthletes] = useState(false);
  const [foundAthletes, setFoundAthletes] = useState<Array<{ id: string; fullName: string; cpf?: string; crNumber?: string; ammoBalances?: Array<{ caliber: string; balance: number }> }>>([]);
  const [selectedAthlete, setSelectedAthlete] = useState<{ id: string; fullName: string; cpf?: string; crNumber?: string; ammoBalances?: Array<{ caliber: string; balance: number }> } | null>(null);
  const [allocDate, setAllocDate] = useState(new Date().toISOString().split('T')[0]);
  const [allocNotes, setAllocNotes] = useState('');
  const [allocItems, setAllocItems] = useState<Array<{ caliber: string; quantity: string }>>([
    { caliber: '', quantity: '50' }
  ]);
  const [savingAlloc, setSavingAlloc] = useState(false);
  const [editingAllocId, setEditingAllocId] = useState<string | null>(null);

  // Edit states for all ammo entries
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editingRecId, setEditingRecId] = useState<string | null>(null);

  // Fetch overview data
  const loadAmmoOverview = async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const r = await fetch('/api/ammo/overview', {
        headers: { 'x-user-id': currentUser.id }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao carregar munições');
      setCaliberStocks(data.caliberStocks || []);
      setInvoices(data.invoices || []);
      setProductions(data.productions || []);
      setRecycledList(data.recycledList || []);
      setRecycledMap(data.recycledMap || {});
      setAllocations(data.allocations || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAmmoOverview();
  }, [currentUser]);

  // Available calibers list from weaponLookupOptions
  const calibers = weaponLookupOptions.filter(o => o.kind === 'calibre').map(o => o.label);

  const handleOpenCaliberModal = (onCreated?: (cal: string) => void) => {
    setNewCaliberInput('');
    setCaliberCallback(() => onCreated || null);
    setShowNewCaliberModal(true);
  };

  const handleCreateCaliberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCaliberInput.trim()) return;
    setSavingCaliber(true);
    const result = await onAddWeaponLookup('calibre', newCaliberInput.trim());
    setSavingCaliber(false);
    if (result.error) {
      alert(result.error);
    } else {
      const created = newCaliberInput.trim();
      setShowNewCaliberModal(false);
      if (caliberCallback) {
        caliberCallback(created);
      }
      loadAmmoOverview();
    }
  };

  // 1. Submit NF Entry (Create or Update)
  const handleNfSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (nfItems.some(i => !i.caliber || !i.quantity || Number(i.quantity) <= 0)) {
      setError('Preencha o calibre e a quantidade de todos os produtos da NF.');
      return;
    }
    setSavingNf(true);
    try {
      const isEditing = Boolean(editingInvoiceId);
      const url = isEditing ? `/api/ammo/invoices/${editingInvoiceId}` : '/api/ammo/invoices';
      const method = isEditing ? 'PUT' : 'POST';

      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          invoiceNumber: nfNumber,
          supplier: nfSupplier,
          date: nfDate,
          items: nfItems.map(i => ({
            productType: i.productType,
            unitMeasure: i.unitMeasure || 'un',
            caliber: i.caliber,
            quantity: Number(i.quantity),
            unitPrice: Number(i.unitPrice) || 0
          }))
        })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao salvar Nota Fiscal');
      setSuccess(isEditing ? `✅ ${data.message}` : `✅ Nota Fiscal registrada com sucesso! Total: R$ ${(data.totalInvoiceAmount || 0).toFixed(2)}.`);
      setEditingInvoiceId(null);
      setNfNumber('');
      setNfSupplier('');
      setNfItems([{ productType: 'municao_nova', unitMeasure: 'un', caliber: '', quantity: '100', unitPrice: '0.00' }]);
      await loadAmmoOverview();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingNf(false);
    }
  };

  const startEditingInvoice = (inv: AmmoInvoice) => {
    setEditingInvoiceId(inv.id);
    setNfNumber(inv.invoiceNumber || '');
    setNfSupplier(inv.supplier || '');
    setNfDate(inv.date ? inv.date.split('T')[0] : new Date().toISOString().split('T')[0]);
    if (inv.items && inv.items.length > 0) {
      setNfItems(inv.items.map(i => ({
        productType: i.productType,
        unitMeasure: (i.unitMeasure as any) || 'un',
        caliber: i.caliber,
        quantity: String(i.quantity),
        unitPrice: String(i.unitPrice)
      })));
    } else {
      setNfItems([{ productType: 'municao_nova', unitMeasure: 'un', caliber: '', quantity: '100', unitPrice: '0.00' }]);
    }
    setError(''); setSuccess('');
  };

  const cancelEditingInvoice = () => {
    setEditingInvoiceId(null);
    setNfNumber('');
    setNfSupplier('');
    setNfDate(new Date().toISOString().split('T')[0]);
    setNfItems([{ productType: 'municao_nova', unitMeasure: 'un', caliber: '', quantity: '100', unitPrice: '0.00' }]);
  };

  const handleDeleteInvoice = async (id: string, num?: string) => {
    if (!window.confirm(`Deseja realmente excluir a Nota Fiscal ${num ? `Nº ${num}` : ''}?`)) return;
    setError(''); setSuccess('');
    try {
      const r = await fetch(`/api/ammo/invoices/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao excluir Nota Fiscal');
      setSuccess(`✅ ${data.message}`);
      if (editingInvoiceId === id) cancelEditingInvoice();
      await loadAmmoOverview();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  // 2a. Submit Initial Stock
  const handleInitStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!initStockCaliber || !initStockQty) {
      setError('Selecione o calibre e a quantidade inicial.');
      return;
    }
    setSavingInitStock(true);
    try {
      const r = await fetch('/api/ammo/initial-stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({ caliber: initStockCaliber, initialStock: Number(initStockQty) })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao definir estoque inicial');
      setSuccess(data.message);
      setInitStockCaliber('');
      setInitStockQty('');
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingInitStock(false);
    }
  };

  // 2b. Submit Production/Reloading (Create or Update)
  const handleProductionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!prodCaliber || !prodQty || !prodDate) {
      setError('Preencha a data, o calibre e a quantidade produzida.');
      return;
    }
    setSavingProd(true);
    try {
      const isEditing = Boolean(editingProdId);
      const url = isEditing ? `/api/ammo/production/${editingProdId}` : '/api/ammo/production';
      const method = isEditing ? 'PUT' : 'POST';

      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({ caliber: prodCaliber, quantity: Number(prodQty), date: prodDate })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao salvar produção');
      setSuccess(`✅ ${data.message}`);
      setEditingProdId(null);
      setProdCaliber('');
      setProdQty('');
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingProd(false);
    }
  };

  const startEditingProduction = (p: AmmoProduction) => {
    setEditingProdId(p.id);
    setProdDate(p.date ? p.date.split('T')[0] : new Date().toISOString().split('T')[0]);
    setProdCaliber(p.caliber);
    setProdQty(String(p.quantity));
    setError(''); setSuccess('');
  };

  const cancelEditingProduction = () => {
    setEditingProdId(null);
    setProdCaliber('');
    setProdQty('');
  };

  const handleDeleteProduction = async (id: string, caliber: string) => {
    if (!window.confirm(`Deseja realmente excluir este registro de produção de recarga (${caliber})?`)) return;
    setError(''); setSuccess('');
    try {
      const r = await fetch(`/api/ammo/production/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao excluir produção');
      setSuccess(`✅ ${data.message}`);
      if (editingProdId === id) cancelEditingProduction();
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    }
  };

  // 3. Submit Recycled (Create or Update)
  const handleRecycledSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!recCaliber || !recQty || !recDate) {
      setError('Preencha a data, o calibre e a quantidade de pontas recicladas.');
      return;
    }
    setSavingRec(true);
    try {
      const isEditing = Boolean(editingRecId);
      const url = isEditing ? `/api/ammo/recycled/${editingRecId}` : '/api/ammo/recycled';
      const method = isEditing ? 'PUT' : 'POST';

      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({ caliber: recCaliber, quantity: Number(recQty), date: recDate })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao salvar reciclado');
      setSuccess(`✅ ${data.message}`);
      setEditingRecId(null);
      setRecCaliber('');
      setRecQty('');
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingRec(false);
    }
  };

  const startEditingRecycled = (rRow: AmmoRecycled) => {
    setEditingRecId(rRow.id);
    setRecDate(rRow.date ? rRow.date.split('T')[0] : new Date().toISOString().split('T')[0]);
    setRecCaliber(rRow.caliber);
    setRecQty(String(rRow.quantity));
    setError(''); setSuccess('');
  };

  const cancelEditingRecycled = () => {
    setEditingRecId(null);
    setRecCaliber('');
    setRecQty('');
  };

  const handleDeleteRecycled = async (id: string, caliber: string) => {
    if (!window.confirm(`Deseja realmente excluir este lançamento de pontas recicladas (${caliber})?`)) return;
    setError(''); setSuccess('');
    try {
      const r = await fetch(`/api/ammo/recycled/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao excluir reciclado');
      setSuccess(`✅ ${data.message}`);
      if (editingRecId === id) cancelEditingRecycled();
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    }
  };

  // Athlete search for allocation
  const handleSearchAthlete = async (q: string) => {
    setAthleteQuery(q);
    if (!q || q.length < 3) {
      setFoundAthletes([]);
      return;
    }
    setSearchingAthletes(true);
    try {
      const r = await fetch(`/api/members/search?q=${encodeURIComponent(q)}`, {
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const d = await r.json();
      setFoundAthletes(d.members || []);
    } catch (e) {
      console.error(e);
    } finally {
      setSearchingAthletes(false);
    }
  };

  // 4. Submit / Edit Allocation
  const handleAllocationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!selectedAthlete) {
      setError('Selecione o atleta que receberá as munições.');
      return;
    }
    if (allocItems.some(i => !i.caliber || !i.quantity || Number(i.quantity) <= 0)) {
      setError('Preencha o calibre e a quantidade de todas as linhas de munição.');
      return;
    }
    setSavingAlloc(true);
    try {
      const isEditing = Boolean(editingAllocId);
      const url = isEditing ? `/api/ammo/allocations/${editingAllocId}` : '/api/ammo/allocations';
      const method = isEditing ? 'PUT' : 'POST';

      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          userId: selectedAthlete.id,
          date: allocDate,
          notes: allocNotes,
          items: allocItems.map(i => ({ caliber: i.caliber, quantity: Number(i.quantity) }))
        })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao processar atribuição de munições');
      setSuccess(`✅ ${data.message}`);
      setEditingAllocId(null);
      setSelectedAthlete(null);
      setAthleteQuery('');
      setFoundAthletes([]);
      setAllocNotes('');
      setAllocItems([{ caliber: '', quantity: '50' }]);
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingAlloc(false);
    }
  };

  const handleDeleteAllocation = async (allocId: string, athleteName: string) => {
    if (!window.confirm(`Tem certeza que deseja excluir esta atribuição de munições para ${athleteName}? O saldo do atleta será ajustado.`)) return;
    setError(''); setSuccess('');
    try {
      const r = await fetch(`/api/ammo/allocations/${allocId}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao excluir atribuição');
      setSuccess(`✅ ${data.message}`);
      if (editingAllocId === allocId) {
        setEditingAllocId(null);
        setSelectedAthlete(null);
        setAthleteQuery('');
        setAllocItems([{ caliber: '', quantity: '50' }]);
      }
      await loadAmmoOverview();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const startEditingAllocation = (al: AmmoAthleteAllocation) => {
    setEditingAllocId(al.id);
    setSelectedAthlete({ id: al.userId, fullName: al.athleteName || 'Atleta', cpf: al.athleteCpf });
    setAllocDate(al.date ? al.date.split('T')[0] : new Date().toISOString().split('T')[0]);
    setAllocNotes(al.notes || '');
    if (al.items && al.items.length > 0) {
      setAllocItems(al.items.map(i => ({ caliber: i.caliber, quantity: String(i.quantity) })));
    } else {
      setAllocItems([{ caliber: '', quantity: '50' }]);
    }
    setError('');
    setSuccess('');
  };

  const cancelEditingAllocation = () => {
    setEditingAllocId(null);
    setSelectedAthlete(null);
    setAthleteQuery('');
    setFoundAthletes([]);
    setAllocNotes('');
    setAllocItems([{ caliber: '', quantity: '50' }]);
  };

  // Compute invoice total
  const totalNfAmount = nfItems.reduce((acc, item) => {
    const q = Number(item.quantity) || 0;
    const u = Number(item.unitPrice) || 0;
    return acc + (q * u);
  }, 0);

  return (
    <div className="space-y-6 text-slate-800 text-left">
      {/* Module Title Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col sm:flex-row justify-between sm:items-center gap-4">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-lg flex items-center gap-2">
            <Disc className="w-5 h-5 text-blue-600" />
            Gestão de Munições & Recarga do Clube
          </h3>
          <p className="text-xs text-slate-400">Controle de Notas Fiscais de insumos, estoque principal, produção de pontas recicladas e alocação para atletas.</p>
        </div>
        <button
          onClick={loadAmmoOverview}
          className="text-xs text-blue-600 font-bold bg-blue-50 hover:bg-blue-100 px-3 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 self-start sm:self-center"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Atualizar Dados
        </button>
      </div>

      {/* Subtabs Menu Bar */}
      <div className="flex bg-slate-100 p-1.5 rounded-2xl overflow-x-auto gap-1 border border-slate-200">
        <button
          type="button"
          onClick={() => { setSubTab('entrada_nf'); setError(''); setSuccess(''); }}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition duration-150 whitespace-nowrap cursor-pointer ${subTab === 'entrada_nf' ? 'bg-white text-blue-700 shadow-sm border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
        >
          📄 Entrada NF
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('estoque_recarga'); setError(''); setSuccess(''); }}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition duration-150 whitespace-nowrap cursor-pointer ${subTab === 'estoque_recarga' ? 'bg-white text-blue-700 shadow-sm border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
        >
          📦 Estoque / Recarga
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('ponta_reciclado'); setError(''); setSuccess(''); }}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition duration-150 whitespace-nowrap cursor-pointer ${subTab === 'ponta_reciclado' ? 'bg-white text-blue-700 shadow-sm border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
        >
          ♻️ Ponta / Reciclado
        </button>
        <button
          type="button"
          onClick={() => { setSubTab('alocar_municoes'); setError(''); setSuccess(''); }}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition duration-150 whitespace-nowrap cursor-pointer ${subTab === 'alocar_municoes' ? 'bg-white text-blue-700 shadow-sm border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
        >
          🎯 Atribuir Munições ao atleta
        </button>
      </div>

      {/* Global Alerts */}
      {success && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl text-xs font-bold flex items-center gap-2">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
          {success}
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
          {error}
        </div>
      )}

      {/* Modal: Cadastrar Novo Calibre Inline */}
      {showNewCaliberModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h4 className="font-bold text-slate-900 text-sm">Cadastrar Novo Calibre</h4>
              <button onClick={() => setShowNewCaliberModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCaliberSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-500 uppercase block">Nome do Calibre</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: 9mm Luger, 380 Auto, 38 SPL, 12 GA..."
                  value={newCaliberInput}
                  onChange={e => setNewCaliberInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs outline-none focus:border-blue-500 font-semibold"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCaliberModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCaliber || !newCaliberInput.trim()}
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-60 cursor-pointer"
                >
                  {savingCaliber ? 'Salvando...' : 'Salvar Calibre'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUBTAB 1: ENTRADA NF */}
      {subTab === 'entrada_nf' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
            <div className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row justify-between sm:items-start gap-2">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-sm">
                  {editingInvoiceId ? 'Editar Registro de Nota Fiscal' : 'Registro de Entrada de Nota Fiscal (Insumos / Munição Nova)'}
                </h4>
                <p className="text-xs text-slate-400">Adicione os produtos constantes na Nota Fiscal. Se o produto for "Munição nova", a quantidade entra automaticamente no estoque principal do clube.</p>
              </div>
              {editingInvoiceId && (
                <button
                  type="button"
                  onClick={cancelEditingInvoice}
                  className="text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl cursor-pointer shrink-0"
                >
                  Cancelar Edição
                </button>
              )}
            </div>

            <form onSubmit={handleNfSubmit} className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Número da NF</label>
                  <input
                    type="text"
                    placeholder="Ex: NF-104928"
                    value={nfNumber}
                    onChange={e => setNfNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Fornecedor / Razão Social</label>
                  <input
                    type="text"
                    placeholder="Ex: CBC / Taurus / Imbel / Ammunition Co"
                    value={nfSupplier}
                    onChange={e => setNfSupplier(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Data da Nota</label>
                  <input
                    type="date"
                    required
                    value={nfDate}
                    onChange={e => setNfDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Items List */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex justify-between items-center">
                  <h5 className="font-bold text-xs text-slate-800 uppercase tracking-wider">Itens / Produtos da Nota Fiscal</h5>
                  <button
                    type="button"
                    onClick={() => handleOpenCaliberModal()}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                  >
                    + Cadastrar Novo Calibre
                  </button>
                </div>

                <div className="space-y-3">
                  {nfItems.map((item, idx) => {
                    const rowTotal = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                    return (
                      <div key={idx} className="bg-slate-50 border border-slate-200 p-4 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-3 space-y-1">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block">Produto</label>
                          <select
                            value={item.productType}
                            onChange={e => {
                              const newItems = [...nfItems];
                              newItems[idx].productType = e.target.value as any;
                              setNfItems(newItems);
                            }}
                            className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-semibold outline-none"
                          >
                            <option value="espoleta">Espoleta</option>
                            <option value="polvora">Pólvora</option>
                            <option value="ponta_nova">Ponta / Projétil Nova</option>
                            <option value="ponta_reciclada">Ponta / Projétil Reciclada</option>
                            <option value="municao_nova">Munição nova ⭐ (Soma no estoque)</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block">Unidade de Medida</label>
                          <select
                            value={item.unitMeasure || 'un'}
                            onChange={e => {
                              const newItems = [...nfItems];
                              newItems[idx].unitMeasure = e.target.value as any;
                              setNfItems(newItems);
                            }}
                            className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-semibold outline-none"
                          >
                            <option value="un">Unitário (un)</option>
                            <option value="kg">Kilo (kg)</option>
                            <option value="g">Grama (g)</option>
                          </select>
                        </div>

                        <div className="sm:col-span-3 space-y-1">
                          <div className="flex justify-between items-center">
                            <label className="text-[10px] font-bold text-slate-500 uppercase block">Calibre</label>
                          </div>
                          <select
                            value={item.caliber}
                            onChange={e => {
                              const newItems = [...nfItems];
                              newItems[idx].caliber = e.target.value;
                              setNfItems(newItems);
                            }}
                            className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-semibold outline-none"
                          >
                            <option value="">Selecione o calibre...</option>
                            {calibers.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>

                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade ({item.unitMeasure || 'un'})</label>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={e => {
                              const newItems = [...nfItems];
                              newItems[idx].quantity = e.target.value;
                              setNfItems(newItems);
                            }}
                            className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-mono font-semibold text-center outline-none"
                          />
                        </div>

                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block">Valor Unit (R$)</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.unitPrice}
                            onChange={e => {
                              const newItems = [...nfItems];
                              newItems[idx].unitPrice = e.target.value;
                              setNfItems(newItems);
                            }}
                            className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-mono font-semibold text-center outline-none"
                          />
                        </div>

                        <div className="sm:col-span-12 flex items-center justify-between sm:justify-end gap-2 pt-1 border-t border-slate-100">
                          <div className="text-right">
                            <span className="text-[9px] text-slate-400 block uppercase font-mono">Total Linha</span>
                            <span className="text-xs font-bold text-slate-900 font-mono">R$ {rowTotal.toFixed(2)}</span>
                          </div>

                          {nfItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setNfItems(nfItems.filter((_, i) => i !== idx));
                              }}
                              className="p-2 text-slate-400 hover:text-red-500 transition cursor-pointer"
                              title="Remover linha"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-between items-center pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNfItems([...nfItems, { productType: 'municao_nova', unitMeasure: 'un', caliber: '', quantity: '100', unitPrice: '0.00' }]);
                    }}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 px-3 py-2 rounded-xl transition cursor-pointer"
                  >
                    + Adicionar Outro Produto
                  </button>

                  <div className="bg-slate-900 text-white px-5 py-2.5 rounded-xl font-mono text-right shadow-sm">
                    <span className="text-[10px] text-slate-400 uppercase block">Total da Nota Fiscal</span>
                    <span className="text-base font-bold text-emerald-400">R$ {totalNfAmount.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={savingNf}
                  className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                >
                  {savingNf ? 'Salvando...' : editingInvoiceId ? 'Atualizar Nota Fiscal' : 'Registrar Entrada da Nota Fiscal'}
                </button>
              </div>
            </form>
          </div>

          {/* History of Invoices */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
            <h4 className="font-display font-bold text-slate-900 text-sm">Histórico de Notas Fiscais Registradas ({invoices.length})</h4>
            {invoices.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhuma Nota Fiscal cadastrada ainda.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {invoices.map(inv => (
                  <div key={inv.id} className="py-3 space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <div>
                        <span className="font-bold text-slate-900">{inv.invoiceNumber ? `NF Nº ${inv.invoiceNumber}` : 'Sem nº de NF'}</span>
                        <span className="text-slate-500 ml-2">• Fornecedor: {inv.supplier || 'Não informado'}</span>
                        <span className="text-slate-400 ml-2 font-mono">• {new Date(inv.date).toLocaleDateString('pt-BR')}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-bold font-mono text-emerald-600">R$ {inv.totalAmount.toFixed(2)}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditingInvoice(inv)}
                            className="text-[11px] text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 font-bold px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1"
                            title="Editar Nota Fiscal"
                          >
                            <Pencil className="w-3 h-3" /> Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteInvoice(inv.id, inv.invoiceNumber)}
                            className="text-[11px] text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 font-bold px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1"
                            title="Excluir Nota Fiscal"
                          >
                            <Trash2 className="w-3 h-3" /> Excluir
                          </button>
                        </div>
                      </div>
                    </div>

                    {inv.items && inv.items.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {inv.items.map((it, idx) => {
                          const prodLabel = it.productType === 'espoleta' ? 'Espoleta'
                            : it.productType === 'polvora' ? 'Pólvora'
                            : it.productType === 'ponta_reciclada' ? 'Ponta/Projétil Reciclada'
                            : it.productType === 'ponta_nova' || it.productType === 'ponta' ? 'Ponta/Projétil Nova'
                            : 'Munição nova';
                          const unitLabel = it.unitMeasure || 'un';

                          return (
                            <span key={idx} className={`text-[10px] px-2 py-1 rounded-lg border font-mono ${it.productType === 'municao_nova' ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                              {prodLabel}: {it.quantity} {unitLabel} ({it.caliber})
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: ESTOQUE / RECARGA */}
      {subTab === 'estoque_recarga' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
            <div className="pb-3 border-b border-slate-100 flex justify-between items-center">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-sm">Estoque Principal de Munições do Clube (por Calibre)</h4>
                <p className="text-xs text-slate-400">Saldo atualizado com base no Estoque Inicial + Entrada NF (Munição Nova) + Recargas do Clube - Munições Alocadas para Atletas.</p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenCaliberModal()}
                className="text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition cursor-pointer"
              >
                + Cadastrar Calibre
              </button>
            </div>

            <div className="overflow-x-auto text-xs text-slate-700">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 font-mono text-[10px] text-slate-400 uppercase">
                    <th className="py-2.5 px-2">Calibre</th>
                    <th className="py-2.5 px-2 text-center">Estoque Inicial</th>
                    <th className="py-2.5 px-2 text-center">Entrada NF (Nova)</th>
                    <th className="py-2.5 px-2 text-center">Produção / Recarga</th>
                    <th className="py-2.5 px-2 text-center">Alocado Atletas</th>
                    <th className="py-2.5 px-2 text-right">Saldo Atual Clube</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {caliberStocks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400 text-xs">Nenhum calibre cadastrado no sistema ainda.</td>
                    </tr>
                  ) : (
                    caliberStocks.map(cs => (
                      <tr key={cs.id} className="hover:bg-slate-50 transition">
                        <td className="py-3 px-2 font-bold text-slate-900">{cs.caliber}</td>
                        <td className="py-3 px-2 text-center font-mono">
                          {cs.hasInitialStockSet ? (
                            <span className="font-semibold text-slate-700">{cs.initialStock} un</span>
                          ) : (
                            <span className="text-[10px] text-amber-600 bg-amber-50 font-bold px-2 py-0.5 rounded-full">Pendente</span>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center font-mono text-slate-600">+{cs.totalNfNewAmmo} un</td>
                        <td className="py-3 px-2 text-center font-mono text-slate-600">+{cs.totalProduction} un</td>
                        <td className="py-3 px-2 text-center font-mono text-slate-600">-{cs.totalAllocated} un</td>
                        <td className="py-3 px-2 text-right font-mono">
                          <span className={`text-xs font-bold px-2.5 py-1 rounded-lg ${cs.currentStock > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
                            {cs.currentStock} un
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* Form: Estoque Inicial */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
              <h4 className="font-display font-bold text-slate-900 text-sm">1. Definir Estoque Inicial (Uma Única Vez)</h4>
              <p className="text-xs text-slate-400">Oferece a opção para cadastrar o estoque inicial daquele calibre no clube.</p>

              <form onSubmit={handleInitStockSubmit} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Calibre</label>
                  <select
                    value={initStockCaliber}
                    onChange={e => setInitStockCaliber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  >
                    <option value="">Selecione o calibre...</option>
                    {caliberStocks.map(c => (
                      <option key={c.caliber} value={c.caliber}>
                        {c.caliber} {c.hasInitialStockSet ? '(Inicial Já Definito)' : '(Pendente de Inicial)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade do Estoque Inicial</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Ex: 5000"
                    value={initStockQty}
                    onChange={e => setInitStockQty(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-mono font-semibold outline-none focus:border-blue-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingInitStock}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs py-3 rounded-xl font-bold transition shadow-sm cursor-pointer"
                >
                  {savingInitStock ? 'Salvando...' : 'Cadastrar Estoque Inicial'}
                </button>
              </form>
            </div>

            {/* Form: Produção / Recarga Interna */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
              <div className="pb-2 border-b border-slate-100 flex justify-between items-center">
                <h4 className="font-display font-bold text-slate-900 text-sm">
                  {editingProdId ? 'Editar Produção / Recarga' : '2. Entrada de Produção / Recarga de Munições'}
                </h4>
                {editingProdId && (
                  <button
                    type="button"
                    onClick={cancelEditingProduction}
                    className="text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">Registra a quantidade de munição recarregada ou produzida pelo clube para somar ao estoque.</p>

              <form onSubmit={handleProductionSubmit} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Data da Produção</label>
                  <input
                    type="date"
                    required
                    value={prodDate}
                    onChange={e => setProdDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Calibre</label>
                    <button type="button" onClick={() => handleOpenCaliberModal(c => setProdCaliber(c))} className="text-[10px] font-bold text-blue-600 cursor-pointer">+ Novo</button>
                  </div>
                  <select
                    value={prodCaliber}
                    onChange={e => setProdCaliber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  >
                    <option value="">Selecione o calibre...</option>
                    {calibers.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade Produzida (unidades)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Ex: 1000"
                    value={prodQty}
                    onChange={e => setProdQty(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-mono font-semibold outline-none focus:border-blue-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingProd}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs py-3 rounded-xl font-bold transition shadow-sm cursor-pointer"
                >
                  {savingProd ? 'Salvando...' : editingProdId ? 'Atualizar Produção' : 'Registrar Produção de Munição'}
                </button>
              </form>
            </div>
          </div>

          {/* Productions History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
            <h4 className="font-display font-bold text-slate-900 text-sm">Histórico de Produção / Recargas Registradas ({productions.length})</h4>
            {productions.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhum lote de recarga cadastrado ainda.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {productions.map(p => (
                  <div key={p.id} className="py-2.5 flex justify-between items-center">
                    <div>
                      <span className="font-bold text-slate-900">{p.caliber}</span>
                      <span className="text-slate-400 ml-2 font-mono">• Data: {new Date(p.date).toLocaleDateString('pt-BR')}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold font-mono text-emerald-600">+{p.quantity} un produzidas</span>
                      <button
                        type="button"
                        onClick={() => startEditingProduction(p)}
                        className="text-[11px] text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 font-bold px-2 py-0.5 rounded transition cursor-pointer flex items-center gap-1"
                        title="Editar produção"
                      >
                        <Pencil className="w-3 h-3" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduction(p.id, p.caliber)}
                        className="text-[11px] text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 font-bold px-2 py-0.5 rounded transition cursor-pointer flex items-center gap-1"
                        title="Excluir produção"
                      >
                        <Trash2 className="w-3 h-3" /> Excluir
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: PONTA / RECICLADO */}
      {subTab === 'ponta_reciclado' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {/* Form */}
            <div className="sm:col-span-1 bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
              <div className="pb-2 border-b border-slate-100 flex justify-between items-center">
                <h4 className="font-display font-bold text-slate-900 text-sm">
                  {editingRecId ? 'Editar Registro de Pontas Recicladas' : 'Registrar Produção de Pontas / Projéteis Reciclados'}
                </h4>
                {editingRecId && (
                  <button
                    type="button"
                    onClick={cancelEditingRecycled}
                    className="text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">Lance a quantidade de pontas/projéteis reciclados pelo estande.</p>

              <form onSubmit={handleRecycledSubmit} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Data</label>
                  <input
                    type="date"
                    required
                    value={recDate}
                    onChange={e => setRecDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Calibre</label>
                    <button type="button" onClick={() => handleOpenCaliberModal(c => setRecCaliber(c))} className="text-[10px] font-bold text-blue-600 cursor-pointer">+ Novo</button>
                  </div>
                  <select
                    value={recCaliber}
                    onChange={e => setRecCaliber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  >
                    <option value="">Selecione o calibre...</option>
                    {calibers.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade Produzida</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Ex: 500"
                    value={recQty}
                    onChange={e => setRecQty(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-mono font-semibold outline-none focus:border-blue-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingRec}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs py-3 rounded-xl font-bold transition shadow-sm cursor-pointer"
                >
                  {savingRec ? 'Salvando...' : editingRecId ? 'Atualizar Reciclado' : 'Salvar Registro de Reciclado'}
                </button>
              </form>
            </div>

            {/* Totals & History */}
            <div className="sm:col-span-2 space-y-6">
              {/* Totals per Caliber cards */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 shadow-xs">
                <h4 className="font-display font-bold text-slate-900 text-sm">Consolidado Reciclado por Calibre</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {Object.keys(recycledMap).length === 0 ? (
                    <p className="text-xs text-slate-400 sm:col-span-3">Nenhum registro de ponta reciclada efetuado ainda.</p>
                  ) : (
                    Object.entries(recycledMap).map(([cal, total]) => (
                      <div key={cal} className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <span className="text-[10px] text-slate-400 uppercase font-mono block">{cal}</span>
                        <span className="text-base font-bold text-slate-900 font-mono">{total} un</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* History table */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
                <h4 className="font-display font-bold text-slate-900 text-sm">Lançamentos Recentes ({recycledList.length})</h4>
                {recycledList.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum lançamento.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {recycledList.map(r => (
                      <div key={r.id} className="py-2.5 flex justify-between items-center">
                        <div>
                          <span className="font-bold text-slate-900">{r.caliber}</span>
                          <span className="text-slate-400 ml-2 font-mono">• Data: {new Date(r.date).toLocaleDateString('pt-BR')}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold font-mono text-blue-600">+{r.quantity} un</span>
                          <button
                            type="button"
                            onClick={() => startEditingRecycled(r)}
                            className="text-[11px] text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 font-bold px-2 py-0.5 rounded transition cursor-pointer flex items-center gap-1"
                            title="Editar reciclado"
                          >
                            <Pencil className="w-3 h-3" /> Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecycled(r.id, r.caliber)}
                            className="text-[11px] text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 font-bold px-2 py-0.5 rounded transition cursor-pointer flex items-center gap-1"
                            title="Excluir reciclado"
                          >
                            <Trash2 className="w-3 h-3" /> Excluir
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: ATRIBUIR MUNIÇÕES AO ATLETA */}
      {subTab === 'alocar_municoes' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
            <div className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row justify-between sm:items-start gap-2">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-sm">
                  {editingAllocId ? 'Editar Atribuição de Munições do Clube' : 'Atribuir Munições do clube para o atleta'}
                </h4>
                <p className="text-xs text-slate-400">Ao salvar, a quantidade é deduzida do estoque principal do clube e transferida para o saldo individual do atleta. Quando o atleta registrar treinos do clube, o saldo diminui automaticamente.</p>
              </div>
              {editingAllocId && (
                <button
                  type="button"
                  onClick={cancelEditingAllocation}
                  className="text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl cursor-pointer shrink-0"
                >
                  Cancelar Edição
                </button>
              )}
            </div>

            <form onSubmit={handleAllocationSubmit} className="space-y-6">
              {/* Athlete Selection */}
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-500 uppercase block">1. Selecionar Atleta Filiado</label>

                {selectedAthlete ? (
                  <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl flex justify-between items-center">
                    <div>
                      <span className="font-bold text-xs text-blue-900 block">{selectedAthlete.fullName}</span>
                      <span className="text-[10px] text-blue-700 font-mono block">CPF: {selectedAthlete.cpf || 'Não informado'} | CR: {selectedAthlete.crNumber || 'Sem CR'}</span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-blue-800 uppercase">Saldo Atual:</span>
                        {selectedAthlete.ammoBalances && selectedAthlete.ammoBalances.length > 0 ? (
                          selectedAthlete.ammoBalances.map((b, idx) => (
                            <span key={idx} className="text-[10px] font-mono font-bold bg-white text-blue-800 px-2 py-0.5 rounded border border-blue-200">
                              {b.caliber}: {b.balance} un
                            </span>
                          ))
                        ) : (
                          <span className="text-[10px] text-blue-600 italic font-mono">Sem saldo de munições</span>
                        )}
                      </div>
                    </div>
                    {!editingAllocId && (
                      <button
                        type="button"
                        onClick={() => { setSelectedAthlete(null); setAthleteQuery(''); }}
                        className="text-xs text-blue-700 hover:text-red-600 font-bold cursor-pointer"
                      >
                        Trocar Atleta
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Digite o nome ou CPF do atleta (mínimo 3 caracteres)..."
                      value={athleteQuery}
                      onChange={e => handleSearchAthlete(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                    />

                    {searchingAthletes && (
                      <p className="text-[10px] text-slate-400 mt-1">Buscando atletas...</p>
                    )}

                    {!searchingAthletes && foundAthletes.length > 0 && (
                      <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100">
                        {foundAthletes.map(a => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setSelectedAthlete(a);
                              setFoundAthletes([]);
                            }}
                            className="w-full text-left p-3 hover:bg-blue-50 transition flex justify-between items-center cursor-pointer"
                          >
                            <div className="space-y-0.5">
                              <span className="font-bold text-xs text-slate-800 block">{a.fullName}</span>
                              <span className="text-[10px] text-slate-400 font-mono block">CPF: {a.cpf || 'Não informado'}</span>
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="text-[9.5px] font-bold text-slate-500 uppercase font-mono">Saldo Atual:</span>
                                {a.ammoBalances && a.ammoBalances.length > 0 ? (
                                  a.ammoBalances.map((b, idx) => (
                                    <span key={idx} className="text-[9.5px] font-mono font-bold bg-slate-100 text-blue-700 px-1.5 py-0.2 rounded">
                                      {b.caliber}: {b.balance} un
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-[9.5px] text-slate-400 italic">Sem saldo</span>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-full">Selecionar</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Data da Atribuição</label>
                  <input
                    type="date"
                    required
                    value={allocDate}
                    onChange={e => setAllocDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Observações / Motivo (opcional)</label>
                  <input
                    type="text"
                    placeholder="Ex: Treino oficial de fim de semana"
                    value={allocNotes}
                    onChange={e => setAllocNotes(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl text-xs font-semibold outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Ammo items to allocate */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">2. Linhas de Munições a Atribuir</label>
                  <button
                    type="button"
                    onClick={() => handleOpenCaliberModal()}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                  >
                    + Cadastrar Novo Calibre
                  </button>
                </div>

                <div className="space-y-3">
                  {allocItems.map((item, idx) => (
                    <div key={idx} className="bg-slate-50 border border-slate-200 p-3 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                      <div className="sm:col-span-6 space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Calibre</label>
                        <select
                          value={item.caliber}
                          onChange={e => {
                            const newItems = [...allocItems];
                            newItems[idx].caliber = e.target.value;
                            setAllocItems(newItems);
                          }}
                          className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-semibold outline-none"
                        >
                          <option value="">Selecione o calibre...</option>
                          {caliberStocks.map(cs => (
                            <option key={cs.caliber} value={cs.caliber}>
                              {cs.caliber} (Estoque Clube: {cs.currentStock} un)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-4 space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade (unidades)</label>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={e => {
                            const newItems = [...allocItems];
                            newItems[idx].quantity = e.target.value;
                            setAllocItems(newItems);
                          }}
                          className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-mono font-semibold text-center outline-none"
                        />
                      </div>

                      <div className="sm:col-span-2 flex justify-end">
                        {allocItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setAllocItems(allocItems.filter((_, i) => i !== idx))}
                            className="p-2 text-slate-400 hover:text-red-500 transition cursor-pointer"
                            title="Remover linha"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setAllocItems([...allocItems, { caliber: '', quantity: '50' }])}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 px-3 py-2 rounded-xl transition cursor-pointer"
                >
                  + Adicionar Outro Calibre
                </button>
              </div>

              <div className="flex justify-end pt-4 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={savingAlloc}
                  className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-emerald-100 cursor-pointer"
                >
                  {savingAlloc ? 'Salvando...' : editingAllocId ? 'Atualizar Atribuição' : 'Salvar Atribuição & Transferir Saldo'}
                </button>
              </div>
            </form>
          </div>

          {/* Allocation History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
            <h4 className="font-display font-bold text-slate-900 text-sm">Histórico de Atribuições Realizadas ({allocations.length})</h4>
            {allocations.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhuma atribuição realizada ainda.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {allocations.map(al => (
                  <div key={al.id} className="py-3 space-y-1.5 text-xs">
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="font-bold text-slate-900 text-sm">{al.athleteName}</span>
                        <span className="text-slate-500 ml-2 font-mono">({al.athleteCpf || 'Sem CPF'})</span>
                        <span className="text-slate-400 ml-2 font-mono">• Data: {new Date(al.date).toLocaleDateString('pt-BR')}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEditingAllocation(al)}
                          className="text-[11px] text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 font-bold px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1"
                          title="Editar atribuição"
                        >
                          <Pencil className="w-3 h-3" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAllocation(al.id, al.athleteName || 'Atleta')}
                          className="text-[11px] text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 font-bold px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1"
                          title="Excluir atribuição"
                        >
                          <Trash2 className="w-3 h-3" /> Excluir
                        </button>
                      </div>
                    </div>

                    {al.notes && <p className="text-[11px] text-slate-500 italic">Obs: {al.notes}</p>}

                    {al.items && al.items.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {al.items.map((it, idx) => (
                          <span key={idx} className="bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[10px] px-2 py-0.5 rounded-md font-bold">
                            {it.caliber}: {it.quantity} un
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// MultiChampionshipsManager — Painel CRUD de Multicampeonatos
// =============================================================================
interface MultiChampionshipsManagerProps {
  championships: Championship[];
  stages: Stage[];
  multiChampionships?: MultiChampionship[];
  currentUser: User | null;
  onRefreshData?: () => Promise<void>;
  // Só a franquia (Gerenciamento Plataforma) pode criar/editar/excluir —
  // em Gerenciamento Clube (qualquer clube, inclusive filiado) a mesma
  // lista aparece só para consulta. Backend já bloqueia via
  // requireFranchiseAdmin; isto evita mostrar botões que dariam 403.
  readOnly?: boolean;
}

function MultiChampionshipsManager({ championships, stages, multiChampionships = [], currentUser, onRefreshData, readOnly = false }: MultiChampionshipsManagerProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [packageItems, setPackageItems] = useState<MultiChampionshipItem[]>([]);
  
  // Seleção temporária de campeonato e etapa no formulário
  const [tempChampId, setTempChampId] = useState('');
  const [tempStageId, setTempStageId] = useState('');

  const [registrationFee, setRegistrationFee] = useState('');
  const [clubRegistrationFee, setClubRegistrationFee] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [pixType, setPixType] = useState('celular');
  const [pixName, setPixName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const getChamp = (id: string) => championships.find(c => c.id === id);
  const getStage = (id: string) => stages.find(s => s.id === id);

  const availableStagesForTempChamp = tempChampId
    ? stages.filter(s => s.championshipId === tempChampId)
    : [];

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setPackageItems([]);
    setTempChampId('');
    setTempStageId('');
    setRegistrationFee('');
    setClubRegistrationFee('');
    setPixKey('');
    setPixType('celular');
    setPixName('');
    setWhatsapp('');
    setStatus('active');
    setEditingId(null);
    setShowForm(false);
    setError('');
  };

  const handleEdit = (multi: MultiChampionship) => {
    setEditingId(multi.id);
    setTitle(multi.title);
    setDescription(multi.description || '');
    if (multi.items && multi.items.length > 0) {
      setPackageItems(multi.items);
    } else {
      const fallbackItems: MultiChampionshipItem[] = (multi.championshipIds || []).map(cid => {
        const firstStage = stages.find(s => s.championshipId === cid);
        return { championshipId: cid, stageId: firstStage?.id || '' };
      });
      setPackageItems(fallbackItems);
    }
    setTempChampId('');
    setTempStageId('');
    setRegistrationFee(String(multi.registrationFee || 0));
    setClubRegistrationFee(multi.clubRegistrationFee ? String(multi.clubRegistrationFee) : '');
    setPixKey(multi.pixKey || '');
    setPixType(multi.pixType || 'celular');
    setPixName(multi.pixName || '');
    setWhatsapp(multi.whatsapp || '');
    setStatus(multi.status || 'active');
    setShowForm(true);
    setError('');
  };

  const handleAddPackageItem = () => {
    if (!tempChampId) {
      setError('Selecione o campeonato primeiro.');
      return;
    }
    if (!tempStageId) {
      setError('Marque a única etapa que será vinculada à oferta.');
      return;
    }

    setPackageItems(prev => {
      const filtered = prev.filter(it => it.championshipId !== tempChampId);
      return [...filtered, { championshipId: tempChampId, stageId: tempStageId }];
    });

    setTempChampId('');
    setTempStageId('');
    setError('');
  };

  const handleRemovePackageItem = (champId: string) => {
    setPackageItems(prev => prev.filter(it => it.championshipId !== champId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError('Nome da oferta é obrigatório.'); return; }
    if (packageItems.length === 0) { setError('Selecione pelo menos um campeonato e sua etapa correspondente.'); return; }
    if (packageItems.some(it => !it.stageId)) { setError('Todos os campeonatos incluídos devem ter uma etapa vinculada.'); return; }
    if (!registrationFee || Number(registrationFee) <= 0) { setError('Informe o valor da inscrição.'); return; }

    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const url = editingId ? `/api/multi-championships/${editingId}` : '/api/multi-championships';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || ''
        },
        body: JSON.stringify({
          title,
          description: description || undefined,
          items: packageItems,
          championshipIds: packageItems.map(it => it.championshipId),
          registrationFee: Number(registrationFee),
          clubRegistrationFee: clubRegistrationFee ? Number(clubRegistrationFee) : undefined,
          pixKey: pixKey || undefined,
          pixType: pixType || undefined,
          pixName: pixName || undefined,
          whatsapp: whatsapp || undefined,
          status
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar oferta de multicampeonato.');

      setSuccess(editingId ? 'Oferta de multicampeonato atualizada!' : 'Oferta de multicampeonato criada com sucesso!');
      resetForm();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja realmente remover este multicampeonato?')) return;
    try {
      const res = await fetch(`/api/multi-championships/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      if (!res.ok) throw new Error('Erro ao remover multicampeonato');
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="space-y-6 text-slate-800">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
        <div className="flex justify-between items-center pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display font-bold text-slate-900 text-base">Gerenciamento de Multi-campeonatos</h3>
            <p className="text-xs text-slate-400">
              {readOnly
                ? 'Consulta das ofertas de multicampeonato vigentes. Criar, editar ou excluir é feito só pela franquia em Gerenciamento Plataforma.'
                : 'Crie ofertas e pacotes de campeonatos vinculando etapas específicas com valor único de inscrição.'}
            </p>
          </div>
          {!readOnly && (
            <button
              onClick={() => { if (showForm) resetForm(); else setShowForm(true); }}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              {showForm ? <X className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}
              {showForm ? 'Cancelar' : 'Novo Multi-campeonato'}
            </button>
          )}
        </div>

        {success && <div className="bg-emerald-50 text-emerald-700 p-3 rounded-xl text-xs font-semibold flex items-center gap-1.5"><CheckCircle className="w-4 h-4" />{success}</div>}
        {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}

        {!readOnly && showForm && (
          <form onSubmit={handleSubmit} className="bg-slate-50/70 p-5 border border-slate-200 rounded-2xl space-y-4">
            <h4 className="font-bold text-xs text-slate-800 uppercase tracking-wider">
              {editingId ? 'Editar Oferta de Multi-campeonato' : 'Cadastrar Nova Oferta de Multi-campeonato'}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <ChampField
                  label="Nome da Oferta"
                  value={title}
                  onChange={setTitle}
                  placeholder="Ex: Pacote promocional Primeira etapa"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Descrição / Instruções (Opcional)</label>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Instruções para o atleta ao se inscrever neste pacote..."
                  className="w-full bg-white border border-slate-200 outline-none p-3 rounded-xl text-xs text-slate-700 h-20"
                />
              </div>

              {/* SELEÇÃO DOS CAMPEONATOS E ETAPAS QUE FARÃO PARTE DO PACOTE */}
              <div className="sm:col-span-2 space-y-3 p-4 bg-white border border-slate-200 rounded-2xl shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h5 className="font-bold text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Trophy className="w-4 h-4 text-blue-600" />
                      Seleção de Campeonatos e Etapas do Pacote
                    </h5>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Selecione o campeonato, marque a etapa que será vinculada à oferta e inclua no pacote. Repita o processo até incluir todos os desejados.
                    </p>
                  </div>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-100 self-start sm:self-auto shrink-0">
                    {packageItems.length} {packageItems.length === 1 ? 'campeonato no pacote' : 'campeonatos no pacote'}
                  </span>
                </div>

                {/* Bloco Interativo: Passo 1 + Passo 2 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 bg-slate-50/80 rounded-xl border border-slate-200/80">
                  {/* 1) Seleciona o campeonato */}
                  <div className="space-y-1.5">
                    <label className="text-[10.5px] font-extrabold text-slate-700 uppercase flex items-center gap-1">
                      <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center font-bold">1</span>
                      Selecione o Campeonato
                    </label>
                    <SearchableSelect
                      label=""
                      value={tempChampId}
                      onChange={(v) => {
                        setTempChampId(v);
                        setTempStageId('');
                      }}
                      placeholder="Selecione um campeonato..."
                      options={championships.map((c) => {
                        const alreadyAdded = packageItems.some(it => it.championshipId === c.id);
                        return { value: c.id, label: `${c.title}${alreadyAdded ? ' ✓ (já incluso)' : ''}` };
                      })}
                    />
                  </div>

                  {/* 2) Marca a única etapa que será vinculada à oferta */}
                  <div className="space-y-1.5">
                    <label className="text-[10.5px] font-extrabold text-slate-700 uppercase flex items-center gap-1">
                      <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center font-bold">2</span>
                      Marque a única etapa vinculada à oferta
                    </label>
                    
                    {!tempChampId ? (
                      <div className="p-2.5 text-xs text-slate-400 bg-white border border-dashed border-slate-200 rounded-xl text-center">
                        Selecione um campeonato no passo 1 para ver as etapas.
                      </div>
                    ) : availableStagesForTempChamp.length === 0 ? (
                      <div className="p-2.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl">
                        Nenhuma etapa cadastrada para este campeonato.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {availableStagesForTempChamp.map((s) => {
                          const isSelected = tempStageId === s.id;
                          return (
                            <label
                              key={s.id}
                              onClick={() => setTempStageId(s.id)}
                              className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition ${
                                isSelected
                                  ? 'bg-blue-50 border-blue-300 text-blue-900 font-bold shadow-2xs'
                                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="tempSelectedStageRadio"
                                  checked={isSelected}
                                  onChange={() => setTempStageId(s.id)}
                                  className="w-3.5 h-3.5 text-blue-600 cursor-pointer"
                                />
                                <span>{s.title || `Etapa ${s.stageNum}`}</span>
                              </div>
                              <span className="text-[10px] text-slate-500 font-medium">
                                {s.date ? s.date.split('T')[0] : ''}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Botão para incluir no pacote */}
                  <div className="md:col-span-2 flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleAddPackageItem}
                      disabled={!tempChampId || !tempStageId}
                      className="bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold px-4 py-2 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Plus className="w-4 h-4" />
                      Incluir Campeonato e Etapa no Pacote
                    </button>
                  </div>
                </div>

                {/* Lista de Campeonatos e Etapas no Pacote */}
                <div className="space-y-2 pt-2 border-t border-slate-150">
                  <label className="text-[10.5px] font-bold text-slate-600 uppercase block">
                    Campeonatos e Etapas Incluídos na Oferta ({packageItems.length})
                  </label>
                  {packageItems.length === 0 ? (
                    <div className="p-3 text-center text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl">
                      Nenhum campeonato incluído no pacote ainda. Selecione um campeonato e sua etapa acima e clique em &quot;Incluir Campeonato e Etapa no Pacote&quot;.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {packageItems.map((item) => {
                        const c = getChamp(item.championshipId);
                        const s = getStage(item.stageId);
                        return (
                          <div
                            key={item.championshipId}
                            className="flex items-center justify-between p-2.5 bg-slate-50/70 border border-slate-200 rounded-xl shadow-2xs hover:border-slate-300 transition"
                          >
                            <div className="min-w-0 pr-2">
                              <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs truncate">
                                <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span className="truncate">{c?.title || 'Campeonato'}</span>
                              </div>
                              <div className="flex items-center gap-1 text-[11px] text-blue-700 font-semibold mt-0.5">
                                <Calendar className="w-3 h-3 text-blue-500 shrink-0" />
                                <span>{s?.title || `Etapa`} {s?.date ? `(${s.date.split('T')[0]})` : ''}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemovePackageItem(item.championshipId)}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer shrink-0"
                              title="Remover do pacote"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <ChampField label="Valor Inscrição Única Atleta (R$)" type="number" value={registrationFee} onChange={setRegistrationFee} placeholder="150.00" />
              <ChampField label="Valor Inscrição Clube (R$)" type="number" value={clubRegistrationFee} onChange={setClubRegistrationFee} placeholder="Opcional" />

              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <h5 className="font-bold text-[11px] text-slate-600 uppercase mb-2">Dados PIX para Pagamento</h5>
              </div>

              <ChampSelect label="Tipo de PIX" value={pixType} onChange={setPixType} options={[
                { value: 'celular', label: 'Celular' }, { value: 'cpf', label: 'CPF' }, { value: 'cnpj', label: 'CNPJ' }, { value: 'aleatoria', label: 'Chave Aleatória' }
              ]} />
              <ChampField label="Chave PIX" value={pixKey} onChange={setPixKey} placeholder="Sua chave PIX" />
              <ChampField label="Nome Exibido no PIX" value={pixName} onChange={setPixName} placeholder="Razão social / Nome" />
              <ChampField label="WhatsApp para Comprovante" value={whatsapp} onChange={setWhatsapp} placeholder="61999998888" />

              <ChampSelect label="Status" value={status} onChange={v => setStatus(v as 'active' | 'inactive')} options={[
                { value: 'active', label: 'Ativo' }, { value: 'inactive', label: 'Inativo' }
              ]} />
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold px-6 py-2.5 rounded-xl transition shadow-sm cursor-pointer"
              >
                {saving ? 'Salvando...' : editingId ? 'Atualizar Oferta' : 'Criar Oferta Multi-campeonato'}
              </button>
            </div>
          </form>
        )}

        {/* Multi-championships List */}
        <div className="space-y-4">
          <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider">Multicampeonatos Cadastrados ({multiChampionships.length})</h4>
          {multiChampionships.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              {readOnly ? 'Nenhum multicampeonato cadastrado ainda.' : 'Nenhum multicampeonato cadastrado ainda. Crie a primeira oferta clicando no botão acima.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {multiChampionships.map(m => {
                const includedCount = m.items && m.items.length > 0 ? m.items.length : (m.championshipIds?.length || 0);
                return (
                  <div key={m.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 hover:bg-slate-50 transition space-y-3">
                    <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-150 pb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h5 className="font-bold text-slate-900 text-sm">{m.title}</h5>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${m.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                            {m.status === 'active' ? 'Ativo' : 'Inativo'}
                          </span>
                        </div>
                        {m.description && <p className="text-xs text-slate-500 mt-0.5">{m.description}</p>}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-extrabold text-blue-700 text-sm">R$ {Number(m.registrationFee).toFixed(2)}</span>
                        {!readOnly && (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleEdit(m)}
                              className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                              title="Editar"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDelete(m.id)}
                              className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                              title="Excluir"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase mb-1.5">Campeonatos e Etapas Incluídos ({includedCount}):</p>
                      <div className="flex flex-wrap gap-1.5">
                        {m.items && m.items.length > 0 ? (
                          m.items.map(it => {
                            const ic = getChamp(it.championshipId);
                            const st = getStage(it.stageId);
                            return (
                              <span key={it.championshipId} className="bg-white border border-slate-200 text-slate-700 text-[11px] font-medium px-2.5 py-1 rounded-md shadow-2xs flex items-center gap-1.5">
                                <Trophy className="w-3 h-3 text-amber-500" />
                                <strong className="font-bold text-slate-900">{ic?.title || 'Campeonato'}</strong>
                                <span className="text-slate-300">•</span>
                                <span className="text-blue-700 font-semibold">{st?.title || `Etapa`} {st?.date ? `(${st.date.split('T')[0]})` : ''}</span>
                              </span>
                            );
                          })
                        ) : (
                          (m.championshipIds || []).map(cid => {
                            const ic = getChamp(cid);
                            return (
                              <span key={cid} className="bg-white border border-slate-200 text-slate-700 text-[11px] font-medium px-2.5 py-1 rounded-md shadow-2xs flex items-center gap-1">
                                <Trophy className="w-3 h-3 text-amber-500" /> {ic?.title || cid}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// LegacyMultiDiscountManager — "Multi-Campeonato Legado": desconto de
// fidelidade por pacote de até 3 campeonatos, aplicado automaticamente em
// cada inscrição separada (ver computeLegacyMultiDiscountPercent no
// server.ts) — diferente do MultiChampionshipsManager acima, que é um
// pacote com inscrição única e valor combinado.
// =============================================================================
interface LegacyMultiDiscountManagerProps {
  championships: Championship[];
  currentUser: User | null;
  onRefreshData?: () => Promise<void>;
}

function LegacyMultiDiscountManager({ championships, currentUser, onRefreshData }: LegacyMultiDiscountManagerProps) {
  const [legacyMultiDiscounts, setLegacyMultiDiscounts] = useState<LegacyMultiDiscount[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [principalChampionshipId, setPrincipalChampionshipId] = useState('');
  const [principalDiscountPercent, setPrincipalDiscountPercent] = useState('');
  const [champ2ChampionshipId, setChamp2ChampionshipId] = useState('');
  const [champ2DiscountPercent, setChamp2DiscountPercent] = useState('');
  const [champ3ChampionshipId, setChamp3ChampionshipId] = useState('');
  const [champ3DiscountWithPrincipalPercent, setChamp3DiscountWithPrincipalPercent] = useState('');
  const [champ3DiscountWithPrincipalAnd2Percent, setChamp3DiscountWithPrincipalAnd2Percent] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/legacy-multi-discounts', { headers: { 'x-user-id': currentUser?.id || '' } });
      const data = await res.json();
      setLegacyMultiDiscounts(data.legacyMultiDiscounts || []);
    } catch (err) {
      console.error('Error loading legacy multi discounts:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const getChamp = (id?: string) => championships.find(c => c.id === id);

  const resetForm = () => {
    setTitle('');
    setPrincipalChampionshipId('');
    setPrincipalDiscountPercent('');
    setChamp2ChampionshipId('');
    setChamp2DiscountPercent('');
    setChamp3ChampionshipId('');
    setChamp3DiscountWithPrincipalPercent('');
    setChamp3DiscountWithPrincipalAnd2Percent('');
    setEditingId(null);
    setShowForm(false);
    setError('');
  };

  const handleEdit = (d: LegacyMultiDiscount) => {
    setEditingId(d.id);
    setTitle(d.title);
    setPrincipalChampionshipId(d.principalChampionshipId);
    setPrincipalDiscountPercent(String(d.principalDiscountPercent ?? ''));
    setChamp2ChampionshipId(d.champ2ChampionshipId || '');
    setChamp2DiscountPercent(d.champ2DiscountPercent != null ? String(d.champ2DiscountPercent) : '');
    setChamp3ChampionshipId(d.champ3ChampionshipId || '');
    setChamp3DiscountWithPrincipalPercent(d.champ3DiscountWithPrincipalPercent != null ? String(d.champ3DiscountWithPrincipalPercent) : '');
    setChamp3DiscountWithPrincipalAnd2Percent(d.champ3DiscountWithPrincipalAnd2Percent != null ? String(d.champ3DiscountWithPrincipalAnd2Percent) : '');
    setShowForm(true);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError('Título do pacote é obrigatório.'); return; }
    if (!principalChampionshipId) { setError('Selecione o Campeonato Principal.'); return; }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const url = editingId ? `/api/legacy-multi-discounts/${editingId}` : '/api/legacy-multi-discounts';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          title,
          principalChampionshipId,
          principalDiscountPercent: Number(principalDiscountPercent) || 0,
          champ2ChampionshipId: champ2ChampionshipId || undefined,
          champ2DiscountPercent: champ2DiscountPercent || undefined,
          champ3ChampionshipId: champ3ChampionshipId || undefined,
          champ3DiscountWithPrincipalPercent: champ3DiscountWithPrincipalPercent || undefined,
          champ3DiscountWithPrincipalAnd2Percent: champ3DiscountWithPrincipalAnd2Percent || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar pacote de desconto.');
      setSuccess(editingId ? 'Pacote atualizado!' : 'Pacote criado com sucesso!');
      resetForm();
      await loadData();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja realmente remover este pacote de desconto?')) return;
    try {
      const res = await fetch(`/api/legacy-multi-discounts/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' },
      });
      if (!res.ok) throw new Error('Erro ao remover pacote de desconto.');
      await loadData();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="space-y-6 text-slate-800">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
        <div className="flex justify-between items-center pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-display font-bold text-slate-900 text-base">Multi-Campeonato Legado</h3>
            <p className="text-xs text-slate-400">Desconto de fidelidade: inscrever-se em cada campeonato do pacote separadamente já aplica o desconto conforme os campeonatos anteriores em que o atleta já estiver inscrito.</p>
          </div>
          <button
            onClick={() => { if (showForm) resetForm(); else setShowForm(true); }}
            className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
          >
            {showForm ? <X className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}
            {showForm ? 'Cancelar' : 'Novo Pacote'}
          </button>
        </div>

        {success && <div className="bg-emerald-50 text-emerald-700 p-3 rounded-xl text-xs font-semibold flex items-center gap-1.5"><CheckCircle className="w-4 h-4" />{success}</div>}
        {error && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{error}</div>}

        {showForm && (
          <form onSubmit={handleSubmit} className="space-y-4 border border-slate-200 rounded-xl p-4 bg-slate-50/50">
            <ChampField label="Título do Pacote" value={title} onChange={setTitle} placeholder="Ex: Circuito Verão 2026" />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              <ChampSelect
                label="Campeonato Principal"
                value={principalChampionshipId}
                onChange={setPrincipalChampionshipId}
                options={championships.map(c => ({ value: c.id, label: c.title }))}
              />
              <ChampField label="Desconto % (Principal)" type="number" value={principalDiscountPercent} onChange={setPrincipalDiscountPercent} placeholder="Ex: 10" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              <ChampSelect
                label="Campeonato 2 (opcional)"
                value={champ2ChampionshipId}
                onChange={setChamp2ChampionshipId}
                options={championships.map(c => ({ value: c.id, label: c.title }))}
              />
              <ChampField label="Desconto % (Campeonato 2, se já tem o Principal)" type="number" value={champ2DiscountPercent} onChange={setChamp2DiscountPercent} placeholder="Ex: 15" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              <ChampSelect
                label="Campeonato 3 (opcional)"
                value={champ3ChampionshipId}
                onChange={setChamp3ChampionshipId}
                options={championships.map(c => ({ value: c.id, label: c.title }))}
              />
              <div className="space-y-4">
                <ChampField label="Desconto % (se já tem o Principal)" type="number" value={champ3DiscountWithPrincipalPercent} onChange={setChamp3DiscountWithPrincipalPercent} placeholder="Ex: 20" />
                <ChampField label="Desconto % (se já tem Principal e 2)" type="number" value={champ3DiscountWithPrincipalAnd2Percent} onChange={setChamp3DiscountWithPrincipalAnd2Percent} placeholder="Ex: 25" />
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-200">
              <button
                type="submit"
                disabled={saving}
                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition cursor-pointer"
              >
                {saving ? 'Salvando...' : editingId ? 'Atualizar Pacote' : 'Cadastrar Pacote'}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          <h4 className="font-display font-bold text-slate-800 text-xs uppercase tracking-wider">Pacotes Cadastrados ({legacyMultiDiscounts.length})</h4>
          {loading ? (
            <p className="text-xs text-slate-400">Carregando...</p>
          ) : legacyMultiDiscounts.length === 0 ? (
            <p className="text-xs text-slate-400">Nenhum pacote de desconto cadastrado ainda.</p>
          ) : (
            <div className="space-y-2">
              {legacyMultiDiscounts.map(d => (
                <div key={d.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <h5 className="font-bold text-slate-900 text-xs">{d.title}</h5>
                    <div className="flex items-center gap-1">
                      <button onClick={() => handleEdit(d)} className="p-1 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded transition cursor-pointer" title="Editar">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDelete(d.id)} className="p-1 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded transition cursor-pointer" title="Excluir">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-600 space-y-1 font-mono">
                    <div><strong className="font-sans text-slate-800">Principal:</strong> {getChamp(d.principalChampionshipId)?.title || d.principalChampionshipId} — {d.principalDiscountPercent}%</div>
                    {d.champ2ChampionshipId && (
                      <div><strong className="font-sans text-slate-800">Campeonato 2:</strong> {getChamp(d.champ2ChampionshipId)?.title || d.champ2ChampionshipId} — {d.champ2DiscountPercent ?? 0}% (precisa já ter o Principal)</div>
                    )}
                    {d.champ3ChampionshipId && (
                      <div><strong className="font-sans text-slate-800">Campeonato 3:</strong> {getChamp(d.champ3ChampionshipId)?.title || d.champ3ChampionshipId} — {d.champ3DiscountWithPrincipalPercent ?? 0}% (só Principal) / {d.champ3DiscountWithPrincipalAnd2Percent ?? 0}% (Principal + 2)</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminPanel({
  currentUser,
  championships,
  registrations,
  stageScores,
  stages,
  users,
  posts = [],
  weapons,
  weaponLookupOptions,
  modalities,
  onAddWeapon,
  onRemoveWeapon,
  onUpdateWeapon,
  onAddWeaponLookup,
  onUpdateWeaponLookup,
  onRemoveWeaponLookup,
  onAddModality,
  onUpdateModality,
  onRemoveModality,
  onCreateChampionship,
  onUpdateChampionship,
  onRemoveChampionship,
  onUploadChampionshipDocument,
  onAddStage,
  onUpdateStage,
  onRemoveStage,
  onRecordScore,
  onRefreshData,
  settings = {},
  onSaveSetting,
  onCreateMember,
  onUpdateMemberProfile,
  onUploadMemberDocument,
  clubs,
  onCreateClub,
  onUpdateClub,
  onActivateClubTenant,
  onSetClubAdminCredentials,
  onGetClubAdmin,
  onUpdateClubSubdomain,
  multiChampionships = [],
  clubBulkRegistrationPrefill,
  onConsumeClubBulkRegistrationPrefill,
  onWeaponClaimed,
  onLoginAs
}: AdminPanelProps) {
  const modalityName = (id: string) => modalities.find(m => m.id === id)?.name || id;

  // User's own photos uploaded/posted in the system
  const myUserPhotos = React.useMemo(() => {
    if (!currentUser || !posts) return [];
    const urls: string[] = [];
    posts.filter(p => p.userId === currentUser.id).forEach(p => {
      if (p.imageUrls && p.imageUrls.length > 0) {
        p.imageUrls.forEach(u => {
          if (u && !urls.includes(u)) urls.push(u);
        });
      } else if (p.imageUrl && !urls.includes(p.imageUrl)) {
        urls.push(p.imageUrl);
      }
    });
    return urls;
  }, [currentUser, posts]);
  const DEFAULT_CLUB_WEAPON = {
    weaponNumber: '',
    sigmaNumber: '',
    weaponClass: '',
    model: '',
    caliber: '',
    manufacturer: '',
    registrySystem: '',
    permissionStatus: '',
    ownerType: 'clube' as 'clube' | 'atleta',
    cpf: '',
    gtExpirationDate: '',
    clubId: '',
  };
  const [newClubWeapon, setNewClubWeapon] = useState(DEFAULT_CLUB_WEAPON);
  const [savingClubWeapon, setSavingClubWeapon] = useState(false);
  const [clubWeaponSearch, setClubWeaponSearch] = useState('');
  const [weaponTabFilter, setWeaponTabFilter] = useState<'todas' | 'clube' | 'atleta' | 'pendente'>('todas');

  // Athlete lookup for new weapon
  const [newWeaponAthlete, setNewWeaponAthlete] = useState<{ id: string; fullName: string; cpf: string; clubId?: string; clubName?: string } | null>(null);
  const [newWeaponAthleteLoading, setNewWeaponAthleteLoading] = useState(false);
  const [newWeaponAthleteError, setNewWeaponAthleteError] = useState('');

  // Athlete lookup for weapon editing
  const [editWeaponAthlete, setEditWeaponAthlete] = useState<{ id: string; fullName: string; cpf: string; clubId?: string; clubName?: string } | null>(null);
  const [editWeaponAthleteLoading, setEditWeaponAthleteLoading] = useState(false);
  const [editWeaponAthleteError, setEditWeaponAthleteError] = useState('');

  // Helper function to search athlete by CPF (in-memory first, fallback to API)
  const searchAthleteByCpf = async (rawCpf: string) => {
    const digits = rawCpf.replace(/\D/g, '');
    if (digits.length !== 11) return null;
    const localMatch = users.find(u => u.cpf && u.cpf.replace(/\D/g, '') === digits);
    if (localMatch) {
      const club = clubs.find(c => c.id === localMatch.clubId);
      return {
        id: localMatch.id,
        fullName: localMatch.fullName,
        cpf: localMatch.cpf || rawCpf,
        clubId: localMatch.clubId,
        clubName: club?.name,
      };
    }
    try {
      const res = await fetch(`/api/members/by-cpf/${digits}`, {
        headers: currentUser ? { 'x-user-id': currentUser.id } : {}
      });
      if (res.ok) {
        const data = await res.json();
        return data.athlete || null;
      }
    } catch (err) {
      console.error('Athlete search error:', err);
    }
    return null;
  };

  const handleCpfChangeNewWeapon = async (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 11);
    let formatted = digits;
    if (digits.length > 9) formatted = `${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6,9)}-${digits.slice(9)}`;
    else if (digits.length > 6) formatted = `${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6)}`;
    else if (digits.length > 3) formatted = `${digits.slice(0,3)}.${digits.slice(3)}`;

    setNewClubWeapon(prev => ({ ...prev, cpf: formatted }));

    if (digits.length === 11) {
      setNewWeaponAthleteLoading(true);
      setNewWeaponAthleteError('');
      const athlete = await searchAthleteByCpf(digits);
      setNewWeaponAthleteLoading(false);
      if (athlete) {
        setNewWeaponAthlete(athlete);
        setNewWeaponAthleteError('');
        if (athlete.clubId) {
          setNewClubWeapon(prev => ({ ...prev, clubId: athlete.clubId }));
        }
      } else {
        setNewWeaponAthlete(null);
        setNewWeaponAthleteError('Nenhum atleta encontrado com este CPF. A arma só pode ser vinculada a um atleta registrado no sistema.');
      }
    } else {
      setNewWeaponAthlete(null);
      setNewWeaponAthleteError('');
    }
  };

  const handleCpfChangeEditWeapon = async (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 11);
    let formatted = digits;
    if (digits.length > 9) formatted = `${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6,9)}-${digits.slice(9)}`;
    else if (digits.length > 6) formatted = `${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6)}`;
    else if (digits.length > 3) formatted = `${digits.slice(0,3)}.${digits.slice(3)}`;

    setEditWeaponData(prev => ({ ...prev, cpf: formatted }));

    if (digits.length === 11) {
      setEditWeaponAthleteLoading(true);
      setEditWeaponAthleteError('');
      const athlete = await searchAthleteByCpf(digits);
      setEditWeaponAthleteLoading(false);
      if (athlete) {
        setEditWeaponAthlete(athlete);
        setEditWeaponAthleteError('');
        if (athlete.clubId) {
          setEditWeaponData(prev => ({ ...prev, clubId: athlete.clubId }));
        }
      } else {
        setEditWeaponAthlete(null);
        setEditWeaponAthleteError('Nenhum atleta encontrado com este CPF. A arma só pode ser vinculada a um atleta registrado no sistema.');
      }
    } else {
      setEditWeaponAthlete(null);
      setEditWeaponAthleteError('');
    }
  };

  const handleSaveClubWeapon = async () => {
    if (!newClubWeapon.manufacturer || !newClubWeapon.model || !newClubWeapon.caliber) return;
    if (newClubWeapon.ownerType === 'atleta') {
      if (!newWeaponAthlete) {
        alert('Vincule a arma a um atleta cadastrado no sistema informando um CPF válido.');
        return;
      }
      if (!newClubWeapon.gtExpirationDate) {
        alert('Informe a data de Vencimento da Guia de Trânsito.');
        return;
      }
    }
    const targetClub = newClubWeapon.clubId || newWeaponAthlete?.clubId || currentUser?.clubId;
    if (newClubWeapon.ownerType === 'clube' && !targetClub) {
      alert('Selecione o Clube.');
      return;
    }

    setSavingClubWeapon(true);
    try {
      await onAddWeapon({
        ownerId: newClubWeapon.ownerType === 'atleta' ? newWeaponAthlete?.id : targetClub,
        cpf: newClubWeapon.ownerType === 'atleta' ? (newWeaponAthlete?.cpf || newClubWeapon.cpf) : undefined,
        clubId: targetClub,
        gtExpirationDate: newClubWeapon.ownerType === 'atleta' ? newClubWeapon.gtExpirationDate : undefined,
        ownerType: newClubWeapon.ownerType,
        ...newClubWeapon
      });
      setNewClubWeapon(DEFAULT_CLUB_WEAPON);
      setNewWeaponAthlete(null);
      setNewWeaponAthleteError('');
    } catch (err: any) {
      alert(err.message || 'Erro ao cadastrar arma.');
    } finally {
      setSavingClubWeapon(false);
    }
  };

  // Weapon edit inline
  const [editingWeaponId, setEditingWeaponId] = useState<string | null>(null);
  const [editWeaponData, setEditWeaponData] = useState(DEFAULT_CLUB_WEAPON);
  const [savingWeaponEdit, setSavingWeaponEdit] = useState(false);
  const [weaponEditError, setWeaponEditError] = useState('');

  const handleSaveWeaponEdit = async () => {
    if (!editingWeaponId) return;
    if (editWeaponData.ownerType === 'atleta') {
      if (!editWeaponAthlete && (!editWeaponData.cpf || editWeaponData.cpf.replace(/\D/g, '').length !== 11)) {
        setWeaponEditError('CPF deve pertencer a um atleta registrado no sistema.');
        return;
      }
      if (editWeaponAthleteError) {
        setWeaponEditError(editWeaponAthleteError);
        return;
      }
      if (!editWeaponData.gtExpirationDate) {
        setWeaponEditError('Vencimento da Guia de Trânsito é obrigatório para armas de atletas.');
        return;
      }
    }
    setSavingWeaponEdit(true);
    setWeaponEditError('');
    const targetClub = editWeaponData.clubId || editWeaponAthlete?.clubId || currentUser?.clubId;
    const result = await onUpdateWeapon(editingWeaponId, {
      ...editWeaponData,
      ownerType: editWeaponData.ownerType,
      ownerId: editWeaponData.ownerType === 'atleta' ? (editWeaponAthlete?.id || undefined) : targetClub,
      cpf: editWeaponData.ownerType === 'atleta' ? (editWeaponAthlete?.cpf || editWeaponData.cpf) : undefined,
      clubId: targetClub,
      gtExpirationDate: editWeaponData.ownerType === 'atleta' ? editWeaponData.gtExpirationDate : undefined,
    });
    setSavingWeaponEdit(false);
    if (result.error) {
      setWeaponEditError(result.error);
    } else {
      setEditingWeaponId(null);
      setEditWeaponAthlete(null);
      setEditWeaponAthleteError('');
    }
  };



  const weaponLookup = (kind: string) => weaponLookupOptions.filter(o => o.kind === kind);

  const EMPTY_MODALITY_FORM = { name: '', seriesCount: '', shotsPerSeries: '', timePerSeriesMinutes: '', evaluationType: '' };
  const [newModality, setNewModality] = useState(EMPTY_MODALITY_FORM);
  const [savingModality, setSavingModality] = useState(false);
  const [modalityError, setModalityError] = useState('');
  const [editingModalityId, setEditingModalityId] = useState<string | null>(null);

  const startEditingModality = (m: Modality) => {
    setEditingModalityId(m.id);
    setNewModality({
      name: m.name || '',
      seriesCount: m.seriesCount != null ? String(m.seriesCount) : '',
      shotsPerSeries: m.shotsPerSeries != null ? String(m.shotsPerSeries) : '',
      timePerSeriesMinutes: m.timePerSeriesMinutes != null ? String(m.timePerSeriesMinutes) : '',
      evaluationType: m.evaluationType || '',
    });
    setModalityError('');
  };

  const cancelEditingModality = () => {
    setEditingModalityId(null);
    setNewModality(EMPTY_MODALITY_FORM);
    setModalityError('');
  };

  const handleSaveModality = async () => {
    if (!newModality.name) return;
    setSavingModality(true);
    setModalityError('');
    try {
      const payload = {
        name: newModality.name,
        seriesCount: newModality.seriesCount ? Number(newModality.seriesCount) : undefined,
        shotsPerSeries: newModality.shotsPerSeries ? Number(newModality.shotsPerSeries) : undefined,
        timePerSeriesMinutes: newModality.timePerSeriesMinutes ? Number(newModality.timePerSeriesMinutes) : undefined,
        evaluationType: newModality.evaluationType || undefined
      };
      if (editingModalityId) {
        await onUpdateModality(editingModalityId, payload);
        setEditingModalityId(null);
      } else {
        await onAddModality(payload);
      }
      setNewModality(EMPTY_MODALITY_FORM);
    } catch (err: any) {
      setModalityError(err.message || (editingModalityId ? 'Erro ao atualizar modalidade.' : 'Erro ao cadastrar modalidade.'));
    } finally {
      setSavingModality(false);
    }
  };

  const handleDeleteModality = async (modalityId: string) => {
    setModalityError('');
    try {
      await onRemoveModality(modalityId);
      if (editingModalityId === modalityId) cancelEditingModality();
    } catch (err: any) {
      setModalityError(err.message || 'Erro ao remover modalidade.');
    }
  };

  // Cadastro completo de etapas — one form reused for both create and edit
  // (select a stage from the list below to load it back into the form).
  const DEFAULT_STAGE_FORM = {
    championshipId: '', title: '', description: '', date: '', endDate: '', sexo: '',
    homologarResultado: '', abertoParaResultados: '', gerarCertificados: '',
    fatorMultiplicacaoResultados: '1', exibirInscritosPaginaInicial: '', incluirNaSomaPaginaInicial: ''
  };
  const [stageForm, setStageForm] = useState(DEFAULT_STAGE_FORM);
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [showCreateStageForm, setShowCreateStageForm] = useState(false);
  const [savingStage, setSavingStage] = useState(false);
  const [stageError, setStageError] = useState('');

  const handleSubmitStage = async (e: React.FormEvent) => {
    e.preventDefault();
    setStageError('');
    if (!stageForm.championshipId || !stageForm.title || !stageForm.date) return;
    setSavingStage(true);
    try {
      const payload = {
        championshipId: stageForm.championshipId,
        title: stageForm.title,
        date: stageForm.date,
        description: stageForm.description || undefined,
        endDate: stageForm.endDate || undefined,
        sexo: (stageForm.sexo || undefined) as any,
        homologarResultado: (stageForm.homologarResultado || undefined) as any,
        abertoParaResultados: (stageForm.abertoParaResultados || undefined) as any,
        gerarCertificados: (stageForm.gerarCertificados || undefined) as any,
        fatorMultiplicacaoResultados: stageForm.fatorMultiplicacaoResultados ? Number(stageForm.fatorMultiplicacaoResultados) : undefined,
        exibirInscritosPaginaInicial: (stageForm.exibirInscritosPaginaInicial || undefined) as any,
        incluirNaSomaPaginaInicial: (stageForm.incluirNaSomaPaginaInicial || undefined) as any,
      };
      const result = editingStageId ? await onUpdateStage(editingStageId, payload) : await onAddStage(payload);
      if (!result.stage) {
        setStageError(result.error || 'Erro ao salvar etapa.');
        return;
      }
      setStageForm(DEFAULT_STAGE_FORM);
      setEditingStageId(null);
      setShowCreateStageForm(false);
    } finally {
      setSavingStage(false);
    }
  };

  const startEditingStage = (s: Stage) => {
    setEditingStageId(s.id);
    setStageForm({
      championshipId: s.championshipId,
      title: s.title,
      description: s.description || '',
      date: s.date.split('T')[0],
      endDate: (s.endDate || '').split('T')[0],
      sexo: s.sexo || '',
      homologarResultado: s.homologarResultado || '',
      abertoParaResultados: s.abertoParaResultados || '',
      gerarCertificados: s.gerarCertificados || '',
      fatorMultiplicacaoResultados: s.fatorMultiplicacaoResultados !== undefined ? String(s.fatorMultiplicacaoResultados) : '1',
      exibirInscritosPaginaInicial: s.exibirInscritosPaginaInicial || '',
      incluirNaSomaPaginaInicial: s.incluirNaSomaPaginaInicial || '',
    });
    setStageError('');
  };

  const cancelEditingStage = () => {
    setEditingStageId(null);
    setShowCreateStageForm(false);
    setStageForm(DEFAULT_STAGE_FORM);
    setStageError('');
  };

  const handleDeleteStage = async (stageId: string) => {
    setStageError('');
    const result = await onRemoveStage(stageId);
    if (result.error) setStageError(result.error);
  };

  // ---- Feed "Ranking em Destaque" toggle (championships and stages) ----
  const [rankingPopup, setRankingPopup] = useState<{ type: 'championship' | 'stage'; id: string; title: string } | null>(null);
  const [rankingPopupSelected, setRankingPopupSelected] = useState<number[]>([1, 2, 3]);
  const [rankingSaving, setRankingSaving] = useState(false);

  const openRankingPopup = (type: 'championship' | 'stage', id: string, title: string, currentPositions?: number[]) => {
    setRankingPopupSelected(currentPositions && currentPositions.length > 0 ? currentPositions : [1, 2, 3]);
    setRankingPopup({ type, id, title });
  };

  const submitRankingToggle = async (type: 'championship' | 'stage', id: string, rankingEnabled: boolean, rankingPositions: number[]) => {
    const url = type === 'championship' ? `/api/championships/${id}/ranking` : `/api/stages/${id}/ranking`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
      body: JSON.stringify({ rankingEnabled, rankingPositions })
    });
    if (onRefreshData) await onRefreshData();
  };

  const handleDisableRanking = async (type: 'championship' | 'stage', id: string) => {
    await submitRankingToggle(type, id, false, []);
  };

  const handleSaveRankingPopup = async () => {
    if (!rankingPopup || rankingPopupSelected.length === 0) return;
    setRankingSaving(true);
    try {
      await submitRankingToggle(rankingPopup.type, rankingPopup.id, true, rankingPopupSelected);
      setRankingPopup(null);
    } finally {
      setRankingSaving(false);
    }
  };

  // Clubes filiados (não-premium, com clube-pai) só enxergam o próprio estande —
  // "Gerenciamento Plataforma" é reservado ao master_admin e a clubes premium
  // (donos do próprio tenant). master_admin sempre tem acesso.
  const currentUserClub = clubs.find(c => c.id === currentUser?.clubId);
  const isAffiliatedChildClub = Boolean(currentUserClub?.parentClubId) && !currentUserClub?.isPremium;
  const canSeePlataforma = currentUser?.role === 'master_admin' || (Boolean(currentUserClub) && !isAffiliatedChildClub);

  // Main tabs: 'clube' | 'plataforma' | 'master'
  const [mainTab, setMainTab] = useState<'clube' | 'plataforma' | 'master'>('clube');

  // Sidebar Menu selection for Clube — abre direto em "Inscrição Clube" quando
  // chegamos aqui redirecionados de uma tentativa de inscrição de conta de clube
  // (individual, multi ou IDSC — todas vivem em Gerenciamento Clube).
  const [clubeMenu, setClubeMenu] = useState<string>(() => clubBulkRegistrationPrefill ? 'inscricao_clube' : 'campeonatos');
  // Sub-aba interna de "Inscrição Clube": Campeonatos (individual/multi) ou IDSC.
  const [clubeInscricaoTab, setClubeInscricaoTab] = useState<'campeonatos' | 'idsc'>(() => clubBulkRegistrationPrefill?.mode === 'idsc' ? 'idsc' : 'campeonatos');
  // Sub-aba interna de "Resultados" (visualização): Campeonatos ou IDSC.
  const [clubeResultadosTab, setClubeResultadosTab] = useState<'campeonatos' | 'idsc'>('campeonatos');
  // Sub-aba interna de "Cadastrar Resultados" (lançamento): Campeonatos ou IDSC.
  const [clubeCadastrarResultadosTab, setClubeCadastrarResultadosTab] = useState<'campeonatos' | 'idsc'>('campeonatos');

  // Captura o prefill recebido no mount (a navegação sempre remonta o AdminPanel,
  // já que ele só é renderizado quando a aba "admin" está ativa) e avisa o pai
  // para limpar seu estado, evitando reaplicar o mesmo prefill em remounts futuros.
  const [pendingClubPrefill, setPendingClubPrefill] = useState(clubBulkRegistrationPrefill || null);
  useEffect(() => {
    if (clubBulkRegistrationPrefill) {
      onConsumeClubBulkRegistrationPrefill?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Seleção de filtros para a tela de resultados
  const [selectedResultChampId, setSelectedResultChampId] = useState<string | null>(null);
  const [selectedResultStageId, setSelectedResultStageId] = useState<string | null>(null);
  const [selectedResultModalityId, setSelectedResultModalityId] = useState<string | null>(null);
  const [selectedMedalFilter, setSelectedMedalFilter] = useState<'geral' | 'ouro' | 'prata' | 'bronze'>('geral');

  useEffect(() => {
    if (clubeMenu !== 'resultados') {
      setSelectedResultChampId(null);
      setSelectedResultStageId(null);
      setSelectedResultModalityId(null);
    }
  }, [clubeMenu]);

  useEffect(() => {
    setSelectedMedalFilter('geral');
  }, [selectedResultChampId, selectedResultStageId, selectedResultModalityId]);

  // Sidebar Menu selection for Plataforma
  const [plataformaMenu, setPlataformaMenu] = useState<string>('novo_campeonato');

  useEffect(() => {
    if (plataformaMenu !== 'novo_campeonato') {
      setShowCreateForm(false);
      setEditingChampId(null);
    }
    if (plataformaMenu !== 'etapas') {
      setShowCreateStageForm(false);
      setEditingStageId(null);
    }
  }, [plataformaMenu]);

  // Sidebar Menu selection for Master
  const [masterMenu, setMasterMenu] = useState<string>('gerenciar_clubes');
  const [masterClubSearchQuery, setMasterClubSearchQuery] = useState('');

  // No celular, sidebar e conteúdo ficam empilhados (grid-cols-1) em vez de
  // lado a lado — trocar de menu não move a viewport, então o conteúdo novo
  // renderiza abaixo da dobra e parece que nada aconteceu. Rola até ele.
  const contentViewportRef = useRef<HTMLDivElement>(null);
  const isFirstMenuRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstMenuRenderRef.current) { isFirstMenuRenderRef.current = false; return; }
    if (window.innerWidth >= 768) return;
    contentViewportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [clubeMenu, plataformaMenu, masterMenu, mainTab]);

  // Gerenciar Listas de Armas (Administrador master only)
  const WEAPON_LOOKUP_KINDS: { value: WeaponLookupOption['kind']; label: string }[] = [
    { value: 'classe', label: 'Classe' },
    { value: 'modelo', label: 'Modelo' },
    { value: 'calibre', label: 'Calibre' },
    { value: 'fabricante', label: 'Fabricante' },
    { value: 'tipo_arma', label: 'Arma é' },
    { value: 'permissao_arma', label: 'Status de permissão' },
  ];
  const [lookupKind, setLookupKind] = useState<WeaponLookupOption['kind']>('classe');
  const [newLookupLabel, setNewLookupLabel] = useState('');
  const [savingLookup, setSavingLookup] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [editingLookupId, setEditingLookupId] = useState<string | null>(null);
  const [editingLookupLabel, setEditingLookupLabel] = useState('');

  const handleAddLookupItem = async () => {
    if (!newLookupLabel.trim()) return;
    setSavingLookup(true);
    setLookupError('');
    const result = await onAddWeaponLookup(lookupKind, newLookupLabel.trim());
    setSavingLookup(false);
    if (result.error) {
      setLookupError(result.error);
    } else {
      setNewLookupLabel('');
    }
  };

  const startEditingLookup = (o: WeaponLookupOption) => {
    setEditingLookupId(o.id);
    setEditingLookupLabel(o.label);
    setLookupError('');
  };

  const handleSaveLookupEdit = async () => {
    if (!editingLookupId || !editingLookupLabel.trim()) return;
    const result = await onUpdateWeaponLookup(editingLookupId, editingLookupLabel.trim());
    if (result.error) {
      setLookupError(result.error);
    } else {
      setEditingLookupId(null);
      setEditingLookupLabel('');
    }
  };

  const handleDeleteLookupItem = async (id: string) => {
    setLookupError('');
    const result = await onRemoveWeaponLookup(id);
    if (result.error) setLookupError(result.error);
  };

  // Master mock states
  const [masterClubs, setMasterClubs] = useState<{ id: string; name: string; location: string; shootersCount: number; status: string; president: string; subDomain?: string }[]>([
    { id: '1', name: 'Unidade Sede (Brasília)', location: 'Brasília - DF', shootersCount: 142, status: 'Ativo', president: 'Guilherme Guedes' },
    { id: '2', name: 'G&G Sobradinho', location: 'Sobradinho - DF', shootersCount: 68, status: 'Ativo', president: 'Gabriel Guedes' },
    { id: '3', name: 'G&G Taguatinga', location: 'Taguatinga - DF', shootersCount: 54, status: 'Ativo', president: 'Carlos Souza' },
    { id: '4', name: 'Estande Alvo Certo (Pendente)', location: 'Goiânia - GO', shootersCount: 0, status: 'Pendente', president: 'Roberto Silva' },
  ]);

  // Synchronize masterClubs with real clubs from database
  React.useEffect(() => {
    if (clubs) {
      setMasterClubs(prevMasterClubs => {
        return clubs.map(c => {
          const existing = prevMasterClubs.find(mc => mc.id === c.id);
          const status = existing ? existing.status : (c.isPremium ? 'Ativo' : 'Pendente');
          const location = (c.city && c.state) ? `${c.city} - ${c.state}` : 'Não Informada';
          const shootersCount = users.filter(u => u.clubId === c.id && u.role === 'member').length;
          return {
            id: c.id,
            name: c.name,
            location,
            shootersCount,
            status,
            president: c.responsibleName || 'Não Informado',
            subDomain: c.subDomain
          };
        });
      });
    }
  }, [clubs, users]);

  const [billingSuccessMsg, setBillingSuccessMsg] = useState('');
  const sendBillingReminder = (msg: string) => {
    setBillingSuccessMsg(msg);
    setTimeout(() => setBillingSuccessMsg(''), 3000);
  };

  const handleToggleClubStatus = (clubId: string) => {
    setMasterClubs(prev => prev.map(c => {
      if (c.id === clubId) {
        const newStatus = c.status === 'Ativo' ? 'Suspenso' : 'Ativo';
        return { ...c, status: newStatus };
      }
      return c;
    }));
  };

  const handleApproveClub = (clubId: string) => {
    setMasterClubs(prev => prev.map(c => {
      if (c.id === clubId) {
        return { ...c, status: 'Ativo' };
      }
      return c;
    }));
  };

  // Plataforma sidebar collapsible sections (accordions)
  const [expandedSections, setExpandedSections] = useState<{ [key: string]: boolean }>({
    clubes: true,
    campeonatos: true,
    adm: false,
    idsc: false,
    site: false,
    integracoes: true
  });

  const toggleSection = (section: string) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  // Create championship state (functional)
  const [champTitle, setChampTitle] = useState('');
  const [champDesc, setChampDesc] = useState('');
  const [champStart, setChampStart] = useState('2026-07-01');
  const [champEnd, setChampEnd] = useState('2026-09-15');
  const [champFee, setChampFee] = useState(100);
  const [selectedMods, setSelectedMods] = useState<string[]>([]);
  const [champStages, setChampStages] = useState(4);
  const [champStatus, setChampStatus] = useState<'open' | 'completed' | 'draft'>('open');
  const [champBanner, setChampBanner] = useState('');
  const [champImageSourceMode, setChampImageSourceMode] = useState<'url' | 'upload' | 'gallery'>('gallery');
  const [createSuccess, setCreateSuccess] = useState(false);
  const [champExtra, setChampExtra] = useState<ChampExtraState>(DEFAULT_CHAMP_EXTRA);
  const [champRegulamentoFile, setChampRegulamentoFile] = useState<File | null>(null);
  const [champSumulaFile, setChampSumulaFile] = useState<File | null>(null);
  const [champError, setChampError] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);

  // Edit championship state (functional)
  const [editingChampId, setEditingChampId] = useState<string | null>(null);
  const [editChampTitle, setEditChampTitle] = useState('');
  const [editChampDesc, setEditChampDesc] = useState('');
  const [editChampStart, setEditChampStart] = useState('');
  const [editChampEnd, setEditChampEnd] = useState('');
  const [editChampFee, setEditChampFee] = useState(100);
  const [editSelectedMods, setEditSelectedMods] = useState<string[]>([]);
  const [editChampStages, setEditChampStages] = useState(4);
  const [editChampStatus, setEditChampStatus] = useState<'open' | 'completed' | 'draft'>('open');
  const [editChampBanner, setEditChampBanner] = useState('');
  const [editChampImageSourceMode, setEditChampImageSourceMode] = useState<'url' | 'upload' | 'gallery'>('gallery');
  const [editSuccess, setEditSuccess] = useState(false);
  const [editChampExtra, setEditChampExtra] = useState<ChampExtraState>(DEFAULT_CHAMP_EXTRA);
  const [editChampRegulamentoFile, setEditChampRegulamentoFile] = useState<File | null>(null);
  const [editChampSumulaFile, setEditChampSumulaFile] = useState<File | null>(null);
  const [editChampError, setEditChampError] = useState('');

  // View registered athletes popup state
  const [selectedChampForInscritosModal, setSelectedChampForInscritosModal] = useState<Championship | null>(null);
  const [inscritosSearchQuery, setInscritosSearchQuery] = useState('');

  // Search filters for the "Campeonatos Cadastrados" and "Etapas Cadastradas" lists
  const [champListSearchQuery, setChampListSearchQuery] = useState('');
  const [stageListSearchQuery, setStageListSearchQuery] = useState('');
  const [clubeChampListSearchQuery, setClubeChampListSearchQuery] = useState('');

  // Default image settings state (functional)
  const [defaultImageSourceMode, setDefaultImageSourceMode] = useState<'url' | 'upload' | 'gallery'>('gallery');
  const [newDefaultImage, setNewDefaultImage] = useState(settings.default_image || '');
  const [defaultImageSuccess, setDefaultImageSuccess] = useState(false);

  React.useEffect(() => {
    if (settings.default_image) {
      setNewDefaultImage(settings.default_image);
    }
  }, [settings.default_image]);

  // Score recording state (functional)
  const [selectedChampId, setSelectedChampId] = useState(championships[0]?.id || '');
  const [selectedRegId, setSelectedRegId] = useState('');
  const [selectedStageNum, setSelectedStageNum] = useState(1);
  const [scoreInput, setScoreInput] = useState('');
  const [timeInput, setTimeInput] = useState('');
  const [scoreSuccess, setScoreSuccess] = useState(false);

  // MOCK states for new features
  // Member signup — "Cadastrar Membros": inicia recolhido e, ao expandir,
  // exibe o formulário completo com todas as informações do atleta.
  const EMPTY_CREATE_MEMBER_FORM = {
    fullName: '', cpf: '', email: '', password: '',
    isCac: false, birthDate: '', sex: '',
    fatherName: '', motherName: '', nationality: '',
    crNumber: '', crValidity: '', militaryRegion: '', clubAffiliationDate: '',
    signatureExpiry: '', annuityPlanId: '', bookNumber: '',
    phone: '',
    cep: '', address: '', addressNumber: '', complement: '', neighborhood: '', city: '', state: '',
  };
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [showCreateMemberForm, setShowCreateMemberForm] = useState(false);
  const [createMemberForm, setCreateMemberForm] = useState(EMPTY_CREATE_MEMBER_FORM);
  const [createMemberDocs, setCreateMemberDocs] = useState<{ rg_cnh: File | null; cr: File | null; declaracao_filiacao: File | null }>({
    rg_cnh: null, cr: null, declaracao_filiacao: null
  });
  const [createMemberDocError, setCreateMemberDocError] = useState('');
  const [creatingMember, setCreatingMember] = useState(false);
  const [createMemberError, setCreateMemberError] = useState('');
  const [createMemberSuccess, setCreateMemberSuccess] = useState('');

  // Member search & filter states
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | 'complete' | 'incomplete'>('all');
  const [memberAnuidadeFilter, setMemberAnuidadeFilter] = useState<'all' | 'active' | 'expired'>('all');

  const [memberEditForm, setMemberEditForm] = useState({
    fullName: '', isCac: false, birthDate: '', sex: '', rg: '', rgIssuer: '', rgIssueDate: '',
    fatherName: '', motherName: '', crNumber: '', crValidity: '', militaryRegion: '', clubAffiliationDate: '', nationality: '',
    phone: '', cep: '', address: '', addressNumber: '', complement: '', neighborhood: '', city: '', state: '',
    guiaTransitoExpiry: '', signatureExpiry: '', annuityPlanId: '', bookNumber: '',
    cpf: '', email: '', newPassword: ''
  });
  const [memberSavingSection, setMemberSavingSection] = useState<string | null>(null);
  const [memberSavedSection, setMemberSavedSection] = useState<string | null>(null);

  // Annuity plans state
  const [annuityPlans, setAnnuityPlans] = useState<AnnuityPlan[]>([]);
  const [planName, setPlanName] = useState('');
  const [planPrice, setPlanPrice] = useState('');
  const [planDesc, setPlanDesc] = useState('');
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planError, setPlanError] = useState('');
  const [planSuccess, setPlanSuccess] = useState('');
  // Mini-gerenciador de planos embutido em Gerenciamento Clube > Cadastrar
  // Membros — cada clube filiado cria/edita os próprios planos ali mesmo
  // (não enxerga Gerenciamento Plataforma > Relatório Financeiro).
  const [showClubPlanManager, setShowClubPlanManager] = useState(false);

  const loadAnnuityPlans = async () => {
    try {
      const r = await fetch('/api/annuity-plans');
      const data = await r.json();
      if (r.ok && data.plans) {
        setAnnuityPlans(data.plans);
      }
    } catch (e) {
      console.error('Error loading annuity plans:', e);
    }
  };

  useEffect(() => {
    loadAnnuityPlans();
  }, []);

  // Tela "Anuidades" (Gerenciamento Plataforma > Clubes) — controle real por
  // ciclo (vencimento + valor + baixa), diferente do AnnuityRoster (só
  // leitura) e do Financeiro da Franquia (só cobrança PIX de clube).
  const ANNUITY_CHARGES_PAGE_SIZE = 20;
  const [annuityChargesKind, setAnnuityChargesKind] = useState<'all' | 'athlete' | 'club'>('all');
  const [annuityChargesStatus, setAnnuityChargesStatus] = useState<'all' | 'pendente' | 'vencida' | 'paga'>('all');
  const [annuityChargesQuery, setAnnuityChargesQuery] = useState('');
  const [annuityChargesPage, setAnnuityChargesPage] = useState(1);
  const [annuityCharges, setAnnuityCharges] = useState<AnnuityCharge[]>([]);
  const [annuityChargesTotal, setAnnuityChargesTotal] = useState(0);
  const [loadingAnnuityCharges, setLoadingAnnuityCharges] = useState(false);
  const [annuitySummary, setAnnuitySummary] = useState<Array<{ kind: string; status: string; count: number; total: number }>>([]);
  const [annuityActionMsg, setAnnuityActionMsg] = useState('');
  const [bulkGeneratingAnnuity, setBulkGeneratingAnnuity] = useState(false);

  const loadAnnuitySummary = async () => {
    if (!currentUser) return;
    try {
      const r = await fetch('/api/annuity-charges/summary', { headers: { 'x-user-id': currentUser.id } });
      const data = await r.json();
      if (r.ok) setAnnuitySummary(data.summary || []);
    } catch (e) { console.error('Error loading annuity summary:', e); }
  };

  const loadAnnuityCharges = async (page: number, kind: string, status: string, q: string) => {
    if (!currentUser) return;
    setLoadingAnnuityCharges(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(ANNUITY_CHARGES_PAGE_SIZE) });
      if (kind !== 'all') params.set('kind', kind);
      if (status !== 'all') params.set('status', status);
      if (q.trim()) params.set('q', q.trim());
      const r = await fetch(`/api/annuity-charges?${params.toString()}`, { headers: { 'x-user-id': currentUser.id } });
      const data = await r.json();
      if (r.ok) {
        setAnnuityCharges(data.charges || []);
        setAnnuityChargesTotal(data.total || 0);
      }
    } catch (e) {
      console.error('Error loading annuity charges:', e);
    } finally {
      setLoadingAnnuityCharges(false);
    }
  };

  const refreshAnnuityScreen = async () => {
    await Promise.all([
      loadAnnuitySummary(),
      loadAnnuityCharges(annuityChargesPage, annuityChargesKind, annuityChargesStatus, annuityChargesQuery),
    ]);
  };

  useEffect(() => {
    if (plataformaMenu !== 'anuidades') return;
    const handle = setTimeout(() => {
      loadAnnuityCharges(annuityChargesPage, annuityChargesKind, annuityChargesStatus, annuityChargesQuery);
    }, annuityChargesQuery ? 350 : 0);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plataformaMenu, annuityChargesPage, annuityChargesKind, annuityChargesStatus, annuityChargesQuery, currentUser?.id]);

  useEffect(() => {
    if (plataformaMenu === 'anuidades') loadAnnuitySummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plataformaMenu, currentUser?.id]);

  useEffect(() => {
    setAnnuityChargesPage(1);
  }, [annuityChargesKind, annuityChargesStatus, annuityChargesQuery]);

  // Registrar baixa (pagamento manual ou visualização de uma cobrança)
  const [baixaTarget, setBaixaTarget] = useState<AnnuityCharge | null>(null);
  const [baixaForm, setBaixaForm] = useState({ paymentMethod: 'pix', paymentNote: '', amount: '', paidAt: '' });
  const [savingBaixa, setSavingBaixa] = useState(false);
  const [baixaError, setBaixaError] = useState('');

  const startBaixa = (charge: AnnuityCharge) => {
    setBaixaTarget(charge);
    setBaixaForm({ paymentMethod: 'pix', paymentNote: '', amount: String(charge.amount), paidAt: new Date().toISOString().slice(0, 10) });
    setBaixaError('');
  };

  const handleConfirmBaixa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baixaTarget || !currentUser) return;
    setSavingBaixa(true);
    setBaixaError('');
    try {
      const r = await fetch(`/api/annuity-charges/${baixaTarget.id}/baixa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
        body: JSON.stringify({
          paymentMethod: baixaForm.paymentMethod,
          paymentNote: baixaForm.paymentNote || null,
          amount: Number(baixaForm.amount) || baixaTarget.amount,
          paidAt: baixaForm.paidAt ? new Date(baixaForm.paidAt).toISOString() : undefined,
        })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao registrar baixa.');
      setBaixaTarget(null);
      setAnnuityActionMsg(`Baixa de "${baixaTarget.subjectName}" registrada — próximo ciclo já gerado.`);
      setTimeout(() => setAnnuityActionMsg(''), 6000);
      await refreshAnnuityScreen();
    } catch (err: any) {
      setBaixaError(err.message || 'Erro ao registrar baixa.');
    } finally {
      setSavingBaixa(false);
    }
  };

  // Registrar nova cobrança manual (atleta ou clube)
  const [creatingChargeOpen, setCreatingChargeOpen] = useState(false);
  const [createChargeForm, setCreateChargeForm] = useState({ kind: 'athlete' as 'athlete' | 'club', clubId: '', amount: '', dueDate: '', recurrenceMonths: '12' });
  const [createChargeAthleteQuery, setCreateChargeAthleteQuery] = useState('');
  const [createChargeAthleteResults, setCreateChargeAthleteResults] = useState<Array<{ id: string; fullName: string; cpf: string }>>([]);
  const [createChargeAthlete, setCreateChargeAthlete] = useState<{ id: string; fullName: string; cpf: string } | null>(null);
  const [savingCreateCharge, setSavingCreateCharge] = useState(false);
  const [createChargeError, setCreateChargeError] = useState('');

  const openCreateCharge = (kind: 'athlete' | 'club') => {
    setCreateChargeForm({ kind, clubId: '', amount: '', dueDate: '', recurrenceMonths: '12' });
    setCreateChargeAthlete(null);
    setCreateChargeAthleteQuery('');
    setCreateChargeAthleteResults([]);
    setCreateChargeError('');
    setCreatingChargeOpen(true);
  };

  const handleCreateCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (createChargeForm.kind === 'athlete' && !createChargeAthlete) {
      setCreateChargeError('Selecione o atleta.');
      return;
    }
    if (createChargeForm.kind === 'club' && !createChargeForm.clubId) {
      setCreateChargeError('Selecione o clube.');
      return;
    }
    if (!createChargeForm.amount || !createChargeForm.dueDate) {
      setCreateChargeError('Informe o valor e o vencimento.');
      return;
    }
    setSavingCreateCharge(true);
    setCreateChargeError('');
    try {
      const r = await fetch('/api/annuity-charges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
        body: JSON.stringify({
          kind: createChargeForm.kind,
          userId: createChargeForm.kind === 'athlete' ? createChargeAthlete?.id : undefined,
          clubId: createChargeForm.kind === 'club' ? createChargeForm.clubId : undefined,
          amount: Number(createChargeForm.amount),
          dueDate: createChargeForm.dueDate,
          recurrenceMonths: Number(createChargeForm.recurrenceMonths) || 12,
        })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao registrar cobrança.');
      setCreatingChargeOpen(false);
      setAnnuityActionMsg('Cobrança de anuidade registrada.');
      setTimeout(() => setAnnuityActionMsg(''), 6000);
      await refreshAnnuityScreen();
    } catch (err: any) {
      setCreateChargeError(err.message || 'Erro ao registrar cobrança.');
    } finally {
      setSavingCreateCharge(false);
    }
  };

  const handleBulkGenerateAnnuity = async () => {
    if (!currentUser) return;
    setBulkGeneratingAnnuity(true);
    try {
      const r = await fetch('/api/annuity-charges/bulk-generate', {
        method: 'POST',
        headers: { 'x-user-id': currentUser.id }
      });
      const data = await r.json();
      if (r.ok) {
        setAnnuityActionMsg(`Geradas ${data.athletesCreated} cobrança(s) de atleta e ${data.clubsCreated} de clube que ainda não tinham ciclo.`);
        setTimeout(() => setAnnuityActionMsg(''), 8000);
        await refreshAnnuityScreen();
      }
    } catch (e) {
      console.error('Error bulk-generating annuity charges:', e);
    } finally {
      setBulkGeneratingAnnuity(false);
    }
  };

  // Faturamento entre clube filiado e clube franqueador (Percentual Clube).
  // Club_admin vê só o próprio clube; master_admin (sem clubId) vê todos —
  // usado tanto no card "Financeiro" do clube quanto em "Gestão de Cobranças".
  const [invoiceEntries, setInvoiceEntries] = useState<Array<{
    clubId: string; clubName: string; creditorClubId: string; creditorClubName: string;
    totalOwed: number; count: number; registrations: any[];
  }>>([]);
  const [invoiceHistory, setInvoiceHistory] = useState<Array<{
    id: string; clubId: string; clubName: string; creditorClubId: string; creditorClubName: string;
    totalAmount: number; status: string; pixCopiaECola?: string; txId?: string; createdAt: string; approvedAt?: string;
  }>>([]);
  const [generatingInvoiceKey, setGeneratingInvoiceKey] = useState<string | null>(null);
  const [invoicePixModal, setInvoicePixModal] = useState<{ pixCopiaECola: string; txId: string } | null>(null);
  const [invoiceError, setInvoiceError] = useState('');

  const loadClubInvoiceData = async (allClubs: boolean) => {
    if (!currentUser) return;
    try {
      const summaryUrl = allClubs ? '/api/club-invoices/unbilled-summary' : `/api/club-invoices/unbilled-summary?clubId=${currentUser.clubId}`;
      const historyUrl = allClubs ? '/api/club-invoices' : `/api/club-invoices?clubId=${currentUser.clubId}`;
      const [summaryRes, historyRes] = await Promise.all([
        fetch(summaryUrl, { headers: { 'x-user-id': currentUser.id } }),
        fetch(historyUrl, { headers: { 'x-user-id': currentUser.id } }),
      ]);
      const summaryData = await summaryRes.json();
      const historyData = await historyRes.json();
      if (summaryRes.ok) setInvoiceEntries(summaryData.entries || []);
      if (historyRes.ok) setInvoiceHistory(historyData.invoices || []);
    } catch (e) {
      console.error('Error loading club invoice data:', e);
    }
  };

  const handleGenerateInvoice = async (clubId: string, creditorClubId: string) => {
    if (!currentUser) return;
    const key = `${clubId}::${creditorClubId}`;
    setGeneratingInvoiceKey(key);
    setInvoiceError('');
    try {
      const res = await fetch('/api/club-invoices/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
        body: JSON.stringify({ clubId, creditorClubId }),
      });
      const data = await res.json();
      if (!res.ok || !data.pixCopiaECola || !data.txId) throw new Error(data.error || 'Erro ao gerar fatura.');
      setInvoicePixModal({ pixCopiaECola: data.pixCopiaECola, txId: data.txId });
      await loadClubInvoiceData(currentUser.role === 'master_admin');
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setInvoiceError(err.message || 'Erro ao gerar fatura.');
    } finally {
      setGeneratingInvoiceKey(null);
    }
  };

  const handleCancelInvoice = async (invoiceId: string) => {
    if (!currentUser) return;
    if (!window.confirm('Deseja realmente cancelar esta cobrança pendente? As inscrições serão liberadas para serem faturadas novamente.')) return;
    try {
      const res = await fetch(`/api/club-invoices/${invoiceId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao cancelar fatura.');
      await loadClubInvoiceData(currentUser.role === 'master_admin');
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      alert(err.message || 'Erro ao cancelar fatura.');
    }
  };

  // Detalhamento por campeonato (Gerenciamento Clube > Financeiro): abre ao
  // clicar numa linha da tabela "Inscrições do Clube por Campeonato", com
  // quebra por etapa/atleta e opção de pagar só as pendências daquele
  // campeonato (em vez da fatura consolidada com todos os campeonatos do
  // mesmo credor que o botão "Fatura com o Clube Franqueador" gera).
  const [financeiroDetailChampionshipId, setFinanceiroDetailChampionshipId] = useState<string | null>(null);
  const [generatingChampInvoice, setGeneratingChampInvoice] = useState(false);
  const [champInvoicePixModal, setChampInvoicePixModal] = useState<{ pixCopiaECola: string; txId: string } | null>(null);
  const [champInvoiceError, setChampInvoiceError] = useState('');

  const handleGenerateChampionshipInvoice = async (championshipId: string, clubId: string, creditorClubId: string) => {
    if (!currentUser) return;
    setGeneratingChampInvoice(true);
    setChampInvoiceError('');
    try {
      const res = await fetch('/api/club-invoices/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
        body: JSON.stringify({ clubId, creditorClubId, championshipId }),
      });
      const data = await res.json();
      if (!res.ok || !data.pixCopiaECola || !data.txId) throw new Error(data.error || 'Erro ao gerar fatura.');
      setChampInvoicePixModal({ pixCopiaECola: data.pixCopiaECola, txId: data.txId });
      await loadClubInvoiceData(currentUser.role === 'master_admin');
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setChampInvoiceError(err.message || 'Erro ao gerar fatura.');
    } finally {
      setGeneratingChampInvoice(false);
    }
  };

  useEffect(() => {
    if (mainTab === 'clube' && clubeMenu === 'financeiro') {
      loadClubInvoiceData(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubeMenu, mainTab, currentUser?.id]);

  // Financeiro da Franquia (Gerenciamento Plataforma): visão de CREDOR — o
  // que os clubes filiados devem à franquia, além do status de anuidade de
  // atletas e de clubes filiados. Endereço certo per arquitetura de dois
  // níveis (franquia vs master) — antes ficava (errado) em "Gestão de
  // Cobranças" do Administrador Master.
  const [franchiseInvoiceEntries, setFranchiseInvoiceEntries] = useState<Array<{
    clubId: string; clubName: string; creditorClubId: string; creditorClubName: string;
    totalOwed: number; count: number; registrations: any[];
  }>>([]);
  const [franchiseInvoiceHistory, setFranchiseInvoiceHistory] = useState<Array<{
    id: string; clubId: string; clubName: string; creditorClubId: string; creditorClubName: string;
    totalAmount: number; status: string; pixCopiaECola?: string; txId?: string; createdAt: string; approvedAt?: string;
  }>>([]);
  const [chargingClubAnnuityId, setChargingClubAnnuityId] = useState<string | null>(null);
  const [clubAnnuityPixModal, setClubAnnuityPixModal] = useState<{ pixCopiaECola: string; txId: string } | null>(null);
  const [franchiseFinanceError, setFranchiseFinanceError] = useState('');

  const [annuityPayments, setAnnuityPayments] = useState<AnnuityPayment[]>([]);
  const loadAnnuityPayments = async () => {
    if (!currentUser) return;
    try {
      const res = await fetch('/api/finance/annuity-payments', { headers: { 'x-user-id': currentUser.id } });
      if (res.ok) setAnnuityPayments(await res.json());
    } catch (e) {
      console.error('Error loading annuity payments:', e);
    }
  };

  const loadFranchiseFinanceData = async () => {
    if (!currentUser?.clubId) return;
    loadAnnuityPayments();
    try {
      const [summaryRes, historyRes] = await Promise.all([
        fetch(`/api/club-invoices/unbilled-summary?creditorClubId=${currentUser.clubId}`, { headers: { 'x-user-id': currentUser.id } }),
        fetch(`/api/club-invoices?creditorClubId=${currentUser.clubId}`, { headers: { 'x-user-id': currentUser.id } }),
      ]);
      const summaryData = await summaryRes.json();
      const historyData = await historyRes.json();
      if (summaryRes.ok) setFranchiseInvoiceEntries(summaryData.entries || []);
      if (historyRes.ok) setFranchiseInvoiceHistory(historyData.invoices || []);
    } catch (e) {
      console.error('Error loading franchise finance data:', e);
    }
  };

  const handleChargeClubAnnuity = async (clubId: string) => {
    if (!currentUser) return;
    setChargingClubAnnuityId(clubId);
    setFranchiseFinanceError('');
    try {
      const res = await fetch(`/api/clubs/${clubId}/annuity/charge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser.id },
      });
      const data = await res.json();
      if (!res.ok || !data.pixCopiaECola || !data.txId) throw new Error(data.error || 'Erro ao gerar cobrança de anuidade.');
      setClubAnnuityPixModal({ pixCopiaECola: data.pixCopiaECola, txId: data.txId });
    } catch (err: any) {
      setFranchiseFinanceError(err.message || 'Erro ao gerar cobrança de anuidade.');
    } finally {
      setChargingClubAnnuityId(null);
    }
  };

  useEffect(() => {
    if (mainTab === 'plataforma' && plataformaMenu === 'financeiro_franquia') {
      loadFranchiseFinanceData();
    }
    if (mainTab === 'plataforma' && plataformaMenu === 'relatorio_financeiro') {
      loadAnnuityPayments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainTab, plataformaMenu, currentUser?.id]);

  // "Inscrições" (Gerenciamento Plataforma > Campeonatos): resumo de pagas x
  // pendentes por campeonato, com drill-down por clube do atleta — valor
  // sempre líquido pra franquia (club_owed_amount quando existir, senão o
  // valorPago cheio), já que o propósito é a franquia saber quanto tem a
  // receber de cada clube.
  const [inscricoesDrillDown, setInscricoesDrillDown] = useState<{ championshipId: string; status: 'approved' | 'pending' } | null>(null);

  const handleSaveAnnuityPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanError('');
    setPlanSuccess('');
    if (!planName.trim() || !planPrice || Number(planPrice) < 0) {
      setPlanError('Informe o nome do plano e um valor válido.');
      return;
    }
    setSavingPlan(true);
    try {
      const isEditing = Boolean(editingPlanId);
      const url = isEditing ? `/api/annuity-plans/${editingPlanId}` : '/api/annuity-plans';
      const method = isEditing ? 'PUT' : 'POST';

      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({
          name: planName.trim(),
          price: Number(planPrice),
          description: planDesc.trim() || null
        })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao salvar plano de anuidade');
      setPlanSuccess(`✅ ${data.message}`);
      setEditingPlanId(null);
      setPlanName('');
      setPlanPrice('');
      setPlanDesc('');
      await loadAnnuityPlans();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setPlanError(err.message);
    } finally {
      setSavingPlan(false);
    }
  };

  const startEditingPlan = (p: AnnuityPlan) => {
    setEditingPlanId(p.id);
    setPlanName(p.name);
    setPlanPrice(String(p.price));
    setPlanDesc(p.description || '');
    setPlanError(''); setPlanSuccess('');
  };

  const cancelEditingPlan = () => {
    setEditingPlanId(null);
    setPlanName('');
    setPlanPrice('');
    setPlanDesc('');
  };

  const handleDeletePlan = async (id: string, name: string) => {
    if (!window.confirm(`Deseja realmente excluir o plano de anuidade "${name}"?`)) return;
    setPlanError(''); setPlanSuccess('');
    try {
      const r = await fetch(`/api/annuity-plans/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Erro ao excluir plano');
      setPlanSuccess(`✅ ${data.message}`);
      if (editingPlanId === id) cancelEditingPlan();
      await loadAnnuityPlans();
      if (onRefreshData) await onRefreshData();
    } catch (err: any) {
      setPlanError(err.message);
    }
  };

  const baseClubMembers = React.useMemo(() => {
    const targetClubId = currentUser?.clubId || clubs[0]?.id || 'club_aranas';
    return users.filter(u => {
      const matchClub = targetClubId === 'club_aranas'
        ? (u.clubId === targetClubId || !u.clubId)
        : (u.clubId === targetClubId);
      return matchClub && u.role === 'member';
    });
  }, [users, currentUser?.clubId, clubs]);

  const clubMembers = React.useMemo(() => {
    return baseClubMembers.filter(m => {
      // 1. Text Search (name, CPF, email, CR, RG)
      if (memberSearchQuery.trim()) {
        const q = normalizeSearchText(memberSearchQuery.trim());
        const matchName = normalizeSearchText(m.fullName).includes(q);
        const matchCpf = normalizeSearchText(m.cpf).includes(q);
        const matchEmail = normalizeSearchText(m.email).includes(q);
        const matchCr = normalizeSearchText(m.crNumber).includes(q);
        const matchRg = normalizeSearchText(m.rg).includes(q);
        if (!matchName && !matchCpf && !matchEmail && !matchCr && !matchRg) return false;
      }

      // 2. Profile completeness filter
      if (memberStatusFilter === 'complete' && !m.isProfileComplete) return false;
      if (memberStatusFilter === 'incomplete' && m.isProfileComplete) return false;

      // 3. Anuidade / signatureExpiry filter
      if (memberAnuidadeFilter !== 'all') {
        const today = new Date().toISOString().split('T')[0];
        const expiry = m.signatureExpiry ? m.signatureExpiry.split('T')[0] : '';
        const isActive = Boolean(expiry && expiry >= today);
        if (memberAnuidadeFilter === 'active' && !isActive) return false;
        if (memberAnuidadeFilter === 'expired' && isActive) return false;
      }

      return true;
    });
  }, [baseClubMembers, memberSearchQuery, memberStatusFilter, memberAnuidadeFilter]);

  const selectedMember = baseClubMembers.find(m => m.id === selectedMemberId) || null;

  useEffect(() => {
    if (!selectedMember) return;
    setMemberEditForm({
      fullName: selectedMember.fullName || '',
      isCac: Boolean(selectedMember.isCac),
      birthDate: selectedMember.birthDate || '',
      sex: selectedMember.sex || '',
      rg: selectedMember.rg || '',
      rgIssuer: selectedMember.rgIssuer || '',
      rgIssueDate: selectedMember.rgIssueDate || '',
      fatherName: selectedMember.fatherName || '',
      motherName: selectedMember.motherName || '',
      crNumber: selectedMember.crNumber || '',
      crValidity: selectedMember.crValidity || '',
      militaryRegion: selectedMember.militaryRegion || '',
      clubAffiliationDate: selectedMember.clubAffiliationDate || '',
      nationality: selectedMember.nationality || '',
      phone: selectedMember.phone || '',
      cep: selectedMember.cep || '',
      address: selectedMember.address || '',
      addressNumber: selectedMember.addressNumber || '',
      complement: selectedMember.complement || '',
      neighborhood: selectedMember.neighborhood || '',
      city: selectedMember.city || '',
      state: selectedMember.state || '',
      guiaTransitoExpiry: selectedMember.guiaTransitoExpiry || '',
      signatureExpiry: selectedMember.signatureExpiry ? selectedMember.signatureExpiry.split('T')[0] : '',
      annuityPlanId: selectedMember.annuityPlanId || '',
      bookNumber: selectedMember.bookNumber || '',
      cpf: selectedMember.cpf || '',
      email: selectedMember.email || '',
      newPassword: ''
    });
  }, [selectedMember?.id]);

  const handleCreateMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateMemberError('');
    setCreateMemberSuccess('');
    if (!createMemberForm.fullName.trim() || !createMemberForm.cpf.trim() || !createMemberForm.email.trim() || !createMemberForm.password.trim()) {
      setCreateMemberError('Preencha nome completo, CPF, e-mail e senha inicial.');
      return;
    }
    setCreatingMember(true);
    const payload = {
      fullName: createMemberForm.fullName.trim(),
      cpf: createMemberForm.cpf.trim(),
      email: createMemberForm.email.trim(),
      password: createMemberForm.password,
      isCac: createMemberForm.isCac,
      birthDate: createMemberForm.birthDate || null,
      sex: createMemberForm.sex || null,
      fatherName: createMemberForm.fatherName || null,
      motherName: createMemberForm.motherName || null,
      nationality: createMemberForm.nationality || null,
      crNumber: createMemberForm.isCac ? (createMemberForm.crNumber || null) : null,
      crValidity: createMemberForm.isCac ? (createMemberForm.crValidity || null) : null,
      militaryRegion: createMemberForm.isCac ? (createMemberForm.militaryRegion || null) : null,
      clubAffiliationDate: createMemberForm.isCac ? (createMemberForm.clubAffiliationDate || null) : null,
      signatureExpiry: createMemberForm.signatureExpiry || null,
      annuityPlanId: createMemberForm.annuityPlanId || null,
      bookNumber: createMemberForm.bookNumber || null,
      phone: createMemberForm.phone || null,
      cep: createMemberForm.cep || null,
      address: createMemberForm.address || null,
      addressNumber: createMemberForm.addressNumber || null,
      complement: createMemberForm.complement || null,
      neighborhood: createMemberForm.neighborhood || null,
      city: createMemberForm.city || null,
      state: createMemberForm.state || null,
    };
    const result = await onCreateMember(payload);
    if (result.user) {
      // Faz upload de documentos opcionais anexados durante o cadastro
      const docsToUpload: Array<[string, File | null]> = [
        ['rg_cnh', createMemberDocs.rg_cnh],
        ...(createMemberForm.isCac ? [
          ['cr', createMemberDocs.cr] as [string, File | null],
          ['declaracao_filiacao', createMemberDocs.declaracao_filiacao] as [string, File | null],
        ] : []),
      ];
      for (const [kind, file] of docsToUpload) {
        if (file) {
          await onUploadMemberDocument(result.user.id, kind, file);
        }
      }
      setCreatingMember(false);
      setCreateMemberForm(EMPTY_CREATE_MEMBER_FORM);
      setCreateMemberDocs({ rg_cnh: null, cr: null, declaracao_filiacao: null });
      setCreateMemberDocError('');
      setShowCreateMemberForm(false);
      setCreateMemberSuccess(`Membro "${result.user.fullName}" cadastrado com sucesso!`);
      setTimeout(() => setCreateMemberSuccess(''), 5000);
    } else {
      setCreatingMember(false);
      setCreateMemberError(result.error || 'Erro ao cadastrar membro.');
    }
  };

  // "Novo Clube" (Gerenciamento Plataforma) — quick-create a club plus its
  // club_admin login; the club later completes endereço/documentos itself
  // through the same PATCH /api/clubs/:id used by "Meu Cadastro".
  // "Novo Clube" (Gerenciamento Plataforma) — create & edit clubs
  const [novoClubeListSearchQuery, setNovoClubeListSearchQuery] = useState('');
  const [createClubForm, setCreateClubForm] = useState({
    name: '', fantasyName: '', cnpj: '', responsibleName: '', email: '', password: '', phone: '', crNumber: '',
    crValidity: '', annuityDueDate: '', annuityPrice: '',
    cep: '', address: '', addressNumber: '', complement: '', neighborhood: '', city: '', state: ''
  });
  const [creatingClub, setCreatingClub] = useState(false);
  const [createClubError, setCreateClubError] = useState('');
  const [createClubSuccess, setCreateClubSuccess] = useState(false);

  const [editingClub, setEditingClub] = useState<Club | null>(null);
  const [editingClubForm, setEditingClubForm] = useState({
    name: '', fantasyName: '', cnpj: '', crNumber: '', crValidity: '', annuityDueDate: '', annuityPrice: '', responsibleName: '', email: '', phone: '',
    cep: '', address: '', addressNumber: '', complement: '', neighborhood: '', city: '', state: '',
    latitude: '', longitude: '', checkinRadiusMeters: '500'
  });
  const [savingEditClub, setSavingEditClub] = useState(false);
  const [editClubError, setEditClubError] = useState('');
  const [editClubSuccess, setEditClubSuccess] = useState(false);

  const handleCreateClubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateClubError('');
    setCreatingClub(true);
    const result = await onCreateClub(createClubForm);
    setCreatingClub(false);
    if (result.club) {
      setCreateClubForm({ name: '', cnpj: '', responsibleName: '', email: '', password: '', phone: '', crNumber: '', crValidity: '', annuityDueDate: '', annuityPrice: '', cep: '', address: '', addressNumber: '', complement: '', neighborhood: '', city: '', state: '' });
      setCreateClubSuccess(true);
      setTimeout(() => setCreateClubSuccess(false), 2500);
      if (onRefreshData) await onRefreshData();
    } else {
      setCreateClubError(result.error || 'Erro ao cadastrar clube.');
    }
  };

  // "Novo Atleta" (Gerenciamento Plataforma > Clubes) — cadastro de atleta pelo
  // master_admin em qualquer clube da plataforma, com listagem/busca de todos
  // os atletas já cadastrados (mesmo padrão de "Novo Clube").
  const [createAthleteForm, setCreateAthleteForm] = useState({ fullName: '', cpf: '', email: '', password: '', clubId: '' });
  const [creatingAthlete, setCreatingAthlete] = useState(false);
  const [createAthleteError, setCreateAthleteError] = useState('');
  const [createAthleteSuccess, setCreateAthleteSuccess] = useState(false);
  const [athleteSearchQuery, setAthleteSearchQuery] = useState('');
  const [athleteClubFilter, setAthleteClubFilter] = useState('');
  const [athleteAnnuityFilter, setAthleteAnnuityFilter] = useState('');

  // Paginação real (server-side) da lista "Atletas Cadastrados" — diferente do
  // resto do painel, que opera sobre o array `users` já carregado inteiro no
  // cliente, aqui são 1000+ cadastros nacionais e o gestor da franquia precisa
  // folhear todos eles sem precisar saber o CPF de antemão.
  const ATHLETES_PAGE_SIZE = 30;
  const [athletePage, setAthletePage] = useState(1);
  const [pagedAthletes, setPagedAthletes] = useState<User[]>([]);
  const [pagedAthletesTotal, setPagedAthletesTotal] = useState(0);
  const [loadingAthletes, setLoadingAthletes] = useState(false);

  const loadPagedAthletes = async (page: number, q: string, clubId: string, annuityStatusFilter: string) => {
    if (!currentUser) return;
    setLoadingAthletes(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(ATHLETES_PAGE_SIZE) });
      if (q.trim()) params.set('q', q.trim());
      if (clubId) params.set('clubId', clubId);
      if (annuityStatusFilter) params.set('annuityStatus', annuityStatusFilter);
      const token = localStorage.getItem('gg_token');
      const r = await fetch(`/api/admin/athletes?${params.toString()}`, {
        headers: {
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
          'x-user-id': currentUser.id
        }
      });
      const data = await r.json();
      if (r.ok) {
        setPagedAthletes(data.athletes || []);
        setPagedAthletesTotal(data.total || 0);
      }
    } catch (e) {
      console.error('Error loading paged athletes:', e);
    } finally {
      setLoadingAthletes(false);
    }
  };

  // Recarrega ao trocar de página e, com debounce, a cada letra digitada na
  // busca (voltando sempre para a página 1 numa busca nova).
  useEffect(() => {
    if (plataformaMenu !== 'novo_atleta') return;
    const handle = setTimeout(() => {
      loadPagedAthletes(athletePage, athleteSearchQuery, athleteClubFilter, athleteAnnuityFilter);
    }, athleteSearchQuery ? 350 : 0);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plataformaMenu, athletePage, athleteSearchQuery, athleteClubFilter, athleteAnnuityFilter, currentUser?.id]);

  useEffect(() => {
    setAthletePage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [athleteSearchQuery, athleteClubFilter, athleteAnnuityFilter]);

  const handleCreateAthleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateAthleteError('');
    if (!createAthleteForm.clubId) {
      setCreateAthleteError('Selecione o clube do atleta.');
      return;
    }
    setCreatingAthlete(true);
    const result = await onCreateMember(createAthleteForm);
    setCreatingAthlete(false);
    if (result.user) {
      setCreateAthleteForm({ fullName: '', cpf: '', email: '', password: '', clubId: '' });
      setCreateAthleteSuccess(true);
      setTimeout(() => setCreateAthleteSuccess(false), 2500);
      if (onRefreshData) await onRefreshData();
      await loadPagedAthletes(athletePage, athleteSearchQuery, athleteClubFilter, athleteAnnuityFilter);
    } else {
      setCreateAthleteError(result.error || 'Erro ao cadastrar atleta.');
    }
  };

  // Excluir atleta (Novo Atleta): popup mostra o que será apagado e exige
  // digitar "ciente"; a exclusão não tem volta.
  type AthleteDeleteSummary = {
    fullName: string; championshipResults: number; trainings: number; posts: number;
    also: { registrationsWithoutResult: number; paidRegistrations: number; comments: number; weapons: number };
  };
  const [deleteAthleteTarget, setDeleteAthleteTarget] = useState<User | null>(null);
  const [deleteAthleteSummary, setDeleteAthleteSummary] = useState<AthleteDeleteSummary | null>(null);
  const [deleteAthleteLoading, setDeleteAthleteLoading] = useState(false);
  const [deleteAthleteConfirm, setDeleteAthleteConfirm] = useState('');
  const [deletingAthlete, setDeletingAthlete] = useState(false);
  const [deleteAthleteError, setDeleteAthleteError] = useState('');
  const [athleteActionMsg, setAthleteActionMsg] = useState('');

  const openDeleteAthlete = async (athlete: User) => {
    setDeleteAthleteTarget(athlete);
    setDeleteAthleteSummary(null);
    setDeleteAthleteConfirm('');
    setDeleteAthleteError('');
    setDeleteAthleteLoading(true);
    try {
      const res = await fetch(`/api/admin/athletes/${athlete.id}/delete-summary`, { headers: { 'x-user-id': currentUser?.id || '' } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao levantar os dados do atleta.');
      setDeleteAthleteSummary(data);
    } catch (err: any) {
      setDeleteAthleteError(err.message || 'Erro ao levantar os dados do atleta.');
    } finally {
      setDeleteAthleteLoading(false);
    }
  };

  const closeDeleteAthlete = () => {
    if (deletingAthlete) return;
    setDeleteAthleteTarget(null);
    setDeleteAthleteSummary(null);
    setDeleteAthleteConfirm('');
    setDeleteAthleteError('');
  };

  const confirmDeleteAthlete = async () => {
    if (!deleteAthleteTarget || deleteAthleteConfirm.trim().toLowerCase() !== 'ciente') return;
    setDeletingAthlete(true);
    setDeleteAthleteError('');
    try {
      const res = await fetch(`/api/admin/athletes/${deleteAthleteTarget.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
        body: JSON.stringify({ confirm: deleteAthleteConfirm.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao excluir o atleta.');
      const name = deleteAthleteTarget.fullName;
      setDeleteAthleteTarget(null);
      setDeleteAthleteSummary(null);
      setDeleteAthleteConfirm('');
      setAthleteActionMsg(`Atleta "${name}" excluído definitivamente.`);
      setTimeout(() => setAthleteActionMsg(''), 6000);
      if (onRefreshData) await onRefreshData();
      await loadPagedAthletes(athletePage, athleteSearchQuery, athleteClubFilter, athleteAnnuityFilter);
    } catch (err: any) {
      setDeleteAthleteError(err.message || 'Erro ao excluir o atleta.');
    } finally {
      setDeletingAthlete(false);
    }
  };

  // Nova senha de acesso do atleta: gerada no servidor e exibida uma única vez.
  const [resetAthleteTarget, setResetAthleteTarget] = useState<User | null>(null);
  const [resettingAthlete, setResettingAthlete] = useState(false);
  const [resetAthletePassword, setResetAthletePassword] = useState('');
  const [resetAthleteError, setResetAthleteError] = useState('');
  const [resetCopied, setResetCopied] = useState(false);

  const generateAthletePassword = async () => {
    if (!resetAthleteTarget) return;
    setResettingAthlete(true);
    setResetAthleteError('');
    try {
      const token = localStorage.getItem('gg_token');
      const res = await fetch(`/api/admin/athletes/${resetAthleteTarget.id}/reset-password`, {
        method: 'POST',
        headers: {
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
          'x-user-id': currentUser?.id || ''
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar nova senha.');
      setResetAthletePassword(data.password);
    } catch (err: any) {
      setResetAthleteError(err.message || 'Erro ao gerar nova senha.');
    } finally {
      setResettingAthlete(false);
    }
  };

  const closeResetAthlete = () => {
    setResetAthleteTarget(null);
    setResetAthletePassword('');
    setResetAthleteError('');
    setResetCopied(false);
  };

  // Editar atleta (Novo Atleta) — formulário único com todos os dados do
  // atleta (igual ao whitelist de USER_PROFILE_COLUMNS no servidor, mais
  // clube/CPF/e-mail, exclusivos de quem gerencia a franquia), incluindo a
  // anuidade — em vez do fluxo seccionado de "Cadastrar Membros", aqui é tudo
  // num formulário só, salvo de uma vez.
  const EMPTY_EDIT_ATHLETE_FORM = {
    clubId: '', fullName: '', cpf: '', email: '',
    birthDate: '', sex: '', rg: '', rgIssuer: '', rgIssueDate: '',
    fatherName: '', motherName: '', crNumber: '', crValidity: '', militaryRegion: '', nationality: '',
    phone: '',
    cep: '', address: '', addressNumber: '', complement: '', neighborhood: '', city: '', state: '',
    guiaTransitoExpiry: '', signatureExpiry: '', annuityPlanId: '', bookNumber: '', clubAffiliationDate: '',
  };
  const [editingAthlete, setEditingAthlete] = useState<User | null>(null);
  const [editAthleteForm, setEditAthleteForm] = useState(EMPTY_EDIT_ATHLETE_FORM);
  const [editAthleteIsCac, setEditAthleteIsCac] = useState(false);
  const [savingEditAthlete, setSavingEditAthlete] = useState(false);
  const [editAthleteError, setEditAthleteError] = useState('');
  const [editAthleteSuccess, setEditAthleteSuccess] = useState(false);
  const canEditAthleteClubCpfEmail = currentUser?.role === 'master_admin' || currentUser?.role === 'club_admin';

  const startEditingAthlete = (athlete: User) => {
    setEditingAthlete(athlete);
    setEditAthleteForm({
      clubId: athlete.clubId || '', fullName: athlete.fullName || '', cpf: athlete.cpf || '', email: athlete.email || '',
      birthDate: athlete.birthDate || '', sex: athlete.sex || '', rg: athlete.rg || '',
      rgIssuer: athlete.rgIssuer || '', rgIssueDate: athlete.rgIssueDate || '',
      fatherName: athlete.fatherName || '', motherName: athlete.motherName || '',
      crNumber: athlete.crNumber || '', crValidity: athlete.crValidity || '',
      militaryRegion: athlete.militaryRegion || '', nationality: athlete.nationality || '',
      phone: athlete.phone || '',
      cep: athlete.cep || '', address: athlete.address || '', addressNumber: athlete.addressNumber || '',
      complement: athlete.complement || '', neighborhood: athlete.neighborhood || '',
      city: athlete.city || '', state: athlete.state || '',
      guiaTransitoExpiry: athlete.guiaTransitoExpiry || '', signatureExpiry: athlete.signatureExpiry || '',
      annuityPlanId: athlete.annuityPlanId || '', bookNumber: athlete.bookNumber || '',
      clubAffiliationDate: athlete.clubAffiliationDate || '',
    });
    setEditAthleteIsCac(Boolean(athlete.isCac));
    setEditAthleteError('');
    setEditAthleteSuccess(false);
  };

  const handleSaveEditAthlete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAthlete) return;
    setSavingEditAthlete(true);
    setEditAthleteError('');
    // Datas/texto em branco viram null (não string vazia) para não quebrar as
    // colunas DATE no banco quando o diretor deixa um campo sem preencher.
    const payload: Record<string, unknown> = { isCac: editAthleteIsCac };
    for (const [key, value] of Object.entries(editAthleteForm) as [string, string][]) {
      payload[key] = value.trim() === '' ? null : value;
    }
    // Campos de CAC não gravam se o atleta não é CAC, mesmo que algo tenha
    // ficado preenchido no form antes de desmarcar o toggle.
    if (!editAthleteIsCac) {
      payload.crNumber = null;
      payload.crValidity = null;
      payload.militaryRegion = null;
      payload.clubAffiliationDate = null;
    }
    const ok = await onUpdateMemberProfile(editingAthlete.id, payload);
    setSavingEditAthlete(false);
    if (ok) {
      setEditAthleteSuccess(true);
      if (onRefreshData) await onRefreshData();
      await loadPagedAthletes(athletePage, athleteSearchQuery, athleteClubFilter, athleteAnnuityFilter);
      setTimeout(() => {
        setEditAthleteSuccess(false);
        setEditingAthlete(null);
      }, 1200);
    } else {
      setEditAthleteError('Erro ao salvar dados do atleta.');
    }
  };

  const startEditingClub = (club: Club) => {
    setEditingClub(club);
    setEditClubError('');
    setEditClubSuccess(false);
    setEditingClubForm({
      name: club.name || '',
      fantasyName: club.fantasyName || '',
      cnpj: club.cnpj || '',
      crNumber: club.crNumber || '',
      crValidity: club.crValidity || '',
      annuityDueDate: club.annuityDueDate || '',
      annuityPrice: club.annuityPrice != null ? String(club.annuityPrice) : '',
      responsibleName: club.responsibleName || '',
      email: club.email || '',
      phone: club.phone || '',
      cep: club.cep || '',
      address: club.address || '',
      addressNumber: club.addressNumber || '',
      complement: club.complement || '',
      neighborhood: club.neighborhood || '',
      city: club.city || '',
      state: club.state || '',
      latitude: club.latitude != null ? String(club.latitude) : '',
      longitude: club.longitude != null ? String(club.longitude) : '',
      checkinRadiusMeters: club.checkinRadiusMeters != null ? String(club.checkinRadiusMeters) : '500'
    });
  };

  const handleSaveEditClub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClub || !onUpdateClub) return;
    setSavingEditClub(true);
    setEditClubError('');
    setEditClubSuccess(false);
    // annuityPrice é quem-a-franquia-cobra-do-filiado — nunca envia esse
    // campo ao editar o próprio clube (evita 403 do backend, que só aceita
    // essa alteração vinda da franquia editando um filiado, nunca self-edit).
    const fieldsToSend: Record<string, unknown> = { ...editingClubForm };
    if (editingClub.id === currentUser?.clubId || !editingClubForm.annuityPrice || String(editingClubForm.annuityPrice).trim() === '') {
      delete fieldsToSend.annuityPrice;
    }
    const ok = await onUpdateClub(editingClub.id, fieldsToSend);
    setSavingEditClub(false);
    if (ok) {
      setEditClubSuccess(true);
      setTimeout(() => {
        setEditClubSuccess(false);
        setEditingClub(null);
      }, 1200);
      if (onRefreshData) await onRefreshData();
    } else {
      setEditClubError('Erro ao atualizar cadastro do clube.');
    }
  };

  // Ativação de tenant (multi-tenancy) — promove um clube-membro a clube
  // isolado, com subdomínio próprio e catálogo de armas clonado do master.
  // Quando o clube ainda não tem nenhum gestor (club_admin), a ativação exige
  // criar o login de acesso junto; se já tiver, os campos ficam opcionais
  // (preenchê-los redefine e-mail/senha do gestor já existente).
  const [activatingClub, setActivatingClub] = useState<Club | null>(null);
  const [activatingClubHasAdmin, setActivatingClubHasAdmin] = useState(false);
  const [activateSubDomain, setActivateSubDomain] = useState('');
  const [activateAdminFullName, setActivateAdminFullName] = useState('');
  const [activateAdminEmail, setActivateAdminEmail] = useState('');
  const [activateAdminPassword, setActivateAdminPassword] = useState('');
  const [activatingSaving, setActivatingSaving] = useState(false);
  const [activateError, setActivateError] = useState('');
  const [activateSuccess, setActivateSuccess] = useState(false);

  const startActivatingClub = (club: Club) => {
    const existingAdmin = users.find(u => u.clubId === club.id && u.role === 'club_admin');
    setActivatingClub(club);
    setActivatingClubHasAdmin(!!existingAdmin);
    setActivateSubDomain(club.subDomain || '');
    setActivateAdminFullName(existingAdmin?.fullName || club.responsibleName || '');
    setActivateAdminEmail(existingAdmin?.email || club.email || '');
    setActivateAdminPassword('');
    setActivateError('');
    setActivateSuccess(false);
  };

  const handleActivateTenantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activatingClub || !onActivateClubTenant) return;
    const cleanSubDomain = activateSubDomain.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!cleanSubDomain) {
      setActivateError('Informe um subdomínio válido (apenas letras, números e hífen).');
      return;
    }
    const wantsCredentials = activateAdminEmail.trim() || activateAdminPassword.trim();
    if (!activatingClubHasAdmin && !wantsCredentials) {
      setActivateError('Este clube ainda não tem gestor: informe nome, e-mail e senha de acesso.');
      return;
    }
    if (wantsCredentials && (!activateAdminEmail.trim() || !activateAdminPassword.trim() || (!activatingClubHasAdmin && !activateAdminFullName.trim()))) {
      setActivateError('Preencha nome, e-mail e senha para definir o acesso do gestor.');
      return;
    }

    setActivatingSaving(true);
    setActivateError('');
    const result = await onActivateClubTenant(activatingClub.id, cleanSubDomain);
    if (!result.club) {
      setActivatingSaving(false);
      setActivateError(result.error || 'Erro ao ativar recurso completo do clube.');
      return;
    }

    if (wantsCredentials && onSetClubAdminCredentials) {
      const credResult = await onSetClubAdminCredentials(activatingClub.id, {
        fullName: activateAdminFullName.trim() || undefined,
        email: activateAdminEmail.trim(),
        password: activateAdminPassword.trim()
      });
      setActivatingSaving(false);
      if (!credResult.user) {
        setActivateError(`Clube ativado, mas houve erro ao definir o acesso do gestor: ${credResult.error || 'erro desconhecido'}`);
        return;
      }
    } else {
      setActivatingSaving(false);
    }

    setActivateSuccess(true);
    if (onRefreshData) await onRefreshData();
    setTimeout(() => {
      setActivateSuccess(false);
      setActivatingClub(null);
    }, 1800);
  };

  // "Gerenciar Acesso" — redefine e-mail/senha do gestor de um clube já
  // ativado, a qualquer momento (sem mexer no subdomínio/ativação).
  const [managingAccessClub, setManagingAccessClub] = useState<Club | null>(null);
  const [accessSubDomain, setAccessSubDomain] = useState('');
  const [accessFullName, setAccessFullName] = useState('');
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPassword, setAccessPassword] = useState('');
  const [savingAccess, setSavingAccess] = useState(false);
  const [accessError, setAccessError] = useState('');
  const [accessSuccess, setAccessSuccess] = useState(false);

  const startManagingAccess = async (club: Club) => {
    setManagingAccessClub(club);
    setAccessSubDomain(club.subDomain || '');
    setAccessFullName(club.responsibleName || '');
    setAccessEmail(club.email || '');
    setAccessPassword('');
    setAccessError('');
    setAccessSuccess(false);
    // O gestor de um clube já ativado como tenant não aparece mais no `users`
    // do master (isolamento correto) — busca direto, ignorando o escopo.
    const admin = onGetClubAdmin ? await onGetClubAdmin(club.id) : users.find(u => u.clubId === club.id && u.role === 'club_admin');
    if (admin) {
      setAccessFullName(admin.fullName || club.responsibleName || '');
      setAccessEmail(admin.email || club.email || '');
    }
  };

  // "Entrar como Clube" — loga como o usuário club_admin daquele clube, para
  // que o master consiga fazer ajustes exatamente como o clube veria.
  const [loginAsClubLoadingId, setLoginAsClubLoadingId] = useState<string | null>(null);
  const handleLoginAsClub = async (club: Club) => {
    if (!onLoginAs) return;
    setLoginAsClubLoadingId(club.id);
    try {
      const admin = onGetClubAdmin ? await onGetClubAdmin(club.id) : users.find(u => u.clubId === club.id && u.role === 'club_admin');
      if (!admin) {
        alert(`O clube "${club.name}" ainda não possui um usuário administrador configurado.`);
        return;
      }
      if (admin.id === currentUser?.id) {
        alert(`Você já está logado como o administrador do clube "${club.name}".`);
        return;
      }
      if (window.confirm(`Entrar como o clube "${club.name}" (usuário ${admin.fullName})? Você pode voltar para sua conta a qualquer momento pela barra que vai aparecer no topo.`)) {
        await onLoginAs(admin.id);
      }
    } finally {
      setLoginAsClubLoadingId(null);
    }
  };

  const handleSaveAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managingAccessClub) return;

    const cleanSubDomain = accessSubDomain.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    const subDomainChanged = cleanSubDomain && cleanSubDomain !== (managingAccessClub.subDomain || '');
    const wantsCredentialUpdate = accessPassword.trim().length > 0;

    if (!subDomainChanged && !wantsCredentialUpdate) {
      setAccessError('Altere o subdomínio ou informe uma nova senha para salvar.');
      return;
    }
    if (wantsCredentialUpdate && !accessEmail.trim()) {
      setAccessError('Informe o e-mail para redefinir o acesso.');
      return;
    }

    setSavingAccess(true);
    setAccessError('');

    if (subDomainChanged && onUpdateClubSubdomain) {
      const subResult = await onUpdateClubSubdomain(managingAccessClub.id, cleanSubDomain);
      if (!subResult.club) {
        setSavingAccess(false);
        setAccessError(subResult.error || 'Erro ao atualizar subdomínio.');
        return;
      }
    }

    if (wantsCredentialUpdate && onSetClubAdminCredentials) {
      const credResult = await onSetClubAdminCredentials(managingAccessClub.id, {
        fullName: accessFullName.trim() || undefined,
        email: accessEmail.trim(),
        password: accessPassword.trim()
      });
      if (!credResult.user) {
        setSavingAccess(false);
        setAccessError(subDomainChanged
          ? `Subdomínio atualizado, mas houve erro ao redefinir o acesso: ${credResult.error || 'erro desconhecido'}`
          : (credResult.error || 'Erro ao definir acesso do gestor.'));
        return;
      }
    }

    setSavingAccess(false);
    setAccessSuccess(true);
    if (onRefreshData) await onRefreshData();
    setTimeout(() => {
      setAccessSuccess(false);
      setManagingAccessClub(null);
    }, 1800);
  };

  const saveMemberSection = async (sectionId: string, fields: Record<string, unknown>) => {
    if (!selectedMemberId) return;
    setMemberSavingSection(sectionId);
    setMemberSavedSection(null);
    const ok = await onUpdateMemberProfile(selectedMemberId, fields);
    setMemberSavingSection(null);
    if (ok) {
      setMemberSavedSection(sectionId);
      setTimeout(() => setMemberSavedSection(null), 2500);
      if (onRefreshData) await onRefreshData();
    } else {
      alert('Erro ao salvar dados do membro. Verifique se o CPF ou E-mail já estão cadastrados para outro atleta.');
    }
  };

  const uploadMemberDoc = async (kind: string, file: File) => {
    if (!selectedMemberId) return;
    await onUploadMemberDocument(selectedMemberId, kind, file);
  };


  // Weapon Concession — real form
  const [cessaoAtletaQuery, setCessaoAtletaQuery] = useState('');
  const [cessaoAtletaResults, setCessaoAtletaResults] = useState<Array<{id:string;fullName:string;cpf:string;crNumber:string}>>([]);
  const [cessaoAtletaSelecionado, setCessaoAtletaSelecionado] = useState<{id:string;fullName:string;cpf:string;crNumber:string}|null>(null);
  const [cessaoArmaQuery, setCessaoArmaQuery] = useState('');
  const [cessaoArmaResults, setCessaoArmaResults] = useState<any[]>([]);
  const [cessaoArmaSelecionada, setCessaoArmaSelecionada] = useState<any|null>(null);
  const [cessaoDataInicio, setCessaoDataInicio] = useState('');
  const [cessaoDataFim, setCessaoDataFim] = useState('');
  const [cessaoSaving, setCessaoSaving] = useState(false);
  const [cessaoSalva, setCessaoSalva] = useState<any|null>(null);
  const [cessaoError, setCessaoError] = useState('');
  const [cessaoPdfOpen, setCessaoPdfOpen] = useState(false);

  // Declarations
  const [decAthleteId, setDecAthleteId] = useState('');
  const [decType, setDecType] = useState('filiacao');
  const [isDecPreviewOpen, setIsDecPreviewOpen] = useState(false);

  // Site Banners mockup
  const [bannerSuccess, setBannerSuccess] = useState(false);

  // Filter registrations for score inputs
  const filteredRegs = registrations.filter(
    (r) => r.championshipId === selectedChampId && r.paymentStatus === 'approved'
  );

  const handleCreateChamp = async (e: React.FormEvent) => {
    e.preventDefault();
    setChampError('');
    if (!champTitle || selectedMods.length === 0) return;

    const result = await onCreateChampionship({
      title: champTitle,
      description: champTitle,
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString().split('T')[0],
      registrationFee: 0,
      modalities: selectedMods,
      stagesCount: Number(champStages),
      bannerUrl: champBanner || undefined,
      status: champStatus,
      ...extraStateToPayload(champExtra)
    });

    if (!result.championship) {
      setChampError(result.error || 'Erro ao criar campeonato.');
      return;
    }

    if (champRegulamentoFile) await onUploadChampionshipDocument(result.championship.id, 'regulamento', champRegulamentoFile);
    if (champSumulaFile) await onUploadChampionshipDocument(result.championship.id, 'sumula', champSumulaFile);

    setCreateSuccess(true);
    setChampTitle('');
    setChampDesc('');
    setChampBanner('');
    setChampStatus('open');
    setSelectedMods([]);
    setChampExtra(DEFAULT_CHAMP_EXTRA);
    setChampRegulamentoFile(null);
    setChampSumulaFile(null);
    setTimeout(() => setCreateSuccess(false), 3000);
  };

  const handleUpdateChamp = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditChampError('');
    if (!editingChampId || !editChampTitle || editSelectedMods.length === 0 || !onUpdateChampionship) return;

    const result = await onUpdateChampionship(editingChampId, {
      title: editChampTitle,
      description: editChampTitle,
      startDate: editChampStart || new Date().toISOString().split('T')[0],
      endDate: editChampEnd || new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString().split('T')[0],
      registrationFee: 0,
      modalities: editSelectedMods,
      stagesCount: Number(editChampStages),
      bannerUrl: editChampBanner || undefined,
      status: editChampStatus,
      ...extraStateToPayload(editChampExtra)
    });

    if (!result.championship) {
      setEditChampError(result.error || 'Erro ao atualizar campeonato.');
      return;
    }

    if (editChampRegulamentoFile) await onUploadChampionshipDocument(editingChampId, 'regulamento', editChampRegulamentoFile);
    if (editChampSumulaFile) await onUploadChampionshipDocument(editingChampId, 'sumula', editChampSumulaFile);

    setEditSuccess(true);
    setEditingChampId(null);
    setEditChampBanner('');
    setEditChampStatus('open');
    setEditChampRegulamentoFile(null);
    setEditChampSumulaFile(null);
    setTimeout(() => setEditSuccess(false), 3000);
  };

  const handleSaveDefaultImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDefaultImage || !onSaveSetting) return;

    await onSaveSetting('default_image', newDefaultImage);
    setDefaultImageSuccess(true);
    setTimeout(() => setDefaultImageSuccess(false), 3000);
  };


  const editingChamp = championships.find(c => c.id === editingChampId) || null;

  const startEditingChamp = (champ: Championship) => {
    setEditingChampId(champ.id);
    setEditChampTitle(champ.title);
    setEditChampDesc(champ.description);
    setEditChampStart(champ.startDate.split('T')[0]);
    setEditChampEnd(champ.endDate.split('T')[0]);
    setEditChampFee(champ.registrationFee);
    setEditSelectedMods(champ.modalities);
    setEditChampStages(champ.stagesCount);
    setEditChampStatus(champ.status || 'open');
    setEditChampBanner(champ.bannerUrl || '');
    setEditChampExtra(championshipToExtraState(champ));
    setEditChampRegulamentoFile(null);
    setEditChampSumulaFile(null);
    setEditChampError('');
  };

  const handleRecordScoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChampId || !selectedRegId || !scoreInput) return;

    await onRecordScore({
      championshipId: selectedChampId,
      registrationId: selectedRegId,
      stageNum: Number(selectedStageNum),
      score: Number(scoreInput),
      timeSeconds: timeInput ? Number(timeInput) : undefined
    });

    setScoreSuccess(true);
    setScoreInput('');
    setTimeInput('');
    setTimeout(() => setScoreSuccess(false), 3000);
  };

  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'master_admin' || currentUser?.role === 'club_admin';

  if (!isAdmin) {
    return (
      <div className="py-10 max-w-xl mx-auto text-center space-y-6">
        <div className="bg-amber-50 rounded-2xl p-6 border border-amber-100 space-y-4">
          <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto" />
          <h3 className="font-display font-bold text-slate-900 text-lg">Acesso Restrito ao Diretor</h3>
          <p className="text-xs text-slate-550 leading-relaxed">
            O painel de gerenciamento de campeonatos, controle financeiro, homologação de notas fiduciárias e emissão de declarações é de uso restrito da diretoria G&G.
          </p>
        </div>
      </div>
    );
  }

  // ==========================================
  // CLUBE TAB CONTENT RENDERING
  // ==========================================
  const renderClubeContent = () => {
    switch (clubeMenu) {
      case 'campeonatos':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800 text-left">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Campeonatos do Estande</h3>
                <p className="text-xs text-slate-400">Relação completa de competições esportivas sob gestão do clube.</p>
              </div>
              <Trophy className="w-5 h-5 text-blue-600" />
            </div>

            <div className="relative">
              <input
                type="text"
                placeholder="Pesquisar campeonato por nome..."
                value={clubeChampListSearchQuery}
                onChange={e => setClubeChampListSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 pl-9 pr-8 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              {clubeChampListSearchQuery && (
                <button
                  type="button"
                  onClick={() => setClubeChampListSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 font-mono text-[10px] uppercase">
                    <th className="py-3 px-2">Campeonato</th>
                    <th className="py-3 px-2">Período</th>
                    <th className="py-3 px-2 text-center">Etapas</th>
                    <th className="py-3 px-2 text-center">Inscritos</th>
                    <th className="py-3 px-2 text-center">Arrecadação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {championships
                    .filter(champ => normalizeSearchText(champ.title).includes(normalizeSearchText(clubeChampListSearchQuery.trim())))
                    .map((champ) => {
                    const champRegs = registrations.filter(r => r.championshipId === champ.id);
                    const totalArrecadacao = champRegs.reduce((acc, r) => {
                      if (r.valorPago && r.valorPago > 0 && r.valorPago !== 120) return acc + r.valorPago;
                      if (r.registrationType === 'reinscrição') {
                        return acc + (champ.valorReinscricao ?? champ.registrationFee ?? 0);
                      }
                      if (r.registeredByUserId && r.registeredByUserId !== r.userId) {
                        return acc + (champ.valorInscricaoClube ?? champ.registrationFee ?? 0);
                      }
                      return acc + (champ.valorInscricaoIndividual ?? champ.registrationFee ?? 0);
                    }, 0);

                    return (
                      <tr key={champ.id} className="hover:bg-slate-50/50">
                        <td className="py-3 px-2">
                          <span className="font-bold text-slate-800 block">{champ.title}</span>
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-600">
                          {new Date(champ.startDate).toLocaleDateString()} - {new Date(champ.endDate).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-2 text-center font-bold font-mono">{champ.stagesCount}</td>
                        <td className="py-3 px-2 text-center font-bold font-mono">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedChampForInscritosModal(champ);
                              setInscritosSearchQuery('');
                            }}
                            className="text-blue-600 hover:text-blue-800 hover:underline cursor-pointer font-bold outline-none"
                            title="Ver listagem de inscritos"
                          >
                            {champRegs.length}
                          </button>
                        </td>
                        <td className="py-3 px-2 text-center font-bold font-mono text-emerald-600">
                          R$ {totalArrecadacao.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );

      case 'multi_championships':
        return (
          <MultiChampionshipsManager
            championships={championships}
            stages={stages}
            multiChampionships={multiChampionships}
            currentUser={currentUser}
            onRefreshData={onRefreshData}
            readOnly
          />
        );

      case 'resultados':
        return (
          <div className="space-y-4">
            <div className="flex bg-slate-100 p-1 rounded-xl w-fit">
              <button
                onClick={() => setClubeResultadosTab('campeonatos')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${clubeResultadosTab === 'campeonatos' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                Campeonatos
              </button>
              <button
                onClick={() => setClubeResultadosTab('idsc')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${clubeResultadosTab === 'idsc' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                IDSC
              </button>
            </div>
            {clubeResultadosTab === 'idsc' ? (
              <IdscResultadosPanel currentUser={currentUser} readOnly />
            ) : (
              <CompetitionResultsViewer
                championships={championships}
                stages={stages}
                modalities={modalities}
                registrations={registrations}
                stageScores={stageScores}
                clubs={clubs}
                users={users}
                currentUser={currentUser}
              />
            )}
          </div>
        );

      case 'financeiro': {
        // Só as inscrições que o PRÓPRIO clube logado fez (registrations.clubId
        // é o clube do atleta no momento da inscrição) — antes isto usava as
        // listas inteiras do tenant (todos os clubes da franquia), por isso
        // qualquer clube via os mesmos números. Valor líquido pra franquia:
        // club_owed_amount quando a inscrição é de atleta deste clube filiado
        // num campeonato de outro organizador (já descontado o Percentual
        // Clube); senão valorPago cheio (inscrição direta no próprio campeonato).
        const netValue = (r: Registration) => (r.clubOwedAmount != null ? r.clubOwedAmount : (r.valorPago || 0));
        const ownClubRegs = registrations.filter(r => r.clubId === currentUser?.clubId);
        const confirmedRegs = ownClubRegs.filter(r => r.paymentStatus === 'approved');
        const totalFees = confirmedRegs.reduce((sum, r) => sum + netValue(r), 0);
        const signedUsersCount = users.filter(u => u.clubId === currentUser?.clubId && ['regular', 'a_vencer'].includes(annuityStatus(u.signatureExpiry))).length;

        // Agrupado por campeonato do Aranãs: quantas/quanto já pago (fatura
        // quitada) x pendente de pagamento (ainda não entrou em fatura, ou
        // entrou mas a fatura ainda não foi paga) — pra o clube filiado
        // acompanhar e decidir quando gerar a fatura e pagar.
        const byChampionship = new Map<string, { id: string; title: string; paidCount: number; paidValue: number; pendingCount: number; pendingValue: number }>();
        for (const r of ownClubRegs) {
          const champ = championships.find(c => c.id === r.championshipId);
          const key = r.championshipId;
          if (!byChampionship.has(key)) {
            byChampionship.set(key, { id: key, title: champ?.title || key, paidCount: 0, paidValue: 0, pendingCount: 0, pendingValue: 0 });
          }
          const entry = byChampionship.get(key)!;
          if (r.paymentStatus === 'approved') {
            entry.paidCount += 1;
            entry.paidValue += netValue(r);
          } else {
            entry.pendingCount += 1;
            entry.pendingValue += netValue(r);
          }
        }
        const championshipRows = Array.from(byChampionship.values());

        // Detalhamento do campeonato selecionado (clique na linha acima):
        // quebra por etapa, uma linha por atleta/inscrição, com tipo
        // (inscrição/reinscrição) e status individual.
        const detailChampionship = financeiroDetailChampionshipId
          ? championships.find(c => c.id === financeiroDetailChampionshipId)
          : null;
        const detailRegs = financeiroDetailChampionshipId
          ? ownClubRegs.filter(r => r.championshipId === financeiroDetailChampionshipId)
          : [];
        const detailStages = financeiroDetailChampionshipId
          ? stages.filter(s => s.championshipId === financeiroDetailChampionshipId).sort((a, b) => a.stageNum - b.stageNum)
          : [];
        const detailByStage = new Map<string, Registration[]>();
        for (const r of detailRegs) {
          const key = r.stageId || '—';
          if (!detailByStage.has(key)) detailByStage.set(key, []);
          detailByStage.get(key)!.push(r);
        }
        // registration_type vem do banco mas em dados legados de migração ele
        // quase sempre está gravado como 'normal' mesmo quando é claramente
        // uma reinscrição (mesmo atleta/etapa/modalidade repetidos) — então,
        // além do campo armazenado, detecta reinscrição por duplicidade de
        // (atleta, etapa, modalidade) dentro do campeonato, na ordem de
        // registro: a primeira ocorrência é Inscrição, as seguintes são
        // Reinscrição.
        const detailIsReinscricao = new Map<string, boolean>();
        {
          const seenKeys = new Set<string>();
          const sorted = [...detailRegs].sort((a, b) =>
            (a.registeredAt || '').localeCompare(b.registeredAt || '') || a.id.localeCompare(b.id)
          );
          for (const r of sorted) {
            const key = `${r.userId}::${r.stageId}::${r.modalityId}`;
            detailIsReinscricao.set(r.id, r.registrationType === 'reinscrição' || seenKeys.has(key));
            seenKeys.add(key);
          }
        }
        // Só as pendências com credor (clubOwedAmount) podem ser quitadas
        // por aqui — inscrições pendentes no próprio campeonato do clube são
        // um PIX individual do atleta, não uma fatura entre clubes.
        const detailPendingOwed = detailRegs.filter(r => r.paymentStatus !== 'approved' && r.clubOwedAmount != null);
        const detailPendingOwedTotal = detailPendingOwed.reduce((sum, r) => sum + (r.clubOwedAmount || 0), 0);
        const detailCreditorClubId = detailChampionship?.clubId;
        const detailCreditorClubName = detailCreditorClubId ? (clubs.find(c => c.id === detailCreditorClubId)?.name || detailCreditorClubId) : '';
        const isFranchisorGG = (clubId?: string | null, clubName?: string | null) =>
          clubId === 'club_aranas' || /aran[aã]s/i.test(clubName || '');
        const formatCreditorDisplayName = (clubId?: string | null, clubName?: string | null) =>
          isFranchisorGG(clubId, clubName) ? 'G&G Competições' : (clubName || clubId || '');
        const formatDevidoCreditor = (clubId?: string | null, clubName?: string | null) =>
          isFranchisorGG(clubId, clubName)
            ? 'Devido à G&G Competições'
            : `Devido a ${clubName || clubId || ''}`;

        return (
          <>
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Demonstrativo Financeiro do Estande</h3>
                <p className="text-xs text-slate-400">Balanço simplificado de recebíveis de inscrições e anuidades.</p>
              </div>
              <DollarSign className="w-5 h-5 text-emerald-600" />
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono text-center">
              <div className="bg-emerald-50/50 p-4 rounded-xl border border-emerald-100 text-emerald-800">
                <span className="text-[10px] text-slate-500 block font-sans">Inscrições de Torneio</span>
                <span className="font-bold text-lg">R$ {totalFees.toFixed(2)}</span>
              </div>
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 text-blue-800">
                <span className="text-[10px] text-slate-500 block font-sans">Anuidades de Membros</span>
                <span className="font-bold text-lg">R$ {(signedUsersCount * 360).toFixed(2)}</span>
              </div>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-slate-700">
                <span className="text-[10px] text-slate-500 block font-sans">Faturamento Bruto</span>
                <span className="font-bold text-lg">R$ {(totalFees + (signedUsersCount * 360)).toFixed(2)}</span>
              </div>
            </div>

            {/* Fatura com o Clube Franqueador (Percentual Clube) */}
            {(invoiceEntries.length > 0 || invoiceHistory.length > 0) && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h4 className="font-bold text-xs text-slate-800 uppercase tracking-wider">Fatura com o Clube Franqueador</h4>
                {invoiceError && (
                  <div className="bg-red-50 text-red-700 p-2.5 rounded-xl text-[11px] font-semibold border border-red-200">{invoiceError}</div>
                )}

                {/* Faturas já geradas e aguardando pagamento */}
                {invoiceHistory.filter(inv => inv.status === 'pending').map(inv => (
                  <div key={inv.id} className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-200 text-amber-900">
                          Fatura Pendente
                        </span>
                        <p className="text-[11px] text-amber-800 font-semibold">{formatDevidoCreditor(inv.creditorClubId, inv.creditorClubName)}</p>
                      </div>
                      <p className="text-xl font-extrabold text-amber-950 font-mono mt-1">R$ {inv.totalAmount.toFixed(2)}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">Gerada em {new Date(inv.createdAt).toLocaleString()} · Aguardando pagamento via PIX</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {inv.pixCopiaECola && (
                        <button
                          type="button"
                          onClick={() => setInvoicePixModal({ pixCopiaECola: inv.pixCopiaECola!, txId: inv.txId || '' })}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                        >
                          <QrCode className="w-4 h-4" />
                          Pagar com PIX
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCancelInvoice(inv.id)}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50 text-[11px] font-semibold px-2.5 py-2 rounded-xl transition cursor-pointer border border-transparent hover:border-red-200"
                        title="Cancelar esta fatura e liberar as inscrições para faturamento"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ))}

                {/* Inscrições não-faturadas prontas para gerar nova fatura */}
                {invoiceEntries.length === 0 ? (
                  invoiceHistory.filter(inv => inv.status === 'pending').length === 0 && (
                    <p className="text-[11px] text-slate-400">Nenhum valor pendente de fatura no momento.</p>
                  )
                ) : (
                  <div className="space-y-2">
                    {invoiceEntries.map(entry => {
                      const key = `${entry.clubId}::${entry.creditorClubId}`;
                      return (
                        <div key={key} className="bg-purple-50 border border-purple-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] text-purple-700 font-semibold">{formatDevidoCreditor(entry.creditorClubId, entry.creditorClubName)} — {entry.count} inscrição(ões)</p>
                            <p className="text-lg font-extrabold text-purple-900 font-mono">R$ {entry.totalOwed.toFixed(2)}</p>
                          </div>
                          <button
                            type="button"
                            disabled={generatingInvoiceKey === key}
                            onClick={() => handleGenerateInvoice(entry.clubId, entry.creditorClubId)}
                            className="bg-purple-700 hover:bg-purple-800 disabled:opacity-60 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
                          >
                            <QrCode className="w-4 h-4" />
                            {generatingInvoiceKey === key ? 'Gerando cobrança...' : 'Gerar Fatura e Pagar'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {invoiceHistory.length > 0 && (
                  <div className="overflow-x-auto text-xs pt-1">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] text-slate-400 font-mono uppercase">
                          <th className="py-2">Data</th>
                          <th className="py-2">Credor</th>
                          <th className="py-2">Status</th>
                          <th className="py-2 text-right">Valor</th>
                          <th className="py-2 text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 text-slate-600">
                        {invoiceHistory.slice(0, 5).map(inv => (
                          <tr key={inv.id}>
                            <td className="py-2 font-mono">{new Date(inv.createdAt).toLocaleDateString()}</td>
                            <td className="py-2">{formatCreditorDisplayName(inv.creditorClubId, inv.creditorClubName)}</td>
                            <td className="py-2">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${inv.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                {inv.status === 'approved' ? 'Paga' : 'Pendente'}
                              </span>
                            </td>
                            <td className="py-2 text-right font-mono font-bold text-slate-800">R$ {inv.totalAmount.toFixed(2)}</td>
                            <td className="py-2 text-right">
                              {inv.status === 'pending' && inv.pixCopiaECola && (
                                <button
                                  type="button"
                                  onClick={() => setInvoicePixModal({ pixCopiaECola: inv.pixCopiaECola!, txId: inv.txId || '' })}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-md transition cursor-pointer"
                                >
                                  <QrCode className="w-3 h-3" /> Pagar PIX
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Relatório de inscrições do clube, por campeonato do Aranãs —
                pagas (já faturado e quitado) x pendentes (ainda não pagas,
                mesmo já tendo competido e lançado resultado) */}
            <div className="space-y-3">
              <h4 className="font-bold text-xs text-slate-800 uppercase tracking-wider">Inscrições do Clube por Campeonato</h4>
              {championshipRows.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma inscrição feita por este clube ainda.</p>
              ) : (
                <div className="overflow-x-auto text-xs">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] text-slate-400 font-mono uppercase">
                        <th className="py-2">Campeonato</th>
                        <th className="py-2 text-center">Pagas</th>
                        <th className="py-2 text-right">Valor Pago</th>
                        <th className="py-2 text-center">Pendentes</th>
                        <th className="py-2 text-right">Valor Pendente</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 text-slate-600">
                      {championshipRows.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => setFinanceiroDetailChampionshipId(row.id)}
                          className="cursor-pointer hover:bg-slate-50 transition"
                        >
                          <td className="py-2.5 font-semibold text-blue-700 hover:underline">{row.title}</td>
                          <td className="py-2.5 text-center font-mono text-emerald-700 font-bold">{row.paidCount}</td>
                          <td className="py-2.5 text-right font-mono text-emerald-700">R$ {row.paidValue.toFixed(2)}</td>
                          <td className="py-2.5 text-center font-mono text-amber-700 font-bold">{row.pendingCount}</td>
                          <td className="py-2.5 text-right font-mono text-amber-700">R$ {row.pendingValue.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-[10px] text-slate-400">Pendente = inscrição já liberada para participação, mas ainda não incluída numa fatura paga. Clique num campeonato para ver o detalhamento por etapa/atleta e pagar as pendências.</p>
            </div>
          </div>
          {invoicePixModal && (
            <PixPaymentModal
              pixCopiaECola={invoicePixModal.pixCopiaECola}
              pollEndpoint={`/api/club-invoices/by-tx/${invoicePixModal.txId}`}
              authHeaders={currentUser ? { 'x-user-id': currentUser.id } : undefined}
              title="PIX - Fatura Clube Franqueador"
              onApproved={async () => {
                await loadClubInvoiceData(false);
                if (onRefreshData) await onRefreshData();
              }}
              onClose={() => setInvoicePixModal(null)}
            />
          )}

          {detailChampionship && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
              <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
                <div className="flex justify-between items-center px-5 pt-5 shrink-0">
                  <div>
                    <h4 className="font-display font-bold text-slate-900 text-sm">{detailChampionship.title}</h4>
                    <p className="text-[11px] text-slate-500">
                      {detailRegs.length} inscrição(ões) do clube · {detailRegs.filter(r => r.paymentStatus === 'approved').length} pagas · {detailRegs.filter(r => r.paymentStatus !== 'approved').length} pendentes
                    </p>
                  </div>
                  <button
                    onClick={() => { setFinanceiroDetailChampionshipId(null); setChampInvoiceError(''); }}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="px-5 space-y-4 overflow-y-auto pb-5">
                  {champInvoiceError && (
                    <div className="bg-red-50 text-red-700 p-2.5 rounded-xl text-[11px] font-semibold border border-red-200">{champInvoiceError}</div>
                  )}

                  {detailPendingOwed.length > 0 && detailCreditorClubId && (() => {
                    const matchingPendingInvoice = invoiceHistory.find(inv =>
                      inv.status === 'pending' &&
                      inv.creditorClubId === detailCreditorClubId &&
                      detailRegs.some(r => r.clubInvoiceId === inv.id)
                    );
                    return (
                      <div className="bg-purple-50 border border-purple-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-[11px] text-purple-700 font-semibold">
                            {matchingPendingInvoice
                              ? `Fatura já gerada — ${detailPendingOwed.length} inscrição(ões) aguardando pagamento`
                              : `${formatDevidoCreditor(detailCreditorClubId, detailCreditorClubName)} — ${detailPendingOwed.length} inscrição(ões) deste campeonato`}
                          </p>
                          <p className="text-lg font-extrabold text-purple-900 font-mono">
                            R$ {(matchingPendingInvoice ? matchingPendingInvoice.totalAmount : detailPendingOwedTotal).toFixed(2)}
                          </p>
                          {matchingPendingInvoice && (
                            <p className="text-[10px] text-purple-600 mt-0.5">Cobrança PIX emitida em {new Date(matchingPendingInvoice.createdAt).toLocaleString()}</p>
                          )}
                        </div>
                        {matchingPendingInvoice && matchingPendingInvoice.pixCopiaECola ? (
                          <button
                            type="button"
                            onClick={() => setChampInvoicePixModal({ pixCopiaECola: matchingPendingInvoice.pixCopiaECola!, txId: matchingPendingInvoice.txId || '' })}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0 shadow-xs"
                          >
                            <QrCode className="w-4 h-4" />
                            Visualizar PIX da Fatura
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={generatingChampInvoice}
                            onClick={() => handleGenerateChampionshipInvoice(detailChampionship.id, currentUser?.clubId || '', detailCreditorClubId)}
                            className="bg-purple-700 hover:bg-purple-800 disabled:opacity-60 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
                          >
                            <QrCode className="w-4 h-4" />
                            {generatingChampInvoice ? 'Gerando cobrança...' : 'Pagar pendências deste campeonato'}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {detailStages.length === 0 ? (
                    <p className="text-xs text-slate-400">Nenhuma etapa cadastrada para este campeonato.</p>
                  ) : (
                    detailStages.map(stage => {
                      const stageRegs = detailByStage.get(stage.id) || [];
                      if (stageRegs.length === 0) return null;
                      return (
                        <div key={stage.id} className="space-y-2">
                          <div className="flex items-center gap-2 pt-1">
                            <Layers className="w-3.5 h-3.5 text-slate-400" />
                            <h5 className="font-bold text-xs text-slate-800">Etapa {stage.stageNum} — {stage.title}</h5>
                            <span className="text-[10px] text-slate-400 font-mono">{stage.date ? new Date(stage.date).toLocaleDateString() : ''}</span>
                          </div>
                          <div className="overflow-x-auto text-xs border border-slate-100 rounded-xl">
                            <table className="w-full text-left">
                              <thead>
                                <tr className="border-b border-slate-100 bg-slate-50 text-[10px] text-slate-400 font-mono uppercase">
                                  <th className="py-2 px-3">Atleta</th>
                                  <th className="py-2 px-3">Tipo</th>
                                  <th className="py-2 px-3">Status</th>
                                  <th className="py-2 px-3 text-right">Valor</th>
                                  <th className="py-2 px-3 text-right">Data</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-50 text-slate-600">
                                {stageRegs.map(r => {
                                  const athlete = users.find(u => u.id === r.userId);
                                  const isPaid = r.paymentStatus === 'approved';
                                  const isReinscricao = detailIsReinscricao.get(r.id) || false;
                                  const modalityName = modalities.find(m => m.id === r.modalityId)?.name || 'Modalidade não identificada';
                                  return (
                                    <tr key={r.id}>
                                      <td className="py-2 px-3 font-semibold text-slate-800">
                                        <div className="relative inline-block group/athlete">
                                          <span className="cursor-default border-b border-dotted border-slate-300">{athlete?.fullName || r.userId}</span>
                                          <div className="pointer-events-none absolute left-0 bottom-full mb-1.5 hidden group-hover/athlete:block z-20 whitespace-nowrap bg-slate-900 text-white text-[10px] font-semibold px-2.5 py-1.5 rounded-lg shadow-lg">
                                            {modalityName}
                                            <div className="absolute left-3 top-full w-2 h-2 bg-slate-900 rotate-45 -mt-1" />
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-2 px-3">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isReinscricao ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>
                                          {isReinscricao ? 'Reinscrição' : 'Inscrição'}
                                        </span>
                                      </td>
                                      <td className="py-2 px-3">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                          {isPaid ? 'Pago' : (r.clubOwedAmount != null ? 'Pendente (fatura clube)' : 'Pendente (PIX atleta)')}
                                        </span>
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">R$ {netValue(r).toFixed(2)}</td>
                                      <td className="py-2 px-3 text-right font-mono text-slate-400">
                                        {new Date(isPaid ? (r.approvedAt || r.dataPagamento || r.registeredAt) : r.registeredAt).toLocaleDateString()}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {champInvoicePixModal && (
            <PixPaymentModal
              pixCopiaECola={champInvoicePixModal.pixCopiaECola}
              pollEndpoint={`/api/club-invoices/by-tx/${champInvoicePixModal.txId}`}
              authHeaders={currentUser ? { 'x-user-id': currentUser.id } : undefined}
              title="PIX - Fatura do Campeonato"
              onApproved={async () => {
                await loadClubInvoiceData(false);
                if (onRefreshData) await onRefreshData();
              }}
              onClose={() => setChampInvoicePixModal(null)}
            />
          )}
          </>
        );
      }

      case 'cadastrar_resultados':
        return (
          <div className="space-y-4">
            <div className="flex bg-slate-100 p-1 rounded-xl w-fit">
              <button
                onClick={() => setClubeCadastrarResultadosTab('campeonatos')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${clubeCadastrarResultadosTab === 'campeonatos' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                Campeonatos
              </button>
              <button
                onClick={() => setClubeCadastrarResultadosTab('idsc')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${clubeCadastrarResultadosTab === 'idsc' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                IDSC
              </button>
            </div>
            {clubeCadastrarResultadosTab === 'idsc' ? (
              <IdscResultadosPanel currentUser={currentUser} scopeClubId={currentUser?.clubId} weapons={weapons} />
            ) : (
              <PanelErrorBoundary fallbackTitle="Erro ao carregar Lançar Notas e Homologar Tempos">
                <CadastrarResultadosPanel
                  championships={championships}
                  stages={stages}
                  modalities={modalities}
                  weapons={weapons}
                  currentUser={currentUser}
                  onRecordScore={onRecordScore}
                  onRefreshData={onRefreshData}
                  isPlataformaScope={false}
                />
              </PanelErrorBoundary>
            )}
          </div>
        );

      case 'inscricao_clube':
        return (
          <div className="space-y-4">
            <div className="flex bg-slate-100 p-1 rounded-xl w-fit">
              <button
                onClick={() => setClubeInscricaoTab('campeonatos')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${clubeInscricaoTab === 'campeonatos' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                Campeonatos
              </button>
              <button
                onClick={() => setClubeInscricaoTab('idsc')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${clubeInscricaoTab === 'idsc' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                IDSC
              </button>
            </div>
            {clubeInscricaoTab === 'idsc' ? (
              <IdscInscricaoPanel
                currentUser={currentUser}
                initialPrefill={pendingClubPrefill}
                onPrefillApplied={() => setPendingClubPrefill(null)}
                weaponLookupOptions={weaponLookupOptions}
                onRefreshData={onRefreshData}
                onWeaponClaimed={onWeaponClaimed}
              />
            ) : (
              <InscricaoClubePanel
                championships={championships}
                stages={stages}
                modalities={modalities}
                currentUser={currentUser}
                multiChampionships={multiChampionships}
                initialPrefill={pendingClubPrefill}
                onPrefillApplied={() => setPendingClubPrefill(null)}
                registrations={registrations}
                onRefreshData={onRefreshData}
                onWeaponClaimed={onWeaponClaimed}
                weaponLookupOptions={weaponLookupOptions}
              />
            )}
          </div>
        );


      case 'certificados':
        return (
          <ClubCertificatesViewer
            currentUser={currentUser}
            clubs={clubs}
            users={users}
            registrations={registrations}
            championships={championships}
            stages={stages}
            stageScores={stageScores}
            modalities={modalities}
          />
        );

      case 'cadastrar_membros':
        return (
          <div className="space-y-6">
            {createMemberSuccess && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-2xl flex items-center justify-between gap-2 text-xs font-semibold shadow-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{createMemberSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateMemberSuccess('')}
                  className="text-emerald-600 hover:text-emerald-800 cursor-pointer p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div id="member-edit-card" className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs scroll-mt-6">
              <div className={`flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 ${(selectedMember || showCreateMemberForm) ? 'pb-3 border-b border-slate-100' : ''}`}>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-slate-900 text-base">
                      {selectedMember ? `Editando Cadastro: ${selectedMember.fullName}` : 'Cadastrar Novo Sócio / Atleta'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {selectedMember
                        ? 'Preencha ou atualize as informações completas do atleta — cada seção é salva de forma independente.'
                        : showCreateMemberForm
                          ? 'Preencha o formulário completo de cadastro do atleta com todas as informações.'
                          : 'Clique em "Novo Membro" para abrir o formulário completo de cadastro.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 self-start sm:self-auto shrink-0">
                  {selectedMember ? (
                    <span className={`text-[11px] font-bold px-3 py-1.5 rounded-full flex items-center gap-1 ${selectedMember.isProfileComplete ? 'text-emerald-600 bg-emerald-50' : 'text-amber-600 bg-amber-50'}`}>
                      {selectedMember.isProfileComplete ? 'Cadastro completo' : 'Cadastro incompleto'}
                    </span>
                  ) : showCreateMemberForm ? (
                    <button
                      type="button"
                      onClick={() => setShowCreateMemberForm(false)}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                    >
                      <ChevronUp className="w-4 h-4" />
                      Recolher
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateMemberForm(true);
                        setCreateMemberError('');
                        setCreateMemberDocError('');
                      }}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <PlusCircle className="w-4 h-4" />
                      Novo Membro
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {selectedMember ? (
                <div className="space-y-4">
                  <div className="bg-gradient-to-r from-blue-50 to-indigo-50/50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
                        <Pencil className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-slate-900 text-sm">Editando Cadastro do Atleta</h3>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${selectedMember.isProfileComplete ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {selectedMember.isProfileComplete ? 'Cadastro Completo' : 'Cadastro Incompleto'}
                          </span>
                        </div>
                        <p className="text-xs text-blue-900 font-semibold mt-0.5">
                          {selectedMember.fullName} {selectedMember.cpf ? `• CPF: ${selectedMember.cpf}` : ''} {selectedMember.crNumber ? `• CR: ${selectedMember.crNumber}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0">
                      {onLoginAs && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Entrar como o atleta "${selectedMember.fullName}"? Você pode voltar para sua conta a qualquer momento pela barra que vai aparecer no topo.`)) {
                              onLoginAs(selectedMember.id);
                            }
                          }}
                          className="bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-xs active:scale-95"
                          title="Entrar no sistema como este atleta"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          Entrar como Atleta
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setResetAthleteTarget(selectedMember); setResetAthletePassword(''); setResetAthleteError(''); setResetCopied(false); }}
                        className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-xs active:scale-95"
                        title="Gerar uma nova senha de acesso para este atleta"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                        Nova senha
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedMemberId(null)}
                        className="bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                      >
                        <X className="w-4 h-4 text-slate-500" />
                        Fechar Edição
                      </button>
                    </div>
                  </div>

                  {/* Dados de Login e Acesso (CPF, E-mail, Senha) */}
                  <MemberSection
                    title="Acesso e Login (CPF, E-mail e Senha)"
                    onSave={() => saveMemberSection('member_account', {
                      cpf: memberEditForm.cpf,
                      email: memberEditForm.email,
                      newPassword: memberEditForm.newPassword || undefined,
                    })}
                    saving={memberSavingSection === 'member_account'}
                    saved={memberSavedSection === 'member_account'}
                  >
                    <MemberField
                      label="CPF"
                      value={memberEditForm.cpf}
                      onChange={v => setMemberEditForm({ ...memberEditForm, cpf: v })}
                      placeholder="000.000.000-00"
                    />
                    <MemberField
                      label="E-mail"
                      type="email"
                      value={memberEditForm.email}
                      onChange={v => setMemberEditForm({ ...memberEditForm, email: v })}
                      placeholder="atleta@exemplo.com"
                    />
                    <div className="sm:col-span-2">
                      <MemberField
                        label="Redefinir Senha do Atleta"
                        type="password"
                        value={memberEditForm.newPassword}
                        onChange={v => setMemberEditForm({ ...memberEditForm, newPassword: v })}
                        placeholder="Digite uma nova senha para o atleta (deixe em branco para manter a senha atual)"
                      />
                    </div>
                  </MemberSection>

                  <MemberSection
                    title="Dados Cadastrais"
                    onSave={() => saveMemberSection('member_data', {
                      fullName: memberEditForm.fullName, isCac: memberEditForm.isCac, birthDate: memberEditForm.birthDate, sex: memberEditForm.sex, rg: memberEditForm.rg,
                      rgIssuer: memberEditForm.rgIssuer, rgIssueDate: memberEditForm.rgIssueDate, fatherName: memberEditForm.fatherName,
                      motherName: memberEditForm.motherName,
                      crNumber: memberEditForm.isCac ? memberEditForm.crNumber : null,
                      crValidity: memberEditForm.isCac ? memberEditForm.crValidity : null,
                      militaryRegion: memberEditForm.isCac ? memberEditForm.militaryRegion : null,
                      clubAffiliationDate: memberEditForm.isCac ? memberEditForm.clubAffiliationDate : null,
                      nationality: memberEditForm.nationality
                    })}
                    saving={memberSavingSection === 'member_data'}
                    saved={memberSavedSection === 'member_data'}
                  >
                    <div className="sm:col-span-2"><MemberField label="Nome completo" value={memberEditForm.fullName} onChange={v => setMemberEditForm({ ...memberEditForm, fullName: v })} /></div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-500 uppercase block">Você é CAC (Caçador, Atirador ou Colecionador)?</label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setMemberEditForm({ ...memberEditForm, isCac: true })}
                          className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${memberEditForm.isCac ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
                        >
                          Sou CAC
                        </button>
                        <button
                          type="button"
                          onClick={() => setMemberEditForm({ ...memberEditForm, isCac: false })}
                          className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${!memberEditForm.isCac ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
                        >
                          Não sou CAC
                        </button>
                      </div>
                    </div>
                    <MemberField label="Data de nascimento" type="date" value={memberEditForm.birthDate} onChange={v => setMemberEditForm({ ...memberEditForm, birthDate: v })} />
                    <MemberSelect
                      label="Sexo"
                      value={memberEditForm.sex || ''}
                      onChange={v => setMemberEditForm({ ...memberEditForm, sex: v })}
                      options={[
                        { value: 'masculino', label: 'Masculino' },
                        { value: 'feminino', label: 'Feminino' }
                      ]}
                    />
                    <MemberField label="Nome do pai" value={memberEditForm.fatherName} onChange={v => setMemberEditForm({ ...memberEditForm, fatherName: v })} />
                    <MemberField label="Nome da mãe" value={memberEditForm.motherName} onChange={v => setMemberEditForm({ ...memberEditForm, motherName: v })} />
                    <MemberField label="Nacionalidade" value={memberEditForm.nationality} onChange={v => setMemberEditForm({ ...memberEditForm, nationality: v })} />
                    {memberEditForm.isCac && (
                      <>
                        <MemberField label="CR" placeholder="Ex: CR-102938-DF" value={memberEditForm.crNumber} onChange={v => setMemberEditForm({ ...memberEditForm, crNumber: v })} />
                        <MemberField label="Validade CR" type="date" value={memberEditForm.crValidity} onChange={v => setMemberEditForm({ ...memberEditForm, crValidity: v })} />
                        <MemberField label="Região Militar" value={memberEditForm.militaryRegion} onChange={v => setMemberEditForm({ ...memberEditForm, militaryRegion: v })} />
                        <MemberField label="Data de filiação ao clube" type="date" value={memberEditForm.clubAffiliationDate} onChange={v => setMemberEditForm({ ...memberEditForm, clubAffiliationDate: v })} />
                      </>
                    )}
                  </MemberSection>

                  {/* Vencimento Anuidade e Plano de Anuidade (Exclusivo Painel Diretor > Gerenciamento Clube > Cadastrar Membros) */}
                  <MemberSection
                    title="Validades & Plano de Anuidade (Exclusivo Diretor)"
                    onSave={() => saveMemberSection('member_club_validities', {
                      signatureExpiry: memberEditForm.signatureExpiry,
                      annuityPlanId: memberEditForm.annuityPlanId || null,
                      bookNumber: memberEditForm.bookNumber || null
                    })}
                    saving={memberSavingSection === 'member_club_validities'}
                    saved={memberSavedSection === 'member_club_validities'}
                  >
                    <MemberField
                      label="Vencimento Anuidade"
                      type="date"
                      value={memberEditForm.signatureExpiry}
                      onChange={v => setMemberEditForm({ ...memberEditForm, signatureExpiry: v })}
                    />
                    <div className="sm:col-span-2">
                      <MemberSelect
                        label="Plano de Anuidade do Atleta"
                        value={memberEditForm.annuityPlanId || ''}
                        onChange={v => setMemberEditForm({ ...memberEditForm, annuityPlanId: v })}
                        options={[
                          { value: '', label: 'Nenhum plano específico (Anuidade Avulsa / Padrão R$ 360,00)' },
                          ...annuityPlans
                            .filter(p => !p.clubId || p.clubId === currentUser?.clubId)
                            .map(p => ({
                              value: p.id,
                              label: `${p.name} — R$ ${p.price.toFixed(2)}`
                            }))
                        ]}
                      />
                      <button
                        type="button"
                        onClick={() => setShowClubPlanManager(v => !v)}
                        className="mt-1.5 text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        {showClubPlanManager ? 'Ocultar planos de anuidade do clube' : '+ Criar ou editar planos de anuidade do clube'}
                      </button>

                      {showClubPlanManager && (
                        <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                          <p className="text-[11px] text-slate-500">
                            Planos criados aqui valem só para os atletas do seu clube — não usam nem afetam os planos do estande principal.
                          </p>
                          {planError && <div className="bg-rose-50 border border-rose-200 text-rose-800 p-2.5 rounded-lg text-[11px] font-semibold">{planError}</div>}
                          {planSuccess && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-2.5 rounded-lg text-[11px] font-semibold">{planSuccess}</div>}
                          <form onSubmit={handleSaveAnnuityPlan} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-5">
                              <input
                                type="text"
                                placeholder="Nome do plano (ex: Sócio Ouro)"
                                value={planName}
                                onChange={e => setPlanName(e.target.value)}
                                className="w-full bg-white border border-slate-200 outline-none p-2 rounded-lg text-xs font-semibold text-slate-800 focus:border-blue-500"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <input
                                type="number"
                                step="0.01"
                                placeholder="Valor (R$)"
                                value={planPrice}
                                onChange={e => setPlanPrice(e.target.value)}
                                className="w-full bg-white border border-slate-200 outline-none p-2 rounded-lg text-xs font-semibold text-slate-800 focus:border-blue-500 font-mono"
                              />
                            </div>
                            <div className="sm:col-span-4 flex gap-1.5">
                              <button
                                type="submit"
                                disabled={savingPlan}
                                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-[11px] py-2 rounded-lg transition cursor-pointer"
                              >
                                {savingPlan ? 'Salvando...' : editingPlanId ? 'Atualizar' : 'Criar plano'}
                              </button>
                              {editingPlanId && (
                                <button
                                  type="button"
                                  onClick={cancelEditingPlan}
                                  className="px-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold rounded-lg transition cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              )}
                            </div>
                          </form>

                          {annuityPlans.filter(p => p.clubId === currentUser?.clubId).length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {annuityPlans.filter(p => p.clubId === currentUser?.clubId).map(plan => (
                                <div key={plan.id} className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-3 py-1.5 gap-2">
                                  <span className="text-[11px] font-semibold text-slate-700 truncate">{plan.name} — R$ {plan.price.toFixed(2)}</span>
                                  <div className="flex gap-2 shrink-0">
                                    <button type="button" onClick={() => startEditingPlan(plan)} className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer">Editar</button>
                                    <button type="button" onClick={() => handleDeletePlan(plan.id, plan.name)} className="text-[10px] font-bold text-rose-600 hover:text-rose-800 cursor-pointer">Excluir</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <MemberField
                      label="Número de registro do livro físico"
                      value={memberEditForm.bookNumber}
                      onChange={v => setMemberEditForm({ ...memberEditForm, bookNumber: v })}
                    />
                  </MemberSection>

                  <MemberSection
                    title="Contato"
                    onSave={() => saveMemberSection('member_contact', { phone: memberEditForm.phone, email: memberEditForm.email })}
                    saving={memberSavingSection === 'member_contact'}
                    saved={memberSavedSection === 'member_contact'}
                  >
                    <MemberField label="Celular / WhatsApp" type="tel" value={memberEditForm.phone} onChange={v => setMemberEditForm({ ...memberEditForm, phone: v })} />
                    <MemberField label="E-mail" type="email" value={memberEditForm.email} onChange={v => setMemberEditForm({ ...memberEditForm, email: v })} />
                  </MemberSection>

                  <MemberSection
                    title="Endereço"
                    onSave={() => saveMemberSection('member_address', {
                      cep: memberEditForm.cep, address: memberEditForm.address, addressNumber: memberEditForm.addressNumber,
                      complement: memberEditForm.complement, neighborhood: memberEditForm.neighborhood, city: memberEditForm.city, state: memberEditForm.state
                    })}
                    saving={memberSavingSection === 'member_address'}
                    saved={memberSavedSection === 'member_address'}
                  >
                    <MemberField label="CEP" value={memberEditForm.cep} onChange={v => setMemberEditForm({ ...memberEditForm, cep: v })} />
                    <MemberField label="Endereço" value={memberEditForm.address} onChange={v => setMemberEditForm({ ...memberEditForm, address: v })} />
                    <MemberField label="Número" value={memberEditForm.addressNumber} onChange={v => setMemberEditForm({ ...memberEditForm, addressNumber: v })} />
                    <MemberField label="Complemento" value={memberEditForm.complement} onChange={v => setMemberEditForm({ ...memberEditForm, complement: v })} />
                    <MemberField label="Bairro" value={memberEditForm.neighborhood} onChange={v => setMemberEditForm({ ...memberEditForm, neighborhood: v })} />
                    <MemberField label="Cidade" value={memberEditForm.city} onChange={v => setMemberEditForm({ ...memberEditForm, city: v })} />
                    <MemberField label="Estado" value={memberEditForm.state} onChange={v => setMemberEditForm({ ...memberEditForm, state: v })} />
                  </MemberSection>

                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Documentos (PDF/JPG/PNG até 1MB)</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2"><MemberFileField label="RG ou CNH" onUpload={f => uploadMemberDoc('rg_cnh', f)} /></div>
                      {memberEditForm.isCac && (
                        <>
                          <MemberFileField label="CR" onUpload={f => uploadMemberDoc('cr', f)} />
                          <div className="sm:col-span-2"><MemberFileField label="Declaração de filiação" onUpload={f => uploadMemberDoc('declaracao_filiacao', f)} /></div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : showCreateMemberForm ? (
                <form onSubmit={handleCreateMemberSubmit} className="space-y-4 text-slate-800">
                  {createMemberError && (
                    <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs font-semibold">{createMemberError}</div>
                  )}

                  {/* 1. Acesso e Login */}
                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Acesso e Login (CPF, E-mail e Senha)</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <MemberField
                          label="Nome completo *"
                          value={createMemberForm.fullName}
                          onChange={v => setCreateMemberForm({ ...createMemberForm, fullName: v })}
                          placeholder="Ex: Carlos Cabral"
                        />
                      </div>
                      <MemberField
                        label="CPF *"
                        value={createMemberForm.cpf}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, cpf: v })}
                        placeholder="Ex: 000.000.000-00"
                      />
                      <MemberField
                        label="E-mail de contato *"
                        type="email"
                        value={createMemberForm.email}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, email: v })}
                        placeholder="carlos@exemplo.com"
                      />
                      <div className="sm:col-span-2">
                        <MemberField
                          label="Senha inicial *"
                          type="password"
                          value={createMemberForm.password}
                          onChange={v => setCreateMemberForm({ ...createMemberForm, password: v })}
                          placeholder="Defina a senha de acesso inicial do atleta"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 2. Dados Cadastrais */}
                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Dados Cadastrais</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2 space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Você é CAC (Caçador, Atirador ou Colecionador)?</label>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setCreateMemberForm({ ...createMemberForm, isCac: true })}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${createMemberForm.isCac ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
                          >
                            Sou CAC
                          </button>
                          <button
                            type="button"
                            onClick={() => setCreateMemberForm({ ...createMemberForm, isCac: false })}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${!createMemberForm.isCac ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
                          >
                            Não sou CAC
                          </button>
                        </div>
                      </div>
                      <MemberField
                        label="Data de nascimento"
                        type="date"
                        value={createMemberForm.birthDate}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, birthDate: v })}
                      />
                      <MemberSelect
                        label="Sexo"
                        value={createMemberForm.sex}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, sex: v })}
                        options={[
                          { value: 'masculino', label: 'Masculino' },
                          { value: 'feminino', label: 'Feminino' }
                        ]}
                      />
                      <MemberField
                        label="Nome do pai"
                        value={createMemberForm.fatherName}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, fatherName: v })}
                      />
                      <MemberField
                        label="Nome da mãe"
                        value={createMemberForm.motherName}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, motherName: v })}
                      />
                      <MemberField
                        label="Nacionalidade"
                        value={createMemberForm.nationality}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, nationality: v })}
                      />
                      {createMemberForm.isCac && (
                        <>
                          <MemberField
                            label="CR"
                            placeholder="Ex: CR-102938-DF"
                            value={createMemberForm.crNumber}
                            onChange={v => setCreateMemberForm({ ...createMemberForm, crNumber: v })}
                          />
                          <MemberField
                            label="Validade CR"
                            type="date"
                            value={createMemberForm.crValidity}
                            onChange={v => setCreateMemberForm({ ...createMemberForm, crValidity: v })}
                          />
                          <MemberField
                            label="Região Militar"
                            value={createMemberForm.militaryRegion}
                            onChange={v => setCreateMemberForm({ ...createMemberForm, militaryRegion: v })}
                          />
                          <MemberField
                            label="Data de filiação ao clube"
                            type="date"
                            value={createMemberForm.clubAffiliationDate}
                            onChange={v => setCreateMemberForm({ ...createMemberForm, clubAffiliationDate: v })}
                          />
                        </>
                      )}
                    </div>
                  </div>

                  {/* 3. Validades & Plano de Anuidade */}
                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Validades & Plano de Anuidade (Exclusivo Diretor)</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <MemberField
                        label="Vencimento Anuidade"
                        type="date"
                        value={createMemberForm.signatureExpiry}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, signatureExpiry: v })}
                      />
                      <MemberField
                        label="Número de registro do livro físico"
                        value={createMemberForm.bookNumber}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, bookNumber: v })}
                      />
                      <div className="sm:col-span-2">
                        <MemberSelect
                          label="Plano de Anuidade do Atleta"
                          value={createMemberForm.annuityPlanId}
                          onChange={v => setCreateMemberForm({ ...createMemberForm, annuityPlanId: v })}
                          options={[
                            { value: '', label: 'Nenhum plano específico (Anuidade Avulsa / Padrão R$ 360,00)' },
                            ...annuityPlans
                              .filter(p => !p.clubId || p.clubId === currentUser?.clubId)
                              .map(p => ({
                                value: p.id,
                                label: `${p.name} — R$ ${p.price.toFixed(2)}`
                              }))
                          ]}
                        />
                        <button
                          type="button"
                          onClick={() => setShowClubPlanManager(v => !v)}
                          className="mt-1.5 text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                        >
                          {showClubPlanManager ? 'Ocultar planos de anuidade do clube' : '+ Criar ou editar planos de anuidade do clube'}
                        </button>

                        {showClubPlanManager && (
                          <div className="mt-3 p-4 bg-white border border-slate-200 rounded-xl space-y-3">
                            <p className="text-[11px] text-slate-500">
                              Planos criados aqui valem só para os atletas do seu clube — não usam nem afetam os planos do estande principal.
                            </p>
                            {planError && <div className="bg-rose-50 border border-rose-200 text-rose-800 p-2.5 rounded-lg text-[11px] font-semibold">{planError}</div>}
                            {planSuccess && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-2.5 rounded-lg text-[11px] font-semibold">{planSuccess}</div>}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                              <div className="sm:col-span-5">
                                <input
                                  type="text"
                                  placeholder="Nome do plano (ex: Sócio Ouro)"
                                  value={planName}
                                  onChange={e => setPlanName(e.target.value)}
                                  className="w-full bg-slate-50 border border-slate-200 outline-none p-2 rounded-lg text-xs font-semibold text-slate-800 focus:border-blue-500"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <input
                                  type="number"
                                  step="0.01"
                                  placeholder="Valor (R$)"
                                  value={planPrice}
                                  onChange={e => setPlanPrice(e.target.value)}
                                  className="w-full bg-slate-50 border border-slate-200 outline-none p-2 rounded-lg text-xs font-semibold text-slate-800 focus:border-blue-500 font-mono"
                                />
                              </div>
                              <div className="sm:col-span-4 flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={handleSaveAnnuityPlan}
                                  disabled={savingPlan}
                                  className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-[11px] py-2 rounded-lg transition cursor-pointer"
                                >
                                  {savingPlan ? 'Salvando...' : editingPlanId ? 'Atualizar' : 'Criar plano'}
                                </button>
                                {editingPlanId && (
                                  <button
                                    type="button"
                                    onClick={cancelEditingPlan}
                                    className="px-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold rounded-lg transition cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                )}
                              </div>
                            </div>

                            {annuityPlans.filter(p => p.clubId === currentUser?.clubId).length > 0 && (
                              <div className="space-y-1.5 pt-1">
                                {annuityPlans.filter(p => p.clubId === currentUser?.clubId).map(plan => (
                                  <div key={plan.id} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 gap-2">
                                    <span className="text-[11px] font-semibold text-slate-700 truncate">{plan.name} — R$ {plan.price.toFixed(2)}</span>
                                    <div className="flex gap-2 shrink-0">
                                      <button type="button" onClick={() => startEditingPlan(plan)} className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer">Editar</button>
                                      <button type="button" onClick={() => handleDeletePlan(plan.id, plan.name)} className="text-[10px] font-bold text-rose-600 hover:text-rose-800 cursor-pointer">Excluir</button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 4. Contato */}
                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Contato</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <MemberField
                        label="Celular / WhatsApp"
                        type="tel"
                        value={createMemberForm.phone}
                        onChange={v => setCreateMemberForm({ ...createMemberForm, phone: v })}
                        placeholder="(00) 90000-0000"
                      />
                    </div>
                  </div>

                  {/* 5. Endereço */}
                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Endereço</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <MemberField label="CEP" value={createMemberForm.cep} onChange={v => setCreateMemberForm({ ...createMemberForm, cep: v })} />
                      <MemberField label="Endereço" value={createMemberForm.address} onChange={v => setCreateMemberForm({ ...createMemberForm, address: v })} />
                      <MemberField label="Número" value={createMemberForm.addressNumber} onChange={v => setCreateMemberForm({ ...createMemberForm, addressNumber: v })} />
                      <MemberField label="Complemento" value={createMemberForm.complement} onChange={v => setCreateMemberForm({ ...createMemberForm, complement: v })} />
                      <MemberField label="Bairro" value={createMemberForm.neighborhood} onChange={v => setCreateMemberForm({ ...createMemberForm, neighborhood: v })} />
                      <MemberField label="Cidade" value={createMemberForm.city} onChange={v => setCreateMemberForm({ ...createMemberForm, city: v })} />
                      <MemberField label="Estado" value={createMemberForm.state} onChange={v => setCreateMemberForm({ ...createMemberForm, state: v })} />
                    </div>
                  </div>

                  {/* 6. Documentos (Opcional) */}
                  <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                    <h4 className="font-bold text-xs text-slate-700">Documentos (PDF/JPG/PNG até 1MB — opcional)</h4>
                    {createMemberDocError && (
                      <div className="bg-red-50 text-red-700 p-2.5 rounded-lg text-[11px] font-semibold">{createMemberDocError}</div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">RG ou CNH</label>
                        <input
                          type="file"
                          accept="application/pdf,image/jpeg,image/png"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            if (f && f.size > 1024 * 1024) {
                              setCreateMemberDocError('Arquivo maior que 1MB.');
                              e.target.value = '';
                              return;
                            }
                            setCreateMemberDocError('');
                            setCreateMemberDocs(prev => ({ ...prev, rg_cnh: f }));
                          }}
                          className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                        />
                        {createMemberDocs.rg_cnh && (
                          <p className="text-[11px] text-emerald-700 font-semibold">Selecionado: {createMemberDocs.rg_cnh.name}</p>
                        )}
                      </div>
                      {createMemberForm.isCac && (
                        <>
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-500 uppercase block">CR</label>
                            <input
                              type="file"
                              accept="application/pdf,image/jpeg,image/png"
                              onChange={(e) => {
                                const f = e.target.files?.[0] || null;
                                if (f && f.size > 1024 * 1024) {
                                  setCreateMemberDocError('Arquivo maior que 1MB.');
                                  e.target.value = '';
                                  return;
                                }
                                setCreateMemberDocError('');
                                setCreateMemberDocs(prev => ({ ...prev, cr: f }));
                              }}
                              className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                            />
                            {createMemberDocs.cr && (
                              <p className="text-[11px] text-emerald-700 font-semibold">Selecionado: {createMemberDocs.cr.name}</p>
                            )}
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-500 uppercase block">Declaração de filiação</label>
                            <input
                              type="file"
                              accept="application/pdf,image/jpeg,image/png"
                              onChange={(e) => {
                                const f = e.target.files?.[0] || null;
                                if (f && f.size > 1024 * 1024) {
                                  setCreateMemberDocError('Arquivo maior que 1MB.');
                                  e.target.value = '';
                                  return;
                                }
                                setCreateMemberDocError('');
                                setCreateMemberDocs(prev => ({ ...prev, declaracao_filiacao: f }));
                              }}
                              className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                            />
                            {createMemberDocs.declaracao_filiacao && (
                              <p className="text-[11px] text-emerald-700 font-semibold">Selecionado: {createMemberDocs.declaracao_filiacao.name}</p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setShowCreateMemberForm(false)}
                      disabled={creatingMember}
                      className="px-4 py-3 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={creatingMember}
                      className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                    >
                      {creatingMember ? 'Salvando...' : 'Cadastrar Membro'}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h4 className="font-display font-bold text-slate-900 text-sm">
                    Membros do Clube ({clubMembers.length} {clubMembers.length !== baseClubMembers.length ? `de ${baseClubMembers.length}` : ''})
                  </h4>
                  <p className="text-xs text-slate-400">
                    Utilize a busca e os filtros abaixo para localizar membros e editar seus cadastros.
                  </p>
                </div>

                {(memberSearchQuery || memberStatusFilter !== 'all' || memberAnuidadeFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setMemberSearchQuery('');
                      setMemberStatusFilter('all');
                      setMemberAnuidadeFilter('all');
                    }}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition cursor-pointer self-start sm:self-auto shrink-0"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>

              {/* Filter controls */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                {/* Search input */}
                <div className="sm:col-span-6 relative">
                  <input
                    type="text"
                    placeholder="Pesquisar por nome, CPF, e-mail, CR ou RG..."
                    value={memberSearchQuery}
                    onChange={e => setMemberSearchQuery(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 pl-9 pr-8 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                  {memberSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setMemberSearchQuery('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Filter by Status Cadastro */}
                <div className="sm:col-span-3">
                  <select
                    value={memberStatusFilter}
                    onChange={e => setMemberStatusFilter(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                  >
                    <option value="all">Status Cadastro: Todos</option>
                    <option value="complete">Cadastro Completo</option>
                    <option value="incomplete">Cadastro Incompleto</option>
                  </select>
                </div>

                {/* Filter by Anuidade */}
                <div className="sm:col-span-3">
                  <select
                    value={memberAnuidadeFilter}
                    onChange={e => setMemberAnuidadeFilter(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                  >
                    <option value="all">Anuidade: Todas</option>
                    <option value="active">Anuidade Ativa</option>
                    <option value="expired">Anuidade Vencida / Pendente</option>
                  </select>
                </div>
              </div>

              {/* Members List */}
              {clubMembers.length === 0 ? (
                <div className="py-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-2">
                  <Users className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs text-slate-500 font-medium">Nenhum membro encontrado com os filtros selecionados.</p>
                  {(memberSearchQuery || memberStatusFilter !== 'all' || memberAnuidadeFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMemberSearchQuery('');
                        setMemberStatusFilter('all');
                        setMemberAnuidadeFilter('all');
                      }}
                      className="text-xs text-blue-600 font-bold hover:underline cursor-pointer"
                    >
                      Redefinir busca e filtros
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[450px] overflow-y-auto pr-1">
                  {clubMembers.map((m) => {
                    const today = new Date().toISOString().split('T')[0];
                    const anuidadeExpiry = m.signatureExpiry ? m.signatureExpiry.split('T')[0] : '';
                    const isAnuidadeActive = Boolean(anuidadeExpiry && anuidadeExpiry >= today);

                    return (
                      <div
                        key={m.id}
                        className={`w-full flex flex-col sm:flex-row sm:items-center justify-between py-3 px-3 text-left rounded-xl transition gap-2 ${selectedMemberId === m.id ? 'bg-blue-50/80 border border-blue-200 shadow-xs' : 'hover:bg-slate-50'}`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-xs font-bold text-slate-900 truncate">{m.fullName}</p>
                            {m.crNumber && (
                              <span className="text-[9px] font-bold font-mono px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded">
                                CR: {m.crNumber}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 font-mono">
                            {m.cpf || 'CPF não informado'} {m.email ? `• ${m.email}` : ''} {m.phone ? `• Tel: ${m.phone}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
                          {onLoginAs && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Entrar como o atleta "${m.fullName}"? Você pode voltar para sua conta a qualquer momento pela barra que vai aparecer no topo.`)) {
                                  onLoginAs(m.id);
                                }
                              }}
                              className="flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer shadow-xs active:scale-95"
                              title="Entrar no sistema como este atleta"
                            >
                              <LogIn className="w-3.5 h-3.5" />
                              Entrar como Atleta
                            </button>
                          )}
                          {anuidadeExpiry && (
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full font-mono ${isAnuidadeActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                              Anuidade: {isAnuidadeActive ? 'Ativa' : 'Vencida'}
                            </span>
                          )}
                          <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${m.isProfileComplete ? 'text-emerald-700 bg-emerald-100' : 'text-amber-700 bg-amber-100'}`}>
                            {m.isProfileComplete ? 'Completo' : 'Incompleto'}
                          </span>
                          <button
                            type="button"
                            onClick={() => { setResetAthleteTarget(m); setResetAthletePassword(''); setResetAthleteError(''); setResetCopied(false); }}
                            className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer shadow-xs active:scale-95"
                            title="Gerar uma nova senha de acesso para este atleta"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                            Nova senha
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowCreateMemberForm(false);
                              setSelectedMemberId(m.id);
                              document.getElementById('member-edit-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }}
                            className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );

      case 'cessao_armas':
        return (
          <div className="space-y-6">
            {/* Form Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Termo de Cessão de Uso de Armamento</h3>
                  <p className="text-xs text-slate-400">Registro oficial conforme art. 34 do Decreto nº 11.615/2023 — os dados são salvos no banco de dados.</p>
                </div>
                <FileSignature className="w-5 h-5 text-blue-600" />
              </div>

              {cessaoError && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-4 py-3">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {cessaoError}
                </div>
              )}

              {cessaoSalva && (
                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl px-4 py-3">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  Cessão <strong>Nº {cessaoSalva.concessionNumber}</strong> registrada com sucesso!
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* ATLETA */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Atleta Recebedor</label>
                  {cessaoAtletaSelecionado ? (
                    <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                      <div>
                        <p className="text-xs font-bold text-emerald-800">{cessaoAtletaSelecionado.fullName}</p>
                        <p className="text-[10px] text-emerald-600 font-mono">{cessaoAtletaSelecionado.cpf}</p>
                      </div>
                      <button
                        onClick={() => { setCessaoAtletaSelecionado(null); setCessaoAtletaQuery(''); setCessaoSalva(null); }}
                        className="text-emerald-500 hover:text-emerald-700 transition"
                      ><X className="w-4 h-4" /></button>
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Digite CPF ou nome do atleta (mín. 3 chars)..."
                        value={cessaoAtletaQuery}
                        onChange={async (e) => {
                          const val = e.target.value;
                          setCessaoAtletaQuery(val);
                          setCessaoSalva(null);
                          if (val.length < 3) { setCessaoAtletaResults([]); return; }
                          try {
                            const r = await fetch(`/api/members/search?q=${encodeURIComponent(val)}`, { headers: { 'x-user-id': currentUser?.id || '' } });
                            const d = await r.json();
                            setCessaoAtletaResults(d.members || []);
                          } catch { setCessaoAtletaResults([]); }
                        }}
                        className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 pr-8"
                      />
                      <Search className="absolute right-3 top-3 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                      {cessaoAtletaResults.length > 0 && (
                        <div className="absolute z-20 top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                          {cessaoAtletaResults.map(m => (
                            <button
                              key={m.id}
                              onClick={() => { setCessaoAtletaSelecionado(m); setCessaoAtletaResults([]); setCessaoAtletaQuery(''); }}
                              className="w-full text-left px-4 py-2.5 hover:bg-blue-50 transition border-b border-slate-100 last:border-0"
                            >
                              <p className="text-xs font-semibold text-slate-800">{m.fullName}</p>
                              <p className="text-[10px] font-mono text-slate-500">{m.cpf}</p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* ARMA */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Arma Cedida (busca por Nº ou SIGMA)</label>
                  {cessaoArmaSelecionada ? (
                    <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
                      <div>
                        <p className="text-xs font-bold font-mono text-blue-900">Série: {resolveWeaponSerial(cessaoArmaSelecionada)} • Sigma: {cessaoArmaSelecionada.sigmaNumber || '—'}</p>
                        <p className="text-[11px] text-blue-700 font-medium">{cessaoArmaSelecionada.manufacturer ? `${cessaoArmaSelecionada.manufacturer} ` : ''}{cessaoArmaSelecionada.model} — {cessaoArmaSelecionada.caliber || 'Sem calibre'}</p>
                      </div>
                      <button
                        onClick={() => { setCessaoArmaSelecionada(null); setCessaoArmaQuery(''); setCessaoSalva(null); }}
                        className="text-blue-500 hover:text-blue-700 transition"
                      ><X className="w-4 h-4" /></button>
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Digite Nº de Série ou SIGMA completo..."
                        value={cessaoArmaQuery}
                        onChange={async (e) => {
                          const val = e.target.value;
                          setCessaoArmaQuery(val);
                          setCessaoSalva(null);
                          if (val.trim().length < 2) { setCessaoArmaResults([]); return; }
                          try {
                            const token = localStorage.getItem('gg_token');
                            const targetParam = cessaoAtletaSelecionado?.id ? `&targetUserId=${encodeURIComponent(cessaoAtletaSelecionado.id)}` : '';
                            const r = await fetch(`/api/weapons/search?q=${encodeURIComponent(val)}${targetParam}`, {
                              headers: {
                                ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
                                'x-user-id': currentUser?.id || ''
                              }
                            });
                            const d = await r.json();
                            setCessaoArmaResults(d.weapons || []);
                          } catch { setCessaoArmaResults([]); }
                        }}
                        className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 pr-8"
                      />
                      <Search className="absolute right-3 top-3 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                      {cessaoArmaResults.length > 0 && (
                        <div className="absolute z-20 top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                          {cessaoArmaResults.map((w: any) => (
                            <button
                              key={w.id}
                              onClick={() => { setCessaoArmaSelecionada(w); setCessaoArmaResults([]); setCessaoArmaQuery(''); }}
                              className="w-full text-left px-4 py-2.5 hover:bg-blue-50 transition border-b border-slate-100 last:border-0 cursor-pointer"
                            >
                              <p className="text-xs font-bold font-mono text-slate-900">Série: {resolveWeaponSerial(w)} • Sigma: {w.sigmaNumber || '—'}</p>
                              <p className="text-[11px] text-slate-600 font-medium">{w.manufacturer ? `${w.manufacturer} ` : ''}{w.model} — {w.caliber || 'Sem calibre'}</p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* DATA INÍCIO */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Data de Início da Cessão</label>
                  <input
                    type="date"
                    value={cessaoDataInicio}
                    onChange={(e) => { setCessaoDataInicio(e.target.value); setCessaoSalva(null); }}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                  />
                </div>

                {/* DATA FIM */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Data de Fim da Cessão</label>
                  <input
                    type="date"
                    value={cessaoDataFim}
                    onChange={(e) => { setCessaoDataFim(e.target.value); setCessaoSalva(null); }}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                  />
                </div>
              </div>

              {/* ACTIONS */}
              <div className="flex gap-3 pt-2">
                <button
                  onClick={async () => {
                    if (!cessaoAtletaSelecionado || !cessaoArmaSelecionada || !cessaoDataInicio || !cessaoDataFim) {
                      setCessaoError('Preencha todos os campos: atleta, arma e datas de início e fim.');
                      return;
                    }
                    if (cessaoDataFim < cessaoDataInicio) {
                      setCessaoError('A data de fim deve ser igual ou posterior à data de início.');
                      return;
                    }
                    setCessaoError('');
                    setCessaoSaving(true);
                    try {
                      const r = await fetch('/api/weapon-concessions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'x-user-id': currentUser?.id || '' },
                        body: JSON.stringify({
                          athleteId: cessaoAtletaSelecionado.id,
                          weaponId: cessaoArmaSelecionada.id,
                          startDate: cessaoDataInicio,
                          endDate: cessaoDataFim,
                        }),
                      });
                      const d = await r.json();
                      if (!r.ok) throw new Error(d.error || 'Erro ao registrar.');
                      setCessaoSalva(d.concession);
                      setCessaoPdfOpen(false);
                    } catch (err: any) {
                      setCessaoError(err.message || 'Erro ao registrar cessão.');
                    } finally {
                      setCessaoSaving(false);
                    }
                  }}
                  disabled={cessaoSaving || !cessaoAtletaSelecionado || !cessaoArmaSelecionada || !cessaoDataInicio || !cessaoDataFim}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs py-3 rounded-xl font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md shadow-blue-50"
                >
                  {cessaoSaving ? <><div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> Registrando...</> : <><Save className="w-4 h-4" /> Registrar Cessão</>}
                </button>

                {cessaoSalva && (
                  <button
                    onClick={() => setCessaoPdfOpen(true)}
                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs py-3 px-5 rounded-xl font-bold transition shadow-md shadow-emerald-50 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    Gerar PDF
                  </button>
                )}
              </div>
            </div>

            {/* PDF MODAL */}
            {cessaoPdfOpen && cessaoSalva && (
              <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm p-4 overflow-auto">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl">
                  {/* Modal header */}
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
                    <h4 className="font-bold text-slate-800 text-sm">Pré-visualização — Cessão Nº {cessaoSalva.concessionNumber}</h4>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const el = document.getElementById('cessao-pdf-content');
                          if (!el || !cessaoSalva) return;
                          await downloadPdfFromElement(el, {
                            filename: `termo_cessao_armas_${cessaoSalva.concessionNumber}.pdf`,
                            orientation: 'portrait'
                          });
                        }}
                        className="flex items-center gap-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-semibold transition cursor-pointer shadow-xs"
                      ><Download className="w-3.5 h-3.5" /> Baixar Termo (PDF)</button>
                      <button onClick={() => setCessaoPdfOpen(false)} className="text-slate-400 hover:text-slate-600 transition"><X className="w-5 h-5" /></button>
                    </div>
                  </div>

                  {/* Document content */}
                  <div className="p-6 overflow-auto max-h-[75vh]">
                    <div id="cessao-pdf-content" className="font-mono text-[10px] text-slate-800 space-y-4 leading-relaxed">
                      <div className="text-center space-y-1 border-b border-slate-300 pb-4">
                        <p className="font-bold text-[11px]">ANEXO N</p>
                        <p className="font-bold text-[11px]">CESSÃO N° {cessaoSalva.concessionNumber}</p>
                        <p className="font-bold text-[11px]">CESSÃO DE ARMAS DE FOGO PARA UTILIZAÇÃO NA PRÁTICA DE TIRO DESPORTIVO</p>
                        <p className="text-[9px]">(art. 34 do Decreto nº 11.615/2023)</p>
                      </div>

                      <div className="space-y-3">
                        <p className="font-bold underline">1. Objeto da cessão</p>
                        <p>Arma da entidade de tiro desportivo cedida para pessoas com idade superior a vinte e cinco anos (inciso II, §2º, art. 34, Decreto nº 11.615/2023).</p>

                        <table className="w-full text-[9px] border-collapse border border-slate-400">
                          <tbody>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold w-40">Clube Cedente</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.clubName}</td></tr>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold">CNPJ</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.clubCnpj || '—'}</td></tr>
                          </tbody>
                        </table>

                        <p className="font-bold underline">2. Identificação da Arma Cedida</p>
                        <table className="w-full text-[9px] border-collapse border border-slate-400">
                          <tbody>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold w-40">Fabricante/Espécie</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.weaponManufacturer || '—'} / {cessaoSalva.weaponModel}</td></tr>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold">Calibre</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.weaponCaliber}</td></tr>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold">Nº SIGMA</td><td className="border border-slate-400 px-2 py-1 font-bold">{cessaoSalva.weaponSigma || cessaoSalva.weaponNumber || '—'}</td></tr>
                          </tbody>
                        </table>

                        <p className="font-bold underline">3. Identificação do Atirador Desportivo</p>
                        <table className="w-full text-[9px] border-collapse border border-slate-400">
                          <tbody>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold w-40">Nome Completo</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.athleteName}</td></tr>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold">CPF</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.athleteCpf}</td></tr>
                            <tr><td className="border border-slate-400 px-2 py-1 font-bold">Nº CR</td><td className="border border-slate-400 px-2 py-1">{cessaoSalva.athleteCr || '—'}</td></tr>
                          </tbody>
                        </table>

                        <p className="font-bold underline">4. Período de Cessão</p>
                        <table className="w-full text-[9px] border-collapse border border-slate-400">
                          <tbody>
                            <tr>
                              <td className="border border-slate-400 px-2 py-1 font-bold w-40">Data de Início</td>
                              <td className="border border-slate-400 px-2 py-1">{new Date(cessaoSalva.startDate + 'T12:00:00').toLocaleDateString('pt-BR')}</td>
                            </tr>
                            <tr>
                              <td className="border border-slate-400 px-2 py-1 font-bold">Data de Término</td>
                              <td className="border border-slate-400 px-2 py-1">{new Date(cessaoSalva.endDate + 'T12:00:00').toLocaleDateString('pt-BR')}</td>
                            </tr>
                          </tbody>
                        </table>

                        <p className="font-bold underline">5. Declaração</p>
                        <p>
                          O clube acima identificado declara, para os fins do art. 34 do Decreto nº 11.615/2023, que cede temporariamente o armamento descrito neste termo ao atirador identificado, para uso exclusivo em treinamentos e competições de tiro desportivo, no período indicado.
                        </p>

                        <div className="pt-6 flex justify-between items-end">
                          <p>{cessaoSalva.clubCity || '___________'}, {new Date().toLocaleDateString('pt-BR')}</p>
                          <div className="text-center">
                            <div className="h-px bg-slate-600 w-48 mb-1"></div>
                            <p>Assinatura e Carimbo do Responsável</p>
                            <p className="text-[8px]">{cessaoSalva.clubName}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        );


      case 'checkins':
        return <CheckinsManager currentUser={currentUser} clubs={clubs || []} users={users || []} weapons={weapons || []} modalities={modalities || []} onWeaponClaimed={onWeaponClaimed} />;

      case 'validar_checkins':
        return (
          <ValidarCheckinsPanel
            currentUser={currentUser}
            clubs={clubs || []}
            users={users}
            onRefreshData={onRefreshData}
          />
        );

      case 'registrar_treinamentos':
        return (
          <TreinamentosCompeticoesAdminPanel
            currentUser={currentUser}
            users={users}
            weapons={weapons}
            weaponLookupOptions={weaponLookupOptions}
            clubs={clubs}
            scopeClubId={currentUser?.clubId}
            isClubView={true}
            onAddWeapon={onAddWeapon}
            onRefreshData={onRefreshData}
            onWeaponClaimed={onWeaponClaimed}
          />
        );

      case 'validar_treinamentos':
        return (
          <ValidarTreinamentosPanel
            currentUser={currentUser}
            clubs={clubs || []}
            users={users}
            weapons={weapons}
            onRefreshData={onRefreshData}
          />
        );

      case 'relatorios_declaracoes':
        return (
          <ClubReportsViewer
            currentUser={currentUser}
            clubs={clubs}
            users={users}
            
            registrations={registrations}
            stageScores={stageScores}
            stages={stages}
            championships={championships}
            weapons={weapons}
            modalities={modalities}
          />
        );

      default:
        return null;
    }
  };

  // ==========================================
  // PLATAFORMA TAB CONTENT RENDERING
  // ==========================================
  const renderPlataformaContent = () => {
    switch (plataformaMenu) {
      case 'novo_clube':
        return (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-left">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Cadastrar Novo Clube Filiado</h3>
                  <p className="text-xs text-slate-400">Adicionar uma nova unidade ou clube filiado na rede nacional G&G. Cria o clube e o login do administrador local.</p>
                </div>
                <Landmark className="w-5 h-5 text-blue-600" />
              </div>

              {createClubSuccess && (
                <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                  <CheckCircle className="w-5 h-5 text-emerald-600" />
                  Unidade filiada integrada ao sistema nacional G&G!
                </div>
              )}
              {createClubError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{createClubError}</div>
              )}

              <form onSubmit={handleCreateClubSubmit} className="space-y-4 text-slate-800">
                <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500">Dados Principais</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <MemberField label="Nome do Estande/Clube" value={createClubForm.name} onChange={v => setCreateClubForm({ ...createClubForm, name: v })} placeholder="Ex: G&G Sobradinho Estande de Precisão" />
                    <MemberField label="Nome Fantasia" value={createClubForm.fantasyName} onChange={v => setCreateClubForm({ ...createClubForm, fantasyName: v })} placeholder="Ex: G&G Competições" />
                  </div>
                  <MemberField label="CNPJ Entidade" value={createClubForm.cnpj} onChange={v => setCreateClubForm({ ...createClubForm, cnpj: v })} placeholder="Ex: 45.981.042/0002-99" />
                  <MemberField label="Diretor Presidente Responsável" value={createClubForm.responsibleName} onChange={v => setCreateClubForm({ ...createClubForm, responsibleName: v })} placeholder="Ex: Gabriel Guedes" />
                  <MemberField label="E-mail de Contato" type="email" value={createClubForm.email} onChange={v => setCreateClubForm({ ...createClubForm, email: v })} placeholder="contato@clube.com" />
                  <MemberField label="Senha Inicial (Login do Clube)" type="password" value={createClubForm.password} onChange={v => setCreateClubForm({ ...createClubForm, password: v })} />
                  <MemberField label="Telefone" value={createClubForm.phone} onChange={v => setCreateClubForm({ ...createClubForm, phone: v })} placeholder="Ex: (61) 99123-4567" />
                  <MemberField label="CR do Clube" value={createClubForm.crNumber} onChange={v => setCreateClubForm({ ...createClubForm, crNumber: v })} placeholder="Opcional" />
                  <MemberField label="Validade do CR" type="date" value={createClubForm.crValidity} onChange={v => setCreateClubForm({ ...createClubForm, crValidity: v })} />
                  <MemberField label="Vencimento Anuidade" type="date" value={createClubForm.annuityDueDate} onChange={v => setCreateClubForm({ ...createClubForm, annuityDueDate: v })} />
                  <MemberField label="Valor Anuidade do Filiado (R$)" type="number" value={createClubForm.annuityPrice} onChange={v => setCreateClubForm({ ...createClubForm, annuityPrice: v })} placeholder="Ex: 300.00" />
                </div>

                <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 pt-2">Endereço da Unidade (Opcional)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <MemberField label="CEP" value={createClubForm.cep} onChange={v => setCreateClubForm({ ...createClubForm, cep: v })} placeholder="70000-000" />
                  <div className="sm:col-span-2">
                    <MemberField label="Endereço / Logradouro" value={createClubForm.address} onChange={v => setCreateClubForm({ ...createClubForm, address: v })} placeholder="Rua, Av, Setor..." />
                  </div>
                  <MemberField label="Número" value={createClubForm.addressNumber} onChange={v => setCreateClubForm({ ...createClubForm, addressNumber: v })} placeholder="Ex: 100" />
                  <MemberField label="Complemento" value={createClubForm.complement} onChange={v => setCreateClubForm({ ...createClubForm, complement: v })} placeholder="Ex: Galpão A" />
                  <MemberField label="Bairro" value={createClubForm.neighborhood} onChange={v => setCreateClubForm({ ...createClubForm, neighborhood: v })} placeholder="Ex: Centro" />
                  <MemberField label="Cidade" value={createClubForm.city} onChange={v => setCreateClubForm({ ...createClubForm, city: v })} placeholder="Ex: Sobradinho" />
                  <MemberField label="UF" value={createClubForm.state} onChange={v => setCreateClubForm({ ...createClubForm, state: v })} placeholder="Ex: DF" />
                </div>

                <div className="flex justify-end pt-3 border-t border-slate-100">
                  <button
                    type="submit"
                    disabled={creatingClub}
                    className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                  >
                    {creatingClub ? 'Salvando...' : 'Registrar Unidade'}
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-left">
              <h4 className="font-display font-bold text-slate-900 text-sm">Clubes Cadastrados ({clubs.length})</h4>

              {clubs.length > 0 && (
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Pesquisar clube por nome ou CNPJ..."
                    value={novoClubeListSearchQuery}
                    onChange={e => setNovoClubeListSearchQuery(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 pl-9 pr-8 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                  {novoClubeListSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setNovoClubeListSearchQuery('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {clubs.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhum clube filiado cadastrado ainda.</p>
              ) : (() => {
                const q = normalizeSearchText(novoClubeListSearchQuery.trim());
                const filteredClubs = q
                  ? clubs.filter(c => normalizeSearchText(c.name).includes(q) || normalizeSearchText(c.cnpj).includes(q))
                  : clubs;
                if (filteredClubs.length === 0) {
                  return <p className="text-xs text-slate-400">Nenhum clube encontrado para "{novoClubeListSearchQuery}".</p>;
                }
                return (
                <div className="grid grid-cols-1 gap-3">
                  {filteredClubs.map((club) => (
                    <div key={club.id} className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-3 bg-slate-50/50 hover:border-slate-300 transition">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-slate-900 text-sm">{club.name}</h4>
                          {club.crNumber && <span className="bg-blue-50 text-blue-700 text-[10px] font-bold px-2 py-0.5 rounded-full">CR: {club.crNumber}</span>}
                          {club.isPremium ? (
                            <span className="bg-emerald-50 text-emerald-700 text-[10px] font-bold px-2 py-0.5 rounded-full">Tenant ativo{club.subDomain ? ` • ${club.subDomain}` : ''}</span>
                          ) : (
                            <span className="bg-slate-100 text-slate-500 text-[10px] font-bold px-2 py-0.5 rounded-full">Clube membro</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">
                          <strong>CNPJ:</strong> {club.cnpj || 'Não informado'} • <strong>Diretor:</strong> {club.responsibleName || 'Não informado'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {club.address ? `${club.address}${club.addressNumber ? ', ' + club.addressNumber : ''}${club.neighborhood ? ' - ' + club.neighborhood : ''} | ` : ''}
                          {club.city ? `${club.city}${club.state ? '/' + club.state : ''}` : 'Cidade não informada'} • Tel: {club.phone || 'N/I'} • Email: {club.email || 'N/I'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {currentUser?.role === 'master_admin' && !club.isPremium && onActivateClubTenant && (
                          <button
                            onClick={() => startActivatingClub(club)}
                            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer shadow-2xs"
                          >
                            Ativar Recurso Completo
                          </button>
                        )}
                        {currentUser?.role === 'master_admin' && club.isPremium && onSetClubAdminCredentials && (
                          <button
                            onClick={() => startManagingAccess(club)}
                            className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer shadow-2xs"
                          >
                            Gerenciar Acesso
                          </button>
                        )}
                        {onLoginAs && (
                          <button
                            onClick={() => handleLoginAsClub(club)}
                            disabled={loginAsClubLoadingId === club.id}
                            className="flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer shadow-2xs disabled:opacity-60"
                            title="Entrar no sistema como este clube"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            {loginAsClubLoadingId === club.id ? 'Entrando...' : 'Entrar como Clube'}
                          </button>
                        )}
                        <button
                          onClick={() => startEditingClub(club)}
                          className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer shadow-2xs"
                        >
                          <Pencil className="w-3.5 h-3.5 text-blue-600" />
                          Editar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                );
              })()}
            </div>

            {/* Modal de Edição do Clube */}
            {editingClub && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl overflow-hidden shadow-2xl text-slate-800 flex flex-col max-h-[90vh] text-left">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
                    <div>
                      <h4 className="font-display font-bold text-slate-900 text-base">Editar Clube: {editingClub.name}</h4>
                      <p className="text-xs text-slate-400">Atualizar dados cadastrais e de endereço do clube filiado.</p>
                    </div>
                    <button onClick={() => setEditingClub(null)} className="text-slate-400 hover:text-slate-600 p-1">
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <form onSubmit={handleSaveEditClub} className="p-6 overflow-y-auto space-y-4">
                    {editClubSuccess && (
                      <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                        <CheckCircle className="w-5 h-5 text-emerald-600" />
                        Cadastro do clube atualizado com sucesso!
                      </div>
                    )}
                    {editClubError && (
                      <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{editClubError}</div>
                    )}

                    <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500">Dados Principais</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <MemberField label="Nome do Estande/Clube" value={editingClubForm.name} onChange={v => setEditingClubForm({ ...editingClubForm, name: v })} />
                        <MemberField label="Nome Fantasia" value={editingClubForm.fantasyName} onChange={v => setEditingClubForm({ ...editingClubForm, fantasyName: v })} placeholder="Ex: G&G Competições" />
                      </div>
                      <MemberField label="CNPJ Entidade" value={editingClubForm.cnpj} onChange={v => setEditingClubForm({ ...editingClubForm, cnpj: v })} />
                      <MemberField label="CR do Clube" value={editingClubForm.crNumber} onChange={v => setEditingClubForm({ ...editingClubForm, crNumber: v })} />
                      <MemberField label="Validade do CR" type="date" value={editingClubForm.crValidity} onChange={v => setEditingClubForm({ ...editingClubForm, crValidity: v })} />
                      <MemberField label="Vencimento Anuidade" type="date" value={editingClubForm.annuityDueDate} onChange={v => setEditingClubForm({ ...editingClubForm, annuityDueDate: v })} />
                      {editingClub && editingClub.id !== currentUser?.clubId && (
                        <MemberField label="Valor Anuidade do Filiado (R$)" type="number" value={editingClubForm.annuityPrice} onChange={v => setEditingClubForm({ ...editingClubForm, annuityPrice: v })} placeholder="Ex: 300.00" />
                      )}
                      <MemberField label="Diretor Presidente Responsável" value={editingClubForm.responsibleName} onChange={v => setEditingClubForm({ ...editingClubForm, responsibleName: v })} />
                      <MemberField label="E-mail de Contato" type="email" value={editingClubForm.email} onChange={v => setEditingClubForm({ ...editingClubForm, email: v })} />
                      <MemberField label="Telefone" value={editingClubForm.phone} onChange={v => setEditingClubForm({ ...editingClubForm, phone: v })} />
                    </div>

                    <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500 pt-2">Endereço Completo</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <MemberField label="CEP" value={editingClubForm.cep} onChange={v => setEditingClubForm({ ...editingClubForm, cep: v })} />
                      <div className="sm:col-span-2">
                        <MemberField label="Endereço / Logradouro" value={editingClubForm.address} onChange={v => setEditingClubForm({ ...editingClubForm, address: v })} />
                      </div>
                      <MemberField label="Número" value={editingClubForm.addressNumber} onChange={v => setEditingClubForm({ ...editingClubForm, addressNumber: v })} />
                      <MemberField label="Complemento" value={editingClubForm.complement} onChange={v => setEditingClubForm({ ...editingClubForm, complement: v })} />
                      <MemberField label="Bairro" value={editingClubForm.neighborhood} onChange={v => setEditingClubForm({ ...editingClubForm, neighborhood: v })} />
                      <MemberField label="Cidade" value={editingClubForm.city} onChange={v => setEditingClubForm({ ...editingClubForm, city: v })} />
                      <MemberField label="UF" value={editingClubForm.state} onChange={v => setEditingClubForm({ ...editingClubForm, state: v })} />
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500">Localização GPS do Estande (Check-in e Presença)</h4>
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.geolocation) {
                            navigator.geolocation.getCurrentPosition(pos => {
                              setEditingClubForm(prev => ({
                                ...prev,
                                latitude: String(pos.coords.latitude),
                                longitude: String(pos.coords.longitude)
                              }));
                            });
                          }
                        }}
                        className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-1 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5" /> Usar Minha Localização Atual (GPS)
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <MemberField label="Latitude" value={editingClubForm.latitude || ''} onChange={v => setEditingClubForm({ ...editingClubForm, latitude: v })} placeholder="Ex: -19.92083" />
                      <MemberField label="Longitude" value={editingClubForm.longitude || ''} onChange={v => setEditingClubForm({ ...editingClubForm, longitude: v })} placeholder="Ex: -43.93778" />
                      <MemberField label="Raio Máximo Check-in (Metros)" type="number" value={editingClubForm.checkinRadiusMeters || '500'} onChange={v => setEditingClubForm({ ...editingClubForm, checkinRadiusMeters: v })} placeholder="Ex: 500" />
                    </div>

                    {editClubSuccess && (
                      <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                        <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                        Cadastro do clube atualizado com sucesso!
                      </div>
                    )}
                    {editClubError && (
                      <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{editClubError}</div>
                    )}
                    <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setEditingClub(null)}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingEditClub}
                        className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                      >
                        {savingEditClub ? 'Salvando...' : 'Salvar Alterações'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );

      case 'novo_atleta': {
        const athleteTotalPages = Math.max(Math.ceil(pagedAthletesTotal / ATHLETES_PAGE_SIZE), 1);

        return (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-left">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Cadastrar Novo Atleta</h3>
                  <p className="text-xs text-slate-400">Adicionar um atleta em qualquer clube da rede nacional G&G.</p>
                </div>
                <Users className="w-5 h-5 text-blue-600" />
              </div>

              {createAthleteSuccess && (
                <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                  <CheckCircle className="w-5 h-5 text-emerald-600" />
                  Atleta cadastrado com sucesso!
                </div>
              )}
              {createAthleteError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{createAthleteError}</div>
              )}

              <form onSubmit={handleCreateAthleteSubmit} className="space-y-4 text-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Clube</label>
                    <select
                      value={createAthleteForm.clubId}
                      onChange={e => setCreateAthleteForm({ ...createAthleteForm, clubId: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                    >
                      <option value="">Selecione o clube...</option>
                      {clubs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <MemberField label="Nome completo" value={createAthleteForm.fullName} onChange={v => setCreateAthleteForm({ ...createAthleteForm, fullName: v })} placeholder="Ex: Carlos Cabral" />
                  <MemberField label="CPF" value={createAthleteForm.cpf} onChange={v => setCreateAthleteForm({ ...createAthleteForm, cpf: v })} placeholder="Ex: 000.000.000-00" />
                  <MemberField label="E-mail de contato" type="email" value={createAthleteForm.email} onChange={v => setCreateAthleteForm({ ...createAthleteForm, email: v })} placeholder="carlos@exemplo.com" />
                  <MemberField label="Senha inicial" type="password" value={createAthleteForm.password} onChange={v => setCreateAthleteForm({ ...createAthleteForm, password: v })} />
                </div>
                <div className="flex justify-end pt-3 border-t border-slate-100">
                  <button
                    type="submit"
                    disabled={creatingAthlete}
                    className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                  >
                    {creatingAthlete ? 'Salvando...' : 'Cadastrar Atleta'}
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-left">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h4 className="font-display font-bold text-slate-900 text-sm">Atletas Cadastrados ({pagedAthletesTotal})</h4>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="w-full sm:w-56">
                    <SearchableSelect
                      label=""
                      value={athleteClubFilter}
                      onChange={setAthleteClubFilter}
                      placeholder="Todos os clubes"
                      options={[
                        { value: '', label: 'Todos os clubes' },
                        ...clubs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => ({ value: c.id, label: c.name }))
                      ]}
                    />
                  </div>
                  <select
                    value={athleteAnnuityFilter}
                    onChange={e => setAthleteAnnuityFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 outline-none px-3 py-2 rounded-xl focus:border-blue-500 text-xs text-slate-700 w-full sm:w-44"
                  >
                    <option value="">Status de anuidade: todos</option>
                    {(Object.keys(ANNUITY_STATUS_LABELS) as Array<keyof typeof ANNUITY_STATUS_LABELS>).map(status => (
                      <option key={status} value={status}>{ANNUITY_STATUS_LABELS[status]}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={athleteSearchQuery}
                    onChange={e => setAthleteSearchQuery(e.target.value)}
                    placeholder="Buscar por nome ou CPF..."
                    className="bg-slate-50 border border-slate-200 outline-none px-3 py-2 rounded-xl focus:border-blue-500 text-xs text-slate-700 w-full sm:w-64"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Página {athletePage} de {athleteTotalPages} — navegue pelas páginas para ver todos os cadastros, mesmo sem saber o CPF.
              </p>
              {loadingAthletes ? (
                <p className="text-xs text-slate-400">Carregando...</p>
              ) : pagedAthletes.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhum atleta encontrado.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {pagedAthletes.map(u => {
                    const club = clubs.find(c => c.id === u.clubId);
                    const athleteStatus = annuityStatus(u.signatureExpiry);
                    const athleteStatusStyle = athleteStatus === 'regular' ? 'bg-emerald-100 text-emerald-800'
                      : athleteStatus === 'a_vencer' ? 'bg-sky-100 text-sky-800'
                      : athleteStatus === 'vencida' ? 'bg-rose-100 text-rose-800'
                      : 'bg-amber-100 text-amber-800';
                    return (
                      <div key={u.id} className="border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row justify-between sm:items-center gap-2 bg-slate-50/50 hover:border-slate-300 transition">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-bold text-slate-900 text-xs">{u.fullName}</h4>
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded uppercase shrink-0 ${athleteStatusStyle}`}>
                              {ANNUITY_STATUS_LABELS[athleteStatus]}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">CPF: {u.cpf || 'N/I'} • Clube: {club?.name || 'Não vinculado'}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {onLoginAs && (
                            <button
                              onClick={() => {
                                if (window.confirm(`Entrar como o atleta "${u.fullName}"? Você pode voltar para sua conta a qualquer momento pela barra que vai aparecer no topo.`)) {
                                  onLoginAs(u.id);
                                }
                              }}
                              className="flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                              title="Entrar no sistema como este atleta"
                            >
                              <LogIn className="w-3 h-3" />
                              Entrar como Atleta
                            </button>
                          )}
                          <button
                            onClick={() => startEditingAthlete(u)}
                            className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                          >
                            <Pencil className="w-3 h-3 text-blue-600" />
                            Editar
                          </button>
                          <button
                            onClick={() => { setResetAthleteTarget(u); setResetAthletePassword(''); setResetAthleteError(''); setResetCopied(false); }}
                            className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                            title="Gerar uma nova senha de acesso para este atleta"
                          >
                            <KeyRound className="w-3 h-3 text-amber-600" />
                            Nova senha
                          </button>
                          <button
                            onClick={() => openDeleteAthlete(u)}
                            className="flex items-center gap-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                            title="Excluir este atleta definitivamente"
                          >
                            <Trash2 className="w-3 h-3" />
                            Excluir
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {athleteTotalPages > 1 && (
                <div className="flex items-center justify-center gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setAthletePage(p => Math.max(p - 1, 1))}
                    disabled={athletePage <= 1 || loadingAthletes}
                    className="flex items-center gap-1 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <span className="text-[11px] text-slate-500 font-semibold">Página {athletePage} de {athleteTotalPages}</span>
                  <button
                    type="button"
                    onClick={() => setAthletePage(p => Math.min(p + 1, athleteTotalPages))}
                    disabled={athletePage >= athleteTotalPages || loadingAthletes}
                    className="flex items-center gap-1 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {athleteActionMsg && (
              <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                <CheckCircle className="w-5 h-5 text-emerald-600" />
                {athleteActionMsg}
              </div>
            )}

            {/* Modal de Exclusão do Atleta */}
            {deleteAthleteTarget && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                <div className="bg-white rounded-2xl border border-red-200 w-full max-w-md overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left max-h-[90vh]">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-red-100 bg-red-50">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5 text-red-600" />
                      <div>
                        <h4 className="font-display font-bold text-red-800 text-base">Excluir atleta</h4>
                        <p className="text-xs text-red-600">{deleteAthleteTarget.fullName}</p>
                      </div>
                    </div>
                    <button onClick={closeDeleteAthlete} className="text-slate-400 hover:text-slate-600 p-1">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="p-6 space-y-4 overflow-y-auto">
                    {deleteAthleteLoading ? (
                      <div className="py-6 text-center text-slate-400">
                        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-red-500" />
                        <p className="text-xs">Verificando os dados do atleta...</p>
                      </div>
                    ) : deleteAthleteSummary ? (
                      <>
                        <div>
                          <p className="text-sm font-bold text-slate-900 mb-2">Este atleta possui:</p>
                          <ul className="text-sm text-slate-700 space-y-1 font-mono">
                            <li><strong>{deleteAthleteSummary.championshipResults}</strong> Participações em campeonatos com resultados lançados</li>
                            <li><strong>{deleteAthleteSummary.trainings}</strong> Registros de Habitualidade</li>
                            <li><strong>{deleteAthleteSummary.posts}</strong> Posts no feed</li>
                          </ul>
                        </div>
                        {(deleteAthleteSummary.also.registrationsWithoutResult > 0 || deleteAthleteSummary.also.paidRegistrations > 0 || deleteAthleteSummary.also.comments > 0 || deleteAthleteSummary.also.weapons > 0) && (
                          <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                            Também serão apagados:{' '}
                            {[
                              deleteAthleteSummary.also.registrationsWithoutResult > 0 && `${deleteAthleteSummary.also.registrationsWithoutResult} inscrição(ões) sem resultado`,
                              deleteAthleteSummary.also.comments > 0 && `${deleteAthleteSummary.also.comments} comentário(s)`,
                              deleteAthleteSummary.also.weapons > 0 && `${deleteAthleteSummary.also.weapons} arma(s) cadastrada(s)`,
                            ].filter(Boolean).join(', ') || 'curtidas, seguidores e saldos de munição'}.
                            {deleteAthleteSummary.also.paidRegistrations > 0 && (
                              <span className="block mt-1 font-semibold text-amber-700">
                                Atenção: {deleteAthleteSummary.also.paidRegistrations} inscrição(ões) deste atleta estão com pagamento aprovado e deixarão de constar nos relatórios financeiros.
                              </span>
                            )}
                          </p>
                        )}
                        <p className="text-sm font-bold text-slate-900">Deseja realmente excluir este atleta?</p>
                        <p className="text-sm font-bold text-red-700">Esta ação não tem como ser desfeita!</p>
                        <div className="space-y-1">
                          <label className="text-xs text-slate-600 block">
                            Escreva abaixo: <strong>"ciente"</strong> para registrar que está ciente que esta ação não tem como ser desfeita.
                          </label>
                          <input
                            type="text"
                            value={deleteAthleteConfirm}
                            onChange={e => setDeleteAthleteConfirm(e.target.value)}
                            placeholder="ciente"
                            autoFocus
                            className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-red-500 text-sm text-slate-800"
                          />
                        </div>
                      </>
                    ) : null}
                    {deleteAthleteError && (
                      <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{deleteAthleteError}</div>
                    )}
                  </div>
                  <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
                    <button
                      type="button"
                      onClick={closeDeleteAthlete}
                      disabled={deletingAthlete}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={confirmDeleteAthlete}
                      disabled={!deleteAthleteSummary || deleteAthleteConfirm.trim().toLowerCase() !== 'ciente' || deletingAthlete}
                      className="bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs px-6 py-2.5 rounded-xl font-bold transition cursor-pointer"
                    >
                      {deletingAthlete ? 'Excluindo...' : 'Excluir definitivamente'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal de Nova Senha do Atleta agora é global (renderizado no topo do AdminPanel) para atender tanto "Novo Atleta" quanto "Cadastrar Membros" */}

            {/* Modal de Edição do Atleta — formulário único com todos os dados */}
            {editingAthlete && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left max-h-[90vh]">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50 shrink-0">
                    <div>
                      <h4 className="font-display font-bold text-slate-900 text-base">Editar Atleta</h4>
                      <p className="text-xs text-slate-400">{editingAthlete.fullName}</p>
                    </div>
                    <button onClick={() => setEditingAthlete(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <form onSubmit={handleSaveEditAthlete} className="p-6 space-y-5 overflow-y-auto">
                    {editAthleteSuccess && (
                      <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                        <CheckCircle className="w-5 h-5 text-emerald-600" />
                        Atleta atualizado com sucesso!
                      </div>
                    )}
                    {editAthleteError && (
                      <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{editAthleteError}</div>
                    )}

                    <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                      <h5 className="font-bold text-xs text-slate-700">Clube & Acesso{!canEditAthleteClubCpfEmail && ' (exclusivo do gestor da franquia)'}</h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block">Clube</label>
                          <select
                            value={editAthleteForm.clubId}
                            onChange={e => setEditAthleteForm({ ...editAthleteForm, clubId: e.target.value })}
                            disabled={!canEditAthleteClubCpfEmail}
                            className={`w-full border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 ${canEditAthleteClubCpfEmail ? 'bg-slate-50' : 'bg-slate-100 text-slate-500 cursor-not-allowed'}`}
                          >
                            <option value="">Selecione o clube...</option>
                            {clubs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                        <MemberField label="CPF" value={editAthleteForm.cpf} onChange={v => setEditAthleteForm({ ...editAthleteForm, cpf: v })} disabled={!canEditAthleteClubCpfEmail} />
                        <div className="sm:col-span-2">
                          <MemberField label="E-mail" type="email" value={editAthleteForm.email} onChange={v => setEditAthleteForm({ ...editAthleteForm, email: v })} disabled={!canEditAthleteClubCpfEmail} />
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                      <h5 className="font-bold text-xs text-slate-700">Dados Cadastrais</h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="sm:col-span-2"><MemberField label="Nome completo" value={editAthleteForm.fullName} onChange={v => setEditAthleteForm({ ...editAthleteForm, fullName: v })} /></div>
                        <div className="sm:col-span-2 space-y-1.5">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block">Você é CAC (Caçador, Atirador ou Colecionador)?</label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setEditAthleteIsCac(true)}
                              className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${editAthleteIsCac ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
                            >
                              Sou CAC
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditAthleteIsCac(false)}
                              className={`flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${!editAthleteIsCac ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}
                            >
                              Não sou CAC
                            </button>
                          </div>
                        </div>
                        <MemberField label="Data de nascimento" type="date" value={editAthleteForm.birthDate} onChange={v => setEditAthleteForm({ ...editAthleteForm, birthDate: v })} />
                        <MemberSelect
                          label="Sexo"
                          value={editAthleteForm.sex}
                          onChange={v => setEditAthleteForm({ ...editAthleteForm, sex: v })}
                          options={[{ value: 'masculino', label: 'Masculino' }, { value: 'feminino', label: 'Feminino' }]}
                        />
                        <MemberField label="Nome do pai" value={editAthleteForm.fatherName} onChange={v => setEditAthleteForm({ ...editAthleteForm, fatherName: v })} />
                        <MemberField label="Nome da mãe" value={editAthleteForm.motherName} onChange={v => setEditAthleteForm({ ...editAthleteForm, motherName: v })} />
                        <MemberField label="Nacionalidade" value={editAthleteForm.nationality} onChange={v => setEditAthleteForm({ ...editAthleteForm, nationality: v })} />
                        <MemberField label="Celular" type="tel" value={editAthleteForm.phone} onChange={v => setEditAthleteForm({ ...editAthleteForm, phone: v })} />
                        {editAthleteIsCac && (
                          <>
                            <MemberField label="CR" placeholder="Ex: CR-102938-DF" value={editAthleteForm.crNumber} onChange={v => setEditAthleteForm({ ...editAthleteForm, crNumber: v })} />
                            <MemberField label="Validade CR" type="date" value={editAthleteForm.crValidity} onChange={v => setEditAthleteForm({ ...editAthleteForm, crValidity: v })} />
                            <MemberField label="Região Militar" value={editAthleteForm.militaryRegion} onChange={v => setEditAthleteForm({ ...editAthleteForm, militaryRegion: v })} />
                            <MemberField label="Data de filiação ao clube" type="date" value={editAthleteForm.clubAffiliationDate} onChange={v => setEditAthleteForm({ ...editAthleteForm, clubAffiliationDate: v })} />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                      <h5 className="font-bold text-xs text-slate-700">Endereço</h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <MemberField label="CEP" value={editAthleteForm.cep} onChange={v => setEditAthleteForm({ ...editAthleteForm, cep: v })} />
                        <MemberField label="Endereço" value={editAthleteForm.address} onChange={v => setEditAthleteForm({ ...editAthleteForm, address: v })} />
                        <MemberField label="Número" value={editAthleteForm.addressNumber} onChange={v => setEditAthleteForm({ ...editAthleteForm, addressNumber: v })} />
                        <MemberField label="Complemento" value={editAthleteForm.complement} onChange={v => setEditAthleteForm({ ...editAthleteForm, complement: v })} />
                        <MemberField label="Bairro" value={editAthleteForm.neighborhood} onChange={v => setEditAthleteForm({ ...editAthleteForm, neighborhood: v })} />
                        <MemberField label="Cidade" value={editAthleteForm.city} onChange={v => setEditAthleteForm({ ...editAthleteForm, city: v })} />
                        <MemberField label="Estado" value={editAthleteForm.state} onChange={v => setEditAthleteForm({ ...editAthleteForm, state: v })} />
                      </div>
                    </div>

                    <div className="bg-slate-50/50 p-4 border border-slate-100 rounded-xl space-y-3">
                      <h5 className="font-bold text-xs text-slate-700">Validades & Anuidade</h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        
                        <MemberField label="Vencimento Anuidade" type="date" value={editAthleteForm.signatureExpiry} onChange={v => setEditAthleteForm({ ...editAthleteForm, signatureExpiry: v })} />
                        <div className="sm:col-span-2">
                          <MemberSelect
                            label="Plano de Anuidade do Atleta"
                            value={editAthleteForm.annuityPlanId}
                            onChange={v => setEditAthleteForm({ ...editAthleteForm, annuityPlanId: v })}
                            options={[
                              { value: '', label: 'Nenhum plano específico (Anuidade Avulsa / Padrão R$ 360,00)' },
                              ...annuityPlans.map(p => ({ value: p.id, label: `${p.name} — R$ ${p.price.toFixed(2)}` }))
                            ]}
                          />
                          <button
                            type="button"
                            onClick={() => setShowClubPlanManager(v => !v)}
                            className="mt-1.5 text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                          >
                            {showClubPlanManager ? 'Ocultar planos de anuidade' : '+ Criar ou editar planos de anuidade'}
                          </button>

                          {showClubPlanManager && (
                            <div className="mt-3 p-4 bg-white border border-slate-200 rounded-xl space-y-3">
                              <p className="text-[11px] text-slate-500">
                                Crie ou edite planos de anuidade para associar aos atletas da plataforma.
                              </p>
                              {planError && <div className="bg-rose-50 border border-rose-200 text-rose-800 p-2.5 rounded-lg text-[11px] font-semibold">{planError}</div>}
                              {planSuccess && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-2.5 rounded-lg text-[11px] font-semibold">{planSuccess}</div>}
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                <div className="sm:col-span-5">
                                  <input
                                    type="text"
                                    placeholder="Nome do plano (ex: Sócio Ouro)"
                                    value={planName}
                                    onChange={e => setPlanName(e.target.value)}
                                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2 rounded-lg text-xs font-semibold text-slate-800 focus:border-blue-500"
                                  />
                                </div>
                                <div className="sm:col-span-3">
                                  <input
                                    type="number"
                                    step="0.01"
                                    placeholder="Valor (R$)"
                                    value={planPrice}
                                    onChange={e => setPlanPrice(e.target.value)}
                                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2 rounded-lg text-xs font-semibold text-slate-800 focus:border-blue-500 font-mono"
                                  />
                                </div>
                                <div className="sm:col-span-4 flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={handleSaveAnnuityPlan}
                                    disabled={savingPlan}
                                    className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-[11px] py-2 rounded-lg transition cursor-pointer"
                                  >
                                    {savingPlan ? 'Salvando...' : editingPlanId ? 'Atualizar' : 'Criar plano'}
                                  </button>
                                  {editingPlanId && (
                                    <button
                                      type="button"
                                      onClick={cancelEditingPlan}
                                      className="px-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold rounded-lg transition cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                  )}
                                </div>
                              </div>

                              {annuityPlans.length > 0 && (
                                <div className="space-y-1.5 pt-1">
                                  {annuityPlans.map(plan => (
                                    <div key={plan.id} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 gap-2">
                                      <span className="text-[11px] font-semibold text-slate-700 truncate">{plan.name} — R$ {plan.price.toFixed(2)}</span>
                                      <div className="flex gap-2 shrink-0">
                                        <button type="button" onClick={() => startEditingPlan(plan)} className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer">Editar</button>
                                        <button type="button" onClick={() => handleDeletePlan(plan.id, plan.name)} className="text-[10px] font-bold text-rose-600 hover:text-rose-800 cursor-pointer">Excluir</button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <MemberField label="Número de registro do livro físico" value={editAthleteForm.bookNumber} onChange={v => setEditAthleteForm({ ...editAthleteForm, bookNumber: v })} />
                      </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-2 border-t border-slate-100 sticky bottom-0 bg-white">
                      <button
                        type="button"
                        onClick={() => setEditingAthlete(null)}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingEditAthlete}
                        className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                      >
                        {savingEditAthlete ? 'Salvando...' : 'Salvar Alterações'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'relatorio_financeiro': {
        // Calculations for Annuity Plans revenue
        const memberCountByPlan: Record<string, number> = {};
        let unassignedMembersCount = 0;

        users.forEach(u => {
          if (u.role === 'member') {
            if (u.annuityPlanId && annuityPlans.some(p => p.id === u.annuityPlanId)) {
              memberCountByPlan[u.annuityPlanId] = (memberCountByPlan[u.annuityPlanId] || 0) + 1;
            } else {
              unassignedMembersCount++;
            }
          }
        });

        const DEFAULT_ANNUITY_PRICE = 360; // Valor padrão para membros sem plano vinculado
        let totalAnnuityRevenue = unassignedMembersCount * DEFAULT_ANNUITY_PRICE;
        annuityPlans.forEach(plan => {
          const count = memberCountByPlan[plan.id] || 0;
          totalAnnuityRevenue += count * plan.price;
        });

        return (
          <div className="space-y-6 text-left">
            {/* Header & High Level Summary Cards */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Relatório Financeiro & Planos de Anuidade</h3>
                  <p className="text-xs text-slate-400">Receita de inscrições por período, origem, campeonato e clube, e gestão dos planos de anuidade.</p>
                </div>
                <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
                  <DollarSign className="w-6 h-6" />
                </div>
              </div>

            </div>

            {/* Receita de inscrições: período, origem, campeonato, clube, evolução */}
            <RevenueReport
              registrations={registrations}
              championships={championships}
              clubs={clubs}
              franchiseClubId={currentUser?.clubId}
              annuityPayments={annuityPayments}
            />

            {/* Extrato cronológico de recebimentos (inscrições + anuidades) */}
            <ReceiptsStatement
              users={users}
              registrations={registrations}
              championships={championships}
              clubs={clubs}
              franchiseClubId={currentUser?.clubId}
              annuityPayments={annuityPayments}
            />

            {/* Cadastro & Gerenciamento de Planos de Anuidade */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h4 className="font-display font-bold text-slate-900 text-sm">
                    {editingPlanId ? 'Editar Plano de Anuidade' : 'Cadastrar Novo Plano de Anuidade'}
                  </h4>
                  <p className="text-xs text-slate-400">Cadastre o nome do plano e o valor da anuidade para vínculo dos atletas do clube.</p>
                </div>
                {editingPlanId && (
                  <button
                    type="button"
                    onClick={cancelEditingPlan}
                    className="text-xs font-bold text-slate-500 hover:text-slate-700 bg-slate-100 px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    Cancelar edição
                  </button>
                )}
              </div>

              {planError && <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-xl text-xs font-semibold">{planError}</div>}
              {planSuccess && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-xl text-xs font-semibold">{planSuccess}</div>}

              <form onSubmit={handleSaveAnnuityPlan} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-6">
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Nome do Plano *</label>
                    <input
                      type="text"
                      placeholder="Ex: Anuidade Sócio Ouro / VIP"
                      value={planName}
                      onChange={e => setPlanName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs font-semibold text-slate-800 focus:border-blue-500"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Valor da Anuidade (R$) *</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Ex: 480.00"
                      value={planPrice}
                      onChange={e => setPlanPrice(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs font-semibold text-slate-800 focus:border-blue-500 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3 flex items-end">
                    <button
                      type="submit"
                      disabled={savingPlan}
                      className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs p-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-2 shadow-xs"
                    >
                      <PlusCircle className="w-4 h-4" />
                      {savingPlan ? 'Salvando...' : editingPlanId ? 'Atualizar Plano' : 'Cadastrar Plano'}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Descrição / Detalhes (Opcional)</label>
                  <input
                    type="text"
                    placeholder="Ex: Inclui habitualidade ilimitada, acesso à pista VIP e desconto em munições do clube."
                    value={planDesc}
                    onChange={e => setPlanDesc(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl text-xs font-semibold text-slate-800 focus:border-blue-500"
                  />
                </div>
              </form>

              {/* Lista de Planos Cadastrados */}
              <div className="pt-2">
                <h5 className="font-bold text-xs text-slate-800 mb-3">Planos de Anuidade Cadastrados ({annuityPlans.length})</h5>
                {annuityPlans.length === 0 ? (
                  <div className="py-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    <p className="text-xs text-slate-500">Nenhum plano de anuidade cadastrado ainda. Utilize o formulário acima para cadastrar.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {annuityPlans.map(plan => {
                      const count = memberCountByPlan[plan.id] || 0;
                      return (
                        <div key={plan.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 flex flex-col justify-between gap-2 hover:border-slate-300 transition">
                          <div>
                            <div className="flex justify-between items-start gap-2">
                              <h6 className="font-bold text-slate-900 text-xs">{plan.name}</h6>
                              <span className="font-mono font-bold text-xs text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                R$ {plan.price.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                              </span>
                            </div>
                            {plan.description && <p className="text-[11px] text-slate-500 mt-1">{plan.description}</p>}
                          </div>

                          <div className="flex justify-between items-center pt-2 border-t border-slate-100 text-[10px] text-slate-500">
                            <span><strong>{count}</strong> {count === 1 ? 'membro filiado' : 'membros filiados'}</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditingPlan(plan)}
                                className="p-1 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded transition cursor-pointer"
                                title="Editar Plano"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePlan(plan.id, plan.name)}
                                className="p-1 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded transition cursor-pointer"
                                title="Excluir Plano"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Resumo de Arrecadação por Anuidade */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <h4 className="font-display font-bold text-slate-900 text-sm">Previsão de Anuidades por Plano (projeção)</h4>
                  <p className="text-xs text-slate-400">Base de atletas × valor do plano — é uma projeção do potencial anual, não o valor efetivamente recebido. A situação real (regular, a vencer, vencida) está em Financeiro da Franquia.</p>
                </div>
                <Users className="w-4 h-4 text-emerald-600" />
              </div>

              <div className="overflow-x-auto text-xs text-slate-700">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 font-mono text-[10px] text-slate-400 uppercase">
                      <th className="py-2.5 px-3">Plano de Anuidade</th>
                      <th className="py-2.5 px-3 text-right">Valor Unitário</th>
                      <th className="py-2.5 px-3 text-center">Membros Filiados</th>
                      <th className="py-2.5 px-3 text-right">Subtotal Arrecadado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {annuityPlans.map(plan => {
                      const count = memberCountByPlan[plan.id] || 0;
                      const subtotal = count * plan.price;
                      return (
                        <tr key={plan.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-3 font-sans font-bold text-slate-800">{plan.name}</td>
                          <td className="py-3 px-3 text-right">R$ {plan.price.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                          <td className="py-3 px-3 text-center font-bold text-blue-600">{count}</td>
                          <td className="py-3 px-3 text-right font-bold text-slate-900">
                            R$ {subtotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      );
                    })}

                    <tr className="hover:bg-slate-50/80">
                      <td className="py-3 px-3 font-sans font-medium text-slate-600">Sem plano específico (Anuidade Avulsa / Padrão)</td>
                      <td className="py-3 px-3 text-right">R$ {DEFAULT_ANNUITY_PRICE.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                      <td className="py-3 px-3 text-center font-bold text-slate-600">{unassignedMembersCount}</td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900">
                        R$ {(unassignedMembersCount * DEFAULT_ANNUITY_PRICE).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-300 font-mono font-bold bg-slate-50">
                      <td className="py-3 px-3 font-sans text-slate-900">Total Consolidado de Anuidades</td>
                      <td className="py-3 px-3 text-right text-slate-500">-</td>
                      <td className="py-3 px-3 text-center text-slate-900">{users.filter(u => u.role === 'member').length} membros</td>
                      <td className="py-3 px-3 text-right text-emerald-700 text-sm">
                        R$ {totalAnnuityRevenue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

          </div>
        );
      }

      case 'financeiro_franquia': {
        return (
          <FranchiseFinancialReport
            currentUser={currentUser!}
            clubs={clubs}
            championships={championships}
            stages={stages}
            entries={franchiseInvoiceEntries}
            history={franchiseInvoiceHistory}
            onRefresh={loadFranchiseFinanceData}
            billingSuccessMsg={billingSuccessMsg}
          />
        );
      }

      case 'anuidades': {
        const summaryFor = (kind: string, status: string) =>
          annuitySummary.find(s => s.kind === kind && s.status === status) || { count: 0, total: 0 };
        const athletePend = summaryFor('athlete', 'pendente');
        const athleteVenc = summaryFor('athlete', 'vencida');
        const clubPend = summaryFor('club', 'pendente');
        const clubVenc = summaryFor('club', 'vencida');
        const annuityTotalPages = Math.max(Math.ceil(annuityChargesTotal / ANNUITY_CHARGES_PAGE_SIZE), 1);
        const statusBadge = (status: string) => {
          if (status === 'paga') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
          if (status === 'vencida') return 'bg-red-50 text-red-700 border-red-200';
          return 'bg-amber-50 text-amber-700 border-amber-200';
        };
        const statusLabel = (status: string) => status === 'paga' ? 'Paga' : status === 'vencida' ? 'Vencida' : 'Pendente';
        const fmtDate = (d?: string) => {
          if (!d) return '—';
          const parts = d.slice(0, 10).split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
        };
        const fmtMoney = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;

        return (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs text-left">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Anuidades</h3>
                  <p className="text-xs text-slate-400">Controle de vencimento, valor e baixa de pagamento — atletas e clubes filiados.</p>
                </div>
                <DollarSign className="w-5 h-5 text-blue-600" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-amber-50/50 border border-amber-100 rounded-xl p-3">
                  <p className="text-[10px] font-bold text-amber-700 uppercase">Atletas pendentes</p>
                  <p className="text-lg font-display font-bold text-amber-800">{athletePend.count}</p>
                  <p className="text-[11px] text-amber-600">{fmtMoney(athletePend.total)}</p>
                </div>
                <div className="bg-red-50/50 border border-red-100 rounded-xl p-3">
                  <p className="text-[10px] font-bold text-red-700 uppercase">Atletas vencidas</p>
                  <p className="text-lg font-display font-bold text-red-800">{athleteVenc.count}</p>
                  <p className="text-[11px] text-red-600">{fmtMoney(athleteVenc.total)}</p>
                </div>
                <div className="bg-amber-50/50 border border-amber-100 rounded-xl p-3">
                  <p className="text-[10px] font-bold text-amber-700 uppercase">Clubes pendentes</p>
                  <p className="text-lg font-display font-bold text-amber-800">{clubPend.count}</p>
                  <p className="text-[11px] text-amber-600">{fmtMoney(clubPend.total)}</p>
                </div>
                <div className="bg-red-50/50 border border-red-100 rounded-xl p-3">
                  <p className="text-[10px] font-bold text-red-700 uppercase">Clubes vencidas</p>
                  <p className="text-lg font-display font-bold text-red-800">{clubVenc.count}</p>
                  <p className="text-[11px] text-red-600">{fmtMoney(clubVenc.total)}</p>
                </div>
              </div>

              {annuityActionMsg && (
                <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                  <CheckCircle className="w-5 h-5 text-emerald-600" />
                  {annuityActionMsg}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={annuityChargesKind}
                  onChange={e => setAnnuityChargesKind(e.target.value as any)}
                  className="bg-slate-50 border border-slate-200 outline-none px-3 py-2 rounded-xl text-xs text-slate-700"
                >
                  <option value="all">Todos</option>
                  <option value="athlete">Atletas</option>
                  <option value="club">Clubes</option>
                </select>
                <select
                  value={annuityChargesStatus}
                  onChange={e => setAnnuityChargesStatus(e.target.value as any)}
                  className="bg-slate-50 border border-slate-200 outline-none px-3 py-2 rounded-xl text-xs text-slate-700"
                >
                  <option value="all">Todas as situações</option>
                  <option value="pendente">Pendente</option>
                  <option value="vencida">Vencida</option>
                  <option value="paga">Paga</option>
                </select>
                <input
                  type="text"
                  value={annuityChargesQuery}
                  onChange={e => setAnnuityChargesQuery(e.target.value)}
                  placeholder="Buscar por nome, CPF ou clube..."
                  className="bg-slate-50 border border-slate-200 outline-none px-3 py-2 rounded-xl focus:border-blue-500 text-xs text-slate-700 flex-1 min-w-[180px]"
                />
                <button
                  type="button"
                  onClick={() => openCreateCharge('athlete')}
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Cobrança de atleta
                </button>
                <button
                  type="button"
                  onClick={() => openCreateCharge('club')}
                  className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Cobrança de clube
                </button>
                <button
                  type="button"
                  onClick={handleBulkGenerateAnnuity}
                  disabled={bulkGeneratingAnnuity}
                  title="Gera o ciclo pendente para atletas/clubes que ainda não têm nenhum registrado"
                  className="flex items-center gap-1.5 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-700 border border-slate-200 text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {bulkGeneratingAnnuity ? 'Gerando...' : 'Gerar pendências em lote'}
                </button>
              </div>

              {loadingAnnuityCharges ? (
                <p className="text-xs text-slate-400">Carregando...</p>
              ) : annuityCharges.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma anuidade encontrada.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {annuityCharges.map(c => (
                    <div key={c.id} className="border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row justify-between sm:items-center gap-2 bg-slate-50/50 hover:border-slate-300 transition">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-slate-900 text-xs">{c.subjectName}</h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                            {c.kind === 'athlete' ? 'Atleta' : 'Clube'}
                          </span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusBadge(c.status)}`}>
                            {statusLabel(c.status)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {c.kind === 'athlete' && c.clubName ? `Clube: ${c.clubName} • ` : ''}
                          Valor: {fmtMoney(c.amount)} • Vencimento: {fmtDate(c.dueDate)}
                          {c.paidAt ? ` • Pago em ${fmtDate(c.paidAt)} (${c.paymentMethod || '—'})` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {c.status !== 'paga' && (
                          <button
                            onClick={() => startBaixa(c)}
                            className="flex items-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Registrar baixa
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {annuityTotalPages > 1 && (
                <div className="flex items-center justify-center gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setAnnuityChargesPage(p => Math.max(p - 1, 1))}
                    disabled={annuityChargesPage <= 1 || loadingAnnuityCharges}
                    className="flex items-center gap-1 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <span className="text-[11px] text-slate-500 font-semibold">Página {annuityChargesPage} de {annuityTotalPages}</span>
                  <button
                    type="button"
                    onClick={() => setAnnuityChargesPage(p => Math.min(p + 1, annuityTotalPages))}
                    disabled={annuityChargesPage >= annuityTotalPages || loadingAnnuityCharges}
                    className="flex items-center gap-1 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 border border-slate-200 font-bold text-[11px] px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Modal: Registrar baixa */}
            {baixaTarget && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
                    <div>
                      <h4 className="font-display font-bold text-slate-900 text-base">Registrar baixa</h4>
                      <p className="text-xs text-slate-400">{baixaTarget.subjectName} • Vencimento {fmtDate(baixaTarget.dueDate)}</p>
                    </div>
                    <button onClick={() => setBaixaTarget(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <form onSubmit={handleConfirmBaixa} className="p-6 space-y-4">
                    {baixaError && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{baixaError}</div>}
                    <MemberField label="Valor pago (R$)" type="number" value={baixaForm.amount} onChange={v => setBaixaForm({ ...baixaForm, amount: v })} />
                    <MemberField label="Data do pagamento" type="date" value={baixaForm.paidAt} onChange={v => setBaixaForm({ ...baixaForm, paidAt: v })} />
                    <MemberSelect
                      label="Forma de pagamento"
                      value={baixaForm.paymentMethod}
                      onChange={v => setBaixaForm({ ...baixaForm, paymentMethod: v })}
                      options={[
                        { value: 'pix', label: 'PIX' },
                        { value: 'dinheiro', label: 'Dinheiro' },
                        { value: 'boleto', label: 'Boleto' },
                        { value: 'transferencia', label: 'Transferência' },
                        { value: 'outro', label: 'Outro' },
                      ]}
                    />
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase block">Observação (opcional)</label>
                      <textarea
                        value={baixaForm.paymentNote}
                        onChange={e => setBaixaForm({ ...baixaForm, paymentNote: e.target.value })}
                        rows={2}
                        className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                      />
                    </div>
                    <p className="text-[11px] text-slate-400">Ao confirmar, o próximo ciclo já nasce pendente com vencimento = esta data + recorrência ({baixaTarget.recurrenceMonths} meses).</p>
                    <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                      <button type="button" onClick={() => setBaixaTarget(null)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer">Cancelar</button>
                      <button type="submit" disabled={savingBaixa} className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition shadow-lg shadow-emerald-100 cursor-pointer">
                        {savingBaixa ? 'Salvando...' : 'Confirmar baixa'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Modal: Registrar cobrança manual */}
            {creatingChargeOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
                    <h4 className="font-display font-bold text-slate-900 text-base">
                      Registrar cobrança de {createChargeForm.kind === 'athlete' ? 'atleta' : 'clube'}
                    </h4>
                    <button onClick={() => setCreatingChargeOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <form onSubmit={handleCreateCharge} className="p-6 space-y-4">
                    {createChargeError && <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{createChargeError}</div>}

                    {createChargeForm.kind === 'athlete' ? (
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Atleta</label>
                        {createChargeAthlete ? (
                          <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
                            <div>
                              <p className="text-xs font-bold text-blue-800">{createChargeAthlete.fullName}</p>
                              <p className="text-[10px] font-mono text-blue-600">{createChargeAthlete.cpf}</p>
                            </div>
                            <button type="button" onClick={() => setCreateChargeAthlete(null)} className="text-blue-500 hover:text-blue-700 transition cursor-pointer"><X className="w-4 h-4" /></button>
                          </div>
                        ) : (
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="Digite CPF ou nome (mín. 3 chars)..."
                              value={createChargeAthleteQuery}
                              onChange={async (e) => {
                                const val = e.target.value;
                                setCreateChargeAthleteQuery(val);
                                if (val.length < 3) { setCreateChargeAthleteResults([]); return; }
                                try {
                                  const r = await fetch(`/api/members/search?q=${encodeURIComponent(val)}`, { headers: { 'x-user-id': currentUser?.id || '' } });
                                  const d = await r.json();
                                  setCreateChargeAthleteResults(d.members || []);
                                } catch { setCreateChargeAthleteResults([]); }
                              }}
                              className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 pr-8"
                            />
                            <Search className="absolute right-3 top-3 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                            {createChargeAthleteResults.length > 0 && (
                              <div className="absolute z-20 top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                                {createChargeAthleteResults.map(m => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => { setCreateChargeAthlete(m); setCreateChargeAthleteResults([]); setCreateChargeAthleteQuery(''); }}
                                    className="w-full text-left px-4 py-2.5 hover:bg-blue-50 transition border-b border-slate-100 last:border-0 cursor-pointer"
                                  >
                                    <p className="text-xs font-semibold text-slate-800">{m.fullName}</p>
                                    <p className="text-[10px] font-mono text-slate-500">{m.cpf}</p>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Clube</label>
                        <select
                          value={createChargeForm.clubId}
                          onChange={e => setCreateChargeForm({ ...createChargeForm, clubId: e.target.value })}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                        >
                          <option value="">Selecione o clube...</option>
                          {clubs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    <MemberField label="Valor (R$)" type="number" value={createChargeForm.amount} onChange={v => setCreateChargeForm({ ...createChargeForm, amount: v })} />
                    <MemberField label="Vencimento" type="date" value={createChargeForm.dueDate} onChange={v => setCreateChargeForm({ ...createChargeForm, dueDate: v })} />
                    <MemberField label="Recorrência (meses)" type="number" value={createChargeForm.recurrenceMonths} onChange={v => setCreateChargeForm({ ...createChargeForm, recurrenceMonths: v })} />

                    <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                      <button type="button" onClick={() => setCreatingChargeOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer">Cancelar</button>
                      <button type="submit" disabled={savingCreateCharge} className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer">
                        {savingCreateCharge ? 'Salvando...' : 'Registrar cobrança'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'checkins':
        return <CheckinsManager currentUser={currentUser} clubs={clubs || []} users={users || []} weapons={weapons || []} modalities={modalities || []} onWeaponClaimed={onWeaponClaimed} />;

      case 'novo_campeonato':
        return (
          <div className="space-y-6">
            {(editingChampId || showCreateForm) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs text-slate-800">
                {editingChampId ? (
                  <>
                    <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
                      <button
                        type="button"
                        onClick={() => setEditingChampId(null)}
                        className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-850 transition cursor-pointer"
                        title="Voltar para a lista"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <h3 className="font-display font-bold text-slate-900 text-lg flex items-center gap-2">
                        <Settings className="w-5 h-5 text-amber-500 animate-spin-slow" />
                        Editar Campeonato: <span className="text-blue-600">{editChampTitle}</span>
                      </h3>
                    </div>

                  {editSuccess && (
                    <div className="bg-emerald-50 text-emerald-805 p-3 rounded-xl flex items-center gap-2 mb-4 text-xs font-semibold">
                      <CheckCircle className="w-5 h-5 text-emerald-600" />
                      Campeonato atualizado com sucesso no banco de dados!
                    </div>
                  )}

                  <form onSubmit={handleUpdateChamp} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Nome do Circuito / Competição</label>
                        <input
                          type="text"
                          required
                          value={editChampTitle}
                          onChange={(e) => setEditChampTitle(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 font-semibold"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade Estágios (Stages)</label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={10}
                          value={editChampStages}
                          onChange={(e) => setEditChampStages(Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Status do Campeonato</label>
                        <select
                          value={editChampStatus}
                          onChange={(e) => setEditChampStatus(e.target.value as 'open' | 'completed' | 'draft')}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 font-semibold cursor-pointer"
                        >
                          <option value="open">🟢 Aberto (Em andamento / Inscrições ativas)</option>
                          <option value="completed">⚪ Finalizado (Concluído / Histórico)</option>
                          <option value="draft">🟡 Rascunho (Não publicado)</option>
                        </select>
                      </div>

                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Conjunto de Modalidades e Regras</label>
                        <p className="text-[10px] text-slate-400 mb-1">Selecione as modalidades já cadastradas. Séries/tiros/tempo/avaliação vêm da própria modalidade e só podem ser alterados na tela "Modalidades".</p>
                        <ModalitySelectorTable
                          modalities={modalities}
                          selectedIds={editSelectedMods}
                          pinKey={editingChampId || ''}
                          onToggle={(id) => {
                            setEditSelectedMods(
                              editSelectedMods.includes(id)
                                ? editSelectedMods.filter(x => x !== id)
                                : [...editSelectedMods, id]
                            );
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Regulamento (PDF)</label>
                        <input
                          type="file"
                          accept="application/pdf"
                          onChange={(e) => setEditChampRegulamentoFile(e.target.files?.[0] || null)}
                          className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                        />
                        {editChampRegulamentoFile ? (
                          <p className="text-[10px] text-emerald-600">Novo arquivo selecionado: {editChampRegulamentoFile.name}</p>
                        ) : editingChamp?.regulamentoUploaded ? (
                          <p className="text-[10px] text-emerald-600">Já enviado.</p>
                        ) : null}
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Súmula (PDF)</label>
                        <input
                          type="file"
                          accept="application/pdf"
                          onChange={(e) => setEditChampSumulaFile(e.target.files?.[0] || null)}
                          className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                        />
                        {editChampSumulaFile ? (
                          <p className="text-[10px] text-emerald-600">Novo arquivo selecionado: {editChampSumulaFile.name}</p>
                        ) : editingChamp?.sumulaUploaded ? (
                          <p className="text-[10px] text-emerald-600">Já enviado.</p>
                        ) : null}
                      </div>
                      <ChampField label="Valor de X" type="number" value={editChampExtra.valorX} onChange={v => setEditChampExtra({ ...editChampExtra, valorX: v })} />

                      <ChampExtraFields values={editChampExtra} onChange={patch => setEditChampExtra({ ...editChampExtra, ...patch })} />

                      <div className="space-y-2 sm:col-span-2 pt-4 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Imagem de Capa (Banner)</label>
                        <div className="flex flex-wrap gap-2 mb-2">
                          <button
                            type="button"
                            onClick={() => setEditChampImageSourceMode('gallery')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${editChampImageSourceMode === 'gallery' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                          >
                            Fotos Próprias ({myUserPhotos.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditChampImageSourceMode('upload')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${editChampImageSourceMode === 'upload' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                          >
                            Upload de Imagem
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditChampImageSourceMode('url')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${editChampImageSourceMode === 'url' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                          >
                            URL Externa
                          </button>
                        </div>

                        {editChampImageSourceMode === 'gallery' && (
                          myUserPhotos.length === 0 ? (
                            <div className="p-3 mb-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-500">
                              Você ainda não possui fotos próprias enviadas. Escolha a opção <strong>"Upload de Imagem"</strong> ao lado para carregar do seu dispositivo.
                            </div>
                          ) : (
                            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mb-3 max-h-[160px] overflow-y-auto p-1 border border-slate-200 rounded-xl bg-slate-50">
                              {myUserPhotos.map((url, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => setEditChampBanner(url)}
                                  className={`relative rounded-lg overflow-hidden border-2 h-14 bg-slate-100 transition cursor-pointer ${editChampBanner === url ? 'border-blue-600 scale-95 shadow-xs ring-2 ring-blue-500/30' : 'border-transparent hover:border-slate-300'}`}
                                >
                                  <img src={url} alt={`Minha foto ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute bottom-0 inset-x-0 bg-slate-900/60 text-white text-[7px] truncate px-1 py-0.5 text-center font-semibold font-mono">
                                    Foto #{idx + 1}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )
                        )}

                        {editChampImageSourceMode === 'upload' && (
                          <div className="mb-3">
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    setEditChampBanner(reader.result as string);
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                              className="w-full bg-slate-50 border border-slate-200 p-2 rounded-xl text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                            />
                          </div>
                        )}

                        {editChampImageSourceMode === 'url' && (
                          <input
                            type="text"
                            value={editChampBanner}
                            onChange={(e) => setEditChampBanner(e.target.value)}
                            placeholder="Ex: https://images.unsplash.com/photo-..."
                            className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                          />
                        )}

                        {editChampBanner && (
                          <div className="mt-2 relative rounded-xl overflow-hidden border border-slate-200 h-28 bg-slate-50">
                            <img
                              src={editChampBanner}
                              alt="Pré-visualização do Banner"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80';
                              }}
                            />
                            <div className="absolute top-2 left-2 bg-slate-905/70 text-white text-[8px] px-1.5 py-0.5 rounded font-bold uppercase font-sans">
                              Imagem do Campeonato
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {editChampError && (
                      <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{editChampError}</div>
                    )}

                    <div className="pt-4 border-t border-slate-100 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingChampId(null)}
                        className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-5 py-3 rounded-xl font-bold transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="bg-amber-500 hover:bg-amber-600 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg cursor-pointer"
                      >
                        Salvar Alterações
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
                    <button
                      type="button"
                      onClick={() => setShowCreateForm(false)}
                      className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-850 transition cursor-pointer"
                      title="Voltar para a lista"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <h3 className="font-display font-bold text-slate-900 text-lg flex items-center gap-2">
                      <PlusCircle className="w-5 h-5 text-blue-600" />
                      Configurar Novo Campeonato
                    </h3>
                  </div>

                  {createSuccess && (
                    <div className="bg-emerald-50 text-emerald-805 p-3 rounded-xl flex items-center gap-2 mb-4 text-xs font-semibold">
                      <CheckCircle className="w-5 h-5 text-emerald-600" />
                      Campeonato anunciado com sucesso no clube G&G Competições!
                    </div>
                  )}

                  {editSuccess && (
                    <div className="bg-emerald-50 text-emerald-805 p-3 rounded-xl flex items-center gap-2 mb-4 text-xs font-semibold">
                      <CheckCircle className="w-5 h-5 text-emerald-600" />
                      Campeonato atualizado com sucesso!
                    </div>
                  )}

                  <form onSubmit={handleCreateChamp} className="space-y-4 text-slate-850">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Nome do Circuito / Competição</label>
                        <input
                          type="text"
                          required
                          placeholder="Ex: II Torneio G&G de Precisão e Canos Longos"
                          value={champTitle}
                          onChange={(e) => setChampTitle(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade Estágios (Stages)</label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={10}
                          value={champStages}
                          onChange={(e) => setChampStages(Number(e.target.value))}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Status do Campeonato</label>
                        <select
                          value={champStatus}
                          onChange={(e) => setChampStatus(e.target.value as 'open' | 'completed' | 'draft')}
                          className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 font-semibold cursor-pointer"
                        >
                          <option value="open">🟢 Aberto (Em andamento / Inscrições ativas)</option>
                          <option value="completed">⚪ Finalizado (Concluído / Histórico)</option>
                          <option value="draft">🟡 Rascunho (Não publicado)</option>
                        </select>
                      </div>

                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Conjunto de Modalidades e Regras</label>
                        <p className="text-[10px] text-slate-400 mb-1">Selecione as modalidades já cadastradas. Séries/tiros/tempo/avaliação vêm da própria modalidade e só podem ser alterados na tela "Modalidades".</p>
                        <ModalitySelectorTable
                          modalities={modalities}
                          selectedIds={selectedMods}
                          pinKey="novo-campeonato"
                          onToggle={(id) => {
                            setSelectedMods(
                              selectedMods.includes(id)
                                ? selectedMods.filter(x => x !== id)
                                : [...selectedMods, id]
                            );
                          }}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Regulamento (PDF)</label>
                        <input
                          type="file"
                          accept="application/pdf"
                          onChange={(e) => setChampRegulamentoFile(e.target.files?.[0] || null)}
                          className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                        />
                        {champRegulamentoFile && <p className="text-[10px] text-emerald-600">Selecionado: {champRegulamentoFile.name}</p>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Súmula (PDF)</label>
                        <input
                          type="file"
                          accept="application/pdf"
                          onChange={(e) => setChampSumulaFile(e.target.files?.[0] || null)}
                          className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                        />
                        {champSumulaFile && <p className="text-[10px] text-emerald-600">Selecionado: {champSumulaFile.name}</p>}
                      </div>
                      <ChampField label="Valor de X" type="number" value={champExtra.valorX} onChange={v => setChampExtra({ ...champExtra, valorX: v })} />

                      <ChampExtraFields values={champExtra} onChange={patch => setChampExtra({ ...champExtra, ...patch })} />

                      <div className="space-y-2 sm:col-span-2 pt-4 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Imagem de Capa (Banner)</label>
                        <div className="flex flex-wrap gap-2 mb-2">
                          <button
                            type="button"
                            onClick={() => setChampImageSourceMode('gallery')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${champImageSourceMode === 'gallery' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                          >
                            Fotos Próprias ({myUserPhotos.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setChampImageSourceMode('upload')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${champImageSourceMode === 'upload' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                          >
                            Upload de Imagem
                          </button>
                          <button
                            type="button"
                            onClick={() => setChampImageSourceMode('url')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${champImageSourceMode === 'url' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                          >
                            URL Externa
                          </button>
                        </div>

                        {champImageSourceMode === 'gallery' && (
                          myUserPhotos.length === 0 ? (
                            <div className="p-3 mb-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-500">
                              Você ainda não possui fotos próprias enviadas. Escolha a opção <strong>"Upload de Imagem"</strong> ao lado para carregar do seu dispositivo.
                            </div>
                          ) : (
                            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mb-3 max-h-[160px] overflow-y-auto p-1 border border-slate-200 rounded-xl bg-slate-50">
                              {myUserPhotos.map((url, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => setChampBanner(url)}
                                  className={`relative rounded-lg overflow-hidden border-2 h-14 bg-slate-100 transition cursor-pointer ${champBanner === url ? 'border-blue-600 scale-95 shadow-xs ring-2 ring-blue-500/30' : 'border-transparent hover:border-slate-300'}`}
                                >
                                  <img src={url} alt={`Minha foto ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute bottom-0 inset-x-0 bg-slate-900/60 text-white text-[7px] truncate px-1 py-0.5 text-center font-semibold font-mono">
                                    Foto #{idx + 1}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )
                        )}

                        {champImageSourceMode === 'upload' && (
                          <div className="mb-3">
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    setChampBanner(reader.result as string);
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                              className="w-full bg-slate-50 border border-slate-200 p-2 rounded-xl text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                            />
                          </div>
                        )}

                        {champImageSourceMode === 'url' && (
                          <input
                            type="text"
                            value={champBanner}
                            onChange={(e) => setChampBanner(e.target.value)}
                            placeholder="Ex: https://images.unsplash.com/photo-..."
                            className="w-full bg-slate-50 border border-slate-200 outline-none p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                          />
                        )}

                        {champBanner && (
                          <div className="mt-2 relative rounded-xl overflow-hidden border border-slate-200 h-28 bg-slate-50">
                            <img
                              src={champBanner}
                              alt="Pré-visualização do Banner"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80';
                              }}
                            />
                            <div className="absolute top-2 left-2 bg-slate-905/70 text-white text-[8px] px-1.5 py-0.5 rounded font-bold uppercase font-sans">
                              Imagem do Campeonato
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {champError && (
                      <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{champError}</div>
                    )}

                    <div className="pt-4 border-t border-slate-100 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCreateForm(false)}
                        className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-5 py-3 rounded-xl font-bold transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg cursor-pointer"
                      >
                        Publicar Campeonato
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
            )}

            {/* List of Championships to select for Edit */}
            {!editingChampId && !showCreateForm && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs text-slate-800">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100 mb-4">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Campeonatos Cadastrados para Edição</h3>
                  <p className="text-xs text-slate-400">Gerencie e altere dados das competições abaixo.</p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-3.5 py-2 rounded-xl font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4" />
                    Novo Campeonato
                  </button>
                  <Trophy className="w-5 h-5 text-blue-600" />
                </div>
              </div>

              <div className="relative mb-4">
                <input
                  type="text"
                  placeholder="Pesquisar campeonato por nome..."
                  value={champListSearchQuery}
                  onChange={e => setChampListSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 pl-9 pr-8 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                {champListSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setChampListSearchQuery('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[300px] border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 shadow-2xs">
                    <tr className="text-slate-500 font-mono text-[10px] uppercase">
                      <th className="py-2.5 px-3 whitespace-nowrap bg-slate-50">Campeonato</th>
                      <th className="py-2.5 px-3 whitespace-nowrap bg-slate-50">Período</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Etapas</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Inscritos</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Arrecadação</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap bg-slate-50">Ranking</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap sticky right-0 bg-slate-50 z-20 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {championships
                      .filter(champ => normalizeSearchText(champ.title).includes(normalizeSearchText(champListSearchQuery.trim())))
                      .map((champ) => {
                      const champRegs = registrations.filter(r => r.championshipId === champ.id);
                      const totalArrecadacao = champRegs.reduce((acc, r) => {
                        if (r.valorPago && r.valorPago > 0 && r.valorPago !== 120) return acc + r.valorPago;
                        if (r.registrationType === 'reinscrição') {
                          return acc + (champ.valorReinscricao ?? champ.registrationFee ?? 0);
                        }
                        if (r.registeredByUserId && r.registeredByUserId !== r.userId) {
                          return acc + (champ.valorInscricaoClube ?? champ.registrationFee ?? 0);
                        }
                        return acc + (champ.valorInscricaoIndividual ?? champ.registrationFee ?? 0);
                      }, 0);

                      return (
                        <tr key={champ.id} className="hover:bg-slate-50/50">
                          <td className="py-3 px-2">
                            <span className="font-bold text-slate-800 block">{champ.title}</span>
                            <span className={`inline-block mt-0.5 text-[8.5px] font-bold px-1.5 py-0.5 rounded uppercase ${
                              champ.status === 'open' 
                                ? 'bg-emerald-100 text-emerald-700' 
                                : champ.status === 'completed' 
                                  ? 'bg-slate-200 text-slate-700' 
                                  : 'bg-amber-100 text-amber-700'
                            }`}>
                              {champ.status === 'open' ? 'Aberto' : champ.status === 'completed' ? 'Finalizado' : 'Rascunho'}
                            </span>
                          </td>
                          <td className="py-3 px-2 font-mono text-slate-600">
                            {new Date(champ.startDate).toLocaleDateString()} - {new Date(champ.endDate).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-2 text-center font-bold font-mono">{champ.stagesCount}</td>
                          <td className="py-3 px-2 text-center font-bold font-mono">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChampForInscritosModal(champ);
                                setInscritosSearchQuery('');
                              }}
                              className="text-blue-600 hover:text-blue-800 hover:underline cursor-pointer font-bold outline-none"
                              title="Ver listagem de inscritos"
                            >
                              {champRegs.length}
                            </button>
                          </td>
                          <td className="py-3 px-2 text-center font-bold font-mono text-emerald-600">
                            R$ {totalArrecadacao.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-3 px-2 text-center">
                            <label className="inline-flex items-center justify-center cursor-pointer" title="Exibir no card de ranking em destaque do feed">
                              <input
                                type="checkbox"
                                checked={!!champ.rankingEnabled}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    openRankingPopup('championship', champ.id, champ.title, champ.rankingPositions);
                                  } else {
                                    handleDisableRanking('championship', champ.id);
                                  }
                                }}
                                className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                              />
                            </label>
                          </td>
                          <td className="py-2.5 px-3 text-center sticky right-0 bg-white/95 backdrop-blur-xs z-10 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">
                          <div className="flex justify-center items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEditingChamp(champ)}
                              className="bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-[10px] px-3 py-1.5 rounded-xl transition inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Settings className="w-3.5 h-3.5" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                  if (confirm(`Deseja realmente excluir o campeonato "${champ.title}"?\nEsta ação é irreversível e excluirá as etapas vazias vinculadas.`)) {
                                    try {
                                      await onRemoveChampionship(champ.id);
                                      alert('Campeonato excluído com sucesso!');
                                    } catch (err: any) {
                                      alert(err.message || 'Erro ao excluir campeonato.');
                                    }
                                  }
                                }}
                                className="text-red-500 hover:text-red-700 transition p-1.5 hover:bg-red-50 rounded-lg cursor-pointer inline-flex items-center justify-center"
                                title="Excluir Campeonato"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  </table>
                </div>
              </div>
              )}


            </div>
        );

      case 'etapas':
        return (
          <div className="space-y-6">
            {(editingStageId || showCreateStageForm) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-slate-800">
                <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={cancelEditingStage}
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-850 transition cursor-pointer"
                    title="Voltar para a lista"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <h3 className="font-display font-bold text-slate-900 text-base flex items-center gap-2">
                    {editingStageId ? (
                      <>
                        <Settings className="w-5 h-5 text-amber-500 animate-spin-slow" />
                        Editar Etapa: <span className="text-blue-600">{(stages.find(s => s.id === editingStageId)?.title || '')}</span>
                      </>
                    ) : (
                      <>
                        <PlusCircle className="w-5 h-5 text-blue-600" />
                        Nova Etapa
                      </>
                    )}
                  </h3>
                </div>

                {stageError && (
                  <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{stageError}</div>
                )}

                <form onSubmit={handleSubmitStage} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Campeonato</label>
                    <select
                      value={stageForm.championshipId}
                      onChange={(e) => setStageForm({ ...stageForm, championshipId: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                    >
                      <option value="">Selecione...</option>
                      {championships.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Título</label>
                    <input
                      type="text"
                      placeholder="Ex: Etapa 1"
                      value={stageForm.title}
                      onChange={(e) => setStageForm({ ...stageForm, title: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Descrição</label>
                    <textarea
                      rows={3}
                      value={stageForm.description}
                      onChange={(e) => setStageForm({ ...stageForm, description: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs text-slate-700"
                    />
                  </div>

                  <ChampField label="Data Início" type="date" value={stageForm.date} onChange={v => setStageForm({ ...stageForm, date: v })} />
                  <ChampField label="Data Encerramento" type="date" value={stageForm.endDate} onChange={v => setStageForm({ ...stageForm, endDate: v })} />

                  <ChampSelect label="Sexo" value={stageForm.sexo} onChange={v => setStageForm({ ...stageForm, sexo: v })} options={[
                    { value: 'masculino', label: 'Masculino' }, { value: 'feminino', label: 'Feminino' }, { value: 'misto', label: 'Misto' }
                  ]} />
                  <ChampSelect label="Homologar Resultado" value={stageForm.homologarResultado} onChange={v => setStageForm({ ...stageForm, homologarResultado: v })} options={[
                    { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }
                  ]} />
                  <ChampSelect label="Aberto para Resultados" value={stageForm.abertoParaResultados} onChange={v => setStageForm({ ...stageForm, abertoParaResultados: v })} options={[
                    { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }
                  ]} />
                  <ChampSelect label="Gerar Certificados" value={stageForm.gerarCertificados} onChange={v => setStageForm({ ...stageForm, gerarCertificados: v })} options={[
                    { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }
                  ]} />
                  <ChampField label="Fator de Multiplicação de Resultado" type="number" value={stageForm.fatorMultiplicacaoResultados} onChange={v => setStageForm({ ...stageForm, fatorMultiplicacaoResultados: v })} />
                  <ChampSelect label="Exibir Inscritos e Premiação Página Inicial" value={stageForm.exibirInscritosPaginaInicial} onChange={v => setStageForm({ ...stageForm, exibirInscritosPaginaInicial: v })} options={[
                    { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }
                  ]} />
                  <ChampSelect label="Incluir na Soma da Página Inicial" value={stageForm.incluirNaSomaPaginaInicial} onChange={v => setStageForm({ ...stageForm, incluirNaSomaPaginaInicial: v })} options={[
                    { value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }
                  ]} />

                  <div className="sm:col-span-2 pt-3 border-t border-slate-100 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelEditingStage}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-5 py-3 rounded-xl font-bold transition cursor-pointer"
                    >
                      Voltar para a Lista
                    </button>
                    <button
                      type="submit"
                      disabled={savingStage || !stageForm.championshipId || !stageForm.title || !stageForm.date}
                      className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg cursor-pointer"
                    >
                      {savingStage ? 'Salvando...' : editingStageId ? 'Salvar Alterações' : 'Salvar'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {!editingStageId && !showCreateStageForm && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-slate-800">
                <div className="flex justify-between items-center pb-3 border-b border-slate-100 mb-4">
                  <div>
                    <h3 className="font-display font-bold text-slate-900 text-base">Etapas Cadastradas ({stages.length})</h3>
                    <p className="text-xs text-slate-400">Gerencie e altere dados das etapas abaixo.</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowCreateStageForm(true)}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-3.5 py-2 rounded-xl font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <PlusCircle className="w-4 h-4" />
                      Nova Etapa
                    </button>
                  </div>
                </div>

                {stageError && (
                  <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold mb-4">{stageError}</div>
                )}

                <div className="relative mb-4">
                  <input
                    type="text"
                    placeholder="Pesquisar por campeonato ou título da etapa..."
                    value={stageListSearchQuery}
                    onChange={e => setStageListSearchQuery(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 pl-9 pr-8 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                  {stageListSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setStageListSearchQuery('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {(() => {
                  const q = normalizeSearchText(stageListSearchQuery.trim());
                  const filteredStages = q
                    ? stages.filter(s =>
                        normalizeSearchText(s.title).includes(q) ||
                        normalizeSearchText(championships.find(c => c.id === s.championshipId)?.title).includes(q)
                      )
                    : stages;

                  if (stages.length === 0) {
                    return <p className="text-xs text-slate-400">Nenhuma etapa cadastrada ainda.</p>;
                  }
                  if (filteredStages.length === 0) {
                    return <p className="text-xs text-slate-400">Nenhuma etapa encontrada para "{stageListSearchQuery}".</p>;
                  }
                  return (
                  <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[300px] border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 shadow-2xs">
                        <tr className="text-slate-500 font-mono text-[10px] uppercase">
                          <th className="py-2.5 px-2.5 whitespace-nowrap bg-slate-50">Campeonato</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap bg-slate-50">Título</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap bg-slate-50">Início</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap bg-slate-50">Encerramento</th>
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-slate-50">Homologar</th>
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-slate-50">Aberto</th>
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-slate-50">Certificados</th>
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-slate-50">Fator</th>
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-slate-50">Ranking</th>
                          <th className="py-2.5 px-2.5 text-right whitespace-nowrap sticky right-0 bg-slate-50 z-20 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {filteredStages.map(s => (
                          <tr key={s.id} className="hover:bg-slate-50/50">
                            <td className="py-2.5 px-2.5 font-semibold">{championships.find(c => c.id === s.championshipId)?.title || s.championshipId}</td>
                            <td className="py-2.5 px-2.5">{s.title}</td>
                            <td className="py-2.5 px-2.5 font-mono">{new Date(s.date).toLocaleDateString('pt-BR')}</td>
                            <td className="py-2.5 px-2.5 font-mono">{s.endDate ? new Date(s.endDate).toLocaleDateString('pt-BR') : '-'}</td>
                            <td className="py-2.5 px-2.5 text-center">{s.homologarResultado === 'sim' ? 'Sim' : 'Não'}</td>
                            <td className="py-2.5 px-2.5 text-center">{s.abertoParaResultados === 'sim' ? 'Sim' : 'Não'}</td>
                            <td className="py-2.5 px-2.5 text-center">{s.gerarCertificados === 'sim' ? 'Sim' : 'Não'}</td>
                            <td className="py-2.5 px-2.5 text-center font-mono">{s.fatorMultiplicacaoResultados ?? 1}</td>
                            <td className="py-2.5 px-2.5 text-center">
                              <label className="inline-flex items-center justify-center cursor-pointer" title="Exibir no card de ranking em destaque do feed">
                                <input
                                  type="checkbox"
                                  checked={!!s.rankingEnabled}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      openRankingPopup('stage', s.id, `${championships.find(c => c.id === s.championshipId)?.title || ''} - ${s.title}`, s.rankingPositions);
                                    } else {
                                      handleDisableRanking('stage', s.id);
                                    }
                                  }}
                                  className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                                />
                              </label>
                            </td>
                            <td className="py-2.5 px-2.5 text-right whitespace-nowrap sticky right-0 bg-white/95 backdrop-blur-xs z-10 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">
                              <button onClick={() => startEditingStage(s)} className="text-blue-600 hover:text-blue-800 font-bold text-[10px] mr-3">Editar</button>
                              <button onClick={() => handleDeleteStage(s.id)} className="text-red-500 hover:text-red-700 font-bold text-[10px]">Excluir</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  );
                })()}
              </div>
            )}
          </div>
        );

      case 'modalidades':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
            <h3 className="font-display font-bold text-slate-900 text-base">Gerenciamento de Modalidades de Tiro</h3>

            {modalityError && (
              <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{modalityError}</div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Cadastrar Modalidades */}
              <div className="border border-slate-100 p-4 rounded-xl bg-slate-50/50 space-y-3">
                <h4 className="font-bold text-xs">{editingModalityId ? 'Editar Modalidade' : 'Cadastrar Modalidade'}</h4>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Modalidade</label>
                    <input
                      type="text"
                      value={newModality.name}
                      onChange={(e) => setNewModality({ ...newModality, name: e.target.value })}
                      className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Quantidade de séries</label>
                    <input
                      type="number"
                      min={0}
                      value={newModality.seriesCount}
                      onChange={(e) => setNewModality({ ...newModality, seriesCount: e.target.value })}
                      className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Tiros por série</label>
                    <input
                      type="number"
                      min={0}
                      value={newModality.shotsPerSeries}
                      onChange={(e) => setNewModality({ ...newModality, shotsPerSeries: e.target.value })}
                      className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Tempo por série em minutos</label>
                    <input
                      type="number"
                      min={0}
                      value={newModality.timePerSeriesMinutes}
                      onChange={(e) => setNewModality({ ...newModality, timePerSeriesMinutes: e.target.value })}
                      className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase block">Tipo de avaliação</label>
                    <select
                      value={newModality.evaluationType}
                      onChange={(e) => setNewModality({ ...newModality, evaluationType: e.target.value })}
                      className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs"
                    >
                      <option value="">Selecione...</option>
                      <option value="pontuacao">Pontuação</option>
                      <option value="pontuacao_tempo">Pontuação + Tempo</option>
                      <option value="tempo">Tempo</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleSaveModality}
                    disabled={savingModality || !newModality.name}
                    className="flex-1 bg-blue-600 disabled:opacity-60 text-white text-xs py-2 rounded-lg font-bold"
                  >
                    {savingModality ? 'Salvando...' : editingModalityId ? 'Salvar Alterações' : 'Salvar'}
                  </button>
                  {editingModalityId && (
                    <button
                      onClick={cancelEditingModality}
                      disabled={savingModality}
                      className="px-4 bg-slate-200 hover:bg-slate-300 disabled:opacity-60 text-slate-700 text-xs py-2 rounded-lg font-bold"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>

              {/* List */}
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {modalities.length === 0 ? (
                  <p className="text-xs text-slate-400 p-2.5">Nenhuma modalidade cadastrada ainda.</p>
                ) : modalities.map((m) => (
                  <div key={m.id} className={`flex justify-between items-center p-2.5 rounded-lg text-xs font-semibold ${editingModalityId === m.id ? 'bg-blue-50 ring-1 ring-blue-200' : 'bg-slate-100/50'}`}>
                    <div>
                      <span className="block">{m.name}</span>
                      <span className="block text-[10px] text-slate-450 font-normal">
                        {[
                          m.seriesCount ? `${m.seriesCount} séries` : null,
                          m.shotsPerSeries ? `${m.shotsPerSeries} tiros/série` : null,
                          m.timePerSeriesMinutes ? `${m.timePerSeriesMinutes} min/série` : null,
                          m.evaluationType === 'pontuacao' ? 'Pontuação' : m.evaluationType === 'pontuacao_tempo' ? 'Pontuação + Tempo' : m.evaluationType === 'tempo' ? 'Tempo' : null
                        ].filter(Boolean).join(' • ') || 'Sem detalhes cadastrados'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button onClick={() => startEditingModality(m)} className="text-blue-600 hover:text-blue-800">Editar</button>
                      <button onClick={() => handleDeleteModality(m.id)} className="text-red-500 hover:text-red-700">Excluir</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );

      case 'cadastrar_resultados':
        return (
          <PanelErrorBoundary fallbackTitle="Erro ao carregar Lançar Notas e Homologar Tempos">
            <CadastrarResultadosPanel
              championships={championships}
              stages={stages}
              modalities={modalities}
              weapons={weapons}
              currentUser={currentUser}
              onRecordScore={onRecordScore}
              onRefreshData={onRefreshData}
              isPlataformaScope={true}
            />
          </PanelErrorBoundary>
        );

      case 'multi_campeonatos':
        return (
          <MultiChampionshipsManager
            championships={championships}
            stages={stages}
            multiChampionships={multiChampionships}
            currentUser={currentUser}
            onRefreshData={onRefreshData}
          />
        );

      case 'premiacao_campeonatos':
        return (
          <ChampionshipFinanceReport
            championships={championships}
            stages={stages}
            modalities={modalities}
            registrations={registrations}
          />
        );

      case 'inscricoes_resumo': {
        // Valor líquido pra franquia: club_owed_amount quando a inscrição é
        // de atleta de clube filiado diferente do organizador (já descontado
        // o Percentual Clube); senão o valorPago cheio (organizador recebe
        // 100%, não há repasse entre clubes).
        const netValue = (r: Registration) => (r.clubOwedAmount != null ? r.clubOwedAmount : (r.valorPago || 0));

        const drillChamp = inscricoesDrillDown ? championships.find(c => c.id === inscricoesDrillDown.championshipId) : null;
        const drillRegs = inscricoesDrillDown
          ? registrations.filter(r => r.championshipId === inscricoesDrillDown.championshipId && r.paymentStatus === inscricoesDrillDown.status)
          : [];
        const drillByClub = new Map<string, { clubName: string; count: number; total: number }>();
        drillRegs.forEach(r => {
          const key = r.clubId || '__sem_clube__';
          const clubName = r.clubId ? (clubs.find(c => c.id === r.clubId)?.name || r.clubId) : 'Sem Clube';
          if (!drillByClub.has(key)) drillByClub.set(key, { clubName, count: 0, total: 0 });
          const entry = drillByClub.get(key)!;
          entry.count += 1;
          entry.total += netValue(r);
        });
        const drillRows = Array.from(drillByClub.values()).sort((a, b) => b.total - a.total);
        const drillTotalCount = drillRows.reduce((sum, e) => sum + e.count, 0);
        const drillTotalValue = drillRows.reduce((sum, e) => sum + e.total, 0);

        return (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-left">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base">Inscrições — Resumo por Campeonato</h3>
                  <p className="text-xs text-slate-400">Clique em Pagas ou Pendentes para ver o detalhamento por clube (valor já líquido para a franquia).</p>
                </div>
                <FileCheck className="w-5 h-5 text-blue-600" />
              </div>

              {championships.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhum campeonato cadastrado ainda.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] text-slate-450 uppercase font-mono">
                        <th className="py-2.5 px-2">Campeonato</th>
                        <th className="py-2.5 px-2 text-center">Inscrições Pagas</th>
                        <th className="py-2.5 px-2 text-center">Inscrições Pendentes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {championships.map(champ => {
                        const champRegs = registrations.filter(r => r.championshipId === champ.id);
                        const pagas = champRegs.filter(r => r.paymentStatus === 'approved').length;
                        const pendentes = champRegs.filter(r => r.paymentStatus === 'pending').length;
                        return (
                          <tr key={champ.id} className="hover:bg-slate-50/30 transition">
                            <td className="py-3 px-2 font-bold text-slate-800">{champ.title}</td>
                            <td className="py-3 px-2 text-center">
                              <button
                                onClick={() => setInscricoesDrillDown({ championshipId: champ.id, status: 'approved' })}
                                disabled={pagas === 0}
                                className="font-mono font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-600 hover:text-white disabled:opacity-40 disabled:hover:bg-emerald-50 disabled:hover:text-emerald-700 px-2.5 py-1 rounded transition cursor-pointer"
                              >
                                {pagas}
                              </button>
                            </td>
                            <td className="py-3 px-2 text-center">
                              <button
                                onClick={() => setInscricoesDrillDown({ championshipId: champ.id, status: 'pending' })}
                                disabled={pendentes === 0}
                                className="font-mono font-bold text-amber-700 bg-amber-50 hover:bg-amber-600 hover:text-white disabled:opacity-40 disabled:hover:bg-amber-50 disabled:hover:text-amber-700 px-2.5 py-1 rounded transition cursor-pointer"
                              >
                                {pendentes}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {inscricoesDrillDown && (
              <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setInscricoesDrillDown(null)}>
                <div className="bg-white max-w-lg w-full rounded-2xl smooth-shadow overflow-hidden max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
                  <div className={`p-4 flex justify-between items-center text-white ${inscricoesDrillDown.status === 'approved' ? 'bg-emerald-600' : 'bg-amber-600'}`}>
                    <div>
                      <span className="font-display font-semibold text-sm block">
                        {inscricoesDrillDown.status === 'approved' ? 'Inscrições Pagas' : 'Inscrições Pendentes'} por Clube
                      </span>
                      <span className="text-[11px] text-white/80">{drillChamp?.title}</span>
                    </div>
                    <button onClick={() => setInscricoesDrillDown(null)} className="text-white/70 hover:text-white cursor-pointer">✕</button>
                  </div>
                  <div className="p-5 overflow-y-auto space-y-3 text-xs">
                    {drillRows.length === 0 ? (
                      <p className="text-slate-400">Nenhuma inscrição neste status.</p>
                    ) : (
                      <table className="w-full text-left text-slate-700">
                        <thead>
                          <tr className="border-b border-slate-200 text-[10px] text-slate-450 uppercase font-mono">
                            <th className="py-2">Clube</th>
                            <th className="py-2 text-center">Inscrições</th>
                            <th className="py-2 text-right">Total a Receber</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {drillRows.map(row => (
                            <tr key={row.clubName}>
                              <td className="py-2.5 font-bold text-slate-800">{row.clubName}</td>
                              <td className="py-2.5 text-center font-mono">{row.count}</td>
                              <td className="py-2.5 text-right font-mono font-bold text-slate-900">R$ {row.total.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-slate-300 font-mono font-bold bg-slate-50">
                            <td className="py-2.5 font-sans">Total Geral</td>
                            <td className="py-2.5 text-center">{drillTotalCount}</td>
                            <td className="py-2.5 text-right text-slate-900">R$ {drillTotalValue.toFixed(2)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'multi_campeonato_legado':
        return <LegacyMultiDiscountManager championships={championships} currentUser={currentUser} onRefreshData={onRefreshData} />;

      case 'consulta_inscricoes':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
            <h3 className="font-display font-bold text-slate-900 text-base">Consulta Geral de Inscrições</h3>
            
            <div className="overflow-x-auto text-xs text-slate-700">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 font-mono text-[10px] text-slate-400 uppercase">
                    <th className="py-2">Atleta</th>
                    <th className="py-2">Campeonato</th>
                    <th className="py-2">Divisão / Mod</th>
                    <th className="py-2">Valor Pago</th>
                    <th className="py-2 text-center">Tipo</th>
                    <th className="py-2 text-center">Origem</th>
                    <th className="py-2 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {registrations.map((reg) => {
                    const athlete = users.find(u => u.id === reg.userId);
                    const champ = championships.find(c => c.id === reg.championshipId);
                    const isRegisteredByClub = reg.registeredByUserId && reg.registeredByUserId !== reg.userId;
                    return (
                      <tr key={reg.id}>
                        <td className="py-2.5 font-bold text-slate-800">{athlete?.fullName}</td>
                        <td className="py-2.5 text-slate-500">{champ?.title}</td>
                        <td className="py-2.5 font-mono">{modalityName(reg.modalityId)}</td>
                        <td className="py-2.5 font-semibold text-slate-700">
                          {reg.valorPago != null ? `R$ ${Number(reg.valorPago).toFixed(2)}` : '-'}
                        </td>
                        <td className="py-2.5 text-center">
                          <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${reg.registrationType === 'reinscrição' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-800'}`}>
                            {reg.registrationType === 'reinscrição' ? 'REINSCRIÇÃO' : 'NORMAL'}
                          </span>
                        </td>
                        <td className="py-2.5 text-center">
                          <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${isRegisteredByClub ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800'}`}>
                            {isRegisteredByClub ? 'CLUBE' : 'ATLETA'}
                          </span>
                        </td>
                        <td className="py-2.5 text-center">
                          <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${reg.paymentStatus === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {reg.paymentStatus === 'approved' ? 'HOMOLOGADA' : 'PENDENTE'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );

      case 'cadastro_armas': {
        const isWeaponAthlete = (w: Weapon) => w.ownerType === 'atleta' || Boolean(w.cpf || (w.ownerId && w.ownerId !== w.clubId && users.some(u => u.id === w.ownerId)));
        const isWeaponClub = (w: Weapon) => !isWeaponAthlete(w) && (w.ownerType === 'clube' || (!w.cpf && !!w.clubId && w.ownerType !== 'pendente'));
        const isWeaponPendente = (w: Weapon) => !isWeaponAthlete(w) && !isWeaponClub(w);

        const clubWeapons = currentUser?.clubId
          ? weapons.filter(w => {
              if (w.clubId === currentUser.clubId || w.ownerId === currentUser.clubId) return true;
              if (w.cpf && users.some(u => u.clubId === currentUser.clubId && (u.cpf === w.cpf || u.id === w.ownerId))) return true;
              if (isWeaponPendente(w)) return true;
              return false;
            })
          : weapons;

        const countClube = clubWeapons.filter(isWeaponClub).length;
        const countAtletas = clubWeapons.filter(isWeaponAthlete).length;
        const countPendentes = clubWeapons.filter(isWeaponPendente).length;

        const tabFilteredWeapons = clubWeapons.filter(w => {
          if (weaponTabFilter === 'clube') return isWeaponClub(w);
          if (weaponTabFilter === 'atleta') return isWeaponAthlete(w);
          if (weaponTabFilter === 'pendente') return isWeaponPendente(w);
          return true;
        });

        const normalizedFilter = normalizeSearchText(clubWeaponSearch.trim());
        const filteredClubWeapons = normalizedFilter
          ? tabFilteredWeapons.filter(w => {
              const fullSearch = normalizeSearchText(
                `${w.manufacturer || ''} ${w.model || ''} ${w.caliber || ''} ${w.weaponNumber || ''} ${w.serialNumber || ''} ${w.sigmaNumber || ''} ${w.weaponClass || ''} ${w.registrySystem || ''} ${w.permissionStatus || ''} ${w.cpf || ''} ${w.ownerName || ''} ${w.clubName || ''}`
              );
              return fullSearch.includes(normalizedFilter);
            })
          : tabFilteredWeapons;

        const openEditWeapon = (w: Weapon) => {
          const isAth = isWeaponAthlete(w);
          const isClb = isWeaponClub(w);
          setEditingWeaponId(w.id);
          setWeaponEditError('');
          setEditWeaponAthleteError('');
          const initOwnerType = isAth ? 'atleta' : 'clube';
          setEditWeaponData({
            weaponNumber: w.weaponNumber || '',
            sigmaNumber: w.sigmaNumber || '',
            weaponClass: w.weaponClass || '',
            model: w.model || '',
            caliber: w.caliber || '',
            manufacturer: w.manufacturer || '',
            registrySystem: w.registrySystem || '',
            permissionStatus: w.permissionStatus || '',
            ownerType: initOwnerType,
            cpf: w.cpf || '',
            gtExpirationDate: w.gtExpirationDate ? w.gtExpirationDate.split('T')[0] : '',
            clubId: w.clubId || currentUser?.clubId || '',
          });
          if (isAth && (w.cpf || w.ownerId)) {
            const localMatch = users.find(u => (w.cpf && u.cpf === w.cpf) || u.id === w.ownerId);
            if (localMatch) {
              const club = clubs.find(c => c.id === localMatch.clubId);
              setEditWeaponAthlete({
                id: localMatch.id,
                fullName: localMatch.fullName,
                cpf: localMatch.cpf || w.cpf || '',
                clubId: localMatch.clubId,
                clubName: club?.name || w.clubName,
              });
            } else if (w.cpf) {
              searchAthleteByCpf(w.cpf).then(ath => {
                if (ath) setEditWeaponAthlete(ath);
              });
            }
          } else {
            setEditWeaponAthlete(null);
          }
        };

        const formatGtBadge = (d?: string) => {
          if (!d) return null;
          const cleanDate = d.split('T')[0];
          const parts = cleanDate.split('-');
          const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : cleanDate;
          const today = new Date().toISOString().split('T')[0];
          const isExpired = cleanDate < today;
          const expDate = new Date(cleanDate);
          const now = new Date();
          const diffDays = Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          const isExpiringSoon = !isExpired && diffDays <= 30;

          if (isExpired) {
            return (
              <span className="bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1">
                ⚠️ GT Vencida: {formatted}
              </span>
            );
          }
          if (isExpiringSoon) {
            return (
              <span className="bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1">
                ⏰ GT Vence em breve: {formatted}
              </span>
            );
          }
          return (
            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1">
              ✅ GT: {formatted}
            </span>
          );
        };

        const formatCpfDisplay = (cpfVal?: string) => {
          if (!cpfVal) return '—';
          const digits = cpfVal.replace(/\D/g, '');
          if (digits.length === 11) {
            return `${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6,9)}-${digits.slice(9)}`;
          }
          return cpfVal;
        };

        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-805">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Cadastro de Armas do Clube</h3>
                <p className="text-xs text-slate-500">Gerencie o acervo de armas registradas no estande para uso em competições e treinos, com controle de CPF, Guia de Trânsito e Clube.</p>
              </div>
              <div className="text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 w-fit">
                Total de armas: <span className="font-bold text-slate-800">{clubWeapons.length}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* ── COLUNA ESQUERDA: NOVO CADASTRO ── */}
              <div className="lg:col-span-5 bg-slate-50/70 p-4 border border-slate-200 rounded-2xl space-y-3.5">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-slate-900">Registrar Arma no Estande</h4>
                  <span className="text-[10px] font-bold uppercase text-slate-400 font-mono">Novo Cadastro</span>
                </div>

                {/* Seletor de Vínculo: Clube vs Atleta */}
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Vincular arma a quem?</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNewClubWeapon(prev => ({ ...prev, ownerType: 'clube', cpf: '', gtExpirationDate: '' }));
                        setNewWeaponAthlete(null);
                        setNewWeaponAthleteError('');
                      }}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        newClubWeapon.ownerType === 'clube'
                          ? 'bg-purple-50 border-purple-500 text-purple-700 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      🏛️ Acervo do Clube
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewClubWeapon(prev => ({ ...prev, ownerType: 'atleta' }))}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        newClubWeapon.ownerType === 'atleta'
                          ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      🎯 Arma de Atleta
                    </button>
                  </div>
                </div>

                {/* Campos específicos se vinculada a ATLETA */}
                {newClubWeapon.ownerType === 'atleta' ? (
                  <div className="bg-blue-50/50 p-3 rounded-xl border border-blue-100 space-y-2.5">
                    <div>
                      <label className="text-[10px] font-bold text-blue-900 uppercase block mb-1">
                        CPF do Atleta *
                      </label>
                      <input
                        type="text"
                        placeholder="000.000.000-00 (digite 11 dígitos)"
                        value={newClubWeapon.cpf}
                        onChange={(e) => handleCpfChangeNewWeapon(e.target.value)}
                        className="w-full bg-white border border-slate-300 p-2.5 rounded-lg text-xs font-mono font-medium outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                      />
                      {newWeaponAthleteLoading && (
                        <p className="text-[10px] text-blue-600 mt-1 flex items-center gap-1">
                          <div className="w-2.5 h-2.5 border-2 border-blue-600/40 border-t-blue-600 rounded-full animate-spin" />
                          Consultando cadastro do atleta...
                        </p>
                      )}
                      {newWeaponAthlete && (
                        <div className="mt-2 p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs">
                          <p className="font-bold flex items-center gap-1">
                            ✓ {newWeaponAthlete.fullName}
                          </p>
                          <p className="text-[10px] text-emerald-600 font-mono">
                            CPF: {formatCpfDisplay(newWeaponAthlete.cpf)}
                          </p>
                        </div>
                      )}
                      {newWeaponAthleteError && (
                        <p className="text-[11px] text-rose-600 font-semibold mt-1.5 bg-rose-50 p-2 rounded-lg border border-rose-200">
                          {newWeaponAthleteError}
                        </p>
                      )}
                    </div>

                    {/* Clube: Seleção automática de acordo com o cadastro do atleta */}
                    <div>
                      <label className="text-[10px] font-bold text-blue-900 uppercase block mb-1">
                        Clube (Seleção Automática do Atleta)
                      </label>
                      <div className="w-full bg-slate-100 border border-slate-200 p-2.5 rounded-lg text-xs font-semibold text-slate-700 flex items-center justify-between">
                        <span>
                          {newWeaponAthlete
                            ? (clubs.find(c => c.id === (newWeaponAthlete.clubId || newClubWeapon.clubId))?.name || newWeaponAthlete.clubName || 'Clube Vinculado')
                            : 'Aguardando validação do atleta pelo CPF...'}
                        </span>
                        <span className="text-[9px] bg-blue-100 text-blue-700 font-mono px-1.5 py-0.5 rounded font-bold uppercase">
                          Automático
                        </span>
                      </div>
                    </div>

                    {/* Vencimento Guia de Trânsito */}
                    <div>
                      <label className="text-[10px] font-bold text-blue-900 uppercase block mb-1">
                        Vencimento Guia de Trânsito *
                      </label>
                      <input
                        type="date"
                        required
                        value={newClubWeapon.gtExpirationDate}
                        onChange={(e) => setNewClubWeapon({ ...newClubWeapon, gtExpirationDate: e.target.value })}
                        className="w-full bg-white border border-slate-300 p-2.5 rounded-lg text-xs outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                ) : (
                  /* Campos específicos se vinculada ao CLUBE */
                  <div className="bg-purple-50/50 p-3 rounded-xl border border-purple-100 space-y-2">
                    <div>
                      <label className="text-[10px] font-bold text-purple-900 uppercase block mb-1">
                        Clube Proprietário *
                      </label>
                      {currentUser?.role === 'master_admin' ? (
                        <select
                          value={newClubWeapon.clubId || currentUser?.clubId || ''}
                          onChange={(e) => setNewClubWeapon({ ...newClubWeapon, clubId: e.target.value })}
                          className="w-full bg-white border border-slate-300 p-2.5 rounded-lg text-xs"
                        >
                          <option value="">Selecione o Clube...</option>
                          {clubs.map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      ) : (
                        <div className="w-full bg-slate-100 border border-slate-200 p-2.5 rounded-lg text-xs font-semibold text-slate-700">
                          {clubs.find(c => c.id === currentUser?.clubId)?.name || 'Meu Clube'}
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-purple-700 font-medium italic">
                      ℹ️ Armas do acervo do clube não exigem CPF nem Guia de Trânsito.
                    </p>
                  </div>
                )}

                {/* Dados da Arma */}
                <div className="space-y-2 pt-1 border-t border-slate-200">
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" placeholder="Número da arma" value={newClubWeapon.weaponNumber} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, weaponNumber: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs" />
                    <input type="text" placeholder="Número Sigma" value={newClubWeapon.sigmaNumber} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, sigmaNumber: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs" />
                  </div>
                  <select value={newClubWeapon.weaponClass} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, weaponClass: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs">
                    <option value="">Classe...</option>
                    {weaponLookup('classe').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                  <select value={newClubWeapon.model} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, model: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs">
                    <option value="">Modelo *...</option>
                    {weaponLookup('modelo').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                  <select value={newClubWeapon.caliber} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, caliber: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs">
                    <option value="">Calibre *...</option>
                    {weaponLookup('calibre').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                  <select value={newClubWeapon.manufacturer} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, manufacturer: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs">
                    <option value="">Fabricante *...</option>
                    {weaponLookup('fabricante').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                  <select value={newClubWeapon.registrySystem} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, registrySystem: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs">
                    <option value="">Arma é...</option>
                    {weaponLookup('tipo_arma').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                  <select value={newClubWeapon.permissionStatus} onChange={(e) => setNewClubWeapon({ ...newClubWeapon, permissionStatus: e.target.value })} className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs">
                    <option value="">Status de permissão...</option>
                    {weaponLookup('permissao_arma').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                  </select>
                </div>

                <button
                  onClick={handleSaveClubWeapon}
                  disabled={
                    savingClubWeapon ||
                    !newClubWeapon.manufacturer ||
                    !newClubWeapon.model ||
                    !newClubWeapon.caliber ||
                    (newClubWeapon.ownerType === 'atleta' && (!newWeaponAthlete || !newClubWeapon.gtExpirationDate)) ||
                    (newClubWeapon.ownerType === 'clube' && !(newClubWeapon.clubId || currentUser?.clubId))
                  }
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs py-2.5 rounded-xl font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  {savingClubWeapon ? (
                    <><div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> Salvando...</>
                  ) : (
                    'Salvar Arma'
                  )}
                </button>
              </div>

              {/* ── COLUNA DIREITA: LISTAGEM & EDIÇÃO ── */}
              <div className="lg:col-span-7 space-y-3">
                <div className="relative">
                  <input
                    type="text"
                    value={clubWeaponSearch}
                    onChange={(e) => setClubWeaponSearch(e.target.value)}
                    placeholder="Buscar por número, série, sigma, modelo, fabricante, calibre, CPF, atleta, clube..."
                    className="w-full bg-slate-50 border border-slate-200 pl-8 pr-8 py-2 rounded-lg text-xs outline-none focus:border-blue-500 focus:bg-white transition"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                  {clubWeaponSearch && (
                    <button
                      onClick={() => setClubWeaponSearch('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 transition"
                      title="Limpar busca"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Abas de Filtro por Vínculo */}
                <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setWeaponTabFilter('todas')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      weaponTabFilter === 'todas'
                        ? 'bg-white text-slate-800 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todas ({clubWeapons.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeaponTabFilter('clube')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                      weaponTabFilter === 'clube'
                        ? 'bg-purple-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-purple-700'
                    }`}
                  >
                    🏛️ Acervo do Clube ({countClube})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeaponTabFilter('atleta')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                      weaponTabFilter === 'atleta'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-blue-700'
                    }`}
                  >
                    🎯 Armas de Atletas ({countAtletas})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeaponTabFilter('pendente')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                      weaponTabFilter === 'pendente'
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : countPendentes > 0
                          ? 'text-amber-800 bg-amber-100 border border-amber-300 font-bold animate-pulse'
                          : 'text-slate-600 hover:text-amber-700'
                    }`}
                  >
                    ⚠️ Pendentes ({countPendentes})
                  </button>
                </div>

                {(normalizedFilter || weaponTabFilter !== 'todas') && (
                  <p className="text-[11px] text-slate-500 px-1">
                    Exibindo <span className="font-bold text-slate-700">{filteredClubWeapons.length}</span> de <span className="font-bold text-slate-700">{clubWeapons.length}</span> armas
                    {weaponTabFilter !== 'todas' && <span className="ml-1 text-slate-400 font-medium">({weaponTabFilter === 'pendente' ? 'Pendentes de atribuição' : weaponTabFilter === 'clube' ? 'Acervo do clube' : 'Armas de atletas'})</span>}
                  </p>
                )}

                <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
                  {clubWeapons.length === 0 ? (
                    <p className="text-xs text-slate-400 p-2.5">Nenhuma arma cadastrada para este clube ainda.</p>
                  ) : filteredClubWeapons.length === 0 ? (
                    <div className="p-4 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl">
                      <p className="text-xs text-slate-500">Nenhuma arma encontrada para &quot;{clubWeaponSearch}&quot;.</p>
                      <button
                        onClick={() => setClubWeaponSearch('')}
                        className="mt-2 text-xs text-blue-600 font-semibold hover:underline cursor-pointer"
                      >
                        Limpar filtro
                      </button>
                    </div>
                  ) : filteredClubWeapons.map((w) => (
                  <div key={w.id} className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                    {editingWeaponId === w.id ? (
                      /* ── EDIT MODE ── */
                      <div className="bg-slate-50 p-4 space-y-3 border-l-4 border-l-blue-600">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                            <Pencil className="w-3.5 h-3.5 text-blue-600" />
                            Editando Arma
                          </p>
                          <span className="text-[10px] text-slate-400 font-mono">ID: {w.id}</span>
                        </div>

                        {weaponEditError && (
                          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2 rounded-lg font-semibold">{weaponEditError}</p>
                        )}

                        {isWeaponPendente(w) && (
                          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-1">
                            <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                              ⚠️ Arma Pendente de Atribuição
                            </p>
                            <p className="text-[11px] text-amber-800 leading-relaxed">
                              Esta arma está no sistema sem apontamento definido. Escolha abaixo se ela deve ser incorporada ao <strong>Acervo do Clube</strong> ou vinculada a um <strong>Atleta específico (via CPF)</strong> para regularizá-la.
                            </p>
                          </div>
                        )}

                        {/* Seletor de Vínculo na Edição */}
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Vínculo da Arma</label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditWeaponData(prev => ({ ...prev, ownerType: 'clube', cpf: '', gtExpirationDate: '' }));
                                setEditWeaponAthlete(null);
                                setEditWeaponAthleteError('');
                              }}
                              className={`py-1.5 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                                editWeaponData.ownerType === 'clube'
                                  ? 'bg-purple-50 border-purple-500 text-purple-700'
                                  : 'bg-white border-slate-200 text-slate-600'
                              }`}
                            >
                              🏛️ Acervo do Clube
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditWeaponData(prev => ({ ...prev, ownerType: 'atleta' }))}
                              className={`py-1.5 px-3 rounded-lg border text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                                editWeaponData.ownerType === 'atleta'
                                  ? 'bg-blue-50 border-blue-500 text-blue-700'
                                  : 'bg-white border-slate-200 text-slate-600'
                              }`}
                            >
                              🎯 Arma de Atleta
                            </button>
                          </div>
                        </div>

                        {/* Se Atleta na edição */}
                        {editWeaponData.ownerType === 'atleta' ? (
                          <div className="bg-blue-50/60 p-3 rounded-xl border border-blue-100 space-y-2">
                            <div>
                              <label className="text-[10px] font-bold text-blue-900 uppercase block mb-1">
                                CPF do Atleta *
                              </label>
                              <input
                                type="text"
                                placeholder="000.000.000-00 (digite 11 dígitos)"
                                value={editWeaponData.cpf}
                                onChange={(e) => handleCpfChangeEditWeapon(e.target.value)}
                                className="w-full bg-white border border-slate-300 p-2 rounded-lg text-xs font-mono font-medium outline-none focus:border-blue-500"
                              />
                              {editWeaponAthleteLoading && (
                                <p className="text-[10px] text-blue-600 mt-1 flex items-center gap-1">
                                  <div className="w-2.5 h-2.5 border-2 border-blue-600/40 border-t-blue-600 rounded-full animate-spin" />
                                  Verificando atleta...
                                </p>
                              )}
                              {editWeaponAthlete && (
                                <div className="mt-1.5 p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs">
                                  <p className="font-bold">✓ Atleta: {editWeaponAthlete.fullName}</p>
                                  <p className="text-[10px] text-emerald-600 font-mono">CPF: {formatCpfDisplay(editWeaponAthlete.cpf)}</p>
                                </div>
                              )}
                              {editWeaponAthleteError && (
                                <p className="text-[11px] text-rose-600 font-semibold mt-1 bg-rose-50 p-2 rounded-lg border border-rose-200">
                                  {editWeaponAthleteError}
                                </p>
                              )}
                            </div>

                            {/* Clube: Seleção automática de acordo com o atleta */}
                            <div>
                              <label className="text-[10px] font-bold text-blue-900 uppercase block mb-1">
                                Clube (Seleção Automática de acordo com o Atleta)
                              </label>
                              <div className="w-full bg-slate-100 border border-slate-200 p-2 rounded-lg text-xs font-semibold text-slate-700 flex items-center justify-between">
                                <span>
                                  {editWeaponAthlete
                                    ? (clubs.find(c => c.id === (editWeaponAthlete.clubId || editWeaponData.clubId))?.name || editWeaponAthlete.clubName || 'Clube Vinculado')
                                    : (clubs.find(c => c.id === editWeaponData.clubId)?.name || 'Aguardando validação do atleta...')}
                                </span>
                                <span className="text-[9px] bg-blue-100 text-blue-700 font-mono px-1.5 py-0.5 rounded font-bold uppercase">
                                  Automático
                                </span>
                              </div>
                            </div>

                            {/* Vencimento Guia de Trânsito */}
                            <div>
                              <label className="text-[10px] font-bold text-blue-900 uppercase block mb-1">
                                Vencimento Guia de Trânsito *
                              </label>
                              <input
                                type="date"
                                required
                                value={editWeaponData.gtExpirationDate}
                                onChange={(e) => setEditWeaponData({ ...editWeaponData, gtExpirationDate: e.target.value })}
                                className="w-full bg-white border border-slate-300 p-2 rounded-lg text-xs outline-none focus:border-blue-500"
                              />
                            </div>
                          </div>
                        ) : (
                          /* Se Clube na edição */
                          <div className="bg-purple-50/60 p-3 rounded-xl border border-purple-100 space-y-2">
                            <div>
                              <label className="text-[10px] font-bold text-purple-900 uppercase block mb-1">
                                Clube Proprietário *
                              </label>
                              {currentUser?.role === 'master_admin' ? (
                                <select
                                  value={editWeaponData.clubId || currentUser?.clubId || ''}
                                  onChange={(e) => setEditWeaponData({ ...editWeaponData, clubId: e.target.value })}
                                  className="w-full bg-white border border-slate-300 p-2 rounded-lg text-xs"
                                >
                                  <option value="">Selecione o Clube...</option>
                                  {clubs.map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                  ))}
                                </select>
                              ) : (
                                <div className="w-full bg-slate-100 border border-slate-200 p-2 rounded-lg text-xs font-semibold text-slate-700">
                                  {clubs.find(c => c.id === (editWeaponData.clubId || currentUser?.clubId))?.name || 'Meu Clube'}
                                </div>
                              )}
                            </div>
                            <p className="text-[10px] text-purple-700 font-medium italic">
                              ℹ️ Armas do acervo do clube não exigem CPF nem Guia de Trânsito.
                            </p>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" placeholder="Número da arma" value={editWeaponData.weaponNumber} onChange={(e) => setEditWeaponData({ ...editWeaponData, weaponNumber: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs" />
                          <input type="text" placeholder="Número Sigma" value={editWeaponData.sigmaNumber} onChange={(e) => setEditWeaponData({ ...editWeaponData, sigmaNumber: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs" />
                        </div>
                        <select value={editWeaponData.weaponClass} onChange={(e) => setEditWeaponData({ ...editWeaponData, weaponClass: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs">
                          <option value="">Classe...</option>
                          {weaponLookup('classe').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                        </select>
                        <select value={editWeaponData.model} onChange={(e) => setEditWeaponData({ ...editWeaponData, model: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs">
                          <option value="">Modelo...</option>
                          {weaponLookup('modelo').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                        </select>
                        <select value={editWeaponData.caliber} onChange={(e) => setEditWeaponData({ ...editWeaponData, caliber: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs">
                          <option value="">Calibre...</option>
                          {weaponLookup('calibre').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                        </select>
                        <select value={editWeaponData.manufacturer} onChange={(e) => setEditWeaponData({ ...editWeaponData, manufacturer: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs">
                          <option value="">Fabricante...</option>
                          {weaponLookup('fabricante').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                        </select>
                        <select value={editWeaponData.registrySystem} onChange={(e) => setEditWeaponData({ ...editWeaponData, registrySystem: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs">
                          <option value="">Arma é...</option>
                          {weaponLookup('tipo_arma').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                        </select>
                        <select value={editWeaponData.permissionStatus} onChange={(e) => setEditWeaponData({ ...editWeaponData, permissionStatus: e.target.value })} className="w-full bg-white border border-slate-200 p-2 rounded-lg text-xs">
                          <option value="">Status de permissão...</option>
                          {weaponLookup('permissao_arma').map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                        </select>
                        <div className="flex gap-2 pt-1">
                          <button
                            onClick={handleSaveWeaponEdit}
                            disabled={
                              savingWeaponEdit ||
                              (editWeaponData.ownerType === 'atleta' && (!editWeaponAthlete || !editWeaponData.gtExpirationDate || !!editWeaponAthleteError))
                            }
                            className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs py-2 rounded-lg font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                          >
                            {savingWeaponEdit ? <><div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" /> Salvando...</> : <><Check className="w-3 h-3" /> Salvar alterações</>}
                          </button>
                          <button
                            onClick={() => { setEditingWeaponId(null); setWeaponEditError(''); setEditWeaponAthlete(null); setEditWeaponAthleteError(''); }}
                            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs rounded-lg font-semibold transition cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* ── VIEW MODE ── */
                      <div className="p-3 space-y-2">
                        <div className="flex justify-between items-start gap-2 text-xs leading-tight">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800 block truncate text-xs">
                              <span className="font-mono text-blue-950 font-bold">Série: {resolveWeaponSerial(w)} • Sigma: {w.sigmaNumber || '—'}</span> — {w.manufacturer} {w.model} {w.caliber}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono block truncate mt-0.5">
                              {[w.weaponClass, w.registrySystem, w.permissionStatus].filter(Boolean).join(' • ')}
                            </span>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              onClick={() => openEditWeapon(w)}
                              className="text-blue-500 hover:text-blue-700 transition p-1.5 rounded-lg hover:bg-blue-50 cursor-pointer"
                              title="Editar"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onRemoveWeapon(w.id)}
                              className="text-red-400 hover:text-red-600 transition p-1.5 rounded-lg hover:bg-red-50 cursor-pointer"
                              title="Remover"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Metadados: Vínculo (Atleta vs Clube vs Pendente), CPF, Clube e Guia de Trânsito */}
                        <div className="pt-2 border-t border-slate-100">
                          {isWeaponPendente(w) ? (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-50/80 border border-amber-200 rounded-lg p-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 shadow-2xs">
                                  ⚠️ Status: Pendente de Atribuição
                                </span>
                                <span className="text-[10px] text-amber-800 italic">
                                  Aguardando apontamento manual (Atleta ou Clube)
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => openEditWeapon(w)}
                                className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] px-2.5 py-1 rounded-md transition flex items-center justify-center gap-1 cursor-pointer shadow-2xs shrink-0"
                              >
                                📝 Apontar Vínculo
                              </button>
                            </div>
                          ) : isWeaponAthlete(w) ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1">
                                🎯 Atleta: {w.ownerName || users.find(u => u.id === w.ownerId)?.fullName || 'Atleta'}
                              </span>
                              <span className="bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded text-[10px] font-mono">
                                CPF: {formatCpfDisplay(w.cpf || users.find(u => u.id === w.ownerId)?.cpf)}
                              </span>
                              {w.clubName && (
                                <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1">
                                  🏛️ {w.clubName}
                                </span>
                              )}
                              {w.gtExpirationDate ? (
                                formatGtBadge(w.gtExpirationDate)
                              ) : (
                                <span className="bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1">
                                  ⚠️ GT Ausente
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="bg-purple-50 text-purple-800 border border-purple-200 px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1">
                                🏛️ Acervo do Clube: {w.clubName || clubs.find(c => c.id === w.clubId || c.id === w.ownerId)?.name || 'Clube'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            </div>
          </div>
        );
      }

      case 'municoes':
        return (
          <MunicoesManagerPanel
            currentUser={currentUser}
            weaponLookupOptions={weaponLookupOptions}
            onAddWeaponLookup={onAddWeaponLookup}
            onRefreshData={onRefreshData}
          />
        );

      case 'treinamentos_competicoes':
        return (
          <TreinamentosCompeticoesAdminPanel
            currentUser={currentUser}
            users={users}
            weapons={weapons}
            weaponLookupOptions={weaponLookupOptions}
            clubs={clubs}
            isClubView={false}
            onAddWeapon={onAddWeapon}
            onRefreshData={onRefreshData}
            onWeaponClaimed={onWeaponClaimed}
          />
        );

      case 'validar_treinamentos':
        return (
          <ValidarTreinamentosPanel
            currentUser={currentUser}
            clubs={clubs || []}
            users={users}
            weapons={weapons}
            onRefreshData={onRefreshData}
          />
        );

      case 'validar_checkins':
        return (
          <ValidarCheckinsPanel
            currentUser={currentUser}
            clubs={clubs || []}
            users={users}
            onRefreshData={onRefreshData}
          />
        );

      // site, idsc, and other menus placeholders
      case 'banner_home':
        return <HomeBannersManager currentUser={currentUser} />;

      case 'texto_home':
      case 'banners_paginas':
        return <HomeTextManager settings={settings} onSaveSetting={onSaveSetting} />;

      case 'videos_destaque':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-slate-800">
            <h3 className="font-display font-bold text-slate-900 text-base">Vídeos em Destaque no Portal</h3>
            <div className="space-y-2">
              <input type="text" placeholder="Título do Vídeo: Ex: Melhores momentos IPSC" className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-lg text-xs" />
              <input type="text" placeholder="URL do YouTube: Ex: https://youtube.com/..." className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-lg text-xs" />
              <button className="bg-blue-600 text-white text-xs py-2 px-4 rounded-lg font-bold">Salvar Vídeo</button>
            </div>
          </div>
        );

      case 'imagem_padrao':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Configurar Imagem Padrão</h3>
                <p className="text-xs text-slate-400">Esta imagem será exibida em posts, campeonatos e outros conteúdos que não possuírem imagem ou quando o link da imagem estiver quebrado.</p>
              </div>
              <Settings className="w-5 h-5 text-blue-600 animate-spin-slow" />
            </div>

            {defaultImageSuccess && (
              <div className="bg-emerald-50 text-emerald-805 p-3 rounded-xl flex items-center gap-2 mb-4 text-xs font-semibold">
                <CheckCircle className="w-5 h-5 text-emerald-600" />
                Imagem padrão atualizada com sucesso no banco de dados!
              </div>
            )}

            <form onSubmit={handleSaveDefaultImage} className="space-y-4">
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-500 uppercase block">Origem da Imagem Padrão</label>
                <div className="flex gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => setDefaultImageSourceMode('gallery')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${defaultImageSourceMode === 'gallery' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                  >
                    Fotos Próprias ({myUserPhotos.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDefaultImageSourceMode('upload')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${defaultImageSourceMode === 'upload' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                  >
                    Upload de Imagem
                  </button>
                  <button
                    type="button"
                    onClick={() => setDefaultImageSourceMode('url')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${defaultImageSourceMode === 'url' ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650 hover:bg-slate-100'}`}
                  >
                    URL Externa
                  </button>
                </div>

                {defaultImageSourceMode === 'gallery' && (
                  myUserPhotos.length === 0 ? (
                    <div className="p-3 mb-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-500">
                      Você ainda não possui fotos próprias enviadas. Escolha a opção <strong>"Upload de Imagem"</strong> ao lado para carregar do seu dispositivo.
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mb-3 max-h-[160px] overflow-y-auto p-1 border border-slate-200 rounded-xl bg-slate-50">
                      {myUserPhotos.map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setNewDefaultImage(url)}
                          className={`relative rounded-lg overflow-hidden border-2 h-14 bg-slate-100 transition cursor-pointer ${newDefaultImage === url ? 'border-blue-600 scale-95 shadow-xs ring-2 ring-blue-500/30' : 'border-transparent hover:border-slate-300'}`}
                        >
                          <img src={url} alt={`Minha foto ${idx + 1}`} className="w-full h-full object-cover" />
                          <span className="absolute bottom-0 inset-x-0 bg-slate-900/60 text-white text-[7px] truncate px-1 py-0.5 text-center font-semibold font-mono">
                            Foto #{idx + 1}
                          </span>
                        </button>
                      ))}
                    </div>
                  )
                )}

                {defaultImageSourceMode === 'upload' && (
                  <div className="mb-3">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onloadend = () => {
                            setNewDefaultImage(reader.result as string);
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 p-2 rounded-xl text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                    />
                  </div>
                )}

                {defaultImageSourceMode === 'url' && (
                  <input
                    type="url"
                    value={newDefaultImage}
                    onChange={(e) => setNewDefaultImage(e.target.value)}
                    placeholder="Cole a URL direta da imagem padrão (ex: https://images.unsplash.com/...)"
                    className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 font-mono"
                  />
                )}
              </div>

              {newDefaultImage && (
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block">Pré-visualização</label>
                  <div className="relative h-44 bg-slate-100 rounded-xl overflow-hidden border border-slate-200">
                    <img
                      src={newDefaultImage}
                      alt="Pré-visualização da imagem padrão"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                >
                  Salvar Imagem Padrão
                </button>
              </div>
            </form>
          </div>
        );

      case 'certificados_carteirinhas':
        return (
          <ClubTemplatesManager
            currentUser={currentUser}
            clubs={clubs}
          />
        );

      case 'integracoes_mercadopago':
        return <MercadoPagoManager currentUser={currentUser} />;

      case 'integracoes_sicoob':
        return <SicoobPixManager currentUser={currentUser} />;

      case 'idsc_campeonatos':
        return <IdscCampeonatosPanel currentUser={currentUser} />;

      case 'idsc_etapas':
        return <IdscEtapasPanel currentUser={currentUser} />;

      case 'idsc_inscricao':
        return <IdscInscricaoPanel
          currentUser={currentUser}
          initialPrefill={pendingClubPrefill}
          onPrefillApplied={() => setPendingClubPrefill(null)}
          weaponLookupOptions={weaponLookupOptions}
          onRefreshData={onRefreshData}
          onWeaponClaimed={onWeaponClaimed}
        />;

      case 'idsc_resultados':
        return <IdscResultadosPanel currentUser={currentUser} weapons={weapons} />;

      default:
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400 shadow-xs">
            <Settings className="w-12 h-12 text-slate-200 mx-auto mb-2 animate-spin-slow" />
            <p className="font-medium text-sm">Seção Administrativa em Configuração</p>
            <p className="text-xs mt-1">Essa funcionalidade de gerenciamento de recursos está sendo estruturada para o seu perfil master.</p>
          </div>
        );
    }
  };

  const renderMasterContent = () => {
    switch (masterMenu) {
      case 'gerenciar_clubes':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800 text-left">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Gerenciar Clubes Filiados</h3>
                <p className="text-xs text-slate-400">Ativação, suspensão e homologação de estandes de tiro integrados à rede G&G.</p>
              </div>
              <Landmark className="w-5 h-5 text-blue-600 animate-pulse" />
            </div>

            {/* Ativação de Recurso Completo (multi-tenancy) — promove um clube já
                filiado ao Aranãs a um ambiente totalmente isolado */}
            <div className="space-y-4">
              <h4 className="font-display font-bold text-slate-800 text-xs uppercase tracking-wider">Clubes Filiados — Ativação de Recurso Completo</h4>
              <p className="text-[11px] text-slate-500 -mt-2">Promova um clube já cadastrado como filiado do Clube de Tiro Aranãs a um tenant isolado, com subdomínio, campeonatos, modalidades e atletas próprios.</p>

              <div className="relative">
                <input
                  type="text"
                  placeholder="Pesquisar clube por nome ou CNPJ..."
                  value={masterClubSearchQuery}
                  onChange={e => setMasterClubSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 outline-none p-2.5 pl-9 pr-8 rounded-xl text-xs font-semibold text-slate-700 focus:border-blue-500"
                />
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                {masterClubSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setMasterClubSearchQuery('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {(() => {
                const q = normalizeSearchText(masterClubSearchQuery.trim());
                const pendingClubs = clubs.filter(c => c.parentClubId === currentUser?.clubId && !c.isPremium);
                const filteredPendingClubs = q
                  ? pendingClubs.filter(c => normalizeSearchText(c.name).includes(q) || normalizeSearchText(c.cnpj).includes(q))
                  : pendingClubs;

                if (pendingClubs.length === 0) {
                  return <p className="text-xs text-slate-400">Nenhum clube filiado pendente de ativação.</p>;
                }
                if (filteredPendingClubs.length === 0) {
                  return <p className="text-xs text-slate-400">Nenhum clube encontrado para "{masterClubSearchQuery}".</p>;
                }
                return (
                <div className="grid grid-cols-1 gap-3">
                  {filteredPendingClubs.map((club) => (
                    <div key={club.id} className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-3 bg-slate-50/50 hover:border-slate-300 transition">
                      <div className="space-y-1">
                        <h4 className="font-bold text-slate-900 text-sm">{club.name}</h4>
                        <p className="text-xs text-slate-600">
                          <strong>CNPJ:</strong> {club.cnpj || 'Não informado'} • <strong>Diretor:</strong> {club.responsibleName || 'Não informado'}
                        </p>
                      </div>
                      <button
                        onClick={() => startActivatingClub(club)}
                        className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer shadow-2xs shrink-0"
                      >
                        Ativar Recurso Completo
                      </button>
                    </div>
                  ))}
                </div>
                );
              })()}
            </div>

            {/* Club List */}
            <div className="space-y-4">
              <h4 className="font-display font-bold text-slate-800 text-xs uppercase tracking-wider">Unidades e Estandes Credenciados</h4>

              <div className="grid grid-cols-1 gap-4">
                {masterClubs.map((club) => {
                  const isPending = club.status === 'Pendente';
                  const isSuspended = club.status === 'Suspenso';
                  const realClub = clubs.find(c => c.id === club.id);
                  return (
                    <div key={club.id} className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-4 bg-slate-50/50 hover:border-slate-350 transition">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-slate-900 text-sm">{club.name}</h4>
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                            club.status === 'Ativo' ? 'bg-emerald-100 text-emerald-800' :
                            club.status === 'Suspenso' ? 'bg-rose-100 text-rose-800' :
                            'bg-amber-100 text-amber-800'
                          }`}>
                            {club.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">{club.location} • Diretor: {club.president}</p>
                        <p className="text-[10px] text-slate-400 font-mono">Total de Atiradores: {club.shootersCount} federados</p>
                        <p className="text-[10px] font-mono">
                          {club.subDomain ? (
                            <span className="text-blue-600 font-bold">{club.subDomain}.{PLATFORM_BASE_DOMAIN}</span>
                          ) : (
                            <span className="text-slate-400">Sem subdomínio definido</span>
                          )}
                        </p>
                      </div>

                      <div className="flex gap-2">
                        {realClub?.isPremium && onSetClubAdminCredentials && (
                          <button
                            onClick={() => startManagingAccess(realClub)}
                            className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[10.5px] px-3.5 py-2 rounded-xl transition cursor-pointer"
                          >
                            Gerenciar Acesso
                          </button>
                        )}
                        {isPending ? (
                          <>
                            <button
                              onClick={() => handleApproveClub(club.id)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10.5px] px-3.5 py-2 rounded-xl transition cursor-pointer"
                            >
                              Homologar
                            </button>
                            <button
                              onClick={() => setMasterClubs(prev => prev.filter(c => c.id !== club.id))}
                              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10.5px] px-3.5 py-2 rounded-xl transition cursor-pointer"
                            >
                              Recusar
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleToggleClubStatus(club.id)}
                            className={`font-bold text-[10.5px] px-3.5 py-2 rounded-xl transition cursor-pointer ${
                              isSuspended ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700' : 'bg-rose-50 hover:bg-rose-100 text-rose-700'
                            }`}
                          >
                            {isSuspended ? 'Reativar Estande' : 'Suspender Estande'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );

      case 'gestao_cobrancas': {
        // Faturamento entre clube filiado e franqueador, e anuidades, são
        // sempre de UMA franquia/tenant específica — por isso vivem em
        // "Gerenciamento Plataforma > Financeiro da Franquia" (o menu que o
        // dono da franquia e o master enxergam), não aqui em Administrador
        // Master, que é nível acima (franquia↔plataforma GEG Competições).
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs text-slate-800 text-left">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Gestão de Cobranças</h3>
                <p className="text-xs text-slate-400">Mensalidade/anuidade das franquias perante a plataforma GEG Competições.</p>
              </div>
              <DollarSign className="w-5 h-5 text-blue-600" />
            </div>
            <div className="bg-blue-50 border border-blue-200 text-blue-900 p-4 rounded-xl text-xs leading-relaxed">
              O faturamento de inscrições entre clube filiado e clube franqueador, e as anuidades de atletas e clubes filiados, agora ficam em <strong>Gerenciamento Plataforma → Financeiro da Franquia</strong> — cada franquia enxerga só o seu próprio tenant. Esta tela fica reservada para o financeiro entre a franquia e a plataforma GEG Competições, ainda não implementado.
            </div>
          </div>
        );
      }

      case 'gerenciar_armas':
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800 text-left">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-slate-900 text-base">Gerenciar Listas de Armas</h3>
                <p className="text-xs text-slate-400">Classe, Modelo, Calibre, Fabricante, Arma é e Status de permissão — usados no cadastro de armas dos clubes.</p>
              </div>
              <Database className="w-5 h-5 text-blue-600" />
            </div>

            {lookupError && (
              <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{lookupError}</div>
            )}

            <div className="flex flex-wrap gap-2">
              {WEAPON_LOOKUP_KINDS.map(k => (
                <button
                  key={k.value}
                  type="button"
                  onClick={() => { setLookupKind(k.value); setEditingLookupId(null); setLookupError(''); }}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold transition ${lookupKind === k.value ? 'bg-blue-600 border-blue-600 text-white shadow-xs' : 'bg-slate-50 border-slate-200 text-slate-650'}`}
                >
                  {k.label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder={`Novo item em "${WEAPON_LOOKUP_KINDS.find(k => k.value === lookupKind)?.label}"`}
                value={newLookupLabel}
                onChange={(e) => setNewLookupLabel(e.target.value)}
                className="flex-1 bg-slate-50 border border-slate-200 outline-none p-2.5 rounded-xl focus:border-blue-500 text-xs text-slate-700"
              />
              <button
                onClick={handleAddLookupItem}
                disabled={savingLookup || !newLookupLabel.trim()}
                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-4 py-2.5 rounded-xl font-bold transition cursor-pointer"
              >
                {savingLookup ? 'Salvando...' : 'Adicionar'}
              </button>
            </div>

            <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {weaponLookupOptions.filter(o => o.kind === lookupKind).length === 0 ? (
                <p className="text-xs text-slate-400">Nenhum item cadastrado nesta lista ainda.</p>
              ) : weaponLookupOptions.filter(o => o.kind === lookupKind).map(o => (
                <div key={o.id} className="flex justify-between items-center bg-slate-50 border border-slate-100 p-2.5 rounded-lg text-xs">
                  {editingLookupId === o.id ? (
                    <>
                      <input
                        type="text"
                        value={editingLookupLabel}
                        onChange={(e) => setEditingLookupLabel(e.target.value)}
                        className="flex-1 bg-white border border-slate-200 outline-none p-1.5 rounded-lg text-xs mr-2"
                      />
                      <div className="flex gap-2 shrink-0">
                        <button onClick={handleSaveLookupEdit} className="text-emerald-600 hover:text-emerald-800 font-bold text-[10px]">Salvar</button>
                        <button onClick={() => setEditingLookupId(null)} className="text-slate-500 hover:text-slate-700 font-bold text-[10px]">Cancelar</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-slate-800">{o.label}</span>
                      <div className="flex gap-3 shrink-0">
                        <button onClick={() => startEditingLookup(o)} className="text-blue-600 hover:text-blue-800 font-bold text-[10px]">Editar</button>
                        <button onClick={() => handleDeleteLookupItem(o.id)} className="text-red-500 hover:text-red-700 font-bold text-[10px]">Excluir</button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="py-6 space-y-6">
      
      {/* Admin Title info block */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 bg-slate-950 text-white p-6 rounded-2xl shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 opacity-15">
          <Trophy className="w-48 h-48 text-white -mr-10 -mt-10" />
        </div>
        <div className="space-y-1 relative text-left">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="bg-blue-600 text-[10px] font-bold px-2 py-0.5 rounded-md uppercase">Painel Diretor</span>
            {currentUserClub && (
              <span className="bg-white/10 text-blue-200 text-[11px] font-semibold px-2.5 py-0.5 rounded-md">
                {currentUserClub.fantasyName || currentUserClub.name}
              </span>
            )}
            <span className="text-amber-400 text-xs font-semibold flex items-center gap-1 font-mono">
              ★ Diretoria G&G Competições
            </span>
          </div>
          <h2 className="font-display font-bold text-xl">Diretoria Fiscal & Plataforma Nacional</h2>
          <p className="text-[11px] text-slate-300">Controle integrado de filiados, termos de segurança, anuidades e divisões de IPSC/IDSC.</p>
        </div>
      </div>

      {/* Main Tabs Selection (Top navigation) */}
      <div className="flex bg-slate-100 p-1 rounded-xl w-fit">
        <button
          onClick={() => setMainTab('clube')}
          className={`px-4 py-2.5 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${mainTab === 'clube' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-655 hover:text-slate-900'}`}
        >
          Gerenciamento Clube
        </button>
        {canSeePlataforma && (
          <button
            onClick={() => setMainTab('plataforma')}
            className={`px-4 py-2.5 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${mainTab === 'plataforma' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-655 hover:text-slate-900'}`}
          >
            Gerenciamento Plataforma
          </button>
        )}
        {currentUser?.role === 'master_admin' && (
          <button
            onClick={() => setMainTab('master')}
            className={`px-4 py-2.5 text-xs font-semibold rounded-lg transition duration-200 cursor-pointer ${mainTab === 'master' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-655 hover:text-slate-900'}`}
          >
            Administrador master
          </button>
        )}
      </div>

      {/* Main Layout Area */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-8 items-start">
        
        {/* Sidebar Nav Area */}
        <div className="md:col-span-1 bg-white rounded-2xl border border-slate-200 p-4 space-y-1 shadow-xs">
          
          {mainTab === 'clube' && (
            /* ==================================================== */
            /* CLUBE SIDEBAR MENUS                                  */
            /* ==================================================== */
            <div className="space-y-1 text-left">
              <h4 className="font-display font-bold text-slate-800 text-xs uppercase tracking-wider px-3 mb-2">Menus Clube</h4>
              {[
                { id: 'campeonatos', label: 'Campeonatos', icon: Trophy },
                { id: 'multi_championships', label: 'Multi-Campeonatos', icon: Layers },
                { id: 'resultados', label: 'Resultados', icon: Target },
                { id: 'financeiro', label: 'Financeiro', icon: DollarSign },
                { id: 'cadastrar_resultados', label: 'Cadastrar Resultados', icon: PlusCircle },
                { id: 'inscricao_clube', label: 'Inscrição Clube', icon: FileCheck },
                { id: 'certificados', label: 'Certificados', icon: Award },
                { id: 'cadastrar_membros', label: 'Cadastrar Membros', icon: UserPlus },
                { id: 'checkins', label: 'Gerenciamento de Check-ins', icon: Clock },
                { id: 'validar_checkins', label: 'Validar Check-in', icon: ShieldCheck },
                { id: 'registrar_treinamentos', label: 'Registrar Treinamentos', icon: Crosshair },
                { id: 'validar_treinamentos', label: 'Validar Treinamento', icon: CheckCircle2 },
                { id: 'relatorios_declaracoes', label: 'Relatórios e Declarações', icon: FileText }
              ].map((item) => {
                const Icon = item.icon;
                const active = clubeMenu === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setClubeMenu(item.id)}
                    className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold tracking-wide transition duration-150 cursor-pointer ${active ? 'bg-blue-50 text-blue-700 border-l-4 border-blue-600' : 'text-slate-650 hover:bg-slate-50'}`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {mainTab === 'plataforma' && canSeePlataforma && (
            /* ==================================================== */
            /* PLATAFORMA SIDEBAR COLLAPSIBLE ACCORDIONS            */
            /* ==================================================== */
            <div className="space-y-3 text-left">
              <h4 className="font-display font-bold text-slate-800 text-xs uppercase tracking-wider px-3 mb-1">Estrutura Plataforma</h4>
              
              {/* 1. Section: Clubes */}
              <div className="space-y-1">
                <button
                  onClick={() => toggleSection('clubes')}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-450 hover:text-slate-700 cursor-pointer"
                >
                  <span>Clubes</span>
                  {expandedSections.clubes ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {expandedSections.clubes && (
                  <div className="pl-3 border-l border-slate-100 space-y-0.5 mt-1">
                    <button onClick={() => setPlataformaMenu('novo_clube')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'novo_clube' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Novo Clube</button>
                    <button onClick={() => setPlataformaMenu('novo_atleta')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'novo_atleta' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Novo Atleta</button>
                    <button onClick={() => setPlataformaMenu('relatorio_financeiro')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'relatorio_financeiro' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Relatorio Financeiro</button>
                    <button onClick={() => setPlataformaMenu('financeiro_franquia')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'financeiro_franquia' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Financeiro da Franquia</button>
                    <button onClick={() => setPlataformaMenu('anuidades')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'anuidades' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Anuidades</button>
                  </div>
                )}
              </div>

              {/* 2. Section: Campeonatos */}
              <div className="space-y-1">
                <button
                  onClick={() => toggleSection('campeonatos')}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-450 hover:text-slate-700 cursor-pointer"
                >
                  <span>Campeonatos</span>
                  {expandedSections.campeonatos ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {expandedSections.campeonatos && (
                  <div className="pl-3 border-l border-slate-100 space-y-0.5 mt-1">
                    <button onClick={() => setPlataformaMenu('novo_campeonato')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'novo_campeonato' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Novo Campeonato</button>
                    <button onClick={() => setPlataformaMenu('etapas')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'etapas' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Etapas</button>
                    <button onClick={() => setPlataformaMenu('modalidades')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'modalidades' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Modalidades</button>
                    <button onClick={() => setPlataformaMenu('cadastrar_resultados')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'cadastrar_resultados' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Cadastrar Resultados</button>
                    <button onClick={() => setPlataformaMenu('multi_campeonatos')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'multi_campeonatos' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Multi-campeonatos</button>
                    <button onClick={() => setPlataformaMenu('premiacao_campeonatos')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'premiacao_campeonatos' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Premiação Campeonatos</button>
                    <button onClick={() => setPlataformaMenu('equipes_interclubes')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'equipes_interclubes' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Equipes Interclubes</button>
                    <button onClick={() => setPlataformaMenu('inscricoes_resumo')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'inscricoes_resumo' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Inscrições</button>
                    <button onClick={() => setPlataformaMenu('multi_campeonato_legado')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'multi_campeonato_legado' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Multi-Campeonato Legado</button>
                  </div>
                )}
              </div>

              {/* 3. Section: ADM */}
              <div className="space-y-1">
                <button
                  onClick={() => toggleSection('adm')}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-450 hover:text-slate-700 cursor-pointer"
                >
                  <span>ADM</span>
                  {expandedSections.adm ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {expandedSections.adm && (
                  <div className="pl-3 border-l border-slate-100 space-y-0.5 mt-1">
                    <button onClick={() => setPlataformaMenu('cadastro_armas')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'cadastro_armas' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Cadastro de armas</button>
                    <button onClick={() => setPlataformaMenu('municoes')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'municoes' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-655'}`}>Munições</button>
                    <button onClick={() => setPlataformaMenu('filtro_resultados')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'filtro_resultados' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Filtro Resultados</button>
                    <button onClick={() => setPlataformaMenu('consulta_inscricoes')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'consulta_inscricoes' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Consulta Inscrições</button>
                    <button onClick={() => setPlataformaMenu('relatorios_declaracoes')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'relatorios_declaracoes' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Relatórios e declarações</button>
                    <button onClick={() => setPlataformaMenu('treinamentos_competicoes')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'treinamentos_competicoes' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-655'}`}>Treinamento/competições</button>
                    <button onClick={() => setPlataformaMenu('validar_treinamentos')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'validar_treinamentos' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Validar treinamentos</button>
                    <button onClick={() => setPlataformaMenu('validar_checkins')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'validar_checkins' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Validar check-ins</button>
                  </div>
                )}
              </div>

              {/* 4. Section: IDSC */}
              <div className="space-y-1">
                <button
                  onClick={() => toggleSection('idsc')}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-450 hover:text-slate-700 cursor-pointer"
                >
                  <span>IDSC</span>
                  {expandedSections.idsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {expandedSections.idsc && (
                  <div className="pl-3 border-l border-slate-100 space-y-0.5 mt-1">
                    <button onClick={() => setPlataformaMenu('idsc_campeonatos')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'idsc_campeonatos' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Campeonatos</button>
                    <button onClick={() => setPlataformaMenu('idsc_etapas')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'idsc_etapas' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Etapas</button>
                    <button onClick={() => setPlataformaMenu('idsc_inscricao')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'idsc_inscricao' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Inscrição</button>
                    <button onClick={() => setPlataformaMenu('idsc_resultados')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'idsc_resultados' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-655'}`}>Resultados</button>
                  </div>
                )}
              </div>

              {/* 5. Section: Site */}
              <div className="space-y-1">
                <button
                  onClick={() => toggleSection('site')}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-450 hover:text-slate-700 cursor-pointer"
                >
                  <span>Site</span>
                  {expandedSections.site ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {expandedSections.site && (
                  <div className="pl-3 border-l border-slate-100 space-y-0.5 mt-1">
                    <button onClick={() => setPlataformaMenu('banner_home')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'banner_home' ? 'text-blue-600 bg-blue-50/50' : 'text-slate-650 hover:bg-slate-50'}`}>Banner Home</button>
                    <button onClick={() => setPlataformaMenu('texto_home')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'texto_home' || plataformaMenu === 'banners_paginas' ? 'text-blue-600 bg-blue-50/50 font-bold' : 'text-slate-650 hover:bg-slate-50'}`}>Texto Home</button>
                    <button onClick={() => setPlataformaMenu('certificados_carteirinhas')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'certificados_carteirinhas' ? 'text-blue-600 bg-blue-50/50 font-bold' : 'text-slate-650 hover:bg-slate-50'}`}>Certificados e Carteirinhas</button>
                  </div>
                )}
              </div>

              {/* 6. Section: Integrações */}
              <div className="space-y-1">
                <button
                  onClick={() => toggleSection('integracoes')}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-450 hover:text-slate-700 cursor-pointer"
                >
                  <span>Integrações</span>
                  {expandedSections.integracoes ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                {expandedSections.integracoes && (
                  <div className="pl-3 border-l border-slate-100 space-y-0.5 mt-1">
                    <button onClick={() => setPlataformaMenu('integracoes_sicoob')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'integracoes_sicoob' ? 'text-blue-600 bg-blue-50/50 font-bold' : 'text-slate-650 hover:bg-slate-50'}`}>Sicoob</button>
                    <button onClick={() => setPlataformaMenu('integracoes_mercadopago')} className={`w-full text-left px-3 py-2 rounded text-[11px] font-semibold transition ${plataformaMenu === 'integracoes_mercadopago' ? 'text-blue-600 bg-blue-50/50 font-bold' : 'text-slate-650 hover:bg-slate-50'}`}>Mercado Pago</button>
                  </div>
                )}
              </div>

            </div>
          )}

          {mainTab === 'master' && currentUser?.role === 'master_admin' && (
            /* ==================================================== */
            /* MASTER SIDEBAR MENUS                                 */
            /* ==================================================== */
            <div className="space-y-1 text-left">
              <h4 className="font-display font-bold text-slate-800 text-xs uppercase tracking-wider px-3 mb-2">Menus Master</h4>
              {[
                { id: 'gerenciar_clubes', label: 'Gerenciar Clubes', icon: Landmark },
                { id: 'gestao_cobrancas', label: 'Gestão de Cobranças', icon: CreditCard },
                ...(currentUser?.role === 'master_admin' ? [{ id: 'gerenciar_armas', label: 'Listas de Armas', icon: Database }] : [])
              ].map((item) => {
                const Icon = item.icon;
                const active = masterMenu === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setMasterMenu(item.id)}
                    className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold tracking-wide transition duration-150 cursor-pointer ${active ? 'bg-blue-50 text-blue-700 border-l-4 border-blue-600' : 'text-slate-655 hover:bg-slate-50'}`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

        </div>

        {/* Dynamic content viewport column */}
        <div ref={contentViewportRef} className="md:col-span-3 space-y-6 scroll-mt-4">
          {mainTab === 'clube' && renderClubeContent()}
          {mainTab === 'plataforma' && canSeePlataforma && renderPlataformaContent()}
          {mainTab === 'master' && currentUser?.role === 'master_admin' && renderMasterContent()}
        </div>

      {/* Modal de Nova Senha do Atleta — global, acionável tanto em
          Gerenciamento Plataforma > Novo Atleta quanto em
          Gerenciamento Clube > Cadastrar Membros */}
      {resetAthleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-base">Nova senha de acesso</h4>
                <p className="text-xs text-slate-400">{resetAthleteTarget.fullName}</p>
              </div>
              <button onClick={closeResetAthlete} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {resetAthletePassword ? (
                <>
                  <p className="text-xs text-slate-600">
                    Nova senha gerada. Anote ou copie agora — ela <strong>não será exibida novamente</strong> e a senha anterior deixou de funcionar.
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 bg-slate-100 border border-slate-200 rounded-xl p-3 text-base font-mono font-bold tracking-wider text-slate-900 select-all">
                      {resetAthletePassword}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        try { await navigator.clipboard.writeText(resetAthletePassword); setResetCopied(true); } catch { /* sem permissão de área de transferência */ }
                      }}
                      className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-3 rounded-xl font-bold transition cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      {resetCopied ? 'Copiada' : 'Copiar'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">O login do atleta continua sendo o CPF dele.</p>
                </>
              ) : (
                <p className="text-sm text-slate-700">
                  Gerar uma nova senha de acesso para <strong>{resetAthleteTarget.fullName}</strong>? A senha atual deixará de funcionar.
                </p>
              )}
              {resetAthleteError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{resetAthleteError}</div>
              )}
            </div>
            <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
              <button
                type="button"
                onClick={closeResetAthlete}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
              >
                {resetAthletePassword ? 'Fechar' : 'Cancelar'}
              </button>
              {!resetAthletePassword && (
                <button
                  type="button"
                  onClick={generateAthletePassword}
                  disabled={resettingAthlete}
                  className="bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition cursor-pointer"
                >
                  {resettingAthlete ? 'Gerando...' : 'Gerar nova senha'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Ativação de Tenant (multi-tenancy) — global, acionável tanto
          em Gerenciamento Plataforma > Novo Clube quanto em Administrador
          Master > Gerenciar Clubes */}
      {activatingClub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-base">Ativar Recurso Completo</h4>
                <p className="text-xs text-slate-400">{activatingClub.name}</p>
              </div>
              <button onClick={() => setActivatingClub(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleActivateTenantSubmit} className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Ao ativar, este clube passa a operar como um ambiente totalmente isolado: campeonatos, modalidades, atletas e feed próprios, sem nenhum compartilhamento com o clube atual. O catálogo de armas é copiado como ponto de partida; as modalidades começam zeradas.
              </p>
              {activateSuccess && (
                <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                  <CheckCircle className="w-5 h-5 text-emerald-600" />
                  Recurso completo ativado com sucesso!
                </div>
              )}
              {activateError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{activateError}</div>
              )}
              <MemberField label="Subdomínio" value={activateSubDomain} onChange={setActivateSubDomain} placeholder="ex: meuclube" />

              <div className="pt-2 border-t border-slate-100 space-y-3">
                <h4 className="text-[10px] font-bold text-slate-500 uppercase">
                  Acesso do Gestor {activatingClubHasAdmin ? '(opcional — preencha para redefinir)' : '(obrigatório, este clube ainda não tem login)'}
                </h4>
                {!activatingClub.cnpj && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Este clube ainda não tem CNPJ cadastrado — edite o cadastro antes de definir o acesso, o login é feito com ele.
                  </p>
                )}
                <MemberField label="CPF/CNPJ de Acesso (login)" value={activatingClub.cnpj || ''} onChange={() => {}} disabled placeholder="Defina o CNPJ do clube em Editar" />
                <MemberField label="Nome do Responsável" value={activateAdminFullName} onChange={setActivateAdminFullName} />
                <MemberField label="E-mail" type="email" value={activateAdminEmail} onChange={setActivateAdminEmail} />
                <MemberField label="Senha de Acesso" type="password" value={activateAdminPassword} onChange={setActivateAdminPassword} />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActivatingClub(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={activatingSaving}
                  className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition shadow-lg shadow-emerald-100 cursor-pointer"
                >
                  {activatingSaving ? 'Ativando...' : 'Confirmar Ativação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal "Gerenciar Acesso" — redefine e-mail/senha do gestor de um
          clube já ativado, a qualquer momento */}
      {managingAccessClub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-2xl text-slate-800 flex flex-col text-left">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-base">Gerenciar Acesso do Gestor</h4>
                <p className="text-xs text-slate-400">{managingAccessClub.name}</p>
              </div>
              <button onClick={() => setManagingAccessClub(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAccessSubmit} className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Altere o subdomínio do clube e/ou defina uma nova senha de login do administrador (club_admin). Deixe a senha em branco para manter a atual.
              </p>
              {!managingAccessClub.cnpj && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Este clube ainda não tem CNPJ cadastrado — edite o cadastro antes de salvar, o login é feito com ele.
                </p>
              )}
              {accessSuccess && (
                <div className="bg-emerald-50 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
                  <CheckCircle className="w-5 h-5 text-emerald-600" />
                  Acesso atualizado com sucesso!
                </div>
              )}
              {accessError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-xl text-xs font-semibold">{accessError}</div>
              )}
              <MemberField label="Subdomínio" value={accessSubDomain} onChange={setAccessSubDomain} placeholder="ex: meuclube" />
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <h4 className="text-[10px] font-bold text-slate-500 uppercase">Acesso do Gestor (opcional — preencha a senha para redefinir)</h4>
                <MemberField label="CPF/CNPJ de Acesso (login)" value={managingAccessClub.cnpj || ''} onChange={() => {}} disabled placeholder="Defina o CNPJ do clube em Editar" />
                <MemberField label="Nome do Responsável" value={accessFullName} onChange={setAccessFullName} />
                <MemberField label="E-mail" type="email" value={accessEmail} onChange={setAccessEmail} />
                <MemberField label="Senha de Acesso" type="password" value={accessPassword} onChange={setAccessPassword} placeholder="Digite a nova senha" />
              </div>
              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setManagingAccessClub(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingAccess}
                  className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-2.5 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer"
                >
                  {savingAccess ? 'Salvando...' : 'Salvar Acesso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POPUP: LISTA DE INSCRITOS */}
      {selectedChampForInscritosModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl overflow-hidden shadow-2xl text-slate-800 flex flex-col max-h-[85vh] text-left">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <div>
                <h4 className="font-display font-bold text-slate-900 text-sm">
                  Inscritos — {selectedChampForInscritosModal.title}
                </h4>
                <p className="text-[10px] text-slate-400">Lista ordenada por Nome, Etapa e Modalidade</p>
              </div>
              <button 
                onClick={() => {
                  setSelectedChampForInscritosModal(null);
                  setInscritosSearchQuery('');
                }} 
                className="text-slate-400 hover:text-slate-650 transition cursor-pointer p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search bar inside popup */}
            <div className="px-6 py-3 border-b border-slate-100 bg-white flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Buscar por atleta, etapa, modalidade ou origem (clube/atleta)..."
                value={inscritosSearchQuery}
                onChange={(e) => setInscritosSearchQuery(e.target.value)}
                className="w-full text-xs outline-none bg-transparent placeholder:text-slate-400 text-slate-700"
              />
              {inscritosSearchQuery && (
                <button
                  onClick={() => setInscritosSearchQuery('')}
                  className="text-slate-400 hover:text-slate-600 text-xs font-semibold cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>

            {/* Body - Scrollable table */}
            <div className="overflow-y-auto flex-1 p-6">
              {(() => {
                const allChampRegs = registrations.filter(r => r.championshipId === selectedChampForInscritosModal.id);
                
                const modalRegs = allChampRegs
                  .map(r => {
                    const user = users.find(u => u.id === r.userId);
                    const stage = stages.find(s => s.id === r.stageId);
                    const modality = modalities.find(m => m.id === r.modalityId);
                    return {
                      ...r,
                      athleteName: user?.fullName || 'Atleta Desconhecido',
                      stageTitle: stage?.title || 'Etapa Desconhecida',
                      modalityName: modality?.name || 'Modalidade Desconhecida',
                      athleteCpf: user?.cpf || '',
                    };
                  })
                  .sort((a, b) => {
                    const nameCompare = a.athleteName.localeCompare(b.athleteName, 'pt-BR');
                    if (nameCompare !== 0) return nameCompare;
                    const stageCompare = a.stageTitle.localeCompare(b.stageTitle, 'pt-BR');
                    if (stageCompare !== 0) return stageCompare;
                    return a.modalityName.localeCompare(b.modalityName, 'pt-BR');
                  });

                const filteredRegs = modalRegs.filter(r => {
                  const query = normalizeSearchText(inscritosSearchQuery);
                  const isClub = Boolean(r.registeredByUserId && r.registeredByUserId !== r.userId);
                  const origemStr = isClub ? 'clube' : 'atleta';
                  return (
                    normalizeSearchText(r.athleteName).includes(query) ||
                    normalizeSearchText(r.stageTitle).includes(query) ||
                    normalizeSearchText(r.modalityName).includes(query) ||
                    r.athleteCpf.includes(query) ||
                    origemStr.includes(query)
                  );
                });

                if (allChampRegs.length === 0) {
                  return (
                    <div className="py-12 text-center text-slate-450">
                      <Trophy className="w-10 h-10 text-slate-200 mx-auto mb-2" />
                      <p className="text-xs font-semibold">Nenhum atleta inscrito neste campeonato.</p>
                    </div>
                  );
                }

                if (filteredRegs.length === 0) {
                  return (
                    <div className="py-12 text-center text-slate-455">
                      <Search className="w-10 h-10 text-slate-200 mx-auto mb-2" />
                      <p className="text-xs font-semibold">Nenhuma inscrição corresponde à busca.</p>
                    </div>
                  );
                }

                return (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 font-mono text-[9px] text-slate-400 uppercase">
                        <th className="py-2">Atleta</th>
                        <th className="py-2">Etapa</th>
                        <th className="py-2">Modalidade</th>
                        <th className="py-2 text-center">Tipo</th>
                        <th className="py-2 text-center">Origem</th>
                        <th className="py-2 text-center">Valor Inscrição</th>
                        <th className="py-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {filteredRegs.map((reg) => {
                        const isClub = Boolean(reg.registeredByUserId && reg.registeredByUserId !== reg.userId);
                        const regValue = (reg.valorPago && reg.valorPago > 0 && reg.valorPago !== 120)
                          ? reg.valorPago
                          : reg.registrationType === 'reinscrição'
                            ? (selectedChampForInscritosModal.valorReinscricao ?? selectedChampForInscritosModal.registrationFee ?? 0)
                            : isClub
                              ? (selectedChampForInscritosModal.valorInscricaoClube ?? selectedChampForInscritosModal.registrationFee ?? 0)
                              : (selectedChampForInscritosModal.valorInscricaoIndividual ?? selectedChampForInscritosModal.registrationFee ?? 0);

                        return (
                          <tr key={reg.id} className="hover:bg-slate-50/50">
                            <td className="py-3 pr-2 font-bold text-slate-800">
                              <div>{reg.athleteName}</div>
                              {reg.athleteCpf && (
                                <div className="text-[9px] font-mono font-normal text-slate-400">CPF: {reg.athleteCpf}</div>
                              )}
                            </td>
                            <td className="py-3 px-2 text-slate-500 font-semibold">{reg.stageTitle}</td>
                            <td className="py-3 px-2 text-slate-655 font-mono">{reg.modalityName}</td>
                            <td className="py-3 px-2 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[8.5px] font-extrabold uppercase ${reg.registrationType === 'reinscrição' ? 'bg-purple-100 text-purple-900 border border-purple-300' : 'bg-blue-50 text-blue-800 border border-blue-200'}`}>
                                {reg.registrationType === 'reinscrição' ? '✨ REINSCRIÇÃO' : 'PRINCIPAL'}
                              </span>
                            </td>
                            <td className="py-3 px-2 text-center">
                              <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${isClub ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>
                                {isClub ? 'CLUBE' : 'ATLETA'}
                              </span>
                            </td>
                            <td className="py-3 px-2 text-center font-bold font-mono text-emerald-600">
                              R$ {regValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3 text-center">
                              <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${reg.paymentStatus === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                {reg.paymentStatus === 'approved' ? 'HOMOLOGADA' : 'PENDENTE'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex justify-between items-center text-xs">
              <span className="text-slate-500 font-semibold">
                {(() => {
                  const allRegs = registrations.filter(r => r.championshipId === selectedChampForInscritosModal.id);
                  const totalCount = allRegs.length;
                  const totalValor = allRegs.reduce((acc, r) => {
                    const isClub = Boolean(r.registeredByUserId && r.registeredByUserId !== r.userId);
                    const val = (r.valorPago && r.valorPago > 0 && r.valorPago !== 120)
                      ? r.valorPago
                      : r.registrationType === 'reinscrição'
                        ? (selectedChampForInscritosModal.valorReinscricao ?? selectedChampForInscritosModal.registrationFee ?? 0)
                        : isClub
                          ? (selectedChampForInscritosModal.valorInscricaoClube ?? selectedChampForInscritosModal.registrationFee ?? 0)
                          : (selectedChampForInscritosModal.valorInscricaoIndividual ?? selectedChampForInscritosModal.registrationFee ?? 0);
                    return acc + val;
                  }, 0);
                  return `Total: ${totalCount} inscrição(ões) — Total Arrecadado: R$ ${totalValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                })()}
              </span>
              <button
                onClick={() => {
                  setSelectedChampForInscritosModal(null);
                  setInscritosSearchQuery('');
                }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2 rounded-xl transition cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {rankingPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm overflow-hidden shadow-2xl text-slate-800 text-left">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <Medal className="w-4 h-4 text-blue-600" />
                <h4 className="font-display font-bold text-slate-900 text-sm">Ranking em Destaque</h4>
              </div>
              <button
                onClick={() => setRankingPopup(null)}
                className="text-slate-400 hover:text-slate-650 transition cursor-pointer p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-500">
                <span className="font-bold text-slate-700">{rankingPopup.title}</span> — escolha quais colocações
                aparecem no card de ranking em destaque do feed.
                {rankingPopup.type === 'championship'
                  ? ' Vale para cada modalidade somando todas as etapas deste campeonato.'
                  : ' Vale para cada modalidade apenas nesta etapa.'}
              </p>

              <div className="grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map(pos => {
                  const checked = rankingPopupSelected.includes(pos);
                  return (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => {
                        setRankingPopupSelected(prev =>
                          checked ? prev.filter(p => p !== pos) : [...prev, pos].sort((a, b) => a - b)
                        );
                      }}
                      className={`py-2.5 rounded-xl border text-xs font-bold transition ${checked ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                      {pos}º
                    </button>
                  );
                })}
              </div>

              {rankingPopupSelected.length === 0 && (
                <p className="text-[10px] text-red-500 font-semibold">Selecione ao menos uma colocação.</p>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRankingPopup(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-semibold text-xs transition"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={rankingSaving || rankingPopupSelected.length === 0}
                  onClick={handleSaveRankingPopup}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-2.5 rounded-xl font-semibold text-xs transition"
                >
                  {rankingSaving ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      </div>

    </div>
  );
}

export function HomeTextManager({
  settings = {},
  onSaveSetting,
}: {
  settings?: { [key: string]: string };
  onSaveSetting?: (key: string, value: string) => Promise<void>;
}) {
  const [tag, setTag] = useState(settings.home_hero_tag ?? 'ESTANDE E FEDERAÇÃO DE ALTA PRECISÃO');
  const [title, setTitle] = useState(settings.home_hero_title ?? 'A Pista de Encontro dos Atletas Federados');
  const [subtitle, setSubtitle] = useState(
    settings.home_hero_subtitle ??
      'Monitore resultados de etapas em tempo real, acompanhe rankings do clube, interaja na rede social de tiro e garanta sua inscrição oficial nos principais campeonatos de tiro prático e de precisão de Brasília.'
  );
  const [btn1Text, setBtn1Text] = useState(settings.home_hero_btn1_text ?? 'Começar Agora');
  const [btn1Link, setBtn1Link] = useState(settings.home_hero_btn1_link ?? '');
  const [btn2Text, setBtn2Text] = useState(settings.home_hero_btn2_text ?? 'Ver Campeonatos');
  const [btn2Link, setBtn2Link] = useState(settings.home_hero_btn2_link ?? '#championships');

  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (settings.home_hero_tag !== undefined) setTag(settings.home_hero_tag);
    if (settings.home_hero_title !== undefined) setTitle(settings.home_hero_title);
    if (settings.home_hero_subtitle !== undefined) setSubtitle(settings.home_hero_subtitle);
    if (settings.home_hero_btn1_text !== undefined) setBtn1Text(settings.home_hero_btn1_text);
    if (settings.home_hero_btn1_link !== undefined) setBtn1Link(settings.home_hero_btn1_link);
    if (settings.home_hero_btn2_text !== undefined) setBtn2Text(settings.home_hero_btn2_text);
    if (settings.home_hero_btn2_link !== undefined) setBtn2Link(settings.home_hero_btn2_link);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveSetting) return;
    setSaving(true);
    setSuccess(false);
    try {
      await onSaveSetting('home_hero_tag', tag);
      await onSaveSetting('home_hero_title', title);
      await onSaveSetting('home_hero_subtitle', subtitle);
      await onSaveSetting('home_hero_btn1_text', btn1Text);
      await onSaveSetting('home_hero_btn1_link', btn1Link);
      await onSaveSetting('home_hero_btn2_text', btn2Text);
      await onSaveSetting('home_hero_btn2_link', btn2Link);
      setSuccess(true);
      setTimeout(() => setSuccess(false), 4000);
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Gerenciamento dos Textos da Página Inicial (Home)</h3>
          <p className="text-xs text-slate-400">Edite a insígnia, título principal, texto descritivo e botões de ação exibidos logo abaixo do banner principal.</p>
        </div>
        <FileText className="w-5 h-5 text-blue-600 animate-pulse" />
      </div>

      {success && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-xl flex items-center gap-2 text-xs font-semibold">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
          Textos da Página Inicial atualizados com sucesso no banco de dados!
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Insígnia / Tag Superior */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Insígnia / Destaque Superior (Tag)</label>
          <input
            type="text"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder="Ex: ESTANDE E FEDERAÇÃO DE ALTA PRECISÃO"
            className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl focus:border-blue-500 text-xs text-slate-800 font-semibold"
          />
        </div>

        {/* Título Principal */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Título Principal (H2)</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: A Pista de Encontro dos Atletas Federados"
            className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl focus:border-blue-500 text-xs text-slate-900 font-bold"
          />
        </div>

        {/* Texto Descritivo */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Texto Descritivo (Subtítulo)</label>
          <textarea
            rows={3}
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Ex: Monitore resultados de etapas em tempo real..."
            className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl focus:border-blue-500 text-xs text-slate-700 leading-relaxed resize-y"
          />
        </div>

        {/* Configuração de Botões */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          {/* Botão 1 */}
          <div className="bg-slate-50/70 border border-slate-200/80 p-4 rounded-xl space-y-3">
            <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-600"></span>
              Botão Principal (Ação 1)
            </h4>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Texto do Botão 1</label>
              <input
                type="text"
                value={btn1Text}
                onChange={(e) => setBtn1Text(e.target.value)}
                placeholder="Ex: Começar Agora"
                className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-semibold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Link / Destino (opcional)</label>
              <input
                type="text"
                value={btn1Link}
                onChange={(e) => setBtn1Link(e.target.value)}
                placeholder="Deixe em branco p/ abrir modal de login ou cole URL (ex: https://...)"
                className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-mono"
              />
            </div>
          </div>

          {/* Botão 2 */}
          <div className="bg-slate-50/70 border border-slate-200/80 p-4 rounded-xl space-y-3">
            <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-600"></span>
              Botão Secundário (Ação 2)
            </h4>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Texto do Botão 2</label>
              <input
                type="text"
                value={btn2Text}
                onChange={(e) => setBtn2Text(e.target.value)}
                placeholder="Ex: Ver Campeonatos"
                className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-semibold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase block">Link / Destino</label>
              <input
                type="text"
                value={btn2Link}
                onChange={(e) => setBtn2Link(e.target.value)}
                placeholder="Ex: #championships ou https://..."
                className="w-full bg-white border border-slate-200 p-2.5 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {/* Pré-visualização ao Vivo (Live Preview) */}
        <div className="space-y-2 pt-3 border-t border-slate-100">
          <label className="text-[10px] font-bold text-slate-500 uppercase block">Pré-visualização da Seção no Site Público</label>
          <div className="bg-slate-950 p-8 rounded-2xl border border-slate-800 text-center space-y-4">
            <div className="inline-flex items-center gap-1.5 bg-blue-500/10 border border-blue-500/20 px-3 py-1 rounded-full text-[10px] text-blue-400 font-bold tracking-wide uppercase">
              <Sparkles className="w-3 h-3 animate-pulse" />
              {tag || 'SEU BADGE AQUI'}
            </div>
            <h3 className="font-display font-black text-xl sm:text-2xl text-white tracking-tight">
              {title || 'Seu Título Aqui'}
            </h3>
            <p className="text-slate-400 text-xs max-w-xl mx-auto leading-relaxed">
              {subtitle || 'Seu texto descritivo aparecerá aqui.'}
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <span className="bg-gradient-to-r from-blue-600 to-sky-500 text-white font-extrabold text-[10px] px-5 py-2.5 rounded-full uppercase tracking-wider shadow">
                {btn1Text || 'Botão 1'}
              </span>
              <span className="bg-slate-900 text-slate-200 border border-slate-800 font-bold text-[10px] px-5 py-2.5 rounded-full uppercase tracking-wider">
                {btn2Text || 'Botão 2'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-3">
          <button
            type="submit"
            disabled={saving}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs px-6 py-3 rounded-xl font-bold transition shadow-lg shadow-blue-100 cursor-pointer flex items-center gap-2"
          >
            {saving ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                Salvando Alterações...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Salvar Texto Home
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

export function HomeBannersManager({ currentUser }: { currentUser: User | null }) {
  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<HomeBanner | null>(null);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [form, setForm] = useState({
    tag: 'DESTAQUE PRINCIPAL',
    subtitle: 'INSCRIÇÕES ABERTAS • COPA DE INVERNO G&G',
    title: 'Campeonato IPSC Copa de Inverno 2026',
    description: 'Prepare-se para o maior confronto de IPSC Handgun do Centro-Oeste! Pistas dinâmicas que testam velocidade, precisão e potência (DVC).',
    buttonText: 'GARANTIR MINHA VAGA',
    imageUrl: 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=1200&auto=format&fit=crop&q=80',
    linkUrl: '',
    active: true,
    displayOrder: 1,
  });

  const loadBanners = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/home-banners', {
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      const data = await res.json();
      if (data.banners) {
        setBanners(data.banners);
      }
    } catch (err) {
      console.error('Failed to load banners:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBanners();
  }, []);

  const openCreateModal = () => {
    setEditingBanner(null);
    setForm({
      tag: 'DESTAQUE PRINCIPAL',
      subtitle: 'INSCRIÇÕES ABERTAS • COPA DE INVERNO G&G',
      title: '',
      description: '',
      buttonText: 'GARANTIR MINHA VAGA',
      imageUrl: 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=1200&auto=format&fit=crop&q=80',
      linkUrl: '',
      active: true,
      displayOrder: banners.length + 1,
    });
    setErrorMsg('');
    setModalOpen(true);
  };

  const openEditModal = (b: HomeBanner) => {
    setEditingBanner(b);
    setForm({
      tag: b.tag || 'DESTAQUE PRINCIPAL',
      subtitle: b.subtitle || 'INSCRIÇÕES ABERTAS • COPA DE INVERNO G&G',
      title: b.title || '',
      description: b.description || '',
      buttonText: b.buttonText || 'GARANTIR MINHA VAGA',
      imageUrl: b.imageUrl || '',
      linkUrl: b.linkUrl || '',
      active: b.active !== false,
      displayOrder: b.displayOrder || 1,
    });
    setErrorMsg('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      setErrorMsg('Título e Descrição são obrigatórios.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const url = editingBanner ? `/api/home-banners/${editingBanner.id}` : '/api/home-banners';
      const method = editingBanner ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || ''
        },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar banner.');

      setSuccessMsg(editingBanner ? 'Banner atualizado com sucesso!' : 'Novo banner cadastrado com sucesso!');
      setTimeout(() => setSuccessMsg(''), 3000);
      setModalOpen(false);
      loadBanners();
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao salvar banner.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (b: HomeBanner) => {
    try {
      const res = await fetch(`/api/home-banners/${b.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || ''
        },
        body: JSON.stringify({ active: !b.active })
      });
      if (res.ok) {
        setSuccessMsg(`Status do banner alterado para ${!b.active ? 'Ativo' : 'Inativo'}.`);
        setTimeout(() => setSuccessMsg(''), 2500);
        loadBanners();
      }
    } catch (err) {
      console.error('Failed to toggle banner:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja realmente excluir este banner da página inicial?')) return;
    try {
      const res = await fetch(`/api/home-banners/${id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': currentUser?.id || '' }
      });
      if (res.ok) {
        setSuccessMsg('Banner excluído com sucesso.');
        setTimeout(() => setSuccessMsg(''), 2500);
        loadBanners();
      }
    } catch (err) {
      console.error('Failed to delete banner:', err);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs text-slate-800">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-4 border-b border-slate-100">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base flex items-center gap-2">
            <Globe className="w-5 h-5 text-blue-600" />
            Gerenciador de Banners da Página Inicial (Home)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Cadastre múltiplos banners para criar o carrossel em sequência exibido na capa do site público.
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition flex items-center justify-center gap-1.5 shadow-md shadow-blue-100 cursor-pointer self-start sm:self-auto"
        >
          <PlusCircle className="w-4 h-4" />
          Cadastrar Novo Banner
        </button>
      </div>

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-xl flex items-center gap-2 text-xs font-semibold">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          {successMsg}
        </div>
      )}

      {/* Banners List */}
      {loading ? (
        <div className="text-center py-12 text-slate-400 text-xs font-mono">
          Carregando banners do carrossel...
        </div>
      ) : banners.length === 0 ? (
        <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl p-6 bg-slate-50 space-y-3">
          <Globe className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-xs text-slate-500 font-semibold">Nenhum banner cadastrado para o carrossel da Home.</p>
          <button
            onClick={openCreateModal}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-lg transition"
          >
            Cadastrar Primeiro Banner
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
            <span>Banners Cadastrados ({banners.length})</span>
            <span className="text-[10px] text-slate-400 font-normal normal-case">Ordem definida pelo campo Ordem de Exibição</span>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {banners.map((b) => (
              <div
                key={b.id}
                className={`border rounded-2xl p-4 flex flex-col md:flex-row gap-4 justify-between items-start md:items-center transition ${b.active ? 'border-slate-200 bg-white hover:border-slate-300' : 'border-slate-200 bg-slate-50 opacity-70'}`}
              >
                {/* Banner Thumbnail & Info */}
                <div className="flex items-start md:items-center gap-4 min-w-0 flex-1">
                  <div className="w-28 h-20 rounded-xl overflow-hidden bg-slate-900 shrink-0 border border-slate-200 relative group">
                    <img
                      src={b.imageUrl || 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80'}
                      alt={b.title}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80';
                      }}
                    />
                    <span className="absolute top-1 left-1 bg-black/70 text-white text-[9px] font-mono px-1.5 py-0.5 rounded font-bold">
                      #{b.displayOrder}
                    </span>
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="bg-blue-100 text-blue-800 text-[9px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider">
                        {b.tag || 'DESTAQUE'}
                      </span>
                      <span className="text-[10px] text-amber-600 font-bold uppercase truncate max-w-xs">
                        {b.subtitle}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${b.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                        {b.active ? 'Ativo na Home' : 'Inativo'}
                      </span>
                    </div>

                    <h4 className="font-bold text-slate-900 text-sm truncate">{b.title}</h4>
                    <p className="text-xs text-slate-500 line-clamp-1 max-w-xl">{b.description}</p>
                    <div className="text-[10px] font-mono text-slate-400 flex items-center gap-3">
                      <span>Botão: <strong>{b.buttonText}</strong></span>
                      {b.linkUrl && <span className="truncate max-w-xs text-blue-600">Link: {b.linkUrl}</span>}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 self-end md:self-center shrink-0 border-t md:border-t-0 pt-3 md:pt-0 w-full md:w-auto justify-end">
                  <button
                    onClick={() => handleToggleActive(b)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer ${b.active ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200'}`}
                  >
                    {b.active ? 'Desativar' : 'Ativar'}
                  </button>

                  <button
                    onClick={() => openEditModal(b)}
                    className="p-2 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer border border-slate-200"
                    title="Editar Banner"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => handleDelete(b.id)}
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer border border-slate-200"
                    title="Excluir Banner"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h4 className="font-bold text-slate-900 text-sm">
                {editingBanner ? 'Editar Banner da Home' : 'Cadastrar Novo Banner da Home'}
              </h4>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600 transition cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 text-xs">
              {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Tag / Badge (Topo) *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: DESTAQUE PRINCIPAL"
                    value={form.tag}
                    onChange={(e) => setForm({ ...form, tag: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-semibold"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Subtítulo (Laranja) *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: INSCRIÇÕES ABERTAS • COPA DE INVERNO G&G"
                    value={form.subtitle}
                    onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Título Principal do Banner *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Campeonato IPSC Copa de Inverno 2026"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-bold text-sm"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Descrição Curta *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Ex: Prepare-se para o maior confronto de IPSC Handgun do Centro-Oeste! Pistas dinâmicas que testam velocidade, precisão e potência (DVC)."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-normal leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Texto do Botão de Ação *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: GARANTIR MINHA VAGA"
                    value={form.buttonText}
                    onChange={(e) => setForm({ ...form, buttonText: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">URL de Destino / Link (Opcional)</label>
                  <input
                    type="url"
                    placeholder="https://... (deixe em branco para abrir modal de inscrição)"
                    value={form.linkUrl}
                    onChange={(e) => setForm({ ...form, linkUrl: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Ordem de Exibição no Carrossel</label>
                  <input
                    type="number"
                    min={1}
                    value={form.displayOrder}
                    onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-bold"
                  />
                </div>

                <div className="flex items-center gap-3 pt-4">
                  <input
                    type="checkbox"
                    id="bannerActive"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                  />
                  <label htmlFor="bannerActive" className="font-bold text-slate-800 cursor-pointer">
                    Banner Ativo no Carrossel da Home
                  </label>
                </div>
              </div>

              {/* Image selection / Upload */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="text-[10px] font-bold text-slate-500 uppercase block">Imagem de Fundo do Banner (URL ou Upload)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="https://... (URL da imagem)"
                    value={form.imageUrl}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                    className="flex-1 bg-slate-50 border border-slate-200 p-2.5 rounded-xl outline-none focus:border-blue-500 font-mono text-[11px]"
                  />
                  <label className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-3 py-2 rounded-xl transition cursor-pointer flex items-center gap-1 shrink-0 text-xs">
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onloadend = () => {
                            setForm({ ...form, imageUrl: reader.result as string });
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                    />
                  </label>
                </div>

                {/* Preset image suggestions */}
                <div className="space-y-1 pt-1">
                  <span className="text-[10px] text-slate-400 font-semibold block">Sugestões de Galeria:</span>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {GALLERY_IMAGES.map((img) => (
                      <button
                        type="button"
                        key={img.id}
                        onClick={() => setForm({ ...form, imageUrl: img.url })}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border shrink-0 cursor-pointer transition ${form.imageUrl === img.url ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-650 hover:bg-slate-100 border-slate-200'}`}
                      >
                        {img.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Preview Box */}
                {form.imageUrl && (
                  <div className="mt-3 rounded-2xl overflow-hidden h-36 relative border border-slate-800 flex flex-col justify-end p-4 shadow-sm select-none"
                    style={{
                      backgroundImage: `linear-gradient(to right, rgba(9, 15, 29, 0.95) 30%, rgba(9, 15, 29, 0.4) 70%, rgba(9, 15, 29, 0.1)), url(${form.imageUrl})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  >
                    <div className="bg-blue-600/20 text-blue-300 text-[8px] font-black uppercase px-2 py-0.5 rounded-full self-start mb-1 border border-blue-400/30">
                      {form.tag || 'DESTAQUE'}
                    </div>
                    <span className="text-[9px] text-amber-500 font-black uppercase block truncate">{form.subtitle}</span>
                    <h5 className="font-extrabold text-white text-sm leading-tight truncate">{form.title || 'Título do Banner'}</h5>
                    <p className="text-[10px] text-slate-300 truncate">{form.description}</p>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold px-6 py-2.5 rounded-xl transition cursor-pointer shadow-md shadow-blue-100 flex items-center gap-1.5"
                >
                  {saving ? 'Salvando...' : editingBanner ? 'Atualizar Banner' : 'Cadastrar Banner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
