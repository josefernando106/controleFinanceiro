import { NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase-server";

export type AuthUser = {
  id: string;
  email: string;
  name?: string;
  role: "admin" | "membro";
  ownerId: string | null;
};

/**
 * Papel e família do usuário.
 *
 * IMPORTANTE: vêm de `app_metadata`, que só o servidor (service role) consegue
 * alterar. NÃO usar `user_metadata` para isso: o próprio usuário pode editá-lo
 * com a chave pública (supabase.auth.updateUser) e se declarar membro da
 * família de qualquer outra pessoa.
 */
export function getRoleInfo(user: User): { role: "admin" | "membro"; ownerId: string | null } {
  const appMeta = user.app_metadata ?? {};
  const ownerId = typeof appMeta.owner_id === "string" ? appMeta.owner_id : null;
  const role = appMeta.role === "membro" && ownerId ? "membro" : "admin";
  return { role, ownerId: role === "membro" ? ownerId : null };
}

export async function getAuthUser(
  req: NextRequest
): Promise<{ user: AuthUser; token: string } | null> {
  const authHeader = req.headers.get("authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.split(" ")[1];
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return null;
  }

  const { role, ownerId } = getRoleInfo(data.user);

  return {
    user: {
      id: data.user.id,
      email: data.user.email!,
      name: data.user.user_metadata?.name,
      role,
      ownerId,
    },
    token,
  };
}

// Contas/transações/categorias são compartilhadas por toda a família: um
// "membro" enxerga e grava os mesmos dados do "admin" que o criou.
export function getFamilyId(user: AuthUser): string {
  return user.role === "membro" && user.ownerId ? user.ownerId : user.id;
}
