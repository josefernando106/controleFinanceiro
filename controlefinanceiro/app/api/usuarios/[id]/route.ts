import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getRoleInfo } from "@/lib/auth-server";

// DELETE /api/usuarios/:id — remove um membro da família (só o admin dono
// desse membro pode remover)
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }
  if (auth.user.role !== "admin") {
    return NextResponse.json(
      { error: "Apenas o administrador pode remover usuários" },
      { status: 403 }
    );
  }

  const { id } = await params;

  const { data: target, error: fetchError } = await supabaseAdmin.auth.admin.getUserById(id);

  if (fetchError || !target.user || getRoleInfo(target.user).ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
  }

  // Conta que já existia e foi vinculada: só sai da família, não é apagada.
  if (target.user.app_metadata?.vinculado) {
    const { error: desvincError } = await supabaseAdmin.auth.admin.updateUserById(id, {
      app_metadata: { ...target.user.app_metadata, role: "admin", owner_id: null, vinculado: false },
    });
    if (desvincError) {
      return NextResponse.json({ error: desvincError.message }, { status: 400 });
    }
    return new NextResponse(null, { status: 204 });
  }

  const { error } = await supabaseAdmin.auth.admin.deleteUser(id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return new NextResponse(null, { status: 204 });
}
