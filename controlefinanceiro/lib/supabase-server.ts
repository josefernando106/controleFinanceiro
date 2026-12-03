import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY!;

// No servidor, um único cliente atende todos os usuários. Ele não pode
// guardar sessão em memória: a sessão de um usuário vazaria para outro
// request. Cada chamada recebe o token explicitamente.
const serverAuthOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

// Cliente público — usa para operações de auth (login, cadastro)
export const supabase = createClient(supabaseUrl, supabaseAnonKey, serverAuthOptions);

// Cliente admin — usa service role key, ignora RLS. Toda query feita com
// esse cliente precisa filtrar/gravar user_id manualmente na aplicação.
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
export const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, serverAuthOptions);
