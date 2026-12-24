import { Club, User } from '../types';

export const USER_PROFILE_REQUIRED_FIELDS: Array<{ key: keyof User; label: string }> = [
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

export const CLUB_PROFILE_REQUIRED_FIELDS: Array<{ key: keyof Club; label: string }> = [
  { key: 'crNumber', label: 'CR do Clube' },
  { key: 'responsibleName', label: 'Nome do Responsável' },
  { key: 'phone', label: 'Telefone' },
  { key: 'email', label: 'E-mail' },
  { key: 'address', label: 'Endereço' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF / Estado' },
];

const isFilled = (value: unknown): boolean =>
  value !== null && value !== undefined && String(value).trim() !== '';

/**
 * Returns the human-readable list of required fields missing from a user's
 * profile for championship registration (aligned 1:1 with server.ts).
 */
export function getMissingProfileFields(
  user?: Partial<User> | null,
  club?: Partial<Club> | null
): string[] {
  if (!user) return [];
  if (user.role === 'club_admin' || user.role === 'master_admin') {
    if (!club) return ['Dados do Clube'];
    return CLUB_PROFILE_REQUIRED_FIELDS
      .filter(f => !isFilled(club[f.key]))
      .map(f => f.label);
  }
  return USER_PROFILE_REQUIRED_FIELDS
    .filter(f => !isFilled(user[f.key]))
    .map(f => f.label);
}
