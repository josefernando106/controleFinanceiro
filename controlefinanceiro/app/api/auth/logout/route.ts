import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase-server";

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

  if (token) {
    // Encerra no Supabase a sessão dona deste token (usa o próprio token do
    // usuário, não precisa da service role). Depois disso o token deixa de
    // ser aceito por getAuthUser. Erros (sessão já encerrada, token expirado)
    // são ignorados: de qualquer forma o usuário termina deslogado.
    await supabase.auth.admin.signOut(token, "local").catch(() => undefined);
  }

  return NextResponse.json({ message: "Logout realizado com sucesso" });
}
