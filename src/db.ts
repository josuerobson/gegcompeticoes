import crypto from 'crypto';
import pg from 'pg';
import { defaultUsers, defaultPosts, defaultClubs, defaultWeapons } from './data/mockData.js';
import { hashPassword } from './auth.js';
import { ensureBucket } from './storage.js';

const DEMO_PASSWORD_HASH = hashPassword('123456');

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL não está definida. Configure-a no ambiente (.env local ou variáveis do EasyPanel).');
}

// The internal EasyPanel Postgres does not support SSL connections at all, and the previous
// hostname-substring heuristic here didn't reliably detect it (the deployed container was
// crash-looping on startup with "The server does not support SSL connections"). SSL is now
// opt-in only, via DATABASE_SSL=true, instead of guessed from the connection string.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

// Força que toda conexão com o PostgreSQL utilize estritamente o fuso horário de São Paulo / Brasília (UTC-3)
pool.on('connect', (client) => {
  client.query("SET timezone = 'America/Sao_Paulo'").catch((err) => {
    console.error('Error setting timezone on client connect:', err);
  });
});

export async function initDB() {
  const client = await pool.connect();
  try {
    await client.query("SET timezone = 'America/Sao_Paulo'");
    await client.query('BEGIN');

    // Função auxiliar pra busca/filtro acento-insensível (minúsculas + sem
    // acentos), usada nas buscas ILIKE do servidor (armas, membros). Evita
    // depender da extensão `unaccent` (pode não estar disponível/permitida
    // no Postgres gerenciado) — só translate()/lower(), funciona em
    // qualquer instalação padrão. CREATE OR REPLACE é idempotente/aditivo.
    await client.query(`
      CREATE OR REPLACE FUNCTION unaccent_lower(text) RETURNS text AS $$
        SELECT translate(
          lower($1),
          'áàâãäåéèêëíìîïóòôõöúùûüçñýÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ',
          'aaaaaaeeeeiiiiooooouuuucnyAAAAAAEEEEIIIIOOOOOUUUUCNY'
        )
      $$ LANGUAGE SQL IMMUTABLE;
    `);

    // Create Tables
    await client.query(`
      CREATE TABLE IF NOT EXISTS clubs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        logo_url TEXT,
        sub_domain TEXT,
        cnpj TEXT,
        phone TEXT,
        is_premium BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TEXT NOT NULL,
        cr_number TEXT,
        responsible_name TEXT,
        email TEXT,
        cep TEXT,
        address TEXT,
        address_number TEXT,
        complement TEXT,
        neighborhood TEXT,
        city TEXT,
        state TEXT
      );
    `);

    // Defensive column backfill: this table may already exist from an earlier schema
    // version (CREATE TABLE IF NOT EXISTS above won't add missing columns to it).
    await client.query(`
      ALTER TABLE clubs
        ADD COLUMN IF NOT EXISTS cr_number TEXT,
        ADD COLUMN IF NOT EXISTS responsible_name TEXT,
        ADD COLUMN IF NOT EXISTS email TEXT,
        ADD COLUMN IF NOT EXISTS cep TEXT,
        ADD COLUMN IF NOT EXISTS address TEXT,
        ADD COLUMN IF NOT EXISTS address_number TEXT,
        ADD COLUMN IF NOT EXISTS complement TEXT,
        ADD COLUMN IF NOT EXISTS neighborhood TEXT,
        ADD COLUMN IF NOT EXISTS city TEXT,
        ADD COLUMN IF NOT EXISTS state TEXT,
        ADD COLUMN IF NOT EXISTS doc_cnpj_key TEXT,
        ADD COLUMN IF NOT EXISTS doc_cr_key TEXT,
        ADD COLUMN IF NOT EXISTS doc_alvara_key TEXT,
        ADD COLUMN IF NOT EXISTS parent_club_id TEXT REFERENCES clubs(id);
    `);

    // Campos trazidos da importação do sistema legado (multicadastro).
    // legacy_id permite reprocessar a importação sem duplicar registros.
    await client.query(`
      ALTER TABLE clubs
        ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE,
        ADD COLUMN IF NOT EXISTS cell_phone TEXT,
        ADD COLUMN IF NOT EXISTS cr_validity TEXT,
        ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE;
    `);

    // Vencimento da anuidade do próprio clube (distinto da anuidade individual
    // de cada atleta, controlada por annuity_plan_id em users). TEXT (não DATE)
    // para seguir o mesmo padrão de cr_validity e evitar conversão de fuso
    // horário do node-postgres em cima de um objeto Date.
    await client.query(`
      ALTER TABLE clubs
                ADD COLUMN IF NOT EXISTS annuity_due_date TEXT,
        ADD COLUMN IF NOT EXISTS fantasy_name TEXT,
        ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS checkin_radius_meters INT DEFAULT 500;
    `);

    // Multi-tenancy: every club (except the master itself) belongs to a "parent" tenant —
    // the club it registered under, or the club whose admin created it. Existing rows
    // predate this column, so they backfill to the master club (today's implicit default).
    await client.query(`
      UPDATE clubs SET parent_club_id = 'club_aranas' WHERE parent_club_id IS NULL AND id != 'club_aranas';
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        username TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        avatar_url TEXT NOT NULL,
        bio TEXT NOT NULL,
        cr_number TEXT,
        is_club_member BOOLEAN NOT NULL DEFAULT TRUE,
        member_since TEXT,
        role TEXT NOT NULL CHECK (role IN ('admin', 'master_admin', 'club_admin', 'member')),
        has_paid_signature BOOLEAN NOT NULL DEFAULT FALSE,
        signature_expiry TEXT,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        is_profile_complete BOOLEAN NOT NULL DEFAULT FALSE,
        cpf TEXT,
        rg TEXT,
        phone TEXT,
        password_hash TEXT,
        birth_date TEXT,
        sex TEXT,
        rg_issuer TEXT,
        rg_issue_date TEXT,
        father_name TEXT,
        mother_name TEXT,
        cr_validity TEXT,
        military_region TEXT,
        nationality TEXT,
        cep TEXT,
        address TEXT,
        address_number TEXT,
        complement TEXT,
        neighborhood TEXT,
        city TEXT,
        state TEXT,
        guia_transito_expiry TEXT
      );
    `);

    // Defensive column backfill: this table may already exist from an earlier schema
    // version (CREATE TABLE IF NOT EXISTS above won't add missing columns to it) — this
    // is exactly what broke the password_hash backfill against production.
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS is_profile_complete BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS cpf TEXT,
        ADD COLUMN IF NOT EXISTS rg TEXT,
        ADD COLUMN IF NOT EXISTS phone TEXT,
        ADD COLUMN IF NOT EXISTS password_hash TEXT,
        ADD COLUMN IF NOT EXISTS birth_date TEXT,
        ADD COLUMN IF NOT EXISTS sex TEXT,
        ADD COLUMN IF NOT EXISTS rg_issuer TEXT,
        ADD COLUMN IF NOT EXISTS rg_issue_date TEXT,
        ADD COLUMN IF NOT EXISTS father_name TEXT,
        ADD COLUMN IF NOT EXISTS mother_name TEXT,
        ADD COLUMN IF NOT EXISTS cr_validity TEXT,
        ADD COLUMN IF NOT EXISTS military_region TEXT,
        ADD COLUMN IF NOT EXISTS nationality TEXT,
        ADD COLUMN IF NOT EXISTS cep TEXT,
        ADD COLUMN IF NOT EXISTS address TEXT,
        ADD COLUMN IF NOT EXISTS address_number TEXT,
        ADD COLUMN IF NOT EXISTS complement TEXT,
        ADD COLUMN IF NOT EXISTS neighborhood TEXT,
        ADD COLUMN IF NOT EXISTS city TEXT,
        ADD COLUMN IF NOT EXISTS state TEXT,
        ADD COLUMN IF NOT EXISTS signature_expiry TEXT,
        ADD COLUMN IF NOT EXISTS guia_transito_expiry TEXT,
        ADD COLUMN IF NOT EXISTS doc_rg_cnh_key TEXT,
        ADD COLUMN IF NOT EXISTS doc_cr_key TEXT,
        ADD COLUMN IF NOT EXISTS doc_declaracao_key TEXT;
    `);

    // Campos trazidos da importação do sistema legado (multicadastro).
    // legacy_id permite reprocessar a importação sem duplicar registros.
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE,
        ADD COLUMN IF NOT EXISTS cell_phone TEXT,
        ADD COLUMN IF NOT EXISTS affiliation_type TEXT,
        ADD COLUMN IF NOT EXISTS book_number TEXT,
        ADD COLUMN IF NOT EXISTS is_active BOOLEAN,
        ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE;
    `);

    // CAC (Caçador, Atirador, Colecionador): atleta declara no cadastro se é
    // CAC; só então CR/Validade CR/Região Militar/documentos de CR fazem
    // sentido (quem não é CAC não tem esses dados). club_affiliation_date é
    // a data declarada de filiação ao clube para fins da Declaração de
    // Filiação — diferente de member_since, que é a data de criação da
    // conta no sistema, não editável pelo atleta.
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS is_cac BOOLEAN,
        ADD COLUMN IF NOT EXISTS club_affiliation_date TEXT;
    `);

    // The role CHECK constraint on a pre-existing users table may still be the old
    // admin/member-only version — replace it so master_admin/club_admin are accepted.
    await client.query(`
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
      ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'master_admin', 'club_admin', 'member'));
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS follows (
        follower_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        following_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (follower_id, following_id)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS modalities (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        discipline TEXT,
        target_preview TEXT,
        series_count INTEGER,
        shots_per_series INTEGER,
        time_per_series_minutes INTEGER,
        evaluation_type TEXT CHECK (evaluation_type IN ('pontuacao', 'pontuacao_tempo', 'tempo'))
      );
    `);

    // Defensive column backfill: this table may already exist from an earlier schema
    // version (CREATE TABLE IF NOT EXISTS above won't add missing columns to it).
    // discipline was originally NOT NULL but the real "Cadastrar Modalidades" form
    // (per legacy system spec) has no category field, so it's now optional/unused.
    await client.query(`
      ALTER TABLE modalities
        ADD COLUMN IF NOT EXISTS series_count INTEGER,
        ADD COLUMN IF NOT EXISTS shots_per_series INTEGER,
        ADD COLUMN IF NOT EXISTS time_per_series_minutes INTEGER,
        ADD COLUMN IF NOT EXISTS evaluation_type TEXT,
        ADD COLUMN IF NOT EXISTS club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        ALTER COLUMN discipline DROP NOT NULL;
    `);

    // Multi-tenancy: modalities are per-club and start empty for every new tenant.
    // Pre-existing modalities predate this column — they belonged to the single shared
    // platform, which going forward is the master club's own tenant space.
    await client.query(`
      UPDATE modalities SET club_id = 'club_aranas' WHERE club_id IS NULL;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS championships (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        registration_fee DOUBLE PRECISION NOT NULL,
        modalities JSONB NOT NULL,
        stages_count INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'open', 'completed')),
        banner_url TEXT NOT NULL,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        type TEXT NOT NULL DEFAULT 'individual' CHECK (type IN ('individual', 'clube'))
      );
    `);

    // Defensive column backfill: this table may already exist from an earlier schema
    // version (CREATE TABLE IF NOT EXISTS above won't add missing columns to it).
    await client.query(`
      ALTER TABLE championships
        ADD COLUMN IF NOT EXISTS club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'individual';
    `);

    // Multi-tenancy: club_id on championships doubles as the owning tenant.
    // Pre-existing championships predate this column — they belonged to the
    // single shared platform, which going forward is the master club's tenant.
    await client.query(`
      UPDATE championships SET club_id = 'club_aranas' WHERE club_id IS NULL;
    `);

    // Cadastro completo de campeonato (legacy system parity): documents, PIX,
    // registration pricing, revenue/prize percentage splits and medal thresholds.
    // All additive/optional so existing championships keep working untouched.
    await client.query(`
      ALTER TABLE championships
        ADD COLUMN IF NOT EXISTS regulamento_key TEXT,
        ADD COLUMN IF NOT EXISTS sumula_key TEXT,
        ADD COLUMN IF NOT EXISTS valor_x DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS valor_inscricao_clube DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS valor_inscricao_individual DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_clube DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS valor_reinscricao DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS tipo_pix TEXT,
        ADD COLUMN IF NOT EXISTS chave_pix TEXT,
        ADD COLUMN IF NOT EXISTS nome_exibido_pix TEXT,
        ADD COLUMN IF NOT EXISTS whatsapp_comprovante TEXT,
        ADD COLUMN IF NOT EXISTS formato_pagamento TEXT,
        ADD COLUMN IF NOT EXISTS limite_equipes_clube INTEGER,
        ADD COLUMN IF NOT EXISTS qtd_atletas_por_equipe INTEGER,
        ADD COLUMN IF NOT EXISTS formato_insercao TEXT,
        ADD COLUMN IF NOT EXISTS alcance_campeonato TEXT,
        ADD COLUMN IF NOT EXISTS nivel_campeonato INTEGER,
        ADD COLUMN IF NOT EXISTS percentual_tributos DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_organizacao DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_clubes DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_premiacao_atleta DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_premiacao_clube DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_premiacao_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS premiacao_adicional_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS qtd_etapas_consideradas INTEGER,
        ADD COLUMN IF NOT EXISTS qtd_piores_descartar INTEGER,
        ADD COLUMN IF NOT EXISTS qtd_melhores_descartar INTEGER,
        ADD COLUMN IF NOT EXISTS percentual_pos1_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos2_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos3_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos4_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos5_todas_etapas DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_ouro DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_prata DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_bronze DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos1_medalha DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos2_medalha DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos3_medalha DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos4_medalha DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS percentual_pos5_medalha DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS pontuacao_minima_atleta_ouro DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS pontuacao_minima_atleta_prata DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS pontuacao_minima_atleta_bronze DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS pontuacao_minima_equipe_ouro DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS pontuacao_minima_equipe_prata DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS pontuacao_minima_equipe_bronze DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS ordem_exibicao INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS aberto_outros_clubes TEXT DEFAULT 'sim',
        ADD COLUMN IF NOT EXISTS ranking_enabled BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS ranking_positions TEXT;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS club_templates (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        template_type TEXT NOT NULL,
        background_url TEXT,
        body_template TEXT,
        layout_config JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(club_id, template_type)
      );
    `);

    // Database performance optimization indexes & additive schema migrations
    await client.query(`
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS shared_post TEXT;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS shares_count INT DEFAULT 0;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS views_count INT DEFAULT 0;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS is_private BOOLEAN DEFAULT FALSE;
      CREATE INDEX IF NOT EXISTS idx_likes_post_id ON likes(post_id);
      CREATE INDEX IF NOT EXISTS idx_comments_post_id ON comments(post_id);
      CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
      CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
      CREATE INDEX IF NOT EXISTS idx_registrations_user ON registrations(user_id);
      CREATE INDEX IF NOT EXISTS idx_registrations_championship ON registrations(championship_id);
      CREATE INDEX IF NOT EXISTS idx_stage_scores_championship ON stage_scores(championship_id);
      CREATE INDEX IF NOT EXISTS idx_stage_scores_registration ON stage_scores(registration_id);
      CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id);
      CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
    `);

    // Índices adicionados após análise de performance: getVisibleClubIds() roda em
    // quase toda rota autenticada (filtra por club_id/parent_club_id), o middleware
    // de tenant resolve por sub_domain em toda requisição, e login/checagem de CPF
    // único usa regexp_replace(cpf,...) — que só usa índice se ele for sobre a
    // mesma expressão (índice funcional), não sobre a coluna cpf pura.
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_clubs_sub_domain ON clubs(sub_domain);
      CREATE INDEX IF NOT EXISTS idx_clubs_parent_club_id ON clubs(parent_club_id);
      CREATE INDEX IF NOT EXISTS idx_users_club_id ON users(club_id);
      CREATE INDEX IF NOT EXISTS idx_users_cpf_digits ON users ((regexp_replace(cpf, '[^0-9]', '', 'g')));
      CREATE INDEX IF NOT EXISTS idx_stage_scores_user_id ON stage_scores(user_id);
      CREATE INDEX IF NOT EXISTS idx_registrations_stage ON registrations(stage_id);
      CREATE INDEX IF NOT EXISTS idx_registrations_modality ON registrations(modality_id);
      CREATE INDEX IF NOT EXISTS idx_stages_championship ON stages(championship_id);
      CREATE INDEX IF NOT EXISTS idx_weapons_owner ON weapons(owner_id);
    `);

    // Check-in no clube: presenca do atleta no estande com geolocalizacao e biometria facial.
    // Criado antes de trainings e registrations para suportar constraints FK REFERENCES club_checkins(id).
    await client.query(`
      CREATE TABLE IF NOT EXISTS club_checkins (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        checkin_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        latitude NUMERIC(10, 7),
        longitude NUMERIC(10, 7),
        accuracy_meters NUMERIC(10, 2),
        distance_to_club_meters NUMERIC(10, 2),
        is_within_radius BOOLEAN DEFAULT TRUE,
        facial_match_score NUMERIC(5, 2),
        facial_match_status TEXT DEFAULT 'confirmed',
        facial_notes TEXT,
        photo_data TEXT,
        status TEXT DEFAULT 'pendente',
        checkout_at TIMESTAMPTZ,
        checkout_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        checkout_notes TEXT,
        duration_minutes INT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_club_checkins_user_id ON club_checkins(user_id);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_club_id ON club_checkins(club_id);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_checkin_at ON club_checkins(checkin_at DESC);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_checkout_at ON club_checkins(checkout_at);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS trainings (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT,
        date_time TEXT NOT NULL,
        weapon_id TEXT REFERENCES weapons(id) ON DELETE SET NULL,
        weapon_name TEXT NOT NULL,
        weapon_caliber TEXT,
        weapon_owner_type TEXT NOT NULL DEFAULT 'propria',
        total_shots INT NOT NULL DEFAULT 0,
        own_ammo_shots INT NOT NULL DEFAULT 0,
        club_ammo_shots INT NOT NULL DEFAULT 0,
        modality TEXT,
        score INT DEFAULT 0,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_trainings_user_id ON trainings(user_id);
      CREATE INDEX IF NOT EXISTS idx_trainings_club_id ON trainings(club_id);
      ALTER TABLE trainings ADD COLUMN IF NOT EXISTS checkin_id TEXT REFERENCES club_checkins(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_trainings_checkin_id ON trainings(checkin_id);
      ALTER TABLE trainings
        ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pendente',
        ADD COLUMN IF NOT EXISTS validated_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS validated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS validation_notes TEXT,
        ADD COLUMN IF NOT EXISTS departure_time TEXT,
        ADD COLUMN IF NOT EXISTS duration_minutes INT;
      CREATE INDEX IF NOT EXISTS idx_trainings_status ON trainings(status);

      -- Regra oficial: Somente treinamentos com data superior a 01/10/2026 necessitam de validação.
      -- Treinamentos anteriores a 01/10/2026 são automaticamente dispensados e marcados como aprovados.
      UPDATE trainings
      SET status = 'aprovado',
          validated_at = COALESCE(validated_at, CURRENT_TIMESTAMP),
          validation_notes = COALESCE(validation_notes, 'Dispensa de validação - registro com data até 01/10/2026')
      WHERE status = 'pendente'
        AND (SUBSTRING(date_time FROM 1 FOR 10) <= '2026-10-01' OR date_time IS NULL);

      -- Correção de fuso horário: Treinamentos recentes gravados com hora 22:xx ou 23:xx
      -- devido ao fuso UTC (+3h) são ajustados para o horário real de funcionamento do estande (-3h)
      UPDATE trainings
      SET date_time = to_char(
            (
              CASE 
                WHEN date_time LIKE '%T%' THEN date_time::timestamp
                ELSE (date_time || ':00')::timestamp
              END
            ) - INTERVAL '3 hours',
            'YYYY-MM-DD"T"HH24:MI'
          )
      WHERE (date_time LIKE '%T22:%' OR date_time LIKE '%T23:%' OR date_time LIKE '% 22:%' OR date_time LIKE '% 23:%')
        AND (SUBSTRING(date_time FROM 1 FOR 10) >= '2026-10-01');
    `);

    // Sanitize championships.modalities JSONB array: remove any deleted/orphaned modality IDs
    await client.query(`
      DO $$
      DECLARE
          champ RECORD;
          m_elem text;
          new_mods jsonb;
          mod_exists boolean;
      BEGIN
          FOR champ IN SELECT id, modalities FROM championships WHERE jsonb_typeof(modalities) = 'array' LOOP
              new_mods := '[]'::jsonb;
              FOR m_elem IN SELECT jsonb_array_elements_text(champ.modalities) LOOP
                  SELECT EXISTS (
                      SELECT 1 FROM modalities WHERE id = m_elem OR name = m_elem
                  ) INTO mod_exists;
                  
                  IF mod_exists THEN
                      new_mods := new_mods || to_jsonb(m_elem);
                  END IF;
              END LOOP;
              
              UPDATE championships SET modalities = new_mods WHERE id = champ.id;
          END LOOP;
      END $$;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS stages (
        id TEXT PRIMARY KEY,
        championship_id TEXT REFERENCES championships(id) ON DELETE CASCADE,
        stage_num INTEGER NOT NULL,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        regulations_file TEXT,
        scorecard_file TEXT
      );
    `);

    // Cadastro completo de etapas (legacy system parity) — additive/optional so
    // any pre-existing stage rows keep working untouched.
    await client.query(`
      ALTER TABLE stages
        ADD COLUMN IF NOT EXISTS description TEXT,
        ADD COLUMN IF NOT EXISTS end_date TEXT,
        ADD COLUMN IF NOT EXISTS sexo TEXT DEFAULT 'masculino',
        ADD COLUMN IF NOT EXISTS homologar_resultado TEXT DEFAULT 'nao',
        ADD COLUMN IF NOT EXISTS aberto_para_resultados TEXT DEFAULT 'sim',
        ADD COLUMN IF NOT EXISTS gerar_certificados TEXT DEFAULT 'sim',
        ADD COLUMN IF NOT EXISTS fator_multiplicacao_resultados DOUBLE PRECISION DEFAULT 1.00,
        ADD COLUMN IF NOT EXISTS exibir_inscritos_pagina_inicial TEXT DEFAULT 'sim',
        ADD COLUMN IF NOT EXISTS incluir_na_soma_pagina_inicial TEXT DEFAULT 'sim',
        ADD COLUMN IF NOT EXISTS ranking_enabled BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS ranking_positions TEXT;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS weapons (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        manufacturer TEXT NOT NULL,
        model TEXT NOT NULL,
        caliber TEXT NOT NULL,
        serial_number TEXT NOT NULL,
        weapon_type TEXT NOT NULL,
        weapon_number TEXT,
        sigma_number TEXT,
        class TEXT,
        permission_status TEXT
      );
    `);

    // Defensive column backfill: this table may already exist from an earlier schema
    // version (CREATE TABLE IF NOT EXISTS above won't add missing columns to it).
    await client.query(`
      ALTER TABLE weapons
        ADD COLUMN IF NOT EXISTS weapon_number TEXT,
        ADD COLUMN IF NOT EXISTS sigma_number TEXT,
        ADD COLUMN IF NOT EXISTS class TEXT,
        ADD COLUMN IF NOT EXISTS permission_status TEXT;
    `);

    // Cadastro completo de armas (legacy system parity): "Tipo de arma" isn't
    // part of the real form, so it's now optional; "Arma é" (Sigma/Sinarm) is new.
    await client.query(`
      ALTER TABLE weapons
        ALTER COLUMN weapon_type DROP NOT NULL,
        ALTER COLUMN owner_id DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS registry_system TEXT,
        ADD COLUMN IF NOT EXISTS owner_type TEXT DEFAULT 'pendente';
    `);

    // Novas colunas de controle: CPF do atleta proprietario, Vencimento da GT, Clube e Tipo de Propriedade
    await client.query(`
      ALTER TABLE weapons
        ADD COLUMN IF NOT EXISTS owner_cpf TEXT,
        ADD COLUMN IF NOT EXISTS gt_expiration_date TEXT,
        ADD COLUMN IF NOT EXISTS club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_weapons_owner_cpf ON weapons(owner_cpf);
      CREATE INDEX IF NOT EXISTS idx_weapons_club_id ON weapons(club_id);
      CREATE INDEX IF NOT EXISTS idx_weapons_owner_type ON weapons(owner_type);
    `);

    // Backfill defensivo e correcao de status de atribuicao:
    // 1) Armas com CPF registrado sao armas de atletas
    await client.query(`
      UPDATE weapons w
      SET owner_cpf = u.cpf,
          club_id = COALESCE(w.club_id, u.club_id),
          owner_type = 'atleta'
      FROM users u
      WHERE w.owner_id = u.id AND w.owner_cpf IS NULL;

      UPDATE weapons
      SET owner_type = 'atleta'
      WHERE owner_cpf IS NOT NULL AND owner_cpf != '' AND (owner_type IS NULL OR owner_type = 'pendente');
    `);

    // 2) Armas legadas sem CPF ou sem apontamento manual NAO podem ser vinculadas
    // automaticamente a nenhum clube (nem club_aranas). Devem ficar como 'pendente' e club_id = NULL.
    await client.query(`
      UPDATE weapons
      SET owner_type = 'pendente',
          club_id = NULL,
          owner_id = NULL
      WHERE (owner_cpf IS NULL OR owner_cpf = '')
        AND (owner_type IS NULL OR owner_type = 'pendente' OR (owner_id = 'club_aranas' AND legacy_id IS NOT NULL));
    `);

    // Managed dropdown lists for the weapon form (Classe, Modelo, Calibre,
    // Fabricante, Arma é, Status de permissão) — only master_admin can add/edit/
    // remove items (see requireMasterAdmin in server.ts); club admins just pick
    // from whatever exists when registering a weapon.
    await client.query(`
      CREATE TABLE IF NOT EXISTS weapon_lookup_options (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('classe', 'modelo', 'calibre', 'fabricante', 'tipo_arma', 'permissao_arma')),
        label TEXT NOT NULL,
        created_at TEXT NOT NULL,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE
      );
    `);

    // Multi-tenancy: the weapon catalog is per-club (cloned from the master club into
    // every newly-activated tenant, then edited independently — see the activation
    // endpoint in server.ts). Backfill pre-existing rows to the master club.
    await client.query(`
      ALTER TABLE weapon_lookup_options ADD COLUMN IF NOT EXISTS club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE;
      UPDATE weapon_lookup_options SET club_id = 'club_aranas' WHERE club_id IS NULL;
      DROP INDEX IF EXISTS weapon_lookup_options_kind_label_idx;
      CREATE UNIQUE INDEX IF NOT EXISTS weapon_lookup_options_club_kind_label_idx ON weapon_lookup_options (club_id, kind, label);
    `);

    const weaponLookupCountRes = await client.query('SELECT COUNT(*)::int as count FROM weapon_lookup_options');
    if (weaponLookupCountRes.rows[0].count === 0) {
      const seedLookups: { kind: string; label: string }[] = [
        ...['Espingarda', 'Pistola', 'Revólver', 'Carabina / Rifle / Fuzil', 'Carabina de Pressão'].map(label => ({ kind: 'classe', label })),
        ...['Sigma', 'Sinarm'].map(label => ({ kind: 'tipo_arma', label })),
        ...['Permitida', 'Restrita'].map(label => ({ kind: 'permissao_arma', label })),
        ...['380 Auto', '9mm', '38 SPL', '454', '40 S&W', '12', '44 Mag', '22', '22 LR', '308', '45 ACP', '357 Mag', '22 Magnum', '5.56', '7.62', '44 S&W', '5.5', '4.5', '6.0', '38TPC', '6.35', '32', '38TCP'].map(label => ({ kind: 'calibre', label })),
        ...['IMBEL', 'TAURUS', 'BOITO', 'ROSSI', 'CBC', 'GLOCK', 'Sig Sauer', 'Arex', 'Ceska Zbrojovka CZ', 'Stoeger', 'Smith & Wesson', 'MARLIN', 'IWI', 'Beretta', 'BRIGADE', 'WALTHER', 'ZASTAVA ARMS', 'SPRINGFIELD', 'BERSA', 'Browning', 'Fire Eagle'].map(label => ({ kind: 'fabricante', label })),
        ...[
          'RT 889', 'G17', 'G19', 'GC MD2', 'GC MD7', 'GC MD1', 'PT 838', 'PT 845', 'PT 92 INOX', 'CZ O 07 Kadet',
          'TH 380', 'TS 9', 'PT 92', 'RT 357H', 'RT454 8 3/8', 'CZ 75 SP 01 Shadow', 'RT 88', 'RT 85', 'RT 85S', 'CZ O 09 KUG',
          'RT 82S', 'RT 838', 'RT 856', 'RT 817', 'G43X', 'PT 917C', 'P320 M17 Coyote', 'SC MD1', 'G2C', 'G3 TORO',
          'G3C', 'GX4', 'PT100', 'PT1911 Clássica', 'PT1911 Government', 'PT1911 Tatical', 'TH 40', 'TH 9', 'TX 22', 'TC MD6',
          'Arex Delta', 'Arex Delta Gen 2 FDE', 'Arex Delta M Gen 2', 'Arex Delta L Gen 2', 'Arex Delta L Gen 2 FDE', 'Arex ZERO 1 C', 'Arex ZERO 1 Gen 2 C', 'P320 Compacto Nitron', 'P320 Compacto Coyote',
          'CT40', 'CTT 9mm', 'G21', 'PUMP', 'Puma 20', '8021', 'CZ 75 CZechmate', 'Rifle 8122 BOLT ACTION', 'Rifle 7022', 'Fuzil 308',
          'P365 XL', 'PT1911 Officer', 'PUMA 24', 'CZ Shedow 2 OR', 'CZ Shedow 2 SA', 'CZ Shedow 2', 'CZ 75 Orange', 'CZ Shedow 2 Orange', 'CZ Shedow 2 Urban Grey', 'Revólver 38 6 Tiros',
          'CZ O 07 Kadet Urban Grey', 'P365 SAS', 'PT 59', 'PT 58', 'GC MD6', '605', 'M911 A1', 'T4', 'Tatical 7022', 'P365XL',
          'TH 9 C', 'TX22', 'PT 59S', '7022 0X MED', 'RT 627', '7022 WAY', 'DELTA NEW FRAME', 'PUMP MILITARY 3.0', 'TR 886', 'THC9',
          '7022 Tactical', 'RT 605', 'G 3', 'TH40C', 'PT138', 'MD1', 'PT 938', 'RT 608', 'STR-9', 'SW/WD9 VE CAPACITY',
          '8122', 'MD2 A2', 'Golden 39AS', '8022', 'G25', 'Jericho', 'CZ1', 'RT66', 'Rex1S', 'DIONE',
          '941', 'APX', 'REX ZERO 1', 'BMF9', 'P320 XFULL', 'P22', '457 LUX', 'MD5', 'MP22', 'MP17',
          '7022 Delta', 'PT809C', 'XD-M ELITE', 'G22', 'ERA2001', 'GES M B H', 'THUNDER', '457 Premium', 'Special Streel', 'RT8566',
          'RIO BRAVO', 'MOD. 5', 'Revólver', 'RT856', 'GX4 CARRY', 'F F 914', 'TCP 38'
        ].map(label => ({ kind: 'modelo', label })),
      ];
      let seedIdx = 0;
      for (const item of seedLookups) {
        seedIdx += 1;
        await client.query(
          `INSERT INTO weapon_lookup_options (id, kind, label, created_at, club_id) VALUES ($1, $2, $3, $4, 'club_aranas') ON CONFLICT (club_id, kind, label) DO NOTHING`,
          [`wlo_${item.kind}_${seedIdx}`, item.kind, item.label, new Date().toISOString().split('T')[0]]
        );
      }
      console.log(`Seeded ${seedLookups.length} weapon lookup option(s).`);
    }

    // =========================================================================
    // MÓDULO DE MUNIÇÕES (Entrada NF, Estoque/Recarga, Ponta/Reciclado, Alocar)
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS ammo_caliber_stocks (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        initial_stock INT NOT NULL DEFAULT 0,
        has_initial_stock_set BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT ammo_caliber_stocks_club_caliber_unique UNIQUE (club_id, caliber)
      );

      CREATE TABLE IF NOT EXISTS ammo_invoices (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        invoice_number TEXT,
        supplier TEXT,
        date TEXT NOT NULL,
        total_amount DOUBLE PRECISION DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_invoice_items (
        id TEXT PRIMARY KEY,
        invoice_id TEXT REFERENCES ammo_invoices(id) ON DELETE CASCADE,
        product_type TEXT NOT NULL,
        caliber TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        unit_price DOUBLE PRECISION DEFAULT 0,
        total_price DOUBLE PRECISION DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ammo_productions (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        quantity INT NOT NULL DEFAULT 0,
        date TEXT NOT NULL,
        caliber TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_recycled (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        quantity INT NOT NULL DEFAULT 0,
        date TEXT NOT NULL,
        caliber TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_athlete_allocations (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_athlete_allocation_items (
        id TEXT PRIMARY KEY,
        allocation_id TEXT REFERENCES ammo_athlete_allocations(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ammo_athlete_balances (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        balance INT NOT NULL DEFAULT 0,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT ammo_athlete_balances_user_caliber_unique UNIQUE (user_id, caliber)
      );

      -- Saldo unificado (independente de calibre) e isolado por clube para cada atleta.
      -- O saldo nunca fica negativo (mínimo 0).
      CREATE TABLE IF NOT EXISTS ammo_athlete_club_balances (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        balance INT NOT NULL DEFAULT 0,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT ammo_athlete_club_balances_user_club_unique UNIQUE (user_id, club_id)
      );
      CREATE INDEX IF NOT EXISTS idx_ammo_athlete_club_balances_user ON ammo_athlete_club_balances(user_id);
      CREATE INDEX IF NOT EXISTS idx_ammo_athlete_club_balances_club ON ammo_athlete_club_balances(club_id);
      CREATE INDEX IF NOT EXISTS idx_ammo_athlete_allocations_user_club ON ammo_athlete_allocations(user_id, club_id);
      CREATE INDEX IF NOT EXISTS idx_trainings_user_club ON trainings(user_id, club_id);

      -- Additive migrations for unit of measure, unified allocations, exact ammo deductions, and club ammo type (nova vs recarga)
      ALTER TABLE ammo_invoice_items ADD COLUMN IF NOT EXISTS unit_measure TEXT DEFAULT 'un';
      ALTER TABLE ammo_athlete_allocations ADD COLUMN IF NOT EXISTS quantity INT NOT NULL DEFAULT 0;
      ALTER TABLE trainings ADD COLUMN IF NOT EXISTS club_ammo_type TEXT DEFAULT 'recarga';
      ALTER TABLE trainings ADD COLUMN IF NOT EXISTS ammo_deducted INT NOT NULL DEFAULT 0;
      -- Treino oculto pelo gestor: some da habitualidade e dos relatórios do atleta, mas continua no histórico geral do admin.
      ALTER TABLE trainings ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE registrations ADD COLUMN IF NOT EXISTS club_ammo_type TEXT DEFAULT 'recarga';
      ALTER TABLE registrations ADD COLUMN IF NOT EXISTS ammo_deducted INT NOT NULL DEFAULT 0;
      ALTER TABLE stage_scores ADD COLUMN IF NOT EXISTS club_ammo_type TEXT DEFAULT 'recarga';

      -- Annuity Plans (Planos de Anuidade) table
      CREATE TABLE IF NOT EXISTS annuity_plans (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        price NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        description TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE users ADD COLUMN IF NOT EXISTS annuity_plan_id TEXT REFERENCES annuity_plans(id) ON DELETE SET NULL;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS registrations (
        id TEXT PRIMARY KEY,
        championship_id TEXT REFERENCES championships(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        modality_id TEXT REFERENCES modalities(id),
        stage_id TEXT REFERENCES stages(id),
        weapon_id TEXT REFERENCES weapons(id),
        cr_number TEXT NOT NULL,
        payment_method TEXT NOT NULL CHECK (payment_method IN ('pix', 'credit_card')),
        payment_status TEXT NOT NULL CHECK (payment_status IN ('pending', 'approved')),
        completion_status TEXT NOT NULL DEFAULT 'pending' CHECK (completion_status IN ('pending', 'completed')),
        registered_at TEXT NOT NULL,
        approved_at TEXT,
        tx_id TEXT,
        score_details JSONB,
        total_points INTEGER,
        idsc_total_seconds DOUBLE PRECISION,
        disqualified BOOLEAN NOT NULL DEFAULT FALSE,
        penalty INTEGER NOT NULL DEFAULT 0
      );
    `);

    // Defensive backfill: this table may already exist from an earlier schema version
    // (CREATE TABLE IF NOT EXISTS above won't add missing columns to it).
    await client.query(`
      ALTER TABLE registrations
        ADD COLUMN IF NOT EXISTS checkin_id TEXT REFERENCES club_checkins(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_registrations_checkin_id ON registrations(checkin_id);
      ALTER TABLE registrations
        ADD COLUMN IF NOT EXISTS modality_id TEXT REFERENCES modalities(id),
        ADD COLUMN IF NOT EXISTS stage_id TEXT REFERENCES stages(id),
        ADD COLUMN IF NOT EXISTS weapon_id TEXT REFERENCES weapons(id),
        ADD COLUMN IF NOT EXISTS completion_status TEXT NOT NULL DEFAULT 'pending',
        ADD COLUMN IF NOT EXISTS score_details JSONB,
        ADD COLUMN IF NOT EXISTS total_points INTEGER,
        ADD COLUMN IF NOT EXISTS idsc_total_seconds DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS disqualified BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS penalty INTEGER NOT NULL DEFAULT 0;
    `);

    // Legacy system parity (inscricao_modalidades): full score breakdown, IDSC fields,
    // execution date/time, per-series JSON, and registration tracking.
    // All additive — existing registrations keep working untouched.
    await client.query(`
      ALTER TABLE registrations
        -- Who performed the registration (the athlete themselves or a club admin)
        ADD COLUMN IF NOT EXISTS registered_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        -- 'normal' (first time) or 'reinscrição' (re-entry, lower fee)
        ADD COLUMN IF NOT EXISTS registration_type TEXT DEFAULT 'normal',
        -- Payment details for import compatibility
        ADD COLUMN IF NOT EXISTS valor_pago DECIMAL(10,2),
        ADD COLUMN IF NOT EXISTS data_pagamento TEXT,
        -- Best series scores per target zone (mirrors legacy p0..p10, x columns)
        ADD COLUMN IF NOT EXISTS score_x INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p10 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p9 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p8 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p7 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p6 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p5 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p4 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p3 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p2 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p1 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS score_p0 INTEGER DEFAULT 0,
        -- IDSC-specific fields (speed/dynamic shooting disciplines)
        ADD COLUMN IF NOT EXISTS idsc_0 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS idsc_2 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS idsc_5 INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS idsc_misses INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS idsc_noshoot INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS idsc_tempo_pista FLOAT,
        ADD COLUMN IF NOT EXISTS idsc_tempo_pista_exibe TEXT,
        ADD COLUMN IF NOT EXISTS idsc_total_segundos_exibe TEXT,
        -- Execution metadata
        ADD COLUMN IF NOT EXISTS data_execucao TEXT,
        ADD COLUMN IF NOT EXISTS hora_execucao TEXT,
        ADD COLUMN IF NOT EXISTS hora_saida TEXT,
        ADD COLUMN IF NOT EXISTS tempo_permanencia TEXT,
        ADD COLUMN IF NOT EXISTS total_minutos TEXT,
        ADD COLUMN IF NOT EXISTS total_milesegundos INTEGER DEFAULT 0,
        -- Full series detail JSON (all series, for re-editing results later)
        ADD COLUMN IF NOT EXISTS series_pontos JSONB,
        ADD COLUMN IF NOT EXISTS series_tempos JSONB,
        -- Legacy import compatibility code (corresponds to 'codigo' in inscricao_modalidades)
        ADD COLUMN IF NOT EXISTS codigo_inscricao INTEGER,
        -- Ammo origin (tiros própria / tiros clube)
        ADD COLUMN IF NOT EXISTS own_ammo_shots INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS club_ammo_shots INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS weapon_source TEXT DEFAULT 'propria';
    `);

    // Relax completion_status CHECK to accept 'absent' (Não Participou) in addition to
    // 'pending' and 'completed'. PostgreSQL doesn't support ALTER COLUMN ... ADD CONSTRAINT
    // conditionally, so we drop and re-add the constraint.
    await client.query(`ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_completion_status_check`);
    await client.query(`ALTER TABLE registrations ADD CONSTRAINT registrations_completion_status_check CHECK (completion_status IN ('pending', 'completed', 'absent'))`);

    // Relax payment_status CHECK to accept 'rejected' — necessário para a
    // integração Mercado Pago: um pagamento recusado/cancelado no checkout
    // precisa de um estado próprio (diferente de 'pending' parado para
    // sempre) para permitir uma nova tentativa de pagamento.
    await client.query(`ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_payment_status_check`);
    await client.query(`ALTER TABLE registrations ADD CONSTRAINT registrations_payment_status_check CHECK (payment_status IN ('pending', 'approved', 'rejected'))`);

    // Relax payment_method CHECK: o Checkout Pro do Mercado Pago aceita mais
    // formas de pagamento do que só pix/cartão de crédito (débito, boleto,
    // saldo em conta) — o webhook grava o payment_type_id real devolvido
    // pelo Mercado Pago, então o valor final pode ser qualquer um desses.
    await client.query(`ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_payment_method_check`);
    await client.query(`ALTER TABLE registrations ADD CONSTRAINT registrations_payment_method_check CHECK (payment_method IN ('pix', 'credit_card', 'debit_card', 'ticket', 'account_money', 'bank_transfer', 'cash', 'manual', 'other'))`);


    // The legacy free-text `modality` column (unused by this app) may still exist with a
    // NOT NULL constraint from an earlier schema version, which would reject every new
    // insert that doesn't set it. Relax the constraint without touching the column or its
    // data — non-destructive, unlike dropping it.
    const legacyModalityCol = await client.query(
      `SELECT is_nullable FROM information_schema.columns WHERE table_name = 'registrations' AND column_name = 'modality'`
    );
    if (legacyModalityCol.rows.length > 0 && legacyModalityCol.rows[0].is_nullable === 'NO') {
      await client.query('ALTER TABLE registrations ALTER COLUMN modality DROP NOT NULL');
    }

    // Self-healing: ensure any completed registrations with penalty > 0 have penalty properly discounted from total_points & stage_scores
    try {
      const penRegs = await client.query(`
        SELECT id, championship_id, total_points, penalty, score_x, score_p10, score_p9, score_p8, score_p7, score_p6, score_p5, score_p4, score_p3, score_p2, score_p1
        FROM registrations
        WHERE penalty > 0 AND completion_status = 'completed' AND total_points IS NOT NULL
      `);
      for (const r of penRegs.rows) {
        const rawScore = (Number(r.score_x) || 0) * 11 + (Number(r.score_p10) || 0) * 10 + (Number(r.score_p9) || 0) * 9
          + (Number(r.score_p8) || 0) * 8 + (Number(r.score_p7) || 0) * 7 + (Number(r.score_p6) || 0) * 6
          + (Number(r.score_p5) || 0) * 5 + (Number(r.score_p4) || 0) * 4 + (Number(r.score_p3) || 0) * 3
          + (Number(r.score_p2) || 0) * 2 + (Number(r.score_p1) || 0) * 1;
        const pen = Number(r.penalty) || 0;
        if (Number(r.total_points) === rawScore && pen > 0) {
          const discounted = Math.max(0, rawScore - pen);
          await client.query(`UPDATE registrations SET total_points = $1 WHERE id = $2`, [discounted, r.id]);
          await client.query(`UPDATE stage_scores SET score = $1 WHERE registration_id = $2`, [discounted, r.id]);
        }
      }
    } catch (err) {
      console.warn('Penalty discount backfill notice:', err);
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS stage_scores (
        id TEXT PRIMARY KEY,
        championship_id TEXT REFERENCES championships(id) ON DELETE CASCADE,
        registration_id TEXT REFERENCES registrations(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        shooter_name TEXT NOT NULL,
        modality TEXT NOT NULL,
        stage_num INTEGER NOT NULL,
        score DOUBLE PRECISION NOT NULL,
        time_seconds DOUBLE PRECISION,
        hit_factor DOUBLE PRECISION,
        created_at TEXT NOT NULL
      );
    `);

    // Importação de campeonatos/etapas/modalidades/armas/inscrições do sistema
    // legado (multicadastro + inscricao_modalidades). legacy_id permite
    // reprocessar a importação sem duplicar registros, igual ao já usado em
    // clubs/users.
    await client.query(`
      ALTER TABLE weapons ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE;
      ALTER TABLE modalities ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE;
      ALTER TABLE championships ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE;
      ALTER TABLE stages ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE;
      ALTER TABLE registrations ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE;
      ALTER TABLE stage_scores ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE;
    `);

    // stage_scores.modality sempre foi um texto solto (nome da modalidade
    // "congelado" no momento em que o resultado foi lançado), sem vínculo
    // real com a modalidade. Renomear uma modalidade em Gerenciamento
    // Plataforma > Modalidades quebrava silenciosamente a exibição de
    // resultados já lançados em todo campeonato que a usasse, porque a
    // comparação era feita por nome (nome atual != nome congelado no
    // resultado). modality_id é a referência estável que faltava — a coluna
    // modality (texto) continua existindo só como histórico/exibição.
    await client.query(`
      ALTER TABLE stage_scores ADD COLUMN IF NOT EXISTS modality_id TEXT REFERENCES modalities(id) ON DELETE SET NULL;
    `);
    // Backfill: a própria inscrição (registrations.modality_id) já é uma
    // referência estável e nunca foi afetada por renomeação — é a fonte mais
    // confiável pra preencher os resultados já lançados.
    await client.query(`
      UPDATE stage_scores ss
      SET modality_id = r.modality_id
      FROM registrations r
      WHERE ss.registration_id = r.id AND ss.modality_id IS NULL AND r.modality_id IS NOT NULL;
    `);
    // Fallback pros poucos resultados sem registration_id (ex.: importação
    // legada antiga): casa pelo nome atual, igual ao comportamento antigo —
    // só funciona se o nome não tiver sido renomeado desde então.
    await client.query(`
      UPDATE stage_scores ss
      SET modality_id = m.id
      FROM modalities m
      WHERE ss.modality_id IS NULL AND m.name = ss.modality;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        username TEXT NOT NULL,
        user_avatar TEXT NOT NULL,
        content TEXT NOT NULL,
        image_url TEXT,
        target_score JSONB,
        created_at TEXT NOT NULL
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS likes (
        post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, user_id)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS comments (
        id TEXT PRIMARY KEY,
        post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        username TEXT NOT NULL,
        user_avatar TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ranking_highlight_likes (
        highlight_key TEXT NOT NULL,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (highlight_key, user_id)
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_ranking_highlight_likes_key ON ranking_highlight_likes(highlight_key)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ranking_highlight_comments (
        id TEXT PRIMARY KEY,
        highlight_key TEXT NOT NULL,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        username TEXT NOT NULL,
        user_avatar TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_ranking_highlight_comments_key ON ranking_highlight_comments(highlight_key)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ranking_highlight_views (
        highlight_key TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 0
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // Chave secreta de autenticação e assinatura de tokens JWT
    const existingSecret = await client.query(`SELECT value FROM settings WHERE key = 'jwt_auth_secret'`);
    if (existingSecret.rows.length === 0) {
      const generatedSecret = crypto.randomBytes(64).toString('hex');
      await client.query(`INSERT INTO settings (key, value) VALUES ('jwt_auth_secret', $1) ON CONFLICT (key) DO NOTHING`, [generatedSecret]);
    }

    // Integração de pagamento (Sicoob PIX) é uma configuração por clube/tenant
    // — cada clube usa sua própria conta bancária/CNPJ, não uma credencial
    // única da plataforma inteira. club_id como chave primária: um clube tem
    // uma única configuração Sicoob (1:1), diferente de annuity_plans (N:1).
    await client.query(`
      CREATE TABLE IF NOT EXISTS club_sicoob_config (
        club_id        TEXT PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
        env            TEXT NOT NULL DEFAULT 'sandbox',
        client_id      TEXT,
        client_secret  TEXT,
        pix_key        TEXT,
        cert_pem       TEXT,
        key_pem        TEXT,
        key_passphrase TEXT,
        account_number TEXT,
        updated_at     TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Migração única: a config Sicoob do Clube de Tiro Aranãs já foi validada
    // de ponta a ponta (OAuth+mTLS reais, webhook registrado) quando ainda
    // vivia como chaves globais em settings — copia para a linha do clube
    // sem exigir reconfiguração. Idempotente (ON CONFLICT DO NOTHING), roda
    // em todo boot mas só faz algo na primeira vez.
    await client.query(`
      INSERT INTO club_sicoob_config (club_id, env, client_id, client_secret, pix_key, cert_pem, key_pem, key_passphrase, account_number)
      SELECT 'club_aranas',
             COALESCE((SELECT value FROM settings WHERE key='sicoob_env'), 'sandbox'),
             (SELECT value FROM settings WHERE key='sicoob_client_id'),
             (SELECT value FROM settings WHERE key='sicoob_client_secret'),
             (SELECT value FROM settings WHERE key='sicoob_pix_key'),
             (SELECT value FROM settings WHERE key='sicoob_cert_pem'),
             (SELECT value FROM settings WHERE key='sicoob_key_pem'),
             (SELECT value FROM settings WHERE key='sicoob_key_passphrase'),
             (SELECT value FROM settings WHERE key='sicoob_account_number')
      WHERE EXISTS (SELECT 1 FROM settings WHERE key='sicoob_client_id')
      ON CONFLICT (club_id) DO NOTHING;
    `);

    // Segurança: GET /api/settings não tem autenticação e expõe qualquer
    // chave em texto puro — limpa os valores sensíveis do Sicoob agora que
    // já foram copiados para club_sicoob_config, em vez de esperar um ciclo
    // de deploy futuro (são credenciais bancárias reais de produção).
    await client.query(`DELETE FROM settings WHERE key LIKE 'sicoob_%'`);

    // Drop and recreate weapon_concessions to fix UUID→TEXT type mismatch
    // (safe: table is new, no real data exists yet)
    await client.query(`DROP TABLE IF EXISTS weapon_concessions`);

    await client.query(`
      CREATE TABLE weapon_concessions (
        id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        concession_number  SERIAL,
        club_id            TEXT NOT NULL REFERENCES clubs(id),
        athlete_id         TEXT NOT NULL REFERENCES users(id),
        weapon_id          TEXT NOT NULL REFERENCES weapons(id),
        start_date         DATE NOT NULL,
        end_date           DATE NOT NULL,
        created_at         TIMESTAMPTZ DEFAULT NOW()
      );
    `);


    await client.query(`
      CREATE TABLE IF NOT EXISTS home_banners (
        id           TEXT PRIMARY KEY,
        tag          TEXT NOT NULL,
        subtitle     TEXT NOT NULL,
        title        TEXT NOT NULL,
        description  TEXT NOT NULL,
        button_text  TEXT NOT NULL,
        image_url    TEXT NOT NULL,
        link_url     TEXT,
        active       BOOLEAN NOT NULL DEFAULT TRUE,
        display_order INT NOT NULL DEFAULT 1,
        created_at   TEXT NOT NULL
      );
    `);

    // ── Ammunition Management Tables ──
    await client.query(`
      CREATE TABLE IF NOT EXISTS ammo_stock (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        initial_quantity INT NOT NULL DEFAULT 0,
        initial_set BOOLEAN NOT NULL DEFAULT FALSE,
        current_quantity INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(club_id, caliber)
      );

      CREATE TABLE IF NOT EXISTS ammo_nfs (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        nf_number TEXT NOT NULL,
        supplier TEXT,
        date TEXT NOT NULL,
        total_value NUMERIC(10,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_nf_items (
        id TEXT PRIMARY KEY,
        nf_id TEXT NOT NULL REFERENCES ammo_nfs(id) ON DELETE CASCADE,
        product_type TEXT NOT NULL,
        caliber TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        unit_value NUMERIC(10,2) NOT NULL DEFAULT 0,
        total_value NUMERIC(10,2) NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS ammo_production_logs (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        date TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_recycled_logs (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        date TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ammo_athlete_stock (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        athlete_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        caliber TEXT NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(club_id, athlete_id, caliber)
      );

      CREATE TABLE IF NOT EXISTS ammo_allocations (
        id TEXT PRIMARY KEY,
        club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        athlete_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        items JSONB NOT NULL,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sicoob_charges (
        id TEXT PRIMARY KEY,
        txid TEXT NOT NULL UNIQUE,
        debtor_cpf TEXT,
        debtor_name TEXT,
        description TEXT,
        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ATIVA',
        pix_copia_e_cola TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query('COMMIT');

    const settingsCountRes = await client.query("SELECT COUNT(*) FROM settings WHERE key = 'default_image'");
    if (parseInt(settingsCountRes.rows[0].count, 10) === 0) {
      await client.query("INSERT INTO settings (key, value) VALUES ('default_image', 'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=800&auto=format&fit=crop&q=80')");
    }

    const defaultHomeSettings: [string, string][] = [
      ['home_hero_tag', 'ESTANDE E FEDERAÇÃO DE ALTA PRECISÃO'],
      ['home_hero_title', 'A Pista de Encontro dos Atletas Federados'],
      ['home_hero_subtitle', 'Monitore resultados de etapas em tempo real, acompanhe rankings do clube, interaja na rede social de tiro e garanta sua inscrição oficial nos principais campeonatos de tiro prático e de precisão de Brasília.'],
      ['home_hero_btn1_text', 'Começar Agora'],
      ['home_hero_btn1_link', ''],
      ['home_hero_btn2_text', 'Ver Campeonatos'],
      ['home_hero_btn2_link', '#championships']
    ];
    for (const [k, v] of defaultHomeSettings) {
      await client.query("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [k, v]);
    }

    const homeBannersCountRes = await client.query("SELECT COUNT(*) FROM home_banners");
    if (parseInt(homeBannersCountRes.rows[0].count, 10) === 0) {
      await client.query(`
        INSERT INTO home_banners (id, tag, subtitle, title, description, button_text, image_url, link_url, active, display_order, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `, [
        'banner-1',
        'DESTAQUE PRINCIPAL',
        'INSCRIÇÕES ABERTAS • COPA DE INVERNO G&G',
        'Campeonato IPSC Copa de Inverno 2026',
        'Prepare-se para o maior confronto de IPSC Handgun do Centro-Oeste! Pistas dinâmicas que testam velocidade, precisão e potência (DVC).',
        'GARANTIR MINHA VAGA',
        'https://images.unsplash.com/photo-1595590424283-b8f17842773f?w=1200&auto=format&fit=crop&q=80',
        '',
        true,
        1,
        new Date().toISOString()
      ]);
    }

    // Converge every reference table identified by static mockData.ts ids, rather than
    // gating on emptiness. An earlier deploy raced two container versions against the same
    // fresh database (a duplicate-key error on pg_type during CREATE TABLE was the tell),
    // and whichever version's code won for a given table left that table non-empty but with
    // stale/older content (e.g. production's championships kept pre-Fase-1 titles and was
    // missing the IDSC championship entirely) — so an "only seed if empty" check could never
    // self-heal it. ON CONFLICT (id) DO UPDATE makes every one of these converge to exactly
    // mockData.ts on every boot, without touching unrelated real data (different ids).
    const isEmpty = async (table: string) => {
      const r = await client.query(`SELECT 1 FROM ${table} LIMIT 1`);
      return r.rows.length === 0;
    };

    // is_premium/sub_domain são propositalmente EXCLUÍDOS do DO UPDATE: desde a
    // multi-tenancy, esses campos deixaram de ser dado estático de seed e passaram
    // a ser estado de runtime (definido pelo master via "Ativar Recurso Completo").
    // Reaplicá-los a cada boot resetava a ativação de qualquer clube seedado
    // (ex.: club_standard) de volta para o valor fixo em mockData.ts.
    // ON CONFLICT DO NOTHING: name/logo/cnpj/phone só semeiam na primeira vez que
    // o clube é criado. Assim como is_premium/sub_domain, esses campos deixaram de
    // ser dado estático assim que clubes reais (importados ou editados pelo
    // próprio clube) passaram a existir — reaplicar o valor fixo do mockData a
    // cada boot apagava dado real (ex.: CNPJ/telefone do Aranãs pós-importação).
    for (const c of defaultClubs) {
      await client.query(
        `INSERT INTO clubs (id, name, logo_url, sub_domain, cnpj, phone, is_premium, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [c.id, c.name, c.logoUrl || null, c.subDomain || null, c.cnpj || null, c.phone || null, c.isPremium, c.createdAt]
      );
    }


    // Converge the known demo/seed accounts (by id) to mockData.ts, regardless of whatever
    // partial/legacy state they already carry (rows from an earlier schema version, or a
    // login-page auto-registration that predates real auth — e.g. missing cpf entirely).
    // Only touches these specific known demo ids; any other real account is left untouched.
    for (const u of defaultUsers) {
      await client.query(
        `INSERT INTO users (id, email, username, full_name, avatar_url, bio, cr_number, is_club_member, member_since, role, has_paid_signature, signature_expiry, club_id, is_profile_complete, cpf, rg, phone, password_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         ON CONFLICT (id) DO UPDATE SET
           role = EXCLUDED.role, club_id = EXCLUDED.club_id, is_profile_complete = EXCLUDED.is_profile_complete,
           cpf = EXCLUDED.cpf, rg = EXCLUDED.rg, phone = EXCLUDED.phone, password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)`,
        [u.id, u.email, u.username, u.fullName, u.avatarUrl, u.bio, u.crNumber || null, u.isClubMember, u.memberSince || null, u.role, u.hasPaidSignature, u.signatureExpiry || null, u.clubId || null, u.isProfileComplete || false, u.cpf || null, u.rg || null, u.phone || null, DEMO_PASSWORD_HASH]
      );
    }
    // Any other pre-existing user (e.g. a real signup from the old username-only login) left
    // without a password still gets the demo password so they aren't locked out.
    await client.query('UPDATE users SET password_hash = $1 WHERE password_hash IS NULL', [DEMO_PASSWORD_HASH]);

    for (const w of defaultWeapons) {
      await client.query(
        `INSERT INTO weapons (id, owner_id, manufacturer, model, caliber, serial_number, weapon_type, weapon_number, sigma_number, class, permission_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, manufacturer = EXCLUDED.manufacturer, model = EXCLUDED.model, caliber = EXCLUDED.caliber, serial_number = EXCLUDED.serial_number, weapon_type = EXCLUDED.weapon_type, weapon_number = EXCLUDED.weapon_number, sigma_number = EXCLUDED.sigma_number, class = EXCLUDED.class, permission_status = EXCLUDED.permission_status`,
        [w.id, w.ownerId, w.manufacturer, w.model, w.caliber, w.serialNumber, w.weaponType, w.weaponNumber || null, w.sigmaNumber || null, w.weaponClass || null, w.permissionStatus || null]
      );
    }

    // Follows for the demo accounts — always attempted, ON CONFLICT DO NOTHING makes it safe.
    for (const u of defaultUsers) {
      for (const folId of u.following) {
        if (defaultUsers.some(user => user.id === folId)) {
          await client.query(
            `INSERT INTO follows (follower_id, following_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [u.id, folId]
          );
        }
      }
    }

    if (await isEmpty('posts')) {
      for (const p of defaultPosts) {
        await client.query(
          `INSERT INTO posts (id, user_id, username, user_avatar, content, image_url, target_score, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
          [p.id, p.userId, p.username, p.userAvatar, p.content, p.imageUrl || null, p.targetScore ? JSON.stringify(p.targetScore) : null, p.createdAt]
        );

        for (const l of p.likes) {
          if (defaultUsers.some(user => user.id === l)) {
            await client.query(
              `INSERT INTO likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
              [p.id, l]
            );
          }
        }

        for (const comm of p.comments) {
          await client.query(
            `INSERT INTO comments (id, post_id, user_id, username, user_avatar, content, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
            [comm.id, p.id, comm.userId, comm.username, comm.userAvatar, comm.content, comm.createdAt]
          );
        }
      }
    }

    // --- SIMULATION DATA SEEDING (CLUBS AND ATHLETES FOR ONLINE TESTING) ---
    const simClubs = [
      { id: 'club_sim_1', name: 'Clube Sniper de Elite', subDomain: 'sniper', cnpj: '11.111.111/0001-11', phone: '(11) 99999-1111', crNumber: 'CR-CLUB-1111' },
      { id: 'club_sim_2', name: 'Clube Balística de Precisão', subDomain: 'balistica', cnpj: '22.222.222/0001-22', phone: '(22) 99999-2222', crNumber: 'CR-CLUB-2222' }
    ];
    for (const c of simClubs) {
      await client.query(
        `INSERT INTO clubs (id, name, sub_domain, cnpj, phone, cr_number, is_premium, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, true, $7)
         ON CONFLICT (id) DO NOTHING`,
        [c.id, c.name, c.subDomain, c.cnpj, c.phone, c.crNumber, new Date().toISOString()]
      );
    }

    const simAdmins = [
      { id: 'usr_adm_sim_1', email: 'admin@sniper.com.br', username: 'admin_sniper', fullName: 'Guilherme Sniper', cpf: '66666666666', clubId: 'club_sim_1' },
      { id: 'usr_adm_sim_2', email: 'admin@balistica.com.br', username: 'admin_balistica', fullName: 'Gabriel Balistica', cpf: '77777777777', clubId: 'club_sim_2' }
    ];
    for (const a of simAdmins) {
      await client.query(
        `INSERT INTO users (
          id, email, username, full_name, role, club_id, cpf, cr_number, password_hash,
          avatar_url, bio, is_club_member, member_since, has_paid_signature, is_profile_complete,
          rg, phone
         )
         VALUES ($1, $2, $3, $4, 'club_admin', $5, $6, $7, $8, '', '', true, $9, true, true, '', '')
         ON CONFLICT (id) DO NOTHING`,
        [
          a.id, a.email, a.username, a.fullName, a.clubId, a.cpf, `CR-ADM-${a.cpf.slice(-4)}`, DEMO_PASSWORD_HASH,
          new Date().toISOString().split('T')[0]
        ]
      );
    }

    const simAthletes = [
      { id: 'ath_sim_1', email: 'atleta1@sniper.com', username: 'atleta1_sniper', fullName: 'Alexandre Sniper Um', cpf: '88888888881', clubId: 'club_sim_1', sex: 'masculino' },
      { id: 'ath_sim_2', email: 'atleta2@sniper.com', username: 'atleta2_sniper', fullName: 'Beatriz Sniper Dois', cpf: '88888888882', clubId: 'club_sim_1', sex: 'feminino' },
      { id: 'ath_sim_3', email: 'atleta3@sniper.com', username: 'atleta3_sniper', fullName: 'Carlos Sniper Tres', cpf: '88888888883', clubId: 'club_sim_1', sex: 'masculino' },
      { id: 'ath_sim_4', email: 'atleta1@balistica.com', username: 'atleta1_balistica', fullName: 'Daniel Balistica Um', cpf: '99999999991', clubId: 'club_sim_2', sex: 'masculino' },
      { id: 'ath_sim_5', email: 'atleta2@balistica.com', username: 'atleta2_balistica', fullName: 'Eduardo Balistica Dois', cpf: '99999999992', clubId: 'club_sim_2', sex: 'masculino' },
      { id: 'ath_sim_6', email: 'atleta3@balistica.com', username: 'atleta3_balistica', fullName: 'Fernanda Balistica Tres', cpf: '99999999993', clubId: 'club_sim_2', sex: 'feminino' }
    ];

    // Escopado aos clubes de simulação: nunca deve anexar inscrições fake a um
    // campeonato real (antes não importava porque não havia campeonato nenhum
    // na base; agora que há dados reais importados, um LIMIT 1 sem filtro
    // pegaria um campeonato real arbitrário e o poluiria com atletas fake).
    const champRes = await client.query(`SELECT id FROM championships WHERE club_id IN ('club_sim_1', 'club_sim_2') LIMIT 1`);
    const stageRes = await client.query(`SELECT id FROM stages WHERE championship_id = ANY(SELECT id FROM championships WHERE club_id IN ('club_sim_1', 'club_sim_2')) LIMIT 1`);
    const modRes = await client.query(`SELECT id FROM modalities WHERE club_id IN ('club_sim_1', 'club_sim_2') LIMIT 1`);

    if (champRes.rows.length > 0 && stageRes.rows.length > 0 && modRes.rows.length > 0) {
      const champId = champRes.rows[0].id;
      const stageId = stageRes.rows[0].id;
      const modalityId = modRes.rows[0].id;

      for (const ath of simAthletes) {
        const crNumber = `CR-ATH-${ath.cpf.slice(-4)}`;
        await client.query(
          `INSERT INTO users (
            id, email, username, full_name, role, club_id, cpf, cr_number, password_hash,
            avatar_url, bio, is_club_member, member_since, has_paid_signature, is_profile_complete,
            rg, phone, sex
           )
           VALUES ($1, $2, $3, $4, 'member', $5, $6, $7, $8, '', '', true, $9, true, true, '', '', $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            ath.id, ath.email, ath.username, ath.fullName, ath.clubId, ath.cpf, crNumber, DEMO_PASSWORD_HASH,
            new Date().toISOString().split('T')[0], ath.sex
          ]
        );

        const weaponId = `wpn_sim_${ath.id.slice(-4)}`;
        await client.query(
          `INSERT INTO weapons (id, owner_id, manufacturer, model, caliber, serial_number, weapon_type, weapon_number, sigma_number, class, permission_status)
           VALUES ($1, $2, 'Taurus', 'TS9', '9mm', $3, 'Pistola', $4, $5, 'Pistola', 'Permitido')
           ON CONFLICT (id) DO NOTHING`,
          [weaponId, ath.id, `SER-SIM-${ath.cpf.slice(-4)}`, `NUM-SIM-${ath.cpf.slice(-4)}`, `SIG-SIM-${ath.cpf.slice(-4)}`]
        );

        const regId = `reg_sim_${ath.id.slice(-4)}`;
        await client.query(
          `INSERT INTO registrations (
            id, championship_id, user_id, club_id, modality_id, stage_id, weapon_id, cr_number,
            payment_method, payment_status, completion_status, registered_at, approved_at, tx_id,
            disqualified, penalty, registered_by_user_id, registration_type, valor_pago, data_pagamento
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pix', 'approved', 'pending', $9, $9, $10, false, 0, 'usr_adm_sim_1', 'normal', 80, $11)
          ON CONFLICT (id) DO NOTHING`,
          [
            regId, champId, ath.id, ath.clubId, modalityId, stageId, weaponId, crNumber,
            new Date().toISOString(), `tx_sim_${ath.id.slice(-4)}`, new Date().toISOString().split('T')[0]
          ]
        );
      }
    }

    // Sincronizar o sexo de todos os atletas existentes na base de dados
    await client.query(`
      UPDATE users 
      SET sex = CASE 
        WHEN full_name ILIKE '%Beatriz%' OR full_name ILIKE '%Carla%' OR full_name ILIKE '%Ana%' OR full_name ILIKE '%Fernanda%' THEN 'feminino'
        ELSE 'masculino'
      END
      WHERE (sex IS NULL OR sex = '' OR sex = 'undefined') AND role = 'member'
    `);

    // Atualizar o valor_pago de inscrições legadas ou com valor estático de seed (120) para o valor real das tarifas do campeonato
    await client.query(`
      UPDATE registrations
      SET valor_pago = CASE
        WHEN registration_type = 'reinscrição' THEN COALESCE(c.valor_reinscricao, c.registration_fee, 0)
        WHEN (registrations.registered_by_user_id IS NOT NULL AND registrations.registered_by_user_id <> registrations.user_id) THEN COALESCE(c.valor_inscricao_clube, c.registration_fee, 0)
        ELSE COALESCE(c.valor_inscricao_individual, c.registration_fee, 0)
      END
      FROM championships c
      WHERE registrations.championship_id = c.id
        AND (registrations.valor_pago = 120 OR registrations.valor_pago IS NULL);
    `);

    // ─── Multi-campeonatos ───────────────────────────────────────────────────
    // Nova tabela para pacotes de campeonatos com inscrição unificada.
    await client.query(`
      CREATE TABLE IF NOT EXISTS multi_championships (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        championship_ids TEXT[] NOT NULL DEFAULT '{}',
        items JSONB DEFAULT '[]'::jsonb,
        registration_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
        club_registration_fee NUMERIC(10,2),
        pix_key TEXT,
        pix_type TEXT,
        pix_name TEXT,
        whatsapp TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query(`
      ALTER TABLE multi_championships
        ADD COLUMN IF NOT EXISTS items JSONB DEFAULT '[]'::jsonb;
    `);

    // Rastreamento: coluna que aponta qual multicampeonato originou a inscrição.
    // Aditiva — inscrições individuais existentes ficam com NULL.
    await client.query(`
      ALTER TABLE registrations
        ADD COLUMN IF NOT EXISTS multi_championship_id TEXT;
    `);

    // Integração Mercado Pago: cobrança real via Checkout Pro. payment_gateway
    // distingue inscrições cobradas de verdade ('mercado_pago') das antigas
    // ('manual', valor padrão — nada muda para registros existentes).
    // mp_preference_id é gravado na criação da inscrição (pending); mp_payment_id
    // só é preenchido quando o webhook confirma o pagamento.
    await client.query(`
      ALTER TABLE registrations
        ADD COLUMN IF NOT EXISTS payment_gateway TEXT NOT NULL DEFAULT 'manual',
        ADD COLUMN IF NOT EXISTS mp_preference_id TEXT,
        ADD COLUMN IF NOT EXISTS mp_payment_id TEXT;
    `);

    // Integração Sicoob (PIX real, padrão BACEN): guarda o código Pix Copia
    // e Cola retornado na criação da cobrança, para o front conseguir
    // reabrir o mesmo QR (por tx_id) sem gerar uma cobrança duplicada.
    await client.query(`
      ALTER TABLE registrations
        ADD COLUMN IF NOT EXISTS pix_copia_e_cola TEXT;
    `);

    // ─── Módulo IDSC (tiro dinâmico por tempo + penalidades) ──────────────────
    // Estruturalmente distinto do Campeonato normal (sem modalidades, "pista"
    // em vez de modalidade/série, tipo Clubes/Individual, taxas mais simples),
    // então usa tabelas próprias em vez de forçar dentro de championships/stages
    // — mesmo raciocínio já aplicado a multi_championships.
    await client.query(`
      CREATE TABLE IF NOT EXISTS idsc_championships (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        regulamento_key TEXT,
        club_registration_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
        individual_registration_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
        club_percentage NUMERIC(5,2) DEFAULT 0,
        championship_type TEXT NOT NULL DEFAULT 'individual' CHECK (championship_type IN ('clubes','individual')),
        max_athletes_per_club INTEGER,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS idsc_stages (
        id TEXT PRIMARY KEY,
        championship_id TEXT NOT NULL REFERENCES idsc_championships(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT,
        start_date TEXT,
        end_date TEXT,
        homologar_resultado BOOLEAN NOT NULL DEFAULT TRUE,
        aberto_resultados BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_idsc_stages_championship ON idsc_stages(championship_id);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS idsc_courses (
        id TEXT PRIMARY KEY,
        stage_id TEXT NOT NULL REFERENCES idsc_stages(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        target_count INTEGER NOT NULL DEFAULT 1,
        shots_per_target INTEGER NOT NULL DEFAULT 1,
        time_limit_seconds NUMERIC(10,2),
        position INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_idsc_courses_stage ON idsc_courses(stage_id);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS idsc_registrations (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL REFERENCES idsc_courses(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        weapon_id TEXT REFERENCES weapons(id) ON DELETE SET NULL,
        cr_number TEXT,
        registered_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        registration_type TEXT NOT NULL DEFAULT 'normal',
        valor_pago NUMERIC(10,2),
        payment_method TEXT,
        payment_status TEXT NOT NULL DEFAULT 'approved',
        registered_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_idsc_registrations_course ON idsc_registrations(course_id);
      CREATE INDEX IF NOT EXISTS idx_idsc_registrations_user ON idsc_registrations(user_id);
    `);

    // Mesmo mecanismo de cobrança real via Mercado Pago usado em registrations
    // (ver acima). idsc_registrations nunca teve tx_id — precisa dele para
    // agrupar inscrições em lote sob uma única preferência/pagamento.
    await client.query(`
      ALTER TABLE idsc_registrations
        ADD COLUMN IF NOT EXISTS tx_id TEXT,
        ADD COLUMN IF NOT EXISTS payment_gateway TEXT NOT NULL DEFAULT 'manual',
        ADD COLUMN IF NOT EXISTS mp_preference_id TEXT,
        ADD COLUMN IF NOT EXISTS mp_payment_id TEXT,
        ADD COLUMN IF NOT EXISTS pix_copia_e_cola TEXT,
        ADD COLUMN IF NOT EXISTS weapon_source TEXT DEFAULT 'propria',
        ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
    `);

    // Faturamento entre clube filiado e clube franqueador: quando um clube
    // filiado inscreve seus atletas via lote num campeonato organizado por
    // outro clube (ex: Clube de Tiro Aranãs), a inscrição é aprovada na hora
    // mas o valor devido (championships.percentual_clube define quanto o
    // filiado FICA — o resto é a diferença devida) fica pendente até virar
    // uma fatura real (PIX via Sicoob), paga depois em lote. Par
    // devedor/credor em vez de só devedor: um clube pode dever a mais de um
    // organizador diferente no futuro.
    await client.query(`
      CREATE TABLE IF NOT EXISTS club_invoices (
        id TEXT PRIMARY KEY,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        creditor_club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
        payment_gateway TEXT NOT NULL DEFAULT 'sicoob',
        tx_id TEXT,
        pix_copia_e_cola TEXT,
        approved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
      );
    `);

    // Histórico de anuidades pagas via PIX (atleta ou clube filiado). Só o
    // último vencimento fica em users/clubs; aqui cada pagamento vira uma linha.
    await client.query(`
      CREATE TABLE IF NOT EXISTS annuity_payments (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('athlete','club')),
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        franchise_club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        subject_name TEXT,
        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
        tx_id TEXT UNIQUE,
        paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // club_owed_amount: valor devido ao clube organizador nessa inscrição
    // específica (só preenchido quando o clube do atleta é diferente do
    // clube organizador do campeonato/pista). club_invoice_id: NULL = ainda
    // não faturado; preenchido quando entra numa fatura gerada.
    await client.query(`
      ALTER TABLE club_invoices DROP CONSTRAINT IF EXISTS club_invoices_status_check;
      ALTER TABLE club_invoices ADD CONSTRAINT club_invoices_status_check CHECK (status IN ('pending','approved','rejected','cancelled'));
      ALTER TABLE club_invoices
        ADD COLUMN IF NOT EXISTS manual_payment_method TEXT,
        ADD COLUMN IF NOT EXISTS manual_payment_note TEXT,
        ADD COLUMN IF NOT EXISTS manual_paid_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
    `);

    await client.query(`
      ALTER TABLE registrations
        ADD COLUMN IF NOT EXISTS club_owed_amount NUMERIC(10,2),
        ADD COLUMN IF NOT EXISTS club_invoice_id TEXT REFERENCES club_invoices(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS manual_payment_method TEXT,
        ADD COLUMN IF NOT EXISTS manual_payment_note TEXT,
        ADD COLUMN IF NOT EXISTS manual_paid_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
    `);

    await client.query(`
      ALTER TABLE idsc_registrations
        ADD COLUMN IF NOT EXISTS club_owed_amount NUMERIC(10,2),
        ADD COLUMN IF NOT EXISTS club_invoice_id TEXT REFERENCES club_invoices(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS manual_payment_method TEXT,
        ADD COLUMN IF NOT EXISTS manual_payment_note TEXT,
        ADD COLUMN IF NOT EXISTS manual_paid_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
    `);

    // Aprova automaticamente inscrições de fatura de clube com valor devido R$ 0,00
    // (ex.: 100% de desconto por pacote/combo ou taxa zerada) que ficaram presas como 'pending'.
    await client.query(`
      UPDATE registrations
      SET payment_status = 'approved',
          approved_at = COALESCE(approved_at, registered_at, NOW()::text)
      WHERE payment_status != 'approved'
        AND payment_gateway = 'club_invoice'
        AND club_owed_amount IS NOT NULL
        AND club_owed_amount <= 0;

      UPDATE idsc_registrations
      SET payment_status = 'approved',
          approved_at = COALESCE(approved_at, registered_at, NOW())
      WHERE payment_status != 'approved'
        AND payment_gateway = 'club_invoice'
        AND club_owed_amount IS NOT NULL
        AND club_owed_amount <= 0;
    `);

    // Migração idempotente única: consolida saldos legados por calibre (ammo_athlete_balances)
    // para o novo saldo unificado independente de calibre e isolado por clube (ammo_athlete_club_balances),
    // garantindo que saldos negativos anteriores sejam zerados (mínimo 0).
    const ammoUnifiedMigrated = await client.query(
      `SELECT value FROM settings WHERE key = 'ammo_unified_club_balances_v1'`
    );
    if (ammoUnifiedMigrated.rows.length === 0) {
      await client.query(`
        UPDATE ammo_athlete_allocations aa
        SET quantity = COALESCE((
          SELECT SUM(aai.quantity)::int
          FROM ammo_athlete_allocation_items aai
          WHERE aai.allocation_id = aa.id
        ), 0)
        WHERE aa.quantity = 0;
      `);

      await client.query(`
        INSERT INTO ammo_athlete_club_balances (id, user_id, club_id, balance, updated_at)
        SELECT
          'acb_' || b.user_id || '_' || COALESCE(b.club_id, u.club_id),
          b.user_id,
          COALESCE(b.club_id, u.club_id) AS resolved_club_id,
          GREATEST(0, SUM(GREATEST(0, b.balance)))::int AS total_balance,
          NOW()
        FROM ammo_athlete_balances b
        JOIN users u ON u.id = b.user_id
        WHERE COALESCE(b.club_id, u.club_id) IS NOT NULL
          AND EXISTS (SELECT 1 FROM clubs c WHERE c.id = COALESCE(b.club_id, u.club_id))
        GROUP BY b.user_id, COALESCE(b.club_id, u.club_id)
        HAVING SUM(GREATEST(0, b.balance)) > 0
        ON CONFLICT (user_id, club_id) DO NOTHING;
      `);

      await client.query(`UPDATE ammo_athlete_balances SET balance = 0 WHERE balance < 0;`);

      await client.query(
        `INSERT INTO settings (key, value) VALUES ('ammo_unified_club_balances_v1', '1') ON CONFLICT (key) DO NOTHING`
      );
    }

    // Reconciliação idempotente desde 01/10/2026:
    // Para todos os atletas aos quais foi lançado saldo de munição (ammo_athlete_allocations),
    // recalcula o saldo atual abatendo todas as munições do clube utilizadas em treinamentos
    // e competições desde 2026-10-01 (piso 0, sem saldo negativo).
    const ammoReconciledOct = await client.query(
      `SELECT value FROM settings WHERE key = 'ammo_reconcile_since_2026_10_01_v1'`
    );
    if (ammoReconciledOct.rows.length === 0) {
      await client.query(`
        UPDATE ammo_athlete_allocations aa
        SET quantity = COALESCE((
          SELECT SUM(aai.quantity)::int
          FROM ammo_athlete_allocation_items aai
          WHERE aai.allocation_id = aa.id
        ), 0)
        WHERE aa.quantity = 0;
      `);

      await client.query(`
        WITH alloc_totals AS (
          SELECT
            aa.user_id,
            COALESCE(NULLIF(TRIM(aa.club_id), ''), u.club_id) AS club_id,
            COALESCE(SUM(
              CASE WHEN aa.quantity > 0 THEN aa.quantity
                   ELSE COALESCE((SELECT SUM(aai.quantity)::int FROM ammo_athlete_allocation_items aai WHERE aai.allocation_id = aa.id), 0)
              END
            ), 0)::int AS total_allocated
          FROM ammo_athlete_allocations aa
          JOIN users u ON u.id = aa.user_id
          WHERE COALESCE(NULLIF(TRIM(aa.club_id), ''), u.club_id) IS NOT NULL
            AND EXISTS (SELECT 1 FROM clubs c WHERE c.id = COALESCE(NULLIF(TRIM(aa.club_id), ''), u.club_id))
          GROUP BY aa.user_id, COALESCE(NULLIF(TRIM(aa.club_id), ''), u.club_id)
        ),
        training_consumed AS (
          SELECT
            t.user_id,
            COALESCE(NULLIF(TRIM(t.club_id), ''), u.club_id) AS club_id,
            COALESCE(SUM(GREATEST(0, COALESCE(t.club_ammo_shots, 0))), 0)::int AS shots
          FROM trainings t
          JOIN users u ON u.id = t.user_id
          WHERE COALESCE(t.club_ammo_shots, 0) > 0
            AND COALESCE(t.status, 'aprovado') <> 'reprovado'
            AND (
              CASE
                WHEN TRIM(COALESCE(t.date_time, '')) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN SUBSTRING(TRIM(t.date_time) FROM 1 FOR 10)
                WHEN TRIM(COALESCE(t.date_time, '')) ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' THEN SUBSTRING(TRIM(t.date_time) FROM 7 FOR 4) || '-' || SUBSTRING(TRIM(t.date_time) FROM 4 FOR 2) || '-' || SUBSTRING(TRIM(t.date_time) FROM 1 FOR 2)
                ELSE NULL
              END
            ) >= '2026-10-01'
          GROUP BY t.user_id, COALESCE(NULLIF(TRIM(t.club_id), ''), u.club_id)
        ),
        reg_consumed AS (
          SELECT
            r.user_id,
            COALESCE(NULLIF(TRIM(r.club_id), ''), u.club_id) AS club_id,
            COALESCE(SUM(GREATEST(0, COALESCE(r.club_ammo_shots, 0))), 0)::int AS shots
          FROM registrations r
          JOIN users u ON u.id = r.user_id
          LEFT JOIN stages s ON s.id = r.stage_id
          WHERE COALESCE(r.club_ammo_shots, 0) > 0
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
            ) >= '2026-10-01'
          GROUP BY r.user_id, COALESCE(NULLIF(TRIM(r.club_id), ''), u.club_id)
        )
        INSERT INTO ammo_athlete_club_balances (id, user_id, club_id, balance, updated_at)
        SELECT
          'acb_' || a.user_id || '_' || a.club_id,
          a.user_id,
          a.club_id,
          GREATEST(0, a.total_allocated - COALESCE(tc.shots, 0) - COALESCE(rc.shots, 0))::int,
          NOW()
        FROM alloc_totals a
        LEFT JOIN training_consumed tc ON tc.user_id = a.user_id AND tc.club_id = a.club_id
        LEFT JOIN reg_consumed rc ON rc.user_id = a.user_id AND rc.club_id = a.club_id
        ON CONFLICT (user_id, club_id)
        DO UPDATE SET
          balance = EXCLUDED.balance,
          updated_at = NOW();
      `);

      await client.query(
        `INSERT INTO settings (key, value) VALUES ('ammo_reconcile_since_2026_10_01_v1', '1') ON CONFLICT (key) DO NOTHING`
      );
    }

    // Anuidade real de atleta: rastreia uma cobrança PIX de anuidade pendente
    // (limpa quando confirmada). A anuidade em si continua sendo
    // has_paid_signature/signature_expiry — estas colunas só guardam a
    // cobrança em aberto.
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS annuity_tx_id TEXT,
        ADD COLUMN IF NOT EXISTS annuity_pix_copia_e_cola TEXT;
    `);

    // Anuidade real de clube filiado: valor configurável pela franquia dona
    // do tenant + rastreamento de cobrança. annuity_due_date (já existe)
    // continua sendo a data de referência; ao confirmar pagamento, avança
    // +1 ano (mesmo padrão do signature_expiry do atleta).
    await client.query(`
      ALTER TABLE clubs
        ADD COLUMN IF NOT EXISTS annuity_price NUMERIC(10,2),
        ADD COLUMN IF NOT EXISTS annuity_tx_id TEXT,
        ADD COLUMN IF NOT EXISTS annuity_pix_copia_e_cola TEXT,
        ADD COLUMN IF NOT EXISTS annuity_paid_at TIMESTAMPTZ;
    `);

    // "Multi-Campeonato Legado": desconto progressivo por fidelidade dentro
    // de um pacote de até 3 campeonatos (réplica de uma tela do sistema
    // legado). Diferente de multi_championships (que é um pacote com
    // inscrição única e valor combinado) — aqui cada campeonato é
    // inscrito separadamente, e o desconto de cada um depende de o atleta
    // já estar inscrito (basta estar inscrito, não precisa estar pago) nos
    // campeonatos anteriores do mesmo pacote. Um campeonato pode aparecer
    // em mais de um pacote (sem UNIQUE/FK de exclusividade).
    await client.query(`
      CREATE TABLE IF NOT EXISTS legacy_multi_discounts (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        principal_championship_id TEXT NOT NULL REFERENCES championships(id) ON DELETE CASCADE,
        principal_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
        champ2_championship_id TEXT REFERENCES championships(id) ON DELETE CASCADE,
        champ2_discount_percent NUMERIC(5,2),
        champ3_championship_id TEXT REFERENCES championships(id) ON DELETE CASCADE,
        champ3_discount_with_principal_percent NUMERIC(5,2),
        champ3_discount_with_principal_and_2_percent NUMERIC(5,2),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS idsc_results (
        id TEXT PRIMARY KEY,
        registration_id TEXT NOT NULL UNIQUE REFERENCES idsc_registrations(id) ON DELETE CASCADE,
        targets JSONB NOT NULL DEFAULT '[]'::jsonb,
        raw_time_seconds NUMERIC(10,2),
        total_time_seconds NUMERIC(10,2),
        completion_status TEXT NOT NULL DEFAULT 'pending' CHECK (completion_status IN ('pending','completed','absent','disqualified')),
        execution_date TEXT,
        execution_time TEXT,
        recorded_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // Anuidades: controle real por ciclo (vencimento + valor + baixa), em vez
    // do campo único que se sobrescreve a cada renovação (users.signature_expiry
    // / clubs.annuity_due_date, que continuam existindo e sendo sincronizados a
    // cada baixa, para não quebrar as telas que já leem deles). Uma linha por
    // ciclo de cobrança, atleta ou clube filiado — paid_at NULL = pendente.
    await client.query(`
      CREATE TABLE IF NOT EXISTS annuity_charges (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('athlete','club')),
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL,
        plan_id TEXT REFERENCES annuity_plans(id) ON DELETE SET NULL,
        subject_name TEXT,
        amount NUMERIC(10,2) NOT NULL DEFAULT 0,
        due_date TEXT NOT NULL,
        paid_at TIMESTAMPTZ,
        payment_method TEXT,
        payment_note TEXT,
        tx_id TEXT,
        recurrence_months INTEGER NOT NULL DEFAULT 12,
        created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        paid_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_annuity_charges_user ON annuity_charges(user_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_annuity_charges_club ON annuity_charges(club_id);`);

    // Backfill único (guardado por NOT EXISTS, então roda sem efeito em todo
    // boot seguinte): gera o ciclo "atual" de cada atleta/clube a partir do
    // que já existe em users/clubs, pra tela de Anuidades não nascer vazia.
    // Nunca fabrica um pagamento — fica pendente até uma baixa real.
    await client.query(`
      INSERT INTO annuity_charges (id, kind, user_id, club_id, plan_id, subject_name, amount, due_date, recurrence_months)
      SELECT
        'anncharge_seed_' || u.id,
        'athlete',
        u.id,
        u.club_id,
        u.annuity_plan_id,
        u.full_name,
        COALESCE(ap.price, 360),
        COALESCE(u.signature_expiry, CURRENT_DATE::TEXT),
        12
      FROM users u
      LEFT JOIN annuity_plans ap ON ap.id = u.annuity_plan_id
      WHERE u.role = 'member'
        AND NOT EXISTS (SELECT 1 FROM annuity_charges ac WHERE ac.user_id = u.id)
      ON CONFLICT (id) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO annuity_charges (id, kind, club_id, subject_name, amount, due_date, recurrence_months)
      SELECT
        'anncharge_seed_' || c.id,
        'club',
        c.id,
        c.name,
        c.annuity_price,
        COALESCE(c.annuity_due_date, CURRENT_DATE::TEXT),
        12
      FROM clubs c
      WHERE c.annuity_price IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM annuity_charges ac WHERE ac.club_id = c.id AND ac.kind = 'club')
      ON CONFLICT (id) DO NOTHING;
    `);

    
    // Check-in no clube: presenca do atleta no estande com geolocalizacao e biometria facial.
    await client.query(`
      CREATE TABLE IF NOT EXISTS club_checkins (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        club_id TEXT REFERENCES clubs(id) ON DELETE CASCADE,
        checkin_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        latitude NUMERIC(10, 7),
        longitude NUMERIC(10, 7),
        accuracy_meters NUMERIC(10, 2),
        distance_to_club_meters NUMERIC(10, 2),
        is_within_radius BOOLEAN DEFAULT TRUE,
        facial_match_score NUMERIC(5, 2),
        facial_match_status TEXT DEFAULT 'confirmed',
        facial_notes TEXT,
        photo_data TEXT,
        status TEXT DEFAULT 'pendente',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_club_checkins_user_id ON club_checkins(user_id);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_club_id ON club_checkins(club_id);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_checkin_at ON club_checkins(checkin_at DESC);
    `);

    // Defensive backfill: suporte a checkout (registro de saida e tempo de permanencia)
    await client.query(`
      ALTER TABLE club_checkins
        ADD COLUMN IF NOT EXISTS checkout_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS checkout_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS checkout_notes TEXT,
        ADD COLUMN IF NOT EXISTS duration_minutes INT,
        ADD COLUMN IF NOT EXISTS validated_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS validated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS validation_notes TEXT;
      ALTER TABLE club_checkins ALTER COLUMN status SET DEFAULT 'pendente';
      -- Qualquer check-in sem aprovacao expressa de um gestor permanece ou volta para pendente
      UPDATE club_checkins SET status = 'pendente' WHERE validated_by_user_id IS NULL AND (status = 'confirmed' OR status IS NULL);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_checkout_at ON club_checkins(checkout_at);
      CREATE INDEX IF NOT EXISTS idx_club_checkins_status ON club_checkins(status);
    `);

    // Migração corretiva única e idempotente (2026-11-30):
    // No sistema legado (multicadastro), o atleta Glaucio Joseph Brasileiro dos Santos
    // (CPF 10141015659) possuía cadastro duplicado: ID 5765 (correto, com 45 inscrições)
    // e ID 5775 (duplicado incorreto com nome invertido e UF 'MG', 0 inscrições).
    // A importação original criou o usuário como user_legacy_5775 e vinculou as 45
    // inscrições a ele. Esta migração converte user_legacy_5775 -> user_legacy_5765,
    // propaga todas as referências e corrige os dados cadastrais preservando credenciais,
    // foto, documentos e histórico operacional.
    const legacy5775Res = await client.query(`SELECT * FROM users WHERE id = 'user_legacy_5775'`);
    const legacy5765Res = await client.query(`SELECT 1 FROM users WHERE id = 'user_legacy_5765'`);
    if (legacy5775Res.rows.length > 0 && legacy5765Res.rows.length === 0) {
      const oldUser = legacy5775Res.rows[0];
      await client.query('BEGIN');
      try {
        const unameCheck = await client.query(
          `SELECT 1 FROM users WHERE username = 'glaucio_joseph_brasileiro_dos_santos' AND id != 'user_legacy_5775'`
        );
        const targetUsername = unameCheck.rows.length === 0
          ? 'glaucio_joseph_brasileiro_dos_santos'
          : 'glaucio_joseph_brasileiro_dos_santos_5765';
        const targetEmail = oldUser.email || 'glaucio_jb@hotmail.com';
        const targetFullName = 'GLAUCIO JOSEPH BRASILEIRO DOS SANTOS';

        // Libera constraints UNIQUE (email, username, legacy_id) antes de clonar
        await client.query(
          `UPDATE users
              SET email = '__tmp_migr_5775@legado.local',
                  username = '__tmp_migr_5775',
                  legacy_id = NULL
            WHERE id = 'user_legacy_5775'`
        );

        // Cria user_legacy_5765 preservando estado operacional (senha, avatar, docs, assinatura)
        // e aplicando os dados cadastrais corretos do legado 5765
        await client.query(
          `INSERT INTO users (
             id, email, username, full_name, avatar_url, bio, cr_number,
             is_club_member, member_since, role, has_paid_signature, signature_expiry,
             club_id, is_profile_complete, cpf, rg, phone, password_hash,
             birth_date, sex, rg_issuer, rg_issue_date, father_name, mother_name,
             cr_validity, military_region, nationality, cep, address, address_number,
             complement, neighborhood, city, state, doc_rg_cnh_key, doc_cr_key,
             doc_declaracao_key, guia_transito_expiry, annuity_plan_id, legacy_id,
             cell_phone, affiliation_type, book_number, is_active, is_blocked,
             annuity_tx_id, annuity_pix_copia_e_cola, is_cac, club_affiliation_date
           )
           SELECT
             'user_legacy_5765', $1, $2, $3, avatar_url, bio, '000.760.544-70',
             is_club_member, member_since, role, has_paid_signature, signature_expiry,
             club_id, is_profile_complete, '10141015659', '05504193449', '(64) 984354482', password_hash,
             '1994-01-31', 'masculino', 'DETRAN/GO', '2017-05-03', 'ADEMARIO ANTONIO DOS SANTOS FILHO', 'GEANE BRASILEIRO DE SOUZA',
             '2026-07-21', military_region, 'BRASILEIRO', '75860-000', 'RUA 08', '00',
             'QD20 LT10 S/N', 'ONICIO RESENDE', 'Quirinópolis', 'GO', doc_rg_cnh_key, doc_cr_key,
             doc_declaracao_key, guia_transito_expiry, annuity_plan_id, 5765,
             '64-984354482', affiliation_type, book_number, is_active, is_blocked,
             annuity_tx_id, annuity_pix_copia_e_cola, is_cac, club_affiliation_date
           FROM users
           WHERE id = 'user_legacy_5775'`,
          [targetEmail, targetUsername, targetFullName]
        );

        // Propaga todas as referências (FKs e colunas sem FK) de user_legacy_5775 -> user_legacy_5765
        const refUpdates: Array<[string, string]> = [
          ['ammo_allocations', 'athlete_id'],
          ['ammo_athlete_allocations', 'user_id'],
          ['ammo_athlete_balances', 'user_id'],
          ['ammo_athlete_stock', 'athlete_id'],
          ['annuity_charges', 'user_id'],
          ['annuity_charges', 'created_by'],
          ['annuity_charges', 'paid_by'],
          ['annuity_payments', 'user_id'],
          ['club_checkins', 'user_id'],
          ['club_checkins', 'checkout_by_user_id'],
          ['club_checkins', 'validated_by_user_id'],
          ['club_invoices', 'created_by_user_id'],
          ['comments', 'user_id'],
          ['follows', 'follower_id'],
          ['follows', 'following_id'],
          ['idsc_registrations', 'user_id'],
          ['idsc_registrations', 'registered_by_user_id'],
          ['idsc_results', 'recorded_by_user_id'],
          ['legacy_multi_discounts', 'created_by_user_id'],
          ['likes', 'user_id'],
          ['posts', 'user_id'],
          ['ranking_highlight_comments', 'user_id'],
          ['ranking_highlight_likes', 'user_id'],
          ['registrations', 'user_id'],
          ['registrations', 'registered_by_user_id'],
          ['stage_scores', 'user_id'],
          ['trainings', 'user_id'],
          ['trainings', 'validated_by_user_id'],
          ['weapon_concessions', 'athlete_id'],
          ['weapons', 'owner_id'],
        ];
        for (const [tbl, col] of refUpdates) {
          await client.query(
            `UPDATE ${tbl} SET ${col} = 'user_legacy_5765' WHERE ${col} = 'user_legacy_5775'`
          );
        }

        // Atualiza nome/username desnormalizados nas tabelas financeiras e sociais
        await client.query(
          `UPDATE annuity_charges SET subject_name = $1 WHERE user_id = 'user_legacy_5765'`,
          [targetFullName]
        );
        await client.query(
          `UPDATE annuity_payments SET subject_name = $1 WHERE user_id = 'user_legacy_5765'`,
          [targetFullName]
        );
        await client.query(
          `UPDATE posts SET username = $1 WHERE user_id = 'user_legacy_5765'`,
          [targetUsername]
        );
        await client.query(
          `UPDATE comments SET username = $1 WHERE user_id = 'user_legacy_5765'`,
          [targetUsername]
        );
        await client.query(
          `UPDATE ranking_highlight_comments SET username = $1 WHERE user_id = 'user_legacy_5765'`,
          [targetUsername]
        );
        await client.query(
          `UPDATE stage_scores SET shooter_name = $1 WHERE user_id = 'user_legacy_5765'`,
          [targetFullName]
        );

        // Remove o registro antigo (agora sem nenhuma referência apontando para ele)
        await client.query(`DELETE FROM users WHERE id = 'user_legacy_5775'`);

        await client.query('COMMIT');
        console.log('[migration] Atleta user_legacy_5775 migrado para user_legacy_5765 (GLAUCIO JOSEPH BRASILEIRO DOS SANTOS).');
      } catch (migrErr) {
        await client.query('ROLLBACK');
        console.error('[migration] Erro ao migrar user_legacy_5775 -> user_legacy_5765:', migrErr);
        throw migrErr;
      }
    }

    // Backfill idempotente: garante que stage_scores.shooter_name do atleta
    // user_legacy_5765 reflita o nome correto (em produção a migração anterior já
    // havia convertido 5775 -> 5765 antes de sincronizar esta coluna desnormalizada).
    const sync5765ScoresRes = await client.query(
      `UPDATE stage_scores
          SET shooter_name = 'GLAUCIO JOSEPH BRASILEIRO DOS SANTOS'
        WHERE user_id = 'user_legacy_5765'
          AND shooter_name IS DISTINCT FROM 'GLAUCIO JOSEPH BRASILEIRO DOS SANTOS'`
    );
    if ((sync5765ScoresRes.rowCount ?? 0) > 0) {
      console.log(`[migration] Sincronizado shooter_name em ${sync5765ScoresRes.rowCount} pontuações de user_legacy_5765.`);
    }

    // Correção idempotente: só é reinscrição quando houver participação anterior
    // na mesma etapa, mesma modalidade e COM A MESMA ARMA (weapon_id).
    const fixReinscRegsRes = await client.query(`
      UPDATE registrations r
         SET registration_type = 'normal'
       WHERE r.registration_type = 'reinscrição'
         AND NOT EXISTS (
           SELECT 1
             FROM registrations prev
            WHERE prev.championship_id = r.championship_id
              AND prev.user_id = r.user_id
              AND prev.stage_id = r.stage_id
              AND prev.modality_id = r.modality_id
              AND COALESCE(prev.weapon_id, '') = COALESCE(r.weapon_id, '')
              AND (
                prev.registered_at < r.registered_at
                OR (prev.registered_at = r.registered_at AND prev.id < r.id)
              )
         )
    `);
    if ((fixReinscRegsRes.rowCount ?? 0) > 0) {
      console.log(`[migration] Corrigido registration_type para 'normal' em ${fixReinscRegsRes.rowCount} inscrições com arma diferente.`);
    }

    const fixReinscIdscRes = await client.query(`
      UPDATE idsc_registrations r
         SET registration_type = 'normal'
       WHERE r.registration_type = 'reinscrição'
         AND NOT EXISTS (
           SELECT 1
             FROM idsc_registrations prev
            WHERE prev.course_id = r.course_id
              AND prev.user_id = r.user_id
              AND COALESCE(prev.weapon_id, '') = COALESCE(r.weapon_id, '')
              AND (
                prev.registered_at < r.registered_at
                OR (prev.registered_at = r.registered_at AND prev.id < r.id)
              )
         )
    `);
    if ((fixReinscIdscRes.rowCount ?? 0) > 0) {
      console.log(`[migration] Corrigido registration_type para 'normal' em ${fixReinscIdscRes.rowCount} inscrições IDSC com arma diferente.`);
    }

    console.log('Database seed check complete.');

    try {
      await ensureBucket();
    } catch (err) {
      console.error('Could not ensure MinIO bucket exists:', err);
    }
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error during database initialization:', err);
    throw err;
  } finally {
    client.release();
  }
}
