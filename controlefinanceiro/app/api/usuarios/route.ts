import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getRoleInfo } from "@/lib/auth-server";

// GET /api/usuarios — lista os membros da família criados por este admin
export async function GET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }
  if (auth.user.role !== "admin") {
    return NextResponse.json(
      { error: "Apenas o administrador pode gerenciar usuários" },
      { status: 403 }
    );
  }

  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 200 });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const usuarios = data.users
    .filter((u) => {
      const info = getRoleInfo(u);
      return info.role === "membro" && info.ownerId === auth.user.id;
    })
    .map((u) => ({
      id: u.id,
      name: u.user_metadata?.name ?? "",
      email: u.email,
      created_at: u.created_at,
    }));

  return NextResponse.json({ usuarios });
}

// POST /api/usuarios — cria um novo membro da família, já com login e senha
// prontos (sem confirmação de e-mail, já que o admin define a senha).
export async function POST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }
  if (auth.user.role !== "admin") {
    return NextResponse.json(
      { error: "Apenas o administrador pode criar usuários" },
      { status: 403 }
    );
  }

  const { name, email, password } = await req.json();

  // Sem senha: vincula uma conta que já existe (a pessoa já se cadastrou).
  if (email && !password && !name) {
    return vincularContaExistente(auth.user.id, String(email));
  }

  if (!name || !email || !password) {
    return NextResponse.json(
      { error: "Nome, e-mail e senha são obrigatórios" },
      { status: 400 }
    );
  }

  if (password.length < 6) {
    return NextResponse.json(
      { error: "A senha deve ter pelo menos 6 caracteres" },
      { status: 400 }
    );
  }

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
    // Papel e família em app_metadata: só a service role altera.
    app_metadata: { role: "membro", owner_id: auth.user.id },
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json(
    {
      usuario: {
        id: data.user.id,
        name,
        email: data.user.email,
        created_at: data.user.created_at,
      },
    },
    { status: 201 }
  );
}

async function vincularContaExistente(adminId: string, emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const alvo = data.users.find((u) => u.email?.toLowerCase() === email);
  if (!alvo) {
    return NextResponse.json(
      { error: "Nenhuma conta com esse e-mail. Peça para a pessoa se cadastrar primeiro e tente de novo." },
      { status: 404 }
    );
  }
  if (alvo.id === adminId) {
    return NextResponse.json({ error: "Esse é o seu próprio e-mail" }, { status: 400 });
  }

  const info = getRoleInfo(alvo);
  if (info.role === "membro") {
    return NextResponse.json(
      { error: info.ownerId === adminId ? "Essa pessoa já faz parte da sua família" : "Essa pessoa já faz parte de outra família" },
      { status: 409 }
    );
  }
  // Se ela é dona de uma família com membros, vincular deixaria esses membros órfãos.
  const temMembros = data.users.some((u) => {
    const i = getRoleInfo(u);
    return i.role === "membro" && i.ownerId === alvo.id;
  });
  if (temMembros) {
    return NextResponse.json(
      { error: "Essa conta já tem membros na própria família e não pode ser vinculada" },
      { status: 409 }
    );
  }

  const { error: updError } = await supabaseAdmin.auth.admin.updateUserById(alvo.id, {
    app_metadata: { ...alvo.app_metadata, role: "membro", owner_id: adminId, vinculado: true },
  });
  if (updError) return NextResponse.json({ error: updError.message }, { status: 400 });

  return NextResponse.json(
    {
      usuario: {
        id: alvo.id,
        name: alvo.user_metadata?.name ?? "",
        email: alvo.email,
        created_at: alvo.created_at,
      },
    },
    { status: 201 }
  );
}
